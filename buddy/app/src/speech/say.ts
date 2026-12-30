// One line, said: a recording or Kokoro speaks it while its words appear and her face and hands follow. With no voice, the words appear
// by themselves at the speed they would have been read.
import { parseScript, secondsToSay, type Cue } from '../behaviour/script';
import type { MouthShape } from '../behaviour/performer';
import type { PlaybackStats } from './audioOut';
import { chosenVoice, speakWithKokoro, stopKokoro, tuning, voiceState, type KokoroSpeakHandlers } from './kokoro';
import { liveViseme } from './mouth';
import { playRecording, recordingOf } from './recorded';
import { shapeOf } from './visemes';

export interface Speaking {
  /** Silent at once; no callback fires afterwards. */
  stop(): void;
}

export interface SayHandlers {
  /** The first sound, or the first word when there is no voice. */
  onStart(): void;
  onCue(c: Cue): void;
  /** All the words so far. */
  onWords(shown: string): void;
  /** spoken is false when some or all of it was never heard. */
  onDone(spoken: boolean): void;
  /** How the sound went, however it ended; for the bench. */
  onPlayed?(stats: PlaybackStats): void;
}

const TICK_MS = 50;

let speaking: Speaking | null = null;

/** One voice at a time: whoever had the floor is silenced. */
export function takeFloor(who: Speaking): void {
  speaking?.stop();
  speaking = who;
}

/** Says raw, silencing whatever was being said. No callback fires before this returns. */
export function say(raw: string, on: SayHandlers): Speaking {
  speaking?.stop();
  speaking = sayWithin(raw, on);
  return speaking;
}

/** The same, for someone who has the floor already (live.ts). */
export function sayWithin(raw: string, on: SayHandlers): Speaking {
  const { text, parts, cues } = parseScript(raw);
  const letters = [...text];
  /** When each letter has been said, in seconds. */
  const due: number[] = [];
  letters.reduce((s, ch) => (due.push(s + secondsToSay(ch)), s + secondsToSay(ch)), 0);

  // The clock runs only while there is sound, so words and cues wait out a gap in the speech. Stopping the speech at
  // each cue instead, as Eva does, leaves a gap you can hear.
  let clock = 0;
  /** How fast it runs, and where it waits for the next sentence to begin. */
  let pace = tuning().speed;
  let until = Infinity;
  const startOf = (letter: number) => due[letter - 1] ?? 0;
  let running = false;
  let last = Date.now();
  let started = false;
  let voiced = false;
  let over = false;
  let shown = 0;
  let cued = 0;

  let silence = () => stopKokoro();

  const self: Speaking = {
    stop: () => {
      if (over) return;
      close();
      if (voiced) silence();
    },
  };
  const close = () => {
    over = true;
    clearInterval(timer);
  };

  const start = () => {
    if (started || over) return;
    started = true;
    on.onStart();
  };
  /** Everything due by now. A callback may stop it part-way. */
  const show = () => {
    while (!over && cued < cues.length && cues[cued].atSeconds <= clock) on.onCue(cues[cued++].cue);
    let n = shown;
    while (n < letters.length && due[n] <= clock) n++;
    if (over || n === shown) return;
    shown = n;
    on.onWords(letters.slice(0, n).join(''));
  };
  const finish = (spoken: boolean) => {
    clock = Infinity;
    start();
    show();
    if (over) return;
    close();
    on.onDone(spoken);
  };
  /** The voice is missing or gave out: the rest is only shown. */
  const readOn = () => {
    voiced = false;
    pace = 1;
    until = Infinity;
    running = true;
    last = Date.now();
  };

  const timer = setInterval(() => {
    const now = Date.now();
    if (running) clock = Math.min(until, clock + ((now - last) / 1000) * pace);
    last = now;
    if (!running) return;
    if (!voiced) {
      start();
      if (clock >= (due[due.length - 1] ?? 0)) return finish(false);
    }
    show();
  }, TICK_MS);

  let stalled = false;
  const handlers: KokoroSpeakHandlers = {
    onStart: start,
    onPiece: ({ from, to, seconds }) => {
      clock = startOf(from);
      until = startOf(to);
      pace = (until - clock) / seconds;
      last = Date.now();
    },
    onFlowing: (flowing) => {
      running = flowing;
      last = Date.now();
    },
    onStalled: () => {
      stalled = true;
    },
    onDone: () => {
      if (over) return;
      // Nothing at all was heard, or it died on the way.
      if (stalled || !started) readOn();
      else finish(true);
    },
    onError: () => {
      if (!over) readOn();
    },
    onEnded: (stats) => on.onPlayed?.(stats),
  };
  const make = () => {
    if (voiceState().state !== 'ready' || !text.trim()) return readOn();
    voiced = true;
    silence = () => stopKokoro();
    speakWithKokoro(parts, handlers);
  };
  // With no voice chosen she has her own; it needs no download.
  const recording = (chosenVoice() ?? 'buddy') === 'buddy' ? recordingOf(text) : null;
  if (!recording) make();
  else {
    voiced = true;
    const playing = playRecording(recording, {
      ...handlers,
      onError: (error, audible) => {
        if (over) return;
        if (audible) handlers.onError(error, audible);
        else make();
      },
    });
    silence = () => playing.stop();
  }
  return self;
}

/** Her mouth at this moment, from the sound being played. */
export function mouthNow(): MouthShape {
  return shapeOf(liveViseme(Date.now()) ?? 'sil');
}
