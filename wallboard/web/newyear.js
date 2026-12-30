// New Year (お正月) on the board (CLAUDE.md "New Year"). Pure, like the Santa
// tracker: a moment in, which part of the holiday it is and every line of
// text out, so all of it is testable without a DOM and the server knows nothing.
//
// From 26 December (the morning after Santa goes home) to the end of 3 January
// (三が日), Japan time: a countdown, the last minute, ten minutes of party at
// midnight, then the New Year itself. Alongside: midnight's trip around the
// world (the Santa tracker's cities, each reached at its own 0:00 on 1 January)
// and an omikuji fortune for everyone, from their zodiac sign against the year's.

import { zodiac } from './holiday.js';
import { STOPS } from './santa.js';
import { RATE, render } from './chime.js';
import { amp } from './sounds.js';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const START_DAY = 26;               // December
export const LAST_DAY = 3;                 // January: the three days of the New Year
export const FINAL_MS = MIN;               // the last minute is counted in seconds, full screen
export const PARTY_MS = 10 * MIN;          // the party after midnight
export const BELLS = 108;                  // 除夜の鐘: one for each worldly worry

/** Japan's calendar date and hour at `ms`. */
function jstParts(ms) {
  const d = new Date(ms + 9 * HOUR);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours() };
}
/** 0:00 on 1 January `year`, Japan time, as an absolute moment. */
export const midnightOf = (year) => Date.UTC(year, 0, 1) - 9 * HOUR;

// The ten heavenly stems: with the zodiac sign they make the year's full 干支 (2027 is 丁未, the Fire Sheep).
const STEMS = [['甲', 'Wood'], ['乙', 'Wood'], ['丙', 'Fire'], ['丁', 'Fire'], ['戊', 'Earth'], ['己', 'Earth'], ['庚', 'Metal'], ['辛', 'Metal'], ['壬', 'Water'], ['癸', 'Water']];
export function eto(year) {
  const [stem, element] = STEMS[(((year - 4) % 10) + 10) % 10];
  const z = zodiac(year);
  return { kanji: `${stem}${z.kanji}`, sign: z.kanji, name: z.name, element };
}

/**
 * Which part of New Year it is at `ms`, or null outside 26 Dec – 3 Jan (Japan).
 * `year` is always the year being welcomed.
 * @returns {null | {year: number, midnight: number, phase: 'countdown' | 'final' | 'party' | 'new',
 *   left: number, sleeps: number, sky: 'night' | 'sunrise' | 'day'}}
 */
export function newYearAt(ms) {
  const p = jstParts(ms);
  let year;
  if (p.m === 11 && p.d >= START_DAY) year = p.y + 1;
  else if (p.m === 0 && p.d <= LAST_DAY) year = p.y;
  else return null;
  const midnight = midnightOf(year);
  const left = midnight - ms;
  const sleeps = Math.max(0, Math.round((Date.UTC(year, 0, 1) - Date.UTC(p.y, p.m, p.d)) / DAY));
  const phase = left > FINAL_MS ? 'countdown' : left > 0 ? 'final' : -left < PARTY_MS ? 'party' : 'new';
  // The first sunrise (初日の出) is about 6:50 in Tokyo; the scene's sky follows the hour.
  const sky = p.h < 5 || p.h >= 17 ? 'night' : p.m === 0 && p.d === 1 && p.h < 10 ? 'sunrise' : 'day';
  return { year, midnight, phase, left, sleeps, sky };
}

