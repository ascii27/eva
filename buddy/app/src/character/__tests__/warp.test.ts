import { expect, test } from '@jest/globals';
import { CAST } from '../cast';
import { NEUTRAL } from '../pose';
import { warp } from '../warp';
import { weigh } from '../weights';
import { golden, IDS, POSES } from './golden';

const each = IDS.flatMap((id) => POSES.map((pose) => [id, pose] as const));

test.each(each)('%s bends into %s exactly as in the prototype', (id, pose) => {
  const c = CAST[id];
  const angles = c.parts.map((_, i) => (i % 2 ? -0.1 : 0.1));
  const bend = { pose: { ...NEUTRAL, ...golden.poses[pose] }, angles, breath: 0.5, t: 0, calm: 1 };
  golden.weights[id].forEach(({ at: [x, y] }, i) => {
    const got = warp(c, bend, x, y, weigh(c, x, y));
    const want = golden.warp[id][pose][i];
    expect(Math.abs(got[0] - want[0])).toBeLessThan(0.02);
    expect(Math.abs(got[1] - want[1])).toBeLessThan(0.02);
  });
});

test.each(IDS)('%s: at rest the painting is left as it was painted', (id) => {
  const c = CAST[id];
  const bend = { pose: NEUTRAL, angles: c.parts.map(() => 0), breath: 0, t: 0.5, calm: 1 };
  const moved = golden.weights[id].map(({ at: [x, y] }) => {
    const got = warp(c, bend, x, y, weigh(c, x, y));
    return Math.hypot(got[0] - x, got[1] - y);
  });
  if (c.float) expect(Math.max(...moved)).toBeGreaterThan(1);
  else expect(Math.max(...moved)).toBeLessThan(0.01);
});
