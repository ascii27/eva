// The voices she can have: her own, recorded, which the girls chose on Dec 27 (recorded.ts); four made younger, which the girls chose from samples (Dec 25), then the eight English ones
// the library ships.
export type VoiceId = 'buddy' | 'a' | 'c' | 'i' | 'd' | PlainVoiceId;
export type PlainVoiceId = 'heart' | 'river' | 'sarah' | 'adam' | 'michael' | 'santa' | 'emma' | 'daniel';

/** Kokoro's own voice files, in assets/voices. */
export type VoiceFile = 'af_heart' | 'af_bella' | 'af_sky' | 'jf_nezumi';

export interface Tuning {
  /** Kokoro's own: over 1 is faster. */
  speed: number;
  /** How much higher the sound is played; 100 is a semitone. */
  cents: number;
  /** How much of the first voice is in the mix, 0 to 1. */
  share: number;
  /** How much of each face is heard, 0 to 1.5. */
  feeling: number;
}

export interface Recipe extends Omit<Tuning, 'feeling'> {
  a: VoiceFile;
  b?: VoiceFile;
}

export interface Voice {
  id: VoiceId;
  label: string;
  accent: 'American' | 'British' | 'Younger' | 'Her own';
  /** Passed a listening test in Japanese. Heart did in Eva; the others have not been heard yet. */
  japanese: boolean;
  recipe?: Recipe;
}

export const VOICES: readonly Voice[] = [
  // For whatever is not recorded she has Voice A's.
  { id: 'buddy', label: 'Buddy', accent: 'Her own', japanese: true, recipe: { a: 'af_heart', share: 1, speed: 1.12, cents: 200 } },
  { id: 'a', label: 'Voice A', accent: 'Younger', japanese: true, recipe: { a: 'af_heart', share: 1, speed: 1.12, cents: 200 } },
  { id: 'c', label: 'Voice C', accent: 'Younger', japanese: false, recipe: { a: 'af_bella', share: 1, speed: 1.12, cents: 200 } },
  { id: 'i', label: 'Voice I', accent: 'Younger', japanese: false, recipe: { a: 'jf_nezumi', b: 'af_heart', share: 0.5, speed: 1.12, cents: 200 } },
  { id: 'd', label: 'Voice D', accent: 'Younger', japanese: false, recipe: { a: 'af_sky', b: 'af_bella', share: 0.7, speed: 1.12, cents: 450 } },
  { id: 'heart', label: 'Heart', accent: 'American', japanese: true },
  { id: 'river', label: 'River', accent: 'American', japanese: false },
  { id: 'sarah', label: 'Sarah', accent: 'American', japanese: false },
  { id: 'adam', label: 'Adam', accent: 'American', japanese: false },
  { id: 'michael', label: 'Michael', accent: 'American', japanese: false },
  { id: 'santa', label: 'Santa', accent: 'American', japanese: false },
  { id: 'emma', label: 'Emma', accent: 'British', japanese: false },
  { id: 'daniel', label: 'Daniel', accent: 'British', japanese: false },
];

export function recipeOf(id: VoiceId): Recipe | undefined {
  return VOICES.find((v) => v.id === id)?.recipe;
}

/** How a voice sounds until someone changes it in the bench. */
export function tuningOf(id: VoiceId): Tuning {
  const { speed, cents, share } = recipeOf(id) ?? { speed: 1, cents: 0, share: 1 };
  return { speed, cents, share, feeling: 1 };
}

/** share of a, and the rest b. A voice file is a table of numbers, and a mix of two is a voice between them. */
export function blend(a: Float32Array, b: Float32Array, share: number): Float32Array {
  if (a.length !== b.length) throw new Error('these voices do not mix');
  return a.map((x, i) => share * x + (1 - share) * b[i]);
}
