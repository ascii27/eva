import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import type { KokoroSpeakHandlers } from '../kokoro';

const kokoro = { state: 'ready', speed: 1, spoken: [] as string[], stops: 0, on: null as unknown as KokoroSpeakHandlers };
jest.mock('../kokoro', () => ({
  voiceState: () => ({ state: kokoro.state }),
  tuning: () => ({ speed: kokoro.speed, cents: 0, share: 1 }),
  speakWithKokoro: (parts: { text: string }[], on: KokoroSpeakHandlers) => {
    kokoro.spoken.push(parts.map((p) => p.text).join(''));
    kokoro.on = on;
  },
  stopKokoro: () => {
    kokoro.stops++;
  },
}));

import { say } from '../say';

function listener() {
  const l = {
    log: [] as string[],
    shown: '',
    onStart: () => void l.log.push('start'),
    onCue: (c: { kind: string }) => void l.log.push(JSON.stringify(Object.values(c).pop())),
    onWords: (s: string) => void (l.shown = s),
    onDone: (spoken: boolean) => void l.log.push(`done ${spoken}`),
  };
  return l;
}

const LINE = '[[face joy]]Hi there! [[wave]]Bye now.';
const WORDS = 'Hi there! Bye now.';

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(kokoro, { state: 'ready', speed: 1, spoken: [], stops: 0 });
});
afterEach(() => {
  jest.useRealTimers();
});

test('with no voice she shows the words at reading speed', () => {
  kokoro.state = 'error';
  const l = listener();
  say(LINE, l);
  jest.advanceTimersByTime(400);
  expect(l.shown.length).toBeGreaterThan(0);
  expect(l.shown.length).toBeLessThan(WORDS.length);
  jest.advanceTimersByTime(3000);
  expect(l.shown).toBe(WORDS);
  expect(l.log).toEqual(['start', '"joy"', '"wave"', 'done false']);
  expect(kokoro.spoken).toEqual([]);
});

test('words and cues wait for the sound, and stand still in its gaps', () => {
  const l = listener();
  say(LINE, l);
  expect(kokoro.spoken).toEqual([WORDS]);
  jest.advanceTimersByTime(3000);
  expect(l.log).toEqual([]);
  kokoro.on.onStart();
  kokoro.on.onFlowing?.(true);
  jest.advanceTimersByTime(300);
  expect(l.log).toEqual(['start', '"joy"']);
  kokoro.on.onFlowing?.(false);
  const before = l.shown;
  jest.advanceTimersByTime(5000);
  expect(l.shown).toBe(before);
  kokoro.on.onFlowing?.(true);
  jest.advanceTimersByTime(700);
  expect(l.log).toEqual(['start', '"joy"', '"wave"']);
});

test('when the sound ends early, the rest of the words and cues still come', () => {
  const l = listener();
  say(LINE, l);
  kokoro.on.onStart();
  kokoro.on.onDone();
  expect(l.shown).toBe(WORDS);
  expect(l.log).toEqual(['start', '"joy"', '"wave"', 'done true']);
});

test.each([
  ['fails before a sound', () => kokoro.on.onError(new Error('x'), false)],
  [
    'fails part-way',
    () => {
      kokoro.on.onStart();
      kokoro.on.onError(new Error('x'), true);
    },
  ],
  [
    'stalls',
    () => {
      kokoro.on.onStart();
      kokoro.on.onStalled?.(true);
      kokoro.on.onDone();
    },
  ],
])('a voice that %s leaves the words, and says so', (_, fail) => {
  const l = listener();
  say(LINE, l);
  fail();
  jest.advanceTimersByTime(3000);
  expect(l.shown).toBe(WORDS);
  expect(l.log).toEqual(['start', '"joy"', '"wave"', 'done false']);
});

test('stop is at once and for good', () => {
  const l = listener();
  const speaking = say(LINE, l);
  kokoro.on.onStart();
  kokoro.on.onFlowing?.(true);
  speaking.stop();
  expect(kokoro.stops).toBe(1);
  const before = [...l.log];
  kokoro.on.onDone();
  jest.advanceTimersByTime(5000);
  expect(l.log).toEqual(before);
  speaking.stop();
  expect(kokoro.stops).toBe(1);
});

test('a stop from inside a callback ends it there', () => {
  kokoro.state = 'error';
  const l = listener();
  const speaking = say(LINE, { ...l, onCue: () => speaking.stop() });
  jest.advanceTimersByTime(5000);
  expect(l.log).toEqual(['start']);
  expect(l.shown).toBe('');
});

test('a new line silences the last one', () => {
  const a = listener();
  say(LINE, a);
  const first = kokoro.on;
  first.onStart();
  say('Next.', listener());
  expect(kokoro.stops).toBe(1);
  first.onDone();
  expect(a.log).not.toContain('done true');
});

test('the bench hears how the sound went', () => {
  const played: unknown[] = [];
  say(LINE, { ...listener(), onPlayed: (s) => void played.push(s) });
  const stats = { how: 'drained' as const, synthesizedS: 1, playedS: 1, chunks: 2, underruns: 1, longestGapMs: 90, madeInMs: 500 };
  kokoro.on.onEnded?.(stats);
  expect(played).toEqual([stats]);
});

test('a faster voice has faster words', () => {
  const after = (speed: number) => {
    kokoro.speed = speed;
    const l = listener();
    const s = say(LINE, l);
    kokoro.on.onStart();
    kokoro.on.onFlowing?.(true);
    jest.advanceTimersByTime(600);
    s.stop();
    return l.shown.length;
  };
  expect(after(1.5)).toBeGreaterThan(after(1));
});

test('words and cues keep to the sentence being heard, however slowly she says it', () => {
  const l = listener();
  say(LINE, l);
  kokoro.on.onStart();
  kokoro.on.onFlowing?.(true);
  kokoro.on.onPiece?.({ from: 0, to: 10, seconds: 4 });
  jest.advanceTimersByTime(2000);
  expect(l.shown.length).toBeGreaterThan(3);
  expect(l.shown.length).toBeLessThan(7);
  jest.advanceTimersByTime(6000);
  // The next sentence has not begun.
  expect(l.shown).toBe('Hi there! ');
  kokoro.on.onPiece?.({ from: 10, to: 18, seconds: 0.4 });
  jest.advanceTimersByTime(500);
  expect(l.shown).toBe(WORDS);
});

test('a sentence that begins early brings the words before it along', () => {
  const l = listener();
  say(LINE, l);
  kokoro.on.onStart();
  kokoro.on.onFlowing?.(true);
  kokoro.on.onPiece?.({ from: 10, to: 18, seconds: 4 });
  jest.advanceTimersByTime(50);
  expect(l.shown.startsWith('Hi there! ')).toBe(true);
  expect(l.log).toEqual(['start', '"joy"', '"wave"']);
});
