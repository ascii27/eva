import { expect, test } from '@jest/globals';
import { CAST } from '../cast';
import { weigh } from '../weights';
import { golden, IDS } from './golden';

test.each(IDS)('%s: every point follows the head and each part as much as in the prototype', (id) => {
  expect(golden.weights[id].length).toBeGreaterThan(20);
  for (const want of golden.weights[id]) {
    const got = weigh(CAST[id], want.at[0], want.at[1]);
    for (const k of ['h', 'dome', 'rim'] as const) expect(Math.abs(got[k] - want[k])).toBeLessThan(0.001);
    expect(got.p).toHaveLength(want.p.length);
    got.p.forEach((v, i) => expect(Math.abs(v - want.p[i])).toBeLessThan(0.001));
  }
});
