// The family's weekly meal planner (ASC-69). Pure, like state.ts, which stores
// it: no I/O, no clock — callers pass `at` and the day.
//
// What lives here, and who changes it:
//   - **library**: meals the family can drop into a day, each with its
//     nutrition *per serving*. hermes adds them (from a photo of food, from
//     ingredients and weights, or as part of a suggested week), and the family
//     can add or edit one on the board, typing a name and, if they know it, the
//     nutrition. Left blank, the meal is *estimating* until hermes fills it in.
//     A meal is archived, never deleted, so a past plan still names it.
//   - **days**: the plan. Each day has slots (breakfast, lunch, dinner, snack),
//     and each slot a short list of items: a library meal and who eats it, so
//     Michael's work lunch and the girls' school lunch can differ. Everyone who
//     eats an item eats one serving.
//   - **targets**: per person, a daily calorie goal and protein / fat /
//     carbohydrate as percentages *of those calories* (not grams), summing to
//     100. Set from the board (−/+ steppers) or through Eva.
//   - The plan is also the food log: what's planned is taken as eaten. When
//     hermes logs a photo of food (Slack, as calorie logging already works)
//     that differs from the plan, it *changes the plan* for that person and
//     slot (`ate`), so there is no separate plan-vs-actual record (Michael,
//     Nov 29).
//   - **suggestion**: a whole week Eva proposes from the targets; the family
//     takes it (it replaces that week) or dismisses it. **request** is the
//     board asking her for one. Since ASC-71 it is a *draft* the family works
//     on before taking it: each meal comes with Eva's alternates (so a swap is
//     instant), and the family swaps, pins, resizes portions, asks her for
//     something else for one meal, or asks her to redo everything not pinned.
//   - **settings** (ASC-71): which slots are planned per person and which
//     together (breakfast and lunch each, dinner together), who joins dinner,
//     and each person's snack allowance. Snacks are set aside, not planned.
//   - **portions** (ASC-71): a shared meal is one serving each unless the item
//     says otherwise ({nozomi: 0.75, michael: 1.25}), so a dinner can be sized
//     to each person's target.
//
// Every change returns the new state, null when nothing changes (so a repeated
// tap or retried push is harmless), or an error string for a bad request.

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Slot = (typeof SLOTS)[number];

/** Per serving. Grams for the macros. */
export interface Nutrition { kcal: number; protein: number; fat: number; carbs: number }

/**
 * One serving's worth. `grams` is null when the family typed an ingredient
 * without a weight (hermes then guesses it); `guessed` marks Eva's guess, until
 * someone types the real weight.
 */
export interface Ingredient { name: string; grams: number | null; guessed?: boolean }

export interface Meal {
  id: string;
  name: string;
  /** A key in web/icons.js; the board falls back to the dinner glyph. */
  icon: string | null;
  /** The slot it's usually eaten in, so the picker can show it first there. */
  slot: Slot | null;
  nutrition: Nutrition;
  /** For a meal built from ingredients and weights. */
  ingredients: Ingredient[];
  /** Starred: shown first in the picker ("a standard breakfast"). */
  standard: boolean;
  /** Where it came from: Eva by hand, a food photo, or a suggested week. */
  source: 'eva' | 'photo' | 'suggestion' | 'board';
  /** Added on the board without nutrition: zeros until hermes estimates it. */
  estimating: boolean;
  /** The recommended serving, in words: "1 bowl (about 350 g)". */
  portion: string | null;
  /** The recipe it came from (a healthy-eating site), shown as its site name. */
  recipeUrl: string | null;
  /** A picture of the dish (https), and the board's cached copy of it (served at /meal-images/<file>). */
  image: string | null;
  imageFile: string | null;
  note: string | null;
  archived: boolean;
  /**
   * Something eaten once, not a meal to plan again: a quick add on the board
   * ("a slice of cake, about 300 kcal") or a food photo nobody saved. On the
   * plan like any meal, but never in the picker, the library or a copied week.
   */
  oneOff: boolean;
  createdAt: number;
  updatedAt: number;
}

/** A share of a serving for one person: ½ to 1½ in quarter steps. */
export const PORTIONS = [0.5, 0.75, 1, 1.25, 1.5] as const;
/** An item and who eats it. `portions` lists only those not eating one serving. */
export interface PlanItem { mealId: string; who: string[]; portions?: Record<string, number> }
export type DayPlan = Partial<Record<Slot, PlanItem[]>>;

/** Daily calories, and each macro as a whole percent of them. protein + fat + carbs = 100. */
export interface Target { kcal: number; protein: number; fat: number; carbs: number }

/**
 * A meal in a draft is named by its day, slot and first eater:
 * "2026-12-02/dinner/mariko", "2026-11-30/breakfast/nozomi". Alternates,
 * pins and asks are keyed by it.
 */
export const cellKey = (day: string, slot: string, who: string) => `${day}/${slot}/${who}`;
const CELL = /^(\d{4}-\d{2}-\d{2})\/(breakfast|lunch|dinner|snack)\/([a-z][a-z0-9-]{0,31})$/;

export interface Suggestion {
  /** The Monday of the week it is for. */
  week: string;
  days: Record<string, DayPlan>;
  /** New meals it uses, joining the library only if the family takes the week. */
  meals: Meal[];
  /** Eva's one line on it ("High-protein week, fish twice"). */
  note: string | null;
  at: number;
  /** Up to 3 other meals per cell, Eva's other picks: a swap needs no round trip. */
  alts: Record<string, string[]>;
  /** Cells the family pinned: a redo keeps them. */
  pins: string[];
  /** Cells the family changed (swapped, resized): a redo keeps them too. */
  edited: string[];
  /** Cells the family asked Eva to find something else for, and what they asked. */
  asking: Record<string, { want: Want; at: number }>;
  /** How the family asked for it, so a redo can ask the same way. */
  asked: { start: Start; asks: Ask[] };
}

/** Ask Eva for something else for one meal. */
export const WANTS = ['protein', 'lighter', 'quicker', 'fish'] as const;
export type Want = (typeof WANTS)[number];
export const WANT_WORDS: Record<Want, string> = { protein: 'with more protein', lighter: 'lighter', quicker: 'quicker to make', fish: 'with fish' };

/** How a plan starts (the Start screen). */
export const STARTS = ['fresh', 'last', 'fill'] as const;
export type Start = (typeof STARTS)[number];
/** The Start screen's taps, and what each tells Eva. */
export const ASKS = {
  fish: 'fish at least twice',
  quick: 'quick weeknight dinners (20 minutes or so, Monday to Thursday)',
  newr: '2 or 3 new recipes the family hasn\'t had',
  batch: 'one dinner on Sunday that can be batch-cooked for later in the week',
  samebf: 'the same breakfast every day for each person',
  kid: 'dinners the girls (8 and 11) will happily eat',
  keeplunch: 'keep each person\'s usual lunches from last week',
  fishfri: 'fish on Friday',
} as const;
export type Ask = keyof typeof ASKS;

export interface Request {
  week: string;
  at: number;
  start: Start;
  asks: Ask[];
  /** A redo: the cells of the current draft to keep as they are. */
  keep: string[];
}

/** Set once, rarely changed (the planner's Settings). */
export interface Settings {
  /** Slots planned as one meal for everyone; the rest are planned per person. */
  together: Slot[];
  /** Who joins the shared dinner besides the people with targets (the girls). */
  dinnerJoin: string[];
  /** kcal a day set aside for snacks, per person. Snacks aren't planned. */
  snack: Record<string, number>;
}
export const DEFAULT_SETTINGS: Settings = { together: ['dinner'], dinnerJoin: ['mariko', 'sarina'], snack: {} };
export const SNACK_MAX = 1000, SNACK_STEP = 50;

export interface MealsState {
  library: Record<string, Meal>;
  days: Record<string, DayPlan>;
  targets: Record<string, Target>;
  suggestion: Suggestion | null;
  /** The family asked Eva for a suggested week (cleared when one arrives). */
  request: Request | null;
  settings: Settings;
  /** The week the family just took from Eva, kept a few minutes so Undo can hand it back. Not saved across restarts. */
  approved?: Approved | null;
}

export interface Approved {
  suggestion: Suggestion;
  /** What the week had before. */
  previous: Record<string, DayPlan>;
  /** Library meals that joined with it. */
  added: string[];
  at: number;
}

/** How long "Use this plan" can be undone. */
export const UNDO_MS = 10 * 60_000;

export const emptyMeals = (): MealsState => ({ library: {}, days: {}, targets: {}, suggestion: null, request: null, settings: structuredClone(DEFAULT_SETTINGS) });

// ---- limits -----------------------------------------------------------------

