// Copied from Eva's src/speech/japanese/numbers.ts at 51e56a7.
// Numbers read in Japanese — no React, no I/O, unit-tested (ASC-199).
//
// Kokoro's phoneme input has no digits, and the English phonemizer that
// normally verbalises them is not on the Japanese path. misaki reads digits
// with num2kana; this is the same idea in the size a desk companion needs:
// cardinals up to the 兆s, with the sound changes people actually hear
// (さんびゃく, ろっぴゃく, はっせん), and a decimal point as てん. Counters
// (三時, 3人) keep the digits' reading and the tokenizer reads the counter.

const DIGITS = ['ぜろ', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];

/** 1…9999, with the 百 and 千 sound changes. */
function underTenThousand(n: number): string {
  const sen = Math.floor(n / 1000);
  const hyaku = Math.floor((n % 1000) / 100);
  const ju = Math.floor((n % 100) / 10);
  const one = n % 10;
  let out = '';
  if (sen) out += sen === 1 ? 'せん' : sen === 3 ? 'さんぜん' : sen === 8 ? 'はっせん' : `${DIGITS[sen]}せん`;
  if (hyaku)
    out +=
      hyaku === 1
        ? 'ひゃく'
        : hyaku === 3
          ? 'さんびゃく'
          : hyaku === 6
            ? 'ろっぴゃく'
            : hyaku === 8
              ? 'はっぴゃく'
              : `${DIGITS[hyaku]}ひゃく`;
  if (ju) out += ju === 1 ? 'じゅう' : `${DIGITS[ju]}じゅう`;
  if (one) out += DIGITS[one];
  return out;
}

const UNITS: [number, string][] = [
  [1e12, 'ちょう'],
  [1e8, 'おく'],
  [1e4, 'まん'],
];

/** A whole number as hiragana. Past the 兆s it is read digit by digit. */
export function integerKana(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e16 || !Number.isInteger(n)) return digitsKana(String(n));
  if (n === 0) return 'ぜろ';
  let out = '';
  let rest = n;
  for (const [unit, name] of UNITS) {
    const head = Math.floor(rest / unit);
    if (head) out += underTenThousand(head) + name;
    rest %= unit;
  }
  if (rest) out += underTenThousand(rest);
  return out;
}

/** Each digit on its own, as for the part after a decimal point. */
export function digitsKana(digits: string): string {
  return [...digits].map((d) => DIGITS[Number(d)] ?? '').join('');
}

/** Full-width digits as ASCII ones (NFKC would do it too, but not every engine has full ICU). */
function asciiDigits(text: string): string {
  return text.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
}

/**
 * Every number in `text` replaced by its reading: "1,500円" → "せんごひゃく円",
 * "3.5" → "さんてんご". Grouping commas are dropped only between digits.
 */
export function readNumbers(text: string): string {
  return asciiDigits(text).replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (m) => {
    const [whole, frac] = m.replace(/,/g, '').split('.');
    const head = whole.length > 16 ? digitsKana(whole) : integerKana(Number(whole));
    return frac ? `${head}てん${digitsKana(frac)}` : head;
  });
}

const KANJI_DIGITS = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 1…9999 as kanji numerals: 1500 → 千五百 (no 一 before 十, 百, 千). */
function underTenThousandKanji(n: number): string {
  const places: [number, string][] = [
    [1000, '千'],
    [100, '百'],
    [10, '十'],
  ];
  let out = '';
  let rest = n;
  for (const [unit, name] of places) {
    const d = Math.floor(rest / unit);
    if (d) out += (d === 1 ? '' : KANJI_DIGITS[d]) + name;
    rest %= unit;
  }
  if (rest) out += KANJI_DIGITS[rest];
  return out;
}

/** A whole number as kanji numerals, so a tokenizer reads it with its counter (三時, 三本). */
export function integerKanji(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1e16 || !Number.isInteger(n)) return [...String(n)].map((d) => KANJI_DIGITS[Number(d)] ?? '').join('');
  if (n === 0) return '〇';
  let out = '';
  let rest = n;
  for (const [unit, name] of [
    [1e12, '兆'],
    [1e8, '億'],
    [1e4, '万'],
  ] as [number, string][]) {
    const head = Math.floor(rest / unit);
    if (head) out += underTenThousandKanji(head) + name;
    rest %= unit;
  }
  if (rest) out += underTenThousandKanji(rest);
  return out;
}

/**
 * Every number in `text` as kanji numerals ("3時" → "三時", "3.5" → "三点五").
 * Used ahead of a tokenizer that can read kanji: it then picks the counter's
 * sound change itself, which a digit-by-digit reading cannot.
 */
export function numbersAsKanji(text: string): string {
  return asciiDigits(text).replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (m) => {
    const [whole, frac] = m.replace(/,/g, '').split('.');
    const head = whole.length > 16 ? [...whole].map((d) => KANJI_DIGITS[Number(d)]).join('') : integerKanji(Number(whole));
    return frac ? `${head}点${[...frac].map((d) => KANJI_DIGITS[Number(d)]).join('')}` : head;
  });
}
