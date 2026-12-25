// Copied from Eva's src/speech/kokoro.ts at 51e56a7.
// Changed: loadVoice (one of twelve, swapped by unloading the last) in place of initKokoro (one fixed voice), a new
// stream waits for the last native loop itself, and a voice has its own speed, pitch and mix.
//
// On-device neural TTS: Kokoro-82M running in ExecuTorch
// (react-native-executorch), streamed into react-native-audio-api.
//
// The native runtimes exist only in the EAS build — Expo Go lacks them —
// so both libraries hide behind a TurboModule probe and lazy require()s
// (each runs native install code at import time and would redbox Expo Go).
// There is no other voice: whenever this one isn't 'ready', say.ts shows the
// words without sound.
//
// Model + phonemizer + voice (~330 MB) download once on first run via the
// Expo resource fetcher and are cached in the app's documents directory.
// Another voice of the same accent adds only its own small file.

import type { TextToSpeechModule } from 'react-native-executorch';
import type { PlaybackStats, UtteranceSink } from './audioOut';
import { careful } from './fetcher';
import { recipeOf, tuningOf, type PlainVoiceId, type Tuning, type VoiceId } from './voices';

export type VoiceState =
  | { state: 'unavailable' | 'loading' | 'ready' | 'error' }
  | { state: 'downloading'; progress: number };

export interface KokoroSpeakHandlers {
  /** First audio actually audible — the face's cue to enter 'speaking'. */
  onStart: () => void;
  /** Playback fully drained. */
  onDone: () => void;
  /** audioStarted=false means nothing played yet and the caller may retry on another engine. */
  onError: (error: unknown, audioStarted: boolean) => void;
  /** Whether sound is coming out right now; see audioOut's onFlowing. */
  onFlowing?: (flowing: boolean) => void;
  /** The playback watchdog is about to force onDone; see audioOut's onStalled. */
  onStalled?: (audioStarted: boolean) => void;
  /** How playback ended, with its numbers — fires even after a stop. */
  onEnded?: (stats: PlaybackStats) => void;
}

const CONSTANTS = {
  heart: 'KOKORO_AMERICAN_ENGLISH_FEMALE_HEART',
  river: 'KOKORO_AMERICAN_ENGLISH_FEMALE_RIVER',
  sarah: 'KOKORO_AMERICAN_ENGLISH_FEMALE_SARAH',
  adam: 'KOKORO_AMERICAN_ENGLISH_MALE_ADAM',
  michael: 'KOKORO_AMERICAN_ENGLISH_MALE_MICHAEL',
  santa: 'KOKORO_AMERICAN_ENGLISH_MALE_SANTA',
  emma: 'KOKORO_BRITISH_ENGLISH_FEMALE_EMMA',
  daniel: 'KOKORO_BRITISH_ENGLISH_MALE_DANIEL',
} as const satisfies Record<PlainVoiceId, string>;

let status: VoiceState = { state: 'unavailable' };
let listener: ((s: VoiceState) => void) | undefined;
let engine: TextToSpeechModule | null = null;
/** Whose voice `engine` is, and whose was asked for last. */
let loaded: VoiceId | null = null;
let wanted: VoiceId | null = null;
let working: Promise<VoiceId | null> | null = null;
/** Why she last had no voice. A release build has no console, so the bench shows this. */
let trouble: string | null = null;
/** Whose tuning this is; choosing another voice starts from that one's own. */
let tunedFor: VoiceId | null = null;
let tuned: Tuning = { speed: 1, cents: 0, share: 1 };
/** The mix has changed since it was loaded. */
let stale = false;

function setStatus(next: VoiceState): void {
  status = next;
  // Console breadcrumbs (sans per-chunk download spam) so the engine can be
  // watched over `simctl`/Metro logs.
  if (__DEV__ && next.state !== 'downloading') console.log(`[kokoro] ${next.state}`);
  listener?.(next);
}

export function voiceState(): VoiceState {
  return status;
}

/** Whose voice she has now. */
export function loadedVoice(): VoiceId | null {
  return loaded;
}

export function tuning(): Tuning {
  return tuned;
}

