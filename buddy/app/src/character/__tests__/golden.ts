// Numbers from the approved prototype; see buddy/design/prototype/golden.mjs.
import type { CharacterId, Vec } from '../types';
import type { FaceName, Pose } from '../pose';
import json from '../../../../design/prototype/golden.json';

type PoseId = 'rest' | 'joy' | 'sad' | 'turned';
export const POSES: PoseId[] = ['rest', 'joy', 'sad', 'turned'];
export const IDS: CharacterId[] = ['luna', 'mochi', 'spark', 'stella'];

export const golden = json as unknown as {
  weights: Record<CharacterId, { at: Vec; h: number; dome: number; rim: number; p: number[] }[]>;
  warp: Record<CharacterId, Record<PoseId, [number, number][]>>;
  /** Angles at every 20th step. */
  physics: Record<CharacterId, number[][]>;
  /** The pose at every 30th step. */
  springs: Record<Extract<FaceName, 'joy' | 'sad' | 'surprised'>, Pose[]>;
  poses: Record<PoseId, Partial<Pose>>;
};