/** "3 h 10 min", "25 min", "1 min" (rounded up, so it never says 0). */
export function span(ms) {
  const m = Math.max(1, Math.ceil(ms / MIN));
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

/**
 * The big countdown on the full screen, as [number, unit] pairs:
 * days and hours, then hours and minutes, then m:ss in the last hour.
 */
export function bigCount(ms) {
  const s = Math.max(0, Math.ceil(ms / SEC));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return [[String(d), d === 1 ? 'day' : 'days'], [String(h), 'h']];
  if (h) return [[String(h), 'h'], [String(m), 'min']];
  return [[`${m}:${String(s % 60).padStart(2, '0')}`, '']];
}

/** Seconds left in the final minute, 60 … 1 (never 0: at 0 it's the party). */
export const secondsLeft = (ms) => Math.max(1, Math.ceil(ms / SEC));

// ---- midnight around the world ----------------------------------------------------
//
// The Santa tracker's cities, grouped by clock: everywhere on one clock reaches
// the New Year at the same moment. December's offsets are January's too.

const zoneName = (cities) => (cities.some((c) => c.city === 'Tokyo') ? 'Tokyo' : cities[0].city);
const ZONES = [...new Set(STOPS.map((s) => s.off))].sort((a, b) => b - a).map((off) => {
  const cities = STOPS.filter((s) => s.off === off);
  return { off, cities, name: zoneName(cities) };
});
export const ZONE_COUNT = ZONES.length;
const zoneAt = (year, z) => Date.UTC(year, 0, 1) - z.off * HOUR;
const NEW_YORK = STOPS.find((s) => s.city === 'New York');

/**
 * Where it's already the New Year at `ms`.
 * @returns {{done: boolean[], zonesDone: number, next: {name: string, at: number} | null,
 *   last: {name: string, at: number} | null, japanAt: number, usAt: number, midnightLon: number | null}}
 *   `done` is per STOPS index; `midnightLon` is the longitude where it is midnight by the sun right now,
 *   only while the New Year is on its way round.
 */
export function worldAt(ms, year) {
  const done = STOPS.map((s) => Date.UTC(year, 0, 1) - s.off * HOUR <= ms);
  const passed = ZONES.filter((z) => zoneAt(year, z) <= ms);
  const ahead = ZONES.find((z) => zoneAt(year, z) > ms);
  const first = zoneAt(year, ZONES[0]);
  const end = zoneAt(year, ZONES[ZONES.length - 1]);
  const utcH = (((ms % DAY) + DAY) % DAY) / HOUR;
  return {
    done,
    zonesDone: passed.length,
    next: ahead ? { name: ahead.name, at: zoneAt(year, ahead) } : null,
    last: passed.length ? { name: passed[passed.length - 1].name, at: zoneAt(year, passed[passed.length - 1]) } : null,
    japanAt: midnightOf(year),
    usAt: Date.UTC(year, 0, 1) - NEW_YORK.off * HOUR,
    midnightLon: ms >= first - HOUR && ms <= end + HOUR ? (((-utcH * 15 + 540) % 360) - 180) : null,
  };
}

// ---- omikuji (おみくじ) -------------------------------------------------------------
//
// Everyone's fortune comes from their zodiac sign against the year's, the way a
// nengajō or a shrine almanac reads it: the same sign is your own year (年男 /
// 年女); the zodiac's six pairs of best friends (六合) and its four teams of
// three (三合) are lucky; the sign opposite (冲) asks for patience. The words are
// picked from pools by a hash of who and which year, so a fortune never changes
// once drawn, and next year's is new. Never a bad fortune: it's a kids' board.

const SIGN_INDEX = Object.fromEntries(['Rat', 'Ox', 'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Sheep', 'Monkey', 'Rooster', 'Dog', 'Boar'].map((n, i) => [n, i]));

/** How a sign gets on with the year's sign: 'own', 'friend' (六合), 'team' (三合), 'opposite' (冲) or 'steady'. */
export function bond(sign, yearSign) {
  const a = SIGN_INDEX[sign];
  const b = SIGN_INDEX[yearSign];
  if (a == null || b == null) return 'steady';
  const diff = (a - b + 12) % 12;
  if (diff === 0) return 'own';
  if ((a + b) % 12 === 1) return 'friend';
  if (diff === 4 || diff === 8) return 'team';
  if (diff === 6) return 'opposite';
  return 'steady';
}

export const RANKS = {
  daikichi: { kanji: '大吉', en: 'Great blessing' },
  chukichi: { kanji: '中吉', en: 'Middle blessing' },
  kichi: { kanji: '吉', en: 'Blessing' },
  shokichi: { kanji: '小吉', en: 'Small blessing' },
};

/** What the family has planned for a year, for the fortunes to mention. */
export const PLANS = {
  2027: { move: 'Chigasaki', abroad: 'America' },
};

/** A small, stable string hash (FNV-1a), so a fortune is the same on every redraw. */
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const HEADLINE = {
  own: (p, y) => `It’s your year! A ${p.sign} in the Year of the ${y}: you are this year’s ${p.toshi ?? '年男・年女'}, and luck walks beside you.`,
  friend: (p, y) => `${p.sign} and ${y} are best friends in the zodiac: help turns up just when you need it.`,
  team: (p, y) => `${p.sign} and ${y} are on the same team: what you start this year grows tall.`,
  opposite: (p, y) => `${p.sign} and ${y} face each other: go gently, and the year turns sweet by summer.`,
  steady: (p, y) => `A bright, steady year for the ${p.sign}: one small good thing after another.`,
};

const WISH = [
  'Comes true. Say it out loud at the shrine.',
  'Comes true in spring, if you wait for it.',
  'Write it down on New Year’s Day and it comes true.',
  'A wish you share with someone comes true twice.',
];
const STUDY = [
  'Something hard turns easy by spring.',
  'A new favourite subject is waiting for you.',
  'Read one more book than last year.',
  'A teacher notices how hard you try.',
];
const WORK = [
  'A project you’ve carried for a while finally lands.',
  'Say yes to the unexpected invitation.',
  'A good partner turns up for the hard part.',
  'Rest well and the work goes faster.',
];
const MOVE = [
  (t) => `A new home by the sea in ${t}: lucky from the very first night.`,
  (t) => `Sea air in ${t} brings good sleep and new friends.`,
  (t) => `The first walk to the beach in ${t} sets up a happy year.`,
  (t) => `In ${t}, the best spot in the new house turns out to be yours.`,
];
const ABROAD = [
  (t) => `The long trip to ${t} goes smoothly. Pack something from home.`,
  (t) => `In ${t}, a new friend says hello first.`,
  (t) => `The flight to ${t} is a lucky one: look out of the window.`,
  (t) => `Something small you bring back from ${t} becomes a family treasure.`,
];
const HEALTH = [
  'Strong. A little stretch every morning keeps it so.',
  'Good. Sleep early on New Year’s Day and the year follows.',
  'Very good. Walk somewhere new every month.',
  'Good. Laugh at dinner and the colds stay away.',
];
const TRAVEL = [
  'A trip close to home turns into a big memory.',
  'Go somewhere you’ve never been, even nearby.',
  'A train ride with the window seat brings luck.',
  'The best trip of the year starts with a wrong turn.',
];
const COLOURS = ['red', 'gold', 'sea blue', 'pine green', 'plum pink', 'snow white'];
const ITEMS = ['a seashell', 'a new pencil', 'a daruma', 'a red string', 'a lucky cat', 'a pine cone', 'a kite', 'a 5-yen coin'];

/**
 * One person's fortune for `year`. `seat` is their place in the household
 * (0, 1, 2 …): each line's pool is read from a per-year starting point, one
 * step per seat, so two people never share a line while the pool has room.
 * @param {{id: string, name: string, sign: string, toshi?: string, kid?: boolean}} p
 * @param {number} year
 * @param {number} [seat]
 * @returns {{no: number, rank: {kanji: string, en: string}, bond: string, sign: string, headline: string,
 *   lines: {k: string, jp: string, v: string}[], lucky: {colour: string, item: string}}}
 */
export function fortune(p, year, seat = hash(p.id) % 7) {
  const y = zodiac(year).name;
  const b = bond(p.sign, y);
  const pick = (list, salt) => list[(hash(`${year}:${salt}`) + seat) % list.length];
  const rank = b === 'own' || b === 'friend' || b === 'team' ? 'daikichi'
    : b === 'opposite' ? (p.kid ? 'chukichi' : 'kichi')
    : p.kid ? 'daikichi' : ['chukichi', 'kichi'][hash(`${p.id}:${year}`) % 2];
  const plans = PLANS[year] ?? {};
  const lines = [
    { k: 'Wishes', jp: '願望', v: pick(WISH, 'wish') },
    p.kid ? { k: 'Study', jp: '学問', v: pick(STUDY, 'study') } : { k: 'Work', jp: '仕事', v: pick(WORK, 'work') },
    plans.move ? { k: 'Moving', jp: '転居', v: pick(MOVE, 'move')(plans.move) } : { k: 'Health', jp: '健康', v: pick(HEALTH, 'health') },
    plans.abroad ? { k: 'Travel', jp: '旅行', v: pick(ABROAD, 'abroad')(plans.abroad) } : { k: 'Travel', jp: '旅行', v: pick(TRAVEL, 'travel') },
  ];
  return {
    no: 1 + (hash(`${p.id}:${year}:no`) % 50),
    rank: RANKS[rank],
    bond: b,
    sign: p.sign,
    headline: HEADLINE[b](p, y),
    lines,
    lucky: { colour: pick(COLOURS, 'colour'), item: pick(ITEMS, 'item') },
  };
}

// ---- words ------------------------------------------------------------------------

const hm = (ms) => { const d = new Date(ms + 9 * HOUR); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
/** "14:00 on 1 Jan" or "today at 14:00", Japan time, from `now`'s point of view. */
function when(at, now) {
  const a = new Date(at + 9 * HOUR);
  const n = new Date(now + 9 * HOUR);
  const same = a.getUTCDate() === n.getUTCDate() && a.getUTCMonth() === n.getUTCMonth();
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][a.getUTCMonth()];
  return same ? `today at ${hm(at)}` : `${hm(at)} on ${a.getUTCDate()} ${mon}`;
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Every line the tile, the night view and the full screen's cards show. */
export function words(n, ms) {
  const e = eto(n.year);
  const year = `Year of the ${e.name}`;
  if (n.phase === 'countdown' || n.phase === 'final') {
    const title = n.phase === 'final' ? `${secondsLeft(n.left)} s` : n.sleeps > 1 ? `${n.sleeps} sleeps` : span(n.left);
    return {
      eyebrow: 'New Year in', title, sub: year,
      night: n.sleeps > 1 ? `New Year in ${n.sleeps} sleeps` : `New Year in ${n.phase === 'final' ? `${secondsLeft(n.left)} s` : span(n.left)}`,
      nightSub: `${year} · ${e.kanji}`,
    };
  }
  return { eyebrow: 'Happy New Year!', title: `${n.year}!`, sub: year, night: `Happy New Year ${n.year}!`, nightSub: 'あけましておめでとう' };
}

/** The world map's four cards. */
export function worldWords(n, w, ms) {
  const lit = w.zonesDone;
  return {
    already: lit === 0 ? 'Nowhere yet' : lit === ZONE_COUNT ? 'Everywhere!' : `${lit} of ${ZONE_COUNT} time zones`,
    nextKey: w.next ? `Next to celebrate · ${hm(w.next.at)}` : 'Last to celebrate',
    next: w.next ? `${w.next.name}${w.next.at - ms < 3 * HOUR ? `, in ${span(w.next.at - ms)}` : ''}` : (w.last?.name ?? ''),
    japan: ms < w.japanAt ? `New Year in ${n.sleeps > 1 ? `${n.sleeps} sleeps` : span(w.japanAt - ms)}` : `We’re in ${n.year}!`,
    us: ms < w.usAt ? cap(when(w.usAt, ms)) : 'Happy New Year!',
  };
}

// ---- sounds -----------------------------------------------------------------------
//
// Generated like every other board sound (chime.js): a temple bell for each
// ring, the shrine's little bells for hatsumōde, a tick for each of the last ten
// seconds and a fanfare at midnight. Played at the hanamaru jingle's level.

export const SOUND_LEVEL = 55;
export const CUES = {
  gong: [{ shape: 'gong', freq: 196, ms: 3600, gain: 0.5, decay: 2.2 }],
  suzu: [2400, 2900, 2600, 3100, 2500, 3000].map((f, i) => ({ shape: 'bell', freq: f, ms: 140, gap: i % 2 ? 50 : 10, gain: 0.3, decay: 6 })),
  tick: [{ shape: 'blip', freq: 880, ms: 90, gain: 0.3 }],
  fanfare: [
    ...[523, 659, 784].map((f) => ({ shape: 'bell', freq: f, ms: 160, gap: 20, gain: 0.34 })),
    { shape: 'bell', freq: 1047, ms: 320, gap: 60, gain: 0.34 },
    { shape: 'bell', freq: 784, ms: 160, gap: 20, gain: 0.34 },
    { shape: 'bell', freq: 1047, ms: 1100, gap: 0, gain: 0.36, decay: 4, vib: [6, 0.004] },
  ],
};

/** A cue as PCM, normalised then set to `level` on the alarm sheet's scale. */
export function renderCue(name, level = SOUND_LEVEL, rate = RATE) {
  const pcm = render(CUES[name], rate);
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  const k = peak ? amp(level) / peak : 0;
  return pcm.map((x) => x * k);
}
