// Copied from Eva's src/speech/japanese/__tests__/phonemize.test.ts at 51e56a7.
import { describe, expect, it } from '@jest/globals';
import { isKana, kanaToPhonemes, toHiragana } from '../kana';
import { digitsKana, integerKana, integerKanji, numbersAsKanji, readNumbers } from '../numbers';
import { japanesePhonemes, kanaReader, lengthenVowels, type Reader } from '../phonemize';
import { hasJapanese, splitByLanguage } from '../script';
import golden from './misaki-ja.json';

// Kokoro's phoneme vocab (react-native-executorch Constants.h kVocab): any
// other character becomes an invalid token, which is the click ASC-199 began with.
const VOCAB = new Set(
  ';:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ',
);

interface Golden {
  text: string;
  misaki: string;
  tokens: { text: string; kana: string; pron: string }[];
}

/** A reader replaying fugashi's tokens, with either its pronunciation or its dictionary reading. */
function replay(g: Golden, field: 'kana' | 'pron'): Reader {
  return {
    readsKanji: true,
    read: () => g.tokens.map((t) => ({ text: t.text, reading: /[㐀-鿿]/.test(t.text) ? t[field] || null : null })),
  };
}

// misaki's pronunciation dictionary says ヴ as ブ; read as written, Eva's
// own name keeps its v.
const noSpaces = (s: string) => s.replace(/\s/g, '').replace(/v/g, 'b');

describe('kanaToPhonemes (port of misaki cutlet.py)', () => {
  it.each([
    ['こんにちは', 'koɲɲiʨiha'],
    ['ちょっと', 'ʨoʔto'],
    ['きゃく', 'kʲakɯ'],
    ['しんぶん', 'ɕimbɯɴ'],
    ['さんかい', 'saŋkai'],
    ['コーヒー', 'koːçiː'],
    ['ヴァイオリン', 'vaioɾʲiɴ'],
    ['ふぁん', 'ɸaɴ'],
  ])('%s → %s', (kana, ps) => {
    expect(kanaToPhonemes(kana)).toBe(ps);
  });

  it('reads katakana as its hiragana', () => {
    expect(toHiragana('エヴァ')).toBe('えゔぁ');
    expect(kanaToPhonemes('エヴァ')).toBe(kanaToPhonemes('えゔぁ'));
  });

  it('drops what is not kana', () => {
    expect(kanaToPhonemes('東京')).toBe('');
  });

  it('isKana', () => {
    expect(isKana('ありがとう')).toBe(true);
    expect(isKana('コーヒー')).toBe(true);
    expect(isKana('東京')).toBe(false);
  });
});

describe('japanesePhonemes against misaki', () => {
  // misaki-ja.json: misaki's JAG2P output and fugashi's tokens for each
  // sentence, generated with misaki[ja] + unidic-lite. Spaces differ (misaki
  // regroups words by dictionary), the phonemes must not.
  it.each((golden as Golden[]).map((g) => [g.text, g] as const))('%s', (_text, g) => {
    expect(noSpaces(japanesePhonemes(g.text, replay(g, 'pron')).phonemes)).toBe(noSpaces(g.misaki));
  });

  it("gives the same phonemes from a dictionary reading as from misaki's pronunciation", () => {
    // iOS hands back readings (トウキョウ), not pronunciations (トーキョー);
    // lengthenVowels closes the gap for these sentences.
    // Except い after i (新しい), which is spelled ii and said as ii or iː alike.
    const loose = (s: string) => noSpaces(s).replace(/iː/g, 'ii');
    for (const g of golden as Golden[]) {
      expect(loose(japanesePhonemes(g.text, replay(g, 'kana')).phonemes)).toBe(loose(g.misaki));
    }
  });

  it('emits only characters in Kokoro’s vocab', () => {
    for (const g of golden as Golden[]) {
      for (const field of ['kana', 'pron'] as const) {
        for (const ch of japanesePhonemes(g.text, replay(g, field)).phonemes) expect(VOCAB.has(ch)).toBe(true);
      }
    }
  });
});

