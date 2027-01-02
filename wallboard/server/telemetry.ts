// Why does the wall drop back to the Amazon home view? (ASC-236)
//
// The board sends a heartbeat every minute and a beacon on every page
// lifecycle change (hidden, pagehide, freeze, …). The server keeps them in an
// append-only log next to the state file, notices when the heartbeats stop, and
// records a gap with the last thing the page said before it went quiet. Eva
// reads the summary (GET /api/eva/board-health).
//
// What a gap's shape says:
// A gap is the board being off the screen for three minutes, whether the page
// went silent or kept beating hidden behind the Alexa home view.
// - The page said goodbye (hidden / pagehide / freeze), or kept beating
//   hidden: Silk was sent to the background. Something took the screen: the Echo's
//   idle timeout, an Alexa notification, or someone pressing home. Minutes
//   since the last touch tells those apart: an idle timeout fires after the
//   same quiet time, every time.
// - It went quiet without a goodbye: Silk (or the Echo) died, or the power or
//   network went. If the next heartbeat is a new page (a reload), it died.
// - The server restarted inside it (`serverRestarted`): it may simply not
//   have heard the beats, so read that one with care.
//
// Pure: records in, summary out. index.ts owns the file, the clock and the timer.

/** Heartbeats every minute; three missed and it's a gap. */
export const BEAT_MS = 60_000;
export const GAP_MS = 3 * 60_000;
/** A beat that changes nothing is written to disk at most this often (lastSeen stays live in memory). */
export const LOG_BEAT_EVERY_MS = 10 * 60_000;
/** Gaps kept for the summary. */
export const KEEP_GAPS = 200;

export const CLIENT_KINDS = ['boot', 'beat', 'hidden', 'visible', 'pagehide', 'pageshow', 'freeze', 'resume'] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];
/** The kinds that mean the page is being put away. */
const GOODBYES: ReadonlySet<string> = new Set(['hidden', 'pagehide', 'freeze']);

export interface ClientEvent {
  kind: ClientKind;
  /** One per page load, so a new one means Silk reloaded or relaunched the page. */
  session: string;
  build: string | null;
  vis: 'visible' | 'hidden';
  /** Seconds since this page loaded. */
  up: number;
  /** Page loads in this browser (localStorage). */
  loads: number;
  /** Seconds since the last touch on this page, null before the first. */
  touch: number | null;
  audio: 'playing' | 'paused' | 'off';
  wakeLock: 'held' | 'free' | 'n/a';
  /** pagehide/pageshow: whether the page went into (came out of) the back-forward cache. */
  persisted?: boolean;
  /** boot only: what the previous page in this browser said last, from localStorage. */
  prev?: { session: string; kind: string; at: number } | null;
}

export type Rec =
  | (ClientEvent & { at: number })
  | { kind: 'server-start'; at: number }
  | { kind: 'gap'; at: number; from: number; last: LastSeen; cause: Cause; serverRestarted: boolean }
  | { kind: 'gap-end'; at: number; from: number; session: string; reloaded: boolean; loads: number; prevLast?: string | null };

export type Cause = 'hidden' | 'vanished';

/** What the board last said before a gap. */
export interface LastSeen {
  kind: ClientKind;
  session: string;
  build: string | null;
  vis: 'visible' | 'hidden';
  up: number;
  touch: number | null;
  audio: ClientEvent['audio'];
  wakeLock: ClientEvent['wakeLock'];
  /** The goodbye (hidden/pagehide/freeze) the page sent after it was last on screen, if any. */
  goodbye: ClientKind | null;
  /** Whether a hidden page kept beating after it left the screen (Silk kept it running in the background). */
  beatingHidden: boolean;
}

export interface Gap {
  from: number;
  to: number | null;
  last: LastSeen;
  cause: Cause;
  serverRestarted: boolean;
  /** Filled when the board comes back: a new page (Silk reloaded it) or the same one carrying on. */
  reloaded: boolean | null;
  /** On a reload: the last thing the old page wrote to localStorage ('pagehide' = it was closed; 'beat' = it died mid-run). */
  prevLast: string | null;
}

