// Countdown sounds (ASC-32; two stages since ASC-167): a gentle warning 15
// minutes before every timed thing on the board, and the alarm at its start.
//
// Generated, not recorded, like the desk's wake earcons (src/speech/earcon.ts):
// no asset, no loader, nothing for Silk to fetch or decode. Pure PCM maths plus
// the policy for when each cue plays, so both are testable under node; app.js
// only owns the Audio element and the clock.

export const RATE = 22050;
export const WARN_MIN = 15;          // the warning fires this many minutes before the start
export const LATE_MIN = 3;           // an alarm still rings this many minutes after it (a missed tick, a late wake)

/**
 * A cue is a list of notes played back to back. `shape` picks the voice:
 *  - `blip`: raised cosine over the whole note (zero at both ends, so no click),
 *    with a touch of 2nd and 3rd harmonic for a buzzy little-robot voice.
 *  - `bell`: 4 ms attack, exponential decay, pure-ish tone with a soft octave
 *    partial — a music-box ding. The tail is faded to zero at the end.
 *  - `sine`: a plain tone, flat with 8 ms in and out — chirps and whistles.
 *  - `square`: odd harmonics (only those under Nyquist), flat — robot alarms.
 *  - `gong`: inharmonic bell partials, the high ones dying first — real
 *    metal bells (school, temple, bicycle, door).
 * Any note may also take `decay` (how fast bell/gong die: higher is shorter),
 * `vib: [Hz, depth]` (pitch wobble, depth a fraction of the pitch) and
 * `trem` (Hz of amplitude flutter: an alarm-clock bell's hammer).
 * `toFreq` glides the pitch across the note; `gap` is silence after it.
 * Every voice starts at zero and is faded to zero at the end, so nothing clicks.
 */

/** "Beep boop… bip!": the timer is on. */
export const ANNOUNCE = [
  { freq: 988, ms: 90, gap: 40, gain: 0.32, shape: 'blip' },                 // beep
  { freq: 587, toFreq: 440, ms: 150, gap: 70, gain: 0.34, shape: 'blip' },   // boop
  { freq: 784, toFreq: 1568, ms: 110, gap: 0, gain: 0.3, shape: 'blip' },    // bip! (rising: a question, a perk-up)
];

const ding = (freq, ms = 260) => ({ freq, ms, gap: 30, gain: 0.34, shape: 'bell' });
/** Twice up a C-major arpeggio, then a held high C: five minutes to go. */
export const ALARM = [
  ding(1047), ding(1319), ding(1568), { ...ding(2093, 220), gap: 180 },
  ding(1047), ding(1319), ding(1568), { ...ding(2093, 700), gap: 0 },
];

/**
 * Render a cue as mono PCM in [-1, 1]. Phase is accumulated rather than
 * computed from absolute time, so a pitch glide doesn't buzz.
 */
