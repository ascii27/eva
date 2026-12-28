// Copied from Eva's src/speech/japanese/kana.ts at 51e56a7.
// Kana → Kokoro phonemes — no React, no I/O, unit-tested (ASC-199).
//
// A port of misaki's Japanese G2P (misaki/cutlet.py, the default `JAG2P`
// path), because that is the phoneme set Kokoro v1.0 was trained to speak
// Japanese from: every symbol below is already in the native vocab
// (Constants.h's kVocab — ɯ ɨ ʲ ᵝ ʦ ʨ ʥ ɕ ɸ β ɴ ʔ ː). Kokoro takes these
// verbatim on a `phonemize: false` stream, so the English phonemizer — which
// has no rules for Japanese and turned it into clicks — is never involved.
//
// Input is a reading in kana. Kanji have none of their own; native/reading.ts
// supplies it (iOS's tokenizer), and this module never sees a kanji.

/** misaki's HEPBURN table, generated from cutlet.py (hiragana and its digraphs). */
const TABLE: Record<string, string> = {
  "ぁ": "a",
  "あ": "a",
  "ぃ": "i",
  "い": "i",
  "ぅ": "ɯ",
  "う": "ɯ",
  "ぇ": "e",
  "え": "e",
  "ぉ": "o",
  "お": "o",
  "か": "ka",
  "が": "ɡa",
  "き": "kʲi",
  "ぎ": "ɡʲi",
  "く": "kɯ",
  "ぐ": "ɡɯ",
  "け": "ke",
  "げ": "ɡe",
  "こ": "ko",
  "ご": "ɡo",
  "さ": "sa",
  "ざ": "ʣa",
  "し": "ɕi",
  "じ": "ʥi",
  "す": "sɨ",
  "ず": "zɨ",
  "せ": "se",
  "ぜ": "ʣe",
  "そ": "so",
  "ぞ": "ʣo",
  "た": "ta",
  "だ": "da",
  "ち": "ʨi",
  "ぢ": "ʥi",
  "つ": "ʦɨ",
  "づ": "zɨ",
  "て": "te",
  "で": "de",
  "と": "to",
  "ど": "do",
  "な": "na",
  "に": "ɲi",
  "ぬ": "nɯ",
  "ね": "ne",
  "の": "no",
  "は": "ha",
  "ば": "ba",
  "ぱ": "pa",
  "ひ": "çi",
  "び": "bʲi",
  "ぴ": "pʲi",
  "ふ": "ɸɯ",
  "ぶ": "bɯ",
  "ぷ": "pɯ",
  "へ": "he",
  "べ": "be",
  "ぺ": "pe",
  "ほ": "ho",
  "ぼ": "bo",
  "ぽ": "po",
  "ま": "ma",
  "み": "mʲi",
  "む": "mɯ",
  "め": "me",
  "も": "mo",
  "ゃ": "ja",
  "や": "ja",
  "ゅ": "jɯ",
  "ゆ": "jɯ",
  "ょ": "jo",
  "よ": "jo",
  "ら": "ɾa",
  "り": "ɾʲi",
  "る": "ɾɯ",
  "れ": "ɾe",
  "ろ": "ɾo",
  "ゎ": "βa",
  "わ": "βa",
  "ゐ": "i",
  "ゑ": "e",
  "を": "o",
  "ゔ": "vɯ",
  "ゕ": "ka",
  "ゖ": "ke",
  "ヷ": "va",
  "ヸ": "vʲi",
  "ヹ": "ve",
  "ヺ": "vo",
  "いぇ": "je",
  "うぃ": "βi",
  "うぇ": "βe",
  "うぉ": "βo",
  "きぇ": "kʲe",
  "きゃ": "kʲa",
  "きゅ": "kʲɨ",
  "きょ": "kʲo",
  "ぎゃ": "ɡʲa",
  "ぎゅ": "ɡʲɨ",
  "ぎょ": "ɡʲo",
  "くぁ": "kᵝa",
  "くぃ": "kᵝi",
  "くぇ": "kᵝe",
  "くぉ": "kᵝo",
  "ぐぁ": "ɡᵝa",
  "ぐぃ": "ɡᵝi",
  "ぐぇ": "ɡᵝe",
  "ぐぉ": "ɡᵝo",
  "しぇ": "ɕe",
  "しゃ": "ɕa",
  "しゅ": "ɕɨ",
  "しょ": "ɕo",
  "じぇ": "ʥe",
  "じゃ": "ʥa",
  "じゅ": "ʥɨ",
  "じょ": "ʥo",
  "ちぇ": "ʨe",
  "ちゃ": "ʨa",
  "ちゅ": "ʨɨ",
  "ちょ": "ʨo",
  "ぢゃ": "ʥa",
  "ぢゅ": "ʥɨ",
  "ぢょ": "ʥo",
  "つぁ": "ʦa",
  "つぃ": "ʦʲi",
  "つぇ": "ʦe",
  "つぉ": "ʦo",
  "てぃ": "tʲi",
  "てゅ": "tʲɨ",
  "でぃ": "dʲi",
  "でゅ": "dʲɨ",
  "とぅ": "tɯ",
  "どぅ": "dɯ",
  "にぇ": "ɲe",
  "にゃ": "ɲa",
  "にゅ": "ɲɨ",
  "にょ": "ɲo",
  "ひぇ": "çe",
  "ひゃ": "ça",
  "ひゅ": "çɨ",
  "ひょ": "ço",
  "びゃ": "bʲa",
  "びゅ": "bʲɨ",
  "びょ": "bʲo",
  "ぴゃ": "pʲa",
  "ぴゅ": "pʲɨ",
  "ぴょ": "pʲo",
  "ふぁ": "ɸa",
  "ふぃ": "ɸʲi",
  "ふぇ": "ɸe",
  "ふぉ": "ɸo",
  "ふゅ": "ɸʲɨ",
  "ふょ": "ɸʲo",
  "みゃ": "mʲa",
  "みゅ": "mʲɨ",
  "みょ": "mʲo",
  "りゃ": "ɾʲa",
  "りゅ": "ɾʲɨ",
  "りょ": "ɾʲo",
  "ゔぁ": "va",
  "ゔぃ": "vʲi",
  "ゔぇ": "ve",
  "ゔぉ": "vo",
  "ゔゅ": "bʲɨ",
  "ゔょ": "bʲo",
};

