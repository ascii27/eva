import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { startServer } from './index.ts';
import { People } from './people.ts';
import { tempDir } from './temp.ts';

const clock = { now: Date.now() };
const config = { port: 0, dataDir: tempDir(), openaiKey: 'k', fishKey: null, fishVoice: null, liveVoice: false, idSalt: 's', privateWords: [] };
let server: Awaited<ReturnType<typeof startServer>>;
let base = '';
before(async () => {
  server = await startServer(config, () => clock.now);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test('listens on this machine only', () => assert.equal((server.address() as AddressInfo).address, '127.0.0.1'));

test('says it is well, and when it started', async () => {
  const res = await fetch(`${base}/buddy/healthz`);
  const body = await res.json() as { ok: boolean; build: string };
  assert.equal(body.ok, true);
  assert.ok(Math.abs(Date.now() - Number(body.build)) < 60_000);
});

test('anything else is an empty 404', async () => {
  for (const path of ['/', '/healthz', '/buddy/', '/buddy/healthz/x']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), '', path);
  }
});

const join = (body: string, address = '192.0.2.1') =>
  fetch(`${base}/buddy/join`, { method: 'POST', body, headers: { 'X-Forwarded-For': `203.0.113.9, ${address}` } });

test('a phone joins with a code', async () => {
  const people = new People(config.dataDir, () => clock.now);
  const res = await join(JSON.stringify({ code: people.invite('Parent one').code }));
  assert.equal(res.status, 200);
  const { token } = await res.json() as { token: string };
  assert.equal(people.personOf(token)?.label, 'Parent one');
});

test('a wrong code is refused, and guessing is stopped for a minute', async () => {
  const people = new People(config.dataDir, () => clock.now);
  for (const body of ['{"code":"WRONGONE"}', '{', '{"code":7}', 'null', `{"code":"${'A'.repeat(5000)}"}`]) {
    assert.equal((await join(body, '192.0.2.2')).status, 403);
  }
  const right = () => JSON.stringify({ code: people.invite('Parent two').code });
  assert.equal((await join(right(), '192.0.2.2')).status, 429);
  assert.equal((await join(right(), '192.0.2.3')).status, 200);
  clock.now += 60_001;
  assert.equal((await join(right(), '192.0.2.2')).status, 200);
});