export const MAX_LIBRARY = 500;
export const MAX_ITEMS = 6;          // per slot
export const KEEP_WEEKS = 8;         // plan history kept for "copy last week" and Eva's suggestions
export const KCAL_MIN = 800, KCAL_MAX = 6000;
export const DEFAULT_TARGET: Target = { kcal: 2000, protein: 30, fat: 30, carbs: 40 };

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const WHO = /^[a-z][a-z0-9-]{0,31}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ---- days -------------------------------------------------------------------

const DAY_MS = 86_400_000;
const toNum = (day: string) => Math.floor(Date.parse(day + 'T00:00:00Z') / DAY_MS);
const fromNum = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => fromNum(toNum(day) + n);
const isDay = (v: unknown): v is string => typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));

/** The Monday of `day`'s week (weeks run Monday–Sunday, as in the week in review). */
export function mondayOf(day: string): string {
  const n = toNum(day);
  return fromNum(n - ((n + 3) % 7)); // day 0 (1970-01-01) was a Thursday
}
export const isMonday = (day: string) => isDay(day) && mondayOf(day) === day;
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/** The slot a meal eaten at `at` (Tokyo) most likely was, for a photo logged without one. */
export function slotAt(at: number): Slot {
  const d = new Date(at + 9 * 3_600_000);
  const min = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (min < 10 * 60 + 30) return 'breakfast';
  if (min < 15 * 60) return 'lunch';
  if (min < 17 * 60) return 'snack';
  return 'dinner';
}

// ---- nutrition ----------------------------------------------------------------

export const ZERO: Nutrition = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
const add = (a: Nutrition, b: Nutrition): Nutrition => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, fat: a.fat + b.fat, carbs: a.carbs + b.carbs });
const round1 = (n: number) => Math.round(n * 10) / 10;
const tidy = (n: Nutrition): Nutrition => ({ kcal: Math.round(n.kcal), protein: round1(n.protein), fat: round1(n.fat), carbs: round1(n.carbs) });

/** A target's macros in grams: protein and carbohydrate 4 kcal/g, fat 9. */
export function targetGrams(t: Target): { protein: number; fat: number; carbs: number } {
  return { protein: Math.round((t.kcal * t.protein) / 400), fat: Math.round((t.kcal * t.fat) / 900), carbs: Math.round((t.kcal * t.carbs) / 400) };
}

/** Where a day's calories come from, as whole percents (of the macros' own calories, so they sum to ~100). */
export function macroSplit(n: Nutrition): { protein: number; fat: number; carbs: number } | null {
  const p = n.protein * 4, f = n.fat * 9, c = n.carbs * 4;
  const all = p + f + c;
  if (all <= 0) return null;
  return { protein: Math.round((p / all) * 100), fat: Math.round((f / all) * 100), carbs: Math.round((c / all) * 100) };
}

const scale = (n: Nutrition, k: number): Nutrition => (k === 1 ? n : { kcal: n.kcal * k, protein: n.protein * k, fat: n.fat * k, carbs: n.carbs * k });
/** `who`'s share of an item: one serving unless its portions say otherwise. */
export const portionOf = (it: PlanItem, who: string) => it.portions?.[who] ?? 1;

/** What the plan gives `who` on `day`, summed over every item they eat, by their portion. */
export function plannedFor(m: MealsState, day: string, who: string, days: Record<string, DayPlan> = m.days, meal: (id: string) => Meal | undefined = (id) => m.library[id]): Nutrition {
  let sum = ZERO;
  for (const slot of SLOTS) {
    for (const it of days[day]?.[slot] ?? []) {
      const x = meal(it.mealId);
      if (x && it.who.includes(who)) sum = add(sum, scale(x.nutrition, portionOf(it, who)));
    }
  }
  return tidy(sum);
}

/**
 * The snack calories set aside for `who` that the plan doesn't already hold:
 * the allowance, less anything logged as a snack that day (a food photo).
 */
export function snackFor(m: MealsState, day: string, who: string): number {
  const allowance = m.settings.snack[who] ?? 0;
  let logged = 0;
  for (const it of m.days[day]?.snack ?? []) {
    const x = m.library[it.mealId];
    if (x && it.who.includes(who)) logged += x.nutrition.kcal * portionOf(it, who);
  }
  return Math.max(0, Math.round(allowance - logged));
}

// ---- validation -----------------------------------------------------------------

const num = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

export function parseNutrition(v: unknown): Nutrition | string {
  const n = v as Record<string, unknown> | null;
  if (!n || typeof n !== 'object') return 'nutrition must be {kcal, protein, fat, carbs}';
  if (!num(n.kcal, 5000)) return 'nutrition.kcal must be a number from 0 to 5000';
  for (const k of ['protein', 'fat', 'carbs'] as const) if (!num(n[k], 500)) return `nutrition.${k} must be grams from 0 to 500`;
  return tidy({ kcal: n.kcal as number, protein: n.protein as number, fat: n.fat as number, carbs: n.carbs as number });
}

export interface MealInput {
  name: string;
  nutrition: Nutrition;
  icon?: string | null;
  slot?: Slot | null;
  ingredients?: Ingredient[];
  standard?: boolean;
  note?: string | null;
  portion?: string | null;
  recipeUrl?: string | null;
  image?: string | null;
}

const URL_RE = /^https:\/\/[^\s"'<>]{4,600}$/;

const isSlot = (v: unknown): v is Slot => typeof v === 'string' && (SLOTS as readonly string[]).includes(v);

/** A meal body from hermes. Returns the input or an error string. */
export function parseMeal(body: unknown): MealInput | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected a JSON body';
  const name = text(b.name, 80);
  if (!name) return 'name is required (at most 80 characters)';
  const nutrition = parseNutrition(b.nutrition);
  if (typeof nutrition === 'string') return nutrition;
  const out: MealInput = { name, nutrition };
  if (b.icon != null) { if (typeof b.icon !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(b.icon)) return 'icon must be an icon key'; out.icon = b.icon; }
  if (b.slot != null) { if (!isSlot(b.slot)) return `slot must be one of ${SLOTS.join(', ')}`; out.slot = b.slot; }
  if (b.standard != null) { if (typeof b.standard !== 'boolean') return 'standard must be true or false'; out.standard = b.standard; }
  if (b.note != null) { const note = text(b.note, 200); if (!note) return 'note must be a string of at most 200 characters'; out.note = note; }
  if (b.portion != null) { const portion = text(b.portion, 80); if (!portion) return 'portion must be a string of at most 80 characters'; out.portion = portion; }
  if (b.recipeUrl != null) { if (typeof b.recipeUrl !== 'string' || !URL_RE.test(b.recipeUrl)) return 'recipeUrl must be an https URL'; out.recipeUrl = b.recipeUrl; }
  if (b.image != null) { if (typeof b.image !== 'string' || !URL_RE.test(b.image)) return 'image must be an https URL'; out.image = b.image; }
  if (b.ingredients != null) {
    if (!Array.isArray(b.ingredients) || b.ingredients.length > 30) return 'ingredients must be a list of at most 30';
    const list: Ingredient[] = [];
    for (const [i, raw] of b.ingredients.entries()) {
      const g = raw as Record<string, unknown> | null;
      const iname = text(g?.name, 80);
      if (!iname || !num(g?.grams, 5000)) return `ingredients[${i}] must be {name, grams}`;
      list.push({ name: iname, grams: g!.grams as number, ...(g!.guessed === true ? { guessed: true } : {}) });
    }
    out.ingredients = list;
  }
  return out;
}

/** The board's ingredient rows: like hermes', but a weight may be left out (null). */
function parseBoardIngredients(raw: unknown): Ingredient[] | string {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > 30) return 'ingredients must be a list of at most 30';
  const list: Ingredient[] = [];
  for (const [i, r] of raw.entries()) {
    const g = r as Record<string, unknown> | null;
    const iname = text(g?.name, 80);
    if (!iname) return `ingredients[${i}] needs a name`;
    if (g?.grams == null) { list.push({ name: iname, grams: null }); continue; }
    if (!num(g.grams, 5000)) return `ingredients[${i}].grams must be from 0 to 5000`;
    list.push({ name: iname, grams: g.grams as number, ...(g.guessed === true ? { guessed: true } : {}) });
  }
  return list;
}

/** Weights hermes filled in where the board had none count as guesses, even if it forgot to say so. */
function markGuesses(old: Ingredient[], next: Ingredient[]): Ingredient[] {
  const blank = new Set(old.filter((g) => g.grams == null).map((g) => g.name.toLowerCase()));
  return next.map((g) => (g.grams != null && !g.guessed && blank.has(g.name.toLowerCase()) ? { ...g, guessed: true } : g));
}

