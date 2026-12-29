// A reply said while it is still arriving: sentences and their sound come in one at a time. Sound from the gateway plays
// as one stretch; a sentence without any is said by the voice on the phone, once the sound before it is over.
import { parseScript, secondsToSay, type Script } from '../behaviour/script';
import type { UtteranceSink } from './audioOut';
import { sayWithin, takeFloor, type SayHandlers, type Speaking } from './say';

export interface LiveSpeaking extends Speaking {
  sentence(n: number, raw: string, voice: 'live' | 'phone'): void;
  sound(n: number, pcm: Int16Array): void;
  soundEnd(n: number, ok: boolean): void;
  /** Nothing more is coming: the reply is over, or the line dropped. */
  end(): void;
}

const RATE = 24_000;
/** Ready before she starts, and again after a gap: long enough that it does not run out at once. */
const LEAD_S = 0.25;
const TICK_MS = 50;

interface Sentence {
  n: number;
  raw: string;
  live: boolean;
  script: Script;
  letters: string[];
  /** When each letter has been said, in seconds, at the speed of reading. */
  due: number[];
  /** Arrived, but not yet given to the player. */
  waiting: Int16Array[];
  /** Seconds given to the player. */
  given: number;
  /** No more sound is coming for it. */
  over: boolean;
}

const secondsIn = (pcm: Int16Array[]) => pcm.reduce((s, p) => s + p.length, 0) / RATE;

/** Japanese has no space between sentences. */
const joined = (a: string, b: string) => (!a || /[\s\u3000-\u30ff\u4e00-\u9fff\uff01-\uff5e]$/.test(a) ? a + b : `${a} ${b}`);

