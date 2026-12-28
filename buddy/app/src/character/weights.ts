// How much each point of a painting follows the head and each loose part.
// Worked out once per point when a character loads. Ported from rig.js (step, inside, weigh).
import type { CharacterDef, Vec } from './types';

export interface Weights {
  /** 1 on the head, 0 on the body. */
  h: number;
  /** 1 in the middle of the face, fading outwards: what bulges as she turns. */
  dome: number;
  /** The opposite: what slides back as she turns. */
  rim: number;
  /** One per loose part. */
  p: number[];
}

export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

export function smoothstep(e0: number, e1: number, x: number): number {
  const k = clamp((x - e0) / (e1 - e0));
  return k * k * (3 - 2 * k);
}

/** Distance to a polygon's edge: positive inside, negative outside. */
function inside(poly: readonly Vec[], x: number, y: number): number {
  let distance = 1e9;
  let sign = -1;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    const vx = bx - ax;
    const vy = by - ay;
    const k = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy));
    distance = Math.min(distance, Math.hypot(x - ax - vx * k, y - ay - vy * k));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) sign = -sign;
  }
  return distance * sign;
}

export function weigh(c: CharacterDef, x: number, y: number): Weights {
  const u = (x - c.mid[0]) / c.face[0];
  const v = (y - c.mid[1]) / c.face[1];
  const r = u * u + v * v;
  return {
    h: smoothstep(-c.hsoft, c.hsoft, inside(c.head, x, y)),
    dome: Math.exp(-r * 1.1),
    rim: 1 - Math.exp(-r * 0.45),
    p: c.parts.map((q) => {
      const dx = q.tip[0] - q.piv[0];
      const dy = q.tip[1] - q.piv[1];
      const along = ((x - q.piv[0]) * dx + (y - q.piv[1]) * dy) / (dx * dx + dy * dy);
      return smoothstep(-q.soft * 0.5, q.soft, inside(q.poly, x, y)) * smoothstep(-0.05, 0.55, along);
    }),
  };
}
