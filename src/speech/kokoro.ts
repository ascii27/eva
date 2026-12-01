// On-device neural TTS: Kokoro-82M running in ExecuTorch
// (react-native-executorch), streamed into react-native-audio-api.
//
// The native runtimes exist only in the EAS dev build — Expo Go lacks them —
// so both libraries hide behind a TurboModule probe and lazy require()s
// (each runs native install code at import time and would redbox Expo Go).
// The tts facade routes to the system voice whenever this engine isn't
// 'ready', so the face keeps speaking everywhere.
//
// Model + phonemizer + voice (~330 MB) download once on first run via the
// Expo resource fetcher and are cached in the app's documents directory.

import type { TextToSpeechModule } from 'react-native-executorch';
import type { PlaybackStats, UtteranceSink } from './audioOut';

export type TtsEngineState =
  | { state: 'unavailable' }
  | { state: 'downloading'; progress: number }
  | { state: 'loading' }
  | { state: 'ready' }
  | { state: 'error'; error: unknown };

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

export type TtsStatusListener = (status: TtsEngineState) => void;

let status: TtsEngineState = { state: 'unavailable' };
let listener: TtsStatusListener | undefined;
let engine: TextToSpeechModule | null = null;
let initInFlight = false;

function setStatus(next: TtsEngineState): void {
  status = next;
  // Console breadcrumbs (sans per-chunk download spam) so the engine can be
  // watched over `simctl`/Metro logs, not just the on-screen transcript.
  if (__DEV__ && next.state !== 'downloading') {
    console.log(`[kokoro] ${next.state}${next.state === 'error' ? `: ${String(next.error)}` : ''}`);
  }
  listener?.(next);
}

export function getTtsStatus(): TtsEngineState {
  return status;
}

function nativeTtsAvailable(): boolean {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { TurboModuleRegistry } = require('react-native');
  return TurboModuleRegistry.get('ETInstaller') != null && TurboModuleRegistry.get('AudioAPIModule') != null;
}

/**
 * Download (first run only), load, and stand up the Kokoro engine. Idempotent
 * while in flight or ready; calling again after an error retries.
 */
export async function initKokoro(onStatus?: TtsStatusListener): Promise<void> {
  if (onStatus) listener = onStatus;
  if (initInFlight || status.state === 'ready') return;
  if (!nativeTtsAvailable()) {
    setStatus({ state: 'unavailable' });
    return;
  }
  initInFlight = true;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const executorch = require('react-native-executorch') as typeof import('react-native-executorch');
    const fetcher =
      require('react-native-executorch-expo-resource-fetcher') as typeof import('react-native-executorch-expo-resource-fetcher');
    const { EVA_TTS_CONFIG } = require('./kokoroConfig') as typeof import('./kokoroConfig');
    const audioOut = require('./audioOut') as typeof import('./audioOut');
    /* eslint-enable @typescript-eslint/no-require-imports */
    executorch.initExecutorch({ resourceFetcher: fetcher.ExpoResourceFetcher });
    audioOut.configureAudioSession();
    setStatus({ state: 'downloading', progress: 0 });
    engine = await executorch.TextToSpeechModule.fromModelName(EVA_TTS_CONFIG, (progress) => {
      if (progress >= 1) setStatus({ state: 'loading' });
      else if (status.state === 'downloading') setStatus({ state: 'downloading', progress });
    });
    setStatus({ state: 'ready' });
  } catch (error) {
    engine = null;
    setStatus({ state: 'error', error });
  } finally {
    initInFlight = false;
  }
}

interface ActiveSpeech {
  stopped: boolean;
  audioStarted: boolean;
  sink: UtteranceSink | null;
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
export function speakStreamWithKokoro(handlers: KokoroSpeakHandlers): KokoroStream {
  const e = engine;
  if (!e || status.state !== 'ready') {
    handlers.onError(new Error('kokoro engine is not ready'), false);
    return { push: () => {}, hold: () => {}, end: () => {} };
  }

  const s: ActiveSpeech = { stopped: false, audioStarted: false, sink: null };
  current = s;

  // Pushes can arrive before the previous stream has wound down (see the wait
  // below); hold them until the native stream is actually live.
  let live = false;
  let ended = false;
  const queued: string[] = [];
  // A hold can be asked for before the sink exists — the tool may resolve
  // faster than the previous stream winds down — so remember it and apply it
  // alongside the queued text.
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

  const prev = streamTail;
  streamTail = (async () => {
    // A barge-in stops the previous stream via streamStop(true), but the
    // native side lands that asynchronously — starting the next stream in the
    // same tick can get it killed or corrupted. Wait for the previous
    // generator to actually exit, but never indefinitely: a hung stream must
    // not take future utterances down with it.
    await Promise.race([prev, new Promise((r) => setTimeout(r, 2000))]);
    if (s.stopped) return;
    await runStream(
      e,
      s,
      handlers,
      () => {
        live = true;
        if (held) s.sink?.hold(true);
        for (const text of queued.splice(0)) insert(text);
      },
      () => ended,
    );
  })();

  return {
    push: (text) => {
      const trimmed = text.trim();
      if (s.stopped || ended || !trimmed) return;
      if (!live) {
        queued.push(trimmed);
        return;
      }
      insert(trimmed);
    },
    hold: (on) => {
      if (s.stopped || ended) return;
      held = on;
      s.sink?.hold(on);
    },
    end: () => {
      if (s.stopped || ended) return;
      ended = true;
      // Before the stream is live, runStream reads `ended` when it prepares
      // and starts with stopAutomatically: true instead — there is nothing to
      // stop yet.
      if (live) e.streamStop(false);
    },
  };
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
  inputFinished: () => boolean,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const audioOut = require('./audioOut') as typeof import('./audioOut');
  /** The native loop has returned. Until then it owns the shared input buffer. */
  let nativeDone = false;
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
        if (!nativeDone) {
          try {
            e.streamStop(true);
          } catch {
            // stopping an idle stream is harmless
          }
        }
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
    });
    prepare();
    // Kokoro::stream() assigns stopOnEmptyBuffer_ from this parameter as it
    // starts (Kokoro.cpp:175-176), clobbering any streamStop(false) issued
    // beforehand. So the decision has to be made here, read in the same
    // synchronous stretch as prepare() (no await between them, so end()
    // cannot land in between): if every push already arrived, draining the
    // buffer and exiting is exactly right; otherwise the loop must survive
    // the gaps between sentences and end() closes it later via streamStop(false).
    const stopAutomatically = inputFinished();
    for await (const chunk of e.stream({ speed: 1.0, phonemize: true, stopAutomatically })) {
      if (s.stopped) return;
      s.sink.enqueue(chunk);
    }
    nativeDone = true;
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
export function stopKokoro(): void {
  const s = current;
  current = null;
  if (!s || s.stopped) return;
  s.stopped = true;
  try {
    engine?.streamStop(true);
  } catch {
    // stopping an idle stream is harmless
  }
  try {
    s.sink?.stop();
  } catch {
    // Same reasoning as runStream's catch: teardown is best-effort.
  }
}