/** Like say(), for a reply whose sentences and sound come in one at a time. */
export function sayLive(on: SayHandlers): LiveSpeaking {
  const all: Sentence[] = [];
  /** The first sentence not yet wholly given to a voice. */
  let next = 0;
  let sink: UtteranceSink | null = null;
  /** The player has been told that this stretch is over. */
  let closing = false;
  /** Which player's callbacks count. */
  let stretch = 0;
  let playerBroken = false;
  let onPhone: Speaking | null = null;
  let ended = false;
  let over = false;
  let started = false;
  let everything = true;

  // What is shown: the sentences before this one, and as much of this one as has been heard.
  let before = '';
  let hearing = -1;
  let clock = 0;
  let shown = 0;
  let cued = 0;
  let flowing = false;
  let last = Date.now();

  const start = () => {
    if (started || over) return;
    started = true;
    on.onStart();
  };
  /** Reading seconds for each second of sound; a guess until all of its sound is here. */
  const paceOf = (s: Sentence) => {
    const reading = s.due.at(-1) ?? 0;
    return reading / (s.over ? Math.max(s.given, 0.1) : Math.max(s.given, reading, 0.1));
  };
  const show = () => {
    const s = all[hearing];
    if (!s) return;
    const { cues } = s.script;
    while (!over && cued < cues.length && cues[cued].atSeconds <= clock) on.onCue(cues[cued++].cue);
    let n = shown;
    while (n < s.letters.length && s.due[n] <= clock) n++;
    if (over || n === shown) return;
    shown = n;
    on.onWords(joined(before, s.letters.slice(0, n).join('')));
  };
  /** All of the sentence being heard is shown now, whatever the clock says. */
  const complete = () => {
    if (hearing < 0) return;
    clock = Infinity;
    show();
    before = joined(before, all[hearing].script.text);
    hearing = -1;
  };
  const heard = (i: number, atSecond: number) => {
    if (over) return;
    if (i !== hearing) {
      complete();
      hearing = i;
      shown = cued = 0;
    }
    clock = atSecond * paceOf(all[i]);
    last = Date.now();
    show();
  };
  const timer = setInterval(() => {
    const now = Date.now();
    if (flowing && hearing >= 0) clock += ((now - last) / 1000) * paceOf(all[hearing]);
    last = now;
    if (flowing) show();
  }, TICK_MS);

  const close = () => {
    over = true;
    clearInterval(timer);
  };
  const finish = () => {
    close();
    on.onDone(everything);
  };

  const openPlayer = (): UtteranceSink | null => {
    try {
      /* eslint-disable @typescript-eslint/no-require-imports */
      const { TurboModuleRegistry } = require('react-native') as typeof import('react-native');
      if (TurboModuleRegistry.get('AudioAPIModule') == null) return null;
      const audioOut = require('./audioOut') as typeof import('./audioOut');
      /* eslint-enable @typescript-eslint/no-require-imports */
      audioOut.configureAudioSession();
      const mine = ++stretch;
      const first = next;
      let stalled = false;
      const s = audioOut.beginUtterance({
        onFirstAudio: start,
        onFlowing: (f) => {
          if (over || mine !== stretch) return;
          flowing = f;
          last = Date.now();
        },
        onStalled: () => void (stalled = true),
        onDrained: () => {
          if (over || mine !== stretch) return;
          sink = null;
          closing = false;
          flowing = false;
          if (stalled) {
            // The player died. What was not heard is for the phone.
            playerBroken = true;
            everything = false;
            next = hearing < 0 ? first : hearing + 1;
          }
          complete();
          pump();
        },
        onEnded: (stats) => on.onPlayed?.(stats),
      });
      // The gateway may take its time over the next sentence; that is not a player that died.
      s.hold(true);
      return s;
    } catch {
      return null;
    }
  };

  /** Gives the player what has arrived for this sentence, once it is enough to start with. */
  const give = (s: Sentence, i: number) => {
    const seconds = secondsIn(s.waiting);
    if (!seconds || (seconds < LEAD_S && !s.over)) return;
    const pcm = new Float32Array(Math.round(seconds * RATE));
    let at = 0;
    for (const part of s.waiting) for (let k = 0; k < part.length; k++) pcm[at++] = part[k] / 32768;
    s.waiting = [];
    const from = s.given;
    s.given += seconds;
    sink!.enqueue(pcm, { cents: 0, loud: 1, pauseS: 0, onStart: () => heard(i, from) }, 0);
  };

  const sayOnPhone = () => {
    let raw = '';
    // The first at once; what came while she said it, together.
    const from = next;
    while (next < all.length && isForPhone(all[next])) raw = joined(raw, all[next++].raw);
    const text = all.slice(from, next).reduce((t, s) => joined(t, s.script.text), '');
    onPhone = sayWithin(raw, {
      onStart: start,
      onCue: (c) => on.onCue(c),
      onWords: (words) => on.onWords(joined(before, words)),
      onPlayed: (stats) => on.onPlayed?.(stats),
      onDone: (spoken) => {
        onPhone = null;
        before = joined(before, text);
        everything &&= spoken;
        pump();
      },
    });
  };
  const isForPhone = (s: Sentence) => !s.live || playerBroken;

  /** Carries on as far as it can with what has arrived. */
  const pump = () => {
    while (!over && !onPhone && !closing && next < all.length) {
      const s = all[next];
      if (!isForPhone(s)) {
        if (!sink && !s.waiting.length && !s.over) return;
        sink ??= openPlayer();
        if (!sink) {
          playerBroken = true;
          continue;
        }
        give(s, next);
        if (!s.over) return;
        // A sentence that made no sound at all is still to be said.
        if (s.given) next++;
        else s.live = false;
        continue;
      }
      if (sink) return finishStretch();
      return sayOnPhone();
    }
    if (over || onPhone || closing || !ended) return;
    if (sink) finishStretch();
    else finish();
  };
  const finishStretch = () => {
    closing = true;
    sink!.finishInput();
  };

  const live: LiveSpeaking = {
    stop: () => {
      if (over) return;
      close();
      sink?.stop();
      onPhone?.stop();
    },
    sentence: (n, raw, voice) => {
      if (over || ended) return;
      const script = parseScript(raw);
      const letters = [...script.text];
      let at = 0;
      all.push({ n, raw, live: voice === 'live', script, letters, due: letters.map((ch) => (at += secondsToSay(ch))), waiting: [], given: 0, over: false });
      pump();
    },
    sound: (n, pcm) => {
      const s = all.find((one) => one.n === n);
      if (over || !s || s.over) return;
      s.waiting.push(pcm);
      pump();
    },
    soundEnd: (n, ok) => {
      const s = all.find((one) => one.n === n);
      if (over || !s || s.over) return;
      cutOff(s, ok);
      pump();
    },
    end: () => {
      if (over || ended) return;
      ended = true;
      for (const s of all) if (s.live && !s.over) cutOff(s, false);
      pump();
    },
  };
  const cutOff = (s: Sentence, ok: boolean) => {
    s.over = true;
    if (ok) return;
    s.waiting = [];
    // Once some of it has been given to the player it is not said again.
    if (s.given) everything = false;
    else s.live = false;
  };
  takeFloor(live);
  return live;
}