/** Whether hermes still has something to work out: the nutrition, or a weight. */
export const needsEstimate = (nutrition: Nutrition | null, ingredients: Ingredient[]) =>
  nutrition === null || ingredients.some((g) => g.grams == null);

function newMeal(id: string, input: MealInput, source: Meal['source'], at: number): Meal {
  return {
    id, name: input.name, icon: input.icon ?? null, slot: input.slot ?? null, nutrition: input.nutrition,
    ingredients: input.ingredients ?? [], standard: input.standard ?? false, source, note: input.note ?? null,
    portion: input.portion ?? null, recipeUrl: input.recipeUrl ?? null, image: input.image ?? null, imageFile: null,
    archived: false, oneOff: false, estimating: false, createdAt: at, updatedAt: at,
  };
}

/** A slot's items from a request. Meals must exist (in `meals`, which may include a suggestion's new ones). */
export function parseItems(v: unknown, known: (id: string) => boolean): PlanItem[] | string {
  if (!Array.isArray(v)) return 'items must be a list of {mealId, who}';
  if (v.length > MAX_ITEMS) return `at most ${MAX_ITEMS} items in a slot`;
  const out: PlanItem[] = [];
  for (const [i, raw] of v.entries()) {
    const it = raw as Record<string, unknown> | null;
    if (typeof it?.mealId !== 'string' || !known(it.mealId)) return `items[${i}].mealId: no such meal`;
    if (!Array.isArray(it.who) || !it.who.length || it.who.length > 8 || !it.who.every((w) => typeof w === 'string' && WHO.test(w))) {
      return `items[${i}].who must be a list of household ids`;
    }
    const who = [...new Set(it.who as string[])];
    const portions = parsePortions(it.portions, who);
    if (typeof portions === 'string') return `items[${i}].${portions}`;
    out.push({ mealId: it.mealId, who, ...(portions ? { portions } : {}) });
  }
  return out;
}

/** An item's portions: only eaters, only the allowed steps; one serving is left out. Null when all are one. */
function parsePortions(v: unknown, who: string[]): Record<string, number> | null | string {
  if (v == null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) return 'portions must be {who: serving}';
  const out: Record<string, number> = {};
  for (const [w, k] of Object.entries(v as Record<string, unknown>)) {
    if (!who.includes(w)) continue; // someone taken off the meal takes their portion with them
    if (!(PORTIONS as readonly unknown[]).includes(k)) return `portions.${w} must be one of ${PORTIONS.join(', ')}`;
    if (k !== 1) out[w] = k as number;
  }
  return Object.keys(out).length ? out : null;
}

/** Settings from the board. */
export function parseSettings(body: unknown): Settings | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {together, dinnerJoin, snack}';
  if (!Array.isArray(b.together) || !b.together.every(isSlot)) return `together must be a list of slots (${SLOTS.join(', ')})`;
  if (!Array.isArray(b.dinnerJoin) || b.dinnerJoin.length > 8 || !b.dinnerJoin.every((w) => typeof w === 'string' && WHO.test(w))) return 'dinnerJoin must be a list of household ids';
  const snack: Record<string, number> = {};
  if (!b.snack || typeof b.snack !== 'object' || Array.isArray(b.snack)) return 'snack must be {who: kcal}';
  for (const [w, k] of Object.entries(b.snack as Record<string, unknown>)) {
    if (!WHO.test(w) || !Number.isInteger(k) || (k as number) < 0 || (k as number) > SNACK_MAX) return `snack.${w} must be whole kcal from 0 to ${SNACK_MAX}`;
    if (k) snack[w] = k as number;
  }
  return { together: SLOTS.filter((sl) => (b.together as string[]).includes(sl)), dinnerJoin: [...new Set(b.dinnerJoin as string[])], snack };
}

export function setSettings(m: MealsState, st: Settings): Result {
  return sameJson(m.settings, st) ? null : { ...m, settings: st };
}

export function parseTarget(body: unknown): Target | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {kcal, protein, fat, carbs}';
  if (!Number.isInteger(b.kcal) || (b.kcal as number) < KCAL_MIN || (b.kcal as number) > KCAL_MAX) return `kcal must be a whole number from ${KCAL_MIN} to ${KCAL_MAX}`;
  for (const k of ['protein', 'fat', 'carbs'] as const) {
    if (!Number.isInteger(b[k]) || (b[k] as number) < 0 || (b[k] as number) > 100) return `${k} must be a whole percent from 0 to 100`;
  }
  if ((b.protein as number) + (b.fat as number) + (b.carbs as number) !== 100) return 'protein + fat + carbs must add up to 100 (percent of calories)';
  return { kcal: b.kcal as number, protein: b.protein as number, fat: b.fat as number, carbs: b.carbs as number };
}

// ---- changes ------------------------------------------------------------------

type Result = MealsState | null | string;

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** hermes adds or edits a library meal. An archived one comes back. */
export function upsertMeal(m: MealsState, id: string, input: MealInput, at: number, source: Meal['source'] = 'eva'): Result {
  if (!ID.test(id)) return 'meal id must match ' + ID;
  const old = m.library[id];
  if (!old && Object.values(m.library).filter((x) => !x.archived && !x.oneOff).length >= MAX_LIBRARY) return `the library is full (${MAX_LIBRARY}); archive some first`;
  const meal: Meal = old
    ? {
      ...old, name: input.name, nutrition: input.nutrition, archived: false, estimating: false, updatedAt: at,
      ...(input.icon !== undefined ? { icon: input.icon } : {}),
      ...(input.slot !== undefined ? { slot: input.slot } : {}),
      ...(input.ingredients !== undefined ? { ingredients: markGuesses(old.ingredients, input.ingredients) } : {}),
      ...(input.standard !== undefined ? { standard: input.standard } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.portion !== undefined ? { portion: input.portion } : {}),
      ...(input.recipeUrl !== undefined ? { recipeUrl: input.recipeUrl } : {}),
      // A new picture drops the cached copy of the old one.
      ...(input.image !== undefined ? { image: input.image, imageFile: input.image === old.image ? old.imageFile : null } : {}),
    }
    : newMeal(id, input, source, at);
  if (old && sameJson({ ...old, updatedAt: 0 }, { ...meal, updatedAt: 0 })) return null;
  return { ...m, library: { ...m.library, [id]: meal } };
}

export interface BoardMealInput {
  name: string;
  /** Null: the family left it for Eva to work out. */
  nutrition: Nutrition | null;
  slot: Slot | null;
  ingredients: Ingredient[];
  note: string | null;
  portion: string | null;
}

/** A meal typed on the board. Nutrition is all four numbers or none (then Eva estimates it). */
export function parseBoardMeal(body: unknown): BoardMealInput | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected a JSON body';
  const nutrition = b.nutrition == null ? null : parseNutrition(b.nutrition);
  if (typeof nutrition === 'string') return nutrition;
  const ingredients = parseBoardIngredients(b.ingredients);
  if (typeof ingredients === 'string') return ingredients;
  const base = parseMeal({ ...b, ingredients: null, nutrition: nutrition ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 } });
  if (typeof base === 'string') return base;
  return { name: base.name, nutrition, slot: base.slot ?? null, ingredients, note: base.note ?? null, portion: base.portion ?? null };
}

