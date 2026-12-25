import { expect, test } from '@jest/globals';
import { blobMesh, columnMesh, discMesh, premultiplied, strokeMesh, type Mesh } from '../shapes';

function check(m: Mesh) {
  const points = m.xy.length / 2;
  expect(m.rgba).toHaveLength(points * 4);
  expect(m.index.length % 3).toBe(0);
  for (const i of m.index) expect(i >= 0 && i < points && Number.isInteger(i)).toBe(true);
  for (const v of [...m.xy, ...m.rgba]) expect(Number.isFinite(v)).toBe(true);
}

test('columns: two points each and two triangles between neighbours', () => {
  const m = columnMesh([0, 1, 2, 3], [0, 0, 0, 0], [1, 2, 2, 1], '#ff0000');
  check(m);
  expect(m.xy).toHaveLength(4 * 2 * 2);
  expect(m.index).toHaveLength(6 * 3);
});

test('columns of no height are still sound', () => {
  check(columnMesh([0, 1], [5, 5], [5, 5], '#ff0000'));
});

test('colours are multiplied by their alpha', () => {
  expect(premultiplied('#ff8000', 0.5)).toEqual([0.5, 128 / 510, 0, 0.5]);
});

test('a stroke is as wide as asked, with round ends', () => {
  const m = strokeMesh([[0, 0], [10, 0]], 4, '#000000');
  check(m);
  const xs = m.xy.filter((_, i) => i % 2 === 0);
  const ys = m.xy.filter((_, i) => i % 2 === 1);
  expect(Math.min(...xs)).toBeCloseTo(-2, 1);
  expect(Math.max(...xs)).toBeCloseTo(12, 1);
  expect(Math.min(...ys)).toBeCloseTo(-2, 5);
  expect(Math.max(...ys)).toBeCloseTo(2, 5);
});

test('a sharp corner is rounded, not spiked, on open and closed lines', () => {
  const open = strokeMesh([[0, 0], [10, 0], [0, 1]], 4, '#000000');
  const closed = strokeMesh([[0, 0], [10, 0], [0, 1], [0, 0]], 4, '#000000');
  for (const m of [open, closed]) {
    check(m);
    expect(Math.max(...m.xy.filter((_, i) => i % 2 === 0))).toBeLessThan(12.01);
  }
});

test('repeated points and a line of one point do not break a stroke', () => {
  check(strokeMesh([[1, 1], [1, 1], [2, 2], [2, 2]], 3, '#000000'));
  check(strokeMesh([[1, 1], [1, 1]], 3, '#000000'));
});

test('a blob is solid in the middle and clear at the rim', () => {
  const m = blobMesh([30, 18], '#ff5c8c', 0.55);
  check(m);
  expect(m.rgba[3]).toBeCloseTo(0.55);
  for (let i = 7; i < m.rgba.length; i += 4) expect(m.rgba[i]).toBe(0);
});

test('a disc reaches its radius', () => {
  const m = discMesh(3, 4, 2, '#ffffff');
  check(m);
  expect(Math.max(...m.xy.filter((_, i) => i % 2 === 0))).toBeCloseTo(5, 5);
});