export interface Health {
  /** The last time the board said anything, on screen or not. */
  lastSeen: number | null;
  last: (ClientEvent & { at: number }) | null;
  /** The last time (and event) the board was on screen: visible and not saying goodbye. */
  onScreen: number | null;
  onScreenEv: (ClientEvent & { at: number }) | null;
  /** The last goodbye and when, to tell a hidden page from one that vanished. */
  goodbye: { kind: ClientKind; at: number } | null;
  serverStart: number | null;
  gaps: Gap[];
  /** When the last beat was written to disk (LOG_BEAT_EVERY_MS). */
  loggedBeatAt: number | null;
}

export function emptyHealth(): Health {
  return { lastSeen: null, last: null, onScreen: null, onScreenEv: null, goodbye: null, serverStart: null, gaps: [], loggedBeatAt: null };
}

const SESSION = /^[A-Za-z0-9_-]{1,40}$/;
const BUILD = /^[A-Za-z0-9._-]{1,40}$/;
const nonNeg = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max;

/** Validate what a board posted; an error string for anything the board never sends. */
export function parseClient(b: unknown): ClientEvent | string {
  if (!b || typeof b !== 'object') return 'expected a JSON body';
  const o = b as Record<string, unknown>;
  if (!CLIENT_KINDS.includes(o.kind as ClientKind)) return 'kind must be one of ' + CLIENT_KINDS.join(', ');
  if (typeof o.session !== 'string' || !SESSION.test(o.session)) return 'session must match ' + SESSION;
  if (o.build !== null && (typeof o.build !== 'string' || !BUILD.test(o.build))) return 'build must match ' + BUILD + ' or be null';
  if (o.vis !== 'visible' && o.vis !== 'hidden') return 'vis must be visible or hidden';
  if (!nonNeg(o.up, 1e9)) return 'up must be seconds';
  if (!Number.isInteger(o.loads) || !nonNeg(o.loads, 1e9)) return 'loads must be a count';
  if (o.touch !== null && !nonNeg(o.touch, 1e9)) return 'touch must be seconds or null';
  if (!['playing', 'paused', 'off'].includes(o.audio as string)) return 'audio must be playing, paused or off';
  if (!['held', 'free', 'n/a'].includes(o.wakeLock as string)) return 'wakeLock must be held, free or n/a';
  if (o.persisted !== undefined && typeof o.persisted !== 'boolean') return 'persisted must be a boolean';
  let prev: ClientEvent['prev'];
  if (o.prev !== undefined && o.prev !== null) {
    const p = o.prev as Record<string, unknown>;
    if (typeof p !== 'object' || typeof p.session !== 'string' || !SESSION.test(p.session)
      || !CLIENT_KINDS.includes(p.kind as ClientKind) || !nonNeg(p.at, 1e14)) return 'prev must be {session, kind, at}';
    prev = { session: p.session, kind: p.kind as string, at: p.at as number };
  } else if (o.prev === null) prev = null;
  const ev: ClientEvent = {
    kind: o.kind as ClientKind, session: o.session, build: o.build as string | null, vis: o.vis,
    up: Math.round(o.up as number), loads: o.loads as number, touch: o.touch === null ? null : Math.round(o.touch as number),
    audio: o.audio as ClientEvent['audio'], wakeLock: o.wakeLock as ClientEvent['wakeLock'],
  };
  if (o.persisted !== undefined) ev.persisted = o.persisted as boolean;
  if (prev !== undefined) ev.prev = prev;
  return ev;
}

/** Should this client event go to disk? Lifecycle always; a beat when something changed or every ten minutes. */
export function worthLogging(h: Health, ev: ClientEvent, at: number): boolean {
  if (ev.kind !== 'beat') return true;
  const l = h.last;
  if (!l || l.session !== ev.session || l.build !== ev.build || l.vis !== ev.vis || l.audio !== ev.audio || l.wakeLock !== ev.wakeLock) return true;
  return h.loggedBeatAt == null || at - h.loggedBeatAt >= LOG_BEAT_EVERY_MS;
}

/** On screen: the page is visible and isn't being put away. */
export const isOnScreen = (ev: ClientEvent): boolean => ev.vis === 'visible' && !GOODBYES.has(ev.kind);

