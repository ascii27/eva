import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import type { LiveSpeaking } from '../../speech/live';
import { Answers } from '../answers';
import type { RoundEvent } from '../round';

let log: string[];
let events: RoundEvent[];
let alive: boolean;
let answers: Answers;
const Q = { id: 1, text: 'hi', lang: 'en' } as const;

beforeEach(() => {
  jest.useFakeTimers();
  log = [];
  events = [];
  alive = true;
  answers = new Answers({
    line: () => ({
      say: (id, text) => (alive ? (log.push(`say ${id} ${text}`), true) : false),
      cancel: (id) => void log.push(`cancel ${id}`),
    }),
    speak: (): LiveSpeaking => ({
      sentence: (n, raw, voice) => void log.push(`sentence ${n} ${raw} ${voice}`),
      sound: (n) => void log.push(`sound ${n}`),
      soundEnd: (n, ok) => void log.push(`soundEnd ${n} ${ok}`),
      end: () => void log.push('end'),
      stop: () => void log.push('stop'),
    }),
    on: (e) => events.push(e),
    slow: () => void log.push('slow'),
  });
  answers.state('ready');
});
afterEach(() => void jest.useRealTimers());

const sentence = (id = 1, n = 0) => answers.message({ type: 'sentence', id, n, text: 'Yes!', voice: 'live' });

test('a question and its answer', () => {
  answers.ask(Q);
  sentence();
  answers.sound(1, 0, new Int16Array(1));
  answers.message({ type: 'soundEnd', id: 1, n: 0, ok: true });
  answers.message({ type: 'done', id: 1 });
  expect(events).toEqual([{ type: 'reply', id: 1 }]);
  answers.spoken();
  expect(log).toEqual(['say 1 hi', 'sentence 0 Yes! live', 'sound 0', 'soundEnd 0 true', 'end']);
  expect(events).toEqual([{ type: 'reply', id: 1 }, { type: 'done' }]);
});

test('nothing of an older or cancelled answer is said', () => {
  answers.ask(Q);
  sentence();
  answers.cancel();
  expect(log.slice(-2)).toEqual(['cancel 1', 'stop']);
  answers.ask({ ...Q, id: 2 });
  const [before, told] = [[...log], [...events]];
  sentence(1, 1);
  answers.sound(1, 0, new Int16Array(1));
  answers.message({ type: 'soundEnd', id: 1, n: 0, ok: true });
  answers.message({ type: 'done', id: 1 });
  answers.message({ type: 'error', id: 1, line: 'lost' });
  expect([log, events]).toEqual([before, told]);
});

test('a drop while she thinks is told at once', () => {
  answers.ask(Q);
  answers.state('closed');
  expect(events).toEqual([{ type: 'failed', id: 1, line: 'lost' }]);
  // And not sent again.
  answers.state('opening');
  answers.state('ready');
  expect(log).toEqual(['say 1 hi']);
});

test.each<[string, () => void]>([
  ['a drop', () => answers.state('closed')],
  ['a loss further on', () => answers.message({ type: 'error', id: 1, line: 'lost' })],
])('%s while she talks: she finishes what she has, then says so', (_, lose) => {
  answers.ask(Q);
  sentence();
  lose();
  expect(log.at(-1)).toBe('end');
  expect(events).toEqual([{ type: 'reply', id: 1 }]);
  answers.spoken();
  expect(events.at(-1)).toEqual({ type: 'failed', id: 1, line: 'lost' });
});

test('no connection: she cannot wake up, at once', () => {
  alive = false;
  answers.state('closed');
  answers.ask(Q);
  expect(events).toEqual([{ type: 'failed', id: 1, line: 'asleep' }]);
});

test('a line just opening is waited for, three seconds at most', () => {
  alive = false;
  answers.state('opening');
  answers.ask(Q);
  jest.advanceTimersByTime(1000);
  expect(events).toEqual([]);
  alive = true;
  answers.state('ready');
  expect(log).toEqual(['say 1 hi']);
  jest.advanceTimersByTime(5000);
  expect(events).toEqual([]);
  answers.cancel();
  alive = false;
  answers.state('opening');
  answers.ask({ ...Q, id: 2 });
  jest.advanceTimersByTime(3000);
  expect(events).toEqual([{ type: 'failed', id: 2, line: 'asleep' }]);
});

test('too much for today', () => {
  answers.ask(Q);
  answers.message({ type: 'limit', line: 'limit' });
  expect(events).toEqual([{ type: 'failed', id: 1, line: 'limit' }]);
  answers.message({ type: 'limit', line: 'limit' });
  expect(events).toHaveLength(1);
});

test('after ten seconds she says that she is still thinking', () => {
  answers.ask(Q);
  jest.advanceTimersByTime(9999);
  expect(log).not.toContain('slow');
  jest.advanceTimersByTime(1);
  expect(log).toContain('slow');
  answers.cancel();
  answers.ask({ ...Q, id: 2 });
  sentence(2);
  jest.advanceTimersByTime(20_000);
  expect(log.filter((l) => l === 'slow')).toHaveLength(1);
});

test('an answer without a word is a muddle', () => {
  answers.ask(Q);
  answers.message({ type: 'done', id: 1 });
  expect(events).toEqual([{ type: 'failed', id: 1, line: 'muddled' }]);
});

test('a drop after the whole answer is here: she does not ask for it again', () => {
  answers.ask(Q);
  sentence();
  answers.message({ type: 'done', id: 1 });
  answers.state('closed');
  answers.spoken();
  expect(events.at(-1)).toEqual({ type: 'done' });
});
