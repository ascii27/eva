import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PER_PAGE, addItem, dayShort, dayVerdict, defaultWho, macroSplit, mondayOf, panelPeople, pickerPage,
  removeItem, shownDays, targetGrams, toggleWho, weekLabel, weekName,
} from './meals.js';
import { mealsSheet } from './mealview.js';
import { WEEK_INGREDIENTS } from './plannerview.js';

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

test('target grams: 4 / 9 / 4 kcal per gram, as the server computes them', () => {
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

test('the sheet renders every view without throwing, and escapes names', () => {
  const mv = {
    library: [meal('x', '<b>Tofu</b>')], days: { '2026-11-30': { dinner: [{ mealId: 'x', who: ['michael'] }] } }, recent: [],
    targets: { michael: { kcal: 2200, protein: 36, fat: 28, carbs: 36, grams: {} } }, totals: {},
    suggestion: { week: '2026-11-30', days: {}, meals: [], note: 'Fish twice' }, request: null,
    weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
  };
  const base = { tab: 'plan', week: '2026-11-30', day: '2026-11-30', pick: null, preview: false };
  const plan = mealsSheet(base, mv, '2026-11-30');
  assert.match(plan, /Eva’s plan is ready/); // the head's one way into the planner
  assert.match(plan, /&lt;b&gt;Tofu/);
  assert.ok(!plan.includes('<b>Tofu'));
  assert.match(mealsSheet({ ...base, pick: { day: '2026-11-30', slot: 'dinner', who: ALL, page: 0 } }, mv, '2026-11-30'), /Who’s eating/);
  // Someone in Cadence: their goal is read-only here (ASC-90). Everyone else's is set on the board.
  const targets = mealsSheet({ ...base, tab: 'targets' }, { ...mv, cadenceGoals: ['michael', 'nozomi'] }, '2026-11-30');
  assert.match(targets, /2,200<\/span><span class="u">kcal/);
  assert.match(targets, /From Cadence/);
  assert.match(targets, /No target · set it in Cadence/); // Nozomi: in Cadence, no goal yet
  assert.doesNotMatch(targets, /data-who="(michael|nozomi)"/);
  assert.match(targets, /data-action="ml-target-set" data-who="mariko"/); // not in Cadence
  const onBoard = mealsSheet({ ...base, tab: 'targets' }, { ...mv, cadenceGoals: [] }, '2026-11-30');
  assert.match(onBoard, /data-action="ml-target" data-who="michael" data-field="kcal" data-dir="1"/);
  assert.match(onBoard, /data-action="ml-target-clear" data-who="michael"/);
  assert.match(onBoard, /data-action="ml-target-set" data-who="nozomi"/);
  assert.doesNotMatch(onBoard, /From Cadence/);
  assert.match(mealsSheet(base, { ...mv, suggestion: null }, '2026-11-30'), />Meal planner</);
  assert.match(mealsSheet(base, null, '2026-11-30'), />Meal planner</); // before the first state arrives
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
    days: { '2026-11-30': { dinner: [{ mealId: 'salmon', who: ['michael'] }] } }, recent: [], targets: {}, totals: {},
    suggestion: null, request: null, weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
  };
  const base = { tab: 'plan', week: '2026-11-30', day: '2026-11-30', pick: null, preview: false, detail: null, form: null };
  assert.match(mealsSheet({ ...base, who: 'michael' }, mv, '2026-11-30'), /data-action="ml-meal" data-id="salmon" data-day="2026-11-30" data-slot="dinner" data-index="0"/);
  const d = mealsSheet({ ...base, detail: { id: 'salmon', day: '2026-11-30', slot: 'dinner', index: 0 } }, mv, '2026-11-30');
  assert.match(d, /From a photo/);
  assert.match(d, /Take it off/);
  assert.match(d, /Salmon<\/span><span class="muted">100 g/);
  assert.match(mealsSheet({ ...base, detail: { id: 'est' } }, mv, '2026-11-30'), /Eva is working out the nutrition/);
  const pickDetail = mealsSheet({ ...base, pick: { day: '2026-11-30', slot: 'lunch', who: ['michael'], page: 0 }, detail: { id: 'salmon' } }, mv, '2026-11-30');
  assert.match(pickDetail, /Add it/);
  assert.match(mealsSheet({ ...base, form: { name: '<x>', slot: null, kcal: '', protein: '', fat: '', carbs: '', ingredients: [{ name: 'a', grams: '1' }] } }, mv, '2026-11-30'), /value="&lt;x&gt;"/);
  // No targets (none from Cadence yet): the card still shows, since it is the way into the planner.
  const bare = todayCard(mv, '2026-11-30');
  assert.match(bare, /Nozomi[\s\S]*Michael/);
  assert.doesNotMatch(bare, /Mariko|Sarina/);
  assert.equal(bare.match(/No target/g)?.length, 2);
  assert.doesNotMatch(bare, /ml-ttrack/);
  const plannedBare = { ...mv, totals: { '2026-11-30': { michael: { planned: { kcal: 1500, protein: 120, fat: 40, carbs: 150 } } } } };
  assert.match(todayCard(plannedBare, '2026-11-30'), /1,500<\/span><span class="muted">kcal · No target/);
  const withT = { ...mv, targets: { michael: { kcal: 2000, protein: 36, fat: 28, carbs: 36, grams: { protein: 180, fat: 62, carbs: 180 } } },
    totals: { '2026-11-30': { michael: { planned: { kcal: 1500, protein: 120, fat: 40, carbs: 150 } } } } };
  const card = todayCard(withT, '2026-11-30');
  assert.match(card, /Michael/);
  assert.doesNotMatch(card, /Mariko|eaten|Planned/i);
  assert.match(card, /1,500<\/span><span class="muted">\/ 2,000 kcal/);
  assert.match(card, /120<\/span><span class="muted">\/ 180 g protein/);
  assert.match(card, /ml-tfill " style="width:75%/);
  assert.match(card, /ml-tfill p" style="width:67%/);
  assert.match(todayCard(withT, '2026-12-01'), /0<\/span><span class="muted">\/ 2,000 kcal/);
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

test('the day view: one person at a time, their meals only, shared ones say with whom', () => {
  const mv = {
    library: [meal('shabu', 'Buta shabu'), meal('salad', 'Chicken salad')],
    days: { '2026-11-30': { dinner: [{ mealId: 'shabu', who: ['mariko', 'sarina', 'nozomi', 'michael'] }], lunch: [{ mealId: 'salad', who: ['nozomi', 'michael'] }] } },
    recent: [], targets: { nozomi: { kcal: 1700, protein: 30, fat: 30, carbs: 40 } }, totals: {}, suggestion: null, request: null, weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
  };
  const base = { tab: 'plan', week: '2026-11-30', day: '2026-11-30', pick: null, preview: false, detail: null, form: null };
  // No one chosen: the first person with a target.
  const html = mealsSheet(base, mv, '2026-11-30');
  assert.match(html, /class="ml-ptab on" data-action="ml-person" data-who="nozomi"/);
  assert.equal((html.match(/data-action="ml-person"/g) ?? []).length, 4);
  assert.equal((html.match(/data-action="ml-pick"/g) ?? []).length, 3); // one Add per slot; snacks aren't planned
  assert.match(html, /data-slot="lunch" data-index="0" data-for="nozomi"/);
  assert.match(html, /ml-shared">.*?With Michael<\/span>/);
  assert.match(html, /ml-shared">.*?Everyone<\/span>/);
  // Mariko: just the family dinner; lunch is empty.
  const m = mealsSheet({ ...base, who: 'mariko' }, mv, '2026-11-30');
  assert.doesNotMatch(m, /Chicken salad/);
  assert.match(m, /Add lunch/);
  assert.match(m, /aria-label="Mariko’s Mon 30 Nov"/);
});

test('the week view (ASC-100): the planner’s grid over the whole household; a card opens its drawer, an empty day the picker', () => {
  const mv = {
    library: [meal('shabu', 'Buta shabu'), meal('cake', 'Slice of cake', { nutrition: { kcal: 350, protein: 4, fat: 18, carbs: 40 } }), meal('onigiri', 'Onigiri bento', { slot: 'lunch' })],
    days: Object.fromEntries(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => [d, { lunch: [{ mealId: 'onigiri', who: ['michael'] }] }])),
    recent: [], targets: { michael: { kcal: 2000, protein: 30, fat: 30, carbs: 40 } },
    totals: {}, suggestion: null, request: null, weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
    settings: { together: ['dinner'], dinnerJoin: ['mariko', 'sarina'], snack: {} },
  };
  mv.days['2026-11-30'].dinner = [{ mealId: 'shabu', who: ALL, portions: { michael: 1.25 } }];
  mv.days['2026-12-01'].snack = [{ mealId: 'cake', who: ['michael'] }];
  const base = { tab: 'plan', mode: 'week', week: '2026-11-30', day: '2026-11-30', who: 'michael', pick: null, preview: false, detail: null, form: null, wsel: null };
  const html = mealsSheet(base, mv, '2026-12-01');
  assert.match(html, /class="evd-day on" data-action="ml-mode" data-mode="week"/);
  assert.equal((html.match(/data-action="ml-open-day"/g) ?? []).length, 7); // a day head opens the day view
  // Rows: Nozomi's and Michael's breakfast and lunch, dinner together, and a snack row only because one is planned.
  assert.match(html, /Dinner<span class="mp-pp">Together/);
  assert.match(html, /Snack<span class="mp-pp">Together/);
  assert.equal((html.match(/class="mp-lab"/g) ?? []).length, 6);
  // Michael's lunch Mon–Fri is one wide card; the dinner shows the portions.
  assert.match(html, /grid-column: 2 \/ span 5; grid-row: 5"[^>]*data-action="mw-sel" data-row="3" data-col="0"/);
  assert.match(html, /Mon – Fri · 500 kcal · 30 g protein/);
  assert.match(html, /<span>Mi 1¼<\/span>/);
  assert.match(html, /class="mp-card tall past"/); // Monday has gone
  // 42 cells, minus the dinner, the snack and the five lunches: each opens the picker for its row.
  assert.equal((html.match(/data-action="ml-pick"/g) ?? []).length, 35);
  assert.match(html, /data-action="ml-pick" data-day="2026-12-01" data-slot="dinner" data-with="mariko,sarina,nozomi,michael"/);
  assert.match(html, /data-action="ml-pick" data-day="2026-11-30" data-slot="breakfast" data-for="nozomi"/);
  // The rail: Michael's average over his five planned days (1,125 + 850 + 500 × 3) / 5; Nozomi has no target.
  assert.match(html, /A day, on average/);
  assert.match(html, /<span class="mp-num">695<\/span> \/ 2,000 kcal/);
  assert.match(html, /No target/);
  assert.match(html, /data-action="ml-tab" data-tab="targets"/);
  assert.doesNotMatch(html, /mp-drawer/);

  // The wide lunch: swap all five days, or change just one, or take it off.
  const wide = mealsSheet({ ...base, wsel: { row: 3, col: 2 } }, mv, '2026-12-01');
  assert.match(wide, /Michael’s lunch · Mon – Fri/);
  assert.match(wide, /Swap for one of ours · Mon – Fri/);
  assert.equal((wide.match(/class="evd-day" data-action="ml-meal" data-id="onigiri"/g) ?? []).length, 5);
  assert.match(wide, /Take it off Mon – Fri/);
  assert.doesNotMatch(wide, /data-action="mw-pick"/); // the full picker changes one day: only from a one-day card
  assert.match(wide, /class="mp-card row wide sel"/);
  // The dinner: everyone's portions, the girls' note, and the full picker.
  const din = mealsSheet({ ...base, wsel: { row: 4, col: 0 } }, mv, '2026-12-01');
  assert.match(din, /Dinner together · Mon/);
  assert.match(din, /data-action="mw-portion" data-who="nozomi"/);
  assert.match(din, /data-action="mw-portion" data-who="michael"/);
  assert.match(din, /Mariko and Sarina: one serving each/);
  assert.match(din, /data-action="mw-pick"/);
  assert.match(din, /data-action="mw-swap" data-id="cake"/);
  assert.match(din, /data-action="ml-meal" data-id="shabu" data-day="2026-11-30" data-slot="dinner" data-index="0">/);
  // Nothing on the board records food: no Quick add anywhere (ASC-90).
  const day = mealsSheet({ ...base, mode: 'day', day: '2026-12-01' }, mv, '2026-11-30');
  assert.doesNotMatch(day + html, /Quick add|ml-quick/);
});

test('the week view’s drawer shows the meal itself (ASC-106): picture, nutrition, serving, ingredients, source', () => {
  const ings = ['Salmon', 'Miso', 'Mirin', 'Rice', 'Spinach', 'Sesame'].map((name, i) => ({ name, grams: 10 * (i + 1), ...(name === 'Sesame' ? { guessed: true } : {}) }));
  const salmon = meal('salmon', 'Miso salmon <b>', {
    slot: 'dinner', imageFile: '0123456789abcdef.jpg', portion: '1 fillet and rice', recipeUrl: 'https://www.kurashiru.com/recipes/1',
    ingredients: ings, note: 'Extra rice for the girls', source: 'suggestion',
  });
  const mv = {
    library: [salmon, meal('soup', 'Soup', { estimating: true, nutrition: { kcal: 0, protein: 0, fat: 0, carbs: 0 } })],
    days: { '2026-11-30': { dinner: [{ mealId: 'salmon', who: ALL }], lunch: [{ mealId: 'soup', who: ['michael'] }] } },
    recent: [], targets: {}, totals: {}, suggestion: null, request: null, weeks: ['2026-11-23', '2026-11-30', '2026-12-07'],
    settings: { together: ['dinner'], dinnerJoin: ['mariko', 'sarina'], snack: {} },
  };
  const base = { tab: 'plan', mode: 'week', week: '2026-11-30', day: '2026-11-30', who: 'michael', pick: null, preview: false, detail: null, form: null };
  const din = mealsSheet({ ...base, wsel: { row: 4, col: 0 } }, mv, '2026-11-30');
  assert.match(din, /class="mp-drawer mp-wdr"/);
  assert.match(din, /<h3>Miso salmon &lt;b&gt;<\/h3>/);
  assert.match(din, /<img class="ml-dpic" src="\/meal-images\/0123456789abcdef.jpg"/);
  assert.match(din, /<span class="n">500<\/span><span class="u">kcal per serving/);
  assert.match(din, /<span class="k">protein<\/span><span class="g">30 g<\/span>/);
  assert.match(din, /One serving<\/span><span>1 fillet and rice/);
  // Four ingredient rows, then the rest counted; Details has them all.
  assert.equal(WEEK_INGREDIENTS, 4);
  assert.match(din, /<span>Mirin<\/span><span class="muted">30 g/);
  assert.doesNotMatch(din, /Spinach|Sesame/);
  assert.match(din, /and 2 more/);
  assert.match(din, /From Eva’s suggested week/);
  assert.match(din, /Recipe: kurashiru.com/);
  assert.match(din, /Extra rice for the girls/);
  assert.doesNotMatch(din, /Usually dinner/); // the row already says it
  // The changes are all still there.
  assert.match(din, /data-action="mw-portion" data-who="michael"/);
  assert.match(din, /data-action="mw-pick"/);
  assert.match(din, /data-action="mw-off"/);
  assert.match(din, /data-action="ml-meal" data-id="salmon"[^>]*>.*Details/s);
  // A meal Eva is still estimating: the note, no macros; no picture, no ingredients.
  const lunch = mealsSheet({ ...base, wsel: { row: 3, col: 0 } }, mv, '2026-11-30');
  assert.match(lunch, /Eva is working out the nutrition/);
  assert.doesNotMatch(lunch, /ml-dmacs|ml-dpic|Ingredients/);
  // Details still has the full list, and its usual slot.
  const details = mealsSheet({ ...base, detail: { id: 'salmon', day: '2026-11-30', slot: 'dinner', index: 0 } }, mv, '2026-11-30');
  assert.match(details, /Spinach[\s\S]*~60 g · Eva’s guess/);
  assert.match(details, /Usually dinner/);
});

test('a goal set on the board steps by 50 kcal and keeps the split at 100', async () => {
  const { stepTarget, cadenceGoal } = await import('./meals.js');
  const t = { kcal: 2000, protein: 30, fat: 30, carbs: 40 };
  assert.deepEqual(stepTarget(t, 'kcal', 1), { ...t, kcal: 2050 });
  assert.deepEqual(stepTarget(t, 'protein', 1), { ...t, protein: 31, carbs: 39 });
  assert.deepEqual(stepTarget(t, 'carbs', -1), { ...t, carbs: 39, fat: 31 });
  assert.equal(stepTarget({ ...t, kcal: 800 }, 'kcal', -1), null);
  assert.equal(cadenceGoal({ cadenceGoals: ['michael'] }, 'michael'), true);
  assert.equal(cadenceGoal({ cadenceGoals: ['michael'] }, 'nozomi'), false);
  assert.equal(cadenceGoal(null, 'nozomi'), false);
});
