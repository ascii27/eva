// What the Santa tracker looks like (CLAUDE.md "Santa tracker"): the strip tile,
// the workshop, the world map, and the same map at night. Strings out; the one
// function that touches the page, updateScene, only moves and rewords what
// sceneHtml or nightHtml drew, so animations are never cut short. The colours
// are the board's particle palette (holiday.js `C`) on the dark theme's tokens.

import { C, SLEIGH, sleighSvg } from './holiday.js';
import { icon } from './icons.js';
import { JAPAN, LAND } from './worldmap.js';
import { MAP_H, MAP_W, POLE, STOPS, checklist, mapXY, trail, words } from './santa.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Santa's face, for the tile's disc. */
const FACE = `<svg width="80" height="80" viewBox="0 0 48 48" aria-hidden="true">`
  + `<circle cx="24" cy="25" r="11" fill="${C.pink}"/>`
  + `<path d="M12 25c0 13 6 19 12 19s12-6 12-19c-3 4-7 5-12 5s-9-1-12-5z" fill="${C.cream}" stroke="${C.edge}" stroke-width=".8"/>`
  + `<path d="M12 18C14 6 28 1 41 13l-4 1-1 5z" fill="${C.wine}"/><circle cx="41" cy="15" r="3.6" fill="${C.cream}" stroke="${C.edge}" stroke-width=".8"/>`
  + `<rect x="10" y="16" width="28" height="6" rx="3" fill="${C.cream}" stroke="${C.edge}" stroke-width=".8"/>`
  + `<circle cx="20" cy="26" r="1.5" fill="${C.ink}"/><circle cx="28" cy="26" r="1.5" fill="${C.ink}"/><circle cx="24" cy="29.5" r="2.2" fill="${C.wine}"/></svg>`;

/** The strip tile that stands in for the countdown. */
export function tileHtml(w) {
  return `<div class="strip-card sd-count sd-santa wb-event" data-action="santa" role="button" aria-label="${esc(`${w.eyebrow} ${w.title}. ${w.sub}`)}. Tap to follow Santa.">
    <span class="sd-disc">${FACE}</span><span class="wb-fit"><span class="sd-head">${esc(w.eyebrow)}</span><span class="sd-date${w.title.length > 10 ? ' long' : ''}">${esc(w.title)}</span><span class="sd-sleeps">${esc(w.sub)}</span></span></div>`;
}

// ---- the workshop -----------------------------------------------------------------

/** The same scatter every time: a tiny seeded generator, so nothing moves between redraws. */
function* rand(seed) { let n = seed; for (;;) { n = (n * 16807) % 2147483647; yield n / 2147483647; } }

function stars(count, w, h, seed) {
  const r = rand(seed);
  const n = () => r.next().value;
  return Array.from({ length: count }, () => `<circle cx="${Math.round(n() * w)}" cy="${Math.round(n() * h)}" r="${(1 + n() * 1.8).toFixed(1)}" fill="${C.cream}" opacity="${(0.35 + n() * 0.6).toFixed(2)}"/>`).join('');
}

const gift = (x, y, s, box, ribbon) => `<g transform="translate(${x} ${y})"><rect width="${s}" height="${s * 0.8}" rx="5" fill="${box}"/>`
  + `<path d="M${s / 2} 0v${s * 0.8}M0 ${s * 0.3}h${s}" stroke="${ribbon}" stroke-width="${s * 0.12}"/>`
  + `<path d="M${s / 2} 0c-${s * 0.3}-${s * 0.3}-${s * 0.4} 0 0 0c${s * 0.4} 0 ${s * 0.3}-${s * 0.3} 0 0" fill="none" stroke="${ribbon}" stroke-width="${s * 0.09}"/></g>`;

const pine = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-7" y="-14" width="14" height="24" fill="${C.brown}"/>`
  + `<path d="M0-170L-44-96h22L-60-46h26L-74-8H74L34-46h26L22-96h22z" fill="${C.green}"/><path d="M0-170l-22 37c14 8 30 8 44 0z" fill="${C.cream}"/></g>`;

