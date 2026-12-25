import { expect, test } from '@jest/globals';
import { shapeOf } from '../visemes';

test('her lips meet for silence and for m, b and p', () => {
  expect(shapeOf('sil').open).toBe(0);
  expect(shapeOf('MBP').open).toBe(0);
});

test('open sounds open, round sounds are narrow, ee is wide', () => {
  expect(shapeOf('AA').open).toBeGreaterThanOrEqual(0.8);
  expect(shapeOf('AH').open).toBeGreaterThanOrEqual(0.8);
  expect(shapeOf('OO').width).toBeLessThan(0.6);
  expect(shapeOf('EE').width).toBeGreaterThan(1);
});
