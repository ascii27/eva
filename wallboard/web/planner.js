// The meal planner with Eva (ASC-71): the flow from "Meal planner" to a week
// on the board. Pure, tested (planner.test.js); markup is web/plannerview.js,
// taps are app.js. Reference: design/MealPlanner*.dc.html.
//
// Start (week, how to start, a few asks) → Eva plans (minutes) → review her
// week as a draft: swap from her alternates or our meals, size portions, pin,
// redo the rest, ask her about one meal → Use this plan (Undo).

import { ORDER, PEOPLE } from './household.js';
import { addDays, addItem, dropEater, mealOf, mondayOf, removeItem, weekDays } from './meals.js';

/** The planner's slots: snacks are an allowance, never planned. */
export const PLAN_SLOTS = ['breakfast', 'lunch', 'dinner'];

/** The Start screen's tap-only asks, in the design's order: id → chip. The server holds what Eva is told. */
export const ASK_LABEL = {
  fish: 'Fish twice', quick: 'Quick weeknights', newr: '2–3 new recipes', batch: 'Batch-cook Sunday',
  samebf: 'Same breakfast daily', kid: 'Kid-friendly dinners', keeplunch: 'Keep our lunches', fishfri: 'Fish Friday',
};

/** How a plan starts. */
export const STARTS = [
  { id: 'fresh', title: 'A fresh week', sub: 'Eva plans every meal to your targets' },
  { id: 'last', title: 'Last week, refreshed', sub: 'Keeps the favourites, swaps the repeats' },
  { id: 'fill', title: 'Fill the gaps', sub: (n) => (n ? `Keeps the ${n} meal${n === 1 ? '' : 's'} you’ve planned, fills the rest` : 'Keeps what you’ve planned, fills the rest') },
];

/** What the family can ask Eva about one meal of her draft (server WANTS). */
export const WANTS = [['protein', 'More protein', 'with more protein'], ['lighter', 'Lighter', 'lighter'], ['quicker', 'Quicker', 'quicker']];

export const PORTIONS = [0.5, 0.75, 1, 1.25, 1.5];
const FRAC = { 0.5: '½', 0.75: '¾', 1: '1', 1.25: '1¼', 1.5: '1½' };
export const fracLabel = (p) => FRAC[p] ?? String(p);

export const SNACK_STEP = 50, SNACK_MAX = 1000;

export const cellKey = (day, slot, who) => `${day}/${slot}/${who}`;

/** The adults a plan is for: everyone not a kid, in household order. */
export const ADULTS = ORDER.filter((p) => !PEOPLE[p].kid);
export const KIDS = ORDER.filter((p) => PEOPLE[p].kid);

/** Which planner screen a week is on. */
export function planScreen(mv, week) {
  if (mv?.suggestion?.week === week) return 'review';
  if (mv?.request?.week === week) return 'planning';
  return 'start';
}

/** The week the planner opens on: Eva's draft or ask if there is one, else next week (planning ahead). */
export function plannerWeek(mv, today) {
  const weeks = plannerWeeks(today);
  if (weeks.includes(mv?.suggestion?.week)) return mv.suggestion.week;
  if (weeks.includes(mv?.request?.week)) return mv.request.week;
  return weeks[1];
}

/** Weeks the planner can plan: this one (what's left of it), next, and the one after. */
export const plannerWeeks = (today) => { const m = mondayOf(today); return [m, addDays(m, 7), addDays(m, 14)]; };

/** Meals already planned in a week (for "Fill the gaps"). */
export function plannedCount(mv, monday) {
  let n = 0;
  for (const d of weekDays(monday)) for (const sl of PLAN_SLOTS) n += mv?.days?.[d]?.[sl]?.length ?? 0;
  return n;
}

/** Each slot as eaten: together, or one row per adult. */
export function reviewRows(settings) {
  const together = settings?.together ?? ['dinner'];
  return PLAN_SLOTS.flatMap((slot) => (together.includes(slot)
    ? [{ slot, who: null }]
    : ADULTS.map((w, i) => ({ slot, who: w, first: i === 0 }))));
}

/** Everything a row shows on a day, with each item's index in its slot: that person's, or the slot's (most eaters first). */
export function rowItems(days, day, row) {
  const items = (days?.[day]?.[row.slot] ?? []).map((it, i) => ({ it, i }));
  if (row.who) return items.filter(({ it }) => it.who.includes(row.who));
  return items.sort((a, b) => b.it.who.length - a.it.who.length);
}

/** The item a row shows on a day: that person's, or the shared one (most eaters). */
export function rowItem(days, day, row) {
  return rowItems(days, day, row)[0]?.it ?? null;
}

