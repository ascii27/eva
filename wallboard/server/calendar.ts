// The family's day: an iCloud published calendar (webcal) merged with the fixed
// routine (routine.ts), published as the panels the board renders —
// `schedule` (today) and `tomorrow` as event lists (CLAUDE.md "Data"),
// `leave-by`, `bedtime` and `occasions`. The server owns all five; a hermes push to any is
// overwritten.
//
// The URL is a capability: anyone holding it can read the calendar. It lives
// only in /etc/wallboard.env on the VM and is never logged.
//
// Parsing is ical.js (timezones from the feed's own VTIMEZONEs, RRULE/EXDATE,
// RECURRENCE-ID overrides). Events arrive in Los Angeles, Tokyo and fixed-offset
// zones; everything is shown in Tokyo time. Japan has no DST, so a Tokyo day is
// always [YYYY-MM-DDT00:00+09:00, +24h).

import ICAL from 'ical.js';
import { bedtimeFor, leaveByFor, type LeaveBy } from './routine.ts';
import { comingUp, isBirthday, schoolKind, type Occasion } from './occasions.ts';

/** One event, the shape Eva pushes too: `{ id, who, start, end?, title, icon, bring? }`. */
export interface Entry {
  id: string;
  /** "H:MM" Tokyo time, or null for an all-day event. */
  start: string | null;
  end?: string;
  allDay?: true;
  title: string;
  who: string[];
  /** A key in web/icons.js, guessed from the title (iconOf). */
  icon: string;
  sub: string;
  /**
   * The calendar entry's stable identity (ASC-168): its UID, plus the
   * occurrence's original start for a repeating one. Survives a change of
   * title, time or day, so an alarm setting or an edit follows the event.
   */
  key?: string;
}

export interface CalendarPanels {
  schedule: Entry[];
  /** Tomorrow's events with the school run folded in; bedtime left out. */
  tomorrow: Entry[];
  'leave-by': LeaveBy | null;
  /** Same shape as leave-by; the board counts down to it in the 30 min before. */
  bedtime: LeaveBy;
  /** The countdown tile's rotation: next birthday, holiday, school event (occasions.ts). */
  occasions: Occasion[];
  /** The month sheet (ASC-41): every calendar event from the 1st of last month to the end of next month. */
  month: MonthEntry[];
  /** The routine's timed things from today to the end of next month (ASC-168), for the month sheet's day list and its alarms. */
  routine: RoutineItem[];
}

/** The school run or bedtime on one day. `key` is what its alarm setting is stored under. */
export interface RoutineItem {
  date: string;
  id: 'leave' | 'bedtime';
  key: string;
  start: string;
  title: string;
  who: string[];
  icon: string;
}

/** One day's event on the month sheet. A multi-day all-day event repeats on each of its days. */
export interface MonthEntry {
  /** "2026-11-26", the Tokyo day it is shown on. */
  date: string;
  /** "H:MM" Tokyo time, or null for an all-day event. */
  start: string | null;
  end?: string;
  allDay?: true;
  title: string;
  who: string[];
  icon: string;
  /** The event's stable identity (Entry.key). */
  key: string;
  /** One occurrence of a repeating event: an edit changes this day only. */
  repeats?: true;
  /** An all-day event over several days: shown on each, edited in the calendar app. */
  span?: true;
}

const TZ = 'Asia/Tokyo';
const DAY = 86_400_000;

/** "2026-11-15" for the Tokyo calendar day containing `d`. */
export function tokyoDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function tokyoHM(d: Date): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const h = Number(p.find((x) => x.type === 'hour')!.value);
  return `${h}:${p.find((x) => x.type === 'minute')!.value}`;
}

const midnight = (date: string) => Date.parse(`${date}T00:00:00+09:00`);

/** A floating time (no zone) is read as Tokyo, not as the VM's UTC. */
function toMs(t: ICAL.Time): number {
  const tzid = t.zone?.tzid;
  if (tzid && tzid !== 'floating') return t.toJSDate().getTime();
  const p = (n: number) => String(n).padStart(2, '0');
  return Date.parse(`${t.year}-${p(t.month)}-${p(t.day)}T${p(t.hour)}:${p(t.minute)}:${p(t.second)}+09:00`);
}