/** Speed and pitch hold from the next line; a new mix once loadVoice is called again. */
export function tune(change: Partial<Tuning>): void {
  if (change.share !== undefined && change.share !== tuned.share) stale = true;
  tuned = { ...tuned, ...change };
}

export function lastTrouble(): string | null {
  return trouble;
}

function nativeTtsAvailable(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { TurboModuleRegistry } = require('react-native');
  return TurboModuleRegistry.get('ETInstaller') != null && TurboModuleRegistry.get('AudioAPIModule') != null;
}

/**
 * Give her this voice: silence and unload the one she has, download the new
 * one if this is its first time, and load it. Only the latest call's onState
 * is told how it goes. A choice made while another is loading wins. If the new
 * one does not arrive she gets the one she had back; with none to go back to it
 * is an error, and calling again retries. Resolves to the voice she has now.
 */
export function loadVoice(v: VoiceId, onState: (s: VoiceState) => void): Promise<VoiceId | null> {
  listener = onState;
  wanted = v;
  if (!nativeTtsAvailable()) {
    setStatus({ state: 'unavailable' });
    return Promise.resolve(null);
  }
  if (working) {
    onState(status);
    return working;
  }
  if (status.state === 'ready' && loaded === v && !stale) {
    onState(status);
    return Promise.resolve(v);
  }
  working = loadWanted().finally(() => {
    working = null;
  });
  return working;
}

async function loadWanted(): Promise<VoiceId | null> {
  /** The last voice that worked: its files are on the phone. */
  let had = loaded;
  trouble = null;
  while (wanted && (loaded !== wanted || !engine || stale)) {
    setStatus({ state: 'downloading', progress: 0 });
    // One engine at a time: a small iPhone has no room for two.
    await unload();
    const v = wanted;
    if (tunedFor !== v) tuned = tuningOf(v);
    tunedFor = v;
    stale = false;
    try {
      engine = await load(v);
      loaded = v;
      had = v;
    } catch (error) {
      // The first reason, not that of the voice tried in its place.
      trouble ??= `${v}: ${String(error)}`;
      if (__DEV__) console.log(`[kokoro] ${v} failed: ${String(error)}`);
      if (wanted !== v) continue;
      if (had && had !== v) {
        wanted = had;
        continue;
      }
      setStatus({ state: 'error' });
      return null;
    }
  }
  setStatus({ state: 'ready' });
  return loaded;
}

async function load(v: VoiceId): Promise<TextToSpeechModule> {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const executorch = require('react-native-executorch') as typeof import('react-native-executorch');
  const fetcher =
    require('react-native-executorch-expo-resource-fetcher') as typeof import('react-native-executorch-expo-resource-fetcher');
  const audioOut = require('./audioOut') as typeof import('./audioOut');
  /* eslint-enable @typescript-eslint/no-require-imports */
  executorch.initExecutorch({ resourceFetcher: careful(fetcher.ExpoResourceFetcher) });
  audioOut.configureAudioSession();
  const recipe = recipeOf(v);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { mixedVoice } = require('./mixed') as typeof import('./mixed');
  // A made voice is Heart's model and American English with its own voice file.
  const config = recipe
    ? { ...executorch[CONSTANTS.heart], voiceSource: await mixedVoice(recipe, tuned.share) }
    : executorch[CONSTANTS[v as PlainVoiceId]];
  const e = await executorch.TextToSpeechModule.fromModelName(config, (progress) => {
    if (progress >= 1) setStatus({ state: 'loading' });
    else if (status.state === 'downloading') setStatus({ state: 'downloading', progress });
  });
  watchLoop(e);
  return e;
}

async function unload(): Promise<void> {
  const e = engine;
  engine = null;
  loaded = null;
  if (!e) return;
  stopKokoro(e);
  // If the loop will not end, leaking the engine is better than the crash.
  if (await quiet(e)) e.delete();
}

/** The native loop that is running, if any. */
let loop: Promise<void> | null = null;

/**
 * Keep hold of the native loop's own promise. The library's generator returns
 * as soon as it is told to stop, while the loop is still synthesizing its last
 * piece on another thread — and unload() takes no lock against that.
 */