/** A new meal's id from its name: readable, and unique however many "Curry" there are. */
export function boardMealId(name: string, suffix: string): string {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug || 'meal'}-${suffix}`.slice(0, 64);
}

/**
 * The family adds a meal (no `id` yet) or edits one on the board. Without
 * nutrition it is `estimating` until hermes fills it in with upsertMeal.
 */
export function boardMeal(m: MealsState, id: string, input: BoardMealInput, at: number): Result {
  if (!ID.test(id)) return 'meal id must match ' + ID;
  const old = m.library[id];
  if (!old && Object.values(m.library).filter((x) => !x.archived && !x.oneOff).length >= MAX_LIBRARY) return `the library is full (${MAX_LIBRARY}); archive some first`;
  const fields = {
    name: input.name, slot: input.slot, ingredients: input.ingredients, note: input.note, portion: input.portion,
    nutrition: input.nutrition ?? ZERO, estimating: needsEstimate(input.nutrition, input.ingredients),
  };
  const meal: Meal = old
    ? { ...old, ...fields, archived: false, updatedAt: at }
    : { ...newMeal(id, { name: input.name, nutrition: ZERO }, 'board', at), ...fields };
  if (old && sameJson({ ...old, updatedAt: 0 }, { ...meal, updatedAt: 0 })) return null;
  return { ...m, library: { ...m.library, [id]: meal } };
}

export interface QuickInput { day: string; slot: Slot; who: string[]; name: string; kcal: number | null; protein: number | null }

/** The board's quick add: just a name (and calories or protein, if known) for something eaten once. */
export function parseQuick(body: unknown): QuickInput | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {day, slot, who, name, kcal?, protein?}';
  if (!isDay(b.day)) return 'day must be YYYY-MM-DD';
  if (!isSlot(b.slot)) return `slot must be one of ${SLOTS.join(', ')}`;
  if (!Array.isArray(b.who) || !b.who.length || b.who.length > 8 || !b.who.every((w) => typeof w === 'string' && WHO.test(w))) return 'who must be a list of household ids';
  const name = text(b.name, 80);
  if (!name) return 'name is required (at most 80 characters)';
  if (b.kcal != null && !num(b.kcal, 5000)) return 'kcal must be a number from 0 to 5000';
  if (b.protein != null && !num(b.protein, 500)) return 'protein must be grams from 0 to 500';
  return { day: b.day, slot: b.slot, who: [...new Set(b.who as string[])], name, kcal: (b.kcal as number | null | undefined) ?? null, protein: (b.protein as number | null | undefined) ?? null };
}

/**
 * Quick add: a one-off "meal" with whatever was typed, straight onto the plan
 * for those people. Fat and carbohydrate (and anything not typed) are hermes'
 * to estimate, so it is `estimating` until he saves it.
 */
export function quickAdd(m: MealsState, id: string, q: QuickInput, at: number): Result {
  if (!ID.test(id)) return 'meal id must match ' + ID;
  const items = m.days[q.day]?.[q.slot] ?? [];
  if (items.length >= MAX_ITEMS) return `at most ${MAX_ITEMS} items in a slot`;
  const nutrition = tidy({ kcal: q.kcal ?? 0, protein: q.protein ?? 0, fat: 0, carbs: 0 });
  const meal: Meal = { ...newMeal(id, { name: q.name, nutrition, slot: q.slot }, 'board', at), oneOff: true, estimating: true };
  return setSlot({ ...m, library: { ...m.library, [id]: meal } }, q.day, q.slot, [...items, { mealId: id, who: q.who }]);
}

/** What the board sends hermes when a meal is added or edited without nutrition. */
export function estimateMessage(meal: Meal): string {
  if (meal.oneOff) {
    const typed = [meal.nutrition.kcal ? `${meal.nutrition.kcal} kcal` : '', meal.nutrition.protein ? `${meal.nutrition.protein} g protein` : ''].filter(Boolean).join(', ');
    return `From the kitchen board: someone quick-added "${meal.name}" (id ${meal.id}) to the meal planner, something eaten once, not a meal to keep.${typed ? ` They typed ${typed}; keep that.` : ''} `
      + `Use your eva-meals skill: estimate one normal serving (kcal, protein, fat, carbs in grams) and save it with \`meal ${meal.id}\` with the same name and the nutrition only (no ingredients, portion, recipe or picture needed). Reply with one short line; nothing else is needed.`;
  }
  const blanks = meal.ingredients.filter((i) => i.grams == null).map((i) => i.name);
  const ing = meal.ingredients.length
    ? ` Ingredients for one serving: ${meal.ingredients.map((i) => (i.grams == null ? `${i.name} (no weight given)` : `${i.name} ${i.grams} g${i.guessed ? ' (your earlier guess)' : ''}`)).join(', ')}.` : '';
  const hasNumbers = meal.nutrition.kcal > 0;
  const missing = [!hasNumbers ? 'nutrition' : '', blanks.length ? 'some ingredient weights' : ''].filter(Boolean).join(' and ');
  const steps = [
    blanks.length ? `guess a reasonable weight for one home serving of ${blanks.join(', ')} and mark each guessed ingredient "guessed": true` : '',
    hasNumbers ? `keep the nutrition they typed (${meal.nutrition.kcal} kcal, ${meal.nutrition.protein} g protein, ${meal.nutrition.fat} g fat, ${meal.nutrition.carbs} g carbs)`
      : 'estimate one serving (kcal, protein, fat, carbs in grams) from the ingredients as a normal home portion',
  ].filter(Boolean).join(', then ');
  return `From the kitchen board: the family added the meal "${meal.name}" (id ${meal.id}) to the meal planner without ${missing}.${ing} `
    + `Use your eva-meals skill: ${steps}, and save it with \`meal ${meal.id}\` (all ingredients, with weights), keeping the name and slot. Reply with one short line; nothing else is needed.`;
}

/** Undo of an archive. */
export function restoreMeal(m: MealsState, id: string, at: number): Result {
  const old = m.library[id];
  if (!old) return 'no such meal';
  if (!old.archived) return null;
  return { ...m, library: { ...m.library, [id]: { ...old, archived: false, updatedAt: at } } };
}

/** Out of the picker; plans that name it still show it. */
export function archiveMeal(m: MealsState, id: string, at: number): Result {
  const old = m.library[id];
  if (!old) return 'no such meal';
  if (old.archived) return null;
  return { ...m, library: { ...m.library, [id]: { ...old, archived: true, standard: false, updatedAt: at } } };
}

/** The board's star: keep this meal at the top of the picker. */
export function setStandard(m: MealsState, id: string, standard: boolean, at: number): Result {
  const old = m.library[id];
  if (!old || old.archived) return 'no such meal';
  if (old.standard === standard) return null;
  return { ...m, library: { ...m.library, [id]: { ...old, standard, updatedAt: at } } };
}

/** Set one slot of one day (a set, not an add: the board sends the list it wants). */
export function setSlot(m: MealsState, day: string, slot: Slot, items: PlanItem[]): Result {
  if (!isDay(day)) return 'day must be YYYY-MM-DD';
  if (!isSlot(slot)) return `slot must be one of ${SLOTS.join(', ')}`;
  for (const it of items) if (!m.library[it.mealId]) return 'no such meal: ' + it.mealId;
  const before = m.days[day]?.[slot] ?? [];
  if (sameJson(before, items)) return null;
  const dayPlan: DayPlan = { ...m.days[day] };
  if (items.length) dayPlan[slot] = items;
  else delete dayPlan[slot];
  const days = { ...m.days };
  if (Object.keys(dayPlan).length) days[day] = dayPlan;
  else delete days[day];
  return { ...m, days };
}

/** One week's days, keyed by date. */
export function weekPlan(m: MealsState, monday: string): Record<string, DayPlan> {
  const out: Record<string, DayPlan> = {};
  for (const d of weekDays(monday)) if (m.days[d]) out[d] = m.days[d];
  return out;
}

/** Replace a whole week (approving a suggestion, or undoing a copy). Days outside the week are refused. */
export function replaceWeek(m: MealsState, monday: string, plan: Record<string, DayPlan>, known: (id: string) => boolean = (id) => !!m.library[id]): Result {
  if (!isMonday(monday)) return 'week must be a Monday (YYYY-MM-DD)';
  const inWeek = new Set(weekDays(monday));
  const days = { ...m.days };
  for (const d of inWeek) delete days[d];
  for (const [d, raw] of Object.entries(plan)) {
    if (!inWeek.has(d)) return `${d} is not in the week of ${monday}`;
    const dp: DayPlan = {};
    for (const [slot, items] of Object.entries(raw ?? {})) {
      if (!isSlot(slot)) return `${d}: unknown slot "${slot}"`;
      const parsed = parseItems(items, known);
      if (typeof parsed === 'string') return `${d}.${slot}: ${parsed}`;
      if (parsed.length) dp[slot] = parsed;
    }
    if (Object.keys(dp).length) days[d] = dp;
  }
  if (sameJson(weekPlan(m, monday), weekPlan({ ...m, days }, monday))) return null;
  return { ...m, days };
}

/** "Copy last week": the plan of `from`'s week, day for day, onto `to`'s. Replaces what `to` had. */
export function copyWeek(m: MealsState, from: string, to: string): Result {
  if (!isMonday(from) || !isMonday(to)) return 'weeks must be Mondays (YYYY-MM-DD)';
  if (from === to) return null;
  const src = weekPlan(m, from);
  if (!Object.keys(src).length) return 'nothing planned that week to copy';
  const shift = toNum(to) - toNum(from);
  // Archived meals stay out of a new week: they left the picker for a reason.
  const plan: Record<string, DayPlan> = {};
  for (const [d, dp] of Object.entries(src)) {
    const out: DayPlan = {};
    for (const slot of SLOTS) {
      const items = (dp[slot] ?? []).filter((it) => m.library[it.mealId] && !m.library[it.mealId].archived && !m.library[it.mealId].oneOff);
      if (items.length) out[slot] = items.map((it) => ({ mealId: it.mealId, who: [...it.who], ...(it.portions ? { portions: { ...it.portions } } : {}) }));
    }
    if (Object.keys(out).length) plan[addDays(d, shift)] = out;
  }
  return replaceWeek(m, to, plan);
}

