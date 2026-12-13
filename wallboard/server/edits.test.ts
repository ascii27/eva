import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editList, editsMessage, parseEdit, parseEditReport, requestEdit, resolveEdit, reviveEdits, settleEdits, type EditRequest } from './edits.ts';

const FROM = { date: '2026-12-14', start: '17:00', end: '18:00', title: 'Swim', who: ['sarina'], icon: 'swim', repeats: true as const };
const req = (to: Partial<EditRequest['to']>, key = 'w@1'): EditRequest => ({ key, from: FROM, to: { date: FROM.date, start: FROM.start, end: FROM.end, title: FROM.title, ...to } });

test('edits (ASC-168): parse normalises, keeps all-day all-day, refuses bad times', () => {
  const r = parseEdit({ key: 'k', from: FROM, to: { date: '2026-12-15', start: '07:30', end: '08:00', title: '  Swim   early ' } });
  assert.deepEqual(r, { key: 'k', from: FROM, to: { date: '2026-12-15', start: '7:30', end: '8:00', title: 'Swim early' } });
  const allDay = { date: '2026-12-14', start: null, title: 'Holiday', who: [], icon: 'calendar' };
  assert.deepEqual(parseEdit({ key: 'h', from: allDay, to: { ...allDay, date: '2026-12-15', title: 'Holiday!' } }),
    { key: 'h', from: { date: '2026-12-14', start: null, title: 'Holiday', who: [], icon: 'calendar' }, to: { date: '2026-12-15', start: null, title: 'Holiday!' } });
  for (const to of [{ ...FROM, start: null, end: undefined }, { ...FROM, start: '25:00' }, { ...FROM, end: '16:00' }, { ...FROM, title: ' ' }, { ...FROM, date: 'Monday' }]) {
    assert.equal(typeof parseEdit({ key: 'k', from: FROM, to }), 'string', JSON.stringify(to));
  }
  assert.equal(typeof parseEdit({ from: FROM, to: FROM }), 'string');
});

test('edits: a request is pending, keeps the first original, and a no-op is nothing', () => {
  assert.equal(requestEdit({}, req({}), '2026-12-13', 100), null);
  assert.equal(requestEdit({}, req({ date: '2026-12-12' }), '2026-12-13', 100), 'that day has passed');
  const a = requestEdit({}, req({ start: '16:00', end: '17:00' }), '2026-12-13', 100) as ReturnType<typeof reviveEdits>;
  assert.deepEqual(a['w@1'], { key: 'w@1', from: FROM, to: { date: '2026-12-14', start: '16:00', end: '17:00', title: 'Swim' }, status: 'pending', requestedAt: 100, updatedAt: 100 });
  assert.equal(requestEdit(a, req({ start: '16:00', end: '17:00' }), '2026-12-13', 200), null);
  // Edited again: `from` is still the feed's original, even if the board sent the overlaid one.
  const b = requestEdit(a, { ...req({ title: 'Swim (pool B)' }), from: { ...FROM, start: '16:00', end: '17:00' } }, '2026-12-13', 200) as ReturnType<typeof reviveEdits>;
  assert.equal(b['w@1'].from.start, '17:00');
  assert.equal(b['w@1'].requestedAt, 200);
  // Putting it back is a request too: hermes may already have moved it.
  const done = resolveEdit(b, 'w@1', { version: 200, result: 'done' }, 250) as ReturnType<typeof reviveEdits>;
  const back = requestEdit(done, req({}), '2026-12-13', 300) as ReturnType<typeof reviveEdits>;
  assert.deepEqual([back['w@1'].status, back['w@1'].to.start], ['pending', '17:00']);
});

test('edits: hermes reports with the version it read', () => {
  const a = requestEdit({}, req({ start: '16:00', end: '17:00' }), '2026-12-13', 100) as ReturnType<typeof reviveEdits>;
  assert.equal(resolveEdit(a, 'nope', { version: 100, result: 'done' }, 150), 'missing');
  assert.equal(resolveEdit(a, 'w@1', { version: 99, result: 'done' }, 150), 'stale');
  const failed = resolveEdit(a, 'w@1', { version: 100, result: 'failed', note: 'No calendar access' }, 150) as ReturnType<typeof reviveEdits>;
  assert.deepEqual([failed['w@1'].status, failed['w@1'].note], ['failed', 'No calendar access']);
  assert.equal(resolveEdit(failed, 'w@1', { version: 100, result: 'failed', note: 'again' }, 160), null);
  assert.equal(resolveEdit(failed, 'w@1', { version: 100, result: 'done' }, 160), 'stale');
  // A retry after a failure is a fresh request, even with the same `to`.
  const retry = requestEdit(failed, req({ start: '16:00', end: '17:00' }), '2026-12-13', 200) as ReturnType<typeof reviveEdits>;
  assert.deepEqual([retry['w@1'].status, retry['w@1'].note], ['pending', undefined]);
  assert.equal(typeof parseEditReport({ version: 1, result: 'failed' }), 'string');
  assert.deepEqual(parseEditReport({ version: 1, result: 'done', key: 'x' }), { version: 1, result: 'done' });
});

test('edits: a done edit settles when the feed shows it; past ones go; pending stay', () => {
  let e = requestEdit({}, req({ start: '16:00', end: '17:00' }), '2026-12-13', 100) as ReturnType<typeof reviveEdits>;
  e = requestEdit(e, req({ title: 'Piano' }, 'p'), '2026-12-13', 101) as ReturnType<typeof reviveEdits>;
  e = resolveEdit(e, 'w@1', { version: 100, result: 'done' }, 150) as ReturnType<typeof reviveEdits>;
  const stale = [{ date: '2026-12-14', start: '17:00', end: '18:00', title: 'Swim', key: 'w@1' }];
  assert.equal(settleEdits(e, stale, '2026-12-13'), null);
  assert.equal(settleEdits(e, null, '2026-12-13'), null);
  const caught = [{ date: '2026-12-14', start: '16:00', end: '17:00', title: 'Swim', key: 'w@1' }];
  assert.deepEqual(Object.keys(settleEdits(e, caught, '2026-12-13')!), ['p']);
  // Re-created under a new UID: same day, time and title is enough.
  assert.deepEqual(Object.keys(settleEdits(e, [{ ...caught[0], key: 'new-uid' }], '2026-12-13')!), ['p']);
  assert.deepEqual(settleEdits(e, stale, '2026-12-15'), {});
});

test('edits: hermes reads pending first; the wake message says what changed', () => {
  let e = requestEdit({}, req({ title: 'Piano' }, 'p'), '2026-12-13', 300) as ReturnType<typeof reviveEdits>;
  e = requestEdit(e, req({ start: '16:00', end: '17:00' }), '2026-12-13', 100) as ReturnType<typeof reviveEdits>;
  assert.deepEqual(editList(e).map((x) => x.key), ['w@1', 'p']);
  const msg = editsMessage(editList(e));
  assert.match(msg, /^From the kitchen board:/);
  assert.match(msg, /"Swim" on Monday 2026-12-14 17:00–18:00 \(one day of a repeating event: change only that day\) → "Swim" on Monday 2026-12-14 16:00–17:00/);
  assert.deepEqual(reviveEdits(JSON.parse(JSON.stringify(e))), e);
  assert.deepEqual(reviveEdits({ x: { key: 'y' } }), {});
});
