import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

const wav = (samples: number) => {
  const b = new Uint8Array(44 + samples * 2);
  b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'data'].map((c) => c.charCodeAt(0)), 36);
  new DataView(b.buffer).setInt16(44, -16384, true);
  return b;
};
const disk = { missing: false };
jest.mock('../spoken', () => ({
  spoken: Object.assign((k: string) => (k === './index.json' ? [{ text: 'Hi there! Bye now.', file: '1.wav', marks: [[0, 0], [10, 1.5]] }] : 7), {
    keys: () => ['./index.json', './1.wav'],
  }),
}));
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => ({ downloadAsync: async () => ({ localUri: disk.missing ? null : 'file:///1.wav' }) }) } }));
jest.mock('expo-file-system', () => ({ File: class { bytes = async () => wav(24_000 * 2); } }));
const sink = { got: [] as { length: number; first: number }[], ended: false, stopped: false, cb: null as unknown as { onFirstAudio(): void; onDrained(): void } };
jest.mock('../audioOut', () => ({
  configureAudioSession: () => {},
  beginUtterance: (cb: typeof sink.cb) => {
    sink.cb = cb;
    return {
      enqueue: (c: Float32Array, shape: { onStart(): void }) => {
        if (!sink.got.length) cb.onFirstAudio();
        sink.got.push({ length: c.length, first: c[0] });
        shape.onStart();
      },
      finishInput: () => void (sink.ended = true),
      stop: () => void (sink.stopped = true),
    };
  },
}));
import { TurboModuleRegistry } from 'react-native';
import { playRecording, recordingOf } from '../recorded';

const settle = () => new Promise((r) => setTimeout(r, 150));
beforeEach(() => {
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue({} as never);
  Object.assign(sink, { got: [], ended: false, stopped: false });
  disk.missing = false;
});
afterEach(() => void jest.restoreAllMocks());

function handlers() {
  const log: string[] = [];
  return { log, onStart: () => void log.push('start'), onDone: () => void log.push('done'), onError: () => void log.push('error'), onPiece: (p: object) => void log.push(JSON.stringify(p)) };
}

test('only a line exactly as it was recorded has a recording', () => {
  expect(recordingOf('Hi there! Bye now.')).not.toBeNull();
  expect(recordingOf('Hi there! Bye.')).toBeNull();
});

test('there is none on a phone build that cannot play sound', () => {
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
  expect(recordingOf('Hi there! Bye now.')).toBeNull();
});

test('it is played whole, in pieces that say which letters are heard', async () => {
  const h = handlers();
  playRecording(recordingOf('Hi there! Bye now.')!, h);
  await settle();
  expect(sink.got.map((g) => g.length)).toEqual([36_000, 12_000]);
  expect(sink.got[0].first).toBe(-0.5);
  expect(h.log).toEqual(['start', '{"from":0,"to":10,"seconds":1.5}', '{"from":10,"to":18,"seconds":0.5}']);
  expect(sink.ended).toBe(true);
  sink.cb.onDrained();
  expect(h.log.pop()).toBe('done');
});

test('stopped before it is read, it is never heard', async () => {
  const h = handlers();
  playRecording(recordingOf('Hi there! Bye now.')!, h).stop();
  await settle();
  expect(sink.got).toEqual([]);
  expect(h.log).toEqual([]);
});

test('stopped while it plays, it is silent at once and says nothing more', async () => {
  const h = handlers();
  const p = playRecording(recordingOf('Hi there! Bye now.')!, h);
  await settle();
  p.stop();
  expect(sink.stopped).toBe(true);
  const before = [...h.log];
  sink.cb.onDrained();
  expect(h.log).toEqual(before);
});

test('a file that cannot be read is an error, before any sound', async () => {
  disk.missing = true;
  const h = handlers();
  playRecording(recordingOf('Hi there! Bye now.')!, h);
  await settle();
  expect(h.log).toEqual(['error']);
});
