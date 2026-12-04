import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  altDelta, cellAt, cellKey, dinnerTonight, draftAverage, ourPicks, planScreen, plannerWeek, reviewRows, rowCells, spanWords,
  stepPortion, swapInRow, takeOffRow, weekRows, stepSnack, toggleJoin, toggleTogether,
} from './planner.js';
import { mealsSheet } from './mealview.js';

const MON = '2026-11-30';
const ALL = ['michael', 'nozomi', 'mariko', 'sarina'];
const meal = (id, kcal, protein, extra = {}) => ({ id, name: id, nutrition: { kcal, protein, fat: 10, carbs: 50 }, standard: false, slot: null, archived: false, ...extra });
const ST = { together: ['dinner'], dinnerJoin: ['mariko', 'sarina'], snack: { nozomi: 150 } };
const week = (fn) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i === 0 ? MON : `2026-12-0${i}`, fn(i)]));

function draft() {
  const days = week((i) => ({
    breakfast: [{ mealId: 'natto', who: ['nozomi'] }, { mealId: i < 5 ? 'yog' : 'toast', who: ['michael'] }],
    dinner: [{ mealId: i === 1 ? 'saba' : 'nabe', who: ALL, portions: { nozomi: 0.75, michael: 1.25 } }],
  }));
  return {
    week: MON, days, meals: [meal('saba', 520, 40)], note: 'Fish Tuesday', at: 1,
    alts: { [cellKey(MON, 'dinner', 'michael')]: ['saba', 'salmon'] }, pins: [cellKey('2026-12-02', 'breakfast', 'nozomi')], edited: [], asking: {},
  };
}
const mv = () => ({
  library: [meal('natto', 400, 28, { slot: 'breakfast' }), meal('yog', 380, 30, { slot: 'breakfast', standard: true }), meal('toast', 300, 12), meal('nabe', 480, 42, { slot: 'dinner' }), meal('salmon', 500, 42, { slot: 'dinner' })],
  days: {}, recent: ['nabe'], totals: {}, request: null, settings: ST, weeks: ['2026-11-23', MON, '2026-12-07'],
  targets: { nozomi: { kcal: 1200, protein: 36, fat: 25, carbs: 39, grams: { protein: 108 } }, michael: { kcal: 1500, protein: 33, fat: 25, carbs: 42, grams: { protein: 125 } } },
  suggestion: draft(),
});

test('which screen: Eva’s draft, her planning, or Start; and which week it opens on', () => {
  const m = mv();
  assert.equal(planScreen(m, MON), 'review');
  assert.equal(planScreen({ ...m, suggestion: null, request: { week: MON } }, MON), 'planning');
  assert.equal(planScreen({ ...m, suggestion: null }, MON), 'start');
  assert.equal(plannerWeek({ ...m, suggestion: null }, '2026-11-29'), MON); // Sunday: next week
  assert.equal(plannerWeek(m, '2026-11-25'), MON);
});

test('rows follow the settings: each of us for breakfast and lunch, dinner together', () => {
  assert.deepEqual(reviewRows(ST).map((r) => `${r.slot}:${r.who ?? 'together'}`), ['breakfast:nozomi', 'breakfast:michael', 'lunch:nozomi', 'lunch:michael', 'dinner:together']);
  assert.deepEqual(reviewRows({ ...ST, together: ['breakfast', 'dinner'] }).map((r) => r.who ?? 'together'), ['together', 'nozomi', 'michael', 'together']);
});

test('repeats merge into one wide card, but a pin or a different meal splits them', () => {
  const s = draft();
  const [, mi] = reviewRows(ST);
  const cells = rowCells(s, mi);
  assert.deepEqual(cells.map((c) => [c.col, c.span, c.item.mealId]), [[0, 5, 'yog'], [5, 2, 'toast']]);
  assert.equal(spanWords(cells[0].days), 'Mon – Fri');
  assert.equal(cells[0].keys.length, 5);
  const no = rowCells(s, reviewRows(ST)[0]);
  assert.deepEqual(no.map((c) => [c.col, c.span, c.pinned]), [[0, 2, false], [2, 1, true], [3, 4, false]]);
  const din = rowCells(s, reviewRows(ST)[4]);
  assert.deepEqual(din.map((c) => c.span), [1, 1, 5]);
  // Nothing planned for lunch: each empty day is its own cell, to add to.
  assert.deepEqual(rowCells(s, reviewRows(ST)[2]).map((c) => [c.span, c.item]), Array(7).fill([1, null]));
});

