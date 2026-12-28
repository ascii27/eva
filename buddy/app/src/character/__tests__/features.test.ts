import { expect, test } from '@jest/globals';
import { ART } from '../art';
import { CAST } from '../cast';
import { bitMeshes, eyeState, faceFeatures, type Bit, type BitKind, type Feature } from '../features';
import { FACES, NEUTRAL, type Pose } from '../pose';
import { premultiplied } from '../shapes';
import type { CharacterId } from '../types';

const face = (id: CharacterId, pose: Partial<Pose>, blink = 1): Feature[] =>
  faceFeatures(CAST[id], ART[id], { ...NEUTRAL, ...pose }, blink, 0);

/** Features drawn, at least partly, in one solid colour. */
const inColour = (features: Feature[], hex: string): Feature[] => {
  const want = premultiplied(hex);
  return features.filter(({ mesh }) => want.every((v, i) => Math.abs(mesh.rgba[i] - v) < 1e-6));
};

const eyes = ART.luna.eyes;
const eye = (i: number, pose: Partial<Pose>, blink = 1) => eyeState(CAST.luna, eyes[i], { ...NEUTRAL, ...pose }, blink);

test('an open eye has no lid over it', () => {
  expect(eye(0, {})).toEqual({ lid: 1, arc: 0, lidLine: null });
});

test('a happy eye closes into an arc', () => {
  expect(eye(0, { happy: 1 })).toMatchObject({ lid: 0, arc: 1 });
});

test('a wink closes only one eye', () => {
  expect(eye(0, { wink: 1 }).lid).toBe(1);
  expect(eye(1, { wink: 1 }).lid).toBe(0);
});

test('a blink closes the lid', () => {
  expect(eye(0, {}, 0).lid).toBe(0);
  expect(eye(0, {}, 0.5).lidLine).toHaveLength(3);
});

const mouths = (['luna', 'mochi', 'spark'] as const).flatMap((id) =>
  [0.1, 0.5, 1.1].flatMap((mo) => [-0.8, 0, 1.2].map((smile) => [id, mo, smile] as const)),
);

test.each(mouths)('%s: open %f, smile %f: the tongue stays in the mouth', (id, mo, smile) => {
  const c = CAST[id];
  const features = face(id, { mo, smile });
  const inside = inColour(features, c.mouth.in).filter((f) => f.at === c.mouth.at);
  expect(inside.length).toBeGreaterThan(0);
  if (!c.mouth.tongue) return;
  const [tongue] = inColour(features, c.mouth.tongue);
  // The filled mouth is columns: top, bottom, top, bottom, from left to right.
  const { xy } = inside[0].mesh;
  const limit = (x: number, row: 0 | 1): number => {
    for (let i = 0; i + 4 < xy.length; i += 4) {
      const x0 = xy[i];
      const x1 = xy[i + 4];
      if (x < x0 - 1e-6 || x > x1 + 1e-6) continue;
      const k = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
      return xy[i + row * 2 + 1] * (1 - k) + xy[i + row * 2 + 5] * k;
    }
    throw new Error(`the tongue is beside the mouth at ${x}`);
  };
  for (let i = 0; i < tongue.mesh.xy.length; i += 2) {
    const [x, y] = [tongue.mesh.xy[i], tongue.mesh.xy[i + 1]];
    expect(y).toBeGreaterThanOrEqual(limit(x, 0) - 0.5);
    expect(y).toBeLessThanOrEqual(limit(x, 1) + 0.5);
  }
});

test('a shut mouth is a line, with nothing inside it', () => {
  expect(inColour(face('luna', { mo: 0 }), CAST.luna.mouth.in)).toHaveLength(0);
  expect(inColour(face('luna', { mo: 0 }), CAST.luna.mouth.line)).toHaveLength(1);
});

test('tears and sparkles appear past their thresholds', () => {
  const plain = face('luna', {}).length;
  expect(face('luna', { tear: 0.25 })).toHaveLength(plain);
  expect(face('luna', { tear: 0.3 }).length).toBeGreaterThan(plain);
  expect(face('luna', { shine: 0.2 })).toHaveLength(plain);
  expect(face('luna', { shine: 0.3 }).length).toBeGreaterThan(plain);
});

test('a nearly shut eye has neither', () => {
  const shut = face('luna', { open: 0.39 }).length;
  expect(face('luna', { open: 0.39, tear: 1, shine: 1 })).toHaveLength(shut);
});

test('Spark has lights for a face: no lashes, one colour', () => {
  const led = premultiplied('#7FF3F4');
  const features = face('spark', { mo: 0.5 }, 0);
  expect(features.length).toBeGreaterThan(2);
  for (const { mesh } of features) {
    const a = mesh.rgba[3];
    for (let i = 0; i < 3; i++) expect(mesh.rgba[i]).toBeCloseTo(led[i] * a, 5);
  }
});

test('every face of every character gives sound meshes', () => {
  for (const id of Object.keys(CAST) as CharacterId[]) {
    for (const pose of Object.values(FACES)) {
      for (const blink of [0, 0.5, 1]) {
        for (const { mesh } of face(id, pose, blink)) {
          expect(mesh.xy.every(Number.isFinite) && mesh.rgba.every(Number.isFinite)).toBe(true);
          expect(Math.max(...mesh.index)).toBeLessThan(mesh.xy.length / 2);
        }
      }
    }
  }
});

test.each(['heart', 'star', 'z', 'note'] as BitKind[])('a %s is drawn where it has floated to', (kind) => {
  const bit: Bit = { kind, x: 50, y: 60, vx: 0, vy: 0, r: 8, a: 0.5, life: 1.5, spin: 0 };
  const [fill] = bitMeshes([bit]);
  expect(Math.abs(fill.at[0] - 50)).toBeLessThanOrEqual(3);
  expect(fill.at[1]).toBe(60);
  expect(fill.mesh.index.length).toBeGreaterThan(0);
});
