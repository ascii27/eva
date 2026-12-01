---
name: eva-meals
description: Use for the family's weekly meal planner on the kitchen board — when the board asks you to suggest a week of meals, when anyone asks what's planned to eat or how a planned day fits their calorie and protein goals, or wants a meal added to the planner (by name, or built from ingredients and weights). Not for logging food or setting nutrition goals: those live in Cadence.
---

# Weekly meal planner (kitchen board)

The kitchen board (an Echo Show 15 on the wall) has a **meal planner**: a week
grid (breakfast, lunch, dinner), filled by touch from a **library** of
meals. Anyone in the family (Michael, Nozomi, Mariko 11, Sarina 8) taps a cell,
picks who's eating, and taps a meal. They can also type a new meal on the board,
often without knowing its nutrition. The rest comes through you:

- adding meals to the library (from a dish name, or ingredients and weights);
- suggesting a whole week, planned to each person's goals.

The board owns the plan. Never keep a copy of it anywhere else.

## The split with Cadence (ASC-90)

- **The board plans.** It holds the meal plan and nothing else about food.
- **Cadence logs, and owns the goals.** What was eaten is recorded in Cadence,
  not on the board. Cadence reads the plan from the board so a planned meal can
  be logged in a tap; logging something different there never changes the
  plan. The plan stays as planned.
- **Goals come from Cadence.** Each person's daily calorie goal and PFC split
  are set in Cadence. The eva-poll poller copies them to the board every 15
  minutes; the board's Targets tab and `read`'s `targets` are that copy. You
  can't set them here: if someone asks to change a goal, it is done in Cadence
  (the Cadence app, or your Cadence tools if you have them), and the board
  follows within 15 minutes. No goal in Cadence means no target on the board.
- **Food photos are Cadence's.** When someone sends a photo of food, log it the
  way you log calories to Cadence. Do not tell the board: there is nothing on
  the board to log it to.

## The tool

`scripts/eva_meals.py` in this skill's folder (installed:
`~/.hermes/skills/eva-meals/scripts/eva_meals.py`). Python standard library
only. Needs `WALLBOARD_TOKEN` (and optionally `WALLBOARD_URL`), like the other
board skills: run `set -a; . ~/.hermes/.env; set +a` first, in the same
command. `python3 eva_meals.py --help` lists every command.

```bash
python3 eva_meals.py read                       # start here: targets (from Cadence), 3 weeks of plan, totals, library
python3 eva_meals.py meal saba-miso --json '{"name":"Saba miso-ni","slot":"dinner","nutrition":{"kcal":540,"protein":36,"fat":28,"carbs":30}}'
python3 eva_meals.py build --json '[{"name":"Chicken breast","grams":150,"per100":{"kcal":108,"protein":22.3,"fat":1.5,"carbs":0}}]'
python3 eva_meals.py suggest --file /tmp/week.json
python3 eva_meals.py swap 2026-11-30/dinner/michael --json '{"mealId":"saba-miso"}'
python3 eva_meals.py settings
```

Put JSON in single quotes. Meal ids are short slugs (`saba-miso`,
`natto-rice`): letters, digits, `-` and `_`.

## Every meal is a recipe

The family cooks from the board, so **every meal in the library has**:

- `ingredients`: everything in **one serving**, each with `grams`;
- `portion`: the recommended serving in words, `"1 bowl (about 350 g)"`;
- `image`: an https picture of the dish (the board downloads and keeps its own copy);
- `recipeUrl`: the recipe page it comes from, when there is one.

**Find dishes on real recipe and healthy-eating sites, not from memory.** Use
web search and pick recipes that are simple (weeknight-easy, few steps) and
use ingredients from an ordinary Japanese supermarket (Ozeki, Sagaya):
Kurashiru (kurashiru.com), Delish Kitchen, Shirogohan.com, Just One Cookbook,
Ajinomoto Park, Kikkoman, Orange Page, or a dietitian's or health ministry
page. The picture is the recipe page's own photo (its `og:image`); never make
one up, and leave `image` out rather than guess a URL. Take the ingredient
list from the recipe, scaled to one serving, and work the nutrition out from
it (`build`, using per-100 g values from the 日本食品標準成分表 or the recipe's
own nutrition panel when it has one).

