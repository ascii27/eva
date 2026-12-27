// Copied from Eva's src/speech/kokoro.ts at 51e56a7.
// Changed: loadVoice (one of several, swapped by unloading the last) in place of initKokoro (one fixed voice), a voice
// has its own speed, pitch and mix, and a line is made sentence by sentence (pieces.ts) instead of by the library's
// stream, so that each has its own feeling and none is late.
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
import { leadFor, piecesOf, soundSeconds, type Part, type Piece } from './pieces';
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
  /** This piece is heard now: letters from to to, over so many seconds, its breath included. */
  onPiece?: (piece: { from: number; to: number; seconds: number }) => void;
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
let tuned: Tuning = { speed: 1, cents: 0, share: 1, feeling: 1 };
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

/** Whose voice was asked for last; it may still be on its way. */
export function chosenVoice(): VoiceId | null {
  return wanted;
}

export function tuning(): Tuning {
  return tuned;
}

/** Speed, pitch and feeling hold from the next line; a new mix once loadVoice is called again. */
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
  return executorch.TextToSpeechModule.fromModelName(config, (progress) => {
    if (progress >= 1) setStatus({ state: 'loading' });
    else if (status.state === 'downloading') setStatus({ state: 'downloading', progress });
  });
}

async function unload(): Promise<void> {
  const e = engine;
  engine = null;
  loaded = null;
  if (!e) return;
  stopKokoro();
  // If the piece being made never ends, leaking the engine is better than the crash.
  if (await quiet()) e.delete();
}

/** The piece being made, if any. It cannot be interrupted, and the engine must not be used or unloaded meanwhile. */
let making: Promise<void> | null = null;
/** Seconds of sound made in a second, as measured; an iPhone SE does about this. */
let rate = 1;

const QUIET_LIMIT_MS = 10_000;

/** Wait for the piece being made; false if it does not end within the limit. */
async function quiet(): Promise<boolean> {
  const deadline = Date.now() + QUIET_LIMIT_MS;
  while (making) {
    if (Date.now() > deadline) return false;
    await Promise.race([making, new Promise((r) => setTimeout(r, 100))]);
  }
  return true;
}

async function make(e: TextToSpeechModule, p: Piece): Promise<Float32Array> {
  const from = Date.now();
  const running = e.forward(p.say, tuned.speed * p.delivery.speed, p.phonemize);
  const ended: Promise<void> = running.then(
    () => {},
    () => {},
  ).then(() => {
    if (making === ended) making = null;
  });
  making = ended;
  const sound = await running;
  // The library ends it with a silence of its own; ours depends on the feeling.
  let n = sound.length;
  while (n > 0 && sound[n - 1] === 0) n--;
  const took = (Date.now() - from) / 1000;
  if (n && took > 0) rate += 0.3 * (Math.min(4, n / SAMPLE_RATE / took) - rate);
  return sound.subarray(0, n);
}

const SAMPLE_RATE = 24_000;

interface ActiveSpeech {
  stopped: boolean;
  audioStarted: boolean;
  sink: UtteranceSink | null;
}

let current: ActiveSpeech | null = null;

/** Says these parts as one utterance, silencing any other. */
export function speakWithKokoro(parts: readonly Part[], on: KokoroSpeakHandlers): void {
  const e = engine;
  if (!e || status.state !== 'ready') {
    on.onError(new Error('kokoro engine is not ready'), false);
    return;
  }
  const { feeling } = tuned;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const read = (text: string) => (require('./japanese/speak') as typeof import('./japanese/speak')).phonemesFor(text);
  const pieces = piecesOf(parts, feeling, read);
  if (!pieces.length) {
    on.onDone();
    return;
  }
  stopKokoro();
  const s: ActiveSpeech = { stopped: false, audioStarted: false, sink: null };
  current = s;
  void run(e, s, pieces, on);
}

async function run(e: TextToSpeechModule, s: ActiveSpeech, pieces: Piece[], on: KokoroSpeakHandlers): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const audioOut = require('./audioOut') as typeof import('./audioOut');
  try {
    // The line before may have been stopped in the middle of a piece.
    if (!(await quiet())) throw new Error('the last piece never ended');
    if (s.stopped) return;
    s.sink = audioOut.beginUtterance(
      {
        onFirstAudio: () => {
          if (s.stopped) return;
          s.audioStarted = true;
          on.onStart();
        },
        onDrained: () => {
          if (s.stopped) return;
          s.stopped = true;
          if (current === s) current = null;
          on.onDone();
        },
        onFlowing: (flowing) => {
          if (!s.stopped) on.onFlowing?.(flowing);
        },
        onStalled: () => {
          if (!s.stopped) on.onStalled?.(s.audioStarted);
        },
        // Not gated on s.stopped: a stopped line's numbers are the interesting ones.
        onEnded: (stats) => on.onEnded?.(stats),
      },
      pieces.some((p) => tuned.cents + p.delivery.cents !== 0),
    );
    const { speed, cents } = tuned;
    const pauseOf = (p: Piece) => p.breath * p.delivery.pause;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const sound = await make(e, p);
      if (s.stopped) return;
      const pauseS = pauseOf(p);
      const seconds = sound.length / SAMPLE_RATE + pauseS;
      const left = pieces.slice(i + 1).map((q) => ({ seconds: soundSeconds(q.say, speed * q.delivery.speed), pause: pauseOf(q) }));
      const onStart = () => {
        if (!s.stopped) on.onPiece?.({ from: p.from, to: p.to, seconds });
      };
      s.sink.enqueue(sound, { cents: cents + p.delivery.cents, loud: p.delivery.loud, pauseS, onStart }, leadFor(left, rate));
    }
    s.sink.finishInput();
  } catch (error) {
    if (s.stopped) return;
    s.stopped = true;
    if (current === s) current = null;
    try {
      s.sink?.stop();
    } catch {
      // Best-effort teardown.
    }
    trouble = `speaking: ${String(error)}`;
    on.onError(error, s.audioStarted);
  }
}

/** Silent at once: no handler fires after this returns. A piece being made is finished, and thrown away. */
export function stopKokoro(): void {
  const s = current;
  current = null;
  if (!s || s.stopped) return;
  s.stopped = true;
  try {
    s.sink?.stop();
  } catch {
    // Best-effort teardown.
  }
}
