// What New Year looks like (CLAUDE.md "New Year"): the strip tile, and the full
// screen's three tabs: Ikejiri Inari shrine with the countdown (ring the year-end
// bell 108 times; hatsumōde after midnight), midnight's trip around the world,
// and everyone's omikuji. Plus the last minute and the party at midnight.
// Strings out; updateScene, the one function that touches the page, only
// rewords and moves what sceneHtml drew, so animations are never cut short.
// The colours are the board's particle palette (holiday.js `C`) on the Santa
// tracker's night blue; the torii is the hanamaru stamp's red.

import { C } from './holiday.js';
import { icon } from './icons.js';
import { JAPAN, LAND } from './worldmap.js';
import { MAP_H, MAP_W, STOPS, mapXY } from './santa.js';
import { BELLS, bigCount, eto, fortune, secondsLeft, worldAt, worldWords } from './newyear.js';
import { ORDER, person } from './household.js';

const RED = '#d8283a';            // hanamaru.js: teacher's-pen red, here a torii's vermilion
const NIGHT = '#07122b';          // the Santa tracker's sky
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SIGN_KANJI = { Rat: '子', Ox: '丑', Tiger: '寅', Rabbit: '卯', Dragon: '辰', Snake: '巳', Horse: '午', Sheep: '未', Monkey: '申', Rooster: '酉', Dog: '戌', Boar: '亥' };

// ---- the sheep ---------------------------------------------------------------------

