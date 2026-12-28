// What is drawn over the painting: mouth, lashes, brows, blush, tears, sparkles, and the hearts that float up.
// Ported from rig.js (lidOf, arcOf, lidLine, lash, mouth, extras, heart, star4, drawBits). The numbers are its numbers.
import type { Pose } from './pose';
import {
  blobMesh,
  circle,
  columnMesh,
  cubic,
  CURVE_POINTS,
  discMesh,
  fanMesh,
  merge,
  quadratic,
  strokeMesh,
  transform,
  type Mesh,
} from './shapes';
import type { CharacterArt, CharacterDef, EyeArt, Vec } from './types';
import { clamp, lerp } from './weights';

export const INK = '#2B1B4D';

/** A shape stuck to the painting at `at`; the mesh is relative to that point and moves as the painting does there. */
export interface Feature {
  at: Vec;
  mesh: Mesh;
}

export interface EyeState {
  /** 1 open, 0 shut. */
  lid: number;
  /** 1 when shut into a smile. */
  arc: number;
  /** The lid's edge across the eye, y = a + b·x² + c·x from its centre. Null when there is no lid to draw. */
  lidLine: [number, number, number] | null;
}

function lidOf(e: EyeArt, p: Pose, blink: number): number {
  return clamp(p.open * blink * (1 - clamp(p.happy * 2)) * (e.side > 0 ? 1 - p.wink : 1), 0, 1.05);
}

const arcOf = (e: EyeArt, p: Pose): number => clamp(p.happy * 2 - 1 + (e.side > 0 ? p.wink : 0));

/** From the painted lash line down to shut, or up into a smile. */
function lidLine(e: EyeArt, p: Pose, lid: number, arc: number): [number, number, number] {
  const [rx, ry] = e.r;
  const k = clamp(1 - lid);
  return [
    lerp(-ry - 6, lerp(ry * 0.36, -ry * 0.2, arc), k),
    lerp(ry * 0.55, lerp(-ry * 0.3, ry * 0.52, arc), k) / (rx * rx),
    e.side * p.browA * 0.62 * clamp(k * 3) * (1 - arc),
  ];
}

export function eyeState(c: CharacterDef, e: EyeArt, p: Pose, blink: number): EyeState {
  const lid = lidOf(e, p, blink);
  const arc = arcOf(e, p);
  // Spark's eyes are lights: they squash instead of being covered.
  return { lid, arc, lidLine: c.led || lid > 0.97 ? null : lidLine(e, p, lid, arc) };
}

function star4(x: number, y: number, r: number): Vec[] {
  return Array.from({ length: 8 }, (_, i): Vec => {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const q = i % 2 ? r * 0.32 : r;
    return [x + q * Math.cos(a), y + q * Math.sin(a)];
  });
}

const close = (outline: Vec[]): Vec[] => [...outline, outline[0]];

function lash(c: CharacterDef, e: EyeArt, p: Pose, blink: number): Mesh | null {
  const lid = lidOf(e, p, blink);
  if (lid > 0.93) return null;
  const arc = arcOf(e, p);
  const [a, b, d] = lidLine(e, p, lid, arc);
  const y = (x: number) => a + b * x * x + d * x;
  const R = e.r[0] * lerp(1, 0.93, clamp(1 - lid));
  const s = e.side;

  if (c.led) {
    const line = Array.from({ length: 17 }, (_, i): Vec => {
      const x = ((i - 8) / 8) * R * 0.85;
      return [x, y(x) - 2];
    });
    const glow = 0.25 * clamp((0.93 - lid) * 4);
    return transform(merge(strokeMesh(line, 15, c.led, glow), strokeMesh(line, 7, c.led)), p.wide);
  }

  const colour = c.lash ?? INK;
  const alpha = clamp((0.93 - lid) * 9);
  const thick = lerp(6.5, 4.2, arc) * (e.r[0] / 34);
  const xs: number[] = [];
  const top: number[] = [];
  const bottom: number[] = [];
  for (let i = -10; i <= 10; i++) {
    const u = i / 10;
    xs.push(u * R);
    bottom.push(y(u * R) + 1.2);
    top.push(y(u * R) + 1 - thick * (1 - u * u * 0.82) * (1 + s * u * 0.25));
  }
  const outline: Vec[] = [
    ...xs.map((x, i): Vec => [x, bottom[i]]),
    ...xs.map((x, i): Vec => [x, top[i]]).reverse(),
  ];
  const X = s * R;
  const flick = quadratic([X * 0.97, y(X) - 1], [X + s * 5, y(X) - 1], [X + s * 8, y(X) - 6]);
  const flick2 = quadratic([X * 0.8, y(X * 0.8) - 3], [X * 0.8 + s * 5, y(X * 0.8) - 6], [X * 0.8 + s * 7, y(X * 0.8) - 11]);
  return transform(
    merge(
      columnMesh(xs, top, bottom, colour, alpha),
      strokeMesh(close(outline), 1.6, colour, alpha),
      strokeMesh(flick, 2.8, colour, alpha),
      strokeMesh(flick2, 2.8, colour, alpha),
    ),
    p.wide,
  );
}

