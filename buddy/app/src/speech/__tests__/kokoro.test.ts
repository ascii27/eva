// Copied from Eva's src/speech/__tests__/kokoro.test.ts at 51e56a7.
import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';

// A stand-in for Kokoro's native engine (ASC-91), faithful to the two facts the
// bug depends on (Kokoro.cpp, TextToSpeechModule.ts in react-native-executorch
// 0.9.3):
//
// - The native loop runs on its own thread and shares one input buffer and one
//   pair of flags with every other stream; it exits only when told to stop
//   (instantly, or once the buffer is empty) and clears the buffer on its way
//   out. Leaving the JS generator early does not stop it.
// - The JS generator only finishes once the native loop has.
const native = {
  buffer: '',
  isStreaming: false,
  stopOnEmpty: false,
  /** Native loops currently alive. */
  loops: 0,
  /** Every native loop that ran, with its mode and the text it read, in order. */
  log: [] as { phonemize: boolean; text: string }[],
};

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function nativeStream(
  onAudio: (chunk: Float32Array) => void,
  stopAutomatically: boolean,
  phonemize: boolean,
): Promise<void> {
  const entry = { phonemize, text: '' };
  native.log.push(entry);
  native.loops += 1;
  native.isStreaming = true;
  native.stopOnEmpty = stopAutomatically;
  while (native.isStreaming) {
    if (!native.buffer && native.stopOnEmpty) break;
    if (native.buffer) {
      const text = native.buffer;
      native.buffer = '';
      entry.text += text;
      // One sample per character: a chunk's length says which text it came from.
      onAudio(new Float32Array(text.length));
    }
    await pause(5);
  }
  native.buffer = '';
  native.isStreaming = false;
  native.loops -= 1;
}

const fakeEngine = {
  jsStreaming: false,
  streamInsert(text: string) {
    native.buffer += text;
  },
  streamStop(instant = true) {
    if (instant) {
      native.isStreaming = false;
      this.jsStreaming = false;
    } else native.stopOnEmpty = true;
  },
  // The library's generator, as written.
  async *stream({
    stopAutomatically = true,
    phonemize = true,
  }: {
    stopAutomatically?: boolean;
    phonemize?: boolean;
  }): AsyncGenerator<Float32Array> {
    const queue: Float32Array[] = [];
    let waiter: (() => void) | null = null;
    let finished = false;
    this.jsStreaming = true;
    const wake = () => {
      waiter?.();
      waiter = null;
    };
    void nativeStream((chunk) => {
      queue.push(chunk);
      wake();
    }, stopAutomatically, phonemize).then(() => {
      finished = true;
      wake();
    });
    while (this.jsStreaming) {
      if (queue.length > 0) {
        yield queue.shift()!;
        if (finished && queue.length === 0) return;
        continue;
      }
      if (finished) return;
      await new Promise<void>((r) => (waiter = r));
    }
  },
};

interface Sink {
  cb: {
    onFirstAudio: () => void;
    onDrained: () => void;
    onStalled?: () => void;
    onEnded?: (stats: unknown) => void;
  };
  chunks: number[];
}
const sinks: Sink[] = [];

jest.mock('../audioOut', () => ({
  configureAudioSession: () => {},
  beginUtterance: (cb: Sink['cb']) => {
    const sink: Sink = { cb, chunks: [] };
    sinks.push(sink);
    let finished = false;
    return {
      enqueue: (chunk: Float32Array) => {
        if (finished) return;
        if (!sink.chunks.length) cb.onFirstAudio();
        sink.chunks.push(chunk.length);
      },
      // Playback is instant here: input done is drained.
      finishInput: () => {
        if (finished) return;
        finished = true;
        cb.onDrained();
      },
      hold: () => {},
      stop: () => {
        finished = true;
      },
    };
  },
}));

// Virtual: the native packages need not be installed for this to run.
jest.mock(
  'react-native-executorch',
  () => ({
    initExecutorch: () => {},
    TextToSpeechModule: { fromModelName: async () => fakeEngine },
  }),
  { virtual: true },
);
jest.mock('react-native-executorch-expo-resource-fetcher', () => ({ ExpoResourceFetcher: {} }), { virtual: true });
jest.mock('../kokoroConfig', () => ({ EVA_TTS_CONFIG: {} }));

import { TurboModuleRegistry } from 'react-native';
import { initKokoro, speakStreamWithKokoro, stopKokoro, type KokoroSpeakHandlers } from '../kokoro';

