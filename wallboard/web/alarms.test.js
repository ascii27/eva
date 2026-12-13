import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmLine, alarmOf, alarmTimes, draftOf, editBody, editStatus, sameDraft, shiftDay, shiftEnd, shiftStart, warningLabel, withEdits, withEditsOn, DEFAULT_ALARM } from './alarms.js';

test('alarms (ASC-168): the default, a set one, and when each goes off', () => {
  assert.deepEqual(alarmOf(null, 'k'), DEFAULT_ALARM);
  assert.deepEqual(alarmOf({ k: { date: '2026-12-14', warning: null, alarm: false } }, 'k'), { warning: null, alarm: false });
  assert.deepEqual(alarmTimes('17:00', DEFAULT_ALARM), { warning: '16:45', alarm: '17:00' });
  assert.deepEqual(alarmTimes('0:10', { warning: 30, alarm: true }), { warning: '0:00', alarm: '0:10' });
  assert.equal(alarmLine('17:00', { warning: 60, alarm: true }), 'Warning 16:00 · Alarm 17:00');
  assert.equal(alarmLine('17:00', { warning: null, alarm: true }), 'Alarm 17:00');
  assert.equal(alarmLine('17:00', { warning: null, alarm: false }), 'No alarms');
  assert.deepEqual([warningLabel(null), warningLabel(5), warningLabel(60)], ['Off', '5 min', '1 hour']);
});

const swim = { date: '2026-12-14', start: '17:00', end: '18:00', title: 'Swim', who: ['sarina'], icon: 'swim', key: 'w@1', repeats: true };
const piano = { date: '2026-12-14', start: '15:00', title: 'Piano', who: [], icon: 'music', key: 'p' };
const edit = (to, status = 'pending', extra = {}) => ({ key: 'w@1', from: { ...swim }, to, status, requestedAt: 1, updatedAt: 1, ...extra });

test('withEdits: the edited event shows as `to`, moved to its new day and order, flagged', () => {
  const out = withEdits([piano, swim], [edit({ date: '2026-12-15', start: '9:00', title: 'Swim (early)' })]);
  assert.deepEqual(out.map((e) => `${e.date} ${e.start} ${e.title}`), ['2026-12-14 15:00 Piano', '2026-12-15 9:00 Swim (early)']);
  assert.equal(out[1].end, undefined);
  assert.deepEqual(out[1].edit, { status: 'pending', note: null });
  assert.equal(out[1].who[0], 'sarina');
  // Earlier the same day sorts first.
  assert.deepEqual(withEdits([piano, swim], [edit({ date: '2026-12-14', start: '14:00', end: '15:00', title: 'Swim' })]).map((e) => e.title), ['Swim', 'Piano']);
  assert.equal(withEdits([piano], null).length, 1);
});

test('withEdits: drawn from the edit when the feed lost the key, never doubled when the feed already has it', () => {
  const to = { date: '2026-12-16', start: '10:00', title: 'Swim' };
  assert.deepEqual(withEdits([piano], [edit(to, 'done')]).map((e) => `${e.date} ${e.title} ${e.key}`), ['2026-12-14 Piano p', '2026-12-16 Swim w@1']);
  const recreated = { ...to, key: 'new', who: [], icon: 'swim' };
  assert.deepEqual(withEdits([piano, recreated], [edit(to, 'done')]).map((e) => e.key), ['p', 'new']);
});

test('withEditsOn: one day\'s list, routine kept, event moved away or in', () => {
  const bed = { id: 'bedtime', start: '20:30', title: 'Bedtime' };
  const list = [{ ...piano, date: undefined }, bed];
  delete list[0].date;
  const moved = withEditsOn([...list, { ...swim, date: undefined }].map(({ date, ...e }) => e), [edit({ date: '2026-12-15', start: '17:00', end: '18:00', title: 'Swim' })], '2026-12-14');
  assert.deepEqual(moved.map((e) => e.title), ['Piano', 'Bedtime']);
  assert.ok(!('date' in moved[0]));
  const into = withEditsOn(list, [edit({ date: '2026-12-14', start: '21:00', title: 'Swim' })], '2026-12-14');
  assert.deepEqual(into.map((e) => e.title), ['Piano', 'Bedtime', 'Swim']);
});

test('editor drafts: start and end step independently, stay in the day, never before today', () => {
  const d = draftOf(swim);
  assert.deepEqual(d, { date: '2026-12-14', start: '17:00', end: '18:00', title: 'Swim' });
  // The start moves on its own, never to the end (ASC-168 review: independent times).
  assert.deepEqual(shiftStart(d, -15), { ...d, start: '16:45' });
  assert.deepEqual(shiftStart(d, 15), { ...d, start: '17:15' });
  assert.deepEqual(shiftStart({ ...d, start: '17:45' }, 15), { ...d, start: '17:45' });
  assert.deepEqual(shiftStart({ ...d, start: '0:00', end: '1:00' }, -15), { ...d, start: '0:00', end: '1:00' });
  assert.deepEqual(shiftStart({ ...d, start: '23:00', end: null }, 60), { ...d, start: '23:45', end: null });
  assert.deepEqual(shiftEnd(d, -15), { ...d, end: '17:45' });
  assert.deepEqual(shiftEnd({ ...d, end: '17:15' }, -15), { ...d, end: '17:15' });
  assert.deepEqual(shiftEnd({ ...d, end: null }, 15), { ...d, end: '18:15' });
  assert.deepEqual(shiftDay(d, -1, '2026-12-14'), d);
  assert.deepEqual(shiftDay(d, 1, '2026-12-14'), { ...d, date: '2026-12-15' });
  assert.deepEqual(draftOf({ ...piano, allDay: true, start: null }), { date: '2026-12-14', start: null, end: null, title: 'Piano' });
});

test('editor: a change is told apart from none, and the body carries the original', () => {
  const d = draftOf(swim);
  assert.ok(sameDraft(d, { ...d, title: ' Swim ' }));
  assert.ok(!sameDraft(d, { ...d, start: '16:00' }));
  assert.deepEqual(editBody(swim, d, { ...d, title: 'Swim B', end: null }), {
    key: 'w@1',
    from: { date: '2026-12-14', start: '17:00', title: 'Swim', end: '18:00', who: ['sarina'], icon: 'swim', repeats: true },
    to: { date: '2026-12-14', start: '17:00', title: 'Swim B' },
  });
  assert.equal(editStatus(null), null);
  assert.equal(editStatus({ status: 'failed', note: 'no access' }).text, 'Couldn’t save: no access');
  assert.equal(editStatus({ status: 'pending' }).cls, 'pending');
});
