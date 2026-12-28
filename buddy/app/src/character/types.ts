// What a character is made of. No React here, or anywhere in this folder but Stage.tsx.
import type { Bit } from './features';
import type { Bend } from './warp';

export type Vec = readonly [number, number];
export type CharacterId = 'luna' | 'mochi' | 'spark' | 'stella';
export type WorldId = 'sakura' | 'starlight' | 'soda' | 'sunset';

/** What drives a loose part. */
export type PartUse = 'hair' | 'earL' | 'earR' | 'flopL' | 'flopR' | 'arm' | 'tail';

/** A piece of the painting that swings by itself, in the painting's own pixels. */
export interface Part {
  poly: readonly Vec[];
  /** Width of the outline's soft edge. */
  soft: number;
  piv: Vec;
  /** The loose end. */
  tip: Vec;
  /** Stiffness. */
  k: number;
  /** Whether it is thrown about by the head or the body. */
  on: 'head' | 'body';
  use: PartUse;
  amp: number;
}

export interface MouthDef {
  at: Vec;
  w: number;
  h: number;
  kind: 'girl' | 'muzzle' | 'led';
  line: string;
  in: string;
  tongue?: string;
}

export interface CharacterDef {
  id: CharacterId;
  name: string;
  world: WorldId;
  /** Colour of her button. */
  chip: string;
  /** Middle of the face, its radii, and where the head and the feet are held. */
  mid: Vec;
  face: Vec;
  neck: Vec;
  foot: Vec;
  mouth: MouthDef;
  head: readonly Vec[];
  hsoft: number;
  parts: readonly Part[];
  cheeks: readonly [Vec, Vec];
  /** Lash colour. Spark has none: her eyes are lights, coloured `led`. */
  lash?: string;
  led?: string;
  /** Painted brows that are bent: x, y, radius. */
  brows?: readonly (readonly [number, number, number])[];
  /** Brows that are drawn, for a character whose fringe hides the painted ones. */
  browAt?: readonly Vec[];
  browLine?: string;
  float: boolean;
}

export type Box = readonly [x: number, y: number, w: number, h: number];

export interface EyeArt {
  c: Vec;
  r: Vec;
  side: -1 | 1;
  box: Box;
  image: number;
}

export interface CharacterArt {
  w: number;
  h: number;
  /** The base image reaches past the painting by its outline. */
  box: Box;
  image: number;
  eyes: readonly EyeArt[];
}

/** Everything the renderer needs for one frame. */
export interface Scene {
  character: CharacterDef;
  bend: Bend;
  blink: number;
  bits: readonly Bit[];
  thinking: boolean;
  /** The bench: draw the same points as placed by warp.ts and by the shader. */
  compare?: boolean;
}

/** In the prototype's 0..200 stage units. */
export interface TouchEvent2 {
  kind: 'down' | 'move' | 'up';
  x: number;
  y: number;
  dx: number;
  dy: number;
}
