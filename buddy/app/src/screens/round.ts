// One turn of talking: she listens, thinks, answers. Pure: an event goes in, the next state and what to do come out.
import type { LineId } from '../gateway/wire';
import type { Lang } from '../speech/listen';

export type RoundState =
  | { at: 'idle' }
  /** released: she has let go, and the last words are on their way. */
  | { at: 'listening'; lang: Lang; heard: string; released?: true }
  | { at: 'waiting'; id: number; text: string; lang: Lang }
  /** id: the question this answers. Her hello and her own fixed lines answer none. */
  | { at: 'talking'; id?: number };

export type RoundEvent =
  | { type: 'press'; lang: Lang }
  | { type: 'partial'; text: string }
  | { type: 'release' }
  | { type: 'slideAway' }
  /** The microphone is closed, and this is all it heard. */
  | { type: 'final'; id: number; text: string }
  | { type: 'send'; id: number; text: string; lang: Lang }
  /** The first words of the answer to question id. */
  | { type: 'reply'; id: number }
  /** There will be no answer, or no more of it; line is what she says about it. */
  | { type: 'failed'; id: number; line: LineId }
  /** She speaks first: hello, or a sample of a voice. */
  | { type: 'greet' }
  | { type: 'done' }
  | { type: 'fail' }
  | { type: 'background' }
  /** Another character or voice. */
  | { type: 'switch' };

export type RoundEffect =
  | 'startMic' | 'stopMic' | 'abortMic' | 'stopSpeech' | 'ask' | 'didNotCatch'
  /** The gateway is told that the answer is no longer wanted. */
  | 'cancel'
  | 'sayLost' | 'sayAsleep' | 'sayLimit' | 'sayMuddled';

const SAYS: Record<LineId, RoundEffect> = { lost: 'sayLost', asleep: 'sayAsleep', limit: 'sayLimit', muddled: 'sayMuddled' };

interface Step {
  state: RoundState;
  effects: RoundEffect[];
}

const IDLE: RoundState = { at: 'idle' };

export function next(s: RoundState, e: RoundEvent): Step {
  const stay: Step = { state: s, effects: [] };
  switch (e.type) {
    case 'press':
      if (s.at === 'listening' && !s.released) return stay;
      return { state: { at: 'listening', lang: e.lang, heard: '' }, effects: [...quiet(s), 'startMic'] };
    case 'partial':
      return s.at === 'listening' ? { state: { ...s, heard: e.text }, effects: [] } : stay;
    case 'release':
      return s.at === 'listening' && !s.released ? { state: { ...s, released: true }, effects: ['stopMic'] } : stay;
    case 'slideAway':
      return s.at === 'listening' ? { state: IDLE, effects: ['abortMic'] } : stay;
    case 'final': {
      if (s.at !== 'listening') return stay;
      const text = e.text.trim() || s.heard.trim();
      return text ? { state: { at: 'waiting', id: e.id, text, lang: s.lang }, effects: ['ask'] } : { state: IDLE, effects: ['didNotCatch'] };
    }
    case 'send': {
      const text = e.text.trim();
      return text ? { state: { at: 'waiting', id: e.id, text, lang: e.lang }, effects: [...quiet(s), 'ask'] } : stay;
    }
    case 'reply':
      return s.at === 'waiting' && s.id === e.id ? { state: { at: 'talking', id: e.id }, effects: [] } : stay;
    case 'failed':
      return (s.at === 'waiting' || s.at === 'talking') && s.id === e.id ? { state: IDLE, effects: [SAYS[e.line]] } : stay;
    case 'greet':
      return s.at === 'idle' ? { state: { at: 'talking' }, effects: [] } : stay;
    case 'done':
      return s.at === 'talking' ? { state: IDLE, effects: [] } : stay;
    case 'fail':
    case 'switch':
      return { state: IDLE, effects: quiet(s) };
    case 'background':
      // Both, whatever the state says: this is the one that must not be wrong.
      return { state: IDLE, effects: 'id' in s ? ['cancel', 'abortMic', 'stopSpeech'] : ['abortMic', 'stopSpeech'] };
  }
}

/** What it takes to end this state now. */
function quiet(s: RoundState): RoundEffect[] {
  if (s.at === 'waiting') return ['cancel'];
  if (s.at === 'talking') return s.id === undefined ? ['stopSpeech'] : ['cancel', 'stopSpeech'];
  if (s.at === 'listening') return ['abortMic'];
  return [];
}

/** What the box under her says. */
export function dialogue(s: RoundState, shown: string, name: string): string {
  if (s.at === 'listening') return s.heard || 'I’m listening…';
  return shown || (s.at === 'idle' ? `Hi! I’m ${name}.` : '…');
}
