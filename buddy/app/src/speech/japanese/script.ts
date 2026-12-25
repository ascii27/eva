// Copied from Eva's src/speech/japanese/script.ts at 9e6a14f.
// Which language each part of a sentence is in — no React, no I/O,
// unit-tested (ASC-199).
//
// Kokoro decides once per native stream whether it phonemizes (English) or
// takes phonemes as given (Japanese, see kana.ts), so a reply is cut into runs
// by script and kokoro.ts gives each run its own native loop inside one
// utterance. English with no Japanese in it takes the first branch below and
// comes back as one 'en' run — byte-for-byte the text it was given, which is
// what keeps English speech exactly as it was.

export type SpeechLang = 'en' | 'ja';

export interface LangRun {
  lang: SpeechLang;
  text: string;
}

// Kana, kanji (and the extension block), 々〆, CJK punctuation, and the
// full-width forms Japanese text uses for ！？（） and digits.
const JA_CHAR = /[　-〿぀-ゟ゠-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿！-ﾟ]/;
const LETTER = /[A-Za-zÀ-ɏ]/;
/** Kana or kanji proper — punctuation alone does not make text Japanese. */
const JA_WORD_CHAR = /[぀-ゟ゠-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]/;
const JA_WORD_ALL = new RegExp(JA_WORD_CHAR.source, 'g');

/**
 * A Latin stretch this short inside a mostly-Japanese sentence ("Slackで",
 * "OKです") stays in the Japanese run, spelled out as Kokoro letters the way
 * misaki passes ASCII through. Cutting the sentence around it would split one
 * breath into three utterances.
 */
export const SHORT_LATIN_WORDS = 2;

export function hasJapanese(text: string): boolean {
  return JA_CHAR.test(text);
}

/** Real Japanese words, not just a stray 「。」 after English. */
export function hasJapaneseWords(text: string): boolean {
  return JA_WORD_CHAR.test(text);
}

function words(text: string): number {
  return text.split(/[^A-Za-zÀ-ɏ']+/).filter(Boolean).length;
}

/** Split `text` into runs of one language each, in order, losing no characters. */
export function splitByLanguage(text: string): LangRun[] {
  if (!hasJapanese(text)) return text ? [{ lang: 'en', text }] : [];

  // Maximal stretches of Japanese and non-Japanese characters.
  const pieces: { ja: boolean; text: string }[] = [];
  for (const ch of text) {
    const ja = JA_CHAR.test(ch);
    const last = pieces[pieces.length - 1];
    if (last && last.ja === ja) last.text += ch;
    else pieces.push({ ja, text: ch });
  }

  const jaChars = (text.match(JA_WORD_ALL) ?? []).length;
  const latinChars = [...text].filter((c) => LETTER.test(c)).length;
  const japaneseLed = jaChars >= latinChars;

  const runs: LangRun[] = [];
  const add = (lang: SpeechLang, t: string) => {
    const last = runs[runs.length - 1];
    if (last && last.lang === lang) last.text += t;
    else runs.push({ lang, text: t });
  };
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (p.ja) {
      add('ja', p.text);
      continue;
    }
    const hasLetters = LETTER.test(p.text);
    if (!hasLetters) {
      // Digits, spaces and ASCII punctuation belong to whatever they sit in:
      // the run before them, or the one after when they lead.
      add(runs.length ? runs[runs.length - 1].lang : pieces[i + 1]?.ja ? 'ja' : 'en', p.text);
      continue;
    }
    // Punctuation and spaces leading into the words close the run before them.
    const lead = p.text.match(/^[^A-Za-z\u00c0-\u024f]*/)![0];
    if (lead && runs.length) add(runs[runs.length - 1].lang, lead);
    const rest = runs.length ? p.text.slice(lead.length) : p.text;
    // An English sentence of its own ("Sure.") is English, however short.
    const absorbed = japaneseLed && words(rest) <= SHORT_LATIN_WORDS && !/[.?!…]/.test(rest);
    add(absorbed ? 'ja' : 'en', rest);
  }
  // A run of nothing but spaces and punctuation has nothing to say on its own.
  const merged: LangRun[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && !/[A-Za-zÀ-ɏ\d]/.test(r.text) && !JA_WORD_CHAR.test(r.text)) {
      last.text += r.text;
      continue;
    }
    if (last && last.lang === r.lang) last.text += r.text;
    else merged.push({ ...r });
  }
  return merged;
}
