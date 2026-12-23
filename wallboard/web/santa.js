// The Santa tracker (CLAUDE.md "Santa tracker"). Pure: a moment in, where Santa
// is out, so it is testable without a DOM and needs nothing from the server.
//
// He follows midnight around the world: each stop is reached at that place's
// own 25 December, shortly after 00:00, so Japan's turn comes at 0:00 Japan
// time. Every time below is an absolute moment (UTC ms); offsets are each
// place's December one, summer time in the south included.

const MIN = 60_000;
const HOUR = 60 * MIN;

/** [city, country, lat, lon, UTC offset in hours, minutes past its midnight], in the order he flies. */
const ROUTE = [
  ['Kiritimati', 'Kiribati', 1.9, -157.4, 14, 0],
  ['Apia', 'Samoa', -13.8, -171.8, 13, 0],
  ['Nukuʻalofa', 'Tonga', -21.1, -175.2, 13, 12],
  ['Auckland', 'New Zealand', -36.9, 174.8, 13, 26],
  ['Christchurch', 'New Zealand', -43.5, 172.6, 13, 40],
  ['Suva', 'Fiji', -18.1, 178.4, 12, 0],
  ['Majuro', 'Marshall Islands', 7.1, 171.4, 12, 25],
  ['Nouméa', 'New Caledonia', -22.3, 166.5, 11, 0],
  ['Sydney', 'Australia', -33.9, 151.2, 11, 18],
  ['Melbourne', 'Australia', -37.8, 145, 11, 30],
  ['Adelaide', 'Australia', -34.9, 138.6, 10.5, 10],
  ['Brisbane', 'Australia', -27.5, 153, 10, 0],
  ['Port Moresby', 'Papua New Guinea', -9.4, 147.2, 10, 15],
  ['Darwin', 'Australia', -12.5, 130.8, 9.5, 0],
  ['Guam', 'Pacific Ocean', 13.4, 144.8, 10, 44],
  ['Sapporo', 'Japan', 43.1, 141.4, 9, 0],
  ['Tokyo', 'Japan', 35.7, 139.7, 9, 12],
  ['Osaka', 'Japan', 34.7, 135.5, 9, 22],
  ['Fukuoka', 'Japan', 33.6, 130.4, 9, 31],
  ['Seoul', 'South Korea', 37.6, 127, 9, 44],
  ['Taipei', 'Taiwan', 25, 121.5, 8, 0],
  ['Manila', 'Philippines', 14.6, 121, 8, 10],
  ['Hong Kong', 'China', 22.3, 114.2, 8, 20],
  ['Shanghai', 'China', 31.2, 121.5, 8, 30],
  ['Beijing', 'China', 39.9, 116.4, 8, 38],
  ['Singapore', 'Singapore', 1.4, 103.8, 8, 50],
  ['Jakarta', 'Indonesia', -6.2, 106.8, 7, 0],
  ['Bangkok', 'Thailand', 13.8, 100.5, 7, 16],
  ['Hanoi', 'Vietnam', 21, 105.9, 7, 28],
  ['Yangon', 'Myanmar', 16.8, 96.2, 6.5, 12],
  ['Dhaka', 'Bangladesh', 23.8, 90.4, 6, 0],
  ['Kathmandu', 'Nepal', 27.7, 85.3, 5.75, 0],
  ['Kolkata', 'India', 22.6, 88.4, 5.5, 0],
  ['Delhi', 'India', 28.6, 77.2, 5.5, 10],
  ['Mumbai', 'India', 19.1, 72.9, 5.5, 20],
  ['Karachi', 'Pakistan', 24.9, 67, 5, 0],
  ['Tashkent', 'Uzbekistan', 41.3, 69.2, 5, 20],
  ['Dubai', 'UAE', 25.2, 55.3, 4, 0],
  ['Tbilisi', 'Georgia', 41.7, 44.8, 4, 24],
  ['Moscow', 'Russia', 55.8, 37.6, 3, 0],
  ['Istanbul', 'Türkiye', 41, 29, 3, 16],
  ['Nairobi', 'Kenya', -1.3, 36.8, 3, 36],
  ['Cairo', 'Egypt', 30, 31.2, 2, 0],
  ['Cape Town', 'South Africa', -33.9, 18.4, 2, 18],
  ['Athens', 'Greece', 38, 23.7, 2, 38],
  ['Helsinki', 'Finland', 60.2, 24.9, 2, 48],
  ['Stockholm', 'Sweden', 59.3, 18.1, 1, 0],
  ['Berlin', 'Germany', 52.5, 13.4, 1, 9],
  ['Rome', 'Italy', 41.9, 12.5, 1, 18],
  ['Paris', 'France', 48.9, 2.4, 1, 27],
  ['Madrid', 'Spain', 40.4, -3.7, 1, 36],
  ['Lagos', 'Nigeria', 6.5, 3.4, 1, 48],
  ['London', 'England', 51.5, -0.1, 0, 0],
  ['Dublin', 'Ireland', 53.3, -6.3, 0, 8],
  ['Lisbon', 'Portugal', 38.7, -9.1, 0, 18],
  ['Reykjavík', 'Iceland', 64.1, -21.9, 0, 32],
  ['Dakar', 'Senegal', 14.7, -17.4, 0, 48],
  ['Praia', 'Cape Verde', 14.9, -23.5, -1, 0],
  ['Nuuk', 'Greenland', 64.2, -51.7, -2, 0],
  ['Rio de Janeiro', 'Brazil', -22.9, -43.2, -3, 0],
  ['São Paulo', 'Brazil', -23.6, -46.6, -3, 8],
  ['Buenos Aires', 'Argentina', -34.6, -58.4, -3, 18],
  ['Santiago', 'Chile', -33.4, -70.7, -3, 28],
  ['St. John’s', 'Canada', 47.6, -52.7, -3.5, 16],
  ['Halifax', 'Canada', 44.6, -63.6, -4, 0],
  ['San Juan', 'Puerto Rico', 18.5, -66.1, -4, 18],
  ['New York', 'USA', 40.7, -74, -5, 0],
  ['Toronto', 'Canada', 43.7, -79.4, -5, 10],
  ['Miami', 'USA', 25.8, -80.2, -5, 24],
  ['Lima', 'Peru', -12, -77, -5, 40],
  ['Chicago', 'USA', 41.9, -87.6, -6, 0],
  ['Houston', 'USA', 29.8, -95.4, -6, 14],
  ['Mexico City', 'Mexico', 19.4, -99.1, -6, 26],
  ['Denver', 'USA', 39.7, -105, -7, 0],
  ['Calgary', 'Canada', 51, -114.1, -7, 15],
  ['Phoenix', 'USA', 33.4, -112.1, -7, 30],
  ['Los Angeles', 'USA', 34.1, -118.2, -8, 0],
  ['San Francisco', 'USA', 37.8, -122.4, -8, 10],
  ['Seattle', 'USA', 47.6, -122.3, -8, 20],
  ['Vancouver', 'Canada', 49.3, -123.1, -8, 28],
  ['Anchorage', 'Alaska', 61.2, -149.9, -9, 0],
  ['Honolulu', 'Hawaii', 21.3, -157.9, -10, 0],
  ['Pago Pago', 'American Samoa', -14.3, -170.7, -11, 0],
];
export const STOPS = ROUTE.map(([city, country, lat, lon, off, min]) => ({ city, country, lat, lon, off, min }));
/** The workshop, drawn at the top of the map, straight up from Japan. */
export const POLE = { city: 'the North Pole', country: '', lat: 78, lon: 150 };