// Who an event is for, from its title. Titles are mostly Japanese; "キッズ"
// (kids) means both girls.
const WHO: [RegExp, string[]][] = [
  [/まりこ|マリコ|mariko/i, ['mariko']],
  [/さりな|サリナ|sarina/i, ['sarina']],
  [/のぞみ|ノゾミ|nozomi/i, ['nozomi']],
  [/マイケル|michael/i, ['michael']],
  [/キッズ|kids|girls/i, ['mariko', 'sarina']],
];
const ORDER = ['mariko', 'sarina', 'nozomi', 'michael'];
const ordered = (ids: Iterable<string>) => { const s = new Set(ids); return ORDER.filter((i) => s.has(i)); };

export function whoOf(title: string): string[] {
  const out = new Set<string>();
  for (const [re, ids] of WHO) if (re.test(title)) ids.forEach((i) => out.add(i));
  return ordered(out);
}

/** One invitee as the feed lists them: display name (CN) and address, lower-cased. */
export interface Attendee { name: string; email: string }

/**
 * Who was invited to an event: its ATTENDEEs, minus anyone who declined, any
 * non-participant, and the organizer — the parent who put a lesson in the
 * calendar and invited the child is not themselves going to it.
 */
function attendeesOf(c: ICAL.Component): Attendee[] {
  const addr = (v: unknown) => String(v ?? '').replace(/^mailto:/i, '').trim().toLowerCase();
  const organizer = addr(c.getFirstPropertyValue('organizer'));
  const out: Attendee[] = [];
  for (const p of c.getAllProperties('attendee')) {
    const email = addr(p.getFirstValue());
    if (String(p.getParameter('partstat') ?? '').toUpperCase() === 'DECLINED') continue;
    if (String(p.getParameter('role') ?? '').toUpperCase() === 'NON-PARTICIPANT') continue;
    if (organizer && email === organizer) continue;
    out.push({ name: String(p.getParameter('cn') ?? '').trim(), email });
  }
  return out;
}

/**
 * `CALENDAR_PEOPLE`: `address=id` pairs, comma or space separated, for
 * invitees whose name and address don't say who they are (a child's Apple ID).
 * Addresses are personal, so this lives in /etc/wallboard.env, not in git.
 */
export function parsePeople(spec: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of (spec ?? '').split(/[\s,]+/)) {
    const i = pair.lastIndexOf('=');
    if (i > 0) out.set(pair.slice(0, i).replace(/^mailto:/i, '').toLowerCase(), pair.slice(i + 1).trim().toLowerCase());
  }
  return out;
}

/** Household id for one invitee: the configured address first, then their name, then the address itself. */
export function personOf(a: Attendee, people: Map<string, string> = new Map()): string | null {
  const mapped = people.get(a.email);
  if (mapped) return mapped;
  for (const s of [a.name, a.email.split('@')[0]]) {
    const ids = whoOf(s);
    if (ids.length === 1) return ids[0];
  }
  return null;
}

/**
 * Who an event is for: everyone invited that we can place, plus anyone the
 * title names. Invitees are the real answer (ASC-30); the title still counts,
 * so an uninvited "キッズ" event, or one shared from outside the family, keeps
 * its people.
 */
export function whoFor(title: string, attendees: Attendee[], people?: Map<string, string>): string[] {
  const ids = new Set(whoOf(title));
  const extra: string[] = [];
  for (const a of attendees) {
    const id = personOf(a, people);
    if (!id) continue;
    if (ORDER.includes(id)) ids.add(id);
    else if (!extra.includes(id)) extra.push(id);
  }
  return [...ordered(ids), ...extra];
}

// Which icon a calendar title gets; the board falls back to a calendar.
const ICON: [RegExp, string][] = [
  [/水泳|スイミング|プール|swim/i, 'swim'],
  [/ピアノ|piano|music|レッスン/i, 'music'],
  [/歯医者|歯科|dentist/i, 'tooth'],
  [/テニス|tennis/i, 'tennis'],
  [/お迎え|迎え|pick ?up/i, 'car'],
  [/仕事|会社|出社|office|work/i, 'work'],
];
export function iconOf(title: string): string {
  return ICON.find(([re]) => re.test(title))?.[1] ?? 'calendar';
}

