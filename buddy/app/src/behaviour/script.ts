// A line as it is written, "[[face joy]]Hi! [[wave]]", into the words she says and what her face and hands do on the way.
import { FACES, type FaceName } from '../character/pose';
import { CHARS_PER_SECOND, spokenLength } from '../speech/drain';
import type { Part } from '../speech/pieces';
import { GESTURES, type Gesture } from './performer';

export type Cue = { kind: 'face'; face: FaceName } | { kind: 'gesture'; gesture: Gesture };

export interface Script {
  text: string;
  /** The same words, cut wherever a cue stands, each with the face she wears for them. */
  parts: Part[];
  cues: { cue: Cue; atSeconds: number }[];
}

/** A whole token, or one cut off by the end of the text. */
const TOKEN = /\[\[(.*?)(\]\]|$)/gs;

export function parseScript(raw: string): Script {
  let text = '';
  let from = 0;
  let face: FaceName | null = null;
  const cues: Script['cues'] = [];
  const parts: Part[] = [];
  const add = (words: string) => {
    text += words;
    if (words) parts.push({ text: words, face });
  };
  for (const m of raw.matchAll(TOKEN)) {
    add(raw.slice(from, m.index));
    from = m.index + m[0].length;
    const cue = m[2] ? cueOf(m[1].trim()) : null;
    if (cue) cues.push({ cue, atSeconds: secondsToSay(text) });
    if (cue?.kind === 'face') face = cue.face;
  }
  add(raw.slice(from));
  return { text, parts, cues };
}

/** About how long Kokoro takes over it. */
export function secondsToSay(text: string): number {
  return spokenLength(text) / CHARS_PER_SECOND;
}

function cueOf(token: string): Cue | null {
  const face = /^face (\w+)$/.exec(token)?.[1];
  if (face) return Object.hasOwn(FACES, face) ? { kind: 'face', face: face as FaceName } : null;
  const gesture = GESTURES.find((g) => g === token);
  return gesture ? { kind: 'gesture', gesture } : null;
}