const S = 3.7;                              // the sleigh's scale here, from its own 240 × 100 drawing
const HOUSE = `<g transform="translate(110 470)">`
  + `<rect x="250" y="-86" width="46" height="110" fill="${C.wine}"/><rect x="242" y="-98" width="62" height="20" rx="8" fill="${C.cream}"/>`
  + `<rect x="20" y="70" width="330" height="270" fill="${C.amber}"/><path d="M20 124h330M20 178h330M20 232h330M20 286h330" stroke="${C.ink}" stroke-width="3" opacity=".25"/>`
  + `<path d="M-20 90L185-60 390 90z" fill="${C.wine}"/><path d="M-36 96L185-66 406 96c-22 22-46 18-58 0-16 22-44 22-58 0-16 22-44 22-58 0-16 22-44 22-58 0-16 22-44 22-58 0-16 22-44 22-58 0-14 18-38 20-58 0z" fill="${C.cream}"/>`
  + `<rect x="54" y="150" width="84" height="84" rx="6" fill="${C.gold}"/><path d="M96 150v84M54 192h84" stroke="${C.ink}" stroke-width="6" opacity=".55"/>`
  + `<rect x="230" y="150" width="84" height="84" rx="6" fill="${C.gold}"/><path d="M272 150v84M230 192h84" stroke="${C.ink}" stroke-width="6" opacity=".55"/>`
  + `<path d="M148 340V236a36 36 0 0 1 72 0v104z" fill="${C.green}"/><circle cx="208" cy="282" r="5" fill="${C.gold}"/>`
  + `<circle cx="184" cy="232" r="19" fill="none" stroke="${C.mint}" stroke-width="8"/><circle cx="184" cy="251" r="5" fill="${C.wine}"/></g>`;

function workshop() {
  return `<svg class="sw-scene" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMax slice" aria-hidden="true">`
    + `<defs><linearGradient id="sw-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#07122b"/><stop offset="1" stop-color="${C.blue}"/></linearGradient></defs>`
    + `<rect width="1920" height="1080" fill="url(#sw-sky)"/>${stars(90, 1920, 560, 41)}`
    + `<path d="M0 700C300 580 620 640 900 690s700-90 1020-10v400H0z" fill="${C.lavender}" opacity=".55"/>`
    + pine(560, 742, 0.9) + pine(690, 726, 0.65) + pine(1000, 716, 0.5) + HOUSE
    + `<path d="M0 800c420-46 900 30 1300 6s500-30 620-20v294H0z" fill="${C.cream}"/>`
    + `<ellipse cx="850" cy="952" rx="450" ry="22" fill="${C.lavender}" opacity=".45"/>`
    + `<g transform="translate(400 610) scale(${S})">${SLEIGH.reins}<g class="sw-deer">${SLEIGH.deer}</g>`
    + `<g class="sw-sack">${SLEIGH.sack}</g>${SLEIGH.body}</g>`
    // Santa on the snow, handing presents up
    + `<g class="sw-santa"><g transform="translate(120 690) scale(${S * 0.9})"><path d="M82 56v14M98 56v14" stroke="${C.ink}" stroke-width="8" stroke-linecap="round"/>`
    + `${SLEIGH.santa}<path d="M75 46h31" stroke="${C.ink}" stroke-width="4"/><path d="M101 42l13-9" stroke="${C.wine}" stroke-width="7" stroke-linecap="round"/><circle cx="116" cy="32" r="4" fill="${C.cream}"/></g></g>`
    + gift(196, 900, 88, C.green, C.gold) + gift(262, 940, 70, C.violet, C.pink) + gift(150, 950, 62, C.gold, C.wine) + gift(1000, 960, 60, C.blue, C.cream) + gift(1076, 944, 78, C.wine, C.gold)
    + `</svg>`;
}

const FLY = [[C.green, C.gold], [C.violet, C.pink], [C.gold, C.wine], [C.blue, C.cream]];
const flying = (i, cls) => `<span class="sw-gift ${cls}" style="animation-delay:${cls === 'loop' ? i * 1.5 : 0}s"><svg width="64" height="70" viewBox="-2 -18 68 72" aria-hidden="true">${gift(0, 0, 64, ...FLY[i % FLY.length])}</svg></span>`;

function snow(count) {
  const r = rand(7);
  const n = () => r.next().value;
  return Array.from({ length: count }, () => { const s = 6 + Math.round(n() * 9); const d = 9 + n() * 9; return `<span class="sw-flake" style="left:${(n() * 100).toFixed(1)}%;width:${s}px;height:${s}px;animation-duration:${d.toFixed(1)}s;animation-delay:-${(n() * d).toFixed(1)}s"></span>`; }).join('');
}

// ---- the map ----------------------------------------------------------------------

const pc = (p) => { const { x, y } = mapXY(p); return `left:${(x / MAP_W * 100).toFixed(3)}%;top:${(y / MAP_H * 100).toFixed(3)}%`; };
const TOKYO = STOPS.find((s) => s.city === 'Tokyo');

