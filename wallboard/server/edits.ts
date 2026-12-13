// Calendar edits (ASC-168): the family changes an event's title, day or time
// on the month sheet, and Eva makes the family calendar match. Pure, like
// plans.ts, whose shape this follows: the board only reads the published
// iCloud link and can't write it, so an edit is a request plus its outcome,
// and hermes' eva-events skill does the writing and reports back.
//
//   status: 'pending'  — hermes hasn't done it yet
//           'done'     — the calendar has the change; kept until the feed shows it
//           'failed'   — hermes couldn't; `note` says why, the board offers a retry
//
// The board shows the change at once (web/alarms.js `withEdits` lays `to` over
// the feed), so nothing jumps back while hermes works or while the feed is up
// to 15 minutes behind. Like a plan, an edit is "make the event look like `to`",
// so editing again while one is pending just replaces `to`; hermes reports with
// the `version` it read and a superseded report is refused (409).
//
// Edits are keyed by the event's key (calendar.ts Entry.key), and `from` is the
// event as the feed had it before the first change, so hermes can find it and
// "put it back" is just an edit back to `from`.

export interface EventFields {
  /** "YYYY-MM-DD", Tokyo. */
  date: string;
  /** "H:MM" Tokyo time, or null for an all-day event. */
  start: string | null;
  end?: string;
  title: string;
}

export interface EditFrom extends EventFields {
  who: string[];
  icon: string;
  /** One occurrence of a repeating event: only that day changes. */
  repeats?: true;
}

export interface Edit {
  key: string;
  from: EditFrom;
  to: EventFields;
  status: 'pending' | 'done' | 'failed';
  note?: string;
  /** The request's version: hermes reports with the one it read. */
  requestedAt: number;
  updatedAt: number;
}

export type Edits = Record<string, Edit>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]?\d|2[0-3]):[0-5]\d$/;
const KEY_MAX = 300;
const TITLE_MAX = 200;

const minutes = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
/** "07:05" → "7:05", the feed's own spelling, so equal times compare equal. */
const normHM = (hm: string) => { const m = minutes(hm); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };

function fields(v: unknown, what: string): EventFields | string {
  const b = v as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return `${what} must be an object`;
  if (typeof b.date !== 'string' || !DAY.test(b.date)) return `${what}.date must be YYYY-MM-DD`;
  const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ') : '';
  if (!title || title.length > TITLE_MAX) return `${what}.title must be 1 to ${TITLE_MAX} characters`;
  if (b.start === null) {
    if (b.end !== undefined && b.end !== null) return `${what}: an all-day event has no end time`;
    return { date: b.date, start: null, title };
  }
  if (typeof b.start !== 'string' || !HM.test(b.start)) return `${what}.start must be H:MM or null (all day)`;
  const out: EventFields = { date: b.date, start: normHM(b.start), title };
  if (b.end !== undefined && b.end !== null) {
    if (typeof b.end !== 'string' || !HM.test(b.end)) return `${what}.end must be H:MM`;
    if (minutes(b.end) <= minutes(b.start)) return `${what}: the end must be after the start`;
    out.end = normHM(b.end);
  }
  return out;
}

export interface EditRequest { key: string; from: EditFrom; to: EventFields }

/** The board's `{key, from: {...event, who, icon, repeats?}, to: {date, start, end?, title}}`. */
export function parseEdit(body: unknown): EditRequest | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected a JSON body';
  if (typeof b.key !== 'string' || !b.key || b.key.length > KEY_MAX) return `key must be a non-empty string of at most ${KEY_MAX} characters`;
  const from = fields(b.from, 'from');
  if (typeof from === 'string') return from;
  const to = fields(b.to, 'to');
  if (typeof to === 'string') return to;
  if ((from.start === null) !== (to.start === null)) return 'an all-day event stays all-day, and a timed one timed';
  const f = b.from as Record<string, unknown>;
  const who = Array.isArray(f.who) ? f.who.filter((w): w is string => typeof w === 'string' && w.length <= 32).slice(0, 8) : [];
  const icon = typeof f.icon === 'string' && f.icon.length <= 32 ? f.icon : 'calendar';
  return { key: b.key, from: { ...from, who, icon, ...(f.repeats === true ? { repeats: true as const } : {}) }, to };
}

export const sameFields = (a: EventFields, b: EventFields) =>
  a.date === b.date && a.start === b.start && (a.end ?? null) === (b.end ?? null) && a.title === b.title;

/**
 * The family asks for `to`. Returns the new edits, null when nothing changes,
 * or an error string. A first edit that changes nothing is nothing; once one
 * exists, going back to `from` is itself a request (hermes may already have
 * made the first change).
 */