const same = (a, b) => a && b && a.mealId === b.mealId && JSON.stringify(a.portions ?? {}) === JSON.stringify(b.portions ?? {});

/**
 * A row's cards across the week. Repeats on consecutive days (same meal, same
 * portions, same pin) merge into one wide card, like "Mon – Fri"; an empty day
 * is its own cell. `keys` are every day's cell key, so a change applies to all;
 * `indexes` are the item's place in each day's slot. `more` counts what else the
 * row has that day (a second dish): a day with more never merges.
 * `s` is Eva's draft, or the board's own week as `{ week, days }`.
 */
export function rowCells(s, row) {
  const out = [];
  const pins = s.pins ?? [], edited = s.edited ?? [], asking = s.asking ?? {};
  for (const [i, day] of weekDays(s.week).entries()) {
    const all = rowItems(s.days, day, row);
    const it = all[0]?.it ?? null;
    const more = Math.max(0, all.length - 1);
    const key = it ? cellKey(day, row.slot, it.who[0]) : null;
    const pinned = !!key && pins.includes(key);
    const prev = out[out.length - 1];
    if (it && prev?.item && !more && !prev.more && same(prev.item, it) && prev.pinned === pinned && prev.col + prev.span === i) {
      prev.span++; prev.days.push(day); prev.keys.push(key); prev.indexes.push(all[0].i);
      prev.edited ||= edited.includes(key);
      prev.asking ||= !!asking[key];
      continue;
    }
    out.push({
      col: i, span: 1, days: [day], keys: key ? [key] : [], indexes: it ? [all[0].i] : [], item: it, more,
      pinned, edited: !!key && edited.includes(key), asking: !!key && !!asking[key],
    });
  }
  return out;
}

/** The board's week as rows: the planner's, plus a together Snack row only when the week plans one. */
export function weekRows(settings, days, monday) {
  const snack = weekDays(monday).some((d) => (days?.[d]?.snack ?? []).length);
  return [...reviewRows(settings), ...(snack ? [{ slot: 'snack', who: null }] : [])];
}

/** The cell of a row covering a column. */
export const cellAt = (s, row, col) => (row ? rowCells(s, row).find((c) => col >= c.col && col < c.col + c.span) ?? null : null);

/**
 * Swap a planned item for another meal from a row: on a person's row a shared
 * meal changes for them alone; on a together row it changes for everyone and
 * keeps the portions. Null when nothing would change.
 */
export function swapInRow(items, index, row, mealId) {
  const it = items[index];
  if (!it || it.mealId === mealId) return null;
  if (row.who && it.who.length > 1) return addItem(dropEater(items, index, row.who), mealId, [row.who]);
  const rest = removeItem(items, index);
  const dup = rest.findIndex((x) => x.mealId === mealId);
  if (dup >= 0) return addItem(rest, mealId, it.who) ?? rest;
  const out = [...rest];
  out.splice(index, 0, { ...it, mealId });
  return out;
}

/** Take a planned item off a row: just that person on their row, the whole item on a together row. */
export const takeOffRow = (items, index, row) => (row.who ? dropEater(items, index, row.who) : removeItem(items, index));

/** "Mon – Fri", "Every day", "Tue". */
export function spanWords(days) {
  const wd = (d) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][(Math.floor(Date.parse(d + 'T00:00:00Z') / 86_400_000) + 3) % 7];
  if (days.length === 7) return 'Every day';
  if (days.length === 1) return wd(days[0]);
  return `${wd(days[0])} – ${wd(days[days.length - 1])}`;
}

export const portionOf = (it, who) => it?.portions?.[who] ?? 1;

/** One person's portion of a planned item, stepped; ones are left out. Null at a limit or for a kid. */
export function stepPortion(it, who, dir) {
  if (PEOPLE[who]?.kid || !it.who.includes(who)) return null;
  const i = PORTIONS.indexOf(portionOf(it, who)) + dir;
  if (i < 0 || i >= PORTIONS.length) return null;
  const portions = { ...(it.portions ?? {}), [who]: PORTIONS[i] };
  if (portions[who] === 1) delete portions[who];
  const { portions: _, ...rest } = it;
  return Object.keys(portions).length ? { ...rest, portions } : rest;
}

/** A slot's items with one item replaced (by its first eater). */
export function replaceItem(items, it, next) {
  return items.map((x) => (x.who[0] === it.who[0] && x.mealId === it.mealId ? next : x));
}

