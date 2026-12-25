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
  /** Times the sound ran out in the middle of a line. */
  underruns: number;
}

/** What the plan asks of an iPhone SE; the last is ours, for a mouth that keeps up with the sound. */
const PASS = { fps: 58, slowShare: 0.02, startSeconds: 1, lagMs: 100 };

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
    line(run.underruns === 0, `sound ran dry: ${run.underruns}`),
    line(run.lines > 0 && run.unheard === 0, `lines: ${run.lines}, not heard: ${run.unheard}`),
    line(lag <= PASS.lagMs, `picture behind: at most ${Math.round(lag)} ms, middle ${Math.round(percentile(run.lags, 0.5))} ms`),
  ].join('\n');
}

export interface Compared {
  label: string;
  /** Per line: time spent making it, how long it lasts, time to the first sound, times it ran dry. */
  lines: { madeMs: number; soundS: number; startS: number; underruns: number }[];
}

/** Speech must be made faster than it plays (over 1x), or it runs dry. */
export function comparison(rows: Compared[]): string {
  const sum = (of: number[]) => of.reduce((a, b) => a + b, 0);
  return rows
    .map(({ label, lines }) => {
      if (!lines.length) return `${label}: nothing heard`;
      const speed = (sum(lines.map((l) => l.soundS)) * 1000) / sum(lines.map((l) => l.madeMs));
      const slowest = Math.min(...lines.map((l) => (l.soundS * 1000) / l.madeMs));
      const starts = sum(lines.map((l) => l.startS)) / lines.length;
      return `${label}: made at ${speed.toFixed(2)}x, slowest line ${slowest.toFixed(2)}x, starts in ${starts.toFixed(2)} s, ran dry ${sum(lines.map((l) => l.underruns))} times in ${lines.length} line${lines.length === 1 ? '' : 's'}`;
    })
    .join('\n');
}
