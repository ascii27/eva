// Copied from Eva's src/speech/japanese/reading.ts at 51e56a7.
// Thin I/O around the EvaReading native module (modules/eva-reading): iOS's
// own tokenizer reading kanji as kana (ASC-199). Lazy, like every native
// module here, so Expo Go and builds from before it still load — they read
// kana only (phonemize.ts's kanaReader) and skip the kanji they can't read.

import { kanaReader, type Reader, type ReadingToken } from './phonemize';

interface ReadingModule {
  read(text: string): { text: string; reading?: string }[];
}

let mod: ReadingModule | null | undefined;
function native(): ReadingModule | null {
  if (mod === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { requireOptionalNativeModule } = require('expo');
      const m = requireOptionalNativeModule('EvaReading') as ReadingModule | null;
      mod = m && typeof m.read === 'function' ? m : null;
    } catch {
      mod = null;
    }
  }
  return mod;
}

const nativeReader: Reader = {
  readsKanji: true,
  read(text) {
    try {
      const tokens = native()!.read(text);
      // The JS side relies on getting every character back; if a build ever
      // disagrees, read the text as kana rather than drop words.
      if (tokens.map((t) => t.text).join('') !== text) return kanaReader.read(text);
      return tokens.map((t): ReadingToken => ({ text: t.text, reading: t.reading || null }));
    } catch {
      return kanaReader.read(text);
    }
  },
};

/** The best reader this build has. */
export function deviceReader(): Reader {
  return native() ? nativeReader : kanaReader;
}
