// Alarm sounds and how loud they play (ASC-124). Pure: the sound library, the
// loudness levels, and which sound and level an alarm gets from the family's
// settings. chime.js does the synthesis and the "when"; app.js owns the Audio
// element. Tested under node like chime.js.
//
// Every sound is a note list for chime.js `render`, so a new one is a few lines
// of data here and a deploy — no audio files, nothing for Silk to fetch.

import { ANNOUNCE, ALARM, RATE, render } from './chime.js';

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const n = (shape, freq, ms, gap, gain, more = {}) => ({ shape, freq, ms, gap, gain, ...more });

export const GROUPS = [
  { id: 'robot', name: 'Robots' },
  { id: 'cute', name: 'Cute' },
  { id: 'bell', name: 'Bells' },
  { id: 'chime', name: 'Chimes' },
];

/** The library, in the order the sheet shows it. Ids are stored in settings: never rename one. */
export const SOUNDS = [
  // Robots
  { id: 'beep-boop', group: 'robot', name: 'Beep boop', notes: ANNOUNCE },
  { id: 'chatter', group: 'robot', name: 'Robot chatter', notes: [
    n('blip', 1200, 60, 25, 0.34, { toFreq: 1500 }), n('blip', 700, 50, 25, 0.34),
    n('blip', 1600, 80, 25, 0.34, { toFreq: 900 }), n('blip', 1000, 40, 25, 0.34),
    n('blip', 1400, 70, 25, 0.34, { toFreq: 2000 }), n('blip', 800, 90, 60, 0.34, { toFreq: 600 }),
    n('blip', 1300, 50, 25, 0.34), n('blip', 1700, 110, 0, 0.34, { toFreq: 2400 }),
  ] },
  { id: 'red-alert', group: 'robot', name: 'Red alert', notes: [
    n('square', 520, 420, 120, 0.3, { toFreq: 1040 }), n('square', 520, 420, 120, 0.3, { toFreq: 1040 }),
    n('square', 520, 420, 0, 0.3, { toFreq: 1040 }),
  ] },
  { id: 'computer', group: 'robot', name: 'Busy computer', notes:
    [1760, 1319, 1760, 1319, 2093, 1760, 1319, 1568, 2093, 2637].map((f, i, a) => n('square', f, 60, i === a.length - 1 ? 0 : 40, 0.25)) },
  { id: 'power-up', group: 'robot', name: 'Power up', notes: [
    n('square', 180, 600, 60, 0.28, { toFreq: 1400 }), n('blip', 1568, 140, 0, 0.34),
  ] },

  // Cute
  { id: 'boing', group: 'cute', name: 'Boing', notes: [
    n('sine', 220, 90, 0, 0.4, { toFreq: 660 }), n('sine', 660, 420, 0, 0.4, { toFreq: 330, vib: [16, 0.12] }),
  ] },
  { id: 'bubbles', group: 'cute', name: 'Bubble pops', notes:
    [400, 520, 460, 620, 560, 720].map((f, i, a) => n('sine', f, 50, i === a.length - 1 ? 0 : 70, 0.4, { toFreq: f * 3 })) },
  { id: 'birdie', group: 'cute', name: 'Little bird', notes: [
    n('sine', 2600, 70, 40, 0.32, { toFreq: 3400, vib: [30, 0.03] }), n('sine', 2600, 70, 40, 0.32, { toFreq: 3400, vib: [30, 0.03] }),
    n('sine', 2700, 90, 200, 0.32, { toFreq: 3600, vib: [30, 0.03] }),
    n('sine', 3400, 110, 40, 0.32, { toFreq: 2400, vib: [26, 0.04] }), n('sine', 3200, 140, 0, 0.32, { toFreq: 2200, vib: [26, 0.04] }),
  ] },
  { id: 'squeak', group: 'cute', name: 'Squeaky toy', notes: [
    n('blip', 900, 140, 60, 0.36, { toFreq: 1400, vib: [20, 0.04] }), n('blip', 1400, 180, 0, 0.36, { toFreq: 800, vib: [20, 0.04] }),
  ] },
  { id: 'giggle', group: 'cute', name: 'Giggle', notes:
    [1200, 1100, 1000, 900, 1050, 950, 850].map((f, i, a) => n('blip', f, 70, i === a.length - 1 ? 0 : 30, 0.34, { vib: [25, 0.05] })) },

  // Bells
  { id: 'music-box', group: 'bell', name: 'Music box', notes: ALARM },
  { id: 'school-bell', group: 'bell', name: 'School bell', notes: [n('gong', 1100, 2200, 0, 0.4, { trem: 16, decay: 1.2 })] },
  { id: 'bike-bell', group: 'bell', name: 'Bike bell', notes: [
    n('gong', 2300, 220, 60, 0.4, { decay: 2 }), n('gong', 2300, 600, 0, 0.4, { decay: 3 }),
  ] },
  { id: 'alarm-clock', group: 'bell', name: 'Alarm clock', notes:
    [0, 1, 2, 3].map((i) => n('gong', 1500, 450, i === 3 ? 0 : 150, 0.4, { trem: 22, decay: 0.6 })) },
  { id: 'temple-bell', group: 'bell', name: 'Temple bell', notes: [n('gong', 196, 3200, 0, 0.5, { decay: 2 })] },

  // Chimes
  { id: 'ding-dong', group: 'chime', name: 'Ding dong', notes: [
    n('gong', hz(76), 700, 0, 0.42, { decay: 2.5 }), n('gong', hz(72), 1400, 0, 0.42, { decay: 2.5 }),
  ] },
  { id: 'wind-chimes', group: 'chime', name: 'Wind chimes', notes:
    [96, 100, 91, 103, 98, 93, 100, 96].map((m, i, a) => n('bell', hz(m), i === a.length - 1 ? 900 : 380, i === a.length - 1 ? 0 : 50, 0.3, { decay: 4 })) },
  { id: 'station', group: 'chime', name: 'Station melody', notes: [
    ...[79, 83, 86, 91].map((m) => n('bell', hz(m), 240, 20, 0.34)),
    ...[88, 86].map((m) => n('bell', hz(m), 240, 20, 0.34)), n('bell', hz(91), 900, 0, 0.34),
  ] },
  { id: 'sparkle', group: 'chime', name: 'Sparkle', notes: [
    ...[84, 88, 91, 96, 100].map((m) => n('bell', hz(m), 120, 0, 0.3, { decay: 4 })), n('bell', hz(103), 700, 0, 0.3, { decay: 4 }),
  ] },
  { id: 'marimba', group: 'chime', name: 'Marimba', notes:
    [72, 76, 79, 84, 79, 84].map((m, i, a) => n('bell', hz(m), i === a.length - 1 ? 500 : 200, i === a.length - 1 ? 0 : 20, 0.36, { decay: 9 })) },
];

