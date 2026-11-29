---
name: eva-meals
description: Use for the family's weekly meal planner on the kitchen board — when the board asks you to suggest a week of meals, when anyone asks what's planned to eat or how a day fits their calorie and protein targets, when someone wants a nutrition target changed, a meal added to the planner (by name, or built from ingredients and weights), and whenever Michael sends a photo of his food to log calories, so it is checked against the plan.
---

# Weekly meal planner (kitchen board)

The kitchen board (an Echo Show 15 on the wall) has a **meal planner**: a week
grid (breakfast, lunch, dinner, snack), filled by touch from a **library** of
meals. Anyone in the family (Michael, Nozomi, Mariko 11, Sarina 8) taps a cell,
picks who's eating, and taps a meal. They can also type a new meal on the board,
often without knowing its nutrition. The rest comes through you:

- adding meals to the library (from a photo, a dish name, or ingredients and weights);
- suggesting a whole week;
- setting targets when someone asks you to (the board can also do it with −/+);
- logging what was actually eaten, against the plan.

The board owns the plan. Never keep a copy of it anywhere else.

## The tool

`scripts/eva_meals.py` in this skill's folder (installed:
`~/.hermes/skills/eva-meals/scripts/eva_meals.py`). Python standard library
only. Needs `WALLBOARD_TOKEN` (and optionally `WALLBOARD_URL`), like the other
board skills: run `set -a; . ~/.hermes/.env; set +a` first, in the same
command. `python3 eva_meals.py --help` lists every command.

```bash
python3 eva_meals.py read                       # start here: targets, 3 weeks of plan, totals, library
python3 eva_meals.py meal saba-miso --json '{"name":"Saba miso-ni","slot":"dinner","nutrition":{"kcal":540,"protein":36,"fat":28,"carbs":30}}'
python3 eva_meals.py build --json '[{"name":"Chicken breast","grams":150,"per100":{"kcal":108,"protein":22.3,"fat":1.5,"carbs":0}}]'
python3 eva_meals.py target michael --kcal 2200 --protein 36 --fat 28 --carbs 36
python3 eva_meals.py suggest --file /tmp/week.json
python3 eva_meals.py log --who michael --name 'Tonkotsu ramen' --kcal 900 --protein 35 --fat 40 --carbs 100
```

Put JSON in single quotes. Meal ids are short slugs (`saba-miso`,
`natto-rice`): letters, digits, `-` and `_`.

## Numbers

- **Nutrition is per serving**, in grams for protein, fat and carbohydrate.
  Everyone listed on a planned item eats one serving.
- **Targets are percent of calories**, not grams: a daily `kcal` goal, and
  `protein`, `fat`, `carbs` as whole percents that **add up to 100**. One
  family member aims for 36% protein. `read` shows the grams each works out to
  (protein and carbohydrate 4 kcal/g, fat 9).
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
   - Weekday lunch: the girls have **school lunch** (use the library's school
     lunch meal if there is one); Michael and Nozomi may differ. Use `who`.
   - Leave a slot empty rather than invent something nobody will make.
3. Write the week to a file and `suggest --file`. New meals go in `meals` with
   an `id`, `name` and per-serving `nutrition` (and `ingredients` when you know
   them); they only join the library if the family taps **Use it**. Existing
   meals are referenced by id. `note` is one short line for the board ("Fish
   twice, tofu Tuesday, protein-first").

   ```json
   {"week": "2026-11-30", "note": "Fish twice, protein-first",
    "meals": [{"id": "saba-miso", "name": "Saba miso-ni", "slot": "dinner",
               "nutrition": {"kcal": 540, "protein": 36, "fat": 28, "carbs": 30}}],
    "days": {"2026-11-30": {"breakfast": [{"mealId": "natto-rice", "who": ["mariko","sarina","nozomi","michael"]}],
                            "dinner": [{"mealId": "saba-miso", "who": ["mariko","sarina","nozomi","michael"]}]}}}
   ```

4. Reply with one short line. The family approves (**Use it**), previews, or
   dismisses it on the board; you don't need to follow up.

## Adding a meal

- **By name** ("add oyakodon to the planner"): estimate a normal home portion's
  nutrition and `meal` it. Say it's an estimate.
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

## Logging a food photo (plan vs actual)

Michael sends a photo of his food on Slack, and you already estimate and log
the calories. **Also log it here**, so it's checked against the plan:

1. Estimate as you do now (name, kcal, protein, fat, carbs).
2. `read` and look at today's plan for him in that slot. If the photo is the
   planned meal (or close), pass `--meal-id` with the planned meal's id.
3. `log --who michael …`. Day and slot default from the time (Tokyo:
   before 10:30 breakfast, before 15:00 lunch, before 17:00 snack, else
   dinner); pass `--slot` when the time misleads. Pass `--id` with something
   unique to the photo (the Slack message ts, as `slack-<ts>` with the dot
   replaced) so a retry isn't logged twice.
4. The answer says `match`:
   - `as-planned`: tell him it matches the plan.
   - `different`: name what was planned and what he ate instead, and what it
     does to his protein and calories for the day.
   - `unplanned`: nothing was planned for that slot; just log it.
5. Something new and worth keeping (a dish they'll eat again): add
   `--save-as <id>` and it joins the library, marked "From a photo".

Do this only for people who send photos (Michael for now). Never log a photo of
someone else without being asked.

## When someone asks

- "What's for dinner tonight?" / "What's planned this week?" `read` and answer
  from the plan; say if nothing is planned.
- "Am I on track today?" Compare `planned_kcal` and `planned_split` (and
  `eaten_kcal` when logged) to their target. Protein first.
- "Set my protein to 36%." Change protein, take the difference from carbs
  unless they say otherwise, keep the total at 100, then `target`.
- Edits to the grid itself are easiest on the board, but `slot` sets one slot
  of one day if asked.
