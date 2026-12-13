// Rewriting one calendar resource for an edit from the month sheet (ASC-168).
// Pure: iCalendar text in, iCalendar text out, so the CalDAV client
// (caldav.ts) only moves bytes. ical.js does the parsing and the writing.
//
// An event is found by the board's key (calendar.ts Entry.key): its UID, plus
// "@<ms>" of the original start for one occurrence of a repeating event.
//  - A single event: its DTSTART/DTEND/SUMMARY change in place.
//  - An occurrence that already has an override (RECURRENCE-ID): that changes.
//  - Any other occurrence: a new override is added for that day only — a copy
//    of the series' event without its RRULE/RDATE/EXDATE, with RECURRENCE-ID
//    written exactly as the series' DTSTART is (same zone or date form), as
//    RFC 5545 requires for clients to match it. The series is never touched.
// Times are written as UTC ("…Z"), which needs no VTIMEZONE and shows in every
// client's local time; Japan has no DST, so nothing drifts. SEQUENCE goes up
// and DTSTAMP/LAST-MODIFIED are now, so phones take the change.

import ICAL from 'ical.js';
import type { EventFields } from './edits.ts';

const DAY = 86_400_000;

/** A floating time (no zone) is read as Tokyo, like calendar.ts. */
function toMs(t: ICAL.Time): number {
  const tzid = t.zone?.tzid;
  if (tzid && tzid !== 'floating') return t.toJSDate().getTime();
  const p = (n: number) => String(n).padStart(2, '0');
  return Date.parse(`${t.year}-${p(t.month)}-${p(t.day)}T${p(t.hour)}:${p(t.minute)}:${p(t.second)}+09:00`);
}

const utc = (ms: number) => ICAL.Time.fromJSDate(new Date(ms), true);
const tokyoMs = (date: string, hm: string) => { const [h, m] = hm.split(':').map(Number); return Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+09:00`); };

/** Replace a property with a fresh one holding `t` (a DATE or a UTC DATE-TIME), dropping any TZID. */
function setTime(c: ICAL.Component, name: string, t: ICAL.Time): void {
  c.removeAllProperties(name);
  const p = new ICAL.Property(name, c);
  if (t.isDate) p.resetType('date');
  p.setValue(t);
  c.addProperty(p);
}

/** The key's parts: UID, and the occurrence's original start (ms) when it has one. */
export function splitKey(key: string): { uid: string; occurrence: number | null } {
  const i = key.lastIndexOf('@');
  const tail = i > 0 ? key.slice(i + 1) : '';
  return /^-?\d+$/.test(tail) ? { uid: key.slice(0, i), occurrence: Number(tail) } : { uid: key, occurrence: null };
}

/** RECURRENCE-ID for an occurrence starting at `ms`, in the same form as the series' DTSTART. */
function recurrenceId(master: ICAL.Time, ms: number): ICAL.Time {
  if (master.isDate) return ICAL.Time.fromDateString(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date(ms)));
  const tzid = master.zone?.tzid;
  if (!tzid || tzid === 'floating') {
    // Floating series: the same wall-clock time, read as Tokyo.
    const d = new Date(ms + 9 * 3600_000);
    return ICAL.Time.fromData({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() });
  }
  if (tzid === 'UTC' || tzid === 'Z') return utc(ms);
  return utc(ms).convertToZone(master.zone!);
}

/**
 * The resource with the event named by `key` changed to `to`, or 'missing'
 * when the resource doesn't hold it. `now` stamps the change.
 */
export function applyEdit(ics: string, key: string, to: EventFields, now: Date): string | 'missing' {
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);
  const { uid, occurrence } = splitKey(key);
  const events = root.getAllSubcomponents('vevent').filter((c) => String(c.getFirstPropertyValue('uid') ?? '') === uid);
  if (!events.length) return 'missing';
  const master = events.find((c) => !c.hasProperty('recurrence-id')) ?? null;

  let target: ICAL.Component | null = null;
  if (occurrence == null) {
    target = master ?? (events.length === 1 ? events[0] : null);
  } else {
    target = events.find((c) => c.hasProperty('recurrence-id') && toMs(c.getFirstPropertyValue('recurrence-id') as ICAL.Time) === occurrence) ?? null;
    if (!target) {
      if (!master || !(master.hasProperty('rrule') || master.hasProperty('rdate'))) return 'missing';
      target = new ICAL.Component(ICAL.parse(master.toString()));
      for (const n of ['rrule', 'rdate', 'exdate', 'exrule']) target.removeAllProperties(n);
      const rid = recurrenceId(master.getFirstPropertyValue('dtstart') as ICAL.Time, occurrence);
      const p = new ICAL.Property('recurrence-id', target);
      if (rid.isDate) p.resetType('date');
      p.setValue(rid);
      if (!rid.isDate && rid.zone?.tzid && !['UTC', 'Z', 'floating'].includes(rid.zone.tzid)) p.setParameter('tzid', rid.zone.tzid);
      target.addProperty(p);
      root.addSubcomponent(target);
    }
  }
  if (!target) return 'missing';

  target.removeAllProperties('duration');
  if (to.start == null) {
    setTime(target, 'dtstart', ICAL.Time.fromDateString(to.date));
    setTime(target, 'dtend', ICAL.Time.fromDateString(new Date(Date.parse(`${to.date}T00:00:00Z`) + DAY).toISOString().slice(0, 10)));
  } else {
    const s = tokyoMs(to.date, to.start);
    setTime(target, 'dtstart', utc(s));
    if (to.end) setTime(target, 'dtend', utc(tokyoMs(to.date, to.end)));
    else target.removeAllProperties('dtend');
  }
  target.updatePropertyWithValue('summary', to.title);
  const seq = Number(target.getFirstPropertyValue('sequence') ?? 0);
  target.updatePropertyWithValue('sequence', Number.isFinite(seq) ? seq + 1 : 1);
  setTime(target, 'dtstamp', utc(now.getTime()));
  setTime(target, 'last-modified', utc(now.getTime()));
  return root.toString();
}
