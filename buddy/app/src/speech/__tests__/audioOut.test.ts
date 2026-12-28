import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

const node = {
  detune: { value: 0 },
  queued: [] as Float32Array[],
  onBufferEnded: () => {},
  connect: () => {},
  disconnect: () => {},
  start: () => {},
  stop: () => {},
  clearBuffers: () => {},
  enqueueBuffer: (b: { pcm: Float32Array }) => void node.queued.push(b.pcm),
};
let options: unknown;
jest.mock('react-native-audio-api', () => ({
  AudioManager: {},
  AudioContext: class {
    state = 'running';
    createBufferQueueSource(o: unknown) {
      options = o;
      return node;
    }
    createBuffer(_: number, length: number, rate: number) {
      const b = { duration: length / rate, pcm: new Float32Array() as Float32Array, copyToChannel: (pcm: Float32Array) => void (b.pcm = pcm) };
      return b;
    }
  },
}));
import { beginUtterance, type PlaybackStats } from '../audioOut';

let heard: string[];
let stats: PlaybackStats | undefined;
const callbacks = { onFirstAudio: () => {}, onDrained: () => void heard.push('drained'), onEnded: (s: PlaybackStats) => void (stats = s) };
const sentence = (name: string, cents: number, loud = 1) => ({ cents, loud, pauseS: 0.25, onStart: () => void heard.push(`${name} at ${node.detune.value}`) });
const second = () => new Float32Array(24_000).fill(0.5);

beforeEach(() => {
  jest.useFakeTimers();
  heard = [];
  node.queued = [];
  node.detune.value = 0;
});
afterEach(() => void jest.useRealTimers());

test('each sentence has its own pitch, set in the silence before it', () => {
  const sink = beginUtterance(callbacks, true);
  expect(options).toEqual({ pitchCorrection: true });
  sink.enqueue(second(), sentence('sad', -100), 0);
  sink.enqueue(second(), sentence('glad', 300), 0);
  sink.finishInput();
  expect(heard).toEqual(['sad at -100']);
  node.onBufferEnded();
  expect(node.detune.value).toBe(300);
  node.onBufferEnded();
  node.onBufferEnded();
  node.onBufferEnded();
  expect(heard).toEqual(['sad at -100', 'glad at 300', 'drained']);
  expect(stats).toMatchObject({ how: 'drained', underruns: 0, longestGapMs: 0, playedS: 2.5 });
});

test('a sentence that arrives during the silence still has its pitch before it is heard', () => {
  const sink = beginUtterance(callbacks, true);
  sink.enqueue(second(), sentence('one', 0), 0);
  node.onBufferEnded();
  sink.enqueue(second(), sentence('two', 200), 0);
  expect(node.detune.value).toBe(200);
  expect(heard).toEqual(['one at 0']);
  sink.stop();
});

test('nothing plays until the lead is there', () => {
  const sink = beginUtterance(callbacks);
  sink.enqueue(second(), sentence('one', 0), 2);
  expect(node.queued).toHaveLength(0);
  sink.enqueue(second(), sentence('two', 0), 2);
  expect(node.queued).toHaveLength(4);
  sink.stop();
});

test('the lead is time, so waiting is as good as more sound', () => {
  const sink = beginUtterance(callbacks);
  sink.enqueue(second(), sentence('one', 0), 1.75);
  jest.advanceTimersByTime(450);
  expect(node.queued).toHaveLength(0);
  jest.advanceTimersByTime(100);
  expect(node.queued).toHaveLength(2);
  sink.stop();
});

test('a line stopped while it waits stays silent', () => {
  const sink = beginUtterance(callbacks);
  sink.enqueue(second(), sentence('one', 0), 1.75);
  sink.stop();
  jest.advanceTimersByTime(2000);
  expect(node.queued).toHaveLength(0);
});

test('louder is louder but never past full; softer is softer', () => {
  const sink = beginUtterance(callbacks);
  sink.enqueue(second(), sentence('loud', 0, 3), 0);
  sink.enqueue(second(), sentence('soft', 0, 0.5), 0);
  expect(node.queued[0][0]).toBe(1);
  expect(node.queued[2][0]).toBe(0.25);
  sink.stop();
});

test('a gap is counted and timed', () => {
  const sink = beginUtterance(callbacks);
  sink.enqueue(second(), sentence('one', 0), 0);
  node.onBufferEnded();
  node.onBufferEnded();
  jest.advanceTimersByTime(700);
  sink.enqueue(second(), sentence('two', 0), 0);
  sink.finishInput();
  node.onBufferEnded();
  node.onBufferEnded();
  expect(stats).toMatchObject({ underruns: 1, longestGapMs: 700 });
});