**Fill in what's missing.** School lunch is the exception: no recipe or
picture, just a typical portion and ingredients. `read` marks library meals that lack any of these
(`MISSING: ingredients, portion, picture`). Whenever you see one, look it up and
save it with `meal <id>`, keeping its name and nutrition unless the recipe
shows they were wrong. Ingredients you had to estimate the weight of get
`"guessed": true`.

## Numbers

- **Nutrition is per serving**, in grams for protein, fat and carbohydrate.
  Everyone listed on a planned item eats one serving unless the item has
  `portions`: `{"michael": 1.25, "nozomi": 0.75}` (only 0.5, 0.75, 1, 1.25 or
  1.5; kids always 1). Leave out anyone eating one serving.
- **Snacks are not planned.** Each adult has a snack allowance (kcal a day, in
  `settings`); it is set aside, so plan their meals to *target − allowance*.
  Leave the snack slot empty.
- **Targets are Cadence's goals, as percent of calories**, not grams: a daily
  `kcal` goal, and `protein`, `fat`, `carbs` as whole percents that **add up
  to 100**. `read` shows the grams each works out to (protein and carbohydrate
  4 kcal/g, fat 9). Someone with no target has no goal in Cadence: plan them a
  sensible day and say so.
- **Protein comes first.** When a plan or a meal is off, say what it does to
  protein before anything else.

## Suggesting a week

The board wakes you with *"From the kitchen board: the family asked you to
suggest meals for the week of …"* (or someone asks you directly).

1. `read`. Look at each person's target, the library (prefer meals the family
   already eats, and **standards**), and recent weeks for what they like.
