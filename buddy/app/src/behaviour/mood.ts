// What her face does about words as they are typed or heard, on the phone and before any answer.
// The patterns are the prototype's (rig.js, RULES), in its order: the first match wins.
import type { FaceName } from '../character/pose';

const MOODS: readonly (readonly [RegExp, FaceName])[] = [
  [/100|test|won|did it|passed|goal|できた|やった|満点/i, 'excited'],
  [/sad|mean|cry|lonely|bad day|hate|miss |かなしい|悲しい|いや|つらい/i, 'care'],
  [/持ち物|明日|あした/, 'happy'],
  [/tomorrow|bring|school/i, 'happy'],
  [/story|tell me|おはなし|お話/i, 'excited'],
  [/joke|funny|haha|lol|ww|笑/i, 'joy'],
  [/bored|nothing to do|ひま|暇/i, 'pout'],
  [/love|like you|best|cute|だいすき|大好き|かわいい/i, 'shy'],
  [/are you real|human|robot|alive|\bAI\b/i, 'curious'],
  [/tired|sleep|night|ねむい|おやすみ/i, 'sleepy'],
  [/homework|math|fraction|宿題|算数/i, 'curious'],
  [/hi\b|hello|hey|こんにちは|やあ/i, 'happy'],
];

export function moodOf(text: string): FaceName | null {
  return MOODS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}
