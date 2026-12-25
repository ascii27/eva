// Points to triangles: the few shapes her mouth, lashes, tears and hearts are made of.
import type { Vec } from './types';

export interface Mesh {
  xy: number[];
  /** Colour already multiplied by alpha, 0..1. */
  rgba: number[];
  index: number[];
}

/** Points sampled along each curve. */
export const CURVE_POINTS = 16;
const ROUND = 24;

type Rgba = readonly [number, number, number, number];
const parsed = new Map<string, Rgba>();

/** '#RRGGBB' to 0..1, multiplied by alpha. */
export function premultiplied(hex: string, alpha = 1): Rgba {
  let c = parsed.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
    parsed.set(hex, c);
  }
  return alpha === 1 ? c : [c[0] * alpha, c[1] * alpha, c[2] * alpha, alpha];
}

const empty = (): Mesh => ({ xy: [], rgba: [], index: [] });

function add(m: Mesh, x: number, y: number, c: Rgba): number {
  m.xy.push(x, y);
  m.rgba.push(c[0], c[1], c[2], c[3]);
  return m.xy.length / 2 - 1;
}

export function quadratic(a: Vec, c: Vec, b: Vec, points = CURVE_POINTS): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < points; i++) {
    const t = i / (points - 1);
    const u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return out;
}

export function cubic(a: Vec, c: Vec, d: Vec, b: Vec, points = CURVE_POINTS): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < points; i++) {
    const t = i / (points - 1);
    const u = 1 - t;
    const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    out.push([p * a[0] + q * c[0] + r * d[0] + s * b[0], p * a[1] + q * c[1] + r * d[1] + s * b[1]]);
  }
  return out;
}

/** A filled shape, as vertical strips. Points run top, bottom, top, bottom from left to right. */
export function columnMesh(x: number[], top: number[], bottom: number[], colour: string, alpha = 1): Mesh {
  const m = empty();
  const c = premultiplied(colour, alpha);
  for (let i = 0; i < x.length; i++) {
    const a = add(m, x[i], top[i], c);
    add(m, x[i], bottom[i], c);
    if (i > 0) m.index.push(a - 2, a - 1, a, a, a - 1, a + 1);
  }
  return m;
}

/** A filled outline that can be seen whole from its centre: stars, hearts, drops. */
export function fanMesh(centre: Vec, outline: readonly Vec[], colour: string, alpha = 1): Mesh {
  const m = empty();
  const c = premultiplied(colour, alpha);
  add(m, centre[0], centre[1], c);
  outline.forEach((p, i) => {
    add(m, p[0], p[1], c);
    m.index.push(0, i + 1, ((i + 1) % outline.length) + 1);
  });
  return m;
}

export function circle(x: number, y: number, r: number): Vec[] {
  return Array.from({ length: ROUND }, (_, i): Vec => {
    const a = (i / ROUND) * Math.PI * 2;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
}

export const discMesh = (x: number, y: number, r: number, colour: string, alpha = 1): Mesh =>
  fanMesh([x, y], circle(x, y, r), colour, alpha);

/** An oval that fades to clear at its rim. */
export function blobMesh(r: Vec, inner: string, innerAlpha: number): Mesh {
  const m = fanMesh([0, 0], circle(0, 0, 1).map(([x, y]): Vec => [x * r[0], y * r[1]]), inner, 0);
  premultiplied(inner, innerAlpha).forEach((v, i) => (m.rgba[i] = v));
  return m;
}

/** Turns sharper than this (radians) get a round join; gentler ones share their edge points, so nothing overlaps. */
const SHARP = 0.6;

/** A line of even width with round joins and caps. Closed when it ends where it began. */
export function strokeMesh(points: readonly Vec[], width: number, colour: string, alpha = 1): Mesh {
  const m = empty();
  const c = premultiplied(colour, alpha);
  const r = width / 2;
  const p = points.filter((q, i) => i === 0 || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 1e-4);
  if (p.length === 0) return m;
  if (p.length === 1) return discMesh(p[0][0], p[0][1], r, colour, alpha);

  const last = p.length - 1;
  const closed = p.length > 3 && Math.hypot(p[0][0] - p[last][0], p[0][1] - p[last][1]) < 1e-4;
  /** Direction of each segment, as an angle. The left edge is a quarter turn on from it. */
  const heading: number[] = [];
  for (let i = 0; i < last; i++) heading.push(Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]));

  const at = (q: Vec, a: number, d: number) => add(m, q[0] + Math.cos(a) * d, q[1] + Math.sin(a) * d, c);
  /** A pie slice around `q` from one angle through `sweep`. */
  const slice = (q: Vec, from: number, sweep: number) => {
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 8)));
    const centre = add(m, q[0], q[1], c);
    let before = at(q, from, r);
    for (let i = 1; i <= n; i++) {
      const next = at(q, from + (sweep * i) / n, r);
      m.index.push(centre, before, next);
      before = next;
    }
  };
  const quarter = Math.PI / 2;
  /** Left and right edge points where segment `before` meets segment `after`: [ends the first, starts the second]. */
  const join = (q: Vec, before: number, after: number): [[number, number], [number, number]] => {
    let turn = heading[after] - heading[before];
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(turn) < SHARP) {
      const a = heading[before] + turn / 2 + quarter;
      const d = r / Math.cos(turn / 2);
      const edge: [number, number] = [at(q, a, d), at(q, a, -d)];
      return [edge, edge];
    }
    const outer = turn > 0 ? -quarter : quarter;
    slice(q, heading[before] + outer, turn);
    const edges = (i: number): [number, number] => [at(q, heading[i] + quarter, r), at(q, heading[i] + quarter, -r)];
    return [edges(before), edges(after)];
  };

  const seam = closed ? join(p[0], last - 1, 0) : null;
  let start: [number, number];
  if (seam) start = seam[1];
  else {
    slice(p[0], heading[0] + quarter, Math.PI);
    start = [at(p[0], heading[0] + quarter, r), at(p[0], heading[0] + quarter, -r)];
  }
  for (let i = 0; i < last; i++) {
    let end: [number, number];
    let next = start;
    if (i < last - 1) [end, next] = join(p[i + 1], i, i + 1);
    else if (seam) end = seam[0];
    else {
      end = [at(p[last], heading[i] + quarter, r), at(p[last], heading[i] + quarter, -r)];
      slice(p[last], heading[i] - quarter, Math.PI);
    }
    m.index.push(start[0], start[1], end[0], end[0], start[1], end[1]);
    start = next;
  }
  return m;
}

/** Several shapes as one, painted in order. */
export function merge(...meshes: Mesh[]): Mesh {
  const m = empty();
  for (const s of meshes) {
    const base = m.xy.length / 2;
    for (const v of s.xy) m.xy.push(v);
    for (const v of s.rgba) m.rgba.push(v);
    for (const i of s.index) m.index.push(base + i);
  }
  return m;
}

/** Scale, then turn, in place. */
export function transform(m: Mesh, scale: number, angle = 0): Mesh {
  const c = Math.cos(angle) * scale;
  const s = Math.sin(angle) * scale;
  for (let i = 0; i < m.xy.length; i += 2) {
    const [x, y] = [m.xy[i], m.xy[i + 1]];
    m.xy[i] = x * c - y * s;
    m.xy[i + 1] = x * s + y * c;
  }
  return m;
}
