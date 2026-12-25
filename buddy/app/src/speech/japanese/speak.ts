// Copied from Eva's src/speech/japanese/speak.ts at 51e56a7.
// Japanese text → phonemes for kokoro.ts, with the device's reader (ASC-199).
// Kept apart from phonemize.ts so the pure pipeline stays free of the native
// module and runs under jest and node.

import { japanesePhonemes } from './phonemize';
import { deviceReader } from './reading';

/** Something Kokoro can say: at least one letter, not only punctuation. */
const SAYABLE = /[a-zɑ-ʒβθχ]/;

/** The phonemes for a Japanese run, or '' when there is nothing in it to say. */
export function phonemesFor(text: string): string {
  const { phonemes, unread } = japanesePhonemes(text, deviceReader());
  if (unread && __DEV__) console.log(`[kokoro] no reading for "${unread}" (build without EvaReading?)`);
  return SAYABLE.test(phonemes) ? phonemes : '';
}