function lastSeenOf(h: Health): LastSeen | null {
  const l = h.onScreenEv;
  if (!l || h.onScreen == null) return null;
  // Only a goodbye after the page was last on screen counts: one at noon
  // followed by a return at 12:01 says nothing about a gap at 18:00.
  const goodbye = h.goodbye && h.goodbye.at >= h.onScreen ? h.goodbye.kind : null;
  const beatingHidden = h.last?.kind === 'beat' && h.last.vis === 'hidden' && h.last.at > h.onScreen;
  return { kind: l.kind, session: l.session, build: l.build, vis: l.vis, up: l.up, touch: l.touch, audio: l.audio, wakeLock: l.wakeLock, goodbye, beatingHidden };
}

export function gapCause(last: LastSeen): Cause {
  return last.goodbye || last.beatingHidden ? 'hidden' : 'vanished';
}

/** Fold one record into the summary (replaying the log on start does exactly this). */
export function fold(h: Health, r: Rec): Health {
  switch (r.kind) {
    case 'server-start':
      return { ...h, serverStart: r.at };
    case 'gap': {
      if (h.gaps.some((g) => g.from === r.from)) return h;
      const gap: Gap = { from: r.from, to: null, last: r.last, cause: r.cause, serverRestarted: r.serverRestarted, reloaded: null, prevLast: null };
      return { ...h, gaps: [...h.gaps, gap].slice(-KEEP_GAPS) };
    }
    case 'gap-end':
      return { ...h, gaps: h.gaps.map((g) => (g.from === r.from && g.to == null ? { ...g, to: r.at, reloaded: r.reloaded, prevLast: r.prevLast ?? null } : g)) };
    default: {
      const { at } = r;
      const goodbye = GOODBYES.has(r.kind) ? { kind: r.kind, at } : (r.kind === 'visible' || r.kind === 'pageshow' || r.kind === 'resume' || r.kind === 'boot') ? null : h.goodbye;
      const on = isOnScreen(r);
      return {
        ...h, lastSeen: at, last: r, goodbye,
        onScreen: on ? at : h.onScreen, onScreenEv: on ? r : h.onScreenEv,
        loggedBeatAt: r.kind === 'beat' ? at : h.loggedBeatAt,
      };
    }
  }
}

export const openGap = (h: Health): Gap | null => h.gaps.find((g) => g.to == null) ?? null;

/**
 * A gap to open now, or null: the board has not been on screen for GAP_MS,
 * whether it went silent or kept beating hidden in the background. During the
 * first GAP_MS after a restart the board may simply not have beaten yet, so
 * wait that long past the start too.
 */
export function detectGap(h: Health, now: number): Rec | null {
  if (h.onScreen == null || openGap(h)) return null;
  if (now - h.onScreen <= GAP_MS) return null;
  if (h.serverStart != null && now - h.serverStart <= GAP_MS) return null;
  const last = lastSeenOf(h);
  return last ? { kind: 'gap', at: now, from: h.onScreen, last, cause: gapCause(last), serverRestarted: h.serverStart != null && h.onScreen < h.serverStart } : null;
}

/** The record that closes an open gap when the board is back on screen, or null. */
export function closeGap(h: Health, ev: ClientEvent, at: number): Rec | null {
  const g = openGap(h);
  if (!g || !isOnScreen(ev)) return null;
  return { kind: 'gap-end', at, from: g.from, session: ev.session, reloaded: ev.session !== g.last.session, loads: ev.loads, prevLast: ev.kind === 'boot' && ev.prev ? ev.prev.kind : null };
}

// ---- what Eva reads --------------------------------------------------------

const TOKYO_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', hourCycle: 'h23' });
const TOKYO_TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const tokyoHour = (ms: number): number => Number(TOKYO_HOUR.format(ms));
const tokyoTime = (ms: number): string => TOKYO_TIME.format(ms);
const minutes = (ms: number): number => Math.round(ms / 60_000);

/** Night 22–06 is when the board is on its night view and nobody is in the kitchen. */
export function partOfDay(hour: number): 'night' | 'morning' | 'day' | 'evening' {
  if (hour >= 22 || hour < 6) return 'night';
  if (hour < 10) return 'morning';
  if (hour < 18) return 'day';
  return 'evening';
}

