// What her face does about words as they are typed or heard, on the phone and before any answer.
// The patterns are the prototype's (rig.js, RULES), in its order: the first match wins.
import type { FaceName } from '../character/pose';

/** What her words are about. The names are only for finding the line that answers them. */
export const TOPICS = [
  { id: 'won', words: /100|test|won|did it|passed|goal|できた|やった|満点/i, face: 'excited' },
  { id: 'sad', words: /sad|mean|cry|lonely|bad day|hate|miss |かなしい|悲しい|いや|つらい/i, face: 'care' },
  { id: 'packJa', words: /持ち物|明日|あした/, face: 'happy' },
  { id: 'pack', words: /tomorrow|bring|school/i, face: 'happy' },
  { id: 'story', words: /story|tell me(?!.*(joke|funny))|おはなし|お話/i, face: 'excited' },
  { id: 'joke', words: /joke|funny|haha|lol|ww|笑/i, face: 'joy' },
  { id: 'bored', words: /bored|nothing to do|ひま|暇/i, face: 'pout' },
  { id: 'love', words: /love|like you|best|cute|だいすき|大好き|かわいい/i, face: 'shy' },
  { id: 'real', words: /are you real|human|robot|alive|\bAI\b/i, face: 'curious' },
  { id: 'sleepy', words: /tired|sleep|night|ねむい|おやすみ/i, face: 'sleepy' },
  { id: 'homework', words: /homework|math|fraction|宿題|算数/i, face: 'curious' },
  { id: 'hi', words: /hi\b|hello|hey|こんにちは|やあ/i, face: 'happy' },
] as const satisfies readonly { id: string; words: RegExp; face: FaceName }[];

export type Topic = (typeof TOPICS)[number];

export function topicOf(text: string): Topic | null {
  return TOPICS.find(({ words }) => words.test(text)) ?? null;
}

export function moodOf(text: string): FaceName | null {
  return topicOf(text)?.face ?? null;
}