const JAPAN_FIRST = STOPS.findIndex((s) => s.country === 'Japan');
const JAPAN_LAST = STOPS.findLastIndex((s) => s.country === 'Japan');
const STAY = 6 * MIN;              // at a stop, or 45% of the way to the next when that is sooner
const GIFTS = 2_416_000_000;       // about one per child in the world

/** This Christmas's fixed moments, from Japan's clock (UTC+9). */
function timesFor(year) {
  const jst = (d, h, m = 0) => Date.UTC(year, 11, d, h - 9, m);
  return { packing: jst(23, 18), loaded: jst(24, 18), takeoff: jst(24, 18, 30), home: jst(25, 21), end: jst(26, 0), jst };
}
const arrival = (year, s) => Date.UTC(year, 11, 25) - s.off * HOUR + s.min * MIN;

/** Longitude moved the short way round, so a hop across the date line doesn't cross the whole map. */
const lonDelta = (a, b) => ((b - a + 540) % 360) - 180;
const between = (a, b, f) => ({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + lonDelta(a.lon, b.lon) * f });

/**
 * Where Santa is at `ms`, or null outside 23 Dec 18:00 – 25 Dec 24:00 (Japan).
 * @returns {null | {phase: 'packing', pct: number, takeoff: number}
 *   | {phase: 'flying', here: object | null, last: object, next: object, nextAt: number, lat: number, lon: number,
 *      west: boolean, visited: number, gifts: number, japan: 'before' | 'now' | 'after', japanAt: number}
 *   | {phase: 'home', visited: number, gifts: number, lat: number, lon: number, west: boolean, japan: 'after', japanAt: number}}
 */
