import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANNOUNCE, ALARM, LATE_MIN, RATE, WARN_MIN, render, wav, cueFor } from './chime.js';

const peak = (pcm) => pcm.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
const ms = (cue) => cue.reduce((n, c) => n + c.ms + (c.gap ?? 0), 0);

test('render: length matches the cue, never clips, starts and ends on silence', () => {
  for (const cue of [ANNOUNCE, ALARM]) {
    const pcm = render(cue);
    assert.ok(Math.abs(pcm.length - (ms(cue) / 1000) * RATE) <= cue.length, 'length');
    assert.ok(peak(pcm) <= Math.max(...cue.map((c) => c.gain)) + 1e-9, 'peak within gain');
    assert.ok(peak(pcm) > 0.1, 'audible');
    assert.ok(Math.abs(pcm[0]) < 1e-3 && Math.abs(pcm.at(-1)) < 1e-3, 'no click at the ends');
  }
});

test('render: every note ends on (near) silence, so the joins do not click', () => {
  for (const cue of [ANNOUNCE, ALARM]) {
    const pcm = render(cue);
    let at = 0;
    for (const c of cue) {
      const len = Math.round((c.ms / 1000) * RATE);
      assert.ok(Math.abs(pcm[at + len - 1]) < 1e-3, `note at ${at} ends quietly`);
      at += len + Math.round(((c.gap ?? 0) / 1000) * RATE);
    }
  }
});

test('the alarm is the longer, fuller cue', () => {
  assert.ok(ms(ALARM) > ms(ANNOUNCE) * 2);
});

test('wav: a valid 16-bit mono header and the samples after it', () => {
  const pcm = new Float32Array([0, 0.5, -0.5, 2]);
  const v = new DataView(wav(pcm, 8000));
  const tag = (o) => String.fromCharCode(...new Uint8Array(v.buffer, o, 4));
  assert.equal(tag(0), 'RIFF'); assert.equal(tag(8), 'WAVE'); assert.equal(tag(36), 'data');
  assert.equal(v.getUint16(22, true), 1);       // mono
  assert.equal(v.getUint32(24, true), 8000);
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 8);
  assert.equal(v.getInt16(46, true), 16384);
  assert.equal(v.getInt16(50, true), 32767);    // clamped, not wrapped
});

// Minutes of the day: 10:00.
const T = 600;
const run = (items) => {
  const played = new Set();
  return (t) => {
    const r = cueFor(items, t, played);
    r.mark.forEach((m) => played.add(m));
    return r.cue;
  };
};

test('cueFor: nothing with no items, or none near', () => {
  assert.deepEqual(cueFor([], T, new Set()), { cue: null, items: [], mark: [] });
  assert.equal(cueFor(null, T, new Set()).cue, null);
  assert.equal(cueFor([{ key: 'k', start: T + WARN_MIN + 1 }], T, new Set()).cue, null);
  assert.equal(cueFor([{ key: 'k', start: T - LATE_MIN }], T, new Set()).cue, null);
});

test('cueFor: the warning once at fifteen minutes, then the alarm once at the start', () => {
  const step = run([{ key: 'k', start: T }]);
  const heard = [];
  for (let m = 60; m >= -10; m--) { const c = step(T - m); if (c) heard.push([m, c]); }
  assert.deepEqual(heard, [[WARN_MIN, 'warning'], [0, 'alarm']]);
});

test('cueFor: a thing first seen inside the window still gets its warning, then its alarm', () => {
  const step = run([{ key: 'k', start: T }]);
  assert.equal(step(T - 4), 'warning');
  assert.equal(step(T - 3), null);
  assert.equal(step(T), 'alarm');
});

test('cueFor: a missed start minute still rings, for LATE_MIN minutes, and never warns after', () => {
  const step = run([{ key: 'k', start: T }]);
  assert.equal(step(T + LATE_MIN - 1), 'alarm');
  assert.equal(step(T + LATE_MIN - 1), null);
  const r = cueFor([{ key: 'k', start: T }], T + 1, new Set());
  assert.deepEqual(r.mark.sort(), ['k:alarm', 'k:warning']);
});

test('cueFor: things starting the same minute share one cue', () => {
  const items = [{ key: 'swim', start: T }, { key: 'pickup', start: T }, { key: 'later', start: T + 30 }];
  const r = cueFor(items, T - 10, new Set());
  assert.equal(r.cue, 'warning');
  assert.deepEqual(r.items.map((i) => i.key), ['swim', 'pickup']);
  assert.deepEqual(r.mark, ['swim:warning', 'pickup:warning']);
});

test('cueFor: an alarm beats a warning; the other plays on the next check', () => {
  const items = [{ key: 'a', start: T }, { key: 'b', start: T + 10 }];
  const played = new Set(['a:warning']);
  const r = cueFor(items, T, played);
  assert.equal(r.cue, 'alarm');
  assert.deepEqual(r.items.map((i) => i.key), ['a']);
  r.mark.forEach((m) => played.add(m));
  const n = cueFor(items, T, played);
  assert.equal(n.cue, 'warning');
  assert.deepEqual(n.items.map((i) => i.key), ['b']);
});

test('cueFor: each item has its own cues, and a moved one rings again', () => {
  const played = new Set(['swim@600:warning', 'swim@600:alarm']);
  assert.equal(cueFor([{ key: 'swim@600', start: T }], T, played).cue, null);
  assert.equal(cueFor([{ key: 'swim@630', start: T + 30 }], T + 15, played).cue, 'warning');
});

test('cueFor (ASC-168): each item\'s own warning lead, no warning, or no alarm', () => {
  const items = [{ key: 'a', start: 600, warn: 30 }, { key: 'b', start: 700, warn: null }, { key: 'c', start: 800, alarm: false }];
  assert.equal(cueFor(items, 570, new Set()).cue, 'warning');
  assert.equal(cueFor(items, 569, new Set()).cue, null);
  assert.equal(cueFor(items, 690, new Set()).cue, null);
  assert.equal(cueFor(items, 700, new Set()).cue, 'alarm');
  assert.equal(cueFor(items, 790, new Set()).cue, 'warning');
  assert.equal(cueFor(items, 800, new Set(['c:warning'])).cue, null);
});