export function setTarget(m: MealsState, who: string, t: Target | null): Result {
  if (!WHO.test(who)) return 'who must be a household id';
  const old = m.targets[who] ?? null;
  if (sameJson(old, t)) return null;
  const targets = { ...m.targets };
  if (t) targets[who] = t;
  else delete targets[who];
  return { ...m, targets };
}

/** A second tap inside this long is the same request; after it, the board asks again. */
export const REASK_MS = 30 * 60_000;

/** The board's request body: {week, start?, asks?, redo?}. */
export function parseRequest(body: unknown): { week: string; start: Start; asks: Ask[]; redo: boolean } | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {week, start?, asks?, redo?}';
  if (typeof b.week !== 'string' || !isMonday(b.week)) return 'week must be a Monday (YYYY-MM-DD)';
  const start = b.start ?? 'fresh';
  if (!(STARTS as readonly unknown[]).includes(start)) return `start must be one of ${STARTS.join(', ')}`;
  const asks = b.asks ?? [];
  if (!Array.isArray(asks) || !asks.every((a) => typeof a === 'string' && a in ASKS)) return `asks must be a list of ${Object.keys(ASKS).join(', ')}`;
  return { week: b.week, start: start as Start, asks: [...new Set(asks as Ask[])], redo: b.redo === true };
}

/**
 * The board asks Eva for a week ("Ask Eva to plan it"), or to redo the draft
 * she gave, keeping what the family pinned or changed. Asking again for the
 * same thing soon after just stands.
 */
export function requestSuggestion(m: MealsState, week: string, at: number, opts: { start?: Start; asks?: Ask[]; redo?: boolean } = {}): Result {
  if (!isMonday(week)) return 'week must be a Monday (YYYY-MM-DD)';
  const s = m.suggestion?.week === week ? m.suggestion : null;
  if (opts.redo && !s) return 'there is no plan of Eva’s for that week to redo';
  const keep = opts.redo && s ? [...new Set([...s.pins, ...s.edited])].filter((k) => !!cellItem(s.days, k)) : [];
  // A redo carries over how the first ask was put.
  const start = opts.start ?? (opts.redo && s ? s.asked.start : 'fresh');
  const asks = opts.asks ?? (opts.redo && s ? s.asked.asks : []);
  const req: Request = { week, at, start, asks, keep };
  if (m.request && sameJson({ ...m.request, at: 0 }, { ...req, at: 0 }) && at - m.request.at < REASK_MS) return null;
  return { ...m, request: req };
}

/** "Never mind" while Eva hasn't answered. */
export function cancelRequest(m: MealsState): Result {
  return m.request ? { ...m, request: null } : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
const WEEKDAY = ['Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday'];
const weekday = (day: string) => WEEKDAY[((toNum(day) % 7) + 7) % 7];
const capital = (w: string) => w[0].toUpperCase() + w.slice(1);

/** Lunch is always an obento, and not the same one every day (ASC-72): unprompted, Eva planned one lunch for the whole week. */
export const LUNCH_RULE = 'Lunch is always an obento (a packed bento box: rice with a few okazu), and a different one each day: '
  + 'one may come back once or twice in the week, but never the same lunch every day. Lunch alternates are obento too.';

/** The settings, as Eva reads them: who eats what, and what to plan to. */
function settingsWords(m: MealsState): string {
  const st = m.settings;
  const adults = Object.keys(m.targets);
  const each = SLOTS.filter((sl) => sl !== 'snack' && !st.together.includes(sl));
  const lines = [
    adults.length ? `People with targets: ${adults.map(capital).join(', ')}.` : 'Nobody has a target yet.',
    each.length ? `${each.map(capital).join(' and ')}: planned for each person separately (their own meal; who: [one person]).` : '',
    st.together.filter((sl) => sl !== 'snack').length ? `${st.together.filter((sl) => sl !== 'snack').map(capital).join(' and ')}: one meal together${st.dinnerJoin.length && st.together.includes('dinner') ? ` (dinner also for ${st.dinnerJoin.map(capital).join(' and ')}, one serving each)` : ''}; size each adult's share with "portions" (0.5, 0.75, 1, 1.25 or 1.5 servings) so their day fits their target.` : '',
    LUNCH_RULE,
    'Snacks are not planned: leave the snack slot empty.',
    Object.keys(st.snack).length ? `Snack allowance set aside each day (plan the meals to the target minus this): ${Object.entries(st.snack).map(([w, k]) => `${capital(w)} ${k} kcal`).join(', ')}.` : '',
  ];
  return lines.filter(Boolean).join(' ');
}

/** What the board sends hermes when the family asks for a week, or a redo. */
export function suggestMessage(m: MealsState, req: Request = { week: '', at: 0, start: 'fresh', asks: [], keep: [] }): string {
  const week = req.week;
  const start = req.start === 'last' ? 'Start from last week\'s plan: keep what worked, swap the repeats.'
    : req.start === 'fill' ? 'Keep every meal already planned for that week and fill only the empty slots.'
      : 'Plan the week fresh.';
  const asks = req.asks.length ? ` They asked for: ${req.asks.map((a) => ASKS[a]).join('; ')}.` : '';
  const keep = req.keep.length
    ? ` This is a REDO of the draft you already gave: keep these cells exactly as they are in the current suggestion (the server keeps them anyway): ${req.keep.join(', ')}. Change everything else.`
    : '';
  return `From the kitchen board: the family asked you to ${req.keep.length ? 'redo' : 'suggest'} meals for the week of Monday ${dayWords(week)} (${week}). `
    + `${start}${asks}${keep} ${settingsWords(m)} `
    + 'Use your eva-meals skill: read the planner, plan the week to fit each person\'s calorie and macro targets '
    + '(protein first), with simple dishes from what Ozeki and Sagaya carry, give 3 alternates for every meal ("alts"), and push it as a suggestion. '
    + 'The family reviews and approves it on the board. Reply with one short line; nothing else is needed.';
}

/** What the board sends hermes when the family wants something else for one meal of her draft. */
export function cellMessage(m: MealsState, key: string, want: Want): string {
  const s = m.suggestion!;
  const [, day, slot, who] = key.match(CELL)!;
  const it = cellItem(s.days, key);
  const meal = it ? (m.library[it.mealId] ?? s.meals.find((x) => x.id === it.mealId)) : null;
  const eaters = it ? it.who.map(capital).join(', ') : capital(who);
  return `From the kitchen board: in your suggested week (${s.week}), the family wants something ${WANT_WORDS[want]} for ${weekday(day)} ${dayWords(day)} ${slot} (${eaters})`
    + `${meal ? ` instead of "${meal.name}"` : ''}. ${settingsWords(m)} `
    + `Use your eva-meals skill: find one dish and put it in that cell with \`swap ${key}\`. Reply with one short line; nothing else is needed.`;
}

export interface SuggestionInput {
  week: string;
  days: Record<string, DayPlan>;
  meals: { id: string; input: MealInput }[];
  note: string | null;
  alts: Record<string, string[]>;
}

/** New meals in a body: `meals: [{id, name, nutrition, ingredients, portion, …}]`. */
function parseNewMeals(raw: unknown, m: MealsState, max: number): { id: string; input: MealInput }[] | string {
  const meals: { id: string; input: MealInput }[] = [];
  if (raw == null) return meals;
  if (!Array.isArray(raw) || raw.length > max) return `meals must be a list of at most ${max}`;
  for (const [i, r] of raw.entries()) {
    const id = (r as { id?: unknown } | null)?.id;
    if (typeof id !== 'string' || !ID.test(id)) return `meals[${i}].id must match ${ID}`;
    const input = parseMeal(r);
    if (typeof input === 'string') return `meals[${i}]: ${input}`;
    // A new dish must come with what's in it and how much to eat: the family cooks from this.
    if (!m.library[id] || m.library[id].archived) {
      if (!input.ingredients?.length) return `meals[${i}] (${id}): ingredients are required for a new meal (one serving, in grams)`;
      if (!input.portion) return `meals[${i}] (${id}): portion is required for a new meal ("1 bowl (about 350 g)")`;
    }
    meals.push({ id, input });
  }
  return meals;
}

/** hermes' suggested-week body. New meals ride along as `meals: [{id, name, nutrition, …}]`. */
export function parseSuggestion(body: unknown, m: MealsState): SuggestionInput | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {week, days, meals?, alts?, note?}';
  if (typeof b.week !== 'string' || !isMonday(b.week)) return 'week must be a Monday (YYYY-MM-DD)';
  const meals = parseNewMeals(b.meals, m, 120);
  if (typeof meals === 'string') return meals;
  const ids = new Set(meals.map((x) => x.id));
  if (!b.days || typeof b.days !== 'object' || Array.isArray(b.days)) return 'days must be {"YYYY-MM-DD": {"breakfast": [{mealId, who, portions?}], …}}';
  // Validate through replaceWeek against an empty plan, with the new meals counted as known.
  const known = (id: string) => ids.has(id) || (!!m.library[id] && !m.library[id].archived && !m.library[id].oneOff);
  const checked = replaceWeek({ ...m, days: {} }, b.week, b.days as Record<string, DayPlan>, known);
  if (typeof checked === 'string') return checked;
  const days = checked ? weekPlan(checked, b.week) : {};
  if (!Object.keys(days).length) return 'a suggested week needs at least one meal';
  let note: string | null = null;
  if (b.note != null) { note = text(b.note, 200); if (!note) return 'note must be a string of at most 200 characters'; }
  const alts: Record<string, string[]> = {};
  if (b.alts != null) {
    if (typeof b.alts !== 'object' || Array.isArray(b.alts)) return 'alts must be {"day/slot/who": [mealId, …]}';
    for (const [k, v] of Object.entries(b.alts as Record<string, unknown>)) {
      if (!cellItem(days, k)) return `alts: ${k} is not a meal in the suggested week (day/slot/first eater)`;
      if (!Array.isArray(v) || v.length > 3 || !v.every((id) => typeof id === 'string' && known(id))) return `alts.${k} must be up to 3 known meal ids`;
      const list = [...new Set(v as string[])].filter((id) => id !== cellItem(days, k)!.mealId);
      if (list.length) alts[k] = list;
    }
  }
  return { week: b.week, days, meals, note, alts };
}

