import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { TurboModuleRegistry } from 'react-native';
import type { Shape, UtteranceCallbacks } from '../audioOut';
import type { KokoroSpeakHandlers } from '../kokoro';

/** The player: what it was given, and the test says when each piece is heard. */
const mockOut = {
  here: true,
  sinks: [] as { cb: UtteranceCallbacks; pieces: { seconds: number; shape: Shape; lead: number }[]; finished: boolean; stopped: boolean; held: boolean }[],
};
jest.mock('../audioOut', () => ({
  configureAudioSession: () => {},
  beginUtterance: (cb: UtteranceCallbacks) => {
    const s = { cb, pieces: [] as never[], finished: false, stopped: false, held: false };
    mockOut.sinks.push(s);
    return {
      enqueue: (pcm: Float32Array, shape: Shape, lead: number) => void (s.pieces as unknown[]).push({ seconds: pcm.length / 24_000, shape, lead }),
      finishInput: () => void (s.finished = true),
      hold: (on: boolean) => void (s.held = on),
      stop: () => void (s.stopped = true),
    };
  },
}));
const mockKokoro = { state: 'ready', spoken: [] as string[], stops: 0, on: null as unknown as KokoroSpeakHandlers };
jest.mock('../recorded', () => ({ recordingOf: () => null }));
jest.mock('../kokoro', () => ({
  chosenVoice: () => 'buddy',
  voiceState: () => ({ state: mockKokoro.state }),
  tuning: () => ({ speed: 1 }),
  speakWithKokoro: (parts: { text: string }[], on: KokoroSpeakHandlers) => {
    mockKokoro.spoken.push(parts.map((p) => p.text).join(''));
    mockKokoro.on = on;
  },
  stopKokoro: () => void mockKokoro.stops++,
}));

import { sayLive } from '../live';
import { say } from '../say';

const pcm = (seconds: number) => new Int16Array(Math.round(seconds * 24_000)).fill(1000);
function listener() {
  const l = {
    log: [] as string[],
    shown: '',
    onStart: () => void l.log.push('start'),
    onCue: (c: object) => void l.log.push(String(Object.values(c).pop())),
    onWords: (s: string) => void (l.shown = s),
    onDone: (spoken: boolean) => void l.log.push(`done ${spoken}`),
  };
  return l;
}
const sink = () => mockOut.sinks.at(-1)!;
/** This piece is heard now. */
const hear = (i: number, s = sink()) => {
  if (i === 0) s.cb.onFirstAudio();
  s.cb.onFlowing?.(true);
  s.pieces[i].shape.onStart();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(() => (mockOut.here ? {} : null) as never);
  Object.assign(mockOut, { here: true, sinks: [] });
  Object.assign(mockKokoro, { state: 'ready', spoken: [], stops: 0 });
});
afterEach(() => void jest.useRealTimers());

test('she starts once a quarter of a second is ready, not before', () => {
  const live = sayLive(listener());
  live.sentence(0, 'Hi there, my friend.', 'live');
  live.sound(0, pcm(0.1));
  live.sound(0, pcm(0.1));
  expect(mockOut.sinks.flatMap((s) => s.pieces)).toEqual([]);
  live.sound(0, pcm(0.1));
  expect(sink().pieces.map((p) => [p.seconds.toFixed(2), p.lead])).toEqual([['0.30', 0]]);
});

test('a sentence shorter than that plays when it is whole', () => {
  const live = sayLive(listener());
  live.sentence(0, 'Hi!', 'live');
  live.sound(0, pcm(0.1));
  live.soundEnd(0, true);
  expect(sink().pieces).toHaveLength(1);
});

test('words and faces come with the sentence being heard, never before', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, '[[face joy]]Hi there!', 'live');
  live.sentence(1, '[[face curious]]What is new?', 'live');
  live.sound(0, pcm(1));
  live.soundEnd(0, true);
  live.sound(1, pcm(1));
  live.soundEnd(1, true);
  jest.advanceTimersByTime(3000);
  expect([l.log, l.shown]).toEqual([[], '']);
  hear(0);
  jest.advanceTimersByTime(500);
  expect(l.log).toEqual(['start', 'joy']);
  expect(l.shown.length).toBeGreaterThan(2);
  expect(l.shown.length).toBeLessThan(8);
  jest.advanceTimersByTime(3000);
  expect(l.shown).toBe('Hi there!');
  hear(1);
  jest.advanceTimersByTime(500);
  expect(l.log).toEqual(['start', 'joy', 'curious']);
  expect(l.shown.startsWith('Hi there! What')).toBe(true);
  live.end();
  expect(sink().finished).toBe(true);
  sink().cb.onDrained();
  expect(l.shown).toBe('Hi there! What is new?');
  expect(l.log).toEqual(['start', 'joy', 'curious', 'done true']);
  expect(mockKokoro.spoken).toEqual([]);
});

test('Japanese sentences are not pushed apart', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'うん。', 'live');
  live.sentence(1, 'いいね！', 'live');
  for (const n of [0, 1]) {
    live.sound(n, pcm(1));
    live.soundEnd(n, true);
  }
  live.end();
  hear(0);
  hear(1);
  sink().cb.onDrained();
  expect(l.shown).toBe('うん。いいね！');
});

test('running out of sound holds her still, and does not end the reply', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'This is quite a long sentence, is it not?', 'live');
  live.sound(0, pcm(0.5));
  hear(0);
  jest.advanceTimersByTime(300);
  sink().cb.onFlowing?.(false);
  const { shown } = l;
  jest.advanceTimersByTime(8000);
  expect(l.shown).toBe(shown);
  expect(sink().held).toBe(true);
  expect(sink().finished).toBe(false);
  live.sound(0, pcm(0.5));
  hear(1);
  jest.advanceTimersByTime(300);
  expect(l.shown.length).toBeGreaterThan(shown.length);
  expect(l.log).toEqual(['start']);
});

