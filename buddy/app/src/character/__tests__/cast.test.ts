import { expect, test } from '@jest/globals';
import { ART } from '../art';
import { CAST, WORLD } from '../cast';
import type { CharacterId } from '../types';

const IDS: CharacterId[] = ['luna', 'mochi', 'spark', 'stella'];
const PARTS: Record<CharacterId, number> = { luna: 6, mochi: 7, spark: 6, stella: 10 };

test.each(IDS)('%s has a left eye then a right eye, inside the picture', (id) => {
  const { box, eyes } = ART[id];
  expect(eyes.map((e) => e.side)).toEqual([-1, 1]);
  for (const e of eyes) {
    expect(e.box[0]).toBeGreaterThanOrEqual(box[0]);
    expect(e.box[1]).toBeGreaterThanOrEqual(box[1]);
    expect(e.box[0] + e.box[2]).toBeLessThanOrEqual(box[0] + box[2]);
    expect(e.box[1] + e.box[3]).toBeLessThanOrEqual(box[1] + box[3]);
  }
});

test.each(IDS)('%s keeps the prototype’s loose parts, within the shader’s limit of 12', (id) => {
  expect(CAST[id].id).toBe(id);
  expect(CAST[id].parts).toHaveLength(PARTS[id]);
  expect(CAST[id].parts.length).toBeLessThanOrEqual(12);
});

test('only Stella floats', () => {
  expect(IDS.filter((id) => CAST[id].float)).toEqual(['stella']);
});

test('every world has its seven colours', () => {
  for (const id of IDS) expect(WORLD[CAST[id].world]).toHaveLength(7);
});