test('portions step through ½ … 1½, ones are dropped, kids stay at one', () => {
  const it = { mealId: 'nabe', who: ALL, portions: { nozomi: 0.75 } };
  assert.deepEqual(stepPortion(it, 'nozomi', 1), { mealId: 'nabe', who: ALL });
  assert.deepEqual(stepPortion(it, 'michael', 1), { mealId: 'nabe', who: ALL, portions: { nozomi: 0.75, michael: 1.25 } });
  assert.equal(stepPortion({ ...it, portions: { nozomi: 0.5 } }, 'nozomi', -1), null);
  assert.equal(stepPortion(it, 'mariko', 1), null);
});

test('a day on average, with the snack allowance on top', () => {
  const m = mv();
  const a = draftAverage(m, m.suggestion, 'nozomi');
  // 400 breakfast + dinner ¾ (6 × 480 + 520) / 7 + 150 snack
  assert.equal(Math.round(a.kcal), Math.round(400 + 0.75 * (6 * 480 + 520) / 7 + 150));
  assert.equal(a.snack, 150);
  assert.equal(draftAverage(m, m.suggestion, 'mariko'), null);
  assert.match(a.word, /under|On target|protein/);
});

test('alternates say what they change; our picks skip what’s already offered', () => {
  const m = mv();
  assert.deepEqual(altDelta(meal('a', 500, 50), meal('b', 480, 42)), { text: '+8 g protein', up: true });
  assert.deepEqual(altDelta(meal('a', 400, 42), meal('b', 480, 40)), { text: '−80 kcal', up: true });
  assert.deepEqual(ourPicks(m, 'dinner', ['nabe']).map((x) => x.id), ['yog', 'salmon', 'toast']);
});

test('settings helpers: snack in 50s within 0–1000, together and joining keep their order', () => {
  assert.equal(stepSnack(150, 1), 200);
  assert.equal(stepSnack(0, -1), null);
  assert.equal(stepSnack(1000, 1), null);
  assert.deepEqual(toggleTogether(ST, 'breakfast').together, ['breakfast', 'dinner']);
  assert.deepEqual(toggleJoin({ ...ST, dinnerJoin: ['sarina'] }, 'mariko').dinnerJoin, ['mariko', 'sarina']);
});

test('dinner tonight: the dish most of the family eats', () => {
  const m = { ...mv(), days: { [MON]: { dinner: [{ mealId: 'toast', who: ['michael'] }, { mealId: 'nabe', who: ALL }] } } };
  assert.deepEqual(dinnerTonight(m, MON), { name: 'nabe', imageFile: null });
  assert.equal(dinnerTonight(m, '2026-12-01'), null);
});

test('every planner screen renders without throwing, and escapes names', () => {
  const m = mv();
  m.library.push(meal('<i>x</i>', 300, 10));
  const sheet = (planner, mvv = m) => mealsSheet({ tab: 'plan', week: MON, day: MON, planner }, mvv, '2026-11-29');
  const p = { screen: 'plan', week: MON, start: 'fresh', asks: ['fish'], sel: null };
  assert.match(sheet(p), /Redo unpinned/);
  assert.match(sheet({ ...p, sel: { row: 4, col: 0 } }), /Swap for one of Eva’s other picks[\s\S]*salmon[\s\S]*Ask Eva:/);
  assert.match(sheet({ ...p, sel: { row: 2, col: 3 } }), /Nothing planned/);
  assert.match(sheet(p, { ...m, suggestion: null }), /Ask Eva to plan it/);
  assert.match(sheet(p, { ...m, suggestion: null, request: { week: MON, start: 'last', asks: ['fish'], keep: [] } }), /Eva is planning next week[\s\S]*Last week, refreshed[\s\S]*Fish twice/);
  assert.match(sheet({ ...p, screen: 'settings' }), /Snack allowance[\s\S]*150/);
  assert.ok(!sheet({ ...p, sel: { row: 4, col: 0 } }).includes('<i>x</i>'));
});

