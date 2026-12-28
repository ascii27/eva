// Copied from Eva's src/speech/japanese/phonemize.ts at 51e56a7.
// Japanese text → the phoneme string Kokoro speaks — no React, no I/O,
// unit-tested (ASC-199).
//
// The one thing this cannot do alone is read kanji: that needs a dictionary,
// which iOS already has (reading.ts asks CFStringTokenizer). It is passed in
// as a `Reader` so the whole pipeline runs under jest and the probes, and so
// a build without the native module still speaks every kana it is given
// (`kanaReader`) rather than nothing.
//
// Output follows misaki's layout — words separated by spaces, punctuation
// attached to the word before it — because the voices learned prosody from
// it, and it is filtered to Kokoro's vocab: a character outside it becomes an
// invalid token, which is exactly the click this ticket started from.

import { isKana, kanaToPhonemes, PUNCTUATION, toHiragana } from './kana';
import { numbersAsKanji, readNumbers } from './numbers';

export interface ReadingToken {
  /** The token as written. */
  text: string;
  /** Its reading in kana, when it needs one (kanji) and the reader knows it. */
  reading: string | null;
}

/** Cuts text into words and reads them. Must return every character of the input, in order. */
export interface Reader {
  read(text: string): ReadingToken[];
  /** Whether it can read kanji. Decides how numbers are written before reading. */
  readsKanji: boolean;
}

/** Kokoro's phoneme vocab (Constants.h kVocab), minus nothing. */
const VOCAB = new Set(
  ';:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ',
);

/** Stops take no space before them and one after; openers the reverse. */
const STOPS = new Set('!),.:;?”…—');
const OPENERS = new Set('(“');

/**
 * Particles written は/へ but said わ/え. A tokenizer reads the character
 * (は is "ha" in 母), so the particle has to be recognised by standing alone.
 */
const SPOKEN_AS: Record<string, string> = {
  は: 'わ',
  へ: 'え',
  では: 'でわ',
  には: 'にわ',
  とは: 'とわ',
  こんにちは: 'こんにちわ',
  こんばんは: 'こんばんわ',
};

/** Latin letters passed through as Kokoro letters (misaki keeps ASCII as-is). */
function latin(word: string): string {
  return word
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/g/g, 'ɡ');
}

/**
 * Long vowels a reading spells out but nobody says: iOS gives 東京 as
 * とうきょう where misaki (from a pronunciation dictionary) has とーきょー.
 * ょう/ゅう are long wherever they occur. o+う is long in a word written
 * all in kanji (on'yomi: 東京, 本当) or all in kana (もう, ありがとう),
 * but not in a kanji word with kana on the end: 思う is おもう, its う the
 * verb's ending. e+い only in all-kanji words (先生). Measured intelligible
 * either way (Whisper read 14/15 test sentences back without it); this is
 * for naturalness.
 */
const O_ROW = 'おこごそぞとどのほぼぽもよろょ';
const E_ROW = 'えけげせぜてでねへべぺめれ';
export type Spelling = 'kanji' | 'kana' | 'mixed';
export function lengthenVowels(reading: string, spelling: Spelling): string {
  let r = toHiragana(reading).replace(/([ょゅ])う/g, '$1ー');
  if (spelling !== 'mixed') r = r.replace(new RegExp(`([${O_ROW}])う`, 'g'), '$1ー');
  if (spelling === 'kanji') r = r.replace(new RegExp(`([${E_ROW}])い`, 'g'), '$1ー');
  return r;
}

const ALL_KANJI = /^[\u3400-\u9fff\uf900-\ufaff々〆ヵヶ]+$/;

function wordPhonemes(token: ReadingToken): string {
  const said = SPOKEN_AS[token.text];
  if (said) return kanaToPhonemes(said);
  if (token.reading) return kanaToPhonemes(lengthenVowels(token.reading, ALL_KANJI.test(token.text) ? 'kanji' : 'mixed'));
  if (isKana(token.text)) return kanaToPhonemes(lengthenVowels(token.text, 'kana'));
  if (/[A-Za-z]/.test(token.text)) return latin(token.text);
  return '';
}

function punctuation(text: string): string {
  let out = '';
  for (const ch of text) out += PUNCTUATION[ch] ?? (VOCAB.has(ch) ? ch : ch === '-' ? ' ' : '');
  return out;
}

export interface JapanesePhonemes {
  phonemes: string;
  /** Characters dropped because nothing could read them (kanji, without the native reader). */
  unread: string;
}

/** Japanese (optionally with short Latin words in it) as a Kokoro phoneme string. */
export function japanesePhonemes(text: string, reader: Reader): JapanesePhonemes {
  const prepared = reader.readsKanji ? numbersAsKanji(text) : readNumbers(text);
  const tokens = reader.read(prepared);
  let out = '';
  let unread = '';
  const word = (ps: string) => {
    if (!ps) return;
    if (out && !/[\s(“]$/.test(out)) out += ' ';
    out += ps;
  };
  for (const token of tokens) {
    if (!token.text.trim()) {
      if (out && !out.endsWith(' ')) out += ' ';
      continue;
    }
    const ps = wordPhonemes(token);
    if (ps) {
      word(ps);
      continue;
    }
    const p = punctuation(token.text).trim();
    if (p) {
      for (const ch of p) {
        if (STOPS.has(ch)) out = out.trimEnd() + ch + ' ';
        else if (OPENERS.has(ch)) word(ch);
        else if (ch !== ' ') out += ch;
      }
      continue;
    }
    if (/[㐀-鿿豈-﫿]/.test(token.text)) unread += token.text;
  }
  const phonemes = [...out]
    .filter((ch) => VOCAB.has(ch))
    .join('')
    .replace(/ {2,}/g, ' ')
    // ん takes the place of what follows it, across a word boundary too
    // (三時 is さん + じ to a tokenizer, saɲʥi to a listener) — misaki only
    // sees inside a word, and joins number and counter by dictionary.
    .replace(/ɴ ?(?=[mpb])/g, 'm')
    .replace(/ɴ ?(?=[kɡ])/g, 'ŋ')
    .replace(/ɴ ?(?=ɲ|ʨ|ʥ)/g, 'ɲ')
    .replace(/ɴ ?(?=[ntdɾz])/g, 'n')
    .trim();
  return { phonemes, unread };
}

/**
 * A reader with no dictionary: kana read as written, kanji unread. What a
 * build without modules/eva-reading speaks with — every kana, and silence for
 * the kanji rather than clicks.
 */
export const kanaReader: Reader = {
  readsKanji: false,
  read(text) {
    const tokens: ReadingToken[] = [];
    const kind = (ch: string) =>
      /\s/.test(ch) ? 's' : /[ぁ-ゟ゠-ヿ]/.test(ch) ? 'k' : /[A-Za-z]/.test(ch) ? 'l' : /[㐀-鿿豈-﫿]/.test(ch) ? 'h' : 'p';
    let last = '';
    for (const ch of text) {
      const k = kind(ch);
      // Punctuation stands alone so each mark is placed on its own.
      if (k === last && k !== 'p') tokens[tokens.length - 1].text += ch;
      else tokens.push({ text: ch, reading: null });
      last = k;
    }
    return tokens;
  },
};
