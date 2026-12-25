// The bend: where a point of the painting goes for a given pose. Loose parts turn, then the head, then the body.
// Ported from rig.js (warp). shader.ts is the same thing in GLSL and is what draws her; this copy is for the tests and
// for the bench, which lays one over the other. Change both or neither.
import type { Pose } from './pose';
import type { CharacterDef } from './types';
import { clamp, lerp, smoothstep, type Weights } from './weights';

export interface Bend {
  pose: Pose;
  /** One per loose part, radians. */
  angles: readonly number[];
  /** -1 to 1. */
  breath: number;
  t: number;
  /** 1, or less when Reduce Motion is on. */
  calm: number;
}

export function warp(c: CharacterDef, b: Bend, x0: number, y0: number, w: Weights): [number, number] {
  const S = b.pose;
  let x = x0;
  let y = y0;
  for (let i = 0; i < c.parts.length; i++) {
    const k = w.p[i];
    if (k < 0.004) continue;
    const { piv } = c.parts[i];
    const X = x0 - piv[0];
    const Y = y0 - piv[1];
    const C = Math.cos(b.angles[i]);
    const Z = Math.sin(b.angles[i]);
    x += k * (X * C - Y * Z - X);
    y += k * (X * Z + Y * C - Y);
  }
  if (c.brows && w.h > 0.5) {
    for (const [bx, by, br] of c.brows) {
      const d = Math.hypot(x0 - bx, y0 - by);
      if (d >= br) continue;
      // The prototype's edges run downwards: 1 at the brow, 0 at its radius.
      const k = smoothstep(br, br * 0.55, d);
      const side = bx < c.mid[0] ? -1 : 1;
      y += k * (S.browY * 0.8 + (x0 - bx) * side * S.browA * 0.42);
    }
  }
  if (w.h > 0.002) {
    const h = w.h;
    const puff = S.puff * 5 * Math.exp(-(((y0 - c.cheeks[0][1] - 6) / 26) ** 2)) * w.dome;
    x += h * (S.yaw * (17 * w.dome - 9 * w.rim) + puff * Math.sign(x0 - c.mid[0]) * 1.6);
    y += h * (S.pitch * (13 * w.dome - 6 * w.rim));
    const a = S.tilt + S.lean * 0.4;
    const X = (x - c.neck[0]) * (1 - S.sq * 0.6);
    const Y = (y - c.neck[1]) * (1 + S.sq * 0.8);
    const nx = c.neck[0] + X * Math.cos(a) - Y * Math.sin(a) + S.hx * 2.2;
    const ny = c.neck[1] + X * Math.sin(a) + Y * Math.cos(a) + S.hy * 2 - b.breath * 2.2;
    x = lerp(x, nx, h);
    y = lerp(y, ny, h);
  }
  const f = c.foot;
  const up = clamp((f[1] - y) / (f[1] - c.neck[1]), 0, 2.5);
  const held = c.float ? 1 : smoothstep(0, 0.5, up);
  const g = 1 + S.grow;
  const chest = Math.exp(-(((y0 - (c.neck[1] + f[1]) / 2) / 60) ** 2)) * (1 - w.h);
  return [
    f[0] + (x - f[0]) * (1 + b.breath * 0.012 * chest) * g + S.lean * up * 62,
    f[1] + (y - f[1]) * (1 - S.sq * 0.12) * g + S.by * 2.2 * held + (c.float ? Math.sin(b.t * 1.7) * 7 * b.calm : 0),
  ];
}