function subOf(location: string | null): string {
  const first = (location ?? '').split(/\n|\\n/)[0].trim();
  return first.length > 40 ? `${first.slice(0, 39)}…` : first;
}

interface Occurrence { key: string; start: number; end: number; allDay: boolean; startDate: string; endDate: string; title: string; location: string | null; recurring: boolean; attendees: Attendee[] }

/** Every occurrence overlapping [from, to), recurring events expanded. */
function occurrences(ics: string, from: number, to: number): Occurrence[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);

  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Component[] = [];
  for (const c of root.getAllSubcomponents('vevent')) {
    if (c.hasProperty('recurrence-id')) exceptions.push(c);
    else masters.set(String(c.getFirstPropertyValue('uid')), new ICAL.Event(c));
  }
  for (const c of exceptions) {
    const m = masters.get(String(c.getFirstPropertyValue('uid')));
    if (m) m.relateException(c);
    else masters.set(`${c.getFirstPropertyValue('uid')}#${c.getFirstPropertyValue('recurrence-id')}`, new ICAL.Event(c));
  }

  const out: Occurrence[] = [];
  const push = (item: ICAL.Event, s: ICAL.Time, e: ICAL.Time | null, recurring = false, occurrence: ICAL.Time | null = null) => {
    if (String(item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    const allDay = s.isDate;
    const start = allDay ? midnight(s.toString()) : toMs(s);
    // All-day DTEND is exclusive; a missing one means a single day.
    const end = e ? (allDay ? midnight(e.toString()) : toMs(e)) : allDay ? start + DAY : start;
    if (end <= from && !(end === start && start >= from)) return;
    if (start >= to) return;
    // The occurrence's original start, for a repeating event or a detached override.
    const rid = occurrence ?? item.component.getFirstPropertyValue('recurrence-id');
    const uid = String(item.component.getFirstPropertyValue('uid') ?? '');
    out.push({
      key: rid ? `${uid}@${toMs(rid as ICAL.Time)}` : uid,
      start,
      end,
      allDay,
      startDate: allDay ? s.toString() : tokyoDate(new Date(start)),
      endDate: allDay ? tokyoDate(new Date(end - 1)) : tokyoDate(new Date(start)),
      title: (item.summary ?? '').trim() || '(no title)',
      location: item.location ?? null,
      recurring,
      attendees: attendeesOf(item.component),
    });
  };

  for (const ev of masters.values()) {
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) { push(ev, ev.startDate, ev.endDate); continue; }
    const it = ev.iterator();
    for (let n = 0, t = it.next(); t && n < 10_000; n++, t = it.next()) {
      if (toMs(t) >= to) break;
      const d = ev.getOccurrenceDetails(t);
      push(d.item, d.startDate, d.endDate, true, d.recurrenceId);
    }
  }
  return out;
}

const hmKey = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

/**
 * The day's panels for the Tokyo day containing `now`: the calendar (if any)
 * merged with the routine (routine.ts). The leave-by is its own panel — the
 * board folds it into the schedule itself, inside its window.
 */
