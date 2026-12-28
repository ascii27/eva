// A line cut into the pieces Kokoro makes one at a time, and how much of it must be ready before she starts.
//
// The library can cut a line itself, but it starts with a short piece and follows it with a long one. On an iPhone SE
// speech is made about as fast as it plays, so the short one was over before the long one was ready, and she stopped
// in the middle of a line. It also reads the whole line at one speed.
import type { FaceName } from '../character/pose';
import { deliveryOf, type Delivery } from './feeling';
import { splitByLanguage } from './japanese/script';

/** Some of the words, and the face she wears for them. */
export interface Part {
  text: string;
  face: FaceName | null;
}

export interface Piece {
  /** What Kokoro is given: words, or for Japanese the sounds themselves. */
  say: string;
  phonemize: boolean;
  delivery: Delivery;
  /** The breath after it, in seconds, before the feeling's part in it. */
  breath: number;
  /** Which letters of the line it covers, with the spaces after it. */
  from: number;
  to: number;
}

const SENTENCE = /.*?(?:[.!?…]+["'”’)]*(?=\s|$)|[。！？]+|$)\s*/gsu;
const CLAUSE = /.*?(?:[,:;](?=\s)|[、]|$)\s*/gsu;
/** Something to say, not only marks or emoji. */
const WORDS = /[\p{L}\p{N}]/u;
/** An opening sentence longer than this is cut at a comma, if what comes before it is not too short to sound right. */
const LONG_OPENING_S = 1.3;
const SHORT_CLAUSE_S = 0.5;

/** The library's own breaths, in seconds. */
const BREATHS: Record<string, number> = { '.': 0.375, '?': 0.5, '!': 0.25, ';': 0.4, '…': 0.6, ',': 0.13, ':': 0.25 };

const cut = (text: string, by: RegExp) => [...text.matchAll(by)].map((m) => m[0]).filter(Boolean);

/** read turns Japanese into sounds, or into nothing when it cannot. */
export function piecesOf(parts: readonly Part[], feeling: number, read: (japanese: string) => string): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  const add = (text: string, phonemize: boolean, delivery: Delivery) => {
    const from = at;
    at += [...text].length;
    const say = !WORDS.test(text) ? '' : phonemize ? text.trim() : read(text.trim());
    if (say) pieces.push({ say, phonemize, delivery, breath: BREATHS[say.replace(/["'”’)]+$/, '').slice(-1)] ?? 0, from, to: at });
    // Nothing to say, so its letters come along with the piece before.
    else if (pieces.length) pieces[pieces.length - 1].to = at;
  };
  for (const { text, face } of parts) {
    const delivery = deliveryOf(face, feeling);
    for (const run of splitByLanguage(text)) {
      for (const sentence of cut(run.text, SENTENCE)) {
        const [first, ...rest] = pieces.length || soundSeconds(sentence, 1) < LONG_OPENING_S ? [sentence] : cut(sentence, CLAUSE);
        if (rest.length && soundSeconds(first, 1) >= SHORT_CLAUSE_S) {
          add(first, run.lang === 'en', delivery);
          add(rest.join(''), run.lang === 'en', delivery);
        } else add(sentence, run.lang === 'en', delivery);
      }
    }
  }
  return pieces;
}

/** About how long the sound of it is, without the breath; fitted to Kokoro saying every line in lines.ts. */
export function soundSeconds(say: string, speed: number): number {
  return (0.15 + 0.049 * say.trim().length) / speed;
}

/** A silence this long between two sentences is only a breath, and starting sooner is worth it. */
const BREATH_S = 0.3;
const STEP_S = 0.05;

/**
 * How many seconds must be ready to play for each of the pieces still to be made to be at most a breath late. It falls
 * by a second every second, as they are being made. rate is how many seconds of sound are made in one second.
 */
export function leadFor(left: readonly { seconds: number; pause: number }[], rate: number): number {
  const late = (lead: number) => {
    let made = 0;
    let end = lead;
    return left.some(({ seconds, pause }) => {
      made += seconds / rate;
      if (made - end > BREATH_S) return true;
      end = Math.max(end, made) + seconds + pause;
      return false;
    });
  };
  let lead = 0;
  while (late(lead)) lead += STEP_S;
  return lead;
}
