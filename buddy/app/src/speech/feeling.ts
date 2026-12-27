// How each face sounds. Kokoro reads every sentence in the same way and has no setting for feeling, so a sentence is
// made faster or slower, then played higher or lower, louder or softer, with a longer or shorter breath after it.
// These numbers are ours: the prototype has no voice.
import type { FaceName } from '../character/pose';

export interface Delivery {
  /** Times her own speed. */
  speed: number;
  /** Added to her own pitch; 100 is a semitone. */
  cents: number;
  /** Times the sound. */
  loud: number;
  /** Times the breath after the sentence. */
  pause: number;
}

const PLAIN: Delivery = { speed: 1, cents: 0, loud: 1, pause: 1 };

export const DELIVERY: Record<FaceName, Delivery> = {
  calm: PLAIN,
  happy: { speed: 1.03, cents: 50, loud: 1, pause: 0.9 },
  joy: { speed: 1.06, cents: 80, loud: 1.1, pause: 0.8 },
  excited: { speed: 1.12, cents: 150, loud: 1.2, pause: 0.6 },
  surprised: { speed: 1.08, cents: 190, loud: 1.2, pause: 1 },
  sad: { speed: 0.84, cents: -130, loud: 0.75, pause: 1.6 },
  care: { speed: 0.9, cents: -50, loud: 0.85, pause: 1.3 },
  curious: { speed: 1, cents: 90, loud: 1, pause: 1 },
  think: { speed: 0.9, cents: -30, loud: 0.9, pause: 1.5 },
  shy: { speed: 0.92, cents: 60, loud: 0.72, pause: 1.3 },
  proud: { speed: 0.97, cents: 40, loud: 1.1, pause: 1.1 },
  pout: { speed: 0.92, cents: -70, loud: 1, pause: 1.2 },
  sleepy: { speed: 0.8, cents: -160, loud: 0.7, pause: 1.8 },
  wink: { speed: 1.02, cents: 70, loud: 0.95, pause: 1 },
};

/** amount: 0 is none, 1 is all of it. */
export function deliveryOf(face: FaceName | null, amount: number): Delivery {
  const d = face ? DELIVERY[face] : PLAIN;
  const some = (x: number) => 1 + (x - 1) * amount;
  // + 0: no feeling is 0 cents, not -0.
  return { speed: some(d.speed), cents: d.cents * amount + 0, loud: some(d.loud), pause: some(d.pause) };
}
