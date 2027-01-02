import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countLoad, lifecycleKind, newSession, readLast, report, writeLast } from './telemetry.js';
import { parseClient } from '../server/telemetry.ts';

function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test('telemetry (web): sessions are unique and fit the server pattern', () => {
  const a = newSession(() => 0.1, 1e12);
  const b = newSession(() => 0.2, 1e12);
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{1,40}$/);
});

test('telemetry (web): lifecycle events map to kinds', () => {
  assert.equal(lifecycleKind('visibilitychange', 'hidden'), 'hidden');
  assert.equal(lifecycleKind('visibilitychange', 'visible'), 'visible');
  for (const t of ['pagehide', 'pageshow', 'freeze', 'resume']) assert.equal(lifecycleKind(t, 'visible'), t);
  assert.equal(lifecycleKind('click', 'visible'), null);
});

test('telemetry (web): load count and the previous page survive in storage', () => {
  const s = memory();
  assert.equal(countLoad(s), 1);
  assert.equal(countLoad(s), 2);
  assert.equal(readLast(s), null);
  writeLast(s, 'abc', 'pagehide', 5);
  assert.deepEqual(readLast(s), { session: 'abc', kind: 'pagehide', at: 5 });
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  assert.equal(countLoad(broken), 1);
  assert.equal(readLast(broken), null);
});

test('telemetry (web): a report is what the server accepts', () => {
  const r = report({ kind: 'boot', session: newSession(), build: null, vis: 'visible', startedAt: 1000, now: 4600, loads: 2,
    touchedAt: null, audio: 'off', wakeLock: 'n/a', prev: { session: 'old-1', kind: 'beat', at: 900 } });
  assert.equal(r.up, 4);
  assert.equal(r.touch, null);
  assert.equal(typeof parseClient(r), 'object', String(parseClient(r)));
  const b = report({ kind: 'pagehide', session: 'x', build: '1735', vis: 'hidden', startedAt: 0, now: 120_000, loads: 1,
    touchedAt: 60_000, audio: 'playing', wakeLock: 'held', persisted: true });
  assert.equal(b.touch, 60);
  assert.equal(b.persisted, true);
  assert.equal(typeof parseClient(b), 'object');
});