/** The sheep's face, for the tile's disc (48 grid). */
const SHEEP_FACE = `<svg width="80" height="80" viewBox="0 0 48 48" aria-hidden="true">`
  + [[14, 15], [24, 11], [34, 15], [11, 24], [37, 24]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7.5" fill="${C.cream}" stroke="${C.edge}" stroke-width=".8"/>`).join('')
  + `<path d="M13 22c-5-1-8 1-9 4 3 1 7 0 9-2zM35 22c5-1 8 1 9 4-3 1-7 0-9-2z" fill="${C.brown}"/>`
  + `<ellipse cx="24" cy="28" rx="10" ry="12" fill="${C.brown}"/>`
  + [[18, 18], [24, 16], [30, 18]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="${C.cream}"/>`).join('')
  + `<circle cx="20" cy="27" r="1.8" fill="${C.cream}"/><circle cx="28" cy="27" r="1.8" fill="${C.cream}"/>`
  + `<circle cx="20.3" cy="27.3" r=".9" fill="${C.ink}"/><circle cx="28.3" cy="27.3" r=".9" fill="${C.ink}"/>`
  + `<path d="M21 34c1.6 1.6 4.4 1.6 6 0" stroke="${C.pink}" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;

/** The sheep standing, in a red New Year scarf, on a 200 × 160 box (feet on y = 150). */
const SHEEP = `<g class="ny-sheep">`
  + `<path d="M62 118v32M84 120v30M128 120v30M148 118v32" stroke="${C.ink}" stroke-width="9" stroke-linecap="round"/>`
  + [[60, 92, 26], [84, 76, 28], [112, 74, 28], [138, 86, 26], [148, 108, 22], [118, 110, 26], [86, 112, 26], [58, 112, 22]]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${C.cream}" stroke="${C.edge}" stroke-width="1.5"/>`).join('')
  + `<path d="M150 70c-8-2-14 2-15 8 5 2 12 0 15-4z" fill="${C.brown}"/>`
  + `<ellipse cx="166" cy="78" rx="18" ry="22" fill="${C.brown}"/>`
  + `<path d="M178 64c8-4 16-2 18 4-6 4-13 3-18 0z" fill="${C.brown}"/>`
  + `<circle cx="160" cy="58" r="9" fill="${C.cream}"/><circle cx="172" cy="56" r="9" fill="${C.cream}"/>`
  + `<circle cx="171" cy="76" r="3" fill="${C.cream}"/><circle cx="172" cy="76.5" r="1.6" fill="${C.ink}"/>`
  + `<path d="M168 89c3 2 7 2 9-1" stroke="${C.pink}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
  + `<path d="M146 92c8 8 22 10 34 4l2 9c-12 6-28 4-38-5z" fill="${RED}"/><path d="M152 100l-6 22 9-2 4-18z" fill="${RED}"/>`
  + `</g>`;

/** The strip tile that stands in for the countdown. */
export function tileHtml(w) {
  return `<div class="strip-card sd-count sd-santa sd-ny wb-event" data-action="ny" role="button" aria-label="${esc(`${w.eyebrow} ${w.title}. ${w.sub}`)}. Tap for New Year at the shrine.">
    <span class="sd-disc">${SHEEP_FACE}</span><span class="wb-fit"><span class="sd-head">${esc(w.eyebrow)}</span><span class="sd-date${w.title.length > 10 ? ' long' : ''}">${esc(w.title)}</span><span class="sd-sleeps">${esc(w.sub)}</span></span></div>`;
}

// ---- the shrine --------------------------------------------------------------------

function* rand(seed) { let n = seed; for (;;) { n = (n * 16807) % 2147483647; yield n / 2147483647; } }
function stars(count, w, h, seed) {
  const r = rand(seed);
  const n = () => r.next().value;
  return Array.from({ length: count }, () => `<circle cx="${Math.round(n() * w)}" cy="${Math.round(n() * h)}" r="${(1 + n() * 1.8).toFixed(1)}" fill="${C.cream}" opacity="${(0.35 + n() * 0.6).toFixed(2)}"/>`).join('');
}

const SKIES = {
  night: [[0, NIGHT], [1, C.blue]],
  sunrise: [[0, C.blue], [0.55, C.pink], [1, C.gold]],
  day: [[0, C.blue], [1, C.mint]],
};

const pine = (x, y, s, fill) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-8" y="-20" width="16" height="30" fill="${C.brown}"/>`
  + `<path d="M0-200C-30-170-90-160-110-120c30 0 50-6 70-14-20 30-60 50-90 70 50 4 90-8 120-30 30 22 70 34 120 30-30-20-70-40-90-70 20 8 40 14 70 14C90-160 30-170 0-200z" fill="${fill}"/></g>`;

const lantern = (x, lit) => `<g transform="translate(${x} 0)">`
  + (lit ? `<ellipse cx="0" cy="700" rx="70" ry="70" fill="${C.gold}" opacity=".22"/>` : '')
  + `<rect x="-34" y="850" width="68" height="30" fill="${C.edge}"/><rect x="-12" y="760" width="24" height="92" fill="${C.edge}"/>`
  + `<rect x="-30" y="744" width="60" height="18" fill="${C.edge}"/><rect x="-24" y="676" width="48" height="68" fill="${C.gold}"/>`
  + `<path d="M-12 690h24M-12 710h24M-12 730h24" stroke="${C.amber}" stroke-width="3" opacity=".5"/>`
  + `<path d="M-48 680L0 640l48 40z" fill="${C.brown}"/><circle cx="0" cy="634" r="8" fill="${C.brown}"/></g>`;

/** An Inari fox (kitsune) on its plinth, facing `dir` (1 right, -1 left). */
const fox = (x, dir) => `<g transform="translate(${x} 0)">`
  + `<rect x="-58" y="800" width="116" height="80" fill="${C.edge}"/><rect x="-66" y="788" width="132" height="16" fill="${C.cream}" opacity=".85"/>`
  + `<g transform="scale(${dir} 1)">`
  + `<path d="M-30 788c-4-50 6-90 24-112l26 6c6 30 14 70 10 106z" fill="${C.cream}"/>`
  + `<path d="M28 788c34-6 46-40 30-74-6 24-18 40-38 50z" fill="${C.cream}"/>`
  + `<path d="M-14 690c-10-20-6-44 10-58l6-24 10 20 14-16 2 26c12 14 18 34 10 52z" fill="${C.cream}"/>`
  + `<path d="M28 662l26 6-24 10z" fill="${C.cream}"/>`
  + `<path d="M-8 694c10 10 28 10 40 0l2 14c-14 10-32 10-44 0z" fill="${RED}"/>`
  + `<circle cx="16" cy="652" r="3" fill="${C.ink}"/></g></g>`;

function shrineSvg(sky) {
  const grad = SKIES[sky].map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
  const ground = sky === 'night' ? '#0b1a3a' : C.green;
  return `<svg class="ny-scene" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMax slice" aria-hidden="true">`
    + `<defs><linearGradient id="ny-sky" x1="0" y1="0" x2="0" y2="1">${grad}</linearGradient></defs>`
    + `<rect width="1920" height="1080" fill="url(#ny-sky)"/>`
    + (sky === 'night' ? stars(90, 1920, 520, 27) : '')
    + (sky === 'sunrise' ? `<g class="ny-sun"><circle cx="1250" cy="610" r="150" fill="${C.gold}" opacity=".35"/><circle cx="1250" cy="610" r="104" fill="${C.cream}"/></g>` : '')
    + `<path d="M0 690C320 600 640 650 960 640s640-70 960 10v400H0z" fill="${C.lavender}" opacity="${sky === 'night' ? 0.3 : 0.5}"/>`
    + pine(200, 900, 1.6, C.green) + pine(1790, 900, 1.5, C.green) + pine(420, 870, 1, C.green)
    // the hall behind the torii
    + `<rect x="760" y="610" width="400" height="230" fill="${C.brown}"/>`
    + `<path d="M800 640v200M880 640v200M1040 640v200M1120 640v200" stroke="${C.ink}" stroke-width="6" opacity=".4"/>`
    + `<rect x="900" y="660" width="120" height="180" fill="${C.amber}"/><path d="M960 660v180" stroke="${C.ink}" stroke-width="4" opacity=".5"/>`
    + `<path d="M690 630c90-20 160-60 210-110h120c50 50 120 90 210 110z" fill="${C.ink}"/><path d="M690 630c90-20 160-60 210-110h120c50 50 120 90 210 110" stroke="${C.gold}" stroke-width="4" fill="none"/>`
    + `<path d="M930 650h60l-6 30h-48z" fill="${C.gold}"/><path d="M960 680v40" stroke="${RED}" stroke-width="5"/>`
    + `<rect x="0" y="870" width="1920" height="210" fill="${ground}"/>`
    + `<path d="M900 860h120l140 220H760z" fill="${C.edge}" opacity=".55"/>`
    + lantern(600, sky === 'night') + lantern(1320, sky === 'night') + fox(700, 1) + fox(1220, -1)
    // the torii
    + `<g class="ny-torii"><rect x="752" y="400" width="48" height="480" fill="${RED}"/><rect x="1120" y="400" width="48" height="480" fill="${RED}"/>`
    + `<rect x="742" y="856" width="68" height="24" fill="${C.ink}"/><rect x="1110" y="856" width="68" height="24" fill="${C.ink}"/>`
    + `<rect x="700" y="470" width="520" height="34" fill="${RED}"/>`
    + `<path d="M640 392c120 14 520 14 640 0l-12 30c-120 10-496 10-616 0z" fill="${RED}"/>`
    + `<path d="M626 372c130 18 538 18 668 0l-6 24c-128 14-528 14-656 0z" fill="${C.ink}"/>`
    + `<rect x="932" y="410" width="56" height="62" fill="${RED}"/>`
    + `<rect x="916" y="420" width="88" height="110" rx="6" fill="${C.ink}" stroke="${C.gold}" stroke-width="4"/>`
    + `<text x="960" y="470" text-anchor="middle" font-size="40" font-weight="700" fill="${C.gold}">稲</text><text x="960" y="516" text-anchor="middle" font-size="40" font-weight="700" fill="${C.gold}">荷</text></g>`
    // the bell tower: the temple bell rung 108 times on New Year's Eve
    + `<g class="ny-belfry"><path d="M1462 900V520M1678 900V520" stroke="${C.brown}" stroke-width="22"/>`
    + `<path d="M1410 528c70-10 130-40 160-80h20c30 40 90 70 160 80z" fill="${C.ink}"/><path d="M1440 540h280" stroke="${C.brown}" stroke-width="16"/>`
    + `<g class="ny-bell"><path d="M1570 540v20" stroke="${C.ink}" stroke-width="10"/>`
    + `<path d="M1570 556c-40 0-56 26-58 70l-6 96h128l-6-96c-2-44-18-70-58-70z" fill="${C.green}"/>`
    + `<path d="M1512 640h116M1512 676h116" stroke="${C.mint}" stroke-width="4" opacity=".7"/><circle cx="1570" cy="700" r="10" fill="${C.mint}" opacity=".8"/>`
    + `<rect x="1500" y="716" width="140" height="10" rx="4" fill="${C.mint}" opacity=".6"/></g>`
    + `<g class="ny-striker"><path d="M1420 540v100M1460 540v100" stroke="${C.cream}" stroke-width="3" opacity=".7"/><rect x="1372" y="632" width="130" height="26" rx="13" fill="${C.amber}"/></g></g>`
    // the shrine bell's rope, for hatsumōde
    + `<g class="ny-suzu"><path d="M960 560v170" stroke="${RED}" stroke-width="10"/><path d="M948 560v170" stroke="${C.cream}" stroke-width="6"/>`
    + `<circle cx="960" cy="560" r="22" fill="${C.gold}"/></g>`
    + `<g transform="translate(220 690) scale(1.4)">${SHEEP}</g>`
    + `</svg>`;
}

const pops = (n) => `<span class="ny-pop" data-n="${n % 2}">${n % 2 ? 'ゴーン' : 'Gonnn…'}</span>`;

/** `bare` leaves out the title and card: the last minute and the party have the screen to themselves. */
function shrineHtml(n, bare = false) {
  const after = n.phase === 'new' || n.phase === 'party';
  const e = eto(n.year);
  const card = after
    ? `<div class="ny-card"><div class="k">${n.year} · ${e.kanji}</div><div class="ny-big jp">あけまして<br>おめでとう</div>
       <div class="ny-sub">Happy New Year! Year of the ${e.name}.</div>
       <div class="ny-steps"><span class="k">Hatsumōde · 初詣</span><ol><li>Bow twice</li><li>Clap twice</li><li>Make a wish</li><li>Bow once more</li></ol><span class="ny-hint">Tap to ring the shrine bell</span></div></div>`
    : `<div class="ny-card"><div class="k">${n.year} in</div><div class="ny-big" data-n="count"></div>
       <div class="ny-sub">${e.kanji} · Year of the ${e.element} ${e.name}</div>
       <div class="ny-steps"><span class="k">Joya no kane · 除夜の鐘</span><p>108 rings send off the old year’s worries, one each.</p>
       <div class="ny-bells"><span class="ny-bells-n" data-n="bells"></span><span class="ny-meter"><span></span></span></div><span class="ny-hint">Tap to ring the bell</span></div></div>`;
  return `<div class="ny-shrine ${after ? 'is-after' : ''}" data-action="ny-ring" data-sky="${n.sky}">${shrineSvg(n.sky)}<div class="ny-pops"></div>
    ${bare ? '' : `<h1 class="santa-title">Ikejiri Inari Shrine</h1>${card}`}</div>`;
}

// ---- the last minute and the party -------------------------------------------------

/** A firework: dots on two rings, one static drawing that only scales and fades. */
function firework(i) {
  const cols = [C.gold, C.pink, C.cream, C.mint, C.gold, C.lavender];
  const c = cols[i % cols.length];
  const ring = (r, k, s) => Array.from({ length: k }, (_, j) => {
    const a = (j / k) * Math.PI * 2;
    return `<circle cx="${(100 + Math.cos(a) * r).toFixed(1)}" cy="${(100 + Math.sin(a) * r).toFixed(1)}" r="${s}"/>`;
  }).join('');
  const spots = [[16, 18], [74, 12], [42, 30], [88, 34], [8, 44], [60, 8]];
  const [x, y] = spots[i % spots.length];
  return `<span class="ny-fw" style="left:${x}%;top:${y}%;animation-delay:${(i * 0.55).toFixed(2)}s"><svg width="260" height="260" viewBox="0 0 200 200" fill="${c}" aria-hidden="true">${ring(90, 16, 6)}${ring(56, 10, 5)}<circle cx="100" cy="100" r="8"/></svg></span>`;
}

const finalHtml = () => `<div class="ny-final"><span class="k">Happy New Year in</span><span class="ny-sec" data-n="sec"></span></div>`;

function partyHtml(n) {
  const e = eto(n.year);
  return `<div class="ny-party">${Array.from({ length: 6 }, (_, i) => firework(i)).join('')}
    <div class="ny-party-in"><span class="ny-seal"><span>${e.sign}</span></span><span class="ny-year">${n.year}</span>
    <span class="ny-ake">あけましておめでとう!</span><span class="ny-hny">Happy New Year! Year of the ${e.name}</span></div></div>`;
}

// ---- around the world --------------------------------------------------------------

const pc = (p) => { const { x, y } = mapXY(p); return `left:${(x / MAP_W * 100).toFixed(3)}%;top:${(y / MAP_H * 100).toFixed(3)}%`; };
const TOKYO = STOPS.find((s) => s.city === 'Tokyo');
const NYC = STOPS.find((s) => s.city === 'New York');

function worldHtml() {
  const dots = STOPS.map((s) => { const { x, y } = mapXY(s); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.1"/>`; }).join('');
  const cell = (k, key, cls = '') => `<div class="sm-cell ${cls}"><span class="k">${k}</span><span class="v" data-n="${key}"></span></div>`;
  return `<div class="sm ny-world"><div class="sm-map"><svg viewBox="0 0 ${MAP_W} ${MAP_H}" aria-hidden="true">`
    + `<defs><path id="ny-land" d="${LAND}"/></defs><g class="sm-land"><use href="#ny-land"/><use href="#ny-land" x="360"/></g>`
    + `<path class="sm-japan" d="${JAPAN}"/><g class="sm-dots ny-dots">${dots}</g></svg>`
    + `<span class="ny-midnight"><span>Midnight</span></span>`
    + `<span class="ny-next"></span>`
    + `<span class="sm-home" style="${pc(TOKYO)}">Home</span>`
    + `<span class="sm-home ny-us" style="${pc(NYC)}">New York</span></div>`
    + `<h1 class="santa-title">Where is it New Year?</h1>`
    + `<div class="sm-bar">${cell('Already New Year in', 'already')}<div class="sm-cell"><span class="k" data-n="nextKey"></span><span class="v" data-n="next"></span></div>`
    + `${cell('Our house', 'japan', 'home')}${cell('America · New York', 'us')}</div></div>`;
}

// ---- omikuji -----------------------------------------------------------------------

const BOX = `<svg width="150" height="230" viewBox="0 0 150 230" aria-hidden="true">`
  + `<path d="M40 30h70l30 24v160l-30 14H40l-30-14V54z" fill="${C.amber}"/><path d="M40 30h70l30 24H10z" fill="${C.gold}"/>`
  + `<path d="M40 54v172M110 54v172" stroke="${C.ink}" stroke-width="3" opacity=".25"/>`
  + `<rect x="54" y="84" width="42" height="120" rx="4" fill="${C.cream}"/>`
  + `<text x="75" y="118" text-anchor="middle" font-size="28" font-weight="700" fill="${RED}">御</text>`
  + `<text x="75" y="152" text-anchor="middle" font-size="28" font-weight="700" fill="${RED}">神</text>`
  + `<text x="75" y="186" text-anchor="middle" font-size="28" font-weight="700" fill="${RED}">籤</text>`
  + `<circle cx="75" cy="42" r="6" fill="${C.ink}"/></svg>`;

function slip(p, f, year) {
  return `<div class="nf-slip"><div class="nf-no">No. ${f.no} · ${year}</div>`
    + `<div class="nf-rank">${f.rank.kanji}</div><div class="nf-en">${esc(f.rank.en)}</div>`
    + `<div class="nf-head">${esc(f.headline)}</div>`
    + f.lines.map((l) => `<div class="nf-line"><span class="nf-k"><b>${l.jp}</b> ${esc(l.k)}</span><span class="nf-v">${esc(l.v)}</span></div>`).join('')
    + `<div class="nf-lucky">Lucky: <b>${esc(f.lucky.colour)}</b> · <b>${esc(f.lucky.item)}</b></div></div>`;
}

/** One person's column: the box until drawn, then their slip. `fresh` plays the draw. */
export function fortuneCol(id, year, seat, drawn, fresh = false) {
  const p = { id, ...person(id) };
  const f = fortune(p, year, seat);
  const who = `<div class="nf-who"><span class="avatar" style="background:${p.bg};color:${p.fg}">${esc(p.ini)}</span><span class="nf-name">${esc(p.name)}</span>`
    + `<span class="nf-sign"><b>${SIGN_KANJI[p.sign] ?? ''}</b> ${esc(p.sign ?? '')}</span></div>`;
  const body = drawn
    ? `<div class="nf-draw${fresh ? ' fresh' : ''}"><span class="nf-box">${BOX}<span class="nf-stick">No. ${f.no}</span></span>${slip(p, f, year)}</div>`
    : `<div class="nf-wait"><span class="nf-box">${BOX}</span><span class="nf-tap">Tap to draw</span></div>`;
  return `<div class="nf-col${drawn ? ' is-drawn' : ''}" data-action="ny-draw" data-who="${esc(id)}" role="button" aria-label="${esc(`${p.name}'s fortune${drawn ? `: ${f.rank.en}. ${f.headline}` : '. Tap to draw.'}`)}">${who}${body}</div>`;
}

function fortunesHtml(n, drawn) {
  const e = eto(n.year);
  return `<div class="nf"><h1 class="santa-title">Our fortunes for ${n.year}</h1><div class="nf-sub">おみくじ · Year of the ${e.name} ${e.kanji}</div>`
    + `<div class="nf-cols">${ORDER.map((id, i) => fortuneCol(id, n.year, i, drawn.includes(id))).join('')}</div></div>`;
}

// ---- the full screen ---------------------------------------------------------------

export const TABS = [['shrine', 'Shrine'], ['world', 'Around the world'], ['fortunes', 'Fortunes']];

/**
 * The full screen for this phase and tab. The last minute and the party take
 * the whole screen whatever the tab.
 * @param {object} n  newYearAt()
 * @param {string} tab
 * @param {string[]} drawn  whose fortunes are drawn this year
 */
export function sceneHtml(n, tab, drawn) {
  const x = `<button type="button" class="round-btn santa-x" data-action="ny-close" aria-label="Close">${icon('close', 32, 2)}</button>`;
  if (n.phase === 'final') return `${shrineHtml(n, true)}${finalHtml()}${x}`;
  if (n.phase === 'party') return `${shrineHtml(n, true)}${partyHtml(n)}${x}`;
  const tabs = `<div class="ny-tabs">${TABS.map(([id, label]) => `<button type="button" class="ny-tab${id === tab ? ' on' : ''}" data-action="ny-tab" data-tab="${id}">${label}</button>`).join('')}</div>`;
  const body = tab === 'world' ? worldHtml() : tab === 'fortunes' ? fortunesHtml(n, drawn) : shrineHtml(n);
  return `${body}${tabs}${x}`;
}

/** What `sceneHtml` depends on, so app.js redraws only when it changes. */
export const sceneKey = (n, tab) => (n.phase === 'final' || n.phase === 'party' ? n.phase : `${n.phase === 'new' ? 'new' : 'count'}:${tab}:${n.sky}`);

const set = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };

/** Reword and move a drawn scene for this second. `bells` is how many times the bell has rung this year. */
export function updateScene(root, n, ms, bells) {
  const count = root.querySelector('[data-n="count"]');
  if (count) {
    const html = bigCount(n.left).map(([v, u]) => `<span>${esc(v)}</span>${u ? `<span class="u">${u}</span>` : ''}`).join('');
    if (count.dataset.html !== html) { count.innerHTML = html; count.dataset.html = html; }
  }
  set(root.querySelector('[data-n="sec"]'), String(secondsLeft(n.left)));
  const b = Math.min(bells, BELLS);
  set(root.querySelector('[data-n="bells"]'), b >= BELLS ? 'All 108 rung. Bye-bye, worries!' : `${b} of ${BELLS} rung`);
  root.style.setProperty('--bells', String(b / BELLS));

  const world = root.querySelector('.ny-world');
  if (!world) return;
  const w = worldAt(ms, n.year);
  const t = worldWords(n, w, ms);
  for (const el of world.querySelectorAll('[data-n]')) set(el, t[el.dataset.n] ?? '');
  const key = w.done.map((d) => (d ? 1 : 0)).join('');
  if (world.dataset.done !== key) {
    world.dataset.done = key;
    world.querySelectorAll('.ny-dots circle').forEach((c, i) => c.classList.toggle('on', w.done[i]));
  }
  const line = world.querySelector('.ny-midnight');
  line.hidden = w.midnightLon == null;
  if (w.midnightLon != null) line.style.transform = `translateX(${(mapXY({ lat: 0, lon: w.midnightLon }).x / MAP_W * 1920).toFixed(0)}px)`;
  const next = world.querySelector('.ny-next');
  const city = w.next ? STOPS.find((s) => (w.next.name === 'Tokyo' ? s.city === 'Tokyo' : s.city === w.next.name)) : null;
  next.hidden = !city;
  if (city) next.style.cssText = pc(city);
}

/** A tap on the shrine: the bell swings and booms (or the shrine bell jingles, after midnight). */
let pop = 0;
export function ring(root) {
  const scene = root.querySelector('.ny-shrine');
  if (!scene) return;
  scene.classList.remove('rang');
  void scene.offsetWidth;                        // restart the swing
  scene.classList.add('rang');
  const el = root.querySelector('.ny-pops');
  if (el) el.innerHTML = scene.classList.contains('is-after') ? `<span class="ny-pop after">${pop++ % 2 ? 'Clap clap!' : 'Make a wish!'}</span>` : pops(pop++);
}