export function calendarPanels(ics: string | null, now: Date, people?: Map<string, string>): Omit<CalendarPanels, 'month' | 'routine'> {
  const today = tokyoDate(now);
  const t0 = midnight(today);
  const tomorrow = tokyoDate(new Date(t0 + DAY + 1));
  // A year ahead, so birthdays are in reach of the countdown tile.
  const occ = ics ? occurrences(ics, t0, t0 + 367 * DAY) : [];

  const entry = (o: Occurrence): Entry => {
    const start = o.allDay ? null : tokyoHM(new Date(o.start));
    const e: Entry = { id: `${o.startDate}-${start ?? 'allday'}-${o.title}`, start, title: o.title, who: whoFor(o.title, o.attendees, people), icon: iconOf(o.title), sub: subOf(o.location), key: o.key };
    // A same-day end only; past midnight the default (start + 60) is the better guess.
    if (!o.allDay && o.end > o.start && tokyoDate(new Date(o.end - 1)) === o.startDate) e.end = tokyoHM(new Date(o.end));
    if (o.allDay) e.allDay = true;
    return e;
  };
  const byStart = (a: Occurrence, b: Occurrence) => a.start - b.start || a.title.localeCompare(b.title);

  // Today: all-day events covering today first, then timed events starting today.
  const allDay = occ.filter((o) => o.allDay && o.startDate <= today && o.endDate >= today).sort(byStart);
  const timed = occ.filter((o) => !o.allDay && o.startDate === today).sort(byStart);
  const bed = bedtimeFor(today);
  const bedEntry: Entry = { id: 'bedtime', start: bed.at, title: bed.title, who: bed.who, icon: 'moon', sub: '' };
  const timedEntries = [...timed.map(entry), bedEntry].sort((a, b) => hmKey(a.start!) - hmKey(b.start!));
  const schedule = [...allDay.map(entry), ...timedEntries];

  // Tomorrow, for the after-dinner card and the night view's first commitment:
  // all-day events, then timed ones with the school run among them. Bedtime
  // is routine, not a commitment, so it stays out.
  const tAllDay = occ.filter((o) => o.allDay && o.startDate <= tomorrow && o.endDate >= tomorrow).sort(byStart).map(entry);
  const tTimed = occ.filter((o) => !o.allDay && o.startDate === tomorrow).sort(byStart).map(entry);
  const leaveTomorrow = leaveByFor(tomorrow);
  if (leaveTomorrow) tTimed.push({ id: `school-${tomorrow}`, start: leaveTomorrow.at, title: 'School', who: leaveTomorrow.who, icon: 'bag', sub: '' });
  tTimed.sort((a, b) => hmKey(a.start!) - hmKey(b.start!));

  const birthdays = occ.filter((o) => isBirthday(o.title)).map((o) => {
    const w = whoFor(o.title, o.attendees, people);
    return { date: o.startDate, title: o.title, who: w.length === 1 ? w[0] : undefined };
  });

  const school = occ.filter((o) => !o.recurring && !isBirthday(o.title) && schoolKind(o.title))
    .map((o) => ({ date: o.startDate, title: o.title }));

  return {
    schedule,
    tomorrow: [...tAllDay, ...tTimed],
    'leave-by': leaveByFor(today),
    bedtime: { label: 'Bedtime', who: bed.who, at: bed.at },
    occasions: comingUp(today, birthdays, school),
  };
}

