// The countdown alarms' sound settings (ASC-124). Pure, tested.
//
// The board owns them (set on its Sound sheet); hermes may read and replace
// them too (/api/eva/sound). The sound library lives in web/sounds.js: the
// server only checks a sound id's shape, so a sound added there needs no
// server change, and an id the board doesn't know plays the default's sound.
//
// `default` always has both stages. Each alarm type overrides either stage's
// sound or level, or neither (null = same as default).

export type Stage = 'first' | 'final';
export const STAGES: Stage[] = ['first', 'final'];
export const ALARM_TYPES = ['leave', 'bedtime', 'event'] as const;
export type AlarmType = (typeof ALARM_TYPES)[number];

export interface Choice { sound: string; level: number }
export interface Override { sound: string | null; level: number | null }

export interface SoundSettings {
  default: Record<Stage, Choice>;
  leave: Record<Stage, Override>;
  bedtime: Record<Stage, Override>;
  event: Record<Stage, Override>;
}

export const LEVEL_MIN = 5, LEVEL_MAX = 100, LEVEL_STEP = 5;
const SOUND_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** Mirrors web/sounds.js DEFAULTS. Louder than ASC-32's chimes: the kids said those were easy to miss. */
export const DEFAULT_SOUND: SoundSettings = {
  default: { first: { sound: 'beep-boop', level: 55 }, final: { sound: 'music-box', level: 75 } },
  leave: { first: { sound: null, level: null }, final: { sound: null, level: null } },
  bedtime: { first: { sound: null, level: null }, final: { sound: null, level: null } },
  event: { first: { sound: null, level: null }, final: { sound: null, level: null } },
};

const isLevel = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= LEVEL_MIN && (v as number) <= LEVEL_MAX && (v as number) % LEVEL_STEP === 0;
const isSound = (v: unknown): v is string => typeof v === 'string' && SOUND_ID.test(v);

/**
 * Validates a whole settings object (a PUT replaces it). Returns it, or an
 * error string. Override types and stages may be left out: missing means "same
 * as default".
 */
export function parseSound(body: unknown): SoundSettings | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {"default": {...}, "leave"?, "bedtime"?, "event"?}';
  const levelErr = `must be a multiple of ${LEVEL_STEP} from ${LEVEL_MIN} to ${LEVEL_MAX}`;
  const out = structuredClone(DEFAULT_SOUND);
  const d = b.default as Record<string, unknown> | undefined;
  if (!d || typeof d !== 'object') return 'default: required';
  for (const st of STAGES) {
    const c = d[st] as Record<string, unknown> | undefined;
    if (!c || typeof c !== 'object') return `default.${st}: required`;
    if (!isSound(c.sound)) return `default.${st}.sound: must match ${SOUND_ID}`;
    if (!isLevel(c.level)) return `default.${st}.level: ${levelErr}`;
    out.default[st] = { sound: c.sound, level: c.level };
  }
  for (const t of ALARM_TYPES) {
    const o = b[t] as Record<string, unknown> | undefined;
    if (o == null) continue;
    if (typeof o !== 'object') return `${t}: must be an object`;
    for (const st of STAGES) {
      const c = o[st] as Record<string, unknown> | undefined;
      if (c == null) continue;
      if (typeof c !== 'object') return `${t}.${st}: must be an object`;
      if (c.sound != null && !isSound(c.sound)) return `${t}.${st}.sound: must match ${SOUND_ID} or be null`;
      if (c.level != null && !isLevel(c.level)) return `${t}.${st}.level: ${levelErr}, or null`;
      out[t][st] = { sound: (c.sound as string | undefined) ?? null, level: (c.level as number | undefined) ?? null };
    }
  }
  for (const k of Object.keys(b)) if (k !== 'default' && !(ALARM_TYPES as readonly string[]).includes(k)) return `${k}: not an alarm type (${ALARM_TYPES.join(', ')})`;
  return out;
}

/** A saved file's settings, falling back to the defaults field by field. */
export function reviveSound(raw: unknown): SoundSettings {
  const r = raw as Record<string, Record<string, Record<string, unknown>> | undefined> | null;
  const out = structuredClone(DEFAULT_SOUND);
  if (!r || typeof r !== 'object') return out;
  for (const st of STAGES) {
    const c = r.default?.[st];
    if (isSound(c?.sound)) out.default[st].sound = c.sound;
    if (isLevel(c?.level)) out.default[st].level = c.level;
  }
  for (const t of ALARM_TYPES) {
    for (const st of STAGES) {
      const c = r[t]?.[st];
      out[t][st] = { sound: isSound(c?.sound) ? c.sound : null, level: isLevel(c?.level) ? c.level : null };
    }
  }
  return out;
}
