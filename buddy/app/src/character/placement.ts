// Where she stands on the stage. From rig.js (fit).
import type { CharacterArt, CharacterDef } from './types';

/** Multiply by scale, then add x and y, to get points on the stage. */
export interface Placement {
  scale: number;
  x: number;
  y: number;
}

/** The painting on a stage of w × h points. */
export function placement(c: CharacterDef, a: CharacterArt, w: number, h: number): Placement {
  const hover = c.float ? 18 : 0;
  const scale = Math.min((w - 14) / a.w, (h - 70 - hover) / a.h);
  return {
    scale,
    x: w / 2 - (a.w * scale) / 2 + (c.id === 'mochi' ? -4 : 0),
    y: h - a.h * scale + (c.float ? -14 : 9),
  };
}

/** The prototype's 0..200 stage units, which touches and floating hearts are measured in. */
export function stagePlacement(w: number, h: number): Placement {
  const scale = Math.min(w / 236, (h - 52) / 200);
  return { scale, x: w / 2 - 100 * scale, y: h - 226 * scale };
}