// ---- the board's own week (ASC-100) ----

test('the board’s week: cells carry each day’s index and what else the row has; a day with more never merges', () => {
  const days = week((i) => ({
    lunch: i === 2
      ? [{ mealId: 'natto', who: ['nozomi'] }, { mealId: 'bento', who: ['michael'] }, { mealId: 'soup', who: ['michael'] }]
      : [{ mealId: 'bento', who: ['michael'] }],
  }));
  const s = { week: MON, days };
  const mi = reviewRows(ST)[3];
  const cells = rowCells(s, mi);
  assert.deepEqual(cells.map((c) => [c.col, c.span, c.more]), [[0, 2, 0], [2, 1, 1], [3, 4, 0]]);
  assert.deepEqual(cells[1].indexes, [1]);
  assert.deepEqual(cells[0].indexes, [0, 0]);
  assert.deepEqual(cellAt(s, mi, 4), cells[2]);
  // Together rows put the meal most people eat first.
  const din = { [MON]: { dinner: [{ mealId: 'kid', who: ['mariko'] }, { mealId: 'nabe', who: ALL }] } };
  const [c0] = rowCells({ week: MON, days: din }, { slot: 'dinner', who: null });
  assert.equal(c0.item.mealId, 'nabe');
  assert.deepEqual([c0.indexes, c0.more], [[1], 1]);
});

test('the board’s week: a snack row only when one is planned', () => {
  assert.equal(weekRows(ST, {}, MON).length, 5);
  const rows = weekRows(ST, { '2026-12-03': { snack: [{ mealId: 'x', who: ['michael'] }] } }, MON);
  assert.deepEqual(rows[5], { slot: 'snack', who: null });
});

test('swapping from a row: just that person on a shared meal; everyone, with portions, on a together row', () => {
  const items = [{ mealId: 'nabe', who: ['nozomi', 'michael'], portions: { michael: 1.25 } }];
  assert.deepEqual(swapInRow(items, 0, { slot: 'lunch', who: 'michael' }, 'bento'),
    [{ mealId: 'nabe', who: ['nozomi'], portions: { michael: 1.25 } }, { mealId: 'bento', who: ['michael'] }]);
  assert.deepEqual(swapInRow(items, 0, { slot: 'dinner', who: null }, 'saba'), [{ mealId: 'saba', who: ['nozomi', 'michael'], portions: { michael: 1.25 } }]);
  assert.equal(swapInRow(items, 0, { slot: 'dinner', who: null }, 'nabe'), null);
  // Swapping onto a meal the slot already has joins its eaters rather than doubling it.
  const two = [{ mealId: 'a', who: ['michael'] }, { mealId: 'b', who: ['nozomi'] }];
  assert.deepEqual(swapInRow(two, 0, { slot: 'dinner', who: null }, 'b'), [{ mealId: 'b', who: ['nozomi', 'michael'] }]);
  // Taking off: the person on their row, the whole meal on a together row.
  assert.deepEqual(takeOffRow(items, 0, { slot: 'lunch', who: 'michael' }), [{ mealId: 'nabe', who: ['nozomi'], portions: { michael: 1.25 } }]);
  assert.deepEqual(takeOffRow(items, 0, { slot: 'dinner', who: null }), []);
});

test('the board’s average day counts only the days that plan something', () => {
  const m = mv();
  const days = { [MON]: { breakfast: [{ mealId: 'natto', who: ['nozomi'] }] }, '2026-12-01': { breakfast: [{ mealId: 'yog', who: ['nozomi'] }] } };
  const a = draftAverage(m, { week: MON, days }, 'nozomi', { plannedOnly: true });
  assert.equal(a.n, 2);
  assert.equal(a.kcal, (400 + 380) / 2 + 150); // the snack allowance on top
  assert.equal(draftAverage(m, { week: MON, days }, 'nozomi').kcal, (400 + 380) / 7 + 150); // the draft's whole week
  const none = draftAverage(m, { week: MON, days: {} }, 'michael', { plannedOnly: true });
  assert.deepEqual([none.n, none.word], [0, 'Nothing planned yet']);
});
