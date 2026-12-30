// Cuts a reply into sentences while it is still being written, so the first can be spoken before the last exists.
// Takes out what is not said: Markdown, addresses, pictures, unknown tokens. Face tokens stay, in front of their words.
import { faceIn } from './who/faces.ts';

const MAX_WAIT = 200;
/** A token is never longer than this. */
const MAX_TOKEN = 40;

/** Japanese: ends a sentence with no space after it. The rest of the marks, and closing brackets, belong to it. */
const JA_END = /[。！？][。！？!?…」』）】》]*/g;
/** English: ends one only before a space, a bracket or Japanese, so 3.5 and "Hello..." stay whole. */
const EN_END = /[.?!;…]+(?=\s|\[|[\u3040-\u30ff\u4e00-\u9fff])/g;
/** Words whose full stop is not the end: P.E., Mr., and the 1. of a list. */
const NOT_AN_END = /(?:(?:^|[^\p{L}])\p{Lu}|\b(?:Mr|Mrs|Ms|Dr|St|vs|e\.g|i\.e)|(?:^|\n)\s*\d{1,2})\.$/u;

const TOKEN = /\[\[(.*?)\]\]/gs;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
const ADDRESS = /(?:https?:\/\/|www\.)[!-~]*[\w/=#&-]/g;
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200D|\uFE0F|\u20E3/gu;
const SAYABLE = /[\p{L}\p{N}]/u;

export class SentenceCutter {
  private pending = '';
  /** A face whose words have not come yet. */
  private face = '';

  push(delta: string): string[] {
    this.pending += delta;
    const out: string[] = [];
    for (let at = nextCut(this.pending); at > 0; at = nextCut(this.pending)) {
      this.take(this.pending.slice(0, at), out);
      this.pending = this.pending.slice(at);
    }
    return out;
  }

  /** Whatever is left. */
  end(): string[] {
    const out: string[] = [];
    this.take(this.pending.replace(new RegExp(`\\[\\[[^\\]]{0,${MAX_TOKEN}}\\]?$`), ''), out);
    this.pending = '';
    return out;
  }

  private take(raw: string, out: string[]): void {
    let text = tidy(raw);
    const [faces, words] = /^((?:\[\[[^\]]*\]\]\s*)*)(.*)$/s.exec(text)!.slice(1);
    this.face = faces.trim().split(/(?<=\]\])\s*/).filter(Boolean).at(-1) ?? this.face;
    if (!SAYABLE.test(words.replace(TOKEN, ''))) return;
    text = this.face ? `${this.face} ${words}` : words;
    this.face = '';
    out.push(text);
  }
}

/** Where the first sentence ends, or 0 if it has not. */
function nextCut(text: string): number {
  const ends: number[] = [];
  for (const m of text.matchAll(JA_END)) {
    const end = m.index + m[0].length;
    // At the very end, another mark could still follow.
    if (end < text.length) ends.push(end);
  }
  for (const m of text.matchAll(EN_END)) {
    const end = m.index + m[0].length;
    if (!NOT_AN_END.test(text.slice(0, end))) ends.push(end);
  }
  for (const m of text.matchAll(/\n/g)) ends.push(m.index + 1);
  const end = Math.min(...ends.filter((at) => !insideBrackets(text.slice(0, at))));
  if (end <= MAX_WAIT) return end;
  if (text.length <= MAX_WAIT) return 0;
  const breaks = [...text.slice(0, MAX_WAIT).matchAll(/[\s,、，]/g)].map((m) => m.index + 1);
  const last = breaks.findLast((at) => !insideBrackets(text.slice(0, at))) ?? 0;
  if (last > 0) return last;
  // A bracket nobody closes, or one word without end.
  return text.lastIndexOf('[[', MAX_WAIT) > text.length - MAX_TOKEN ? 0 : (breaks.at(-1) ?? 0);
}

/** In the middle of a token or a link. */
function insideBrackets(before: string): boolean {
  return before.lastIndexOf('[') > before.lastIndexOf(']') || /\[\[[^\]]*\]$/.test(before) || /\]\([^)]*$/.test(before);
}

function tidy(raw: string): string {
  return raw
    .replace(TOKEN, (_, inside) => (faceIn(inside) ? `[[face ${faceIn(inside)}]]` : ' '))
    .replace(LINK, (whole, label) => (whole.startsWith('[[') ? whole : label))
    .replace(ADDRESS, '')
    .replace(PICTURE, '')
    .replace(/^\s*(?:#+|[-*+•])\s+/, '')
    .replace(/(\d)\s*\*\s*(?=\d)/g, '$1 × ')
    .replace(/[*`]|~~|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
    .replace(/(?<!\[)\[(?!\[)|\[\[(?!face \w+\]\])/g, '')
    .replace(/(?<!\[\[face \w+\]?)\]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,!?;:…](?:\s|$))/g, '')
    .trim();
}
