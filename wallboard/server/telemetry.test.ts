import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  carryOver, closeGap, detectGap, emptyHealth, fold, healthSummary, parseClient, partOfDay, worthLogging,
  GAP_MS, LOG_BEAT_EVERY_MS, type ClientEvent, type Health, type Rec,
} from './telemetry.ts';

const T0 = Date.parse('2027-01-02T01:00:00Z');   // 10:00 Tokyo
const MIN = 60_000;

function ev(kind: ClientEvent['kind'], over: Partial<ClientEvent> = {}): ClientEvent {
  return { kind, session: 's1', build: '1700000000000', vis: 'visible', up: 600, loads: 3, touch: 120, audio: 'playing', wakeLock: 'n/a', ...over };
}

/** Feed client events at times, opening and closing gaps the way index.ts does. */
function run(h: Health, steps: [number, ClientEvent][], until: number): Health {
  const tick = (t: number) => { const g = detectGap(h, t); if (g) h = fold(h, g); };
  let t = steps[0]?.[0] ?? until;
  for (const [at, e] of steps) {
    for (; t < at; t += 30_000) tick(t);
    const end = closeGap(h, e, at);
    if (end) h = fold(h, end);
    h = fold(h, { ...e, at });
  }
  for (; t <= until; t += 30_000) tick(t);
  return h;
}

test('telemetry: parse takes what the board sends and refuses the rest', () => {
  const ok = parseClient({ ...ev('boot'), prev: { session: 's0', kind: 'beat', at: T0 } });
  assert.equal(typeof ok, 'object');
  assert.deepEqual((ok as ClientEvent).prev, { session: 's0', kind: 'beat', at: T0 });
  assert.equal((parseClient({ ...ev('beat'), up: 12.6 }) as ClientEvent).up, 13);
  for (const bad of [null, 'x', { ...ev('beat'), kind: 'crash' }, { ...ev('beat'), session: 'a b' }, { ...ev('beat'), vis: 'prerender' },
    { ...ev('beat'), up: -1 }, { ...ev('beat'), loads: 1.5 }, { ...ev('beat'), audio: 'loud' }, { ...ev('beat'), touch: '3' },
    { ...ev('beat'), build: '<script>' }, { ...ev('boot'), prev: { session: 's0', kind: 'nope', at: 1 } }]) {
    assert.equal(typeof parseClient(bad), 'string', JSON.stringify(bad));
  }
});

test('telemetry: a beat that changes nothing is written every ten minutes; lifecycle always', () => {
  let h = fold(emptyHealth(), { ...ev('beat'), at: T0 });
  assert.equal(worthLogging(h, ev('beat'), T0 + MIN), false);
  assert.equal(worthLogging(h, ev('beat', { audio: 'paused' }), T0 + MIN), true);
  assert.equal(worthLogging(h, ev('beat'), T0 + LOG_BEAT_EVERY_MS), true);
  assert.equal(worthLogging(h, ev('hidden'), T0 + MIN), true);
  h = fold(h, { ...ev('beat'), at: T0 + MIN });   // in memory only: lastSeen moves, the log clock doesn't
  assert.equal(h.lastSeen, T0 + MIN);
});

test('telemetry: steady beats open no gap', () => {
  const steps: [number, ClientEvent][] = Array.from({ length: 30 }, (_, i) => [T0 + i * MIN, ev('beat')]);
  const h = run(emptyHealth(), steps, T0 + 30 * MIN);
  assert.equal(h.gaps.length, 0);
  assert.equal(healthSummary(h, T0 + 30 * MIN).online, true);
});

test('telemetry: quiet after a goodbye is Silk put in the background; back as the same page', () => {
  const h = run(emptyHealth(), [
    [T0, ev('beat', { touch: 1800 })],
    [T0 + 30_000, ev('hidden', { vis: 'hidden', touch: 1830 })],
    [T0 + 31_000, ev('pagehide', { vis: 'hidden', touch: 1831, persisted: true })],
    [T0 + 60 * MIN, ev('pageshow', { persisted: true })],
  ], T0 + 61 * MIN);
  assert.equal(h.gaps.length, 1);
  const g = h.gaps[0];
  assert.equal(g.from, T0);
  assert.equal(g.to, T0 + 60 * MIN);
  assert.equal(g.cause, 'hidden');
  assert.equal(g.last.goodbye, 'pagehide');
  assert.equal(g.reloaded, false);
  const s = healthSummary(h, T0 + 61 * MIN);
  assert.equal(s.online, true);
  assert.equal(s.gaps.total, 1);
  assert.equal(s.recent[0].minutesSinceTouch, 30);
  assert.equal(s.recent[0].minutes, 60);
  assert.equal(s.recent[0].partOfDay, 'day');   // 10:00 Tokyo
  assert.match(s.note, /background/);
});

