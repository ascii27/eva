// The loose parts: ears, hair, arms and tails, each a small damped pendulum thrown about by whatever it hangs from.
// Ported from rig.js (physics).
import type { Pose } from './pose';
import type { CharacterDef } from './types';
import { clamp } from './weights';

export interface PartState {
  /** Angle, radians. */
  a: number;
  v: number;
  /** A twitch, fading away by itself. */
  flip: number;
  /** The pivot's last position and speed. Null until the first step. */
  px: number | null;
  py: number | null;
  vx: number;
  vy: number;
}

export function newParts(c: CharacterDef): PartState[] {
  return c.parts.map(() => ({ a: 0, v: 0, flip: 0, px: null, py: null, vx: 0, vy: 0 }));
}

export function stepParts(c: CharacterDef, s: PartState[], pose: Pose, t: number, calm: number, h: number): void {
  for (let i = 0; i < c.parts.length; i++) {
    const part = c.parts[i];
    const q = s[i];
    const onHead = part.on === 'head';

    // The pivot's own acceleration throws the loose end the other way.
    const px = onHead
      ? pose.hx * 2.2 + pose.lean * 70 + pose.yaw * -9 - (part.piv[1] - c.neck[1]) * pose.tilt
      : pose.lean * 30;
    const py = onHead ? pose.hy * 2 + pose.by * 2.2 : pose.by * 2.2;
    const vx = q.px === null ? 0 : (px - q.px) / h;
    const vy = q.py === null ? 0 : (py - q.py) / h;
    const ax = clamp((vx - q.vx) / h, -9e3, 9e3);
    const ay = clamp((vy - q.vy) / h, -9e3, 9e3);
    q.px = px;
    q.py = py;
    q.vx = vx;
    q.vy = vy;

    const dx = part.tip[0] - part.piv[0];
    const dy = part.tip[1] - part.piv[1];
    const side = part.piv[0] < c.mid[0] ? -1 : 1;
    let to = 0;
    let damping = 0.6;
    switch (part.use) {
      case 'hair':
        to = Math.sin(t * 1.25 + i * 1.9) * 0.035 * calm * part.amp + (onHead && dy > 0 ? -pose.tilt * 0.5 : 0);
        damping = 0.42;
        break;
      case 'earL':
      case 'earR':
        to = -side * pose.ear * 0.55 * (pose.ear < 0 ? 1.5 : 1) + q.flip;
        break;
      case 'flopL':
      case 'flopR':
        to = -side * pose.ear * 0.75 - pose.tilt * 0.45 + Math.sin(t * 1.25 + i) * 0.03 * calm + q.flip;
        damping = 0.42;
        break;
      case 'arm':
        to = -pose.arm * part.amp * 1.3 + Math.sin(t * 1.6 + i) * 0.02;
        break;
      case 'tail':
        to =
          Math.sin(t * (2.2 + Math.max(0, pose.tail) * 6)) * 0.13 * clamp(Math.abs(pose.tail) + 0.15) * calm +
          (pose.tail < 0 ? -pose.tail * 0.3 : 0);
        break;
    }
    q.flip *= Math.exp(-h * 9);
    const throwing = ((part.use === 'arm' ? 0.25 : 0.8) * (ax * dy - ay * dx)) / (dx * dx + dy * dy);
    q.v += ((to - q.a) * part.k + throwing - q.v * Math.sqrt(part.k) * damping) * h;
    q.a = clamp(q.a + q.v * h, -0.6, 0.6);
  }
}