test('sound that fails before any was played: the phone says that sentence', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'One is here.', 'live');
  live.sentence(1, 'Two is here.', 'live');
  live.sound(0, pcm(1));
  live.soundEnd(0, true);
  live.sound(1, pcm(0.1));
  live.soundEnd(1, false);
  // It waits for the live voice to finish.
  expect(mockKokoro.spoken).toEqual([]);
  expect(sink().finished).toBe(true);
  hear(0);
  sink().cb.onDrained();
  expect(mockKokoro.spoken).toEqual(['Two is here.']);
  live.end();
  expect(l.log).toEqual(['start']);
  mockKokoro.on.onStart();
  mockKokoro.on.onDone();
  expect(l.shown).toBe('One is here. Two is here.');
  expect(l.log).toEqual(['start', 'done true']);
});

test('sound that fails part-way is not said again', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'One is here.', 'live');
  live.sound(0, pcm(0.5));
  live.soundEnd(0, false);
  live.sentence(1, 'Two is here.', 'phone');
  live.end();
  hear(0);
  sink().cb.onDrained();
  expect(mockKokoro.spoken).toEqual(['Two is here.']);
  mockKokoro.on.onDone();
  jest.advanceTimersByTime(5000);
  expect(l.shown).toBe('One is here. Two is here.');
  expect(l.log.at(-1)).toBe('done false');
});

test('phone sentences: the first at once, what came meanwhile in one breath', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, '[[face joy]]One.', 'phone');
  live.sentence(1, 'Two.', 'phone');
  live.sentence(2, 'Three.', 'phone');
  live.end();
  expect(mockKokoro.spoken).toEqual(['One.']);
  mockKokoro.on.onStart();
  mockKokoro.on.onDone();
  expect(mockKokoro.spoken).toEqual(['One.', 'Two. Three.']);
  mockKokoro.on.onStart();
  mockKokoro.on.onDone();
  expect(l.shown).toBe('One. Two. Three.');
  expect(l.log).toEqual(['start', 'joy', 'done true']);
  expect(mockOut.sinks).toEqual([]);
});

test('no voice on the phone: the words come at reading speed, and she says so', () => {
  mockKokoro.state = 'error';
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'Hello there my dear friend.', 'phone');
  live.end();
  jest.advanceTimersByTime(300);
  expect(l.shown.length).toBeGreaterThan(0);
  expect(l.shown.length).toBeLessThan(20);
  jest.advanceTimersByTime(5000);
  expect(l.shown).toBe('Hello there my dear friend.');
  expect(l.log).toEqual(['start', 'done false']);
});

test('no player on this phone: live sentences are said another way', () => {
  mockOut.here = false;
  const live = sayLive(listener());
  live.sentence(0, 'Hi there.', 'live');
  live.sound(0, pcm(1));
  expect(mockKokoro.spoken).toEqual(['Hi there.']);
});

test('stop is at once, and what arrives later is ignored', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'One is here.', 'live');
  live.sound(0, pcm(0.5));
  hear(0);
  live.stop();
  expect(sink().stopped).toBe(true);
  const before = [...l.log, l.shown];
  live.sentence(1, 'Two.', 'phone');
  live.sound(0, pcm(1));
  live.soundEnd(0, true);
  live.end();
  sink().cb.onDrained();
  jest.advanceTimersByTime(5000);
  expect([...l.log, l.shown]).toEqual(before);
  expect(mockKokoro.spoken).toEqual([]);
  expect(mockOut.sinks).toHaveLength(1);
});

test('stop silences the phone voice too', () => {
  const live = sayLive(listener());
  live.sentence(0, 'One.', 'phone');
  const before = mockKokoro.stops;
  live.stop();
  expect(mockKokoro.stops - before).toBe(1);
});

test('a line of her own and a live reply never overlap', () => {
  const live = sayLive(listener());
  live.sentence(0, 'One is here.', 'live');
  live.sound(0, pcm(0.5));
  say('Hello.', listener());
  expect(sink().stopped).toBe(true);
  const l = listener();
  const spoken = say('Hello again.', l);
  sayLive(listener());
  mockKokoro.on.onDone();
  expect(l.log).toEqual([]);
  spoken.stop();
});

test('an end with nothing said finishes cleanly', () => {
  const l = listener();
  sayLive(l).end();
  expect(l.log).toEqual(['done true']);
});

test('an end in the middle, when the line dropped: she says what she has', () => {
  const l = listener();
  const live = sayLive(l);
  live.sentence(0, 'One is here.', 'live');
  live.sound(0, pcm(0.5));
  live.sentence(1, 'Two is here.', 'live');
  live.end();
  hear(0);
  sink().cb.onDrained();
  expect(mockKokoro.spoken).toEqual(['Two is here.']);
  mockKokoro.on.onDone();
  jest.advanceTimersByTime(5000);
  expect(l.log.at(-1)).toBe('done false');
});

test('a player that dies: what was not heard is said by the phone', () => {
  const l = listener();
  const live = sayLive(l);
  for (const [n, text] of ['One is here.', 'Two is here.'].entries()) {
    live.sentence(n, text, 'live');
    live.sound(n, pcm(1));
    live.soundEnd(n, true);
  }
  hear(0);
  sink().cb.onStalled?.();
  sink().cb.onDrained();
  expect(mockKokoro.spoken).toEqual(['Two is here.']);
  live.end();
  mockKokoro.on.onStart();
  mockKokoro.on.onDone();
  expect(l.shown).toBe('One is here. Two is here.');
  expect(l.log.at(-1)).toBe('done false');
});