const BY_ID = new Map(SOUNDS.map((s) => [s.id, s]));
export const soundById = (id) => BY_ID.get(id) ?? null;

// ---- loudness ------------------------------------------------------------------
//
// A level is 5…100 in steps of 5 (the sheet's meter has 20 bars). It sets the
// volume on a dB scale (5 is about −23 dB, 100 is full scale) and, from the
// third band up, how many times the sound plays and how hard it is driven:
// soft-clipping raises how loud it sounds without going over full scale, which
// is the only headroom a browser gives (an Audio element's volume tops out at 1).

export const LEVEL_MIN = 5, LEVEL_MAX = 100, LEVEL_STEP = 5;
const DB_RANGE = 24;

export const BANDS = [
  { from: 5, name: 'Let me know', plays: 1, note: 'A quiet heads-up' },
  { from: 25, name: 'Get my attention', plays: 1, note: 'Clear, not pushy' },
  { from: 45, name: 'Can’t miss it', plays: 2, note: 'Louder, and plays twice' },
  { from: 65, name: 'Drop everything', plays: 2, note: 'Loud and punchy, twice' },
  { from: 85, name: 'Create panic', plays: 3, note: 'Everything it’s got, three times' },
];

export const clampLevel = (l) => {
  const v = Math.round(Number(l) / LEVEL_STEP) * LEVEL_STEP;
  return Number.isFinite(v) ? Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, v)) : LEVEL_MIN;
};

export function band(level) {
  const l = clampLevel(level);
  let b = BANDS[0];
  for (const x of BANDS) if (l >= x.from) b = x;
  return b;
}
export const bandIndex = (level) => BANDS.indexOf(band(level));

/** Peak amplitude (0…1) for a level. */
export const amp = (level) => 10 ** ((-DB_RANGE * (1 - clampLevel(level) / LEVEL_MAX)) / 20);
/** Soft-clip drive: 0 (clean) below "Drop everything", rising to 3 at the top. */
export const drive = (level) => {
  const l = clampLevel(level);
  return l < BANDS[3].from ? 0 : (3 * (l - BANDS[3].from + LEVEL_STEP)) / (LEVEL_MAX - BANDS[3].from + LEVEL_STEP);
};