const CAUSE_WORDS: Record<Cause, string> = {
  hidden: 'Silk was put in the background (the page said goodbye first, or kept running hidden): the Echo idle timeout, an Alexa screen, or someone pressing home',
  vanished: 'the page went quiet without saying goodbye: Silk or the Echo crashed, or lost power or network',
};

function gapView(g: Gap, now: number) {
  const end = g.to ?? now;
  return {
    from: new Date(g.from).toISOString(),
    fromTokyo: tokyoTime(g.from),
    to: g.to == null ? null : new Date(g.to).toISOString(),
    minutes: minutes(end - g.from),
    ongoing: g.to == null,
    cause: g.cause,
    partOfDay: partOfDay(tokyoHour(g.from)),
    lastEvent: g.last.kind,
    goodbye: g.last.goodbye,
    beatingHidden: g.last.beatingHidden,
    /** Minutes between the last touch and the board going quiet: an idle timeout repeats the same number. */
    minutesSinceTouch: g.last.touch == null ? null : Math.round(g.last.touch / 60),
    pageUptimeMinutes: Math.round(g.last.up / 60),
    audio: g.last.audio,
    wakeLock: g.last.wakeLock,
    /** true: the board came back as a freshly loaded page; false: the same page carried on. */
    reloaded: g.reloaded,
    prevPageLast: g.prevLast,
    /** The board server restarted inside the gap, so it may not have heard the beats. */
    serverRestarted: g.serverRestarted,
  };
}

export function healthSummary(h: Health, now: number) {
  const gaps = h.gaps;
  const since = (ms: number) => gaps.filter((g) => g.from >= now - ms).length;
  const byCause: Record<string, number> = { hidden: 0, vanished: 0 };
  const byPartOfDay: Record<string, number> = { night: 0, morning: 0, day: 0, evening: 0 };
  for (const g of gaps) { byCause[g.cause]++; byPartOfDay[partOfDay(tokyoHour(g.from))]++; }
  const open = openGap(h);
  const online = h.onScreen != null && !open && now - h.onScreen <= GAP_MS;
  const l = h.last;
  const lastGap = gaps.at(-1);
  let note: string;
  if (h.lastSeen == null) note = 'The board has not reported in since heartbeats were added.';
  else if (open) note = `The board has been quiet since ${tokyoTime(open.from)} (${minutes(now - open.from)} min): ${CAUSE_WORDS[open.cause]}.`;
  else if (lastGap) note = `The board is up. ${gaps.length} gap${gaps.length === 1 ? '' : 's'} recorded; the last at ${tokyoTime(lastGap.from)} for ${minutes((lastGap.to ?? now) - lastGap.from)} min: ${CAUSE_WORDS[lastGap.cause]}${lastGap.reloaded ? ', and it came back as a new page' : ''}.`;
  else note = 'The board is up and has not dropped out since heartbeats were added.';
  return {
    online,
    lastSeen: h.lastSeen == null ? null : new Date(h.lastSeen).toISOString(),
    lastSeenMinutesAgo: h.lastSeen == null ? null : minutes(now - h.lastSeen),
    page: l && {
      session: l.session, build: l.build, visibility: l.vis, loads: l.loads,
      uptimeMinutes: Math.round(l.up / 60),
      minutesSinceTouch: l.touch == null ? null : Math.round(l.touch / 60),
      audio: l.audio, wakeLock: l.wakeLock,
    },
    gaps: { total: gaps.length, last24h: since(24 * 3600_000), last7d: since(7 * 24 * 3600_000), byCause, byPartOfDay },
    current: open ? gapView(open, now) : null,
    recent: gaps.slice(-10).reverse().map((g) => gapView(g, now)),
    note,
  };
}

/** The records to seed a rotated log with, so the gap history outlives rotation. */
export function carryOver(h: Health): Rec[] {
  const out: Rec[] = [];
  for (const g of h.gaps) {
    out.push({ kind: 'gap', at: g.from, from: g.from, last: g.last, cause: g.cause, serverRestarted: g.serverRestarted });
    if (g.to != null) out.push({ kind: 'gap-end', at: g.to, from: g.from, session: '', reloaded: g.reloaded ?? false, loads: 0, prevLast: g.prevLast });
  }
  if (h.onScreenEv && h.onScreenEv !== h.last) out.push(h.onScreenEv);
  if (h.last) out.push(h.last);
  return out;
}