/** y of a left-to-right line of points at x. */
function heightAt(line: readonly Vec[], x: number): number {
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1];
    const [x1, y1] = line[i];
    if (x <= x1) return x1 === x0 ? y1 : lerp(y0, y1, clamp((x - x0) / (x1 - x0)));
  }
  return line[line.length - 1][1];
}

interface Opening {
  xs: number[];
  top: number[];
  bottom: number[];
  outline: Vec[];
}

/** An open mouth from its upper lip and its jaw, both left to right and sharing their corners. */
function opening(lip: Vec[], jaw: Vec[]): Opening {
  // Its own points: the jaw is steepest at the corners, and that is where they are closest together.
  const [left, right] = [jaw[0][0], jaw[jaw.length - 1][0]];
  let x = left;
  const xs = jaw.map((q) => (x = clamp(q[0], x, right)));
  const top = xs.map((v) => heightAt(lip, v));
  // A sad, nearly shut mouth crosses its own lip; shut is as far as it goes.
  const bottom = jaw.map((q, i) => Math.max(q[1], top[i]));
  return { xs, top, bottom, outline: close([...lip, ...[...jaw].reverse()]) };
}

/** The jaw as two mirrored curves, left to right. `side` and `low` are the control points of the right half. */
function jawCurve(left: Vec, right: Vec, side: Vec, low: Vec, chin: number): Vec[] {
  return [
    ...cubic(left, [-side[0], side[1]], [-low[0], low[1]], [0, chin]),
    ...cubic([0, chin], low, side, right).slice(1),
  ];
}

/** The prototype clips the tongue to the mouth; here its top and bottom are limited to the mouth's. */
function tongueMesh(o: Opening, y: number, rx: number, ry: number, colour: string): Mesh {
  const left = Math.max(-rx, o.xs[0]);
  const right = Math.min(rx, o.xs[o.xs.length - 1]);
  const line = (ys: number[]): Vec[] => o.xs.map((x, i): Vec => [x, ys[i]]);
  const [lip, jaw] = [line(o.top), line(o.bottom)];
  const xs: number[] = [];
  const top: number[] = [];
  const bottom: number[] = [];
  for (let i = 0; i < CURVE_POINTS; i++) {
    const x = lerp(left, right, i / (CURVE_POINTS - 1));
    const half = ry * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
    const [hi, lo] = [heightAt(lip, x), heightAt(jaw, x)];
    xs.push(x);
    top.push(clamp(y - half, hi, lo));
    bottom.push(clamp(y + half, hi, lo));
  }
  return columnMesh(xs, top, bottom, colour);
}

