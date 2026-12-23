// Which language Eva is listening for (ASC-204) — no React, no I/O, unit-tested.
//
// iOS recognizes one language per session and never says which it heard, so
// the language is a mode someone asks for: "let's speak Japanese", and back
// with "let's speak English" or 「英語で話そう」. Read on the device before any
// brain, like "stop watching" (presence/command.ts). It lasts for the
// conversation; the wake phrase is always English.
//
// Only a whole request counts. "How do you say cat in Japanese?" is a question.

export type ListenLang = 'en' | 'ja';

/** The recognizer's locale. */
export const LOCALE: Record<ListenLang, string> = { en: 'en-US', ja: 'ja-JP' };

/** The side column's badge. */
export const LANGUAGE_LABEL: Record<ListenLang, string> = { en: 'English', ja: '日本語' };

const EN_RE = new RegExp(
  '^(?:(?:hey|hi|ok|okay|now|so|and|please|eva),? )*' +
    "(?:(?:can|could|would|will|shall) (?:you|we) (?:please )?|let'?s |lets |i(?:'d| would)? (?:want|like) (?:you )?to |i wanna )?" +
    '(?:please )?(?:just )?' +
    '(?:speak|talk|chat|converse|switch|change|go|listen|use)(?: back)?' +
    '(?: (?:to|with) (?:me|each other))?(?: (?:to|in|into))? ' +
    '(japanese|nihongo|english)' +
    '(?: (?:now|please|again|instead|together|mode|with me|to me|for (?:a )?(?:while|bit|now)|eva))*$',
);

// Verbs are spelled out rather than "日本語で + anything": 「日本語で何と言う？」
// is a question about a word, not a request to switch.
const JA_RE = new RegExp(
  '^(?:じゃあ|じゃ|では|それでは|ねえ|ええと|えっと|エヴァ|エバ|そろそろ|また|もう一度|これから|今から)*' +
    '(日本語|にほんご|英語|えいご)(?:モード)?(?:で|に|を|の)?' +
    '(?:' +
    '(?:話|はな|喋|しゃべ)(?:そう|しましょう|して|したい|ろう|りましょう|って|りたい)' +
    '|(?:会話)?(?:しよう|しましょう|して)' +
    '|(?:切り替え|切りかえ|切替え|変え|かえ|替え)(?:て|よう|ましょう)' +
    '|(?:戻|もど)(?:して|そう|しましょう|って|ろう|りましょう)' +
    '|(?:お願い|おねがい)(?:します)?' +
    ')' +
    '(?:もいい|ください|下さい|くれる|くれますか|もらえる|もらえますか|です|ます|か|ね|よ|な)*$',
);

/** What the Japanese recognizer writes when the switch back is said in English. */
const KATAKANA_ENGLISH_RE = /^(?:レッツ|プリーズ)?(?:スピーク|トーク|スイッチ(?:トゥ|ツー)?)(?:イン)?(?:イングリッシュ)(?:プリーズ)?$/;

export function readLanguageCommand(text: string): ListenLang | null {
  const en = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.!?,。、！？]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const e = EN_RE.exec(en);
  if (e) return e[1] === 'english' ? 'en' : 'ja';
  const ja = en.replace(/ /g, '');
  if (KATAKANA_ENGLISH_RE.test(ja)) return 'en';
  const j = JA_RE.exec(ja);
  if (j) return j[1] === '英語' || j[1] === 'えいご' ? 'en' : 'ja';
  return null;
}

/** What she says back, in the language she will be listening for. */
export function languageReply(lang: ListenLang): string {
  return lang === 'ja' ? 'はい、日本語で話しましょう。' : "Okay, we're in English.";
}

export const JAPANESE_UNAVAILABLE =
  "I can't understand Japanese on this phone yet, so I'm staying in English. Try adding Japanese under Dictation in the iPhone's keyboard settings.";

/**
 * In front of every turn heard in Japanese. Per turn rather than once at the
 * switch, so it needs no state in any brain, reaches all of them the same way,
 * and simply stops when the conversation goes back to English.
 */
export const JAPANESE_NOTE =
  '[A note from the desk device, not from Michael: he is speaking Japanese with you. Reply in natural spoken Japanese, short enough to listen to.]';

export function withLanguage(text: string, lang: ListenLang): string {
  return lang === 'ja' ? `${JAPANESE_NOTE}\n\n${text}` : text;
}
