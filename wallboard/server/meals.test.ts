import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boardMeal, boardMealId, estimateMessage, needsEstimate, imagesWanted, missingDetails, setImageFile, parseBoardMeal, restoreMeal,
  approveSuggestion, archiveMeal, cancelRequest, ate, copyWeek, parseQuick, quickAdd, missingDetails as missing2, emptyMeals, macroSplit, mealsView,
  mondayOf, parseAte, parseItems, parseMeal, parseSuggestion, parseTarget, plannedFor, pruneMeals, replaceWeek, requestSuggestion,
  reviveMeals, setSlot, setStandard, setTarget, slotAt, suggest, suggestMessage, targetGrams, upsertMeal, weekPlan,
  REASK_MS, type MealInput, type MealsState,
  askCell, cellKey, cellMessage, parseRequest, parseSettings, setDraftSlot, setPin, setSettings, snackFor, swapCell, unaskCell, unapproveSuggestion, UNDO_MS, DEFAULT_SETTINGS,
} from './meals.ts';
import { apply, emptyState, reviveState, view } from './state.ts';

const ok = (r: MealsState | null | string): MealsState => {
  assert.equal(typeof r, 'object', `expected a state, got ${JSON.stringify(r)}`);
  assert.ok(r);
  return r as MealsState;
};
const meal = (name: string, kcal: number, protein: number, fat: number, carbs: number, extra: Partial<MealInput> = {}): MealInput =>
  ({ name, nutrition: { kcal, protein, fat, carbs }, ...extra });

/** A library with three meals. */
function lib(): MealsState {
  let m = emptyMeals();
  m = ok(upsertMeal(m, 'natto-rice', meal('Natto rice + miso', 450, 22, 10, 65, { slot: 'breakfast' }), 1));
  m = ok(upsertMeal(m, 'salmon', meal('Grilled salmon set', 620, 38, 22, 60, { slot: 'dinner' }), 1));
  m = ok(upsertMeal(m, 'oyakodon', meal('Oyakodon', 700, 35, 18, 95), 1));
  return m;
}
const ALL = ['michael', 'nozomi', 'mariko', 'sarina'];
const MON = '2026-11-30'; // a Monday
const LAST = '2026-11-23';

test('weeks run Monday to Sunday', () => {
  assert.equal(mondayOf('2026-11-30'), '2026-11-30');
  assert.equal(mondayOf('2026-12-06'), '2026-11-30');
  assert.equal(mondayOf('2026-11-29'), '2026-11-23');
  assert.equal(mondayOf('2027-01-01'), '2026-12-28');
});

test('a photo with no slot gets one from the Tokyo time', () => {
  const at = (h: number, m = 0) => Date.UTC(2026, 10, 30, h - 9, m);
  assert.equal(slotAt(at(7, 30)), 'breakfast');
  assert.equal(slotAt(at(12, 15)), 'lunch');
  assert.equal(slotAt(at(15, 30)), 'snack');
  assert.equal(slotAt(at(19)), 'dinner');
});

test('targets are percent of calories; grams follow 4/9/4 kcal per gram', () => {
  assert.deepEqual(targetGrams({ kcal: 2000, protein: 36, fat: 28, carbs: 36 }), { protein: 180, fat: 62, carbs: 180 });
  assert.deepEqual(parseTarget({ kcal: 2000, protein: 36, fat: 28, carbs: 36 }), { kcal: 2000, protein: 36, fat: 28, carbs: 36 });
  assert.match(String(parseTarget({ kcal: 2000, protein: 36, fat: 30, carbs: 36 })), /add up to 100/);
  assert.match(String(parseTarget({ kcal: 200, protein: 30, fat: 30, carbs: 40 })), /kcal/);
  assert.match(String(parseTarget({ kcal: 2000, protein: 30.5, fat: 29.5, carbs: 40 })), /whole percent/);
});

test('macro split is each macro’s share of the macros’ calories', () => {
  assert.deepEqual(macroSplit({ kcal: 620, protein: 38, fat: 22, carbs: 60 }), { protein: 26, fat: 34, carbs: 41 });
  assert.equal(macroSplit({ kcal: 0, protein: 0, fat: 0, carbs: 0 }), null);
});

test('meals: validated, upserted, unchanged re-push is a no-op, archive keeps the record', () => {
  assert.match(String(parseMeal({ name: '', nutrition: {} })), /name/);
  assert.match(String(parseMeal({ name: 'X', nutrition: { kcal: -1, protein: 0, fat: 0, carbs: 0 } })), /kcal/);
  assert.match(String(parseMeal({ name: 'X', nutrition: { kcal: 1, protein: 0, fat: 0, carbs: 0 }, slot: 'brunch' })), /slot/);
  const custom = parseMeal({ name: 'Chicken salad', nutrition: { kcal: 380, protein: 40, fat: 15, carbs: 20 }, ingredients: [{ name: 'Chicken breast', grams: 150 }, { name: 'Cabbage', grams: 100 }] });
  assert.equal(typeof custom, 'object');
  let m = lib();
  assert.equal(upsertMeal(m, 'salmon', meal('Grilled salmon set', 620, 38, 22, 60, { slot: 'dinner' }), 9), null);
  m = ok(upsertMeal(m, 'salmon', meal('Grilled salmon set', 640, 40, 22, 60), 9));
  assert.equal(m.library.salmon.nutrition.kcal, 640);
  assert.equal(m.library.salmon.slot, 'dinner'); // absent fields keep their value
  assert.match(String(upsertMeal(m, 'bad id!', meal('x', 1, 0, 0, 0), 1)), /id/);
  m = ok(archiveMeal(m, 'salmon', 10));
  assert.ok(m.library.salmon.archived);
  assert.equal(archiveMeal(m, 'salmon', 11), null);
  assert.ok(!mealsView(m, MON).library.some((x) => x.id === 'salmon'));
});