/** The item a cell key names in a plan: its day and slot, first eater `who`. */
export function cellItem(days: Record<string, DayPlan>, key: string): PlanItem | null {
  const c = key.match(CELL);
  if (!c) return null;
  return days[c[1]]?.[c[2] as Slot]?.find((it) => it.who[0] === c[3]) ?? null;
}

/** Put `item` in its cell, replacing whatever in that slot the same people ate. */
function putCell(days: Record<string, DayPlan>, day: string, slot: Slot, item: PlanItem): Record<string, DayPlan> {
  const kept = (days[day]?.[slot] ?? []).filter((it) => !it.who.some((w) => item.who.includes(w)));
  return { ...days, [day]: { ...days[day], [slot]: [...kept, item] } };
}

const asMeal = (m: MealsState, at: number) => ({ id, input }: { id: string; input: MealInput }) =>
  (m.library[id] && !m.library[id].archived ? null : m.library[id] ? { ...m.library[id], updatedAt: at } : newMeal(id, input, 'suggestion', at));

/**
 * hermes proposes a week. It replaces any earlier suggestion and answers the
 * family's request. On a redo, the cells the family kept are put back as
 * they were, whatever hermes sent for them, and stay pinned.
 */
export function suggest(m: MealsState, s: SuggestionInput, at: number): MealsState {
  // A meal already in the library is only referenced: a suggestion never edits one.
  let meals = s.meals.map(asMeal(m, at)).filter((x): x is Meal => !!x);
  let days = s.days;
  let pins: string[] = [];
  const old = m.suggestion?.week === s.week ? m.suggestion : null;
  const keep = m.request?.week === s.week ? m.request.keep : [];
  const alts = { ...s.alts };
  if (old && keep.length) {
    for (const k of keep) {
      const it = cellItem(old.days, k);
      if (!it) continue;
      const [, day, slot] = k.match(CELL)!;
      days = putCell(days, day, slot as Slot, it);
      if (old.alts[k]) alts[k] = old.alts[k];
      const meal = old.meals.find((x) => x.id === it.mealId);
      if (meal && !meals.some((x) => x.id === meal.id)) meals = [...meals, meal];
    }
    pins = keep;
  }
  // Alternates that are old new-meals must ride along too.
  if (old) for (const id of Object.values(alts).flat()) {
    const meal = old.meals.find((x) => x.id === id);
    if (meal && !meals.some((x) => x.id === id)) meals = [...meals, meal];
  }
  const req = m.request?.week === s.week ? m.request : null;
  const asked = req ? { start: req.start, asks: req.asks } : old?.asked ?? { start: 'fresh' as Start, asks: [] };
  return { ...m, suggestion: { week: s.week, days, meals, note: s.note, at, alts, pins, edited: [], asking: {}, asked }, request: null };
}

const draftKnown = (m: MealsState, s: Suggestion) => (id: string) => s.meals.some((x) => x.id === id) || (!!m.library[id] && !m.library[id].archived && !m.library[id].oneOff);

/**
 * The family changes one slot of Eva's draft on the board: a swap, a portion,
 * who eats it. The cells it touches count as edited, so a redo keeps them.
 */
export function setDraftSlot(m: MealsState, day: string, slot: Slot, raw: unknown): Result {
  const s = m.suggestion;
  if (!s) return 'there is no suggestion';
  if (!isDay(day) || !weekDays(s.week).includes(day)) return `${day} is not in the suggested week`;
  if (!isSlot(slot)) return `slot must be one of ${SLOTS.join(', ')}`;
  const items = parseItems(raw, draftKnown(m, s));
  if (typeof items === 'string') return items;
  const before = s.days[day]?.[slot] ?? [];
  if (sameJson(before, items)) return null;
  const changed = items.filter((it) => !before.some((b) => sameJson(b, it))).map((it) => cellKey(day, slot, it.who[0]));
  const dp: DayPlan = { ...s.days[day] };
  if (items.length) dp[slot] = items; else delete dp[slot];
  const days = { ...s.days, [day]: dp };
  if (!Object.keys(dp).length) delete days[day];
  // An alternate list stays with its cell's first eater. A meal swapped away
  // joins its cell's alternates, so the family can swap straight back.
  const alts = { ...s.alts };
  for (const it of items) {
    const was = before.find((b) => b.who[0] === it.who[0]);
    const key = cellKey(day, slot, it.who[0]);
    if (!was || was.mealId === it.mealId) continue;
    alts[key] = [was.mealId, ...(alts[key] ?? []).filter((id) => id !== was.mealId && id !== it.mealId)].slice(0, 4);
  }
  return { ...m, suggestion: { ...s, days, alts, edited: [...new Set([...s.edited, ...changed])] } };
}

/** Pin a meal of the draft, or unpin it. */
export function setPin(m: MealsState, key: string, pinned: boolean): Result {
  const s = m.suggestion;
  if (!s) return 'there is no suggestion';
  if (!cellItem(s.days, key)) return 'no such meal in the suggested week';
  if (s.pins.includes(key) === pinned) return null;
  return { ...m, suggestion: { ...s, pins: pinned ? [...s.pins, key] : s.pins.filter((k) => k !== key) } };
}

/** The family asks Eva for something else for one meal. Asking again soon after just stands. */
export function askCell(m: MealsState, key: string, want: unknown, at: number): Result {
  const s = m.suggestion;
  if (!s) return 'there is no suggestion';
  if (!cellItem(s.days, key)) return 'no such meal in the suggested week';
  if (!(WANTS as readonly unknown[]).includes(want)) return `want must be one of ${WANTS.join(', ')}`;
  const was = s.asking[key];
  if (was && was.want === want && at - was.at < REASK_MS) return null;
  return { ...m, suggestion: { ...s, asking: { ...s.asking, [key]: { want: want as Want, at } } } };
}

/** "Never mind" on one meal. */
export function unaskCell(m: MealsState, key: string): Result {
  const s = m.suggestion;
  if (!s?.asking[key]) return null;
  const asking = { ...s.asking };
  delete asking[key];
  return { ...m, suggestion: { ...s, asking } };
}

/**
 * hermes' answer for one meal: `{mealId, meals?: [new meal], alts?}`. The
 * cell keeps its eaters and portions; it counts as edited (a redo keeps it).
 */
