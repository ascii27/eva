// The mouth for each sound lipsync.ts hears. Every size is from the prototype's SHAPE table (rig.js), which goes by
// letter; the letter each one came from is beside it.
import type { MouthShape } from '../behaviour/performer';

export type VisemeKey = 'sil' | 'MBP' | 'AA' | 'AH' | 'EE' | 'IH' | 'OH' | 'OO' | 'DT' | 'FV' | 'L' | 'K' | 'TH';

const A: MouthShape = { open: 0.85, width: 1.05 };
/** Any letter the prototype has no shape for. */
const OTHER: MouthShape = { open: 0.22, width: 0.95 };

const SHAPES: Record<VisemeKey, MouthShape> = {
  sil: { open: 0, width: 1 },
  MBP: { open: 0, width: 0.9 }, // m
  AA: A,
  AH: A,
  EE: { open: 0.35, width: 1.25 }, // i
  IH: { open: 0.5, width: 1.2 }, // e
  OH: { open: 0.72, width: 0.62 }, // o
  OO: { open: 0.4, width: 0.5 }, // u
  DT: OTHER,
  FV: { open: 0.12, width: 1 }, // f
  L: OTHER,
  K: OTHER,
  TH: OTHER,
};

export function shapeOf(v: VisemeKey): MouthShape {
  return SHAPES[v];
}
