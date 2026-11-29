import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PER_PAGE, addItem, dayShort, dayVerdict, defaultWho, eatenAsPlanned, macroSplit, mondayOf, panelPeople, pickerPage,
  removeItem, shownDays, stepTarget, targetGrams, todayRows, toggleWho, weekLabel, weekName,
} from './meals.js';
import { mealsSheet } from './mealview.js';

const ALL = ['mariko', 'sarina', 'nozomi', 'michael'];
const meal = (id, name, extra = {}) => ({ id, name, nutrition: { kcal: 500, protein: 30, fat: 15, carbs: 60 }, standard: false, slot: null, source: 'eva', archived: false, ...extra });

test('dates: Monday weeks and labels', () => {
  assert.equal(mondayOf('2026-12-06'), '2026-11-30');
  assert.equal(weekLabel('2026-11-30'), '30 Nov – 6 Dec');
  assert.equal(dayShort('2026-12-01'), 'Tue 1 Dec');
  assert.equal(weekName('2026-11-30', '2026-12-02'), 'This week');
  assert.equal(weekName('2026-11-23', '2026-12-02'), 'Last week');
  assert.equal(weekName('2026-12-07', '2026-12-02'), 'Next week');
});

test('adding a meal: new item, or the same meal gains eaters; full or unchanged is null', () => {
  const one = addItem([], 'salmon', ['michael']);
  assert.deepEqual(one, [{ mealId: 'salmon', who: ['michael'] }]);
  assert.deepEqual(addItem(one, 'salmon', ['mariko']), [{ mealId: 'salmon', who: ['mariko', 'michael'] }]);
  assert.equal(addItem(one, 'salmon', ['michael']), null);
  const full = Array.from({ length: 6 }, (_, i) => ({ mealId: `m${i}`, who: ALL }));
  assert.equal(addItem(full, 'salmon', ALL), null);
  assert.deepEqual(removeItem(full, 0).length, 5);
});

test('who: toggles in household order, never empty; defaults to the last item’s eaters', () => {
  assert.deepEqual(toggleWho(['michael'], 'mariko'), ['mariko', 'michael']);
  assert.deepEqual(toggleWho(['mariko', 'michael'], 'michael'), ['mariko']);
  assert.deepEqual(toggleWho(['michael'], 'michael'), ['michael']);
  assert.deepEqual(defaultWho([]), ALL);
  assert.deepEqual(defaultWho([{ mealId: 'x', who: ['michael'] }]), ['michael']);
});

test('picker: standards, then this slot’s meals, then recent, then by name; paged', () => {
  const mv = {
    library: [meal('a', 'Apple'), meal('b', 'Bento', { slot: 'lunch' }), meal('c', 'Curry', { standard: true }), meal('d', 'Donburi'), meal('z', 'Zaru soba')],
    recent: ['z', 'd'],
  };
  assert.deepEqual(pickerPage(mv, 'lunch', 0).items.map((m) => m.id), ['c', 'b', 'z', 'd', 'a']);
  const big = { library: Array.from({ length: PER_PAGE + 3 }, (_, i) => meal(`m${String(i).padStart(2, '0')}`, `Meal ${String(i).padStart(2, '0')}`)), recent: [] };
  const p = pickerPage(big, 'dinner', 5);
  assert.deepEqual([p.page, p.pages, p.items.length], [1, 2, 3]);
});

test('target steppers: kcal by 50 within limits; macros trade with carbs (or fat) to stay at 100', () => {
  const t = { kcal: 2000, protein: 30, fat: 30, carbs: 40 };
  assert.deepEqual(stepTarget(t, 'kcal', 1), { ...t, kcal: 2050 });
  assert.equal(stepTarget({ ...t, kcal: 800 }, 'kcal', -1), null);
  assert.deepEqual(stepTarget(t, 'protein', 1), { kcal: 2000, protein: 31, fat: 30, carbs: 39 });
  assert.deepEqual(stepTarget(t, 'carbs', 1), { kcal: 2000, protein: 30, fat: 29, carbs: 41 });
  assert.equal(stepTarget({ kcal: 2000, protein: 60, fat: 40, carbs: 0 }, 'protein', 1), null);
  for (const [f, d] of [['protein', 1], ['fat', -1], ['carbs', 1]]) {
    const n = stepTarget(t, f, d);
    assert.equal(n.protein + n.fat + n.carbs, 100);
  }
  assert.deepEqual(targetGrams({ kcal: 2000, protein: 36, fat: 28, carbs: 36 }), { protein: 180, fat: 62, carbs: 180 });
});