function watchLoop(e: TextToSpeechModule): void {
  const holder = e as unknown as { nativeModule: { stream: (...args: unknown[]) => Promise<void> } & Record<string, (...args: unknown[]) => unknown> };
  const native = holder.nativeModule;
  holder.nativeModule = {
    generate: (...args) => native.generate(...args),
    streamInsert: (...args) => native.streamInsert(...args),
    streamStop: (...args) => native.streamStop(...args),
    unload: () => native.unload(),
    stream: (...args) => {
      const running = native.stream(...args);
      const ended: Promise<void> = running.then(
        () => {},
        () => {},
      ).then(() => {
        if (loop === ended) loop = null;
      });
      loop = ended;
      return running;
    },
  };
}

const QUIET_LIMIT_MS = 10_000;

/** Wait for a stopped loop to be gone; false if it is not within the limit. */
async function quiet(e: TextToSpeechModule): Promise<boolean> {
  const deadline = Date.now() + QUIET_LIMIT_MS;
  while (loop) {
    if (Date.now() > deadline) return false;
    try {
      // Again each time round: a loop that was only just starting sets its
      // "streaming" flag itself, and loses a stop that came before that.
      e.streamStop(true);
    } catch {
      // stopping an idle stream is harmless
    }
    await Promise.race([loop, new Promise((r) => setTimeout(r, 100))]);
  }
  return true;
}

interface ActiveSpeech {
  stopped: boolean;
  audioStarted: boolean;
  sink: UtteranceSink | null;
  /** Rouses runStream when it is waiting between runs for text (or a stop). */
  wake: () => void;
}

let current: ActiveSpeech | null = null;
/** Streams share one native engine; each new one waits for the previous to wind down. */
let streamTail: Promise<void> = Promise.resolve();

export interface KokoroStream {
  /** Append text to synthesize. Ignored after end() or a stop. */
  push(text: string): void;
  /**
   * The gap that is about to open is deliberate — a tool is running and the
   * rest of the reply has not been written yet. Without this the playback
   * watchdog reads the silence as a dead stream and settles the round.
   */
  hold(on: boolean): void;
  /** No more text coming: drain the buffer and finish. */
  end(): void;
}

/**
 * Open a streaming utterance. Text pushed in arrives as one continuous piece
 * of audio, so synthesis of later sentences overlaps playback of earlier
 * ones.
 *
 * Whether the native loop stops on its own is decided inside runStream, at
 * the moment the stream goes live, from whether all input has already
 * arrived (see runStream for why it can't be decided any earlier). A stream
 * still receiving pushes must survive the gaps between sentences; end()
 * closes that case explicitly via streamStop(false).
 */
export function speakStreamWithKokoro(on: KokoroSpeakHandlers): KokoroStream {
  const handlers: KokoroSpeakHandlers = {
    ...on,
    onError: (error, audioStarted) => {
      trouble = `speaking: ${String(error)}`;
      on.onError(error, audioStarted);
    },
  };
  const e = engine;
  if (!e || status.state !== 'ready') {
    handlers.onError(new Error('kokoro engine is not ready'), false);
    return { push: () => {}, hold: () => {}, end: () => {} };
  }

  const s: ActiveSpeech = { stopped: false, audioStarted: false, sink: null, wake: () => {} };
  current = s;

  // Pushes can arrive before the previous stream has wound down (see the wait
  // below); they wait in their run until a native loop is reading it.
  let ended = false;
  const runs: Run[] = [];
  // A hold can be asked for before the sink exists — the tool may resolve
  // faster than the previous stream winds down — so remember it and apply it
  // once the sink exists.
  let held = false;

  const insert = (text: string) => {
    try {
      // Kokoro partitions on terminal punctuation; callers send whole sentences,
      // but a tail without one would otherwise sit in the buffer until the
      // partitioner's skip fallback, so terminate it here.
      e.streamInsert('.?!;…'.includes(text.slice(-1)) ? text : `${text}.`);
    } catch {
      // Best-effort, like every other native call here. A throw would propagate
      // out through the transport's delta loop.
    }
  };

  /** No more text for this run: let its native loop drain the buffer and exit. */
  const close = (run: Run) => {
    if (run.closed) return;
    run.closed = true;
    if (run.reading) stopWhenEmpty(e, run);
    s.wake();
  };

  const prev = streamTail;
  streamTail = (async () => {
    // A barge-in stops the previous stream via streamStop(true), but the
    // native side lands that asynchronously — starting the next stream in the
    // same tick can get it killed or corrupted. Wait for the previous
    // generator to actually exit, but never indefinitely: a hung stream must
    // not take future utterances down with it.
    await Promise.race([prev, new Promise((r) => setTimeout(r, 2000))]);
    if (s.stopped) return;
    await quiet(e);
    if (s.stopped) return;
    await runStream(
      e,
      s,
      handlers,
      () => {
        if (held) s.sink?.hold(true);
      },
      runs,
      insert,
      () => ended,
    );
  })();

  return {
    push: (text) => {
      const trimmed = text.trim();
      if (s.stopped || ended || !trimmed) return;
      for (const piece of speakablePieces(trimmed)) {
        const tail = runs[runs.length - 1];
        if (tail && !tail.closed && tail.phonemize === piece.phonemize) {
          if (tail.reading) insert(piece.text);
          else tail.texts.push(piece.text);
          continue;
        }
        if (tail) close(tail);
        runs.push({ phonemize: piece.phonemize, texts: [piece.text], closed: false, reading: false });
        s.wake();
      }
    },
    hold: (on) => {
      if (s.stopped || ended) return;
      held = on;
      s.sink?.hold(on);
    },
    end: () => {
      if (s.stopped || ended) return;
      ended = true;
      // A run whose loop hasn't started yet reads `closed` as it starts and
      // goes with stopAutomatically: true instead — there is nothing to stop yet.
      const tail = runs[runs.length - 1];
      if (tail) close(tail);
      s.wake();
    },
  };
}

