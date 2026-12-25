import { beforeEach, expect, jest, test } from '@jest/globals';

const device = { onDevice: ['en-US', 'ja-JP'], granted: true, module: true, starts: [] as Record<string, unknown>[], calls: [] as string[] };
const listeners: Record<string, (e: unknown) => void> = {};
const emit = (name: string, e: unknown = {}) => listeners[name]?.(e);

const mockRecogniser = {
  isRecognitionAvailable: () => true,
  requestPermissionsAsync: async () => ({ granted: device.granted }),
  start: (o: Record<string, unknown>) => void device.starts.push(o),
  stop: () => void device.calls.push('stop'),
  abort: () => void device.calls.push('abort'),
  addListener: (name: string, fn: (e: unknown) => void) => {
    listeners[name] = fn;
    return { remove: () => {} };
  },
};
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => {
    if (!device.module) return null;
    return name === 'EvaListening' ? { supportsOnDevice: (l: string) => device.onDevice.includes(l) } : {};
  },
}));
jest.mock('expo-speech-recognition', () => ({ ExpoSpeechRecognitionModule: mockRecogniser }));

import { listen, type Lang } from '../listen';

function start(lang: Lang = 'en') {
  const log: string[] = [];
  const l = listen(lang, {
    onWords: (t) => void log.push(`words ${t}`),
    onEnd: (t) => void log.push(`end ${t}`),
    onBlocked: (why) => void log.push(`blocked ${why}`),
  });
  return { ...l, log };
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const result = (transcript: string, isFinal = false) => emit('result', { isFinal, results: [{ transcript }] });

beforeEach(async () => {
  emit('end');
  await settle();
  Object.assign(device, { onDevice: ['en-US', 'ja-JP'], granted: true, module: true, starts: [], calls: [] });
});

test('it only ever listens on the phone, for as long as she holds', async () => {
  start('ja');
  await settle();
  expect(device.starts).toHaveLength(1);
  expect(device.starts[0]).toMatchObject({ lang: 'ja-JP', requiresOnDeviceRecognition: true, continuous: true });
});

test.each([
  ['a language with no model on the phone', { onDevice: ['ja-JP'] }, 'blocked language'],
  ['no permission', { granted: false }, 'blocked denied'],
  ['no recogniser', { module: false }, 'blocked unavailable'],
])('%s is refused, never sent to the network', async (_, setup, expected) => {
  Object.assign(device, setup);
  const l = start('en');
  await settle();
  expect(device.starts).toEqual([]);
  expect(l.log).toEqual([expected]);
});

test('a pause does not lose what came before it', async () => {
  const l = start();
  await settle();
  result('Tell me');
  result('Tell me', true);
  result(' a story');
  expect(l.log).toEqual(['words Tell me', 'words Tell me', 'words Tell me a story']);
  l.stop();
  expect(device.calls).toEqual(['stop']);
  result(' a story.', true);
  emit('end');
  expect(l.log.pop()).toBe('end Tell me a story.');
});

test('nothing heard ends with nothing', async () => {
  const l = start();
  await settle();
  l.stop();
  emit('error', { error: 'no-speech', message: '' });
  emit('end');
  expect(l.log).toEqual(['end ']);
});

test('let go before it began listening, it never opens the microphone', async () => {
  const l = start();
  l.stop();
  await settle();
  expect(device.starts).toEqual([]);
  expect(l.log).toEqual(['end ']);
});

test('after an abort nothing is reported', async () => {
  const l = start();
  await settle();
  l.abort();
  result('hello', true);
  emit('end');
  expect(device.calls).toEqual(['abort']);
  expect(l.log).toEqual([]);
});

test('a new press waits for the last session to be over', async () => {
  const a = start();
  await settle();
  a.abort();
  const b = start();
  await settle();
  expect(device.starts).toHaveLength(1);
  emit('end');
  await settle();
  expect(device.starts).toHaveLength(2);
  result('hi');
  expect(b.log).toEqual(['words hi']);
});

test('a recogniser that never answers is given up on', async () => {
  jest.useFakeTimers();
  const l = start();
  await settle();
  result('hello');
  l.stop();
  jest.advanceTimersByTime(4000);
  expect(l.log).toEqual(['words hello', 'end hello']);
  expect(device.calls).toEqual(['stop', 'abort']);
  jest.useRealTimers();
});
