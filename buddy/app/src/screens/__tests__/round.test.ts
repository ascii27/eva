import { expect, test } from '@jest/globals';
import { dialogue, next, type RoundEffect, type RoundEvent, type RoundState } from '../round';

const IDLE: RoundState = { at: 'idle' };
const LISTENING: RoundState = { at: 'listening', lang: 'en', heard: '' };
const WAITING: RoundState = { at: 'waiting', id: 1, text: 'hi', lang: 'en' };
/** Her own hello has no id; an answer has its question's. */
const TALKING: RoundState = { at: 'talking' };
const ANSWERING: RoundState = { at: 'talking', id: 1 };
const EVERY = [IDLE, LISTENING, WAITING, TALKING, ANSWERING];

/** Plays events from a state; the last state and every effect. */
function play(from: RoundState, ...events: RoundEvent[]) {
  const effects: RoundEffect[] = [];
  let state = from;
  for (const e of events) {
    const r = next(state, e);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

test('a spoken question, start to finish', () => {
  const asked = play(
    IDLE,
    { type: 'press', lang: 'ja' },
    { type: 'partial', text: 'お話' },
    { type: 'release' },
    { type: 'final', id: 1, text: 'お話して' },
  );
  expect(asked).toEqual({ state: { at: 'waiting', id: 1, text: 'お話して', lang: 'ja' }, effects: ['startMic', 'stopMic', 'ask'] });
  expect(play(asked.state, { type: 'reply', id: 1 }).state).toEqual(ANSWERING);
  expect(play(ANSWERING, { type: 'done' })).toEqual({ state: IDLE, effects: [] });
});

test('pressing talk while she speaks silences her, then listens', () => {
  expect(play(TALKING, { type: 'press', lang: 'en' })).toEqual({ state: LISTENING, effects: ['stopSpeech', 'startMic'] });
});

test('a tap, or a hold with nothing heard, is not caught', () => {
  const r = play(IDLE, { type: 'press', lang: 'en' }, { type: 'release' }, { type: 'final', id: 1, text: ' ' });
  expect(r).toEqual({ state: IDLE, effects: ['startMic', 'stopMic', 'didNotCatch'] });
});

test('words that were heard count even when the last result comes back empty', () => {
  const r = play(LISTENING, { type: 'partial', text: 'tell me a story' }, { type: 'release' }, { type: 'final', id: 1, text: '' });
  expect(r.state).toEqual({ at: 'waiting', id: 1, text: 'tell me a story', lang: 'en' });
});

test('sliding away asks nothing, whatever arrives later', () => {
  const r = play(LISTENING, { type: 'partial', text: 'hello' }, { type: 'slideAway' }, { type: 'release' }, { type: 'final', id: 1, text: 'hello' });
  expect(r).toEqual({ state: IDLE, effects: ['abortMic'] });
});

test('the background stops the microphone and the speech from every state', () => {
  for (const s of EVERY) {
    const r = play(s, { type: 'background' });
    expect(r.state).toEqual(IDLE);
    expect(r.effects).toEqual(expect.arrayContaining(['abortMic', 'stopSpeech']));
    expect(r.effects.includes('cancel')).toBe('id' in s);
  }
});

test('changing character or voice starts clean', () => {
  expect(play(TALKING, { type: 'switch' })).toEqual({ state: IDLE, effects: ['stopSpeech'] });
  expect(play(LISTENING, { type: 'switch' })).toEqual({ state: IDLE, effects: ['abortMic'] });
  expect(play(WAITING, { type: 'switch' })).toEqual({ state: IDLE, effects: ['cancel'] });
});

test('typing interrupts her, and nothing typed is nothing sent', () => {
  const send: RoundEvent = { type: 'send', id: 1, text: ' hi ', lang: 'en' };
  expect(play(TALKING, send)).toEqual({ state: WAITING, effects: ['stopSpeech', 'ask'] });
  expect(play(LISTENING, send)).toEqual({ state: WAITING, effects: ['abortMic', 'ask'] });
  for (const s of EVERY) expect(play(s, { type: 'send', id: 2, text: '  ', lang: 'en' })).toEqual({ state: s, effects: [] });
});

test('she greets only when nothing else is going on', () => {
  expect(play(IDLE, { type: 'greet' }).state).toEqual(TALKING);
  expect(play(LISTENING, { type: 'greet' }).state).toEqual(LISTENING);
});

test('what comes too late is ignored', () => {
  expect(play(IDLE, { type: 'final', id: 1, text: 'late' })).toEqual({ state: IDLE, effects: [] });
  expect(play(IDLE, { type: 'partial', text: 'late' })).toEqual({ state: IDLE, effects: [] });
  expect(play(IDLE, { type: 'reply', id: 1 })).toEqual({ state: IDLE, effects: [] });
  expect(play(LISTENING, { type: 'reply', id: 1 })).toEqual({ state: LISTENING, effects: [] });
  expect(play(LISTENING, { type: 'done' })).toEqual({ state: LISTENING, effects: [] });
});

test('a failure never leaves her stuck', () => {
  expect(play(LISTENING, { type: 'fail' })).toEqual({ state: IDLE, effects: ['abortMic'] });
  expect(play(WAITING, { type: 'fail' })).toEqual({ state: IDLE, effects: ['cancel'] });
  expect(play(TALKING, { type: 'fail' })).toEqual({ state: IDLE, effects: ['stopSpeech'] });
});

test('pressing again before the last words are in starts over', () => {
  const r = play(IDLE, { type: 'press', lang: 'en' }, { type: 'release' }, { type: 'press', lang: 'en' });
  expect(r).toEqual({ state: LISTENING, effects: ['startMic', 'stopMic', 'abortMic', 'startMic'] });
  expect(play(r.state, { type: 'release' }).effects).toEqual(['stopMic']);
});

test('one release is enough', () => {
  expect(play(LISTENING, { type: 'release' }, { type: 'release' }).effects).toEqual(['stopMic']);
});

test('the box waits with her, and does not say hello before every answer', () => {
  expect(dialogue(IDLE, '', 'Luna')).toBe('Hi! I’m Luna.');
  expect(dialogue(WAITING, '', 'Luna')).toBe('…');
  expect(dialogue(TALKING, '', 'Luna')).toBe('…');
  expect(dialogue(TALKING, 'Once', 'Luna')).toBe('Once');
  expect(dialogue(LISTENING, 'old words', 'Luna')).toBe('I’m listening…');
  expect(dialogue({ ...LISTENING, heard: 'tell' }, 'old words', 'Luna')).toBe('tell');
});

test('an answer to an older question changes nothing', () => {
  const newer: RoundState = { at: 'waiting', id: 2, text: 'hi', lang: 'en' };
  expect(play(newer, { type: 'reply', id: 1 })).toEqual({ state: newer, effects: [] });
  expect(play(newer, { type: 'failed', id: 1, line: 'lost' })).toEqual({ state: newer, effects: [] });
});

test('a drop while she thinks or talks: she says that she lost you', () => {
  for (const s of [WAITING, ANSWERING]) expect(play(s, { type: 'failed', id: 1, line: 'lost' })).toEqual({ state: IDLE, effects: ['sayLost'] });
});

test.each<['asleep' | 'limit' | 'muddled', RoundEffect]>([['asleep', 'sayAsleep'], ['limit', 'sayLimit'], ['muddled', 'sayMuddled']])('%s has its own line', (line, effect) => {
  expect(play(WAITING, { type: 'failed', id: 1, line })).toEqual({ state: IDLE, effects: [effect] });
});

test('talk pressed while she answers: the answer is cancelled before she listens', () => {
  for (const [s, effects] of [[ANSWERING, ['cancel', 'stopSpeech', 'startMic']], [WAITING, ['cancel', 'startMic']]] as const) {
    expect(play(s, { type: 'press', lang: 'en' }).effects).toEqual(effects);
  }
});