test('the board stars a standard; standards come first in the view', () => {
  let m = ok(setStandard(lib(), 'oyakodon', true, 5));
  assert.equal(setStandard(m, 'oyakodon', true, 6), null);
  assert.match(String(setStandard(m, 'nope', true, 6)), /no such meal/);
  assert.deepEqual(mealsView(m, MON).library.map((x) => x.id), ['oyakodon', 'salmon', 'natto-rice']);
});

test('setSlot is a set: same list is a no-op, empty removes the slot and the day', () => {
  let m = ok(setSlot(lib(), MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  assert.equal(setSlot(m, MON, 'dinner', [{ mealId: 'salmon', who: ALL }]), null);
  assert.match(String(setSlot(m, MON, 'dinner', [{ mealId: 'ghost', who: ALL }])), /no such meal/);
  assert.match(String(setSlot(m, MON, 'elevenses' as never, [])), /slot/);
  m = ok(setSlot(m, MON, 'dinner', []));
  assert.equal(m.days[MON], undefined);
});

test('planned totals count one serving per item a person eats', () => {
  let m = lib();
  m = ok(setSlot(m, MON, 'breakfast', [{ mealId: 'natto-rice', who: ALL }]));
  m = ok(setSlot(m, MON, 'lunch', [{ mealId: 'oyakodon', who: ['michael'] }]));
  m = ok(setSlot(m, MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  assert.deepEqual(plannedFor(m, MON, 'michael'), { kcal: 1770, protein: 95, fat: 50, carbs: 220 });
  assert.equal(plannedFor(m, MON, 'sarina').kcal, 1070);
  assert.equal(plannedFor(m, '2026-12-01', 'michael').kcal, 0);
});

test('copy last week: day for day, replaces the target week, skips archived meals', () => {
  let m = lib();
  m = ok(setSlot(m, LAST, 'breakfast', [{ mealId: 'natto-rice', who: ALL }]));      // Mon
  m = ok(setSlot(m, '2026-11-27', 'dinner', [{ mealId: 'salmon', who: ALL }]));     // Fri
  m = ok(setSlot(m, '2026-11-28', 'dinner', [{ mealId: 'oyakodon', who: ALL }]));   // Sat
  m = ok(setSlot(m, '2026-12-02', 'lunch', [{ mealId: 'oyakodon', who: ['michael'] }])); // this week already had a lunch
  m = ok(archiveMeal(m, 'oyakodon', 5));
  const next = ok(copyWeek(m, LAST, MON));
  assert.deepEqual(weekPlan(next, MON), {
    '2026-11-30': { breakfast: [{ mealId: 'natto-rice', who: ALL }] },
    '2026-12-04': { dinner: [{ mealId: 'salmon', who: ALL }] },
  });
  assert.deepEqual(weekPlan(next, LAST), weekPlan(m, LAST)); // the source is untouched
  assert.equal(copyWeek(next, LAST, MON), null);              // again: nothing changes
  assert.match(String(copyWeek(m, '2026-11-16', MON)), /nothing planned/);
  assert.match(String(copyWeek(m, '2026-11-24', MON)), /Mondays/);
});

test('replaceWeek (the undo of a copy) refuses days outside the week', () => {
  const m = ok(setSlot(lib(), MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  const back = ok(replaceWeek(m, MON, {}));
  assert.deepEqual(weekPlan(back, MON), {});
  assert.match(String(replaceWeek(m, MON, { '2026-12-07': { dinner: [{ mealId: 'salmon', who: ALL }] } })), /not in the week/);
});

test('targets: set, unchanged is a no-op, null clears', () => {
  let m = ok(setTarget(lib(), 'michael', { kcal: 2200, protein: 36, fat: 28, carbs: 36 }));
  assert.equal(setTarget(m, 'michael', { kcal: 2200, protein: 36, fat: 28, carbs: 36 }), null);
  m = ok(setTarget(m, 'michael', null));
  assert.deepEqual(m.targets, {});
});

test('a suggested week: new meals ride along, join the library only when approved', () => {
  let m = ok(requestSuggestion(lib(), MON, 100));
  assert.equal(requestSuggestion(m, MON, 200), null);                     // a second tap soon after
  assert.ok(requestSuggestion(m, MON, 100 + REASK_MS));                    // later, it asks again
  const body = {
    week: MON, note: 'Protein-first week, fish twice',
    meals: [{ id: 'tofu-steak', name: 'Tofu steak', nutrition: { kcal: 420, protein: 30, fat: 20, carbs: 25 },
      ingredients: [{ name: 'Momen tofu', grams: 200 }, { name: 'Soy sauce', grams: 10 }], portion: '1 steak (about 220 g)',
      recipeUrl: 'https://www.example.jp/recipes/tofu-steak', image: 'https://www.example.jp/img/tofu.jpg' },
      { id: 'salmon', name: 'Renamed salmon', nutrition: { kcal: 1, protein: 1, fat: 1, carbs: 1 } }],
    days: { '2026-12-01': { dinner: [{ mealId: 'tofu-steak', who: ALL }], breakfast: [{ mealId: 'natto-rice', who: ALL }] } },
  };
  const s = parseSuggestion(body, m);
  assert.equal(typeof s, 'object');
  m = suggest(m, s as Exclude<typeof s, string>, 300);
  assert.equal(m.request, null);                                          // answered
  assert.deepEqual(m.suggestion!.meals.map((x) => x.id), ['tofu-steak']);  // an existing meal is only referenced
  assert.equal(m.library['tofu-steak'], undefined);
  const approved = ok(approveSuggestion(m, 400));
  assert.equal(approved.suggestion, null);
  assert.equal(approved.library['tofu-steak'].source, 'suggestion');
  assert.equal(approved.library.salmon.name, 'Grilled salmon set');
  assert.deepEqual(approved.days['2026-12-01'].dinner, [{ mealId: 'tofu-steak', who: ALL }]);
  assert.match(String(approveSuggestion(approved, 500)), /no suggestion/);
});

test('a suggestion is refused for unknown meals, days outside its week, or an empty week', () => {
  const m = lib();
  assert.match(String(parseSuggestion({ week: MON, days: { '2026-12-01': { dinner: [{ mealId: 'ghost', who: ALL }] } } }, m)), /no such meal/);
  assert.match(String(parseSuggestion({ week: MON, days: { '2026-12-08': { dinner: [{ mealId: 'salmon', who: ALL }] } } }, m)), /not in the week/);
  assert.match(String(parseSuggestion({ week: MON, days: {} }, m)), /at least one/);
  assert.match(String(parseSuggestion({ week: '2026-12-01', days: {} }, m)), /Monday/);
});

test('dismiss and never mind', () => {
  const m = ok(requestSuggestion(lib(), MON, 1));
  assert.equal(ok(cancelRequest(m)).request, null);
  assert.equal(cancelRequest(lib()), null);
  assert.match(suggestMessage(m, m.request!), /week of Monday 30 Nov \(2026-11-30\).*eva-meals/);
});

test('a food photo is the plan: as planned changes nothing, else it replaces their items', () => {
  let m = lib();
  m = ok(setSlot(m, MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  m = ok(setSlot(m, MON, 'lunch', [{ mealId: 'oyakodon', who: ['nozomi'] }]));
  const at = Date.UTC(2026, 10, 30, 10); // 19:00 Tokyo
  const input = parseAte({ who: 'michael', name: 'grilled salmon SET', nutrition: { kcal: 600, protein: 36, fat: 20, carbs: 60 } }, at);
  assert.equal(typeof input, 'object');
  const a = input as Exclude<typeof input, string>;
  assert.equal(a.day, MON);
  assert.equal(a.slot, 'dinner');
  // Same meal (by name): nothing changes.
  const same = ate(m, { ...a, id: 'slack-1' }, at);
  assert.ok(typeof same === 'object');
  assert.equal(same.meals, null);
  assert.deepEqual(same.result, { change: 'as-planned', mealId: 'salmon', was: ['Grilled salmon set'] });

  // Something else: Michael comes off the family salmon, the rest keep it; a one-off meal.
  const ramen = ate(m, { ...a, name: 'Tonkotsu ramen', nutrition: { kcal: 900, protein: 35, fat: 40, carbs: 100 }, id: 'slack-2' }, at);
  assert.ok(typeof ramen === 'object' && ramen.meals);
  assert.equal(ramen.result.change, 'replaced');
  assert.deepEqual(ramen.result.was, ['Grilled salmon set']);
  const id = ramen.result.mealId;
  assert.equal(id, 'ate-slack-2');
  assert.deepEqual(ramen.meals.days[MON].dinner, [{ mealId: 'salmon', who: ['nozomi', 'mariko', 'sarina'] }, { mealId: id, who: ['michael'] }]);
  assert.equal(ramen.meals.library[id].oneOff, true); // kept out of the picker
  assert.ok(!mealsView(ramen.meals, MON).library.some((x) => x.id === id && !x.oneOff));
  assert.equal(ramen.meals.library[id].source, 'photo');
  assert.equal(plannedFor(ramen.meals, MON, 'michael').kcal, 900);
  // A retry of the same photo changes nothing more.
  const again = ate(ramen.meals, { ...a, name: 'Tonkotsu ramen', nutrition: { kcal: 900, protein: 35, fat: 40, carbs: 100 }, id: 'slack-2' }, at + 1);
  assert.ok(typeof again === 'object');
  assert.equal(again.meals, null);
  assert.equal(again.result.change, 'as-planned');

  // Nothing planned for him at lunch (that's Nozomi's): added, saved to the library.
  const lunch = ate(m, { ...a, slot: 'lunch', name: 'Katsu curry', saveAs: 'katsu-curry', id: 'slack-3' }, at);
  assert.ok(typeof lunch === 'object' && lunch.meals);
  assert.equal(lunch.result.change, 'added');
  assert.equal(lunch.meals.library['katsu-curry'].oneOff, false);
  assert.deepEqual(lunch.meals.days[MON].lunch, [{ mealId: 'oyakodon', who: ['nozomi'] }, { mealId: 'katsu-curry', who: ['michael'] }]);

  // Eating what someone else has in that slot joins their item.
  const shared = ate(m, { ...a, slot: 'lunch', name: 'x', mealId: 'oyakodon', id: 'slack-4' }, at);
  assert.ok(typeof shared === 'object' && shared.meals);
  assert.deepEqual(shared.meals.days[MON].lunch, [{ mealId: 'oyakodon', who: ['nozomi', 'michael'] }]);
  assert.match(String(parseAte({ who: 'Michael!', name: 'x', nutrition: { kcal: 1, protein: 0, fat: 0, carbs: 0 } }, at)), /who/);
});

test('quick add: a one-off on the plan, out of the library and copied weeks, estimating', () => {
  let m = ok(setSlot(lib(), LAST, 'snack', [{ mealId: 'natto-rice', who: ['michael'] }]));
  const q = parseQuick({ day: LAST, slot: 'snack', who: ['michael'], name: 'Slice of cake', kcal: 350 });
  assert.equal(typeof q, 'object');
  m = ok(quickAdd(m, 'quick-cake-1', q as Exclude<typeof q, string>, 5));
  const cake = m.library['quick-cake-1'];
  assert.deepEqual([cake.oneOff, cake.estimating, cake.nutrition.kcal, cake.source], [true, true, 350, 'board']);
  assert.deepEqual(m.days[LAST].snack, [{ mealId: 'natto-rice', who: ['michael'] }, { mealId: 'quick-cake-1', who: ['michael'] }]);
  assert.equal(plannedFor(m, LAST, 'michael').kcal, 450 + 350);
  // Named on a shown day: the view carries it (for its name), the picker doesn't offer it.
  const v = mealsView(m, MON);
  assert.ok(v.library.some((x) => x.id === 'quick-cake-1'));
  assert.ok(!v.recent.includes('quick-cake-1'));
  // Copying last week leaves the one-off behind.
  const copied = ok(copyWeek(m, LAST, MON));
  assert.deepEqual(copied.days[MON].snack, [{ mealId: 'natto-rice', who: ['michael'] }]);
  // hermes fills it in; it stays a one-off and owes nothing else.
  const filled = ok(upsertMeal(m, 'quick-cake-1', meal('Slice of cake', 350, 5, 18, 42), 6));
  assert.deepEqual([filled.library['quick-cake-1'].oneOff, filled.library['quick-cake-1'].estimating], [true, false]);
  assert.deepEqual(missing2(filled.library['quick-cake-1']), []);
  assert.match(estimateMessage(cake), /quick-added "Slice of cake" \(id quick-cake-1\).*They typed 350 kcal; keep that/);
  assert.match(String(parseQuick({ day: LAST, slot: 'snack', who: [], name: 'x' })), /who/);
  assert.match(String(parseQuick({ day: LAST, slot: 'snack', who: ['michael'], name: '' })), /name/);
});

test('old saved actuals are dropped on revive', () => {
  const m = reviveMeals({ ...lib(), actuals: [{ id: 'x', who: 'michael', day: MON, slot: 'dinner', nutrition: { kcal: 1, protein: 0, fat: 0, carbs: 0 } }] });
  assert.equal('actuals' in m, false);
});

test('the view: three weeks, totals for everyone with a target or a meal, recent by use', () => {
  let m = lib();
  m = ok(setTarget(m, 'michael', { kcal: 2200, protein: 36, fat: 28, carbs: 36 }));
  m = ok(setSlot(m, MON, 'dinner', [{ mealId: 'salmon', who: ['michael', 'mariko'] }]));
  m = ok(setSlot(m, LAST, 'dinner', [{ mealId: 'salmon', who: ['michael'] }]));
  m = ok(setSlot(m, LAST, 'lunch', [{ mealId: 'oyakodon', who: ['michael'] }]));
  m = ok(setSlot(m, '2026-11-01', 'lunch', [{ mealId: 'natto-rice', who: ['michael'] }])); // too old for the view
  const v = mealsView(m, '2026-12-02');
  assert.deepEqual(v.weeks, [LAST, MON, '2026-12-07']);
  assert.deepEqual(Object.keys(v.days).sort(), [LAST, MON]);
  assert.deepEqual(Object.keys(v.totals[MON]).sort(), ['mariko', 'michael']);
  assert.equal(v.totals[MON].mariko.planned.kcal, 620);
  assert.deepEqual(Object.keys(v.totals['2026-12-13']), ['michael']); // a target alone puts him in
  assert.deepEqual(v.recent, ['salmon', 'oyakodon']);
  assert.deepEqual(v.targets.michael.grams, { protein: 198, fat: 68, carbs: 198 });
});

test('prune: old weeks and logs go, finished weeks’ suggestions and requests go', () => {
  let m = ok(setSlot(lib(), '2026-09-01', 'dinner', [{ mealId: 'salmon', who: ALL }]));
  m = ok(setSlot(m, MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  m = ok(requestSuggestion(m, LAST, 1));
  const p = pruneMeals(m, MON)!;
  assert.deepEqual(Object.keys(p.days), [MON]);
  assert.equal(p.request, null);
  assert.equal(pruneMeals(p, MON), null);
});

test('state: meals are stored, viewed, pruned and revived', () => {
  let s = emptyState('log-1');
  const meals = ok(setSlot(lib(), MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  s = apply(s, { type: 'meals.set', meals })!;
  assert.equal(s.version, 1);
  assert.equal(apply(s, { type: 'meals.set', meals: s.meals }), null);
  const v = view(s, Date.UTC(2026, 10, 30, 3));
  assert.equal(v.meals.days[MON].dinner![0].mealId, 'salmon');
  const back = reviveState(JSON.parse(JSON.stringify(s)), 'x');
  assert.deepEqual(back.meals, s.meals);
  assert.deepEqual(reviveState({ chores: [], panels: {} }, 'x').meals, emptyMeals()); // a file from before meals
  assert.deepEqual(reviveMeals({ days: { [MON]: { dinner: [{ mealId: 'ghost', who: ALL }] } } }).days, {});
});

test('the board adds a meal: typed name, nutrition all or nothing, blank means Eva estimates', () => {
  assert.equal(boardMealId('Mama’s Curry!', 'a1b2c3'), 'mama-s-curry-a1b2c3');
  assert.equal(boardMealId('お好み焼き', 'a1b2c3'), 'meal-a1b2c3');
  assert.match(String(parseBoardMeal({ name: ' ' })), /name/);
  assert.match(String(parseBoardMeal({ name: 'X', nutrition: { kcal: 300 } })), /protein/);
  const blank = parseBoardMeal({ name: 'Okonomiyaki', slot: 'dinner', ingredients: [{ name: 'Cabbage', grams: 150 }, { name: 'Pork belly', grams: 60 }] });
  assert.ok(typeof blank === 'object' && blank.nutrition === null);
  let m = ok(boardMeal(lib(), 'okonomiyaki-1', blank as Exclude<typeof blank, string>, 5));
  const added = m.library['okonomiyaki-1'];
  assert.deepEqual([added.source, added.estimating, added.nutrition.kcal, added.slot], ['board', true, 0, 'dinner']);
  assert.match(estimateMessage(added), /"Okonomiyaki" \(id okonomiyaki-1\).*Cabbage 150 g, Pork belly 60 g.*meal okonomiyaki-1/);
  // hermes fills it in: no longer estimating, the board's fields kept
  m = ok(upsertMeal(m, 'okonomiyaki-1', meal('Okonomiyaki', 620, 22, 30, 60), 9));
  assert.deepEqual([m.library['okonomiyaki-1'].estimating, m.library['okonomiyaki-1'].ingredients.length], [false, 2]);
  // an edit with the numbers typed in
  const typed = parseBoardMeal({ name: 'Okonomiyaki (big)', nutrition: { kcal: 800, protein: 28, fat: 38, carbs: 80 } });
  m = ok(boardMeal(m, 'okonomiyaki-1', typed as Exclude<typeof typed, string>, 10));
  assert.deepEqual([m.library['okonomiyaki-1'].name, m.library['okonomiyaki-1'].estimating, m.library['okonomiyaki-1'].source], ['Okonomiyaki (big)', false, 'board']);
  assert.equal(boardMeal(m, 'okonomiyaki-1', typed as Exclude<typeof typed, string>, 11), null);
});

test('archive from the board, and its undo', () => {
  const m = ok(archiveMeal(lib(), 'salmon', 1));
  const back = ok(restoreMeal(m, 'salmon', 2));
  assert.equal(back.library.salmon.archived, false);
  assert.equal(restoreMeal(back, 'salmon', 3), null);
  assert.match(String(restoreMeal(back, 'ghost', 3)), /no such meal/);
});

test('an ingredient with no weight: Eva guesses it, the guess is marked, a typed weight clears it', () => {
  const typed = parseBoardMeal({ name: 'Curry', nutrition: { kcal: 700, protein: 25, fat: 25, carbs: 90 }, ingredients: [{ name: 'Rice', grams: null }, { name: 'Pork', grams: 80 }] });
  assert.ok(typeof typed === 'object');
  assert.deepEqual(typed.ingredients, [{ name: 'Rice', grams: null }, { name: 'Pork', grams: 80 }]);
  assert.equal(needsEstimate(typed.nutrition, typed.ingredients), true);
  let m = ok(boardMeal(lib(), 'curry-1', typed as Exclude<typeof typed, string>, 1));
  assert.equal(m.library['curry-1'].estimating, true);
  const msg = estimateMessage(m.library['curry-1']);
  assert.match(msg, /without some ingredient weights/);
  assert.match(msg, /Rice \(no weight given\), Pork 80 g/);
  assert.match(msg, /keep the nutrition they typed \(700 kcal/);
  // hermes saves its guess but forgets the flag: the board marks it anyway
  m = ok(upsertMeal(m, 'curry-1', { ...meal('Curry', 700, 25, 25, 90), ingredients: [{ name: 'Rice', grams: 200 }, { name: 'Pork', grams: 80 }] }, 2));
  assert.deepEqual(m.library['curry-1'].ingredients, [{ name: 'Rice', grams: 200, guessed: true }, { name: 'Pork', grams: 80 }]);
  assert.equal(m.library['curry-1'].estimating, false);
  // the family corrects it on the board (no guessed flag sent): plain weight
  const fixed = parseBoardMeal({ name: 'Curry', nutrition: { kcal: 700, protein: 25, fat: 25, carbs: 90 }, ingredients: [{ name: 'Rice', grams: 180 }, { name: 'Pork', grams: 80 }] });
  m = ok(boardMeal(m, 'curry-1', fixed as Exclude<typeof fixed, string>, 3));
  assert.deepEqual(m.library['curry-1'].ingredients[0], { name: 'Rice', grams: 180 });
  assert.equal(m.library['curry-1'].estimating, false);
  assert.match(String(parseBoardMeal({ name: 'X', ingredients: [{ name: '', grams: 3 }] })), /needs a name/);
});

test('a new dish in a suggested week needs ingredients and a portion; pictures are cached once', () => {
  const m0 = lib();
  const base = { week: MON, days: { '2026-12-01': { dinner: [{ mealId: 'oyako', who: ALL }] } } };
  const dish = { id: 'oyako', name: 'Oyakodon', nutrition: { kcal: 650, protein: 35, fat: 18, carbs: 85 } };
  assert.match(String(parseSuggestion({ ...base, meals: [dish] }, m0)), /ingredients are required/);
  assert.match(String(parseSuggestion({ ...base, meals: [{ ...dish, ingredients: [{ name: 'Chicken thigh', grams: 100 }] }] }, m0)), /portion is required/);
  assert.match(String(parseSuggestion({ ...base, meals: [{ ...dish, ingredients: [{ name: 'Egg', grams: 100 }], portion: '1 bowl', image: 'http://x.jp/a.jpg' }] }, m0)), /image must be an https URL/);
  const ok1 = parseSuggestion({ ...base, meals: [{ ...dish, ingredients: [{ name: 'Egg', grams: 100 }], portion: '1 bowl (about 400 g)', image: 'https://x.jp/a.jpg' }] }, m0);
  let m = suggest(m0, ok1 as Exclude<typeof ok1, string>, 1);
  assert.deepEqual(imagesWanted(m), ['https://x.jp/a.jpg']);
  m = ok(setImageFile(m, 'https://x.jp/a.jpg', '0123456789abcdef.jpg'));
  assert.equal(m.suggestion!.meals[0].imageFile, '0123456789abcdef.jpg');
  assert.deepEqual(imagesWanted(m), []);
  m = ok(approveSuggestion(m, 2));
  assert.deepEqual([m.library.oyako.portion, m.library.oyako.imageFile], ['1 bowl (about 400 g)', '0123456789abcdef.jpg']);
  assert.deepEqual(missingDetails(m.library.oyako), []);
  assert.deepEqual(missingDetails(m.library.salmon), ['ingredients', 'portion', 'picture']);
  // a new picture drops the old cached copy
  m = ok(upsertMeal(m, 'oyako', { ...dish, image: 'https://x.jp/b.jpg' }, 3));
  assert.equal(m.library.oyako.imageFile, null);
  assert.equal(reviveMeals(JSON.parse(JSON.stringify(m))).library.oyako.portion, '1 bowl (about 400 g)');
});

// ---- ASC-71: settings, portions, the draft ------------------------------------

const NM = ['nozomi', 'michael'];
const sugg = (m: MealsState, body: unknown) => {
  const s = parseSuggestion(body, m);
  assert.equal(typeof s, 'object', String(s));
  return s as Exclude<typeof s, string>;
};
const TUE = '2026-12-01';
const newDish = { id: 'ginger-pork', name: 'Ginger pork & cabbage', nutrition: { kcal: 510, protein: 36, fat: 22, carbs: 40 }, ingredients: [{ name: 'Pork', grams: 120 }], portion: '1 plate' };

test('portions scale what a shared meal gives each person; one serving is left out', () => {
  let m = lib();
  const items = parseItems([{ mealId: 'salmon', who: ALL, portions: { nozomi: 0.75, michael: 1.25, mariko: 1 } }], (id) => !!m.library[id]);
  assert.deepEqual(items, [{ mealId: 'salmon', who: ALL, portions: { nozomi: 0.75, michael: 1.25 } }]);
  m = ok(setSlot(m, MON, 'dinner', items as Exclude<typeof items, string>));
  assert.equal(plannedFor(m, MON, 'nozomi').kcal, 465);
  assert.equal(plannedFor(m, MON, 'michael').kcal, 775);
  assert.equal(plannedFor(m, MON, 'mariko').kcal, 620);
  assert.match(String(parseItems([{ mealId: 'salmon', who: ['nozomi'], portions: { nozomi: 0.6 } }], () => true)), /portions.nozomi/);
  // Someone not eating it can't have a portion of it.
  assert.deepEqual(parseItems([{ mealId: 'salmon', who: ['nozomi'], portions: { michael: 0.5 } }], () => true), [{ mealId: 'salmon', who: ['nozomi'] }]);
  // Copying a week keeps the portions.
  const copied = ok(copyWeek(ok(setSlot(lib(), LAST, 'dinner', m.days[MON].dinner!)), LAST, MON));
  assert.deepEqual(copied.days[MON].dinner![0].portions, { nozomi: 0.75, michael: 1.25 });
});

test('settings: defaults, validation, and the snack allowance on top of the plan', () => {
  let m = lib();
  assert.deepEqual(m.settings, DEFAULT_SETTINGS);
  assert.match(String(parseSettings({ together: ['tea'], dinnerJoin: [], snack: {} })), /together/);
  assert.match(String(parseSettings({ together: [], dinnerJoin: [], snack: { nozomi: 151.5 } })), /snack.nozomi/);
  const st = parseSettings({ together: ['dinner'], dinnerJoin: ['mariko'], snack: { nozomi: 150, michael: 0 } });
  m = ok(setSettings(m, st as Exclude<typeof st, string>));
  assert.deepEqual(m.settings.snack, { nozomi: 150 });
  assert.equal(setSettings(m, m.settings), null);
  assert.equal(snackFor(m, MON, 'nozomi'), 150);
  // A snack logged from a photo comes out of the allowance, never below nothing.
  m = ok(setSlot(m, MON, 'snack', [{ mealId: 'natto-rice', who: ['nozomi'], portions: { nozomi: 0.25 } as never }].map((x) => ({ ...x, portions: undefined }))));
  assert.equal(snackFor(m, MON, 'nozomi'), 0);
  assert.equal(mealsView(m, MON).totals[MON].nozomi.snack, 0);
  assert.equal(mealsView(m, MON).settings.dinnerJoin[0], 'mariko');
  // It survives a save and a reload; junk falls back to the defaults.
  assert.deepEqual(reviveMeals(JSON.parse(JSON.stringify(m))).settings, m.settings);
  assert.deepEqual(reviveMeals({ ...JSON.parse(JSON.stringify(m)), settings: 'x' }).settings, DEFAULT_SETTINGS);
});

test('the Start screen\'s choices reach Eva, with who eats what', () => {
  const q = parseRequest({ week: MON, start: 'last', asks: ['fish', 'quick', 'fish'] });
  assert.deepEqual(q, { week: MON, start: 'last', asks: ['fish', 'quick'], redo: false });
  assert.match(String(parseRequest({ week: MON, asks: ['caviar'] })), /asks/);
  assert.match(String(parseRequest({ week: MON, start: 'later' })), /start/);
  let m = ok(setTarget(lib(), 'nozomi', { kcal: 1200, protein: 36, fat: 25, carbs: 39 }));
  m = ok(setSettings(m, { ...DEFAULT_SETTINGS, snack: { nozomi: 150 } }));
  m = ok(requestSuggestion(m, MON, 1, { start: 'last', asks: ['fish'] }));
  const msg = suggestMessage(m, m.request!);
  assert.match(msg, /last week's plan/);
  assert.match(msg, /fish at least twice/);
  assert.match(msg, /Breakfast and Lunch: planned for each person separately/);
  assert.match(msg, /Dinner: one meal together \(dinner also for Mariko and Sarina/);
  assert.match(msg, /Nozomi 150 kcal/);
  assert.match(msg, /3 alternates/);
  // Lunch is an obento that changes day to day, not one lunch all week (ASC-72).
  assert.match(msg, /Lunch is always an obento/);
  assert.match(msg, /a different one each day/);
  // The same ask again soon just stands; a different one goes through.
  assert.equal(requestSuggestion(m, MON, 2, { start: 'last', asks: ['fish'] }), null);
  assert.ok(requestSuggestion(m, MON, 2, { start: 'fresh', asks: [] }));
});

test('a draft: alternates, swaps and portions on the board, pins, and approving it', () => {
  let m = ok(requestSuggestion(lib(), MON, 1));
  const body = {
    week: MON, meals: [newDish], note: 'Fish Tuesday',
    days: {
      [MON]: { breakfast: [{ mealId: 'natto-rice', who: ['nozomi'] }, { mealId: 'oyakodon', who: ['michael'] }], dinner: [{ mealId: 'ginger-pork', who: ALL, portions: { nozomi: 0.75 } }] },
      [TUE]: { dinner: [{ mealId: 'salmon', who: ALL }] },
    },
    alts: { [cellKey(MON, 'dinner', 'michael')]: ['salmon', 'oyakodon'], [cellKey(TUE, 'dinner', 'michael')]: ['ginger-pork'] },
  };
  m = suggest(m, sugg(m, body), 2);
  const s = m.suggestion!;
  assert.deepEqual(s.alts, body.alts);
  assert.deepEqual([s.pins, s.edited, s.asking, s.asked], [[], [], {}, { start: 'fresh', asks: [] }]);
  assert.match(String(parseSuggestion({ ...body, alts: { [cellKey(MON, 'lunch', 'michael')]: ['salmon'] } }, lib())), /not a meal/);
  assert.match(String(parseSuggestion({ ...body, alts: { [cellKey(MON, 'dinner', 'michael')]: ['ghost'] } }, lib())), /known meal/);

  // Swap Tuesday's dinner and size Michael's share: the cell is edited.
  m = ok(setDraftSlot(m, TUE, 'dinner', [{ mealId: 'ginger-pork', who: ALL, portions: { michael: 1.25 } }]));
  assert.deepEqual(m.suggestion!.edited, [cellKey(TUE, 'dinner', 'michael')]);
  assert.deepEqual(m.suggestion!.alts[cellKey(TUE, 'dinner', 'michael')], ['salmon']); // Eva's pick, to swap back to
  assert.equal(setDraftSlot(m, TUE, 'dinner', m.suggestion!.days[TUE].dinner), null);
  assert.match(String(setDraftSlot(m, '2026-12-08', 'dinner', [])), /not in the suggested week/);
  assert.match(String(setDraftSlot(m, TUE, 'dinner', [{ mealId: 'ghost', who: ALL }])), /no such meal/);
  // The real plan is untouched until it's approved.
  assert.equal(m.days[TUE], undefined);

  m = ok(setPin(m, cellKey(MON, 'breakfast', 'nozomi'), true));
  assert.equal(setPin(m, cellKey(MON, 'breakfast', 'nozomi'), true), null);
  assert.match(String(setPin(m, cellKey(MON, 'lunch', 'nozomi'), true)), /no such meal/);

  const approved = ok(approveSuggestion(m, 3));
  assert.deepEqual(approved.days[TUE].dinner, [{ mealId: 'ginger-pork', who: ALL, portions: { michael: 1.25 } }]);
  assert.equal(approved.library['ginger-pork'].source, 'suggestion');
});

test('only new meals the week uses join the library, not unused alternates', () => {
  let m = ok(requestSuggestion(lib(), MON, 1));
  m = suggest(m, sugg(m, { week: MON, meals: [newDish], days: { [MON]: { dinner: [{ mealId: 'salmon', who: ALL }] } }, alts: { [cellKey(MON, 'dinner', 'michael')]: ['ginger-pork'] } }), 2);
  assert.equal(ok(approveSuggestion(m, 3)).library['ginger-pork'], undefined);
});

test('redo keeps what the family pinned or changed, whatever Eva sends for it', () => {
  let m = ok(requestSuggestion(lib(), MON, 1, { start: 'last', asks: ['fish'] }));
  m = suggest(m, sugg(m, { week: MON, meals: [newDish], days: { [MON]: { breakfast: [{ mealId: 'natto-rice', who: ['nozomi'] }], dinner: [{ mealId: 'ginger-pork', who: ALL }] }, [TUE]: { dinner: [{ mealId: 'salmon', who: ALL }] } } }), 2);
  m = ok(setPin(m, cellKey(MON, 'dinner', 'michael'), true));
  m = ok(setDraftSlot(m, TUE, 'dinner', [{ mealId: 'salmon', who: ALL, portions: { nozomi: 0.5 } }]));
  assert.match(String(requestSuggestion(lib(), MON, 3, { redo: true })), /no plan of Eva/);
  m = ok(requestSuggestion(m, MON, 3, { redo: true }));
  assert.deepEqual(m.request!.keep.sort(), [cellKey(MON, 'dinner', 'michael'), cellKey(TUE, 'dinner', 'michael')].sort());
  assert.deepEqual([m.request!.start, m.request!.asks], ['last', ['fish']]); // the first ask carries over
  assert.match(suggestMessage(m, m.request!), /REDO.*2026-11-30\/dinner\/michael/);
  // Eva's redo changes everything, kept cells included: the server puts those back.
  m = suggest(m, sugg(m, { week: MON, days: { [MON]: { breakfast: [{ mealId: 'oyakodon', who: ['nozomi'] }], dinner: [{ mealId: 'oyakodon', who: ALL }] }, [TUE]: { dinner: [{ mealId: 'oyakodon', who: ALL }] } } }), 4);
  const s = m.suggestion!;
  assert.deepEqual(s.days[MON].dinner, [{ mealId: 'ginger-pork', who: ALL }]);
  assert.deepEqual(s.days[TUE].dinner, [{ mealId: 'salmon', who: ALL, portions: { nozomi: 0.5 } }]);
  assert.deepEqual(s.days[MON].breakfast, [{ mealId: 'oyakodon', who: ['nozomi'] }]); // not kept: hers
  assert.ok(s.meals.some((x) => x.id === 'ginger-pork'));                            // the kept new dish rides along
  assert.deepEqual(s.pins.sort(), [cellKey(MON, 'dinner', 'michael'), cellKey(TUE, 'dinner', 'michael')].sort());
  assert.deepEqual(s.asked, { start: 'last', asks: ['fish'] });
});

test('asking Eva about one meal, and her answer', () => {
  let m = ok(requestSuggestion(lib(), MON, 1));
  m = suggest(m, sugg(m, { week: MON, days: { [MON]: { dinner: [{ mealId: 'oyakodon', who: ALL, portions: { nozomi: 0.75 } }] } }, alts: { [cellKey(MON, 'dinner', 'michael')]: ['salmon'] } }), 2);
  const key = cellKey(MON, 'dinner', 'michael');
  assert.match(String(askCell(m, key, 'caviar', 3)), /want/);
  assert.match(String(askCell(m, cellKey(MON, 'lunch', 'michael'), 'fish', 3)), /no such meal/);
  m = ok(askCell(m, key, 'fish', 3));
  assert.equal(askCell(m, key, 'fish', 4), null);
  const msg = cellMessage(m, key, 'fish');
  assert.match(msg, /something with fish for Monday 30 Nov dinner \(Michael, Nozomi, Mariko, Sarina\) instead of "Oyakodon"/);
  assert.match(msg, /swap 2026-11-30\/dinner\/michael/);
  assert.match(msg, /Lunch is always an obento/);
  assert.equal(ok(unaskCell(m, key)).suggestion!.asking[key], undefined);
  // hermes answers with a new dish: eaters and portions stay, the old meal becomes an alternate.
  assert.match(String(swapCell(m, key, { mealId: 'cod' }, 5)), /no such meal/);
  const cod = { ...newDish, id: 'cod', name: 'Cod foil bake' };
  m = ok(swapCell(m, key, { mealId: 'cod', meals: [cod] }, 5));
  const s = m.suggestion!;
  assert.deepEqual(s.days[MON].dinner, [{ mealId: 'cod', who: ALL, portions: { nozomi: 0.75 } }]);
  assert.deepEqual(s.alts[key], ['oyakodon', 'salmon']);
  assert.equal(s.asking[key], undefined);
  assert.deepEqual(s.edited, [key]);
  assert.ok(s.meals.some((x) => x.id === 'cod'));
});

test('an old saved state (before ASC-71) still loads', () => {
  const old = { library: {}, days: {}, targets: {}, request: { week: MON, at: 5 }, suggestion: { week: MON, days: {}, meals: [], note: null, at: 1 } };
  const m = reviveMeals(old);
  assert.deepEqual(m.request, { week: MON, at: 5, start: 'fresh', asks: [], keep: [] });
  assert.deepEqual([m.suggestion!.alts, m.suggestion!.pins, m.suggestion!.edited, m.suggestion!.asking, m.suggestion!.asked], [{}, [], [], {}, { start: 'fresh', asks: [] }]);
  assert.deepEqual(m.settings, DEFAULT_SETTINGS);
});

test('"Use this plan" can be undone for a few minutes: the old week and the draft come back', () => {
  let m = ok(setSlot(lib(), MON, 'dinner', [{ mealId: 'salmon', who: ALL }]));
  m = ok(requestSuggestion(m, MON, 1));
  m = suggest(m, sugg(m, { week: MON, meals: [newDish], days: { [TUE]: { dinner: [{ mealId: 'ginger-pork', who: ALL }] } } }), 2);
  const draft = m.suggestion;
  const used = ok(approveSuggestion(m, 1000));
  assert.equal(used.days[MON], undefined);
  assert.ok(used.library['ginger-pork']);
  assert.match(String(unapproveSuggestion(used, 1000 + UNDO_MS + 1)), /too late/);
  const back = ok(unapproveSuggestion(used, 2000));
  assert.deepEqual(back.days[MON].dinner, [{ mealId: 'salmon', who: ALL }]);
  assert.equal(back.days[TUE], undefined);
  assert.equal(back.library['ginger-pork'], undefined);
  assert.deepEqual(back.suggestion, draft);
  assert.match(String(unapproveSuggestion(back, 2001)), /too late/);
});