/** Small kana that only modify the kana before them. */
const SUTEGANA = new Set('ゃゅょぁぃぅぇぉ');

/** Katakana that share a code point offset with their hiragana. */
const KATA_START = 0x30a1; // ァ
const KATA_END = 0x30f6; // ヶ
const KATA_OFFSET = 0x60;

/** Katakana → hiragana; everything else (including ー and ヷ…ヺ) unchanged. */
export function toHiragana(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    out += c >= KATA_START && c <= KATA_END ? String.fromCodePoint(c - KATA_OFFSET) : ch;
  }
  return out;
}

/** misaki's `_get_single_mapping`: one kana, given its neighbours. */
function single(prev: string | undefined, kana: string, next: string | undefined): string {
  if (kana === 'ゝ' || kana === 'ヽ') return prev ? single(undefined, prev, kana) : '';
  if (prev && TABLE[prev + kana] !== undefined) return TABLE[prev + kana];
  if (next && TABLE[kana + next] !== undefined) return '';
  if (next && SUTEGANA.has(next)) {
    if (kana === 'っ' || TABLE[kana] === undefined || TABLE[next] === undefined) return '';
    return TABLE[kana].slice(0, -1) + TABLE[next];
  }
  if (SUTEGANA.has(kana)) return '';
  if (kana === 'ー') return 'ː';
  if (kana === 'っ') return 'ʔ';
  if (kana === 'ん') {
    // https://en.wikipedia.org/wiki/N_(kana), as misaki has it.
    const n = next ? TABLE[next] : undefined;
    if (n) {
      if ('mpb'.includes(n[0])) return 'm';
      if ('kɡ'.includes(n[0])) return 'ŋ';
      if (n.startsWith('ɲ') || n.startsWith('ʨ') || n.startsWith('ʥ')) return 'ɲ';
      if ('ntdɾz'.includes(n[0])) return 'n';
    }
    return 'ɴ';
  }
  return TABLE[kana] ?? '';
}

/** One word's reading (hiragana or katakana) as phonemes. Non-kana is dropped. */
export function kanaToPhonemes(reading: string): string {
  const kana = [...toHiragana(reading)];
  let out = '';
  for (let i = 0; i < kana.length; i++) out += single(kana[i - 1], kana[i], kana[i + 1]);
  return out;
}

/** Japanese punctuation as Kokoro punctuation (misaki's symbol table). */
export const PUNCTUATION: Record<string, string> = {
  '。': '.',
  '．': '.',
  '、': ',',
  '，': ',',
  '？': '?',
  '！': '!',
  '「': '“',
  '」': '”',
  '『': '“',
  '』': '”',
  '：': ':',
  '；': ';',
  '（': '(',
  '）': ')',
  '《': '(',
  '》': ')',
  '【': '“',
  '】': '”',
  '～': '—',
  '〜': '—',
  '…': '…',
  '‥': '…',
  '・': ' ',
  '　': ' ',
};

/** True when every character is kana (or the long-vowel mark). */
export function isKana(text: string): boolean {
  return /^[ぁ-ゟ゠-ヿ]+$/.test(text);
}