function mouth(c: CharacterDef, p: Pose): Mesh[] {
  const m = c.mouth;
  const o = clamp(p.mo, 0, 1.15);
  const sm = p.smile;
  const w = m.w * p.mw;
  const h = o * m.h;
  const open = o >= 0.07;

  if (m.kind === 'led') {
    const W = w * 0.95;
    if (!open) {
      const line = quadratic([-W, -sm * 4], [0, sm * 13], [W, -sm * 4]);
      return [strokeMesh(line, 14, m.line, 0.22), strokeMesh(line, 6, m.line)];
    }
    const [left, right]: Vec[] = [[-W, -sm * 3], [W, -sm * 3]];
    const s = opening(quadratic(left, [0, -sm], right), jawCurve(left, right, [W, h * 0.8], [W * 0.5, h], h));
    return [
      strokeMesh(s.outline, 14, m.line, 0.22),
      strokeMesh(s.outline, 6, m.line),
      columnMesh(s.xs, s.top, s.bottom, m.in),
    ];
  }

  const filled = (s: Opening): Mesh[] => [
    columnMesh(s.xs, s.top, s.bottom, m.in),
    tongueMesh(s, h + 2, w * 0.72, Math.max(4, h * 0.6), m.tongue ?? m.in),
    strokeMesh(s.outline, 2.6, m.line),
  ];

  if (m.kind === 'girl') {
    if (!open) return [strokeMesh(quadratic([-w * 0.72, -sm * 3], [0, sm * 11], [w * 0.72, -sm * 3]), 3, m.line)];
    const [left, right]: Vec[] = [[-w, -sm * 6], [w, -sm * 7]];
    return filled(
      opening(quadratic(left, [0, -sm * 3 - o * 3], right), jawCurve(left, right, [w * 1.02, h * 0.55], [w * 0.55, h], h)),
    );
  }

  // The little w of a muzzle, with the jaw dropping under it.
  const d = sm * (sm < 0 ? 5.5 : 9);
  const k = w * 0.6;
  const muzzle = strokeMesh(
    [
      ...cubic([-w, -d * 0.75], [-w * 0.8, d * 0.95], [-w * 0.2, d * 0.95], [0, -3]),
      ...cubic([0, -3], [w * 0.2, d * 0.95], [w * 0.8, d * 0.95], [w, -d * 0.75]).slice(1),
    ],
    3,
    m.line,
  );
  if (!open) return [muzzle];
  const [left, right]: Vec[] = [[-k, d * 0.42], [k, d * 0.42]];
  const lip = [
    ...quadratic(left, [-k * 0.4, d * 0.7], [0, -3]),
    ...quadratic([0, -3], [k * 0.4, d * 0.7], right).slice(1),
  ];
  return [...filled(opening(lip, jawCurve(left, right, [k * 0.95, h * 0.7], [k * 0.5, h + 2], h + 2))), muzzle];
}

function tear(c: CharacterDef, e: EyeArt, p: Pose, t: number): Mesh {
  const s = clamp((p.tear - 0.25) * 1.4);
  const wob = Math.sin(t * 3) * 0.6;
  const [x, y] = [e.side * e.r[0] * 0.5, e.r[1] * 0.85];
  const end = 9 * s + wob;
  const outline = [
    ...cubic([0, -11 * s], [9 * s, 1], [8 * s, end], [0, end]),
    ...cubic([0, end], [-8 * s, end], [-9 * s, 1], [0, -11 * s]).slice(1, -1),
  ].map((q): Vec => [x + q[0], y + q[1]]);
  return merge(
    fanMesh([x, y + 2 * s], outline, c.led ?? '#BDE9FF'),
    strokeMesh(close(outline), 1.6, c.led ? '#FFFFFF' : '#6FA8D8'),
    discMesh(x - 2 * s, y + 2 * s, 2 * s, '#FFFFFF'),
  );
}

/** Everything drawn on her face this frame, in painting order. */
export function faceFeatures(c: CharacterDef, a: CharacterArt, p: Pose, blink: number, t: number): Feature[] {
  const out: Feature[] = [];
  const add = (at: Vec, mesh: Mesh) => out.push({ at, mesh });

  const blush = clamp(p.blush + p.puff * 0.2, 0, 1.2);
  if (blush >= 0.03) {
    const r = 30 + p.puff * 5;
    for (const at of c.cheeks) add(at, blobMesh([r, r * 0.6], '#FF5C8C', 0.55 * blush));
  }

  c.browAt?.forEach((at, i) => {
    const s = i ? 1 : -1;
    const f = (x: number) => x * s * p.browA * 0.42 + p.browY * 0.6;
    const line = quadratic([-15, f(-15) + 2], [0, f(0) - 6], [15, f(15) + 2]);
    add(at, strokeMesh(line, 2.6, c.browLine ?? INK, 0.5 + 0.5 * clamp(p.brow)));
  });

  if (c.led && Math.abs(p.browA) > 0.2) {
    for (const e of a.eyes) {
      const y = -e.r[1] - 10;
      const lift = 15 * e.side * p.browA * 0.5;
      add(e.c, strokeMesh([[-15, y - lift], [15, y + lift]], 5, c.led, clamp(Math.abs(p.browA) * 1.8 - 0.3)));
    }
  }

  for (const e of a.eyes) {
    if (lidOf(e, p, blink) < 0.4) continue;
    if (p.shine > 0.2) {
      const alpha = clamp(p.shine);
      const twinkle = Math.sin(t * 9);
      const [x, y] = [p.gx * 5, p.gy * 4];
      const big = star4(x + 8, y - 4, (9 + twinkle * 2) * p.shine);
      const small = star4(x - 9, 12, (5 - twinkle * 1.5) * p.shine);
      add(e.c, merge(fanMesh([x + 8, y - 4], big, '#FFFFFF', alpha), fanMesh([x - 9, 12], small, '#FFFFFF', alpha)));
    }
    if (p.tear > 0.25) add(e.c, tear(c, e, p, t));
  }

  for (const e of a.eyes) {
    const mesh = lash(c, e, p, blink);
    if (mesh) add(e.c, mesh);
  }
  for (const mesh of mouth(c, p)) add(c.mouth.at, mesh);
  return out;
}

