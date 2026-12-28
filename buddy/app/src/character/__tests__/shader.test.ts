import { expect, test } from '@jest/globals';
import { ART } from '../art';
import { CAST } from '../cast';
import { placement, stagePlacement } from '../placement';
import { FRAGMENT, MAX_PARTS, VERTEX } from '../shader';
import type { CharacterId } from '../types';

const sizes = [[375, 330], [390, 420]] as const;
const ids = Object.keys(CAST) as CharacterId[];

test.each(ids.flatMap((id) => sizes.map(([w, h]) => [id, w, h] as const)))('%s fits a %d × %d stage', (id, w, h) => {
  const a = ART[id];
  const p = placement(CAST[id], a, w, h);
  // The painting and the 3 px outline drawn round it.
  expect(p.x - 3 * p.scale).toBeGreaterThanOrEqual(0);
  expect(p.x + (a.w + 3) * p.scale).toBeLessThanOrEqual(w);
  expect(p.y).toBeGreaterThanOrEqual(0);
  // Her feet stand on the bottom edge, or hover just over it.
  expect(p.y + a.h * p.scale).toBeGreaterThan(h - 20);
});

test('touches land in the prototype’s units: the middle of the stage is x 100', () => {
  const p = stagePlacement(375, 330);
  expect((375 / 2 - p.x) / p.scale).toBeCloseTo(100);
});

test('the shader takes the attributes the renderer feeds it', () => {
  for (const name of ['a_pos', 'a_uv', 'a_base', 'a_p0', 'a_p1', 'a_p2']) {
    expect(VERTEX).toMatch(new RegExp(`attribute vec[24] ${name};`));
  }
  for (const c of Object.values(CAST)) expect(c.parts.length).toBeLessThanOrEqual(MAX_PARTS);
});

test('no loop depends on a value from outside', () => {
  for (const source of [VERTEX, FRAGMENT]) {
    expect(source).toContain('precision highp float;');
    for (const [, condition] of source.matchAll(/for\s*\([^;]*;([^;]*);/g)) expect(condition).not.toMatch(/u_/);
  }
});