const REPEAT_GAP_MS = 350;

/**
 * The PCM for one alarm: the sound normalised to full scale, driven, set to
 * the level's volume, and repeated as the level's band says. Unknown ids play
 * the beep boop rather than nothing.
 */
export function renderAlarm(soundId, level, rate = RATE) {
  const one = render((soundById(soundId) ?? BY_ID.get('beep-boop')).notes, rate);
  let peak = 0;
  for (const s of one) peak = Math.max(peak, Math.abs(s));
  const a = amp(level), k = drive(level);
  const shaped = one.map((s) => {
    const x = peak ? s / peak : 0;
    return a * (k ? Math.tanh(k * x) / Math.tanh(k) : x);
  });
  const { plays } = band(level);
  const gap = Math.round((REPEAT_GAP_MS / 1000) * rate);
  const out = new Float32Array(shaped.length * plays + gap * (plays - 1));
  for (let i = 0; i < plays; i++) out.set(shaped, i * (shaped.length + gap));
  return out;
}

// ---- settings --------------------------------------------------------------------
//
// `server.sound` (server/sound.ts): `default` always has both stages; each alarm
// type may override either stage's sound or level (null = same as default).

export const TYPES = [
  { id: 'default', name: 'Every alarm' },
  { id: 'leave', name: 'School run' },
  { id: 'bedtime', name: 'Bedtime' },
  { id: 'event', name: 'Calendar' },
];
export const STAGES = [
  // Ids kept from ASC-124 (they are stored); the timing is ASC-167's.
  { id: 'first', name: '15-minute warning' },
  { id: 'final', name: 'Alarm' },
];

/** Mirrors server/sound.ts DEFAULT_SOUND: what plays before the server says otherwise. */
export const DEFAULTS = { first: { sound: 'beep-boop', level: 55 }, final: { sound: 'music-box', level: 75 } };

/** The Next-up card's id → alarm type. */
export const typeOf = (upId) => (upId === 'leave' ? 'leave' : upId === 'bedtime' ? 'bedtime' : 'event');
/** chime.js cue → stage. */
export const stageOf = (cue) => (cue === 'alarm' ? 'final' : 'first');

const known = (id) => (typeof id === 'string' && BY_ID.has(id) ? id : null);
const level = (l) => (typeof l === 'number' && Number.isFinite(l) ? clampLevel(l) : null);

/**
 * What an alarm plays: `{sound, level, own: {sound, level}}`, `own` saying
 * whether each came from this type's override (true) or from the default.
 * An unknown sound id (a sound since removed) falls through to the default's.
 */
export function resolve(settings, type, stage) {
  const d = settings?.default?.[stage];
  const base = { sound: known(d?.sound) ?? DEFAULTS[stage].sound, level: level(d?.level) ?? DEFAULTS[stage].level };
  if (type === 'default') return { ...base, own: { sound: true, level: true } };
  const o = settings?.[type]?.[stage];
  const s = known(o?.sound), l = level(o?.level);
  return { sound: s ?? base.sound, level: l ?? base.level, own: { sound: s != null, level: l != null } };
}

/** Whether an alarm type changes anything from the default. */
export const hasOverride = (settings, type) =>
  type !== 'default' && STAGES.some((st) => { const o = settings?.[type]?.[st.id]; return o?.sound != null || o?.level != null; });

/**
 * A copy of `settings` with one field of one type and stage set (`value` null
 * clears an override; the default can't be cleared). Fills in whatever the
 * settings were missing, so the result is always a whole settings object.
 */
export function withChange(settings, type, stage, field, value) {
  const out = { default: {} };
  for (const st of STAGES) {
    const d = settings?.default?.[st.id];
    out.default[st.id] = { sound: known(d?.sound) ?? DEFAULTS[st.id].sound, level: level(d?.level) ?? DEFAULTS[st.id].level };
  }
  for (const t of TYPES) {
    if (t.id === 'default') continue;
    out[t.id] = {};
    for (const st of STAGES) {
      const o = settings?.[t.id]?.[st.id];
      out[t.id][st.id] = { sound: typeof o?.sound === 'string' ? o.sound : null, level: level(o?.level) };
    }
  }
  const v = field === 'level' && value != null ? clampLevel(value) : value;
  if (type === 'default') { if (v != null) out.default[stage][field] = v; }
  else out[type][stage][field] = v;
  return out;
}