export function swapCell(m: MealsState, key: string, body: unknown, at: number): Result {
  const s = m.suggestion;
  if (!s) return 'there is no suggestion';
  const it = cellItem(s.days, key);
  if (!it) return 'no such meal in the suggested week (day/slot/first eater)';
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || typeof b.mealId !== 'string') return 'expected {mealId, meals?, alts?}';
  const added = parseNewMeals(b.meals, m, 4);
  if (typeof added === 'string') return added;
  const newOnes = added.map(asMeal(m, at)).filter((x): x is Meal => !!x);
  const meals = [...s.meals.filter((x) => !newOnes.some((n) => n.id === x.id)), ...newOnes];
  const known = draftKnown(m, { ...s, meals });
  if (!known(b.mealId)) return 'mealId: no such meal (send a new one in meals)';
  let alts = s.alts[key] ?? [];
  if (b.alts != null) {
    if (!Array.isArray(b.alts) || b.alts.length > 3 || !b.alts.every((id) => typeof id === 'string' && known(id))) return 'alts must be up to 3 known meal ids';
    alts = b.alts as string[];
  }
  // The meal it replaces becomes one of the alternates, so the family can go back.
  alts = [...new Set([it.mealId, ...alts])].filter((id) => id !== b.mealId).slice(0, 3);
  const [, day, slot] = key.match(CELL)!;
  const days = putCell(s.days, day, slot as Slot, { ...it, mealId: b.mealId });
  const asking = { ...s.asking };
  delete asking[key];
  return { ...m, suggestion: { ...s, days, meals, alts: { ...s.alts, [key]: alts }, asking, edited: [...new Set([...s.edited, key])] } };
}

/** The family takes the suggested week: its new meals join the library, and it replaces that week's plan. */
export function approveSuggestion(m: MealsState, at: number): Result {
  const s = m.suggestion;
  if (!s) return 'there is no suggestion';
  // Only the new meals the week uses join the library; unused alternates don't.
  const used = new Set(Object.values(s.days).flatMap((dp) => Object.values(dp).flatMap((items) => (items ?? []).map((it) => it.mealId))));
  const library = { ...m.library };
  const added: string[] = [];
  for (const meal of s.meals) {
    if (!used.has(meal.id)) continue;
    const old = library[meal.id];
    if (!old) added.push(meal.id);
    library[meal.id] = old ? { ...old, archived: false, updatedAt: at } : { ...meal, createdAt: at, updatedAt: at };
  }
  const next = replaceWeek({ ...m, library }, s.week, s.days);
  if (typeof next === 'string') return next;
  const approved: Approved = { suggestion: s, previous: weekPlan(m, s.week), added, at };
  return { ...(next ?? { ...m, library }), suggestion: null, approved };
}

/** Undo "Use this plan": the week goes back to what it had, and Eva's draft is a draft again. */
export function unapproveSuggestion(m: MealsState, at: number): Result {
  const a = m.approved;
  if (!a || at - a.at > UNDO_MS) return 'too late to undo that';
  if (m.suggestion) return 'there is a newer suggestion';
  const library = { ...m.library };
  // A meal that joined with the week leaves with it, unless something else uses it now.
  const elsewhere = new Set(Object.entries(m.days).filter(([d]) => !weekDays(a.suggestion.week).includes(d))
    .flatMap(([, dp]) => Object.values(dp).flatMap((items) => (items ?? []).map((it) => it.mealId))));
  for (const id of a.added) if (!elsewhere.has(id)) delete library[id];
  const back = replaceWeek({ ...m, library }, a.suggestion.week, a.previous, () => true);
  if (typeof back === 'string') return back;
  return { ...(back ?? { ...m, library }), suggestion: a.suggestion, approved: null };
}

export function dismissSuggestion(m: MealsState): Result {
  return m.suggestion ? { ...m, suggestion: null, approved: null } : null;
}

export interface AteInput {
  /** Something unique to the photo (the Slack ts), so a retry changes nothing more. */
  id: string;
  who: string;
  day: string;
  slot: Slot;
  name: string;
  nutrition: Nutrition;
  /** The library meal it was, when hermes recognised one. */
  mealId: string | null;
  /** Also save it to the library under this id (a photo of something new worth keeping). */
  saveAs: string | null;
}

