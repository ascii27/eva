// The numbers the iPhone SE test is judged by, and how they read.
const SLOW_MS = 20;

export interface FrameStats {
  fps: number;
  p95: number;
  /** The part of all frames that took over 20 ms. */
  slowShare: number;
}

export function frameStats(ms: number[]): FrameStats {
  if (!ms.length) return { fps: 0, p95: 0, slowShare: 0 };
  return {
    fps: (1000 * ms.length) / ms.reduce((a, b) => a + b, 0),
    p95: percentile(ms, 0.95),
    slowShare: ms.filter((m) => m > SLOW_MS).length / ms.length,
  };
}

function percentile(of: number[], share: number): number {
  const sorted = [...of].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}

export interface TestRun {
  /** How long it ran, and how long it was meant to. */
  minutes: number;
  planned: number;
  /** Frame times in ms, while she speaks and while she does not. */
  speaking: number[];
  idle: number[];
  /** Seconds from the words to the first sound, for each line. */
  starts: number[];
  /** Ms the graphics queue was behind, asked once a second. Frame times cannot show this. */
  lags: number[];
  lines: number;
  /** Lines that were not heard, or not to the end. */
  unheard: number;
  /** Times a sentence was not ready when the one before it ended, and the longest silence that made, in ms. */
  underruns: number;
  longestGapMs: number;
  /** Seconds of sound, breaths included, and the seconds spent making it. */
  soundS: number;
  madeS: number;
}

/**
 * What the plan asks of an iPhone SE; the last two are ours: the plan has no late sentence at
 * all, but on an SE that costs a longer wait before the first word; and a mouth that keeps up.
 */
const PASS = { fps: 58, slowShare: 0.02, startSeconds: 1, gapMs: 500, lagMs: 100 };

export function report(run: TestRun): string {
  const speaking = frameStats(run.speaking);
  const idle = frameStats(run.idle);
  const start = Math.max(0, ...run.starts);
  const lag = Math.max(0, ...run.lags);
  const line = (ok: boolean, text: string) => `${ok ? 'PASS' : 'FAIL'}  ${text}`;
  const frames = (s: FrameStats) => `${s.fps.toFixed(1)} fps, p95 ${s.p95.toFixed(1)} ms, slow ${(s.slowShare * 100).toFixed(1)}%`;
  return [
    line(run.minutes >= run.planned, `ran ${run.minutes.toFixed(1)} of ${run.planned} min`),
    line(speaking.fps >= PASS.fps && speaking.slowShare < PASS.slowShare, `speaking: ${frames(speaking)}`),
    `      idle: ${frames(idle)}`,
    line(
      run.starts.length > 0 && start <= PASS.startSeconds,
      `speech starts: slowest ${start.toFixed(2)} s, middle ${percentile(run.starts, 0.5).toFixed(2)} s`,
    ),
    line(run.longestGapMs <= PASS.gapMs, `late sentences: ${run.underruns}, longest silence ${(run.longestGapMs / 1000).toFixed(2)} s`),
    `      speech made at ${(run.madeS ? run.soundS / run.madeS : 0).toFixed(2)}x`,
    line(run.lines > 0 && run.unheard === 0, `lines: ${run.lines}, not heard: ${run.unheard}`),
    line(lag <= PASS.lagMs, `picture behind: at most ${Math.round(lag)} ms, middle ${Math.round(percentile(run.lags, 0.5))} ms`),
  ].join('\n');
}

/** How long she took to answer, from letting go of the button to her first sound; for the bench. */
const TIMES = 20;
let times: number[] = [];

export const talkTimes = {
  add: (ms: number) => void (times = [...times, ms].slice(-TIMES)),
  report: (): string | null => {
    if (!times.length) return null;
    const s = (ms: number, digits: number) => (ms / 1000).toFixed(digits);
    return `letting go to first sound: middle ${s(percentile(times, 0.5), 2)} s, slowest ${s(Math.max(...times), 2)} s\nlast ${times.length}: ${times.map((t) => s(t, 1)).join(' ')}`;
  },
};