test('a day against a target: protein named first', () => {
  const target = { kcal: 2000, protein: 36, fat: 28, carbs: 36 };
  assert.deepEqual(macroSplit({ kcal: 2000, protein: 180, fat: 62, carbs: 180 }), { protein: 36, fat: 28, carbs: 36 });
  assert.equal(dayVerdict({ kcal: 2000, protein: 180, fat: 62, carbs: 180 }, target).word, 'On target');
  assert.equal(dayVerdict({ kcal: 1500, protein: 50, fat: 50, carbs: 200 }, target).word, 'Low on protein, under calories');
  assert.equal(dayVerdict({ kcal: 2600, protein: 230, fat: 80, carbs: 230 }, target).word, 'Over calories');
  assert.equal(dayVerdict({ kcal: 0, protein: 0, fat: 0, carbs: 0 }, target).word, 'Nothing planned');
  assert.equal(dayVerdict({ kcal: 1, protein: 1, fat: 1, carbs: 1 }, null), null);
});

test('the day panel lists people with targets or meals, in household order', () => {
  const mv = { targets: { michael: {} }, totals: { '2026-11-30': { sarina: {}, michael: {} } } };
  assert.deepEqual(panelPeople(mv, '2026-11-30'), ['sarina', 'michael']);
  assert.deepEqual(panelPeople(mv, '2026-12-01'), ['michael']);
  assert.deepEqual(panelPeople(mv, '2026-12-01', { '2026-12-01': { dinner: [{ mealId: 'x', who: ['mariko'] }] } }), ['mariko', 'michael']);
});

test('previewing Eva’s week shows hers, only for her week', () => {
  const mv = { days: { a: 1 }, suggestion: { week: '2026-12-07', days: { b: 2 } } };
  assert.deepEqual(shownDays(mv, '2026-12-07', true), { b: 2 });
  assert.deepEqual(shownDays(mv, '2026-11-30', true), { a: 1 });
  assert.deepEqual(shownDays(mv, '2026-12-07', false), { a: 1 });
});

test('eaten as planned, and today’s rows', () => {
  const mv = {
    library: [meal('salmon', 'Grilled salmon set'), meal('natto', 'Natto rice')],
    days: { '2026-11-30': { breakfast: [{ mealId: 'natto', who: ALL }], dinner: [{ mealId: 'salmon', who: ALL }, { mealId: 'ghost', who: ['michael'] }] } },
    actuals: [{ day: '2026-11-30', slot: 'dinner', match: 'as-planned', planned: { mealId: 'salmon' } }],
  };
  assert.ok(eatenAsPlanned(mv, '2026-11-30', 'dinner', 'salmon'));
  assert.ok(!eatenAsPlanned(mv, '2026-11-30', 'breakfast', 'natto'));
  assert.deepEqual(todayRows(mv, '2026-11-30').map((r) => [r.slot, r.items.map((i) => i.name)]), [['breakfast', ['Natto rice']], ['dinner', ['Grilled salmon set', 'A meal']]]);
});