/** hermes' report of something eaten. `day`/`slot` default from `at` (Tokyo). */
export function parseAte(body: unknown, at: number): AteInput | string {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return 'expected {who, name, nutrition, day?, slot?, mealId?, id?, saveAs?}';
  if (typeof b.who !== 'string' || !WHO.test(b.who)) return 'who must be a household id';
  const name = text(b.name, 80);
  if (!name) return 'name is required (at most 80 characters)';
  const nutrition = parseNutrition(b.nutrition);
  if (typeof nutrition === 'string') return nutrition;
  const day = b.day ?? new Date(at + 9 * 3_600_000).toISOString().slice(0, 10);
  if (!isDay(day)) return 'day must be YYYY-MM-DD';
  const slot = b.slot ?? slotAt(at);
  if (!isSlot(slot)) return `slot must be one of ${SLOTS.join(', ')}`;
  if (b.mealId != null && typeof b.mealId !== 'string') return 'mealId must be a string';
  if (b.id != null && (typeof b.id !== 'string' || !ID.test(b.id))) return 'id must match ' + ID;
  if (b.saveAs != null && (typeof b.saveAs !== 'string' || !ID.test(b.saveAs))) return 'saveAs must match ' + ID;
  return {
    id: (b.id as string | undefined) ?? '', who: b.who, day, slot, name, nutrition,
    mealId: (b.mealId as string | null | undefined) ?? null, saveAs: (b.saveAs as string | null | undefined) ?? null,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export interface AteResult {
  /** `as-planned`: the plan already had it. `replaced`: the plan now has it instead of `was`. `added`: nothing was planned. */
  change: 'as-planned' | 'replaced' | 'added';
  mealId: string;
  /** The names of what the plan had for that person in that slot before. */
  was: string[];
}

/**
 * Someone ate something (a food photo): the plan is the log, so make the plan
 * say so. If it was one of their planned items, nothing changes. Otherwise
 * their items in that slot are replaced by what they ate (others
 * sharing a replaced meal keep it). What they ate is a library meal: the one
 * hermes named, a planned one with the same name, `saveAs`, or else a one-off
 * kept out of the picker (`oneOff`), id `ate-<id>`, so a retried photo reuses it.
 */
export function ate(m: MealsState, a: AteInput, at: number): { meals: MealsState | null; result: AteResult } | string {
  const items = m.days[a.day]?.[a.slot] ?? [];
  const mine = items.filter((it) => it.who.includes(a.who) && m.library[it.mealId]);
  const was = mine.map((it) => m.library[it.mealId].name);
  let next = m;
  let mealId = a.mealId && m.library[a.mealId] ? a.mealId : mine.find((it) => norm(m.library[it.mealId].name) === norm(a.name))?.mealId ?? null;
  if (!mealId && a.saveAs) {
    const saved = upsertMeal(m, a.saveAs, { name: a.name, nutrition: a.nutrition, slot: a.slot }, at, 'photo');
    if (typeof saved === 'string') return saved;
    if (saved) next = saved;
    mealId = a.saveAs;
  }
  if (!mealId) {
    const key = (a.id || `${a.day}-${a.slot}-${a.who}-${norm(a.name)}`).replace(/[^A-Za-z0-9_-]+/g, '-');
    mealId = ('ate-' + key).slice(0, 64);
    if (!next.library[mealId]) {
      next = { ...next, library: { ...next.library, [mealId]: { ...newMeal(mealId, { name: a.name, nutrition: a.nutrition, slot: a.slot }, 'photo', at), oneOff: true } } };
    }
  }
  // One of their planned items: the plan was right (the rest of the slot stays too).
  if (mine.some((it) => it.mealId === mealId)) {
    return { meals: next === m ? null : next, result: { change: 'as-planned', mealId, was } };
  }
  const kept = items
    .map((it) => (it.mealId === mealId || !it.who.includes(a.who) ? it : { ...it, who: it.who.filter((w) => w !== a.who) }))
    .filter((it) => it.who.length);
  const shared = kept.findIndex((it) => it.mealId === mealId);
  const after = shared >= 0
    ? kept.map((it, i) => (i === shared && !it.who.includes(a.who) ? { ...it, who: [...it.who, a.who] } : it))
    : [...kept, { mealId, who: [a.who] }];
  if (after.length > MAX_ITEMS) return `at most ${MAX_ITEMS} items in a slot`;
  const set = setSlot(next, a.day, a.slot, after);
  if (typeof set === 'string') return set;
  return { meals: set ?? (next === m ? null : next), result: { change: mine.length ? 'replaced' : 'added', mealId, was } };
}

/** Midnight housekeeping: old weeks, old logs, and suggestions or requests for weeks that are over. */
export function pruneMeals(m: MealsState, today: string): MealsState | null {
  const keepFrom = addDays(mondayOf(today), -7 * KEEP_WEEKS);
  const thisWeek = mondayOf(today);
  const days = Object.fromEntries(Object.entries(m.days).filter(([d]) => d >= keepFrom));
  const suggestion = m.suggestion && m.suggestion.week >= thisWeek ? m.suggestion : null;
  const request = m.request && m.request.week >= thisWeek ? m.request : null;
  if (Object.keys(days).length === Object.keys(m.days).length && suggestion === m.suggestion && request === m.request) return null;
  return { ...m, days, suggestion, request };
}

// ---- the view -------------------------------------------------------------------

/** A person's day: what the plan gives them, and the snack calories set aside on top (snackFor). */
export interface PersonDay { planned: Nutrition; snack: number }

export interface MealsView {
  /** Not archived; standards first, then by name. */
  library: Meal[];
  /** Last week through next week (what the board can show), keyed by date. */
  days: Record<string, DayPlan>;
  targets: Record<string, Target & { grams: { protein: number; fat: number; carbs: number } }>;
  /** Per day in that range, per person who has a target or eats something: what the plan gives them. */
  totals: Record<string, Record<string, PersonDay>>;
  suggestion: Suggestion | null;
  request: Request | null;
  settings: Settings;
  /** The Start screen's taps: id → what Eva is told. */
  asks: Record<string, string>;
  /** The plan's weeks: last, this and next (Mondays). */
  weeks: string[];
  /** Meals used most in the last few weeks, most first: the picker's "recent" order. */
  recent: string[];
}

export function mealsView(m: MealsState, today: string): MealsView {
  const thisWeek = mondayOf(today);
  const weeks = [addDays(thisWeek, -7), thisWeek, addDays(thisWeek, 7)];
  const from = weeks[0], to = addDays(weeks[2], 6);
  const days = Object.fromEntries(Object.entries(m.days).filter(([d]) => d >= from && d <= to));
  const totals: MealsView['totals'] = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const people = new Set(Object.keys(m.targets));
    for (const items of Object.values(m.days[d] ?? {})) for (const it of items ?? []) for (const w of it.who) people.add(w);
    if (!people.size) continue;
    totals[d] = Object.fromEntries([...people].map((w) => [w, { planned: plannedFor(m, d, w), snack: snackFor(m, d, w) }]));
  }
  const uses = new Map<string, number>();
  for (const [d, dp] of Object.entries(m.days)) {
    if (d < addDays(thisWeek, -7 * 4)) continue;
    for (const items of Object.values(dp)) for (const it of items ?? []) uses.set(it.mealId, (uses.get(it.mealId) ?? 0) + 1);
  }
  const library = Object.values(m.library).filter((x) => !x.archived && !x.oneOff)
    .sort((a, b) => Number(b.standard) - Number(a.standard) || a.name.localeCompare(b.name));
  const recent = [...uses.entries()].filter(([id]) => m.library[id] && !m.library[id].archived && !m.library[id].oneOff)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
  // Archived meals a shown plan still names: the board needs their names.
  const named = new Set(Object.values(days).flatMap((dp) => Object.values(dp).flatMap((items) => (items ?? []).map((it) => it.mealId))));
  for (const id of named) if (m.library[id]?.archived || m.library[id]?.oneOff) library.push(m.library[id]);
  const targets = Object.fromEntries(Object.entries(m.targets).map(([w, t]) => [w, { ...t, grams: targetGrams(t) }]));
  return { library, days, targets, totals, suggestion: m.suggestion, request: m.request, settings: m.settings, asks: { ...ASKS }, weeks, recent };
}

// ---- persistence ---------------------------------------------------------------

/** Parses saved meals, dropping anything malformed. */
export function reviveMeals(raw: unknown): MealsState {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return emptyMeals();
  const library: Record<string, Meal> = {};
  for (const [id, v] of Object.entries((r.library as Record<string, unknown>) ?? {})) {
    const x = v as Meal | null;
    if (!x || x.id !== id || typeof x.name !== 'string' || typeof parseNutrition(x.nutrition) === 'string') continue;
    library[id] = {
      id, name: x.name, icon: typeof x.icon === 'string' ? x.icon : null, slot: isSlot(x.slot) ? x.slot : null,
      nutrition: x.nutrition, ingredients: Array.isArray(x.ingredients) ? x.ingredients : [], standard: x.standard === true,
      source: x.source === 'photo' || x.source === 'suggestion' || x.source === 'board' ? x.source : 'eva', note: typeof x.note === 'string' ? x.note : null,
      estimating: x.estimating === true,
      portion: typeof x.portion === 'string' ? x.portion : null,
      recipeUrl: typeof x.recipeUrl === 'string' && URL_RE.test(x.recipeUrl) ? x.recipeUrl : null,
      image: typeof x.image === 'string' && URL_RE.test(x.image) ? x.image : null,
      imageFile: typeof x.imageFile === 'string' && /^[a-f0-9]{16}\.(jpg|png|webp|gif)$/.test(x.imageFile) ? x.imageFile : null,
      archived: x.archived === true, oneOff: x.oneOff === true, createdAt: Number(x.createdAt) || 0, updatedAt: Number(x.updatedAt) || 0,
    };
  }
  const days: Record<string, DayPlan> = {};
  for (const [d, v] of Object.entries((r.days as Record<string, unknown>) ?? {})) {
    if (!isDay(d) || !v || typeof v !== 'object') continue;
    const dp: DayPlan = {};
    for (const slot of SLOTS) {
      const items = parseItems((v as DayPlan)[slot] ?? [], (id) => !!library[id]);
      if (typeof items !== 'string' && items.length) dp[slot] = items;
    }
    if (Object.keys(dp).length) days[d] = dp;
  }
  const targets: Record<string, Target> = {};
  for (const [w, v] of Object.entries((r.targets as Record<string, unknown>) ?? {})) {
    const t = parseTarget(v);
    if (WHO.test(w) && typeof t !== 'string') targets[w] = t;
  }
  const s = r.suggestion as Partial<Suggestion> | null;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []);
  const suggestion: Suggestion | null = s && typeof s === 'object' && typeof s.week === 'string' && isMonday(s.week) && s.days && Array.isArray(s.meals)
    ? {
      week: s.week, days: s.days, meals: s.meals, note: s.note ?? null, at: Number(s.at) || 0,
      alts: s.alts && typeof s.alts === 'object' ? s.alts : {}, pins: strs(s.pins), edited: strs(s.edited),
      asking: s.asking && typeof s.asking === 'object' ? s.asking : {},
      asked: {
        start: (STARTS as readonly unknown[]).includes(s.asked?.start) ? s.asked!.start : 'fresh',
        asks: strs(s.asked?.asks).filter((a): a is Ask => a in ASKS),
      },
    }
    : null;
  const q = r.request as Partial<Request> | null;
  const request: Request | null = q && typeof q === 'object' && typeof q.week === 'string' && isMonday(q.week)
    ? {
      week: q.week, at: Number(q.at) || 0, start: (STARTS as readonly unknown[]).includes(q.start) ? q.start as Start : 'fresh',
      asks: strs(q.asks).filter((a): a is Ask => a in ASKS), keep: strs(q.keep),
    }
    : null;
  const st = r.settings == null ? null : parseSettings(r.settings);
  const settings = st && typeof st !== 'string' ? st : structuredClone(DEFAULT_SETTINGS);
  return { library, days, targets, suggestion, request, settings };
}

// ---- pictures ----------------------------------------------------------------------
//
// hermes gives a dish's picture as a URL on a recipe site. The board never
// hotlinks it (Silk on the wall, sites that block it): index.ts downloads each
// once and records the cached file here.

/** Pictures still to fetch: in the library or the suggested week, with no cached copy. */
export function imagesWanted(m: MealsState): string[] {
  const all = [...Object.values(m.library).filter((x) => !x.archived && !x.oneOff), ...(m.suggestion?.meals ?? [])];
  return [...new Set(all.filter((x) => x.image && !x.imageFile).map((x) => x.image as string))];
}

/** A picture arrived: every meal showing it gets the cached file. */
export function setImageFile(m: MealsState, url: string, file: string): Result {
  let changed = false;
  const fix = (x: Meal) => (x.image === url && x.imageFile !== file ? ((changed = true), { ...x, imageFile: file }) : x);
  const library = Object.fromEntries(Object.entries(m.library).map(([id, x]) => [id, fix(x)]));
  const suggestion = m.suggestion ? { ...m.suggestion, meals: m.suggestion.meals.map(fix) } : null;
  return changed ? { ...m, library, suggestion } : null;
}

/** What hermes still owes a meal: anything the family cooks or eats from. Empty when complete. */
export function missingDetails(x: Meal): string[] {
  if (x.oneOff) return x.estimating ? ['nutrition'] : [];
  return [
    x.estimating ? 'nutrition' : '',
    !x.ingredients.length || x.ingredients.some((g) => g.grams == null) ? 'ingredients' : '',
    !x.portion ? 'portion' : '',
    !x.image ? 'picture' : '',
  ].filter(Boolean);
}
