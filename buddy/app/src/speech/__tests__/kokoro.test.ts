// Copied from Eva's src/speech/__tests__/kokoro.test.ts at 51e56a7.
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';

// A stand-in for Kokoro's native engine: it makes one piece at a time on its own thread, and cannot be interrupted.
const native = {
  /** Pieces being made right now; two at once is a fault. */
  busy: 0,
  most: 0,
  ms: 5,
  fail: false,
  log: [] as { phonemize: boolean; text: string; speed: number }[],
};

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const makeEngine = (voice: string) => ({
  delete() {
    events.push(`delete ${voice}${native.busy ? ' WHILE SPEAKING' : ''}`);
  },
  async forward(text: string, speed: number, phonemize: boolean) {
    native.log.push({ phonemize, text, speed });
    native.most = Math.max(native.most, ++native.busy);
    await pause(native.ms);
    native.busy--;
    if (native.fail) throw new Error('no memory');
    // One sample per character, then the library's own silence.
    return new Float32Array([...new Array(text.length).fill(0.5), 0, 0, 0]);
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
  shapes: unknown[];
  leads: number[];
}
const sinks: Sink[] = [];

jest.mock('../audioOut', () => ({
  configureAudioSession: () => {},
  beginUtterance: (cb: Sink['cb']) => {
    const sink: Sink = { cb, chunks: [], shapes: [], leads: [] };
    sinks.push(sink);
    let finished = false;
    return {
      enqueue: (chunk: Float32Array, shape: { onStart: () => void }, lead: number) => {
        if (finished) return;
        if (!sink.chunks.length) cb.onFirstAudio();
        sink.chunks.push(chunk.length);
        const { onStart, ...rest } = shape;
        sink.shapes.push(rest);
        sink.leads.push(lead);
        onStart();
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
import { lastTrouble, loadedVoice, loadVoice, tune, tuning, speakWithKokoro, stopKokoro, voiceState, type KokoroSpeakHandlers, type VoiceState } from '../kokoro';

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

beforeEach(() => {
  native.ms = 5;
  native.fail = false;
  native.most = 0;
});
afterEach(async () => {
  stopKokoro();
  await until(() => native.busy === 0);
  sinks.length = 0;
  native.log.length = 0;
});

const plain = (text: string) => [{ text, face: null }];

describe('speakWithKokoro', () => {
  it('makes one sentence at a time, each in its own feeling', async () => {
    const a = handlers();
    const heard: unknown[] = [];
    speakWithKokoro([{ text: 'Oh no. ', face: 'sad' }, { text: 'You did it!', face: 'excited' }], { ...a, onPiece: (p) => heard.push([p.from, p.to]), onDone: () => (a.done = true) });
    await until(() => a.done);
    expect(native.log.map((l) => l.text)).toEqual(['Oh no.', 'You did it!']);
    expect(native.log[0].speed).toBeLessThan(1);
    expect(native.log[1].speed).toBeGreaterThan(1);
    const [sad, excited] = sinks[0].shapes as { cents: number; loud: number; pauseS: number }[];
    expect(sad.cents).toBeLessThan(0);
    expect(excited.cents).toBeGreaterThan(0);
    expect(sad.loud).toBeLessThan(excited.loud);
    expect(sad.pauseS).toBeGreaterThan(excited.pauseS);
    expect(heard).toEqual([[0, 7], [7, 18]]);
    expect(native.most).toBe(1);
  });

  it("leaves out the library's own silence, and asks for no lead at the last piece", async () => {
    const a = handlers();
    speakWithKokoro(plain('One. Two is longer.'), a);
    await until(() => a.done);
    expect(sinks[0].chunks).toEqual([4, 14]);
    expect(sinks[0].leads[0]).toBeGreaterThan(0);
    expect(sinks[0].leads[1]).toBe(0);
  });

  it('sends English as words and Japanese as sounds, in one utterance', async () => {
    const a = handlers();
    speakWithKokoro(plain('Here it is. こんにちは。ありがとう。That was Japanese.'), a);
    // Generous: the first test to touch japanese/ pays for transforming it.
    await until(() => a.done, 5000);
    expect(sinks).toHaveLength(1);
    expect(native.log.map((l) => [l.phonemize, l.text])).toEqual([
      [true, 'Here it is.'],
      [false, 'koɲɲiʨiβa.'],
      [false, 'aɾʲiɡatoː.'],
      [true, 'That was Japanese.'],
    ]);
  });

  it('makes nothing more once stopped, and the next line waits for the piece being made', async () => {
    native.ms = 40;
    const a = handlers();
    speakWithKokoro(plain('One. Two. Three.'), a);
    await until(() => native.log.length === 1);
    stopKokoro();
    const b = handlers();
    speakWithKokoro(plain('Next.'), b);
    await until(() => b.done);
    expect(native.log.map((l) => l.text)).toEqual(['One.', 'Next.']);
    expect(native.most).toBe(1);
    expect(a.done).toBe(false);
  });

  it('stops making when the watchdog gives up on the sound', async () => {
    const a = handlers();
    native.ms = 20;
    speakWithKokoro(plain('One. Two. Three.'), a);
    await until(() => sinks[0]?.chunks.length === 1);
    sinks[0].cb.onDrained();
    expect(a.done).toBe(true);
    await until(() => native.busy === 0);
    await pause(60);
    expect(native.log.length).toBeLessThan(3);
  });

  it('says so when a piece cannot be made, and can speak again', async () => {
    native.fail = true;
    const errors: boolean[] = [];
    speakWithKokoro(plain('One.'), { ...handlers(), onError: (_, started) => errors.push(started) });
    await until(() => errors.length > 0);
    expect(errors).toEqual([false]);
    native.fail = false;
    const b = handlers();
    speakWithKokoro(plain('Two.'), b);
    await until(() => b.done);
  });

  it('is done at once with nothing to say', () => {
    const a = handlers();
    speakWithKokoro(plain(' '), a);
    expect(a.done).toBe(true);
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

  it('stops speech, and waits for the piece being made before unloading under it', async () => {
    const a = handlers();
    native.ms = 40;
    speakWithKokoro(plain('One. Two.'), a);
    await until(() => native.busy === 1);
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
    speakWithKokoro(plain('One.'), handlers());
    await until(() => sinks.length > 0 && sinks[0].shapes.length > 0);
    expect(native.log[0].speed).toBe(1.12);
    expect(sinks[0].shapes[0]).toMatchObject({ cents: 200 });
    await loadVoice('heart', watch);
    expect(tuning()).toEqual({ speed: 1, cents: 0, share: 1, feeling: 1 });
  });

  it('changes speed and pitch at once, but a new mix must be loaded', async () => {
    await loadVoice('d', watch);
    events.length = 0;
    tune({ speed: 1.2, cents: 300 });
    await loadVoice('d', watch);
    expect(events).toEqual([]);
    expect(tuning()).toEqual({ speed: 1.2, cents: 300, share: 0.7, feeling: 1 });
    tune({ share: 0.4 });
    await loadVoice('d', watch);
    expect(events).toEqual(['delete af_sky+af_bella@0.7', 'load af_sky+af_bella@0.4']);
    expect(tuning()).toEqual({ speed: 1.2, cents: 300, share: 0.4, feeling: 1 });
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