function handlers(): KokoroSpeakHandlers & { done: boolean } {
  const h = {
    done: false,
    onStart: () => {},
    onDone: () => {
      h.done = true;
    },
    onError: () => {},
  };
  return h;
}

async function until(cond: () => boolean, ms = 1500): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await pause(5);
  }
}

beforeAll(async () => {
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue({} as never);
  await initKokoro();
});

afterEach(async () => {
  // Leave no loop running into the next test.
  native.isStreaming = false;
  await until(() => native.loops === 0);
  sinks.length = 0;
  native.log.length = 0;
});

describe('speakStreamWithKokoro', () => {
  it('speaks a stream that is ended normally, then the next one', async () => {
    const a = handlers();
    const s = speakStreamWithKokoro(a);
    s.push('one.');
    await until(() => sinks[0]?.chunks.length === 1);
    s.end();
    await until(() => a.done);

    const b = handlers();
    const t = speakStreamWithKokoro(b);
    t.push('three.');
    t.end();
    await until(() => b.done);
    expect(sinks[1].chunks).toEqual([6]);
  });

  it('stops the native loop when the watchdog drains a stream that was never ended', async () => {
    // A stream is opened and fed, but the rest of its text never comes: audioOut's
    // watchdog gives up and reports it drained. Its native loop was never told
    // to stop, and stopOnEmpty is false because input was still expected.
    const a = handlers();
    speakStreamWithKokoro(a).push('one.');
    await until(() => sinks[0]?.chunks.length === 1);
    sinks[0].cb.onStalled?.();
    sinks[0].cb.onDrained();
    expect(a.done).toBe(true);
    await until(() => native.loops === 0, 500);

    // The next utterance must not have its text eaten by a loop nobody is
    // listening to.
    const b = handlers();
    const t = speakStreamWithKokoro(b);
    t.push('three.');
    t.end();
    await until(() => b.done);
    expect(sinks[1].chunks).toEqual([6]);
  });

  // ASC-199: Kokoro decides per native loop whether it phonemizes, so a
  // reply in two languages is one utterance read by one loop per run.
  it('reads English and Japanese in separate loops of one utterance, in order', async () => {
    const a = handlers();
    const s = speakStreamWithKokoro(a);
    s.push('Here it is.');
    await until(() => sinks[0]?.chunks.length === 1);
    // The English loop is live and still waiting for text when Japanese arrives.
    s.push('こんにちは。');
    s.push('ありがとう。');
    s.push('That was Japanese.');
    s.end();
    // Generous: the first test to touch japanese/ pays for transforming it.
    await until(() => a.done, 5000);
    expect(sinks).toHaveLength(1);
    expect(native.log).toEqual([
      { phonemize: true, text: 'Here it is.' },
      { phonemize: false, text: 'koɲɲiʨiβa.aɾʲiɡatoː.' },
      { phonemize: true, text: 'That was Japanese.' },
    ]);
    expect(native.loops).toBe(0);
  });

  it('keeps English-only speech in a single phonemizing loop', async () => {
    const a = handlers();
    const s = speakStreamWithKokoro(a);
    s.push('One.');
    s.push('Two.');
    s.end();
    await until(() => a.done);
    expect(native.log).toEqual([{ phonemize: true, text: 'One.Two.' }]);
  });

  it('cuts one mixed sentence into runs', async () => {
    const a = handlers();
    const s = speakStreamWithKokoro(a);
    s.push('In Japanese, thank you is ありがとう, said warmly.');
    s.end();
    await until(() => a.done);
    expect(native.log.map((l) => l.phonemize)).toEqual([true, false, true]);
    expect(native.log[1].text).toBe('aɾʲiɡatoː,.');
  });

  it('says nothing for Japanese it has no phonemes for, rather than clicking', async () => {
    const a = handlers();
    const s = speakStreamWithKokoro(a);
    s.push('「」。');
    s.push('Done.');
    s.end();
    await until(() => a.done);
    expect(native.log).toEqual([{ phonemize: true, text: 'Done.' }]);
  });

  it('stops a loop between runs when the stream is stopped', async () => {
    const a = handlers();
    const s = speakStreamWithKokoro(a);
    s.push('First.');
    await until(() => sinks[0]?.chunks.length === 1);
    s.push('はい。');
    stopKokoro();
    await until(() => native.loops === 0, 500);
    const b = handlers();
    const t = speakStreamWithKokoro(b);
    t.push('Next.');
    t.end();
    await until(() => b.done);
    expect(sinks[1].chunks).toEqual([5]);
  });
});