/** `id` keeps the two maps' SVG ids apart. */
function mapHtml(id) {
  const dots = STOPS.map((s) => { const { x, y } = mapXY(s); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r=".9"/>`; }).join('');
  return `<div class="sm-map"><svg viewBox="0 0 ${MAP_W} ${MAP_H}" aria-hidden="true">`
    + `<defs><path id="${id}-land" d="${LAND}"/></defs><g class="sm-land"><use href="#${id}-land"/><use href="#${id}-land" x="360"/></g>`
    + `<path class="sm-japan" d="${JAPAN}"/><g class="sm-dots">${dots}</g></svg>`
    // On its own layer, so a moving sleigh never repaints the land.
    + `<svg class="sm-trail" viewBox="0 0 ${MAP_W} ${MAP_H}" aria-hidden="true"><path d=""/></svg>`
    + `<span class="sm-home" style="${pc(TOKYO)}">Home</span>`
    + `<span class="sm-pole" style="${pc(POLE)}">North Pole</span>`
    + `<span class="sm-santa"><span class="sm-turn">${sleighSvg(228, 95)}</span></span></div>`;
}

export const nightHtml = () => mapHtml('sn');

/** The full screen: the workshop while he packs, the map once he's off. */
export function sceneHtml(s) {
  const x = `<button type="button" class="round-btn santa-x" data-action="santa-close" aria-label="Close">${icon('close', 32, 2)}</button>`;
  if (s.phase === 'packing') {
    return `<div class="sw" data-action="santa-gift">${workshop()}<div class="sw-stage">${FLY.map((_, i) => flying(i, 'loop')).join('')}<div class="sw-tossed"></div></div>${snow(26)}
      <h1 class="santa-title">Santa is packing the sleigh</h1>
      <div class="sw-card"><div class="sw-pct"><span data-s="pct"></span><span class="u">loaded</span></div><div class="sw-bar"><span></span></div>
      <div class="sw-list"></div><div class="sw-off"><span class="k">Take-off in</span><span class="v" data-s="takeoff"></span></div></div></div>${x}`;
  }
  const cell = (k, key, cls = '') => `<div class="sm-cell ${cls}"><span class="k">${k}</span><span class="v" data-s="${key}"></span></div>`;
  return `<div class="sm">${mapHtml('sm')}<h1 class="santa-title">Where is Santa?</h1>
    <div class="sm-bar">${cell('Now', 'now')}<div class="sm-cell"><span class="k" data-s="nextKey"></span><span class="v" data-s="next"></span></div>${cell('Our house', 'japan', 'home')}${cell('Gifts delivered', 'gifts')}</div></div>${x}`;
}

const set = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
const COMMAS = new Intl.NumberFormat('en-US');

/** Move and reword a drawn scene for this second. */
export function updateScene(root, s, ms) {
  const w = words(s, ms);
  const text = s.phase === 'packing' ? { pct: `${s.pct}%`, takeoff: w.takeoff }
    : { now: w.now, nextKey: w.nextKey, next: w.next, japan: w.japan, gifts: COMMAS.format(s.gifts) };
  for (const el of root.querySelectorAll('[data-s]')) set(el, text[el.dataset.s] ?? '');

  if (s.phase === 'packing') {
    root.style.setProperty('--pct', String(s.pct / 100));
    const list = root.querySelector('.sw-list');
    const html = checklist(ms).map((c) => `<div class="sw-item${c.done ? ' done' : ''}"><span class="b">${c.done ? icon('check', 24, 3.2) : ''}</span>${esc(c.label)}</div>`).join('');
    if (list && list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; }
    return;
  }
  const santa = root.querySelector('.sm-santa');
  if (!santa) return;
  santa.style.cssText = pc(s);
  santa.classList.toggle('west', s.west);
  santa.classList.toggle('here', s.phase === 'home' || s.here != null);
  const d = trail(s);
  const line = root.querySelector('.sm-trail path');
  if (line.getAttribute('d') !== d) line.setAttribute('d', d);
  if (root.dataset.visited !== String(s.visited)) {
    root.dataset.visited = String(s.visited);
    root.querySelectorAll('.sm-dots circle').forEach((c, i) => c.classList.toggle('on', i < s.visited));
  }
}

/** A tap on the workshop: one more present into the sack, and a "Ho ho ho!". */
let tossed = 0;
export function tossGift(root) {
  const el = root.querySelector('.sw-tossed');
  if (!el) return;
  el.innerHTML = `${flying(tossed++, 'once')}<span class="sw-ho">Ho ho ho!</span>`;
}