export function render(cue, rate = RATE) {
  const samples = (ms) => Math.round((ms / 1000) * rate);
  const total = cue.reduce((n, c) => n + samples(c.ms) + samples(c.gap ?? 0), 0);
  const pcm = new Float32Array(total);
  const nyq = rate / 2 * 0.9;
  let at = 0;
  for (const c of cue) {
    const len = samples(c.ms);
    const to = c.toFreq ?? c.freq;
    const attack = Math.round(0.004 * rate);
    const fade = Math.round(0.02 * rate);
    const edge = Math.round(0.008 * rate);
    const [vibHz, vibDepth] = c.vib ?? [0, 0];
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const p = len > 1 ? i / (len - 1) : 0;
      const t = i / rate;
      let f = c.freq + (to - c.freq) * p;
      if (vibHz) f *= 1 + vibDepth * Math.sin(2 * Math.PI * vibHz * t);
      const tail = Math.min(1, (len - 1 - i) / fade);
      let s, env;
      switch (c.shape) {
        case 'bell':
          s = Math.sin(phase) * 0.8 + Math.sin(2 * phase) * 0.2;
          env = Math.min(1, i / attack) * Math.exp(-(c.decay ?? 5) * t / (c.ms / 1000)) * tail;
          break;
        case 'sine':
          s = Math.sin(phase);
          env = Math.min(1, i / edge, (len - 1 - i) / edge);
          break;
        case 'square': {
          s = 0;
          let norm = 0;
          for (let k = 1; k <= 7; k += 2) if (k * f < nyq) { s += Math.sin(k * phase) / k; norm += 1 / k; }
          s /= norm || 1;
          env = Math.min(1, i / edge, (len - 1 - i) / edge);
          break;
        }
        case 'gong': {
          // Partials of a struck bell (hum, prime, tierce, quint, nominal-ish),
          // each decaying faster the higher it is.
          const d = (c.decay ?? 3) / (c.ms / 1000);
          s = 0;
          for (const [r, a] of GONG) if (r * f < nyq) s += a * Math.sin(r * phase) * Math.exp(-d * r ** 0.5 * t);
          env = Math.min(1, i / attack) * tail;
          break;
        }
        default:
          s = (Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.15 * Math.sin(3 * phase)) / 1.45;
          env = 0.5 * (1 - Math.cos(2 * Math.PI * p));
      }
      if (c.trem) env *= 0.55 + 0.45 * Math.sin(2 * Math.PI * c.trem * t);
      pcm[at + i] = s * env * c.gain;
      phase += (2 * Math.PI * f) / rate;
    }
    at += len + samples(c.gap ?? 0);
  }
  return pcm;
}

const GONG = [[1, 0.42], [2, 0.25], [2.76, 0.17], [5.4, 0.1], [8.93, 0.06]];   // sums to 1, so a gong never peaks over its gain

/** 16-bit mono WAV bytes for `pcm`. */
export function wav(pcm, rate = RATE) {
  const n = pcm.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), true);
  return buf;
}

/**
 * Which cue to play now, if any (ASC-167). `items` are today's timed things,
 * `{key, start}` with `start` in minutes of the day, `t` is now in minutes of the
 * day, and `played` the cues already played today (`"<key>:warning"`,
 * `"<key>:alarm"`). Returns `{cue, items, mark}`: the cue to play (or null), the
 * items it is for (all starting the same minute, so they share one alarm), and
 * every entry to add to the set.
 *
 * - WARN_MIN or less to go (or the item's own `warn`, ASC-168; null is no
 *   warning): the warning, once. A thing added (or a board woken) inside the
 *   window still gets its warning, late.
 * - `alarm: false` on an item switches its alarm at the start off (ASC-168).
 * - At the start, and up to LATE_MIN after it: the alarm, once. It marks the
 *   warning too, so a warning can never follow its own alarm.
 * - An alarm beats a warning; between two of a kind, the sooner start wins. The
 *   one not played this minute is not marked, so it plays on the next check.
 * Played-ness is per item key (id and start), so a moved event rings again.
 */
export function cueFor(items, t, played) {
  let best = null;
  for (const it of items ?? []) {
    const mins = it.start - t;
    const warn = it.warn === undefined ? WARN_MIN : it.warn;
    const cue = mins <= 0 && mins > -LATE_MIN ? (it.alarm === false ? null : 'alarm') : warn != null && mins > 0 && mins <= warn ? 'warning' : null;
    if (!cue || played.has(`${it.key}:${cue}`)) continue;
    if (!best || (cue === 'alarm' && best.cue !== 'alarm') || (cue === best.cue && it.start < best.start)) best = { cue, start: it.start };
  }
  if (!best) return { cue: null, items: [], mark: [] };
  const hit = items.filter((it) => it.start === best.start && !played.has(`${it.key}:${best.cue}`));
  const mark = hit.flatMap((it) => (best.cue === 'alarm' ? [`${it.key}:warning`, `${it.key}:alarm`] : [`${it.key}:warning`]));
  return { cue: best.cue, items: hit, mark };
}
