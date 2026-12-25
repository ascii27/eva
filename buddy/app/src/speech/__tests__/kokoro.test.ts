// Copied from Eva's src/speech/__tests__/kokoro.test.ts at 51e56a7.
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';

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

const makeEngine = (voice: string) => ({
  voice,
  jsStreaming: false,
  nativeModule: { stream: nativeStream },
  delete() {
    events.push(`delete ${voice}${native.loops ? ' WHILE SPEAKING' : ''}`);
  },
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
    speed,
  }: {
    speed?: number;
    stopAutomatically?: boolean;
    phonemize?: boolean;
  }): AsyncGenerator<Float32Array> {
    speeds.push(speed);
    const queue: Float32Array[] = [];
    let waiter: (() => void) | null = null;
    let finished = false;
    this.jsStreaming = true;
    const wake = () => {
      waiter?.();
      waiter = null;
    };
    void this.nativeModule.stream((chunk) => {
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
});

/** What was loaded and deleted, in order. */
const events: string[] = [];
/** How the next loads go; a test may slow one down or fail it. */
const loading = { ms: 0, fail: false as boolean | string };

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
/** What each stream was given: speed, and cents to its sink. */
const speeds: (number | undefined)[] = [];
const pitches: (number | undefined)[] = [];

jest.mock('../audioOut', () => ({
  configureAudioSession: () => {},
  beginUtterance: (cb: Sink['cb'], cents?: number) => {
    pitches.push(cents);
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
    KOKORO_AMERICAN_ENGLISH_FEMALE_HEART: 'heart',
    KOKORO_AMERICAN_ENGLISH_FEMALE_RIVER: 'river',
    KOKORO_BRITISH_ENGLISH_MALE_DANIEL: 'daniel',
    TextToSpeechModule: {
      fromModelName: async (config: string | { voiceSource: string }, onProgress: (p: number) => void) => {
        const voice = typeof config === 'string' ? config : config.voiceSource;
        events.push(`load ${voice}`);
        onProgress(0.5);
        await pause(loading.ms);
        if (loading.fail === true || loading.fail === voice) throw new Error('no network');
        onProgress(1);
        return makeEngine(voice);
      },
    },
  }),
  { virtual: true },
);
jest.mock('../mixed', () => ({ mixedVoice: async (r: { a: string; b?: string }, share: number) => `${r.a}+${r.b ?? ''}@${share}` }));
jest.mock('react-native-executorch-expo-resource-fetcher', () => ({ ExpoResourceFetcher: {} }), { virtual: true });

import { TurboModuleRegistry } from 'react-native';
import { lastTrouble, loadedVoice, loadVoice, tune, tuning, speakStreamWithKokoro, stopKokoro, voiceState, type KokoroSpeakHandlers, type VoiceState } from '../kokoro';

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
  await loadVoice('heart', () => {});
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

// Not in Eva, which has one voice and never deletes its engine.
describe('loadVoice', () => {
  const states: VoiceState[] = [];
  const names = () => states.map((s) => s.state);
  const watch = (s: VoiceState) => states.push(s);

  beforeEach(async () => {
    loading.ms = 0;
    loading.fail = false;
    await loadVoice('heart', () => {});
    events.length = 0;
    states.length = 0;
    speeds.length = pitches.length = 0;
  });

  it('swaps one voice for another, never holding two', async () => {
    await loadVoice('river', watch);
    expect(events).toEqual(['delete heart', 'load river']);
    expect(names()).toEqual(['downloading', 'downloading', 'loading', 'ready']);
  });

  it('does nothing for the voice she already has', async () => {
    await loadVoice('heart', watch);
    expect(events).toEqual([]);
    expect(names()).toEqual(['ready']);
  });

  it('stops speech, and waits for the native loop before unloading under it', async () => {
    const a = handlers();
    speakStreamWithKokoro(a).push('one.');
    await until(() => sinks[0]?.chunks.length === 1);
    await loadVoice('river', watch);
    expect(events).toEqual(['delete heart', 'load river']);
    expect(a.done).toBe(false);
  });

  it('ends on the second of two quick choices', async () => {
    loading.ms = 20;
    const first = loadVoice('river', watch);
    const second = loadVoice('daniel', watch);
    await Promise.all([first, second]);
    expect(voiceState()).toEqual({ state: 'ready' });
    expect(events[events.length - 1]).toBe('load daniel');
    expect(events.filter((e) => e.startsWith('delete'))).toHaveLength(events.filter((e) => e.startsWith('load')).length);
  });

  it('ends on the second choice when it comes in the middle of a download', async () => {
    loading.ms = 40;
    const first = loadVoice('river', () => {});
    await until(() => events.includes('load river'));
    await Promise.all([first, loadVoice('daniel', watch)]);
    expect(events).toEqual(['delete heart', 'load river', 'delete river', 'load daniel']);
    expect(names().filter((n) => n === 'ready')).toHaveLength(1);
  });

  it('goes back to the voice she had when a new one does not arrive', async () => {
    loading.fail = 'river';
    expect(await loadVoice('river', watch)).toBe('heart');
    expect(events).toEqual(['delete heart', 'load river', 'load heart']);
    expect(names().pop()).toBe('ready');
    loading.fail = false;
    expect(await loadVoice('river', watch)).toBe('river');
  });

  it('gives a made voice its own mix, speed and pitch, and a plain one none', async () => {
    await loadVoice('i', watch);
    expect(events).toEqual(['delete heart', 'load jf_nezumi+af_heart@0.5']);
    expect(loadedVoice()).toBe('i');
    speakStreamWithKokoro(handlers()).push('one.');
    await until(() => speeds.length > 0 && pitches.length > 0);
    expect([speeds.pop(), pitches.pop()]).toEqual([1.12, 200]);
    await loadVoice('heart', watch);
    expect(tuning()).toEqual({ speed: 1, cents: 0, share: 1 });
  });

  it('changes speed and pitch at once, but a new mix must be loaded', async () => {
    await loadVoice('d', watch);
    events.length = 0;
    tune({ speed: 1.2, cents: 300 });
    await loadVoice('d', watch);
    expect(events).toEqual([]);
    expect(tuning()).toEqual({ speed: 1.2, cents: 300, share: 0.7 });
    tune({ share: 0.4 });
    await loadVoice('d', watch);
    expect(events).toEqual(['delete af_sky+af_bella@0.7', 'load af_sky+af_bella@0.4']);
    expect(tuning()).toEqual({ speed: 1.2, cents: 300, share: 0.4 });
  });

  it('keeps the reason a voice failed, and forgets it once one works', async () => {
    loading.fail = true;
    await loadVoice('river', watch);
    expect(lastTrouble()).toMatch(/^river: /);
    loading.fail = false;
    await loadVoice('river', watch);
    expect(lastTrouble()).toBeNull();
  });

  it('reports a failed download, and tries again when asked', async () => {
    loading.fail = true;
    await loadVoice('river', watch);
    expect(names().pop()).toBe('error');
    loading.fail = false;
    await loadVoice('river', watch);
    expect(names().pop()).toBe('ready');
  });
});