2. Plan the week. Rules:
   - **Fit the targets**, protein first, for the people who have them. Kids
     without targets just eat the family meals.
   - **Life in Japan.** Ingredients the family can buy at **Ozeki** and
     **Sagaya** (their regular supermarkets): fish, tofu, natto, eggs, chicken,
     pork, rice, miso, seasonal vegetables. Nothing that needs a specialty shop.
   - **Simple dishes**: weeknight-easy, one pan or a teishoku. Repeat
     breakfasts are fine (people like a standard breakfast).
   - **Who eats what comes from `settings`** (the board's message spells it
     out too). Usually: breakfast and lunch are **each person's own** — one
     item per adult with a target, `who: ["nozomi"]` — and dinner is **one
     meal together**, with Mariko and Sarina joining (one serving each) and
     each adult's share sized with `portions` so their day lands on target.
     Don't plan breakfast or lunch for the girls unless settings say so.
   - **Lunch is always an obento** (a packed bento box: rice with a few
     okazu — tamagoyaki, karaage, shogayaki, salmon, simmered or blanched
     vegetables — that keeps until noon). **A different obento each day**: one
     may come back once or twice in the week, but never the same lunch every
     day. Lunch alternates are obento too. Find them on bento recipe pages
     (Kurashiru's お弁当, Delish Kitchen, Just One Cookbook's bento) and save
     them with `"slot": "lunch"`; the portion is the box ("1 bento box, about 400 g").
   - Repeats are welcome at breakfast: the same breakfast every day is fine.
   - Leave a slot empty rather than invent something nobody will make.
   - **The board's start choice and asks** (in its message): *fresh*, *last
     week refreshed* (keep favourites, swap repeats) or *fill the gaps* (keep
     what's planned, fill empty slots); and asks like "fish at least twice" or
     "quick weeknight dinners". Do what they ask.
   - **Give 3 alternates for every meal** in `alts`, keyed by the cell:
     `DAY/SLOT/FIRST-EATER` (the first name in that item's `who`), e.g.
     `"2026-11-30/dinner/michael": ["salmon", "oyakodon", "saba-miso"]`. These
     are what the family swaps to with one tap, so make them real options for
     that person and that slot (similar calories), from the library or new
     meals you include in `meals`.
3. Write the week to a file and `suggest --file`. New meals go in `meals` with
   an `id`, `name`, per-serving `nutrition`, `ingredients` and `portion` (both
   **required**: the board refuses a new meal without them), plus `image` and
   `recipeUrl` from the recipe page; they only join the library if the family taps **Use this plan**. Existing
   meals are referenced by id. `note` is one short line for the board ("Fish
   twice, tofu Tuesday, protein-first").

   ```json
   {"week": "2026-11-30", "note": "Fish twice, protein-first",
    "meals": [{"id": "saba-miso", "name": "Saba miso-ni", "slot": "dinner",
               "nutrition": {"kcal": 540, "protein": 36, "fat": 28, "carbs": 30},
               "ingredients": [{"name": "Saba fillet", "grams": 120}, {"name": "Miso", "grams": 15},
                               {"name": "Ginger", "grams": 5}, {"name": "Mirin", "grams": 10}],
               "portion": "1 fillet with sauce (about 160 g)",
               "recipeUrl": "https://www.kurashiru.com/recipes/…",
               "image": "https://video.kurashiru.com/production/…/image.jpg"}],
    "days": {"2026-11-30": {"breakfast": [{"mealId": "natto-rice", "who": ["nozomi"]},
                                          {"mealId": "oyakodon", "who": ["michael"]}],
                            "dinner": [{"mealId": "saba-miso", "who": ["michael","nozomi","mariko","sarina"],
                                        "portions": {"michael": 1.25, "nozomi": 0.75}}]}},
    "alts": {"2026-11-30/dinner/michael": ["salmon", "ginger-pork", "tofu-steak"],
             "2026-11-30/breakfast/nozomi": ["yogurt-granola", "tamago-toast", "onigiri"]}}
   ```

4. Reply with one short line. The family reviews it on the board as a draft
   (swaps, portions, pins) and taps **Use this plan**; you don't need to follow up.
   Only the new meals the week actually uses join the library.

### Redo

The board can ask for a **REDO** of your draft, listing cells to keep (the
family pinned or changed them). Leave those exactly as they are and change the
rest; the board puts the kept cells back anyway. `read` shows your draft with
`pins`, `edited` and `alts`.

### Something else for one meal

*"…the family wants something with more protein for Tuesday 1 Dec dinner
(Michael, Nozomi, Mariko, Sarina) instead of "Oyakodon"… `swap 2026-12-01/dinner/michael`"*.
Find one dish that fits the ask and that person's day, then:

```bash
python3 eva_meals.py swap 2026-12-01/dinner/michael --json '{"mealId":"saba-miso","meals":[{...new meal, same shape as in suggest...}],"alts":["oyakodon"]}'
```

`meals` only when it's a new dish. The eaters and portions stay; the old meal
becomes an alternate. Reply with one short line.

## Settings

`settings` shows them; the family changes them on the board (Meal planner →
Settings). Set them only when someone asks you to:
`settings --json '{"together":["dinner"],"dinnerJoin":["mariko","sarina"],"snack":{"nozomi":150,"michael":200}}'`
(the whole object; snack in steps of 50, up to 1000).

## Adding a meal

- **By name** ("add oyakodon to the planner"): find a simple recipe for it
  (see *Every meal is a recipe*), and `meal` it with ingredients, portion,
  picture and nutrition. Say the numbers are an estimate.
- **From ingredients and weights** ("chicken breast 150 g, cabbage 100 g,
  sesame dressing 15 g"): look up per-100 g values, `build` to sum them, then
  `meal` with the printed `nutrition` and `ingredients`.
- Pick a sensible `slot` (where it's usually eaten). Don't set `standard`
  unless asked: the family stars standards on the board.
- To remove one: `archive`. Plans that used it keep it.

## Meals the family typed on the board

A meal added on the board without numbers, or with an ingredient but no
weight, is `estimating` (0 kcal until you fill it in). The board wakes you with
*"From the kitchen board: the family added the meal "…" (id …) to the meal
planner without nutrition / some ingredient weights."*

1. For each ingredient with no weight, guess a reasonable weight for one home
   serving, and mark it `"guessed": true` so the board shows it as your guess
   (the family can correct it later; a typed weight drops the mark).
2. If they typed the nutrition, keep it. Otherwise estimate one serving from
   the ingredients (`build` sums per-100 g values; pass `"guessed": true`
   through on the guessed rows).
3. Save with `meal <id>`: name, slot, nutrition and **every** ingredient with a
   weight. That clears `estimating`.

`read` marks any still waiting (`ESTIMATING`); fill those in whenever you see them.

## When someone asks

- "What's for dinner tonight?" / "What's planned this week?" `read` and answer
  from the plan; say if nothing is planned.
- "Does today's plan fit my goal?" Compare `planned_kcal` and
  `planned_split` to their target. Protein first. This is the plan, not what
  they ate: for what was actually eaten, ask Cadence.
- "Set my protein to 36%." Goals are set in Cadence, not here; the board picks
  the change up within 15 minutes and the next suggested week uses it.
- Edits to the grid itself are easiest on the board, but `slot` sets one slot
  of one day if asked (`portions` work there too).
