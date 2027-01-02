// The page's half of ASC-236: why does the wall drop back to the Amazon home
// view? A heartbeat every minute and a beacon on every lifecycle change, sent
// to POST /api/telemetry; the server logs them and records the gaps
// (server/telemetry.ts). Pure, so it's testable under node; app.js owns the
// timers, the listeners and sendBeacon.

export const BEAT_MS = 60_000;
const LOADS_KEY = 'wallboard.loads';
const LAST_KEY = 'wallboard.telemetry';

/** One id per page load: a new one at the server means Silk reloaded the page. */
export function newSession(rand = Math.random, now = Date.now()) {
  return `${now.toString(36)}-${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

/** The kind a DOM lifecycle event is reported as, or null for one we don't report. */
export function lifecycleKind(type, visibilityState) {
  if (type === 'visibilitychange') return visibilityState === 'hidden' ? 'hidden' : 'visible';
  return ['pagehide', 'pageshow', 'freeze', 'resume'].includes(type) ? type : null;
}

/** Count this page load in the browser's storage; returns the new count (1 when storage is unusable). */
export function countLoad(storage) {
  try {
    const n = (Number(storage.getItem(LOADS_KEY)) || 0) + 1;
    storage.setItem(LOADS_KEY, String(n));
    return n;
  } catch { return 1; }
}

/**
 * What the previous page wrote last: {session, kind, at}, or null. Read at boot,
 * it says how that page ended: 'pagehide' means it was closed; a 'beat' means
 * it died mid-run with no goodbye.
 */
export function readLast(storage) {
  try {
    const v = JSON.parse(storage.getItem(LAST_KEY) ?? 'null');
    return v && typeof v.session === 'string' && typeof v.kind === 'string' && typeof v.at === 'number' ? v : null;
  } catch { return null; }
}

export function writeLast(storage, session, kind, at) {
  try { storage.setItem(LAST_KEY, JSON.stringify({ session, kind, at })); } catch {}
}

/**
 * The body of one report. `touchedAt` is null before the first touch; `build`
 * is null until the SSE hello has said it.
 */
export function report({ kind, session, build, vis, startedAt, now, loads, touchedAt, audio, wakeLock, persisted, prev }) {
  const r = {
    kind, session, build: build ?? null, vis: vis === 'hidden' ? 'hidden' : 'visible',
    up: Math.max(0, Math.round((now - startedAt) / 1000)), loads,
    touch: touchedAt == null ? null : Math.max(0, Math.round((now - touchedAt) / 1000)),
    audio, wakeLock,
  };
  if (persisted !== undefined) r.persisted = !!persisted;
  if (prev !== undefined) r.prev = prev;
  return r;
}