export function santaAt(ms) {
  const year = new Date(ms + 9 * HOUR).getUTCFullYear();
  const t = timesFor(year);
  if (ms < t.packing || ms >= t.end) return null;
  if (ms < t.takeoff) {
    const f = Math.min(1, (ms - t.packing) / (t.loaded - t.packing));
    return { phase: 'packing', pct: Math.floor(60 + 40 * f), takeoff: t.takeoff };
  }
  const japanAt = arrival(year, STOPS[JAPAN_FIRST]);
  if (ms >= t.home) return { phase: 'home', visited: STOPS.length, gifts: GIFTS, lat: POLE.lat, lon: POLE.lon, west: false, japan: 'after', japanAt };

  let i = -1;                                            // the last stop reached; -1 = still on the way to the first
  while (i + 1 < STOPS.length && arrival(year, STOPS[i + 1]) <= ms) i += 1;
  const last = i < 0 ? POLE : STOPS[i];
  const next = STOPS[i + 1] ?? POLE;
  const lastAt = i < 0 ? t.takeoff : arrival(year, last);
  const nextAt = STOPS[i + 1] ? arrival(year, next) : t.home;
  const leaves = i < 0 ? lastAt : lastAt + Math.min(STAY, (nextAt - lastAt) * 0.45);
  const here = ms < leaves ? last : null;
  const f = here ? 0 : (ms - leaves) / (nextAt - leaves);
  return {
    phase: 'flying', here, last, next, nextAt, ...between(last, next, f),
    west: lonDelta(last.lon, next.lon) < 0,
    visited: i + 1,
    gifts: Math.floor(GIFTS * Math.max(0, ms - arrival(year, STOPS[0])) / (t.home - arrival(year, STOPS[0]))),
    japan: i < JAPAN_FIRST ? 'before' : i < JAPAN_LAST || (i === JAPAN_LAST && here) ? 'now' : 'after',
    japanAt,
  };
}

/** What's left to do at the workshop, ticking off through the 24th (Japan time). */
export function checklist(ms) {
  const { jst } = timesFor(new Date(ms + 9 * HOUR).getUTCFullYear());
  return [
    ['Read all the letters', jst(23, 18)],
    ['Check the list twice', jst(23, 21, 30)],
    ['Wrap the last toys', jst(24, 7)],
    ['Feed the reindeer carrots', jst(24, 11)],
    ['Polish the sleigh', jst(24, 14)],
    ['Tie up the big sack', jst(24, 16, 30)],
    ['Switch on Rudolph’s nose', jst(24, 18)],
  ].map(([label, at]) => ({ label, done: ms >= at }));
}

/** "3 h 10 min", "25 min", "1 min" (rounded up, so it never says 0). */
export function span(ms) {
  const m = Math.max(1, Math.ceil(ms / MIN));
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

// ---- the map: 360 × 158.7 units, Japan near the middle (web/worldmap.js) ---------

export const MAP_W = 360;
export const MAP_H = 158.7;       // latitudes 82 … −56
export const mapXY = ({ lat, lon }) => ({ x: (((lon + 30) % 360) + 360) % 360, y: (82 - lat) * 1.15 });

/** The way he has come, as an SVG path; a hop over the map's edge is drawn off one side and back on the other. */
export function trail(s) {
  if (!s || s.phase === 'packing') return '';
  const pts = [POLE, ...STOPS.slice(0, s.visited), { lat: s.lat, lon: s.lon }];
  const r = (n) => Math.round(n * 10) / 10;
  let d = '';
  pts.forEach((p, i) => {
    const b = mapXY(p);
    if (!i) { d = `M${r(b.x)} ${r(b.y)}`; return; }
    const a = mapXY(pts[i - 1]);
    const dx = lonDelta(pts[i - 1].lon, p.lon);
    if (Math.abs(a.x + dx - b.x) > 1) d += `L${r(a.x + dx)} ${r(b.y)}M${r(b.x - dx)} ${r(a.y)}`;
    d += `L${r(b.x)} ${r(b.y)}`;
  });
  return d;
}

// ---- words -----------------------------------------------------------------------

const hm = (ms) => { const d = new Date(ms + 9 * HOUR); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const place = (p) => (p.country ? `${p.city}, ${p.country}` : p.city);

/** Every line the tile, the full screen and the night view show. */
export function words(s, ms) {
  if (s.phase === 'packing') {
    return { eyebrow: 'Santa is packing', title: `${s.pct}% full`, sub: `Off in ${span(s.takeoff - ms)}`, takeoff: span(s.takeoff - ms),
      night: 'Santa is packing the sleigh', nightSub: `Take-off in ${span(s.takeoff - ms)}` };
  }
  const japan = s.japan === 'before' ? `Japan in ${span(s.japanAt - ms)}`
    : s.japan === 'now' ? 'He’s in Japan right now!' : `Visited Japan at ${hm(s.japanAt)}`;
  // The tile is small, so it says the same in fewer words.
  const short = s.japan === 'before' ? japan : s.japan === 'now' ? 'He’s here now!' : `Was here at ${hm(s.japanAt)}`;
  if (s.phase === 'home') return { eyebrow: 'Santa is home', title: 'All done!', sub: 'Merry Christmas', now: 'Home at the North Pole', nextKey: 'Next', next: 'A long nap', japan, night: 'Santa is home. Merry Christmas!', nightSub: japan };
  return {
    eyebrow: s.here ? 'Santa is in' : 'Santa is flying to',
    title: (s.here ?? s.next).city,
    sub: short,
    now: s.here ? place(s.here) : `Flying from ${s.last.city}`,
    nextKey: `Next stop · ${hm(s.nextAt)}`,
    next: place(s.next),
    japan,
    night: s.here ? `Santa is in ${place(s.here)}` : `Santa is flying to ${place(s.next)}`,
    nightSub: japan,
  };
}