/** What a person's plan gives them on one day of a draft, portions counted. */
export function draftDay(mv, days, day, who) {
  const n = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const items of Object.values(days?.[day] ?? {})) for (const it of items ?? []) {
    if (!it.who.includes(who)) continue;
    const m = mealOf(mv, it.mealId);
    if (!m) continue;
    const k = portionOf(it, who);
    for (const f of Object.keys(n)) n[f] += m.nutrition[f] * k;
  }
  return n;
}

/**
 * A person's average day in Eva's draft, with their snack allowance on top
 * (set aside, never planned), against their target. Null without a target.
 * `plannedOnly` averages over the days that plan them something (the board's
 * own week, half planned), and gives `n: 0` with nothing planned.
 */
export function draftAverage(mv, s, who, { plannedOnly = false } = {}) {
  const t = mv?.targets?.[who];
  if (!t) return null;
  const snack = mv?.settings?.snack?.[who] ?? 0;
  const all = weekDays(s.week).map((d) => draftDay(mv, s.days, d, who));
  const ds = plannedOnly ? all.filter((n) => n.kcal > 0) : all;
  const n = ds.length;
  const goal = t.grams?.protein ?? Math.round((t.kcal * t.protein) / 400);
  if (!n) return { kcal: 0, protein: 0, snack, target: t, goal, frac: 0, good: false, word: 'Nothing planned yet', n: 0 };
  const kcal = ds.reduce((a, x) => a + x.kcal, 0) / n + snack;
  const protein = ds.reduce((a, x) => a + x.protein, 0) / n;
  const r = kcal / t.kcal;
  const good = r >= 0.9 && r <= 1.08 && protein >= goal * 0.9;
  const word = good ? 'On target'
    : r > 1.08 ? `About ${Math.round(kcal - t.kcal).toLocaleString('en-US')} kcal over`
      : r < 0.9 ? `About ${Math.round(t.kcal - kcal).toLocaleString('en-US')} kcal under` : 'Short on protein';
  return { kcal, protein, snack, target: t, goal, frac: r, good, word, n };
}

/** How an alternate compares with the meal it would replace: protein when it moves 4 g or more, else calories. */
export function altDelta(alt, cur) {
  if (!cur) return null;
  const dp = alt.nutrition.protein - cur.nutrition.protein, dk = alt.nutrition.kcal - cur.nutrition.kcal;
  const signed = (n, unit) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n))}${unit}`;
  if (Math.abs(dp) >= 4) return { text: signed(dp, ' g protein'), up: dp > 0 };
  return { text: signed(dk, ' kcal'), up: dk < 0 };
}

/** Four of our meals for a slot, after the alternates: standards, the slot's own, then most used. */
export function ourPicks(mv, slot, skip) {
  const rank = new Map((mv?.recent ?? []).map((id, i) => [id, i]));
  const score = (m) => (m.standard ? 0 : m.slot === slot ? 1 : rank.has(m.id) ? 2 : 3);
  return (mv?.library ?? []).filter((m) => !m.archived && !skip.includes(m.id) && (!m.slot || m.slot === slot || m.standard))
    .sort((a, b) => score(a) - score(b) || (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.name.localeCompare(b.name))
    .slice(0, 4);
}

/** A meal is new when it's one of the draft's own, not yet in our library. */
export const isNew = (mv, id) => !(mv?.library ?? []).some((m) => m.id === id) && (mv?.suggestion?.meals ?? []).some((m) => m.id === id);

/** One −/+ on a snack allowance. Null at a limit. */
export function stepSnack(kcal, dir) {
  const n = Math.min(SNACK_MAX, Math.max(0, (kcal ?? 0) + dir * SNACK_STEP));
  return n === (kcal ?? 0) ? null : n;
}

/** Settings with one slot eaten together or each, or one kid joining dinner or not. */
export function toggleTogether(st, slot) {
  const together = st.together.includes(slot) ? st.together.filter((x) => x !== slot) : PLAN_SLOTS.filter((x) => x === slot || st.together.includes(x));
  return { ...st, together };
}
export function toggleJoin(st, kid) {
  const dinnerJoin = st.dinnerJoin.includes(kid) ? st.dinnerJoin.filter((x) => x !== kid) : KIDS.filter((x) => x === kid || st.dinnerJoin.includes(x));
  return { ...st, dinnerJoin };
}

/** Tonight's dinner for the calm view: the dish most of the family eats, or null when none is planned. */
export function dinnerTonight(mv, day) {
  const items = (mv?.days?.[day]?.dinner ?? []).slice().sort((a, b) => b.who.length - a.who.length);
  for (const it of items) {
    const m = mealOf(mv, it.mealId);
    if (m) return { name: m.name, imageFile: m.imageFile ?? null };
  }
  return null;
}
