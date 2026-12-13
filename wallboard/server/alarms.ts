// Per-event alarms (ASC-168): each timed thing on the board (a calendar event,
// the school run, bedtime) gets the two-stage alarm of ASC-167 by default — a
// warning 15 minutes before and the alarm at the start. The family can change
// that for one event on the month sheet: warn earlier or later, or not at all,
// and switch the alarm at the start off. Pure, like state.ts, which stores them.
//
// Stored by the event's key (calendar.ts Entry.key: its UID, plus the original
// start for a repeating one; "leave@YYYY-MM-DD" / "bedtime@YYYY-MM-DD" for the
// routine), so a setting follows an event that moves. Only settings that
// differ from the default are kept; each carries the day it is for, so the
// board can forget it once that day has passed.

export const WARNING_CHOICES = [5, 10, 15, 30, 60] as const;
export const DEFAULT_WARNING = 15;

export interface AlarmSetting {
  /** Minutes before the start for the warning; null is no warning. */
  warning: number | null;
  /** The alarm at the start time. */
  alarm: boolean;
}

export interface StoredAlarm extends AlarmSetting {
  /** "YYYY-MM-DD": the day the event is on, so a passed one can be pruned. */
  date: string;
}

export type Alarms = Record<string, StoredAlarm>;

export const DEFAULT_ALARM: AlarmSetting = { warning: DEFAULT_WARNING, alarm: true };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY_MAX = 300;

export const isDefault = (a: AlarmSetting) => a.warning === DEFAULT_WARNING && a.alarm === true;

/** One event's setting: what is stored, else the default. */
export function alarmOf(alarms: Alarms, key: string): AlarmSetting {
  const a = alarms[key];
  return a ? { warning: a.warning, alarm: a.alarm } : { ...DEFAULT_ALARM };
}

export interface AlarmChange extends AlarmSetting { key: string; date: string }

/** The board's `{key, date, warning, alarm}`. Returns the change or an error string. */
export function parseAlarm(body: unknown): AlarmChange | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected a JSON body';
  if (typeof b.key !== 'string' || !b.key || b.key.length > KEY_MAX) return `key must be a non-empty string of at most ${KEY_MAX} characters`;
  if (typeof b.date !== 'string' || !DAY.test(b.date)) return 'date must be YYYY-MM-DD';
  if (b.warning !== null && !(WARNING_CHOICES as readonly unknown[]).includes(b.warning)) return `warning must be null or one of ${WARNING_CHOICES.join(', ')}`;
  if (typeof b.alarm !== 'boolean') return 'alarm must be true or false';
  return { key: b.key, date: b.date, warning: b.warning as number | null, alarm: b.alarm };
}

/** Set one event's alarms. Back to the default forgets it. Null when nothing changes. */
export function setAlarm(alarms: Alarms, c: AlarmChange): Alarms | null {
  const old = alarms[c.key];
  if (isDefault(c)) {
    if (!old) return null;
    const next = { ...alarms };
    delete next[c.key];
    return next;
  }
  if (old && old.warning === c.warning && old.alarm === c.alarm && old.date === c.date) return null;
  return { ...alarms, [c.key]: { date: c.date, warning: c.warning, alarm: c.alarm } };
}

/** Forget settings for days that have passed. Null when nothing goes. */
export function pruneAlarms(alarms: Alarms, today: string): Alarms | null {
  const keep = Object.entries(alarms).filter(([, a]) => a.date >= today);
  return keep.length === Object.keys(alarms).length ? null : Object.fromEntries(keep);
}

/** Parses saved settings, dropping anything malformed. */
export function reviveAlarms(raw: unknown): Alarms {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Alarms = {};
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    const c = parseAlarm({ ...(v as object), key });
    if (typeof c !== 'string' && !isDefault(c)) out[key] = { date: c.date, warning: c.warning, alarm: c.alarm };
  }
  return out;
}
