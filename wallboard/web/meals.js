// The meal planner's words, numbers and choices (ASC-69). Pure, tested
// (meals.test.js); the markup is web/mealview.js and the taps are app.js.
//
// The data is `server.meals` (server/meals.ts `mealsView`): the library, the
// plan for last / this / next week, per-person targets with their grams, the
// server's per-day totals, what was actually eaten, and Eva's suggested week.

import { ORDER } from './household.js';

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
export const SLOT_ICON = { breakfast: 'sunrise', lunch: 'sun', dinner: 'dinner', snack: 'star' };
export const MAX_ITEMS = 6;
/** Picker tiles per page: 4 across, 3 down. */
export const PER_PAGE = 12;
/** What "Set a target" starts from; then −/+ to taste. */
export const DEFAULT_TARGET = { kcal: 2000, protein: 30, fat: 30, carbs: 40 };
export const KCAL_STEP = 50, KCAL_MIN = 800, KCAL_MAX = 6000;
/** Everyone eats it, unless the picker says otherwise. */
export const EVERYONE = ORDER;

const DAY_MS = 86_400_000;
const toNum = (day) => Math.floor(Date.parse(day + 'T00:00:00Z') / DAY_MS);
const fromNum = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day, n) => fromNum(toNum(day) + n);
export const mondayOf = (day) => { const n = toNum(day); return fromNum(n - ((n + 3) % 7)); };
export const weekDays = (monday) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const wd = (day) => WD[(toNum(day) + 3) % 7];
const dm = (day) => `${Number(day.slice(8))} ${MO[Number(day.slice(5, 7)) - 1]}`;

/** "Mon 30 Nov". */
export const dayShort = (day) => `${wd(day)} ${dm(day)}`;
/** { weekday: "Mon", date: 30 } for a grid header. */
export const dayHead = (day) => ({ weekday: wd(day), date: Number(day.slice(8)) });
/** "30 Nov – 6 Dec". */
export const weekLabel = (monday) => `${dm(monday)} – ${dm(addDays(monday, 6))}`;
/** "This week", "Last week", "Next week". */
export function weekName(monday, today) {
  const d = (toNum(monday) - toNum(mondayOf(today))) / 7;
  return d === 0 ? 'This week' : d === -1 ? 'Last week' : d === 1 ? 'Next week' : weekLabel(monday);
}

/** A meal by id: the library, then the suggestion's new ones. */
export function mealOf(mv, id) {
  return mv?.library?.find((m) => m.id === id) ?? mv?.suggestion?.meals?.find((m) => m.id === id) ?? null;
}

/** The plan the grid shows for a week: the suggestion's when previewing it, else the board's. */
export function shownDays(mv, monday, preview) {
  if (preview && mv?.suggestion?.week === monday) return mv.suggestion.days;
  return mv?.days ?? {};
}

export const slotItems = (days, day, slot) => days?.[day]?.[slot] ?? [];
export const weekHasPlan = (mv, monday) => weekDays(monday).some((d) => Object.keys(mv?.days?.[d] ?? {}).length);

/** Drop a meal into a slot: the same meal again just adds its eaters. Null when it would change nothing or overflow. */
export function addItem(items, mealId, who) {
  const i = items.findIndex((it) => it.mealId === mealId);
  if (i >= 0) {
    const merged = ORDER.filter((p) => items[i].who.includes(p) || who.includes(p))
      .concat([...items[i].who, ...who].filter((p) => !ORDER.includes(p)));
    const uniq = [...new Set(merged)];
    if (uniq.length === items[i].who.length) return null;
    return items.map((it, k) => (k === i ? { ...it, who: uniq } : it));
  }
  if (items.length >= MAX_ITEMS) return null;
  return [...items, { mealId, who: [...who] }];
}

export const removeItem = (items, index) => items.filter((_, i) => i !== index);

/** Take one person off a planned meal; the others keep it. The last eater takes the item with them. */
export function dropEater(items, index, who) {
  const it = items[index];
  if (!it) return items;
  if (!who || it.who.length <= 1 || !it.who.includes(who)) return removeItem(items, index);
  return items.map((x, i) => (i === index ? { ...x, who: x.who.filter((w) => w !== who) } : x));
}

/** Share a planned meal with one more person, or stop sharing it with them (never the last eater). */
export function shareWith(items, index, who) {
  const it = items[index];
  if (!it) return null;
  const next = toggleWho(it.who, who);
  return next === it.who ? null : items.map((x, i) => (i === index ? { ...x, who: next } : x));
}

/** Toggle one eater; at least one person always eats it. */
export function toggleWho(who, id) {
  if (who.includes(id)) return who.length > 1 ? who.filter((w) => w !== id) : who;
  return ORDER.filter((p) => p === id || who.includes(p));
}

/** The picker's default eaters for a slot: whoever ate the last item there, else everyone. */
export function defaultWho(items) {
  return items.length ? [...items[items.length - 1].who] : [...EVERYONE];
}

/**
 * The picker's order: standards, then meals usually eaten in this slot, then
 * the most used lately, then the rest by name. Paged, single taps only.
 */