export function requestEdit(edits: Edits, r: EditRequest, today: string, at: number): Edits | null | string {
  if (r.to.date < today) return 'that day has passed';
  const old = edits[r.key];
  if (!old && sameFields(r.from, r.to)) return null;
  if (old && sameFields(old.to, r.to) && old.status !== 'failed') return null;
  // The original stays the first one the board saw: that is the entry hermes looks for.
  const edit: Edit = { key: r.key, from: old?.from ?? r.from, to: r.to, status: 'pending', requestedAt: Math.max(at, (old?.requestedAt ?? 0) + 1), updatedAt: at };
  return { ...edits, [r.key]: edit };
}

export interface EditReport { version: number; result: 'done' | 'failed'; note?: string }

export function parseEditReport(body: unknown): EditReport | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected a JSON body';
  if (typeof b.version !== 'number' || !Number.isFinite(b.version)) return 'version must be the number you read from the edit';
  if (b.result !== 'done' && b.result !== 'failed') return 'result must be "done" or "failed"';
  if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 200)) return 'note must be a string of at most 200 characters';
  if (b.result === 'failed' && !b.note) return 'a failed report needs a note saying why';
  return { version: b.version, result: b.result, ...(b.note ? { note: b.note as string } : {}) };
}

/**
 * hermes reports what it did for the version it read. 'missing' and 'stale'
 * (the family edited again since) are refusals; null is a repeat.
 */
export function resolveEdit(edits: Edits, key: string, r: EditReport, at: number): Edits | null | 'missing' | 'stale' {
  const old = edits[key];
  if (!old) return 'missing';
  if (old.requestedAt !== r.version) return 'stale';
  const status = r.result === 'done' ? 'done' : 'failed';
  if (old.status !== 'pending') return old.status === status ? null : 'stale';
  const { note: _n, ...rest } = old;
  const edit: Edit = { ...rest, status, updatedAt: at };
  if (status === 'failed' && r.note) edit.note = r.note;
  return { ...edits, [key]: edit };
}

/** What the feed shows of one event, enough to tell it caught up. */
export interface FeedEntry { date: string; start: string | null; end?: string; title: string; key?: string }

/**
 * Drop what no longer needs to be laid over the feed: a done edit once the feed
 * shows the event as `to` (by its key, or a same-day same-time same-title entry
 * when hermes had to re-create it), and any edit whose days have both passed.
 * `feed` is the month panel; null (no calendar yet) settles nothing but the past.
 */
export function settleEdits(edits: Edits, feed: FeedEntry[] | null, today: string): Edits | null {
  const keep = Object.values(edits).filter((e) => {
    if (e.from.date < today && e.to.date < today) return false;
    if (e.status !== 'done' || !feed) return true;
    const caught = feed.some((f) => f.date === e.to.date && f.start === e.to.start && f.title === e.to.title
      && (f.key === e.key ? (f.end ?? null) === (e.to.end ?? null) : true));
    return !caught;
  });
  return keep.length === Object.keys(edits).length ? null : Object.fromEntries(keep.map((e) => [e.key, e]));
}

/** Pending first (oldest request first), then by day. What hermes and the board read. */
export function editList(edits: Edits): Edit[] {
  const rank = (e: Edit) => (e.status === 'pending' ? 0 : 1);
  return Object.values(edits).sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.requestedAt - b.requestedAt : a.to.date.localeCompare(b.to.date)));
}

/** Parses saved edits, dropping anything malformed. */
export function reviveEdits(raw: unknown): Edits {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Edits = {};
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    const e = v as Record<string, unknown> | null;
    if (!e || typeof e !== 'object' || e.key !== key) continue;
    const r = parseEdit(e);
    if (typeof r === 'string') continue;
    if (e.status !== 'pending' && e.status !== 'done' && e.status !== 'failed') continue;
    const edit: Edit = {
      ...r, status: e.status,
      requestedAt: typeof e.requestedAt === 'number' ? e.requestedAt : 0,
      updatedAt: typeof e.updatedAt === 'number' ? e.updatedAt : 0,
    };
    if (typeof e.note === 'string' && e.note.length <= 200) edit.note = e.note;
    out[key] = edit;
  }
  return out;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const when = (f: EventFields) => {
  const wd = WEEKDAYS[new Date(`${f.date}T12:00:00+09:00`).getUTCDay()];
  return `${wd} ${f.date}${f.start ? ` ${f.start}${f.end ? `–${f.end}` : ''}` : ' (all day)'}`;
};

/** What the board tells hermes when edits are waiting (one message for all of them). */
export function editsMessage(list: Edit[]): string {
  const lines = list.map((e) => `- "${e.from.title}" on ${when(e.from)}${e.from.repeats ? ' (one day of a repeating event: change only that day)' : ''} → "${e.to.title}" on ${when(e.to)}`);
  return 'From the kitchen board: the family changed events on the family calendar from the board. '
    + 'Use your eva-events skill: run `eva_events.py edits`, make each calendar entry match, and report each with `edit-done` or `edit-failed`.\n'
    + lines.join('\n');
}
