// Copied from Eva's src/speech/audioOut.ts at b4152ae.
// Changed: each chunk is a sentence with its own pitch, loudness and breath, and says how much lead it needs.
// Streaming PCM playback for the Kokoro engine, on react-native-audio-api.
//
// One long-lived AudioContext at Kokoro's native 24 kHz (no resampling, no
// per-utterance session teardown); each utterance gets an
// AudioBufferQueueSourceNode fed chunk-by-chunk as synthesis streams in.
//
// Loaded lazily from kokoro.ts only after the native availability probe —
// importing react-native-audio-api without its native module throws.
import { AudioContext, AudioManager } from 'react-native-audio-api';
import { tone, type ToneSpec } from './earcon';
import { drain, emptyJitter, offer, underrun, type JitterState } from './jitter';
import { appendSegment, createLipSync, EMPTY_TIMELINE, type MouthTimeline } from './lipsync';
import { clearMouth, publishMouth } from './mouth';

const KOKORO_SAMPLE_RATE = 24000;

/**
 * How long to wait for the *first* chunk before declaring the synthesis dead.
 * Generous: a cold first synthesis is legitimately slow. The point is only that
 * this window is covered at all — without it, a generator that hangs before
 * yielding anything settles nothing, and the face never leaves 'thinking'.
 */
const FIRST_AUDIO_TIMEOUT_S = 20;

/**
 * Watchdog window while the caller has told us the silence is deliberate — a
 * tool is running and the rest of the reply has not been generated yet.
 * Deliberately longer than the ask's own 30s timeout (ASK_TIMEOUT_MS), so the
 * abort is always what ends a stuck round rather than the watchdog racing it.
 */
const HOLD_TIMEOUT_S = 35;

/**
 * Mirror stt.ts's audio session exactly (playAndRecord, defaultToSpeaker +
 * Bluetooth HFP, mode 'default'): with both engines asking for the same
 * configuration the session never churns between Eva speaking and listening —
 * the failure class the recognizer is documented to be sensitive to.
 */
export function configureAudioSession(): void {
  AudioManager.setAudioSessionOptions({
    iosCategory: 'playAndRecord',
    iosMode: 'default',
    iosOptions: ['defaultToSpeaker', 'allowBluetoothHFP'],
  });
}

let ctx: AudioContext | null = null;

function getContext(): AudioContext {
  if (!ctx) ctx = new AudioContext({ sampleRate: KOKORO_SAMPLE_RATE });
  return ctx;
}

export interface UtteranceCallbacks {
  /** The first chunk is audible — the face's cue to enter 'speaking'. */
  onFirstAudio: () => void;
  /** All input chunks have been played to the end. */
  onDrained: () => void;
  /**
   * Whether sound is actually coming out right now.
   *
   * False while a lead is being built and whenever the queue has run dry with
   * more still to come — which is also exactly what a tool gap looks like from
   * here. The face reads this to still the mouth: `mode` stays 'speaking'
   * throughout, so without it the visemes flap through every synthesis gap and
   * through the whole of every tool call.
   */
  onFlowing?: (flowing: boolean) => void;
  /**
   * The watchdog gave up on playback and is about to report drained anyway.
   * Indistinguishable from a real drain to everything above, so it is said
   * separately: a reply that stops mid-sentence and settles five seconds later
   * is this (ASC-67).
   */
  onStalled?: () => void;
  /**
   * The utterance is over, however it ended — fires after every other callback,
   * including after stop(). The per-reply trace (ASC-67) compares these numbers
   * with the text that went in: audio synthesized but never played, or far
   * less audio than the text should take, both locate a loss.
   */
  onEnded?: (stats: PlaybackStats) => void;
}

export interface PlaybackStats {
  how: 'drained' | 'stalled' | 'stopped';
  /** Seconds of audio the synthesizer handed us (played, queued or held). */
  synthesizedS: number;
  /** Seconds the player reported as finished playing. */
  playedS: number;
  chunks: number;
  underruns: number;
  /** The longest silence an underrun made. */
  longestGapMs: number;
  /** Ms from opening until the last chunk had been made. */
  madeInMs: number;
}

/** How one chunk is played. */
export interface Shape {
  /** How much higher, at the same speed; 100 is a semitone. */
  cents: number;
  /** Times the sound. */
  loud: number;
  /** Silence after it. */
  pauseS: number;
  /** It is what is heard now. */
  onStart: () => void;
}

export interface UtteranceSink {
  /** leadS: how much must be ready before she starts, or starts again. A second of waiting is worth a second of sound. */
  enqueue: (chunk: Float32Array, shape: Shape, leadS: number) => void;
  /** No more chunks are coming; onDrained fires once playback empties. */
  finishInput: () => void;
  /**
   * Silence from here is deliberate, not a stall — more audio is coming once
   * something slow (a tool call) finishes. Only the caller can tell the two
   * apart, which is the whole reason this exists.
   */
  hold: (on: boolean) => void;
  /** Immediate halt; no callback fires after this. */
  stop: () => void;
}

