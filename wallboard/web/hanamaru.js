// Hanamaru celebration (ASC-166): when a girl ticks her hanamaru homework done
// on the board, a teacher's 花丸 is drawn over the whole screen, stroke by
// stroke (the spiral, then the petals round it), lands with a wobble and a
// burst of petals, and a happy little jingle plays along.
//
// Pure: which chore counts, the artwork, the markup and the jingle's notes.
// app.js owns the overlay element, the timer and the Audio element. Silk
// budget as for every party: transforms, opacity and stroke-dashoffset only,
// no blur, ≤ 40 elements, all removed when it ends.

import { RATE, render } from './chime.js';
import { amp } from './sounds.js';

/** How long the whole thing is up, ms (the CSS timeline in styles.css `.hm-*` ends inside it). */
export const HANAMARU_MS = 4800;
/** How loud the jingle plays, on the alarm sheet's scale: the default first warning's level. */
export const HANAMARU_LEVEL = 55;

// Same rule as server/week.ts isHanamaru: the homework is found by title (either script) or icon.
const HANAMARU = /hanamaru|はなまる|花丸/i;
export const isHanamaru = (c) => !!c && (HANAMARU.test(c.title ?? '') || (c.icon != null && HANAMARU.test(c.icon)));

// ---- artwork -------------------------------------------------------------------
//
// A 300 × 300 box, centred on 150. The petals are one looping line round a
// circle (a point riding a small circle while that rides round the big one), so
// it draws in one continuous stroke the way a teacher's pen goes round; eight
// loops. The spiral is Archimedean, from the centre out, about 2¼ turns.

const C = 150;
const f1 = (n) => n.toFixed(1);

function petalsPath(R = 104, a = 40, n = 8, steps = 480) {
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI - Math.PI / 2;     // start at the top
    const u = n * (t + Math.PI / 2);
    const re = R + a * Math.cos(u), im = a * Math.sin(u);
    const x = C + re * Math.cos(t) - im * Math.sin(t);
    const y = C + re * Math.sin(t) + im * Math.cos(t);
    d += `${i ? 'L' : 'M'}${f1(x)} ${f1(y)}`;
  }
  return d;
}

function spiralPath(turns = 2.25, step = 3.7, steps = 160) {
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const th = (i / steps) * turns * 2 * Math.PI;
    const r = 3 + th * step;
    d += `${i ? 'L' : 'M'}${f1(C + r * Math.cos(th))} ${f1(C + r * Math.sin(th))}`;
  }
  return d;
}

export const PETALS = petalsPath();
export const SPIRAL = spiralPath();

/** The stamp itself. `pathLength="1"` lets the CSS draw each stroke with a 1 → 0 dash offset. */
export const stampSvg = (size = 440) =>
  `<svg class="hm-stamp" width="${size}" height="${size}" viewBox="0 0 300 300" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path class="hm-spiral" pathLength="1" d="${SPIRAL}"/><path class="hm-petals" pathLength="1" d="${PETALS}"/></svg>`;

// Petals and sparkles that burst out of the stamp as it lands: positions on a
// ring, alternating near and far, so it reads as a flower opening, not noise.
const BURST_COLOURS = ['#e0303f', '#f5b3c8', '#f2c27a', '#8fd3c8', '#c9b6f5', '#f5b3c8'];
export const BURST = Array.from({ length: 16 }, (_, i) => {
  const ang = (i / 16) * 2 * Math.PI + 0.2;
  const far = i % 2 ? 330 : 270;
  const round = i % 3 !== 0;
  const w = round ? 18 : 14, h = round ? 18 : 26;
  return `--dx:${Math.round(Math.cos(ang) * far)}px;--dy:${Math.round(Math.sin(ang) * far)}px;--r:${(i % 2 ? 1 : -1) * (160 + i * 23)}deg;` +
    `width:${w}px;height:${h}px;border-radius:${round ? '50%' : '50% 50% 50% 0'};background:${BURST_COLOURS[i % BURST_COLOURS.length]};animation-delay:${2000 + (i % 4) * 40}ms`;
});

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The overlay's contents for `name` (who finished). */
export function hanamaruHtml(name) {
  const who = name ? `${esc(name)} · homework done!` : 'Homework done!';
  return `<div class="hm-card">${stampSvg()}<span class="hm-burst">${BURST.map((st) => `<span class="hm-bit" style="${st}"></span>`).join('')}</span>` +
    `<span class="hm-word" lang="ja">はなまる!</span><span class="hm-who">${who}</span></div>`;
}

// ---- the jingle ----------------------------------------------------------------
//
// Timed to the drawing: a pop as the card lands, a rising whistle while the
// spiral goes round, one music-box note per petal (bouncing up C major), a
// twinkle, then "ta-da" ending on a long high C as the stamp lands.

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const bell = (m, ms, gap = 5, more = {}) => ({ shape: 'bell', freq: hz(m), ms, gap, gain: 0.34, decay: 3, ...more });

export const JINGLE = [
  { shape: 'sine', freq: 300, toFreq: 900, ms: 110, gap: 240, gain: 0.4 },                       // pop (0 – 0.35 s)
  { shape: 'sine', freq: 560, toFreq: 1680, ms: 520, gap: 80, gain: 0.26, vib: [9, 0.025] },     // the spiral (0.35 – 0.95 s)
  ...[72, 76, 79, 76, 79, 84, 79, 84].map((m) => bell(m, 120)),                                   // a note per petal (0.95 – 1.95 s)
  ...[2600, 3000, 3400].map((f) => ({ shape: 'sine', freq: f, toFreq: f * 1.25, ms: 45, gap: 15, gain: 0.18 })),   // twinkle
  bell(88, 130, 15), bell(91, 130, 15), bell(96, 1000, 0, { decay: 4, vib: [6, 0.004] }),        // ta-da!
];

/** The jingle as PCM, normalised then set to `level` like an alarm (but played once, never driven). */
export function renderJingle(level = HANAMARU_LEVEL, rate = RATE) {
  const pcm = render(JINGLE, rate);
  let peak = 0;
  for (const s of pcm) peak = Math.max(peak, Math.abs(s));
  const k = peak ? amp(level) / peak : 0;
  return pcm.map((s) => s * k);
}
