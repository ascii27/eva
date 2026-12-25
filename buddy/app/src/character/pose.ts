// Her pose: about 30 numbers, each on its own spring, so nothing ever snaps.
// Ported from buddy/design/prototype/rig.js (N, FACES, STIFF, ZETA). The numbers are the approved ones.

export const NEUTRAL = {
  yaw: 0, pitch: 0, tilt: 0, hx: 0, hy: 0, lean: 0, by: 0, sq: 0, grow: 0,
  open: 1, wink: 0, happy: 0, wide: 1, gx: 0, gy: 0,
  brow: 0, browY: 0, browA: 0,
  smile: 0.9, mo: 0, mw: 1,
  blush: 0, shine: 0, tear: 0, puff: 0,
  ear: 0, arm: 0, tail: 0.25,
};

export type PoseKey = keyof typeof NEUTRAL;
export type Pose = Record<PoseKey, number>;

export type FaceName =
  | 'calm' | 'happy' | 'joy' | 'excited' | 'surprised' | 'sad' | 'care'
  | 'curious' | 'think' | 'shy' | 'proud' | 'pout' | 'sleepy' | 'wink';

export const FACES: Record<FaceName, Partial<Pose>> = {
  calm: {},
  happy: { smile: 1.2, wide: 1.03, blush: 0.35, ear: 0.1, tail: 0.6 },
  joy: { happy: 1, smile: 1.2, mo: 0.6, blush: 0.6, hy: -2, tilt: 0.05, tail: 1, ear: 0.12 },
  excited: { wide: 1.08, shine: 1, smile: 1.2, mo: 0.6, blush: 0.5, browY: -7, brow: 0.8, hy: -3, arm: 0.18, tail: 1.2, ear: 0.28 },
  surprised: { wide: 1.12, mo: 0.8, mw: 0.6, browY: -11, brow: 1, hy: -5, smile: 0.2, arm: 0.2, ear: 0.4, tail: 0, sq: 0.03 },
  sad: { browA: 0.9, browY: -2, brow: 1, open: 0.74, smile: -0.8, pitch: 0.8, tilt: 0.06, gy: 0.5, tear: 1, by: 3, ear: -0.42, arm: -0.18, tail: -0.3 },
  care: { browA: 0.6, browY: -3, brow: 0.9, open: 0.9, smile: 0.5, tilt: 0.1, pitch: 0.25, by: 1, ear: -0.2, grow: 0.03, tail: 0 },
  curious: { tilt: -0.15, wide: 1.06, brow: 0.8, browY: -8, smile: 0.6, mo: 0.14, mw: 0.6, yaw: 0.35, ear: 0.25, tail: 0.5 },
  think: { gx: 0.8, gy: -0.8, yaw: 0.7, pitch: -0.55, tilt: 0.09, brow: 0.8, browA: 0.15, browY: -3, smile: 0.15, mw: 0.62, ear: 0.08, arm: -0.08 },
  shy: { blush: 1.1, gx: -0.8, gy: 0.5, yaw: -0.6, tilt: -0.1, pitch: 0.5, smile: 0.8, open: 0.84, browA: 0.5, brow: 0.7, ear: -0.22, arm: -0.1, tail: 0.5 },
  proud: { happy: 1, smile: 1.15, pitch: -0.8, blush: 0.4, sq: 0.03, ear: 0.2, tail: 0.9 },
  pout: { puff: 1, browA: -0.7, browY: 3, brow: 1, smile: -0.55, mw: 0.62, yaw: -0.7, gx: 0.5, blush: 0.7, open: 0.84, ear: -0.12, tail: -0.2 },
  sleepy: { open: 0.32, smile: 0.4, mo: 0.1, mw: 0.5, pitch: 0.6, tilt: 0.11, by: 3, ear: -0.3, arm: -0.15, tail: 0 },
  wink: { wink: 1, smile: 1.2, mo: 0.5, tilt: 0.1, blush: 0.5, arm: 0.1, ear: 0.12, tail: 0.8 },
};

export const STIFFNESS: Partial<Pose> = {
  open: 900, wink: 500, mo: 700, mw: 500, gx: 320, gy: 320, happy: 260, tear: 14, blush: 26, shine: 60,
  lean: 55, tilt: 75, yaw: 70, pitch: 75, by: 80, hx: 80, hy: 120, sq: 230, ear: 110, arm: 130, tail: 30, grow: 50,
};
const STIFFNESS_DEFAULT = 120;

/** 1 settles without overshoot; less bounces. */
export const DAMPING: Partial<Pose> = { sq: 0.35, hy: 0.5, tilt: 0.62, yaw: 0.75, by: 0.5, ear: 0.42, arm: 0.5 };
const DAMPING_DEFAULT = 0.9;

export const POSE_KEYS = Object.keys(NEUTRAL) as PoseKey[];
// Worked out once: this loop runs 28 times a step, two steps a frame.
const K = POSE_KEYS.map((k) => STIFFNESS[k] ?? STIFFNESS_DEFAULT);
const D = POSE_KEYS.map((k, i) => 2 * Math.sqrt(K[i]) * (DAMPING[k] ?? DAMPING_DEFAULT));

export interface Springs {
  value: Pose;
  velocity: Pose;
}

export function newSprings(): Springs {
  const velocity = { ...NEUTRAL };
  for (const k of POSE_KEYS) velocity[k] = 0;
  return { value: { ...NEUTRAL }, velocity };
}

/** One step of `h` seconds towards `target`, in place. */
export function stepPose(s: Springs, target: Pose, h: number): void {
  for (let i = 0; i < POSE_KEYS.length; i++) {
    const k = POSE_KEYS[i];
    s.velocity[k] += ((target[k] - s.value[k]) * K[i] - s.velocity[k] * D[i]) * h;
    s.value[k] += s.velocity[k] * h;
  }
}

/** Longest frame that is played out; anything longer (a call banner, a slow load) is cut to this. */
export const MAX_FRAME = 0.05;

/** Cut a frame into steps of at most 1/120 s, which is what keeps stiff springs stable. */
export function advance(dt: number, step: (h: number) => void): void {
  const total = Math.min(MAX_FRAME, Math.max(0, dt));
  const steps = Math.max(1, Math.ceil(total * 120 - 1e-6));
  for (let i = 0; i < steps; i++) step(total / steps);
}