test('telemetry: a page that keeps beating hidden is a gap too', () => {
  const steps: [number, ClientEvent][] = [[T0, ev('beat')]];
  for (let i = 1; i <= 10; i++) steps.push([T0 + i * MIN, ev('beat', { vis: 'hidden' })]);
  const h = run(emptyHealth(), steps, T0 + 10 * MIN);
  assert.equal(h.gaps.length, 1);
  assert.equal(h.gaps[0].cause, 'hidden');
  assert.equal(h.gaps[0].last.beatingHidden, true);
  assert.equal(h.gaps[0].to, null);
  const s = healthSummary(h, T0 + 10 * MIN);
  assert.equal(s.online, false);
  assert.equal(s.current?.ongoing, true);
});

test('telemetry: quiet without a goodbye is a vanished page; a reload says how the old one ended', () => {
  const h = run(emptyHealth(), [
    [T0, ev('beat')],
    [T0 + MIN, ev('beat')],
    [T0 + 120 * MIN, ev('boot', { session: 's2', up: 1, loads: 4, touch: null, prev: { session: 's1', kind: 'beat', at: T0 + MIN } })],
  ], T0 + 121 * MIN);
  assert.equal(h.gaps.length, 1);
  assert.equal(h.gaps[0].cause, 'vanished');
  assert.equal(h.gaps[0].reloaded, true);
  assert.equal(h.gaps[0].prevLast, 'beat');
  const s = healthSummary(h, T0 + 121 * MIN);
  assert.equal(s.gaps.byCause.vanished, 1);
  assert.equal(s.page?.session, 's2');
  assert.match(s.note, /without saying goodbye.*new page/);
});

test('telemetry: an old goodbye does not explain a later silence', () => {
  const h = run(emptyHealth(), [
    [T0, ev('hidden', { vis: 'hidden' })],
    [T0 + MIN, ev('visible')],
    [T0 + 2 * MIN, ev('beat')],
  ], T0 + 10 * MIN);
  assert.equal(h.gaps[0].cause, 'vanished');
  assert.equal(h.gaps[0].from, T0 + 2 * MIN);
});

test('telemetry: after a restart, wait for the board before calling it a gap, and flag one that spans it', () => {
  let h = fold(emptyHealth(), { ...ev('beat'), at: T0 });
  h = fold(h, { kind: 'server-start', at: T0 + 30_000 });
  assert.equal(detectGap(h, T0 + GAP_MS + 10_000), null);   // board quiet 3m10s, but we've only been up 2m40s
  h = fold(h, { ...ev('beat'), at: T0 + 60_000 });
  assert.equal(detectGap(h, T0 + 60_000 + GAP_MS), null);
  const g = detectGap(h, T0 + 60_000 + GAP_MS + 1) as Extract<Rec, { kind: 'gap' }>;
  assert.equal(g.serverRestarted, false);
  let h2 = fold(emptyHealth(), { ...ev('beat'), at: T0 });
  h2 = fold(h2, { kind: 'server-start', at: T0 + 20 * MIN });
  const g2 = detectGap(h2, T0 + 20 * MIN + GAP_MS + 1) as Extract<Rec, { kind: 'gap' }>;
  assert.equal(g2.serverRestarted, true);
  assert.equal(g2.from, T0);
});

test('telemetry: replaying the log rebuilds the summary, and carry-over keeps gaps through a rotation', () => {
  const recs: Rec[] = [];
  const h = run(emptyHealth(), [
    [T0, ev('beat')],
    [T0 + 30 * MIN, ev('visible')],
    [T0 + 31 * MIN, ev('pagehide', { vis: 'hidden' })],
    [T0 + 90 * MIN, ev('boot', { session: 's2', prev: { session: 's1', kind: 'pagehide', at: T0 + 31 * MIN } })],
  ], T0 + 91 * MIN);
  assert.equal(h.gaps.length, 2);
  for (const r of carryOver(h)) recs.push(r);
  const back = recs.reduce(fold, emptyHealth());
  assert.deepEqual(back.gaps.map((g) => [g.from, g.to, g.cause]), h.gaps.map((g) => [g.from, g.to, g.cause]));
  assert.equal(back.last?.session, 's2');
  assert.equal(back.onScreen, h.onScreen);
});

test('telemetry: parts of the day', () => {
  assert.deepEqual([23, 3, 6, 9, 10, 17, 18, 21].map(partOfDay), ['night', 'night', 'morning', 'morning', 'day', 'day', 'evening', 'evening']);
});

test('telemetry: nothing heard yet says so', () => {
  const s = healthSummary(emptyHealth(), T0);
  assert.equal(s.online, false);
  assert.equal(s.lastSeen, null);
  assert.match(s.note, /not reported/);
});