/** "2026-11" → the first day of the month `delta` months away, "2026-12-01". */
function monthStart(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * The month sheet's events (ASC-41): the family calendar only — no routine
 * (school run, bedtime) — from the 1st of last month to the end of next month,
 * Tokyo days. A multi-day all-day event appears on each of its days in range;
 * a timed event on the day it starts. Sorted by day, all-day first, then time.
 */
export function monthPanel(ics: string | null, now: Date, people?: Map<string, string>): MonthEntry[] {
  if (!ics) return [];
  const ym = tokyoDate(now).slice(0, 7);
  const first = monthStart(ym, -1), after = monthStart(ym, 2);
  const occ = occurrences(ics, midnight(first), midnight(after));
  const out: (MonthEntry & { ms: number })[] = [];
  for (const o of occ) {
    const base: Pick<MonthEntry, 'title' | 'who' | 'icon' | 'key' | 'repeats'> = { title: o.title, who: whoFor(o.title, o.attendees, people), icon: iconOf(o.title), key: o.key };
    if (o.recurring) base.repeats = true;
    if (o.allDay) {
      const span = o.end - o.start > DAY ? { span: true as const } : {};
      for (let t = Math.max(o.start, midnight(first)); t < o.end && t < midnight(after); t += DAY) {
        out.push({ date: tokyoDate(new Date(t)), start: null, allDay: true, ...base, ...span, ms: o.start });
      }
      continue;
    }
    if (o.startDate < first || o.startDate >= after) continue;
    const e: MonthEntry & { ms: number } = { date: o.startDate, start: tokyoHM(new Date(o.start)), ...base, ms: o.start };
    if (o.end > o.start && tokyoDate(new Date(o.end - 1)) === o.startDate) e.end = tokyoHM(new Date(o.end));
    out.push(e);
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || Number(!!b.allDay) - Number(!!a.allDay) || a.ms - b.ms || a.title.localeCompare(b.title));
  return out.map(({ ms: _, ...e }) => e);
}

/**
 * The routine (school run, bedtime) from today to the end of next month: the
 * month sheet lists it under each day so its alarms can be seen and changed
 * there. Keys match the board's alarm keys ("leave@2026-12-14").
 */
export function routinePanel(now: Date): RoutineItem[] {
  const today = tokyoDate(now);
  const after = monthStart(today.slice(0, 7), 2);
  const out: RoutineItem[] = [];
  for (let t = midnight(today); ; t += DAY) {
    const date = tokyoDate(new Date(t + 1));
    if (date >= after) break;
    const lb = leaveByFor(date);
    if (lb) out.push({ date, id: 'leave', key: `leave@${date}`, start: lb.at, title: lb.label, who: lb.who, icon: 'bag' });
    const bed = bedtimeFor(date);
    out.push({ date, id: 'bedtime', key: `bedtime@${date}`, start: bed.at, title: bed.title, who: bed.who, icon: 'moon' });
  }
  return out;
}

/**
 * After each fetch, say how much of the calendar is attributed by invitation,
 * so a feed that stops carrying attendees (or a new invitee nobody mapped) is
 * visible in the journal. Counts only: names and addresses stay out of logs.
 */
let lastAttendeeLog = '';
function logAttendees(ics: string, people?: Map<string, string>): void {
  try {
    const root = new ICAL.Component(ICAL.parse(ics));
    const events = root.getAllSubcomponents('vevent');
    const unplaced = new Set<string>();
    let invited = 0;
    for (const c of events) {
      const as = attendeesOf(c);
      if (as.length) invited++;
      for (const a of as) if (!personOf(a, people)) unplaced.add(a.email || a.name);
    }
    const line = `[calendar] ${events.length} events, ${invited} with invitees, ${unplaced.size} invitee(s) not matched to anyone (CALENDAR_PEOPLE)`;
    if (line !== lastAttendeeLog) { lastAttendeeLog = line; console.log(line); }
  } catch { /* recompute reports parse errors */ }
}

/** webcal:// is just https:// with a different scheme. */
export const httpsUrl = (url: string) => url.replace(/^webcals?:\/\//i, 'https://');

/**
 * Fetch every `fetchMs`; recompute every minute from the last good copy, so
 * the day rolls over at midnight without waiting for a fetch. A failed fetch
 * keeps the last copy: an absent panel would fall back to dummy events.
 */
export function startCalendar(url: string | undefined, fetchMs: number, publish: (name: keyof CalendarPanels, data: unknown) => void, people?: Map<string, string>): { refresh: () => void } {
  let ics: string | null = null;
  const last: Record<string, string> = {};
  const recompute = () => {
    // With a URL, wait for the first fetch rather than publish a calendar-less day.
    if (url && ics == null) return;
    try {
      const t = new Date();
      const p = { ...calendarPanels(ics, t, people), month: monthPanel(ics, t, people), routine: routinePanel(t) };
      for (const name of ['schedule', 'tomorrow', 'leave-by', 'bedtime', 'occasions', 'month', 'routine'] as const) {
        const key = JSON.stringify(p[name]);
        if (key !== last[name]) { last[name] = key; publish(name, p[name]); }
      }
    } catch (e) {
      console.error('[calendar] parse failed:', e instanceof Error ? e.message : e);
    }
  };
  const fetchIcs = async (src: string) => {
    try {
      const r = await fetch(httpsUrl(src), { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      ics = await r.text();
      logAttendees(ics, people);
      recompute();
    } catch (e) {
      // Never log the URL: it is the calendar's only secret.
      const cause = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
      console.error(`[calendar] fetch failed: ${cause}`);
    }
  };
  setInterval(recompute, 60_000).unref();
  if (!url) { recompute(); return { refresh: recompute }; }
  void fetchIcs(url);
  setInterval(() => fetchIcs(url), fetchMs).unref();
  // After the board writes the calendar (ASC-168): fetch now, then again in a
  // minute, since the published feed can lag the change.
  return { refresh: () => { void fetchIcs(url); setTimeout(() => void fetchIcs(url), 60_000).unref(); } };
}
