'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createSign } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chainUrl, createVerifier } = require('./verify');

// A stand-in for Amazon: root -> intermediate -> signing certificate, made once with openssl.
const dir = mkdtempSync(join(tmpdir(), 'eva-verify-'));
test.after(() => rmSync(dir, { recursive: true }));
const ssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
const read = (name) => readFileSync(join(dir, name), 'utf8');
function cert(name, issuer, ext) {
  writeFileSync(join(dir, name + '.ext'), ext);
  ssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', name + '.key', '-out', name + '.csr', '-subj', '/CN=' + name);
  const by = issuer ? ['-CA', issuer + '.pem', '-CAkey', issuer + '.key', '-CAcreateserial'] : ['-signkey', name + '.key'];
  ssl('x509', '-req', '-in', name + '.csr', ...by, '-days', '30', '-extfile', name + '.ext', '-out', name + '.pem');
}
const CA = 'basicConstraints=critical,CA:TRUE';
const SAN = 'basicConstraints=CA:FALSE\nsubjectAltName=DNS:echo-api.amazon.com';
cert('root', null, CA);
cert('mid', 'root', CA);
cert('leaf', 'mid', SAN);
cert('other', 'mid', 'basicConstraints=CA:FALSE\nsubjectAltName=DNS:evil.example');
cert('rogue', null, CA);
cert('rogueleaf', 'rogue', SAN);
cert('underleaf', 'leaf', SAN); // issued by a certificate that is not a CA

const URL_OK = 'https://s3.amazonaws.com/echo.api/echo-api-cert.pem';
const NOW = Date.now();
const bodyAt = (ms) => Buffer.from(JSON.stringify({ request: { type: 'LaunchRequest', timestamp: new Date(ms).toISOString() }, greeting: 'こんにちは' }));
const headersFor = (body, key = 'leaf') => ({
  'signature-256': createSign('sha256').update(body).sign(read(key + '.key'), 'base64'),
  signaturecertchainurl: URL_OK,
});
const verifier = (chain = ['leaf', 'mid'], opts = {}) =>
  createVerifier({ fetchChain: async () => chain.map((n) => read(n + '.pem')).join('\n'), roots: [read('root.pem')], now: () => NOW, ...opts });

test('certificate URLs: Amazon\'s own examples', () => {
  for (const ok of [
    URL_OK,
    'HTTPS://S3.AmazonAWS.com/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com//echo.api//echo-api-cert.pem#x',
  ]) assert.equal(chainUrl(ok), URL_OK);
  for (const bad of [
    'http://s3.amazonaws.com/echo.api/echo-api-cert.pem',
    'https://notamazon.com/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com.evil.example/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com@evil.example/echo.api/echo-api-cert.pem',
    'https://s3.amazonaws.com/EcHo.aPi/echo-api-cert.pem',
    'https://s3.amazonaws.com/invalid.path/echo-api-cert.pem',
    'https://s3.amazonaws.com/echo.api/../mine/cert.pem',
    'https://s3.amazonaws.com/echo.api/%2e%2e/mine/cert.pem',
    'https://s3.amazonaws.com:563/echo.api/echo-api-cert.pem',
    'nonsense',
  ]) assert.throws(() => chainUrl(bad), /certificate URL/, bad);
});

test('a genuine request passes, and the chain is downloaded once', async () => {
  let downloads = 0;
  const verify = verifier(undefined, { fetchChain: async () => (downloads++, read('leaf.pem') + read('mid.pem')) });
  const body = bodyAt(NOW);
  await verify(headersFor(body), body);
  await verify(headersFor(body), body);
  assert.equal(downloads, 1);
});

test('a chain that also carries the root passes', async () => {
  const body = bodyAt(NOW);
  await verifier(['leaf', 'mid', 'root'])(headersFor(body), body);
});

test('unsigned, altered or signed with another key: refused', async () => {
  const body = bodyAt(NOW);
  const h = headersFor(body);
  await assert.rejects(verifier()({}, body), /not signed/);
  await assert.rejects(verifier()({ ...h, 'signature-256': undefined }, body), /not signed/);
  await assert.rejects(verifier()({ ...h, 'signature-256': 'AAAA' }, body), /does not match/);
  await assert.rejects(verifier()(h, Buffer.concat([body, Buffer.from(' ')])), /does not match/);
  await assert.rejects(verifier()(headersFor(body, 'rogueleaf'), body), /does not match/);
});

test('a certificate we should not trust: refused', async () => {
  const body = bodyAt(NOW);
  const t = (chain, key) => verifier(chain)(headersFor(body, key), body);
  await assert.rejects(t(['rogueleaf', 'rogue'], 'rogueleaf'), /not trusted/);
  await assert.rejects(t(['leaf'], 'leaf'), /not trusted/);
  await assert.rejects(t(['underleaf', 'leaf', 'mid'], 'underleaf'), /not trusted/);
  await assert.rejects(t(['other', 'mid'], 'other'), /not for echo-api/);
  await assert.rejects(t([], 'leaf'), /no certificates/);
});

test('an expired certificate is refused, even when cached', async () => {
  let clock = NOW;
  const verify = verifier(undefined, { now: () => clock });
  await verify(headersFor(bodyAt(clock)), bodyAt(clock));
  clock += 31 * 24 * 3600 * 1000;
  await assert.rejects(verify(headersFor(bodyAt(clock)), bodyAt(clock)), /expired/);
});

test('timestamps: 150 s either way, and never missing', async () => {
  const at = (body) => verifier()(headersFor(body), body);
  await at(bodyAt(NOW - 149000));
  await assert.rejects(at(bodyAt(NOW - 151000)), /too old/);
  await assert.rejects(at(bodyAt(NOW + 151000)), /too old/);
  await assert.rejects(at(Buffer.from('{"request":{}}')), /missing/);
});

test('the server refuses a forged hello without handing over the board URL', async (t) => {
  process.env.EVA_BOARD_URI = 'https://board.example/?key=SECRET';
  const { createServer } = require('./server');
  t.mock.method(console, 'log', () => {});
  const server = createServer({ verify: verifier() });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const body = JSON.stringify({ request: { type: 'Alexa.Presentation.HTML.Message', timestamp: new Date(NOW).toISOString(), message: { type: 'hello' } } });
  const post = (headers) => fetch('http://127.0.0.1:' + server.address().port, { method: 'POST', headers, body });

  const forged = await post({});
  assert.equal(forged.status, 400);
  assert.doesNotMatch(await forged.text(), /SECRET/);

  const genuine = await post(headersFor(Buffer.from(body)));
  assert.equal(genuine.status, 200);
  assert.match(await genuine.text(), /SECRET/);
});