/**
 * Play one short generated cue — a wake acknowledgement — and return.
 *
 * A plain buffer source rather than the queue node an utterance uses: this is
 * fire-and-forget, nothing waits on it, and it must never interact with the
 * utterance lifecycle. It also deliberately does not stop anything already
 * playing; the cues only fire when the face is idle or about to listen.
 */
export function playCue(spec: ToneSpec): void {
  try {
    const context = getContext();
    if (context.state === 'suspended') void context.resume();
    const pcm = tone(spec, KOKORO_SAMPLE_RATE);
    if (pcm.length === 0) return;
    const buffer = context.createBuffer(1, pcm.length, KOKORO_SAMPLE_RATE);
    buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(0, 0);
  } catch (e) {
    // A cue is a courtesy: losing one must never take a round down with it.
    // But a cue that silently never plays is indistinguishable from one that
    // was never wired up, so say so rather than swallowing it whole.
    if (__DEV__) console.log('[audioOut] cue failed:', e);
  }
}

/** shifted: some chunks are played higher or lower. */
export function beginUtterance(cb: UtteranceCallbacks, shifted = false): UtteranceSink {
  const context = getContext();
  // An audio-session interruption (phone call, Siri) can leave the long-lived
  // context suspended; kick it back to running before scheduling anything.
  if (context.state === 'suspended') void context.resume();
  const node = context.createBufferQueueSource(shifted ? { pitchCorrection: true } : undefined);
  node.connect(context.destination);

  let pending = 0;
  let inputDone = false;
  let started = false;
  let finished = false;
  // Chunks deliberately held back to build a lead; see jitter.ts.
  let jitter: JitterState<{ chunk: Float32Array; shape: Shape }> = emptyJitter();
  let flowing = false;
  const openedAt = Date.now();
  // For the per-reply trace; see onEnded.
  let synthesizedS = 0;
  let playedS = 0;
  let chunks = 0;
  let underruns = 0;
  let dryAt: number | null = null;
  let longestGapMs = 0;
  let madeInMs = 0;
  // The mouth follows the audio itself; see face/lipsync.ts.
  const lipSync = createLipSync(KOKORO_SAMPLE_RATE);
  const mouthOwner = {};
  let mouth: MouthTimeline = EMPTY_TIMELINE;

  const setFlowing = (next: boolean) => {
    if (next === flowing || finished) return;
    flowing = next;
    cb.onFlowing?.(next);
  };

  // Every utterance must terminally report even if playback silently dies
  // (e.g. the context stays suspended after an interruption and bufferEnded
  // never fires) — otherwise the face wedges in 'speaking' and the wake
  // watcher stays suspended, deafening the appliance. The watchdog re-arms on
  // every playback event with the remaining scheduled audio plus slack.
  // A sentence and the silence after it are two entries: the pitch changes in
  // the silence, where it cannot be heard.
  const queue: { seconds: number; shape?: Shape }[] = [];
  let remainingSeconds = 0;
  // remainingSeconds only means anything once real audio has been scheduled
  // (enqueue maintains it incrementally from there); before that, this flag
  // routes the watchdog to the dedicated pre-audio window instead.
  let awaitingFirstAudio = true;
  // Set by hold(): suspends the "remaining audio plus slack" reasoning, which
  // would otherwise read a deliberate pause as a dead stream.
  let holding = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;

  /** The first in the queue is what is heard now. */
  const began = () => {
    const [now, after] = queue;
    const shape = now?.shape ?? after?.shape;
    if (shifted && shape) node.detune.value = shape.cents;
    now?.shape?.onStart();
  };

  const rearmWatchdog = () => {
    if (watchdog) clearTimeout(watchdog);
    if (finished) return;
    const seconds = holding
      ? HOLD_TIMEOUT_S
      : awaitingFirstAudio
        ? FIRST_AUDIO_TIMEOUT_S
        : // Audio held back to rebuild a lead is real audio that is about to
          // play, so it counts toward how long this may legitimately be quiet.
          remainingSeconds + jitter.heldSeconds + 5;
    watchdog = setTimeout(
      () => {
        if (__DEV__) console.log('[audioOut] watchdog: playback stalled, forcing done');
        try {
          cb.onStalled?.();
        } catch {
          // Diagnostics only; the forced drain below is what settles the round.
        }
        finish(true, 'stalled');
      },
      seconds * 1000,
    );
  };

  const finish = (drained: boolean, how: PlaybackStats['how'] = drained ? 'drained' : 'stopped') => {
    if (finished) return;
    setFlowing(false);
    finished = true;
    clearMouth(mouthOwner);
    if (watchdog) clearTimeout(watchdog);
    try {
      node.stop();
      node.clearBuffers();
      node.disconnect();
    } catch {
      // best-effort teardown of a node that may never have started
    }
    if (drained) cb.onDrained();
    try {
      cb.onEnded?.({ how, synthesizedS, playedS, chunks, underruns, longestGapMs, madeInMs });
    } catch {
      // Diagnostics only.
    }
  };

  node.onBufferEnded = () => {
    pending -= 1;
    const played = queue.shift()?.seconds ?? 0;
    remainingSeconds -= played;
    playedS += played;
    if (inputDone && pending <= 0) {
      finish(true);
      return;
    }
    if (pending <= 0) {
      // The queue emptied with more still coming: synthesis has fallen behind,
      // or a tool is running. Either way nothing is audible, and resuming on
      // the next single chunk would only starve again a moment later.
      if (__DEV__) console.log('[audioOut] underrun — rebuilding the lead');
      jitter = underrun(jitter);
      underruns += 1;
      dryAt = Date.now();
      setFlowing(false);
    } else began();
    rearmWatchdog();
  };

  /** Hand one chunk to the player. Everything upstream of this is held back. */
  const schedule = ({ chunk: made, shape }: { chunk: Float32Array; shape: Shape }) => {
    awaitingFirstAudio = false;
    if (dryAt !== null) longestGapMs = Math.max(longestGapMs, Date.now() - dryAt);
    dryAt = null;
    const chunk = shape.loud === 1 ? made : made.map((x) => Math.max(-1, Math.min(1, x * shape.loud)));
    const wasEmpty = queue.length === 0;
    const push = (pcm: Float32Array, of?: Shape) => {
      const buffer = context.createBuffer(1, pcm.length, KOKORO_SAMPLE_RATE);
      buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
      pending += 1;
      queue.push({ seconds: buffer.duration, shape: of });
      remainingSeconds += buffer.duration;
      node.enqueueBuffer(buffer);
    };
    push(chunk, shape);
    const silence = new Float32Array(Math.round(shape.pauseS * KOKORO_SAMPLE_RATE));
    if (silence.length) push(silence);
    try {
      mouth = appendSegment(mouth, lipSync.analyze(chunk), (chunk.length / KOKORO_SAMPLE_RATE) * 1000, Date.now());
      if (silence.length) mouth = appendSegment(mouth, lipSync.analyze(silence), shape.pauseS * 1000, Date.now());
      publishMouth(mouthOwner, mouth);
    } catch {
      // The mouth is decoration; a failure here must never cost the audio.
    }
    if (!started) {
      started = true;
      // What the lead actually cost, so PREBUFFER_SECONDS can be tuned against
      // the device rather than guessed at. This is the delay it adds to the
      // first word — the price paid for not stuttering through the rest.
      if (__DEV__) console.log(`[audioOut] lead built in ${Date.now() - openedAt}ms`);
      // Explicit (when, offset): the library's bare start() defaults offset
      // to -1 and then rejects it (react-native-audio-api 0.13.2 bug).
      node.start(0, 0);
      cb.onFirstAudio();
    }
    setFlowing(true);
    // Behind a silence that is already being heard, this one's pitch is not set yet either.
    if (wasEmpty || !queue[0].shape) began();
  };

  let waiting: ReturnType<typeof setTimeout> | null = null;
  const release = () => {
    if (finished) return;
    const r = drain(jitter);
    jitter = r.state;
    for (const ready of r.flush) schedule(ready);
    rearmWatchdog();
  };

  // Cover the pre-playback window too: every other rearm site needs a chunk or a
  // finishInput to have happened first.
  rearmWatchdog();

  return {
    enqueue: (chunk, shape, leadS) => {
      if (finished || chunk.length === 0) return;
      synthesizedS += chunk.length / KOKORO_SAMPLE_RATE + shape.pauseS;
      chunks += 1;
      madeInMs = Date.now() - openedAt;
      const r = offer(jitter, { chunk, shape }, chunk.length / KOKORO_SAMPLE_RATE + shape.pauseS, leadS);
      jitter = r.state;
      for (const ready of r.flush) schedule(ready);
      if (waiting) clearTimeout(waiting);
      if (jitter.held.length) waiting = setTimeout(release, (leadS - jitter.heldSeconds) * 1000);
      rearmWatchdog();
    },
    finishInput: () => {
      if (waiting) clearTimeout(waiting);
      // Whatever is still held plays now, however short of a lead it is: a
      // two-word reply must not wait for audio that is never coming.
      const r = drain(jitter);
      jitter = r.state;
      for (const ready of r.flush) schedule(ready);
      inputDone = true;
      // Nothing more is coming, so nothing is being waited for: a hold left
      // standing here would only stretch the stall window for no reason.
      holding = false;
      // A zero-audio utterance still reports drained so the caller settles.
      if (pending <= 0) finish(true);
      else rearmWatchdog();
    },
    hold: (on) => {
      if (finished) return;
      holding = on;
      rearmWatchdog();
    },
    stop: () => finish(false),
  };
}
