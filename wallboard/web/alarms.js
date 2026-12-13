// Events and their alarms on the month sheet (ASC-168): pure policy, no DOM.
//
// Alarms: every timed thing has the two-stage alarm of ASC-167 unless the
// family changed it for that one event (`server.alarms`, server/alarms.ts):
// the warning some minutes before (or none) and the alarm at the start (or not).
//
// Edits: a change the family made on the board is laid over the calendar feed
// at once (`withEdits`), while the server writes it to the family calendar and
// the published feed catches up (server/edits.ts, server/caldav.ts). Entries are matched by `key`, the event's stable identity.

import { addDays } from './month.js';

export const WARNING_CHOICES = [5, 10, 15, 30, 60];
export const DEFAULT_WARNING = 15;
export const DEFAULT_ALARM = { warning: DEFAULT_WARNING, alarm: true };
/** Time steps in the editor. */
export const TIME_STEP = 15;

const p2 = (n) => String(n).padStart(2, '0');
export const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm ?? '')); return m ? +m[1] * 60 + +m[2] : null; };
export const toHM = (min) => `${Math.floor(min / 60)}:${p2(min % 60)}`;

/** One event's alarm setting: what the family set, else the default. */
export function alarmOf(alarms, key) {
  const a = key ? alarms?.[key] : null;
  return a ? { warning: a.warning ?? null, alarm: a.alarm !== false } : { ...DEFAULT_ALARM };
}

export const isDefaultAlarm = (a) => a.warning === DEFAULT_WARNING && a.alarm === true;

/** When each stage goes off for an event starting at `start` ("H:MM"): "H:MM" or null for off. */
export function alarmTimes(start, setting) {
  const s = toMin(start);
  if (s == null) return { warning: null, alarm: null };
  return {
    warning: setting.warning == null ? null : toHM(Math.max(0, s - setting.warning)),
    alarm: setting.alarm ? toHM(s) : null,
  };
}

/** The day list's one line about an event's alarms. */
export function alarmLine(start, setting) {
  const t = alarmTimes(start, setting);
  if (!t.warning && !t.alarm) return 'No alarms';
  const parts = [];
  if (t.warning) parts.push(`Warning ${t.warning}`);
  if (t.alarm) parts.push(`Alarm ${t.alarm}`);
  return parts.join(' · ');
}

/** "15 min before", "1 hour before", or "Off". */
export const warningLabel = (w) => (w == null ? 'Off' : w === 60 ? '1 hour' : `${w} min`);

const byTime = (a, b) => Number(!!b.allDay) - Number(!!a.allDay) || (toMin(a.start) ?? 0) - (toMin(b.start) ?? 0) || String(a.title).localeCompare(String(b.title));

/** An entry as an edit's `to` makes it, keeping what the edit doesn't touch. */
function edited(base, edit) {
  const t = edit.to;
  const out = { ...base, date: t.date, start: t.start, title: t.title, edit: { status: edit.status, note: edit.note ?? null } };
  if (t.end) out.end = t.end; else delete out.end;
  if (t.start == null) out.allDay = true; else delete out.allDay;
  return out;
}

/**
 * Lay the board's edits over dated entries (the `month` panel): the edited
 * event leaves its old day and shows as `to`, flagged with `edit` so the sheet
 * can say it is being saved. An edit whose `to` the feed already shows (someone
 * re-created the event under a new key) adds nothing, so nothing doubles.
 */
export function withEdits(entries, edits) {
  const list = Array.isArray(entries) ? entries : [];
  if (!edits?.length) return list;
  const byKey = new Map(edits.map((e) => [e.key, e]));
  const out = [];
  const seen = new Set();
  for (const e of list) {
    const ed = e?.key ? byKey.get(e.key) : null;
    if (!ed) { out.push(e); continue; }
    // A multi-day event repeats per day; the board never edits those, so the first one stands for it.
    if (seen.has(e.key)) continue;
    seen.add(e.key);
    out.push(edited(e, ed));
  }
  for (const ed of edits) {
    if (seen.has(ed.key)) continue;
    const t = ed.to;
    if (list.some((e) => e.date === t.date && e.start === t.start && e.title === t.title)) continue;
    // The feed no longer has it under this key (moved out of range, or between fetches): draw it from the edit.
    out.push(edited({ key: ed.key, who: ed.from.who ?? [], icon: ed.from.icon ?? 'calendar', ...(ed.from.repeats ? { repeats: true } : {}) }, ed));
  }
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)) || byTime(a, b));
}

/** The same, for one day's list without dates (`schedule`, `tomorrow`). */
export function withEditsOn(list, edits, date) {
  if (!Array.isArray(list) || !edits?.length) return list;
  const dated = list.map((e) => ({ ...e, date }));
  // Keep entries without a key (the routine) in place by time, as the server sorted them.
  return withEdits(dated, edits).filter((e) => e.date === date).map(({ date: _d, ...e }) => e);
}

/** The editor's starting point for an entry: its fields as the board shows them. */
export function draftOf(e) {
  return { date: e.date, start: e.allDay ? null : e.start, end: e.allDay ? null : (e.end ?? null), title: e.title };
}

/** Move a draft's start by `delta` minutes, on its own: never to or past the end, inside the day. */
export function shiftStart(d, delta) {
  const s = toMin(d.start);
  if (s == null) return d;
  const e = toMin(d.end);
  const latest = e != null ? e - TIME_STEP : 24 * 60 - TIME_STEP;
  return { ...d, start: toHM(Math.max(0, Math.min(latest, s + delta))) };
}

/** Move a draft's end by `delta`, never to or before the start; with no end, from start + 1 h. */
export function shiftEnd(d, delta) {
  const s = toMin(d.start);
  if (s == null) return d;
  const e = toMin(d.end) ?? s + 60;
  const ne = Math.max(s + TIME_STEP, Math.min(24 * 60 - 1, e + delta));
  return { ...d, end: toHM(ne) };
}

/** Move a draft's day by `n`, never before `today`. */
export function shiftDay(d, n, today) {
  const next = addDays(d.date, n);
  return next < today ? d : { ...d, date: next };
}

const norm = (d) => ({ date: d.date, start: d.start ?? null, end: d.end ?? null, title: String(d.title ?? '').trim().replace(/\s+/g, ' ') });
export const sameDraft = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

/** The body the board posts: `from` is the event as the feed had it, `to` the draft. */
export function editBody(entry, original, draft) {
  const to = norm(draft);
  const from = norm(original);
  const strip = (f) => { const o = { date: f.date, start: f.start, title: f.title }; if (f.end) o.end = f.end; return o; };
  return {
    key: entry.key,
    from: { ...strip(from), who: entry.who ?? [], icon: entry.icon ?? 'calendar', ...(entry.repeats ? { repeats: true } : {}) },
    to: strip(to),
  };
}

/** What the editor says about the event's edit, if any. */
export function editStatus(edit) {
  if (!edit) return null;
  if (edit.status === 'pending') return { cls: 'pending', text: 'Saving to the family calendar…' };
  if (edit.status === 'done') return { cls: 'done', text: 'Saved on the family calendar' };
  return { cls: 'failed', text: edit.note ? `Couldn’t save: ${edit.note}` : 'Couldn’t save it to the calendar' };
}
