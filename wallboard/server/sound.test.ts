import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SOUND, parseSound, reviveSound } from './sound.ts';
import { apply, emptyState, reviveState, view } from './state.ts';

const good = () => ({ default: { first: { sound: 'boing', level: 40 }, final: { sound: 'school-bell', level: 100 } } });

test('parseSound: a default alone is whole, overrides default to null', () => {
  const s = parseSound(good());
  assert.ok(typeof s === 'object');
  assert.deepEqual(s.default.final, { sound: 'school-bell', level: 100 });
  assert.deepEqual(s.bedtime, DEFAULT_SOUND.bedtime);
});

test('parseSound: overrides per stage and field', () => {
  const s = parseSound({ ...good(), bedtime: { final: { sound: 'temple-bell', level: null } }, leave: { first: { level: 90 } } });
  assert.ok(typeof s === 'object');
  assert.deepEqual(s.bedtime.final, { sound: 'temple-bell', level: null });
  assert.deepEqual(s.bedtime.first, { sound: null, level: null });
  assert.deepEqual(s.leave.first, { sound: null, level: 90 });
});

test('parseSound: refuses what the board could not play', () => {
  assert.match(parseSound(null) as string, /expected/);
  assert.match(parseSound({}) as string, /default/);
  assert.match(parseSound({ default: { first: { sound: 'boing', level: 40 } } }) as string, /default\.final/);
  const bad = (patch: object) => parseSound({ ...good(), ...patch });
  assert.match(bad({ default: { first: { sound: 'Boing!', level: 40 }, final: { sound: 'x', level: 5 } } }) as string, /sound/);
  assert.match(bad({ default: { first: { sound: 'boing', level: 42 }, final: { sound: 'x', level: 5 } } }) as string, /level/);
  assert.match(bad({ default: { first: { sound: 'boing', level: 0 }, final: { sound: 'x', level: 5 } } }) as string, /level/);
  assert.match(bad({ bedtime: { first: { level: 101 } } }) as string, /bedtime\.first\.level/);
  assert.match(bad({ lunch: {} }) as string, /not an alarm type/);
});

test('reviveSound: missing or broken fields fall back to the defaults', () => {
  assert.deepEqual(reviveSound(undefined), DEFAULT_SOUND);
  const s = reviveSound({ default: { first: { sound: 'boing', level: 7 } }, event: { final: { sound: 'sparkle', level: 'loud' } } });
  assert.deepEqual(s.default.first, { sound: 'boing', level: DEFAULT_SOUND.default.first.level });
  assert.deepEqual(s.event.final, { sound: 'sparkle', level: null });
});

test('state: sound.set replaces the settings, a no-op is null, the view and a reload carry it', () => {
  const s0 = emptyState('log');
  assert.deepEqual(s0.sound, DEFAULT_SOUND);
  const sound = parseSound(good());
  assert.ok(typeof sound === 'object');
  const s1 = apply(s0, { type: 'sound.set', sound });
  assert.ok(s1);
  assert.equal(s1.version, s0.version + 1);
  assert.equal(apply(s1, { type: 'sound.set', sound: structuredClone(sound) }), null);
  assert.deepEqual(view(s1, Date.now()).sound, sound);
  assert.deepEqual(reviveState(JSON.parse(JSON.stringify(s1)), 'x').sound, sound);
  // A state file from before ASC-124.
  const old = JSON.parse(JSON.stringify(s0));
  delete old.sound;
  assert.deepEqual(reviveState(old, 'x').sound, DEFAULT_SOUND);
});