test('the sheet renders every view without throwing, and escapes names', () => {
  const mv = {
    library: [meal('x', '<b>Tofu</b>')], days: { '2026-11-30': { dinner: [{ mealId: 'x', who: ['michael'] }] } }, recent: [],
    targets: { michael: { kcal: 2200, protein: 36, fat: 28, carbs: 36, grams: {} } }, totals: {}, actuals: [],
    suggestion: { week: '2026-11-30', days: {}, meals: [], note: 'Fish twice' }, request: null,
    weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
  };
  const base = { tab: 'plan', week: '2026-11-30', day: '2026-11-30', pick: null, preview: false };
  const plan = mealsSheet(base, mv, '2026-11-30');
  assert.match(plan, /Eva suggests a week/);
  assert.match(plan, /&lt;b&gt;Tofu/);
  assert.ok(!plan.includes('<b>Tofu'));
  assert.match(mealsSheet({ ...base, pick: { day: '2026-11-30', slot: 'dinner', who: ALL, page: 0 } }, mv, '2026-11-30'), /Who’s eating/);
  assert.match(mealsSheet({ ...base, tab: 'targets' }, mv, '2026-11-30'), /Set a target/);
  assert.match(mealsSheet(base, { ...mv, suggestion: null }, '2026-11-30'), /Copy last week/);
  assert.match(mealsSheet(base, null, '2026-11-30'), /Ask Eva/); // before the first state arrives
});

test('the add form: name required, nutrition all four or none, blank ingredient rows dropped', async () => {
  const { formBody, formFor } = await import('./mealview.js');
  const f = formFor(null, 'dinner', { day: '2026-11-30', slot: 'dinner', who: ['michael'] });
  assert.deepEqual([f.slot, f.addTo.slot, f.name], ['dinner', 'dinner', '']);
  assert.equal(formBody(f), 'Give the meal a name');
  assert.equal(formBody({ ...f, name: 'Okonomiyaki', kcal: '600' }), 'Fill in all four numbers, or leave them all for Eva');
  assert.equal(formBody({ ...f, name: 'X', kcal: 'lots', protein: '1', fat: '1', carbs: '1' }), 'Numbers only, please');
  assert.deepEqual(formBody({ ...f, name: ' Okonomiyaki ', ingredients: [{ name: 'Cabbage', grams: '150' }, { name: '', grams: '' }] }),
    { name: 'Okonomiyaki', slot: 'dinner', nutrition: null, ingredients: [{ name: 'Cabbage', grams: 150 }] });
  assert.deepEqual(formBody({ ...f, name: 'X', ingredients: [{ name: 'Pork', grams: '' }, { name: 'Rice', grams: '150', guessed: true }] }).ingredients,
    [{ name: 'Pork', grams: null }, { name: 'Rice', grams: 150, guessed: true }]);
  assert.equal(formBody({ ...f, name: 'X', ingredients: [{ name: 'Pork', grams: 'lots' }] }), 'How many grams of Pork?');
  assert.deepEqual(formBody({ ...f, name: 'X', kcal: '620', protein: '38,5', fat: '22', carbs: '60' }).nutrition, { kcal: 620, protein: 38.5, fat: 22, carbs: 60 });
  const edit = formFor(meal('x', 'Saba', { estimating: false, ingredients: [{ name: 'Saba', grams: 120 }] }));
  assert.deepEqual([edit.id, edit.kcal, edit.ingredients[0].grams], ['x', '500', '120']);
  assert.equal(formFor(meal('y', 'New', { estimating: true, nutrition: { kcal: 0, protein: 0, fat: 0, carbs: 0 } })).kcal, '');
});

