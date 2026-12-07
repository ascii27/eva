import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATE, render } from './chime.js';
import {
  BANDS, DEFAULTS, GROUPS, LEVEL_MAX, LEVEL_MIN, SOUNDS, STAGES, TYPES,
  amp, band, clampLevel, drive, hasOverride, renderAlarm, resolve, soundById, stageOf, typeOf, withChange,
} from './sounds.js';
import { DEFAULT_SOUND } from '../server/sound.ts';

const peak = (pcm) => pcm.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
const rms = (pcm) => Math.sqrt(pcm.reduce((n, s) => n + s * s, 0) / pcm.length);

test('library: unique ids, every group has sounds, the old chimes are still there', () => {
  assert.equal(new Set(SOUNDS.map((s) => s.id)).size, SOUNDS.length);
  for (const g of GROUPS) assert.ok(SOUNDS.filter((s) => s.group === g.id).length >= 4, g.id);
  assert.ok(SOUNDS.every((s) => GROUPS.some((g) => g.id === s.group)));
  assert.ok(soundById('beep-boop') && soundById('music-box'));
  for (const st of STAGES) assert.ok(soundById(DEFAULTS[st.id].sound));
});

test('every sound renders: audible, within its gain, no click at either end or between notes', () => {
  for (const s of SOUNDS) {
    const pcm = render(s.notes);
    assert.ok(pcm.length > 0.2 * RATE && pcm.length < 4 * RATE, `${s.id} length`);
    assert.ok(peak(pcm) > 0.05, `${s.id} audible`);
    assert.ok(peak(pcm) <= Math.max(...s.notes.map((c) => c.gain)) + 1e-9, `${s.id} peak`);
    assert.ok(Math.abs(pcm[0]) < 1e-3 && Math.abs(pcm.at(-1)) < 1e-3, `${s.id} ends`);
    let at = 0;
    for (const c of s.notes) {
      const len = Math.round((c.ms / 1000) * RATE);
      assert.ok(Math.abs(pcm[at + len - 1]) < 1e-3, `${s.id}: note at ${at} ends quietly`);
      at += len + Math.round(((c.gap ?? 0) / 1000) * RATE);
    }
  }
});

test('levels: clamped to steps of 5, bands in order, louder never quieter', () => {
  assert.equal(clampLevel(0), LEVEL_MIN);
  assert.equal(clampLevel(1000), LEVEL_MAX);
  assert.equal(clampLevel(52), 50);
  assert.equal(clampLevel('x'), LEVEL_MIN);
  assert.equal(band(5).name, 'Let me know');
  assert.equal(band(100).name, 'Create panic');
  assert.equal(amp(100), 1);
  for (let l = LEVEL_MIN; l < LEVEL_MAX; l += 5) {
    assert.ok(amp(l + 5) > amp(l), `amp ${l}`);
    assert.ok(drive(l + 5) >= drive(l), `drive ${l}`);
    assert.ok(band(l + 5).plays >= band(l).plays, `plays ${l}`);
  }
  assert.equal(drive(BANDS[3].from - 5), 0);
  assert.ok(drive(LEVEL_MAX) > 2);
});

test('renderAlarm: peak is the level, the band repeats it, and higher levels sound louder', () => {
  for (const l of [5, 30, 55, 75, 100]) {
    const pcm = renderAlarm('beep-boop', l);
    assert.ok(Math.abs(peak(pcm) - amp(l)) < 0.02, `peak at ${l}`);
    assert.ok(peak(pcm) <= 1);
  }
  const one = render(soundById('school-bell').notes).length;
  assert.equal(renderAlarm('school-bell', 5).length, one);
  assert.ok(renderAlarm('school-bell', 100).length > one * 3);
  // Drive raises loudness (RMS) beyond the volume alone.
  const quiet = renderAlarm('temple-bell', 60), loud = renderAlarm('temple-bell', 100);
  assert.ok(rms(loud) / rms(quiet) > amp(100) / amp(60));
  // An unknown id still makes a sound.
  assert.ok(peak(renderAlarm('nope', 50)) > 0.1);
});

test('typeOf and stageOf map the Next-up card and the cue', () => {
  assert.equal(typeOf('leave'), 'leave');
  assert.equal(typeOf('bedtime'), 'bedtime');
  assert.equal(typeOf('swim-123'), 'event');
  assert.equal(stageOf('announce'), 'first');
  assert.equal(stageOf('alarm'), 'final');
});

test('resolve: defaults with no settings; overrides per type and stage, field by field', () => {
  assert.deepEqual(resolve(undefined, 'bedtime', 'final'), { ...DEFAULTS.final, own: { sound: false, level: false } });
  const s = structuredClone(DEFAULT_SOUND);
  s.default.first = { sound: 'boing', level: 40 };
  s.bedtime.final = { sound: 'temple-bell', level: null };
  s.leave.first = { sound: null, level: 100 };
  assert.deepEqual(resolve(s, 'default', 'first'), { sound: 'boing', level: 40, own: { sound: true, level: true } });
  assert.deepEqual(resolve(s, 'event', 'first'), { sound: 'boing', level: 40, own: { sound: false, level: false } });
  assert.deepEqual(resolve(s, 'leave', 'first'), { sound: 'boing', level: 100, own: { sound: false, level: true } });
  assert.deepEqual(resolve(s, 'bedtime', 'final'), { sound: 'temple-bell', level: DEFAULT_SOUND.default.final.level, own: { sound: true, level: false } });
  // A sound the board no longer has falls through to the default's.
  s.event.first.sound = 'gone';
  assert.equal(resolve(s, 'event', 'first').sound, 'boing');
});

test('the web defaults match the server defaults', () => {
  assert.deepEqual(DEFAULTS, DEFAULT_SOUND.default);
});

test('withChange: sets one field, clears an override with null, never clears the default', () => {
  let s = withChange(undefined, 'bedtime', 'first', 'sound', 'birdie');
  assert.deepEqual(Object.keys(s).sort(), ['bedtime', 'default', 'event', 'leave']);
  assert.equal(s.bedtime.first.sound, 'birdie');
  assert.ok(hasOverride(s, 'bedtime'));
  assert.ok(!hasOverride(s, 'leave'));
  s = withChange(s, 'bedtime', 'first', 'sound', null);
  assert.ok(!hasOverride(s, 'bedtime'));
  s = withChange(s, 'default', 'final', 'level', 103);
  assert.equal(s.default.final.level, 100);
  s = withChange(s, 'default', 'final', 'level', null);
  assert.equal(s.default.final.level, 100);
  assert.equal(TYPES.length, 4);
});