describe('japanesePhonemes', () => {
  const tokens = (...t: [string, string | null][]): Reader => ({
    readsKanji: true,
    read: () => t.map(([text, reading]) => ({ text, reading })),
  });

  it('says the particles は and へ as わ and え', () => {
    expect(japanesePhonemes('これは', tokens(['これ', null], ['は', null])).phonemes).toBe('koɾe βa');
    expect(japanesePhonemes('学校へ', tokens(['学校', 'がっこう'], ['へ', null])).phonemes).toBe('ɡaʔkoː e');
    expect(japanesePhonemes('こんばんは', tokens(['こんばんは', null])).phonemes).toBe('kombaɴβa');
  });

  it('assimilates ん into the next word', () => {
    expect(japanesePhonemes('三時', tokens(['三', 'さん'], ['時', 'じ'])).phonemes).toBe('saɲʥi');
    expect(japanesePhonemes('日本語', tokens(['日本', 'にっぽん'], ['語', 'ご'])).phonemes).toBe('ɲiʔpoŋɡo');
  });

  it('attaches stops to the word before and spaces after them', () => {
    expect(japanesePhonemes('はい、そうです。', kanaReader).phonemes).toBe('hai, soːdesɨ.');
  });

  it('passes short Latin words through as Kokoro letters', () => {
    // No ASCII g in Kokoro's vocab: it is ɡ there.
    expect(japanesePhonemes('Google', kanaReader).phonemes).toBe('ɡooɡle');
  });

  it('writes numbers as kanji for a reader that reads them, kana otherwise', () => {
    const seen: string[] = [];
    const spy: Reader = {
      readsKanji: true,
      read: (t) => {
        seen.push(t);
        return [{ text: t, reading: 'さんじ' }];
      },
    };
    japanesePhonemes('3時', spy);
    expect(seen).toEqual(['三時']);
    expect(japanesePhonemes('3つ', kanaReader).phonemes).toBe('saɴʦɨ');
  });

  it('reports kanji it could not read instead of passing them to Kokoro', () => {
    const r = japanesePhonemes('東京です。', kanaReader);
    expect(r.phonemes).toBe('desɨ.');
    expect(r.unread).toBe('東京');
  });

  it('never emits a character outside the vocab, whatever it is given', () => {
    for (const ch of japanesePhonemes('★☆♪〒※ＡＢＣ🙂「テスト」', kanaReader).phonemes) expect(VOCAB.has(ch)).toBe(true);
  });
});

describe('lengthenVowels', () => {
  it('lengthens ょう/ゅう everywhere', () => {
    expect(lengthenVowels('でしょう', 'mixed')).toBe('でしょー');
    expect(lengthenVowels('ぎゅうにゅう', 'kana')).toBe('ぎゅーにゅー');
  });

  it('lengthens おう in kanji and kana words, えい in kanji words', () => {
    expect(lengthenVowels('ほんとう', 'kanji')).toBe('ほんとー');
    expect(lengthenVowels('ありがとう', 'kana')).toBe('ありがとー');
    expect(lengthenVowels('せんせい', 'kanji')).toBe('せんせー');
    expect(lengthenVowels('きれい', 'kana')).toBe('きれい');
    // 思う is おもう: the う is the verb ending, said as written.
    expect(lengthenVowels('おもう', 'mixed')).toBe('おもう');
  });
});

describe('numbers', () => {
  it.each([
    [0, 'ぜろ'],
    [10, 'じゅう'],
    [21, 'にじゅういち'],
    [300, 'さんびゃく'],
    [600, 'ろっぴゃく'],
    [800, 'はっぴゃく'],
    [1000, 'せん'],
    [3000, 'さんぜん'],
    [8000, 'はっせん'],
    [1500, 'せんごひゃく'],
    [10000, 'いちまん'],
    [120000000, 'いちおくにせんまん'],
  ])('integerKana(%d) = %s', (n, kana) => {
    expect(integerKana(n)).toBe(kana);
  });

  it.each([
    [3, '三'],
    [15, '十五'],
    [1500, '千五百'],
    [20000, '二万'],
  ])('integerKanji(%d) = %s', (n, kanji) => {
    expect(integerKanji(n)).toBe(kanji);
  });

  it('reads grouped, decimal and full-width numbers', () => {
    expect(readNumbers('1,500円')).toBe('せんごひゃく円');
    expect(readNumbers('3.5')).toBe('さんてんご');
    expect(readNumbers('３時')).toBe('さん時');
    expect(numbersAsKanji('午後3時')).toBe('午後三時');
    expect(numbersAsKanji('2.5キロ')).toBe('二点五キロ');
    expect(digitsKana('090')).toBe('ぜろきゅうぜろ');
  });
});

describe('splitByLanguage', () => {
  it('leaves English with no Japanese in it exactly as it was', () => {
    const text = 'Your 3pm moved to 4 — want me to tell Sam?';
    expect(hasJapanese(text)).toBe(false);
    expect(splitByLanguage(text)).toEqual([{ lang: 'en', text }]);
  });

  it('keeps a Japanese sentence whole, numbers and short Latin words included', () => {
    expect(splitByLanguage('午後3時にSlackで連絡します。')).toEqual([{ lang: 'ja', text: '午後3時にSlackで連絡します。' }]);
  });

  it('cuts an English sentence around the Japanese in it', () => {
    expect(splitByLanguage('In Japanese, thank you is ありがとう, said warmly.')).toEqual([
      { lang: 'en', text: 'In Japanese, thank you is ' },
      { lang: 'ja', text: 'ありがとう, ' },
      { lang: 'en', text: 'said warmly.' },
    ]);
  });

  it('cuts a mixed reply into its sentences’ languages', () => {
    expect(splitByLanguage('Sure. 東京は晴れです。')).toEqual([
      { lang: 'en', text: 'Sure. ' },
      { lang: 'ja', text: '東京は晴れです。' },
    ]);
  });

  it('loses no characters', () => {
    const text = 'OK! 「はい」と言って, then wait 5 seconds… 終わり。';
    expect(
      splitByLanguage(text)
        .map((r) => r.text)
        .join(''),
    ).toBe(text);
  });
});