test('details, form and today card render; grid meals open details', async () => {
  const { todayCard } = await import('./mealview.js');
  const mv = {
    library: [meal('salmon', 'Grilled salmon', { ingredients: [{ name: 'Salmon', grams: 100 }], source: 'photo' }), meal('est', 'Mystery', { estimating: true, nutrition: { kcal: 0, protein: 0, fat: 0, carbs: 0 } })],
    days: { '2026-11-30': { dinner: [{ mealId: 'salmon', who: ['michael'] }] } }, recent: [], targets: {}, totals: {}, actuals: [],
    suggestion: null, request: null, weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
  };
  const base = { tab: 'plan', week: '2026-11-30', day: '2026-11-30', pick: null, preview: false, detail: null, form: null };
  assert.match(mealsSheet(base, mv, '2026-11-30'), /data-action="ml-meal" data-id="salmon" data-day="2026-11-30" data-slot="dinner" data-index="0"/);
  const d = mealsSheet({ ...base, detail: { id: 'salmon', day: '2026-11-30', slot: 'dinner', index: 0 } }, mv, '2026-11-30');
  assert.match(d, /From a photo/);
  assert.match(d, /Take it off/);
  assert.match(d, /Salmon<\/span><span class="muted">100 g/);
  assert.match(mealsSheet({ ...base, detail: { id: 'est' } }, mv, '2026-11-30'), /Eva is working out the nutrition/);
  const pickDetail = mealsSheet({ ...base, pick: { day: '2026-11-30', slot: 'lunch', who: ['michael'], page: 0 }, detail: { id: 'salmon' } }, mv, '2026-11-30');
  assert.match(pickDetail, /Add it/);
  assert.match(mealsSheet({ ...base, form: { name: '<x>', slot: null, kcal: '', protein: '', fat: '', carbs: '', ingredients: [{ name: 'a', grams: '1' }] } }, mv, '2026-11-30'), /value="&lt;x&gt;"/);
  assert.equal(todayCard(mv, '2026-11-30'), ''); // no targets: no card
  const withT = { ...mv, targets: { michael: { kcal: 2000, protein: 36, fat: 28, carbs: 36, grams: { protein: 180, fat: 62, carbs: 180 } } },
    totals: { '2026-11-30': { michael: { planned: { kcal: 1500, protein: 120, fat: 40, carbs: 150 }, eaten: { kcal: 500, protein: 45, fat: 15, carbs: 50 } } } } };
  const card = todayCard(withT, '2026-11-30');
  assert.match(card, /Michael/);
  assert.doesNotMatch(card, /Mariko/);
  assert.match(card, /500<\/span><span class="muted"> \/ 2,000 kcal/);
  assert.match(card, /45<\/span><span class="muted"> \/ 180 g/);
  assert.match(card, /width:75%"><\/span><span class="ml-teat" style="width:25%/);
  assert.match(todayCard(withT, '2026-12-01'), /Nothing logged yet · Planned 0 kcal/);
});

test('per person: take one eater off a shared meal, share with one more', async () => {
  const { dropEater, shareWith } = await import('./meals.js');
  const items = [{ mealId: 'shabu', who: ['mariko', 'sarina', 'michael'] }, { mealId: 'salad', who: ['michael'] }];
  assert.deepEqual(dropEater(items, 0, 'michael')[0].who, ['mariko', 'sarina']);
  assert.deepEqual(dropEater(items, 1, 'michael'), [items[0]]);
  assert.deepEqual(dropEater(items, 0, null), [items[1]]);
  assert.deepEqual(shareWith(items, 1, 'nozomi')[1].who, ['nozomi', 'michael']);
  assert.deepEqual(shareWith(items, 0, 'sarina')[0].who, ['mariko', 'michael']);
  assert.equal(shareWith(items, 1, 'michael'), null); // never the last eater
});

test('the day view: a column per person, their meals only, family meals unlabelled', () => {
  const mv = {
    library: [meal('shabu', 'Buta shabu'), meal('salad', 'Chicken salad')],
    days: { '2026-11-30': { dinner: [{ mealId: 'shabu', who: ['mariko', 'sarina', 'nozomi', 'michael'] }], lunch: [{ mealId: 'salad', who: ['nozomi', 'michael'] }] } },
    recent: [], targets: {}, totals: {}, actuals: [], suggestion: null, request: null, weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
  };
  const html = mealsSheet({ tab: 'plan', week: '2026-11-30', day: '2026-11-30', pick: null, preview: false, detail: null, form: null }, mv, '2026-11-30');
  assert.equal((html.match(/data-action="ml-pick" data-day="2026-11-30" data-slot="lunch"/g) ?? []).length, 4);
  assert.match(html, /data-slot="lunch" data-index="0" data-for="michael"/);
  assert.doesNotMatch(html, /data-slot="lunch" data-index="0" data-for="mariko"/);
  assert.match(html, /ml-shared">.*?No<\/span>/);
  assert.equal((html.match(/class="ml-shared"/g) ?? []).length, 2); // lunch, not the family dinner
});
