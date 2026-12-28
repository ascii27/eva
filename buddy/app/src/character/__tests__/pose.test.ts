import { expect, test } from '@jest/globals';
import { advance, FACES, NEUTRAL, newSprings, stepPose, type PoseKey } from '../pose';
import { golden } from './golden';

const KEYS = Object.keys(NEUTRAL) as PoseKey[];

test.each(['joy', 'sad', 'surprised'] as const)('springs reach %s the way the prototype does', (face) => {
  const s = newSprings();
  const target = { ...NEUTRAL, ...FACES[face] };
  for (let i = 1; i <= 120; i++) {
    stepPose(s, target, 1 / 120);
    if (i % 30) continue;
    const want = golden.springs[face][i / 30 - 1];
    for (const k of KEYS) expect(Math.abs(s.value[k] - want[k])).toBeLessThan(0.001);
  }
});

test('a long frame is cut to 0.05 s of small steps', () => {
  const steps: number[] = [];
  advance(3, (h) => steps.push(h));
  expect(steps).toHaveLength(6);
  expect(steps.reduce((a, b) => a + b)).toBeCloseTo(0.05, 9);
});

test('an ordinary frame keeps its own length', () => {
  const steps: number[] = [];
  advance(1 / 60, (h) => steps.push(h));
  expect(steps).toHaveLength(2);
  expect(steps[0] + steps[1]).toBeCloseTo(1 / 60, 9);
});

test('nothing blows up when the target jumps about', () => {
  const s = newSprings();
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 10_000; i++) {
    const target = { ...NEUTRAL };
    for (const k of KEYS) target[k] = (random() - 0.5) * 20;
    advance(random() * 0.2, (h) => stepPose(s, target, h));
  }
  for (const k of KEYS) expect(Number.isFinite(s.value[k])).toBe(true);
});
