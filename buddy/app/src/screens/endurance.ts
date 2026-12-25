// "Run the test": the fixed lines, English and Japanese, each from the next character, until the time is up.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Dimensions, PixelRatio, Platform } from 'react-native';
import type { Performer } from '../behaviour/performer';
import { CAST } from '../character/cast';
import type { CharacterId } from '../character/types';
import { lastTrouble, tuning, voiceState } from '../speech/kokoro';
import { say, type Speaking } from '../speech/say';
import { helloFrom, replyTo } from './lines';
import { comparison, report, type Compared, type TestRun } from './stats';

const KEY = 'buddy.test.v1';
/** Quiet between lines, so that there are idle frames to compare. */
const REST_MS = 1500;

/** What a girl might say, one for each kind of answer. */
const PROMPTS = [
  'I got 100 on my test!',
  'My friend was mean to me',
  '明日の持ち物は？',
  'What do I bring tomorrow?',
  'Tell me a story',
  'Tell me a joke',
  "I'm bored",
  'I love you',
  'Are you real?',
  "I'm tired",
  'Help with homework',
  'Hello',
];

/** A hello and every prompt. */
export const LINES = PROMPTS.length + 1;

/** Who says the nth line, and in answer to what; null is a hello. A new character each time, so that a short run has all. */
export function turn(n: number): { id: CharacterId; prompt: string | null } {
  const cast = Object.keys(CAST) as CharacterId[];
  return { id: cast[n % cast.length], prompt: PROMPTS[(n % LINES) - 1] ?? null };
}

export interface Endurance {
  onFrame(dt: number): void;
  onLag(ms: number): void;
  /** Ends it now; the numbers so far are reported. */
  stop(): void;
}

interface Handlers {
  onCharacter(id: CharacterId): void;
  onProgress(text: string): void;
  onDone(report: string): void;
}

/** The screen tells one iPhone from another; the SE's is 375 x 667 at 2. */
function where(): string {
  const { width, height } = Dimensions.get('screen');
  return `iOS ${Platform.Version}, screen ${width} x ${height} at ${PixelRatio.get()}, build ${__DEV__ ? 'development' : 'release'}
voice: ${voiceState().state}, speed ${tuning().speed.toFixed(2)}, pitch +${tuning().cents}${lastTrouble() ? ` (${lastTrouble()})` : ''}`;
}

export function runEndurance(minutes: number, performer: Performer, on: Handlers): Endurance {
  const run: TestRun = { minutes: 0, planned: minutes, speaking: [], idle: [], starts: [], lags: [], lines: 0, unheard: 0, underruns: 0 };
  const from = Date.now();
  const elapsed = () => (Date.now() - from) / 60_000;
  let speaking: Speaking | null = null;
  let aloud = false;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let line = 0;
  /** The frame after a lag measurement holds the wait for it. */
  let skip = false;

  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    speaking?.stop();
    performer.setMode('idle');
    run.minutes = elapsed();
    const text = `${where()}\n${report(run)}`;
    void AsyncStorage.setItem(KEY, JSON.stringify({ done: true, text })).catch(() => {});
    on.onDone(text);
  };

  const step = () => {
    if (over) return;
    if (elapsed() >= minutes) return finish();
    const { id, prompt } = turn(line);
    on.onCharacter(id);
    line++;
    on.onProgress(`${elapsed().toFixed(1)} of ${minutes} min, line ${line}`);
    // Written down as it goes: if the app dies, the next launch can say when.
    void AsyncStorage.setItem(KEY, JSON.stringify({ done: false, text: `${elapsed().toFixed(1)} min` })).catch(() => {});
    const asked = Date.now();
    speaking = say(prompt === null ? helloFrom(id) : replyTo(prompt), {
      onStart: () => {
        run.starts.push((Date.now() - asked) / 1000);
        aloud = true;
        performer.setMode('talk');
      },
      onCue: (cue) => performer.act(cue),
      onWords: (words) => performer.saying(words),
      onPlayed: (stats) => {
        run.underruns += stats.underruns;
      },
      onDone: (spoken) => {
        aloud = false;
        run.lines++;
        if (!spoken) run.unheard++;
        performer.setMode('idle');
        timer = setTimeout(step, REST_MS);
      },
    });
  };
  // After this returns, so that the caller has it when the first callback comes.
  timer = setTimeout(step, 0);

  return {
    onFrame: (dt) => {
      if (!over && !skip) (aloud ? run.speaking : run.idle).push(dt * 1000);
      skip = false;
    },
    onLag: (ms) => {
      if (!over) run.lags.push(ms);
      skip = true;
    },
    stop: finish,
  };
}

/** Three ways of drawing her while she says the same lines: is it the drawing that slows her voice? */
const WAYS = [
  { label: 'drawn at 60 fps', every: 1 },
  { label: 'drawn at 30 fps', every: 2 },
  { label: 'not drawn', every: 0 },
];
const SAME_LINES = ['Tell me a joke', "I'm bored", 'Hello', '明日の持ち物は？'];

export function runComparison(performer: Performer, on: Omit<Handlers, 'onCharacter'> & { onEvery(every: number): void }): { stop(): void } {
  const rows: Compared[] = WAYS.map(({ label }) => ({ label, lines: [] }));
  let speaking: Speaking | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  let n = 0;

  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    speaking?.stop();
    performer.setMode('idle');
    on.onEvery(1);
    const text = `${where()}\n${comparison(rows)}`;
    void AsyncStorage.setItem(KEY, JSON.stringify({ done: true, text })).catch(() => {});
    on.onDone(text);
  };
  const step = () => {
    if (over) return;
    // Every way in turn for each line, so that a phone that warms up slows them all alike.
    const way = n % WAYS.length;
    const prompt = SAME_LINES[Math.floor(n / WAYS.length)];
    if (!prompt) return finish();
    n++;
    on.onEvery(WAYS[way].every);
    on.onProgress(`line ${n} of ${WAYS.length * SAME_LINES.length}`);
    const asked = Date.now();
    let startS = 0;
    speaking = say(replyTo(prompt), {
      onStart: () => {
        startS = (Date.now() - asked) / 1000;
        performer.setMode('talk');
      },
      onCue: (cue) => performer.act(cue),
      onWords: (words) => performer.saying(words),
      onPlayed: (s) => {
        if (!over && s.synthesizedS) rows[way].lines.push({ madeMs: s.madeInMs, soundS: s.synthesizedS, startS, underruns: s.underruns });
      },
      onDone: () => {
        performer.setMode('idle');
        timer = setTimeout(step, REST_MS);
      },
    });
  };
  timer = setTimeout(step, 0);
  return { stop: finish };
}

/** The last run: its report, or when the app went away in the middle of it. */
export async function lastRun(): Promise<string | null> {
  const saved = await AsyncStorage.getItem(KEY).catch(() => null);
  if (!saved) return null;
  const { done, text } = JSON.parse(saved) as { done: boolean; text: string };
  return done ? text : `FAIL  the app stopped ${text} into the last test`;
}
