import { expect, test } from '@jest/globals';
import { frameStats, report, type TestRun } from '../stats';

const even = (n: number, ms = 16.7) => Array<number>(n).fill(ms);

test('sixty even frames', () => {
  const s = frameStats(even(60));
  expect(Math.abs(s.fps - 60)).toBeLessThan(0.15);
  expect(s.slowShare).toBe(0);
  expect(s.p95).toBeCloseTo(16.7);
});

test('one long frame in sixty', () => {
  expect(frameStats([...even(59), 100]).slowShare).toBeCloseTo(1 / 60);
});

test('no frames is nothing, not NaN', () => {
  expect(frameStats([])).toEqual({ fps: 0, p95: 0, slowShare: 0 });
});

const GOOD: TestRun = {
  minutes: 20,
  planned: 20,
  speaking: even(6000),
  idle: even(6000),
  starts: [0.4, 0.6, 0.8],
  lags: [3, 5, 8],
  lines: 3,
  unheard: 0,
  underruns: 2,
  longestGapMs: 200,
  soundS: 12,
  madeS: 10,
};

test('a good run passes', () => {
  expect(report(GOOD)).toContain('PASS');
  expect(report(GOOD)).not.toContain('FAIL');
  expect(report(GOOD)).toContain('speech made at 1.20x');
});

test.each<[string, Partial<TestRun>]>([
  ['slow frames while speaking', { speaking: [...even(900), ...even(100, 40)] }],
  ['speech that starts late', { starts: [0.4, 1.3] }],
  ['a long silence between sentences', { longestGapMs: 800 }],
  ['a line nobody heard', { unheard: 1 }],
  ['a run cut short', { minutes: 12 }],
  ['a picture that trails the sound', { lags: [3, 300] }],
  ['no speech at all', { starts: [], speaking: [], lines: 0 }],
])('%s fails', (_, bad) => {
  expect(report({ ...GOOD, ...bad })).toContain('FAIL');
});

test('slow frames while idle are shown but are not the test', () => {
  expect(report({ ...GOOD, idle: even(100, 40) })).not.toContain('FAIL');
});
