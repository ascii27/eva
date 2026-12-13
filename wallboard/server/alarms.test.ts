import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmOf, parseAlarm, pruneAlarms, reviveAlarms, setAlarm, DEFAULT_ALARM } from './alarms.ts';

test('alarms (ASC-168): the default until changed; back to the default forgets it', () => {
  assert.deepEqual(alarmOf({}, 'uid-1'), DEFAULT_ALARM);
  const a = setAlarm({}, { key: 'uid-1', date: '2026-12-14', warning: 30, alarm: false })!;
  assert.deepEqual(a, { 'uid-1': { date: '2026-12-14', warning: 30, alarm: false } });
  assert.deepEqual(alarmOf(a, 'uid-1'), { warning: 30, alarm: false });
  assert.equal(setAlarm(a, { key: 'uid-1', date: '2026-12-14', warning: 30, alarm: false }), null);
  assert.deepEqual(setAlarm(a, { key: 'uid-1', date: '2026-12-14', warning: 15, alarm: true }), {});
  assert.equal(setAlarm({}, { key: 'uid-1', date: '2026-12-14', warning: 15, alarm: true }), null);
  // No warning at all is a setting too.
  assert.deepEqual(setAlarm({}, { key: 'bedtime@2026-12-14', date: '2026-12-14', warning: null, alarm: true }), { 'bedtime@2026-12-14': { date: '2026-12-14', warning: null, alarm: true } });
});

test('alarms: parse refuses what the sheet never sends', () => {
  assert.deepEqual(parseAlarm({ key: 'k', date: '2026-12-14', warning: 5, alarm: true }), { key: 'k', date: '2026-12-14', warning: 5, alarm: true });
  for (const bad of [null, {}, { key: '', date: '2026-12-14', warning: 5, alarm: true }, { key: 'k', date: '14 Dec', warning: 5, alarm: true },
    { key: 'k', date: '2026-12-14', warning: 7, alarm: true }, { key: 'k', date: '2026-12-14', warning: 5, alarm: 'yes' }]) {
    assert.equal(typeof parseAlarm(bad), 'string', JSON.stringify(bad));
  }
});

test('alarms: pruned once their day has passed; revive drops junk and defaults', () => {
  const a = { old: { date: '2026-12-12', warning: 5, alarm: true }, today: { date: '2026-12-13', warning: null, alarm: false } };
  assert.deepEqual(pruneAlarms(a, '2026-12-13'), { today: a.today });
  assert.equal(pruneAlarms({ today: a.today }, '2026-12-13'), null);
  assert.deepEqual(reviveAlarms({ ...a, junk: { date: 'x' }, dflt: { date: '2026-12-13', warning: 15, alarm: true }, nul: null }), a);
  assert.deepEqual(reviveAlarms([1]), {});
});