export function pickerPage(mv, slot, page) {
  const lib = (mv?.library ?? []).filter((m) => !m.archived);
  const rank = new Map((mv?.recent ?? []).map((id, i) => [id, i]));
  const score = (m) => (m.standard ? 0 : m.slot === slot ? 1 : rank.has(m.id) ? 2 : 3);
  const list = lib.slice().sort((a, b) => score(a) - score(b)
    || (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { items: list.slice(p * PER_PAGE, (p + 1) * PER_PAGE), page: p, pages, total: list.length };
}

/**
 * One −/+ step on a target. Calories move by 50; a macro moves by 1 point and
 * carbohydrate gives or takes the difference (fat does, when carbohydrate is
 * the one tapped), so the three always add up to 100. Null at a limit.
 */
export function stepTarget(t, field, dir) {
  if (field === 'kcal') {
    const kcal = Math.min(KCAL_MAX, Math.max(KCAL_MIN, t.kcal + dir * KCAL_STEP));
    return kcal === t.kcal ? null : { ...t, kcal };
  }
  const other = field === 'carbs' ? 'fat' : 'carbs';
  const v = t[field] + dir, o = t[other] - dir;
  if (v < 0 || v > 100 || o < 0 || o > 100) return null;
  return { ...t, [field]: v, [other]: o };
}

/** Grams for a target's macros (4 / 9 / 4 kcal per gram), as the server computes them. */
export const targetGrams = (t) => ({
  protein: Math.round((t.kcal * t.protein) / 400), fat: Math.round((t.kcal * t.fat) / 900), carbs: Math.round((t.kcal * t.carbs) / 400),
});

/** Each macro's share of a day's calories, in whole percent; null with nothing planned. */
export function macroSplit(n) {
  if (!n) return null;
  const p = n.protein * 4, f = n.fat * 9, c = n.carbs * 4;
  const all = p + f + c;
  if (all <= 0) return null;
  return { protein: Math.round((p / all) * 100), fat: Math.round((f / all) * 100), carbs: Math.round((c / all) * 100) };
}

/** How close is close enough: within 10% of the calories, within 3 points on a macro. */
export const KCAL_SLACK = 0.1, MACRO_SLACK = 3;

/**
 * A person's day against their target, for the day panel: the calories bar
 * (fraction of target, capped for drawing at 1.25) and one short verdict.
 * Protein comes first (Michael's ask): it is named before anything else.
 */
export function dayVerdict(planned, target) {
  if (!target) return null;
  const split = macroSplit(planned);
  const frac = target.kcal ? planned.kcal / target.kcal : 0;
  if (!split) return { frac: 0, word: 'Nothing planned', tone: 'muted' };
  const words = [];
  if (split.protein < target.protein - MACRO_SLACK) words.push('Low on protein');
  else if (split.protein > target.protein + MACRO_SLACK) words.push('High protein');
  if (frac < 1 - KCAL_SLACK) words.push('under calories');
  else if (frac > 1 + KCAL_SLACK) words.push('over calories');
  if (!words.length) return { frac, word: 'On target', tone: 'good' };
  const s = words.join(', ');
  return { frac, word: s[0].toUpperCase() + s.slice(1), tone: 'warn' };
}

/** People shown in the day panel: everyone with a target or anything that day, in household order. */
export function panelPeople(mv, day, days = null) {
  const ids = new Set([...Object.keys(mv?.targets ?? {}), ...Object.keys(mv?.totals?.[day] ?? {})]);
  // Previewing Eva's week: whoever eats her plan that day, too.
  for (const items of Object.values(days?.[day] ?? {})) for (const it of items ?? []) for (const w of it.who) ids.add(w);
  return [...ORDER.filter((p) => ids.has(p)), ...[...ids].filter((p) => !ORDER.includes(p)).sort()];
}

/** Whether something logged that day matched this planned item (a check on its chip). */
export function eatenAsPlanned(mv, day, slot, mealId) {
  return (mv?.actuals ?? []).some((a) => a.day === day && a.slot === slot && a.match === 'as-planned' && a.planned?.mealId === mealId);
}

/** Today's plan for the active view's card: the slots that have something, each with its meal names. */
export function todayRows(mv, today) {
  return SLOTS.flatMap((slot) => {
    const items = slotItems(mv?.days, today, slot).map((it) => ({ ...it, name: mealOf(mv, it.mealId)?.name ?? 'A meal' }));
    return items.length ? [{ slot, items }] : [];
  });
}

/**
 * Today's tracking for the active view, one row per person with a target (none: the
 * card hides): eaten so far (photo logs) and planned, against the target's
 * calories and protein grams. Bars are fractions of the target, capped at 1.
 */
export function trackRows(mv, today) {
  const ZERO = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const ids = Object.keys(mv?.targets ?? {});
  const who = [...ORDER.filter((p) => ids.includes(p)), ...ids.filter((p) => !ORDER.includes(p)).sort()];
  return who.map((w) => {
    const target = mv.targets[w];
    const grams = target.grams ?? targetGrams(target);
    const tot = mv?.totals?.[today]?.[w] ?? {};
    const planned = tot.planned ?? ZERO;
    const eaten = tot.eaten ?? null;
    const frac = (n, of) => (of > 0 ? Math.min(1, n / of) : 0);
    return {
      who: w, target, grams, planned, eaten,
      bar: { eaten: frac(eaten?.kcal ?? 0, target.kcal), planned: frac(planned.kcal, target.kcal) },
      protein: { eaten: frac(eaten?.protein ?? 0, grams.protein), planned: frac(planned.protein, grams.protein) },
      verdict: dayVerdict(planned, target),
    };
  });
}

/** "1,770" */
export const kcal = (n) => Math.round(n).toLocaleString('en-US');

/** "620 kcal · 38 g protein" for a picker tile. */
export const mealMeta = (m) => (m.estimating && !m.nutrition.kcal ? 'Eva is working out the nutrition' : `${kcal(m.nutrition.kcal)} kcal · ${Math.round(m.nutrition.protein)} g protein`);