export type BitKind = 'heart' | 'star' | 'z' | 'note';

/** A heart, star, z or note floating up, in the prototype's 0..200 stage units. */
export interface Bit {
  kind: BitKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** Age and length of life, seconds. */
  a: number;
  life: number;
  spin: number;
}

function heart(r: number): Vec[] {
  const right = cubic([0, -r * 0.35], [r * 0.7, -r * 1.1], [r * 1.5, -r * 0.1], [0, r * 0.9]);
  return [...right, ...right.slice(1, -1).reverse().map(([x, y]): Vec => [-x, y])];
}

const inked = (centre: Vec, outline: Vec[], fill: string, width: number): Mesh =>
  merge(fanMesh(centre, outline, fill), strokeMesh(close(outline), width, INK));

/** The prototype types these as heavy letters, r × 2.6 high, inked 6 wide; here they are strokes of the same size. */
function lettered(lines: Vec[][], r: number): Mesh {
  const stem = r * 2.6 * 0.17;
  return merge(
    ...lines.map((l) => strokeMesh(l, stem + 6, INK)),
    ...lines.map((l) => strokeMesh(l, stem, '#FFD86B')),
  );
}

function bitMesh(b: Bit): Mesh {
  const r = b.r;
  switch (b.kind) {
    case 'heart':
      return inked([0, r * 0.1], heart(r), '#FF6F9F', 2.4);
    case 'star':
      return inked([0, 0], star4(0, 0, r * 1.2), '#FFF3A6', 2.2);
    case 'z':
      return lettered([[[-r * 0.5, -r * 1.2], [r * 0.5, -r * 1.2], [-r * 0.5, -r * 0.2], [r * 0.5, -r * 0.2]]], r);
    case 'note':
      return lettered(
        [
          close(circle(-r * 0.3, -r * 0.2, r * 0.18)),
          [[0, -r * 0.2], [0, -r * 1.9]],
          quadratic([0, -r * 1.9], [r * 0.2, -r * 1.4], [r * 0.7, -r * 1.2]),
        ],
        r,
      );
  }
}

/** Floating bits, in stage units. They are over the picture, not part of it. */
export function bitMeshes(bits: readonly Bit[]): Feature[] {
  return bits.map((b) => {
    const k = b.a / b.life;
    const scale = Math.min(1, b.a * 7) * (k > 0.75 ? (1 - k) * 4 : 1);
    return {
      at: [b.x + Math.sin(b.a * 5 + b.spin * 3) * 3, b.y],
      mesh: transform(bitMesh(b), scale, b.spin * 0.4 * Math.sin(b.a * 3)),
    };
  });
}

/** The three dots beside her head while she thinks, in stage units. */
export function thinkingDots(t: number): Feature[] {
  return [0, 1, 2].map((i) => ({
    at: [172 + i * 13, 34 - Math.max(0, Math.sin(t * 5 - i * 0.8)) * 6],
    mesh: inked([0, 0], circle(0, 0, 4.6), '#FFFFFF', 2.4),
  }));
}

/** The five stars twinkling behind her, in points of a w × h stage. */
export function skyStars(w: number, h: number, t: number): Feature[] {
  const stars = [[0.08, 0.3, 13], [0.92, 0.24, 15], [0.06, 0.8, 9], [0.94, 0.78, 11], [0.3, 0.17, 7]];
  return stars.map(([x, y, r], i) => ({
    at: [w * x, h * y],
    mesh: inked([0, 0], star4(0, 0, r * (0.75 + 0.3 * Math.sin(t * 1.7 + i * 2))), i % 2 ? '#FFFFFF' : '#FFF3A6', 2),
  }));
}