/** One push's text, cut by language, as what each native loop takes (ASC-199). */
function speakablePieces(text: string): { phonemize: boolean; text: string }[] {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { splitByLanguage } = require('./japanese/script') as typeof import('./japanese/script');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const out: { phonemize: boolean; text: string }[] = [];
  for (const run of splitByLanguage(text)) {
    if (run.lang === 'en') {
      if (run.text.trim()) out.push({ phonemize: true, text: run.text.trim() });
      continue;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ja = require('./japanese/speak') as typeof import('./japanese/speak');
    const phonemes = ja.phonemesFor(run.text);
    if (phonemes) out.push({ phonemize: false, text: phonemes });
  }
  return out;
}

/**
 * Tell the native loop reading `run` to finish what it has and exit.
 *
 * Repeated because of the hazard runStream describes: Kokoro::stream()
 * assigns stopOnEmptyBuffer_ from its own parameter as it starts, on its own
 * thread, so a streamStop(false) issued in the moments after e.stream() was
 * called can land first and be clobbered — leaving a loop waiting forever
 * for text that went to the next run. Harmless once it has landed.
 */
function stopWhenEmpty(e: TextToSpeechModule, run: Run): void {
  const stop = () => {
    if (!run.reading) return;
    try {
      e.streamStop(false);
    } catch {
      // stopping an idle stream is harmless
    }
  };
  stop();
  for (const ms of STOP_RETRY_MS) setTimeout(stop, ms);
}

const STOP_RETRY_MS = [250, 1000];

/** A stretch of one language, read by one native loop. */
interface Run {
  /** English goes through Kokoro's phonemizer; Japanese arrives as phonemes (japanese/). */
  phonemize: boolean;
  /** Text waiting for this run's native loop to start. */
  texts: string[];
  /** Nothing more will be added to it. */
  closed: boolean;
  /** Its native loop is running and owns the input buffer. */
  reading: boolean;
}

/** One-shot speech, expressed as a stream of exactly one push. */
export function speakWithKokoro(text: string, handlers: KokoroSpeakHandlers): void {
  if (!text.trim()) {
    handlers.onDone();
    return;
  }
  const stream = speakStreamWithKokoro(handlers);
  stream.push(text);
  stream.end();
}

async function runStream(
  e: TextToSpeechModule,
  s: ActiveSpeech,
  handlers: KokoroSpeakHandlers,
  prepare: () => void,
  runs: Run[],
  insert: (text: string) => void,
  inputFinished: () => boolean,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const audioOut = require('./audioOut') as typeof import('./audioOut');
  /** A native loop is running. Until it returns it owns the shared input buffer. */
  let nativeRunning = false;
  try {
    s.sink = audioOut.beginUtterance({
      onFirstAudio: () => {
        if (s.stopped) return;
        s.audioStarted = true;
        handlers.onStart();
      },
      onDrained: () => {
        if (s.stopped) return;
        s.stopped = true;
        if (current === s) current = null;
        // A real drain comes after finishInput, so the loop is already gone.
        // A forced one (audioOut's watchdog) can land while it is still
        // running — and, for a stream never end()ed, waiting for input that
        // will never come (ASC-91). Left alone, that loop outlives the stream:
        // the next one waits out streamTail's 2s fallback, then inserts its
        // text into a buffer the orphan is still polling, which synthesizes
        // it into a generator nobody reads and clears it on exit.
        if (nativeRunning) {
          try {
            e.streamStop(true);
          } catch {
            // stopping an idle stream is harmless
          }
        }
        s.wake();
        handlers.onDone();
      },
      onFlowing: (on) => {
        if (s.stopped) return;
        handlers.onFlowing?.(on);
      },
      onStalled: () => {
        if (s.stopped) return;
        handlers.onStalled?.(s.audioStarted);
      },
      // Not gated on s.stopped: a stopped stream's numbers are the interesting ones.
      onEnded: (stats) => handlers.onEnded?.(stats),
    }, tuned.cents);
    prepare();
    // One utterance, one sink, and as many native loops as the text has
    // language runs (ASC-199): Kokoro decides per loop whether it phonemizes,
    // so English and Japanese cannot share one. All of them feed the same
    // sink, so a switch costs a loop restart that the jitter lead covers, not
    // a new utterance with a fresh pre-buffer. English with no Japanese in it
    // is one run, exactly the single loop this always was.
    for (;;) {
      if (s.stopped) return;
      const run = runs[0];
      if (!run) {
        if (inputFinished()) break;
        await new Promise<void>((r) => (s.wake = r));
        continue;
      }
      // Kokoro::stream() assigns stopOnEmptyBuffer_ from this parameter as it
      // starts (Kokoro.cpp:175-176), clobbering any streamStop(false) issued
      // beforehand. So the decision has to be made here, read in the same
      // synchronous stretch as the queued text is inserted (no await between
      // them, so a push or end() cannot land in between): if this run already
      // has all its text, draining the buffer and exiting is exactly right;
      // otherwise the loop must survive the gaps between sentences and
      // close() ends it later via streamStop(false).
      run.reading = true;
      nativeRunning = true;
      for (const text of run.texts.splice(0)) insert(text);
      const stopAutomatically = run.closed;
      for await (const chunk of e.stream({ speed: tuned.speed, phonemize: run.phonemize, stopAutomatically })) {
        if (s.stopped) return;
        s.sink.enqueue(chunk);
      }
      nativeRunning = false;
      run.reading = false;
      runs.shift();
    }
    if (!s.stopped) s.sink.finishInput();
  } catch (error) {
    if (s.stopped) return;
    s.stopped = true;
    if (current === s) current = null;
    try {
      // An audio-side throw leaves the native stream running; without this the
      // next utterance's streamInsert lands on the abandoned stream.
      e.streamStop(true);
    } catch {
      // stopping an idle stream is harmless
    }
    try {
      s.sink?.stop();
    } catch {
      // Best-effort teardown: a throw here would reject streamTail and mute
      // every future utterance, which is far worse than a leaked node.
    }
    try {
      handlers.onError(error, s.audioStarted);
    } catch {
      // A handler throw must not reject streamTail: that would mute every later
      // utterance, not just this one.
    }
  }
}

/** Halt synthesis and playback. Silent: no handler fires after this returns. */
export function stopKokoro(e: TextToSpeechModule | null = engine): void {
  const s = current;
  current = null;
  if (!s || s.stopped) return;
  s.stopped = true;
  s.wake();
  try {
    e?.streamStop(true);
  } catch {
    // stopping an idle stream is harmless
  }
  try {
    s.sink?.stop();
  } catch {
    // Same reasoning as runStream's catch: teardown is best-effort.
  }
}
