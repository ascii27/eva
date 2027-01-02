/*
 * Is this request really from Alexa? Amazon's rules for a self-hosted skill:
 * https://developer.amazon.com/en-US/docs/alexa/custom-skills/host-a-custom-skill-as-a-web-service.html
 *
 * Amazon signs the raw body and names the certificate chain it signed with. We check
 * the chain's URL, the chain itself, the signature, then the signed timestamp. Node
 * built-ins only. Passing says "from Alexa", not "from our skill": Amazon signs for
 * every skill, so the server still checks the skill id.
 */
'use strict';
const { X509Certificate, verify: verifySignature } = require('crypto');
const { rootCertificates } = require('tls');

const SIGNER = 'echo-api.amazon.com';
const TOLERANCE_MS = 150 * 1000;
const FETCH_TIMEOUT_MS = 3000; // Alexa itself gives up on us after about 8 s
const MAX_CHAIN_BYTES = 64 * 1024;
const MAX_CACHED = 8;

/** The normalised chain URL, or an Error when it is not one Amazon would send. */
function chainUrl(value) {
  let url;
  try {
    url = new URL(String(value)); // lower-cases protocol and host, resolves dot segments
  } catch (_) {
    throw new Error('bad certificate URL');
  }
  url.hash = '';
  url.pathname = url.pathname.replace(/\/{2,}/g, '/');
  const ok =
    url.protocol === 'https:' &&
    url.hostname === 's3.amazonaws.com' &&
    url.port === '' && // the default, 443, reads as ''
    !url.username &&
    !url.password &&
    url.pathname.startsWith('/echo.api/');
  if (!ok) throw new Error('certificate URL is not Amazon\'s');
  return url.href;
}

const isCurrent = (cert, now) => now >= Date.parse(cert.validFrom) && now <= Date.parse(cert.validTo);
const issued = (issuer, cert) => issuer.ca && cert.checkIssued(issuer) && cert.verify(issuer.publicKey);

/** Parse a PEM chain and prove it runs from Amazon's signing cert to a trusted root. */
function trustedChain(pem, { now, roots }) {
  const blocks = String(pem).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
  if (!blocks.length) throw new Error('no certificates in the chain');
  const chain = blocks.map((b) => new X509Certificate(b));
  if (!chain[0].checkHost(SIGNER, { subject: 'never', wildcards: false })) {
    throw new Error('certificate is not for ' + SIGNER);
  }
  // Stop at the first certificate a trusted root issued: chains often carry a
  // cross-signed root on the end, whose own issuer is no longer in the store.
  for (let i = 0; i < chain.length; i++) {
    if (!isCurrent(chain[i], now)) throw new Error('certificate is expired or not yet valid');
    if (roots.some((root) => isCurrent(root, now) && issued(root, chain[i]))) return chain.slice(0, i + 1);
    if (!chain[i + 1] || !issued(chain[i + 1], chain[i])) break;
  }
  throw new Error('certificate chain is not trusted');
}

async function download(url) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error('certificate download failed: ' + res.status);
  const text = await res.text();
  if (text.length > MAX_CHAIN_BYTES) throw new Error('certificate chain is too large');
  return text;
}

/** Returns verify(headers, rawBody): resolves when genuine, rejects with the reason when not. */
function createVerifier({ fetchChain = download, now = Date.now, roots = rootCertificates } = {}) {
  const trusted = roots.map((pem) => new X509Certificate(pem));
  const cache = new Map(); // url -> certificates; dates are re-checked on every use

  async function signingCert(url) {
    const cached = cache.get(url);
    if (cached && cached.every((cert) => isCurrent(cert, now()))) return cached[0];
    const chain = trustedChain(await fetchChain(url), { now: now(), roots: trusted });
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(url, chain);
    return chain[0];
  }

  return async function verify(headers, rawBody) {
    const signature = headers['signature-256'];
    const url = headers['signaturecertchainurl'];
    if (!signature || !url) throw new Error('not signed');
    const cert = await signingCert(chainUrl(url));
    if (!verifySignature('sha256', rawBody, cert.publicKey, Buffer.from(String(signature), 'base64'))) {
      throw new Error('signature does not match');
    }
    const { request } = JSON.parse(rawBody.toString('utf8'));
    const sent = Date.parse(request && request.timestamp);
    // Written so that a missing timestamp (NaN) fails.
    if (!(Math.abs(now() - sent) <= TOLERANCE_MS)) throw new Error('timestamp is missing or too old');
  };
}

module.exports = { chainUrl, createVerifier };
