import { expect, test } from '@jest/globals';
import { CAST } from '../cast';
import { newParts, stepParts } from '../parts';
import { NEUTRAL } from '../pose';
import { golden, IDS } from './golden';

test.each(IDS)('%s: loose parts swing the way the prototype does when the head jerks', (id) => {
  const c = CAST[id];
  const s = newParts(c);
  for (let i = 1; i <= 120; i++) {
    stepParts(c, s, { ...NEUTRAL, hx: Math.min(i, 12), ear: 0.3, arm: 0.2 }, i / 120, 1, 1 / 120);
    if (i % 20) continue;
    golden.physics[id][i / 20 - 1].forEach((a, n) => expect(Math.abs(s[n].a - a)).toBeLessThan(0.001));
  }
});

test('two characters do not share any state', () => {
  const a = newParts(CAST.luna);
  const b = newParts(CAST.luna);
  stepParts(CAST.luna, a, { ...NEUTRAL, arm: 1 }, 1, 1, 1 / 120);
  expect(a.some((p) => p.a !== 0)).toBe(true);
  expect(b.every((p) => p.a === 0)).toBe(true);
});
