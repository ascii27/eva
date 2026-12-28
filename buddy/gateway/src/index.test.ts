import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { startServer } from './index.ts';

const config = { port: 0, dataDir: '/nowhere', openaiKey: 'k', fishKey: null, fishVoice: null, liveVoice: false, idSalt: 's', privateWords: [] };
let server: Awaited<ReturnType<typeof startServer>>;
let base = '';
before(async () => {
  server = await startServer(config);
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
