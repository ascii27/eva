# CLAUDE.md — Eva wallboard

Guidance for any Claude session working in `wallboard/`. Read `README.md` (how it runs) and `DESIGN.md` (what it should look like and why) first.

**Deploying:** merging does not reach the wall. The steps, when a change needs them, and how to confirm it landed are in the repo root `CLAUDE.md` under "Deploying the wall board".

## The rule: design first, then port
`web/` is a port of `design/*.dc.html`. Colours, sizes and spacing come from those files, copied exactly. Don't invent new values in `web/`. If something isn't specified there or in `DESIGN.md`, ask rather than guess. When the design changes, update `design/` and `DESIGN.md` together, then port.

## Which design files are current
| Use | File |
|---|---|
| Day calm view (06:00–21:00) | **"Morning paper v3 · halo"** — landscape photo: `design/PaperV3HaloLandscape.dc.html`; single portrait: `design/PaperV3Halo.dc.html` (same as `PaperPortraitSingle`) |
| Day active view | `design/ActivePaper.dc.html` |
| Day chore tap / undo states | `design/ChoreTapPaper.dc.html` |
| Day portrait photos | `design/PaperPortraitSingle.dc.html` (one portrait, left half) |
| Evening (21:00–bedtime) | `design/Main.dc.html` (dark; same icon strip and tap-to-celebrate tile as day, dark avatar colours), `design/Active.dc.html`, `design/ChoreTap.dc.html` |
| Night (22:00–06:00) | `design/Night.dc.html` |
| Calm right column through the day | `design/DayFlow.dc.html` (rules in "Calm view: right column changes through the day") |
| Countdown tile celebrations | `design/EventTiles.dc.html` |
| Eva bubble (character, placement, states) | `design/EvaCharacter`, `EvaOptA`, `EvaDayPortrait`, `EvaEvening`, `EvaNight`, `EvaActive`, `EvaStates` (`.dc.html`) |
| Weather card + icons | `design/WeatherIcons.dc.html` |
| Month calendar sheet (ASC-41) | `design/MonthCalendar.dc.html` (day month, day week, evening month) |
| Meal planner with Eva (ASC-71) | `design/MealPlannerEntry`, `MealPlannerStart`, `MealPlannerPlanning`, `MealPlannerReview`, `MealPlannerSettings`, `MealPlannerCalm` (`.dc.html`) |
| **Reference only — do not port** | `LightPaper` (v1, too bright on the Echo), `PaperV2Cards`, `PaperPortraitPair` (pairing dropped), `LightDay`, `LightPastel`, `LightPhoto` |

## Day theme ("Morning paper v2 · sand")
Lives in `web/styles.css` under `.stage[data-theme="day"]`. Values come from the `:root` block of `PaperV2Sand.dc.html`:
- Ground `#d6c7ae`; cards `#fffaf1` with a 1px `#c9b89c` edge and a stronger shadow (`--elevation-1` in the design file). Every card gets the edge, not just some.
- Ink `#1d1712`, muted `#4b4034`, faint `#5f5345`.
- Teal `#0b6760` always means "done". Amber `#934606` is only for pay.
- The memory photo sits under a **35% sand veil** (`rgba(214, 199, 174, 0.35)`). The clock and weather sit directly on the photo, with no card. Keeping the photo visible matters to the family, so never cover the left side with a card.
- **Text on the photo (v3 halo).** Applies to every photo layout: landscape and single portrait. Every piece of text that sits on the photo (date, clock, weather, "Tap anywhere" hint) gets a cream halo and dark ink:
  - `text-shadow: 0 0 2px #fffaf1, 0 0 6px #fffaf1, 0 0 22px rgba(255, 250, 241, 0.95)`
  - Clock and temperature: weight 400 (not 300), colour `--ink`.
  - Date: weight 700, colour `--ink` (not muted).
  - Weather word: weight 600. Weather detail line: weight 500, colour `--ink`.
  - The memories caption goes on a small solid `--surface-100` pill, not on the photo.
  - Text on cards and on plain sand gets no halo; it's only for text over photos.
  - Why: on the Echo, thin black text over a real photo (dark hair, faces, bright colours) was unreadable (2026-11-15).
  - Silk cost: the halo's blur repaints only when the text changes (once a minute for the clock), which is fine. Don't animate it.
- Avatars: Mariko `#e7defa` with text `#4a3480`, Sarina `#fbdde6` with text `#8c2a4f`.
- Why v2: v1 looked too bright and flat on the Echo Show 15 (washed-out photos, cards that didn't stand out).

## Calm view: right column changes through the day (2026-11-15)
Purpose: **who has what today, so the family can prepare.** Reference: `design/DayFlow.dc.html` (three moments at real size, 744 px wide; sample schedule).
- **No "Eva says" card** on the calm view: Eva now appears as the Eva bubble (see "Eva bubble"), on the photo, not in the right column.
- Nothing in the right column sits on the photo without a card: everything is on solid cards (`--surface-100`, 1px `--line` edge, `--elevation-1`). No halo here.

**1. "Next up" card (top, only when something starts within 60 min)**
- Glow card (`--glow-accent`). Eyebrow with the event's icon + label ("Leave for school", or "Next up"), and avatars (44 px) of who's involved on the right.
- Big countdown: number at 104 px teal + "min", then the title ("by 7:55", "Swim").
- **Bring** row: amber pills (`--warm-soft` bg, `--warm` text, icon + word) from the event's `bring` list. Hide the row if it's empty.
- This replaces the old leave-for-school card and fixes its bug: the countdown is always to a real event time, never relative to "now".
- If two events start within the hour, show the sooner one.

**2. "Today" card (always, until the switch below)**
- Calendar/clock icon + "TODAY" eyebrow.
- One row per person who has something, in fixed order: Mariko, Sarina, Nozomi, Michael. 56 px avatar, then their items as pills (56 px tall, icon + time + title, 26 px).
  - Upcoming: `--surface-200` fill, 2px `--line` border, ink text.
  - Next (the "Next up" event, or the next item for that person within the hour): solid teal, white text.
  - Done (end time passed): transparent, 2px dashed `--line` border, faint text, small check. Done items stay so the day's shape is visible.
  - Nothing scheduled: **leave that person out entirely** (no row, no "Free"). If nobody has anything, show one muted line: "Nothing scheduled".
  - More than 3 items for one person: show the next 2 + a "+N more" pill; the full list is in the active view.

**3. After dinner: Tomorrow (plus the evening "Next up")**
- Switch when every item today is done, or at 18:30, whichever comes first. Night mode takes over at bedtime as before.
- Evening "Next up" is usually Bedtime (see the space budget below).
- **Tomorrow · <weekday>** card: same per-person rows and pills as Today, for tomorrow. Footer row **Pack tonight** with amber pills (union of tomorrow's `bring` lists, deduplicated).

**Space budget — the right column must never run under the bottom strip** (seen on the Echo 2026-11-15: Bedtime + Tonight + Tomorrow overflowed)
- The calm stage is a fixed layout: top area above the strip, then the 168 px strip. Build it as a grid with the strip in its own row (`grid-template-rows: minmax(0, 1fr) 168px`) and give the right column `min-height: 0; overflow: hidden`, so content can only be trimmed, never overlap. At 1920×1080 the right column has ~740 px of height.
- **Weather card first, then at most 2 cards** in the right column: the "Next up" card (if any) + one list card (Today, or Tomorrow after the switch).
- **No separate "Tonight" card.** The evening is the "Next up" card (e.g. Bedtime) and Tomorrow. (Bath order used to ride in the Next-up card; removed in ASC-48.)
- **Compact list rules**, applied in this order until it fits:
  1. Merge people who share the same event (same title and time) into one row with overlapping avatars (e.g. Mariko + Sarina, 7:55 School).
  2. Max 2 pills per row + a "+N more" pill.
  3. If it still doesn't fit, drop rows from the bottom (latest first) and end with a "+N more" row. The active view always has everything.
- Test the worst case: `?time=20:21` with bedtime and a full tomorrow; nothing may touch the strip.

**Data (from Eva; absent vs empty rules apply)**
- `schedule` (today) and `tomorrow`: `[{ id, who: ["mariko", ...], start: "HH:MM", end?: "HH:MM", title, icon, bring?: [{ icon, label }] }]`. `end` defaults to `start` + 60 min for the done state.
- Icons: `web/icons.js` already has bag, bath, calendar, moon and others; add swim, music, tooth, car (pickup), work, tennis, umbrella, towel, recorder, clock in the same line style (24 grid, 1.9 stroke, round caps).
- Weather can add a bring item (umbrella when rain is forecast before the event ends).

## Calm view: big, icon-led signals (2026-11-15)
The calm view is read from 2–4 m, so it shows a few large signals, **icons first, words second**. Details live one tap away in the active view.
- Bottom strip is 168 px tall with three tiles (cards, no halo):
  - **Each girl:** an 84 px avatar with her name (22 px bold) under it, then **one 64 px circle per chore showing that chore's icon** (`web/icons.js`: bed, bag, table, shoes, laundry, plants).
    - Done: solid teal circle, white icon, small white check badge at the bottom-right.
    - To do: sand circle (`--surface-200`) with a 3 px `--line` ring and a dark icon.
    - All done: a 40 px teal star badge (with glow) on the avatar's top-right.
  - **Countdown:** a 96 px gift icon in a `--warm-soft` circle, the number at 88 px amber, "days · Grandma" at 22 px bold.
  - **Tap to celebrate:** the countdown tile is the one tile that does NOT open the active view. It sits above the tap-anywhere layer (z-index 3) and stops propagation. On tap, for 4 s:
    - The gift wiggles and its lid pops open.
    - ~16 confetti pieces (girls' colours, teal, amber, blue) burst up and fall out of the gift: one CSS keyframe using per-piece `--dx/--dy/--dx2/--dy2/--r` variables, 1.7 s.
    - The tile gets an amber ring; the icon circle shrinks 96 → 72 px so the text has room.
    - The text swaps to "Grandma comes / Sat 28 / 12 sleeps to go" (kids count sleeps) at 18 / 32 / 20 px. **All tile text must stay inside the tile**: single lines with ellipsis as a safety net; at rest the label goes on its own line under "days".
    - **The effect fills the whole screen**, not just the tile: a full-stage overlay (`pointer-events: none`, above everything) for ~4.8 s, on top of the small burst at the gift.
    - Then it returns (≈5 s). Tapping again restarts it.
    - With `prefers-reduced-motion`, the confetti and wiggle are skipped; the text swap stays.
    - Silk budget: transforms and opacity only, no blur, no canvas or JS animation loop. The confetti elements are removed after each burst.
    - **Per event kind** (reference: `design/EventTiles.dc.html`). Eva sets `kind` when she pushes a countdown; unknown kinds fall back to `holiday` (star).
      - `visit`: gift icon, amber; lid pops, confetti bursts from the gift and ~38 pieces rain down across the whole screen.
      - `birthday`: cake icon, the birthday girl's colour; candle flickers, ~14 pastel balloons rise from the bottom edge across the whole screen (3–4 s).
      - `winter` (was `holiday`): snowflake icon, blue; ~34 blue flakes drift down across the whole screen (3.5–4.5 s). Full kind list: "Countdown kinds" below.
      - Particle budget on Silk: ≤ 40 elements, transform + opacity only, removed when the effect ends.
      - Party text is always: what (e.g. "Sarina turns 9"), the day ("Sat 28"), "N sleeps to go".
      - Push shape: `countdowns: [{ id, label, date, kind, who?, headline? }]`. The calm tile rotates through them with the server's defaults (see "Household and behaviour"). `headline` is the party's first line ("Grandma comes"); without it the label is used.
- No counts, chore names or pay text on the calm view; those live in the active view.
- Every icon tile has an `aria-label` that says it in words (e.g. "Make bed: done").
- Rule of thumb: if it can't be read from across the kitchen, it belongs in the active view.

## Chore icons (2026-11-15)
Reference: `design/ChoreIcons.dc.html` (each icon large, plus to-do and done states at strip size). Same line style as the board. Add to `web/icons.js` with these keys; `PUT /api/eva/chores` uses them in `icon`.

| key | Chore | Drawing |
|---|---|---|
| `dishes` | Wash the dishes | bowl with soap bubbles |
| `clear-table` | Clear the table | plate lifting off a table, up arrow |
| `tub-clean` | Clean the bathtub | bathtub + sparkle (distinct from `bath`, the plain bathtub icon events can use) |
| `vacuum` | Vacuum | upright vacuum |
| `dust` | Dusting | feather duster |
| `garbage` | Take out the garbage | tied garbage bag |
| `windows` | Wash the windows | window + shine marks + sparkle |
| `living-room` | Tidy the living room | sofa + sparkle |
| `toilet` | Clean the toilet | toilet (side view) + sparkle |
| `bed`, `bag`, `table`, `shoes`, `laundry`, `plants` | existing | unchanged |

- Cleaning chores (`tub-clean`, `windows`, `living-room`, `toilet`) carry the same small sparkle (top-right) so they read as "clean this".
- Unknown chore icon: fall back to the generic `chores` icon rather than leaving the circle empty.

## Countdown kinds: icon, colour, celebration (2026-11-15)
Reference: `design/EventIcons.dc.html` (icon artwork, same line style: 24 grid, 1.9 stroke, round caps). Eva sends `kind` with each countdown; **unknown kinds fall back to `holiday`** (star, amber, confetti). The old `holiday` = snowflake mapping is replaced: the snowflake is now `winter` only.

| kind | Label | Icon | Colour | Tap effect |
|---|---|---|---|---|
| `holiday` | Holiday (default) | star | amber | Confetti rain |
| `visit` | Visit | gift | amber | Confetti rain |
| `birthday` | Birthday | cake | pink (or the birthday person's colour) | Balloons rise |
| `trip` | Trip | plane | blue | Confetti rain |
| `move` | Moving day | box | amber | Confetti rain |
| `anniversary` | Anniversary | heart | pink | Hearts rise |
| `recital` | Recital | music | violet | Notes rise |
| `sports` | Sports day | medal | amber | Confetti rain |
| `ceremony` | Graduation · entrance | cap | violet | Confetti rain |
| `school` | First / last day of school | bag | teal | Confetti rain |
| `new-year` | New Year (お正月) | sunrise | amber | Red + gold confetti; the year's zodiac seal rises (see "Holidays") |
| `setsubun` | Setsubun (節分) | oni | amber | Beans fall |
| `hinamatsuri` | Hinamatsuri (ひな祭り) | dolls | pink | Petals fall |
| `hanami` | Hanami (花見) | sakura | pink | Petals fall |
| `kodomo` | Children's Day (こどもの日) | carp | blue | Confetti rain |
| `tanabata` | Tanabata (七夕) | tanabata | violet | Stars fall |
| `obon` | Obon (お盆) | lantern | amber | Lanterns rise |
| `tsukimi` | Tsukimi (月見) | moon | violet | Stars fall |
| `valentine` | Valentine's Day | heart | pink | Hearts and arrows rise; Cupid's winged heart flies across |
| `easter` | Easter | egg | violet | Confetti rain |
| `parents-day` | Mother's / Father's Day | flower | pink | Hearts rise |
| `july4` | Fourth of July | firework | blue | Confetti rain |
| `halloween` | Halloween | pumpkin | amber | Ghosts and pumpkins rise; a big ghost floats across |
| `thanksgiving` | Thanksgiving | pie | amber | Leaves fall; a turkey struts across the bottom |
| `christmas` | Christmas | tree | green | Ornaments and stars fall; Santa's sleigh flies across the top |
| `summer` | Summer break | sun | amber | Confetti rain |
| `autumn` | Autumn | leaf | amber | Leaves fall |
| `winter` | Winter break | snow | blue | Snow falls |
| `spring` | Spring break | sakura | pink | Petals fall |

- Colours: amber = `--warm`/`--warm-soft`, blue = `--cool`/`--cool-soft`, teal = `--accent`/`--accent-soft`, pink `#8c2a4f` on `#fbdde6`, violet `#4a3480` on `#e7defa`, green `#2f6b3c` on `#dcebd9` (new; add as `--green`/`--green-soft`).
- Effects are three motions with different particles, all within the ≤ 40-element, transform + opacity budget:
  - **Rain/burst:** confetti (burst from the icon + rain across the screen).
  - **Rise:** balloons, hearts, music notes, lanterns (soft amber circles), from the bottom edge across the screen.
  - **Fall:** snow, leaves (amber/orange leaf shapes), petals (pink), stars (small violet/amber), beans (small brown dots).
- Add the new icons to `web/icons.js`; keep keys equal to the Icon column.

## Weather: top-right card (2026-11-16)
**Decided:** the full-width weather card at the top of the right column, as shown in `design/EvaOptA.dc.html`, with the compacted DayFlow cards below it. The side-by-side (weather next to "Next up") variant is not being pursued for now.
References: `design/WeatherIcons.dc.html` (icons, day + dark, example cards), `design/EvaOptA.dc.html` / `EvaDayPortrait` / `EvaEvening` (in place).
- **Weather leaves the photo.** Remove the haloed weather row under the clock; the left side is now date, clock, Eva's bubble.
- **New first item in the right column**: a solid card (same style as the other cards), 128 px tall, full column width:
  - A 100 px tinted circle with the condition icon (64 px).
  - Temperature now at 96 px (display font).
  - High ↑ and low ↓ at 38 px (amber up arrow, blue down arrow, numbers in ink).
  - One line, 24 px muted, of what's coming ("Sunny now · rain from 15:00", "Rain until 22:00", "Gusts up to 40 km/h").
- **Conditions → icon key → tint** (add to `web/icons.js`):
  - `sun` and `partly`: amber.
  - `cloudy` and `fog`: grey (`--surface-200` with `--ink-muted`).
  - `rain` and `snow`: blue.
  - `storm`: violet.
  - `wind` (breezy): teal.
  - `night` and `night-cloud`: violet. Use these instead of sun icons after sunset.
- Map Open-Meteo weather codes to these keys in `server/weather.ts` (clear 0 → sun/night, 1–2 → partly/night-cloud, 3 → cloudy, 45/48 → fog, 51–67 and 80–82 → rain, 71–77 and 85–86 → snow, 95–99 → storm). Use `wind` when gusts ≥ 35 km/h and nothing wetter is happening.
- **Space budget update.** The right column is now: weather (128) + "Next up" + Today/Tomorrow, still ≤ ~740 px and never under the strip. To make it fit, the DayFlow cards are compacted:
  - Next-up countdown at 80 px (was 104); card padding 20 × 28.
  - Today/Tomorrow rows: 48 px avatars, 48 px pills, 24 px text, row gap 10.
  - Check: busiest morning (weather + leave-for-school + 4 people) and busiest evening (weather + bedtime + tomorrow with pack row) both fit. If not, the existing trim rules apply.
- The active view keeps its hourly strip in the header (unchanged).

**Tap to rotate (ASC-27) — approved 2026-11-24.** Seen on the Echo and approved as built. There is no `design/*.dc.html` for these faces, so the values below are the spec: change this section first, then port, as for any design file.
- Tapping the weather card rotates its face **now → hourly → daily → now**. It does not open the active view (its own `data-action`, like the countdown tile). A rotated card goes back to now after **3 minutes** (`WX_BACK_MS`); each tap restarts that clock. Policy is pure in `web/wxface.js` (tested); `rotateWeather()` in app.js owns the timer.
- Every face is the same 128 px card, so the space budget doesn't change. Hourly and daily are five equal slots: label 22 px 600 muted, condition icon 44 px in its tint colour (no disc), then numbers at 32 px display 500.
  - **Hourly:** the panel's `hourly` (every 3 h from the next whole hour, the same list as the active view's header). Time, icon, temperature.
  - **Daily:** the panel's `daily`, the five days after today (today's high/low is already on the now face). Weekday, day-sky icon, high in ink then low in muted.
- A face with no data (an older panel) is skipped, never shown empty. The new face fades in with the strip's `sd-fade-in`.

## Eva bubble (2026-11-16) — chosen: option A
References: `design/EvaCharacter.dc.html` (character, 3 expressions, light + dark), `design/EvaOptA.dc.html` (day, landscape), `design/EvaDayPortrait.dc.html` (day, single portrait), `design/EvaEvening.dc.html` (evening), `design/EvaNight.dc.html` (night), `design/EvaActive.dc.html` (active view), `design/EvaStates.dc.html` (states + motion). `EvaOptB` / `EvaOptC` are rejected options: reference only.

**Character**
- Port the SVG from `EvaCharacter.dc.html` exactly (one component, props: `expr`, `theme`, `size`, `peek`). Shell: cream `#fffaf1` / edge `#c9b89c` by day; `#2a303b` / `#46505f` in evening and night. Face screen `#0b0e12`.
- Eyes: mint `#7cf2c4`, desk proportions scaled ×0.16 (16.6 × 21.1, radius 1.5, gap 48 in a 140 × 84 screen). The glow is two translucent larger rects (32% and 14%): **no blur filters**.
- Expressions: `happy` (default), `excited` (^ ^ eyes, open mouth, three sparkles), `sleepy` (closed eyes, "o" mouth, z z, dimmed mint; night only).

**Placement (calm view, day and evening)**
- Eva peeks up from behind the bottom strip at the photo's lower-left: absolutely positioned at `left: 112px; bottom: 188px`, 170 px wide, `peek` (no body), **stacked below the strip tiles and above the photo**, so the strip hides her chin. Eyes and mouth must stay visible above the strip.
- The bubble sits at the bottom of the left column, `padding-left: 186px`, max width 640, tail pointing down-left at Eva. It is the only solid shape allowed on the photo, and it lives in the lower part of the photo (away from faces).
- The memories caption moves to a small pill at the top-left of the stage (`left: 104px; top: 28px`).
- The right column and its space budget are unchanged.
- **Night:** sleepy Eva, no bubble, about 38% opacity, under the clock block; she drifts with it.
- **Active view:** the "Eva says" card is replaced by the bubble (tail down) with a 104 px peeking Eva under it, same message.

**Bubble**
- Day: `#fffaf1`, 1px `#c9b89c`, soft shadow. Evening: `#151a22`, 1px `#2c3544`, light ink. Radius 28, padding 18 × 26.
- Main line 28/36 px weight 600, max 2 lines then ellipsis (~90 chars). Optional second line 22/30 muted, 1 line (~60 chars).
- No emoji: strip them from Eva's text (later: map to board icons).
- Nothing to say: no bubble and no placeholder; Eva still peeks, happy.

**Alive (motion), all one-shot CSS, transforms and opacity only**
- **Blinking:** a single blink (eyes `scaleY` 1 → 0.12 → 1, 260 ms) at random intervals of 6–20 s while awake. Occasionally (≈1 in 5) a double blink. Never while asleep.
- **New message arrives:**
  1. The old bubble fades out (150 ms).
  2. Eva reacts: she switches to `excited` for ~1.2 s (sparkles appear), with a tiny hop (translateY −6 px and back, 300 ms).
  3. The new bubble pops in from the tail corner (scale 0.6 → 1 with a small overshoot, 450 ms).
  4. She blinks once, then settles into the message's `mood` (`happy` or `excited`).
- **Mood follows context:** `excited` when the message is about an upcoming event or the countdown celebration is playing (she cheers along); `happy` otherwise; `sleepy` at night. When the countdown tile is tapped, Eva goes `excited` for the celebration and then returns.
- **Idle:** nothing else moves (no bobbing, no looping glow). Respect `prefers-reduced-motion`: no hop or pop, keep the expression change.

**Data (from Eva)**
- Panel `eva`: `{ "text": "...", "sub": "...", "mood": "happy" | "excited", "at": ISO time }`. Eva pushes a few times a day. Absent panel = nothing to say (no bubble). The old `note` panel maps to this for now.

## What's on in Tokyo (ASC-35, 2026-11-23) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the existing tokens (no `design/*.dc.html` yet); reviewed only as screenshots. Once approved, capture it as a design file, or ask before changing its values. Data and plans: README "tokyo-events"; words and day choices: `web/events.js` (pure, tested).

**"This weekend" card** (active view, last in the right column)
- A normal card (`.card`), padding 22 × 26. Heading row is a button: eyebrow "THIS WEEKEND" (or "COMING UP IN TOKYO" when nothing is on this weekend) on the left, "See all N ›" 18 px 600 muted on the right → browse sheet.
- Rows: 96 × 72 photo (radius 14), title 20/25 600 (2 lines), meta 17/22 muted: weekend days · km · price ("Sat & Sun · 8 km · ¥800–1,500"). Planned events come first, with a 26 px teal check badge on the photo and the meta in teal 600 ("On the calendar · Sat 28").
- **Space:** the card takes the height left under the other cards (`flex: 1 1 0`, overflow hidden) and hides rows that don't fit. If not even one fits, the **Countdowns card gives way** (the calm tile rotates through the same countdowns); if one still doesn't fit, the card goes. It never shows a heading with no rows. Re-measured after Eva's bubble renders (it takes its height last).
- No card when the panel is absent (no dummy content).

**Detail sheet** (tap a row or a tile)
- Full-stage backdrop `rgba(29,23,18,.45)`; centred card 1600 × 920, radius 28, the card edge and shadow. Close: 72 px round button top-right; tapping the backdrop also closes. From browse, a "‹ All events" pill goes back.
- Left: the photo, 640 px wide, cover. Right (padding 40 × 48): eyebrow "<locality> · TOKYO CHEAPO"; title 44/52 display 600 (2 lines); facts at 26/34 with 30 px muted icons — calendar (date range, "Until Sun 13 Dec" once running), clock (hours; "… each day" for multi-day), pin (venue · area · "N km from home"), yen (price, "Free", or **"Price not listed"** in muted: never claim free); then the post's opening paragraph or the page summary, whichever is longer, 22/32 muted, 4 lines.
- Bottom, above a rule: **"WHICH DAY?"** chips (64 px, `--surface-200` + 2 px `--line`; chosen = solid teal) when the event runs more than one day: every day if ≤ 6, else the weekend days in the next five weeks. Default chip: this Saturday, else Sunday, else the first. Then the primary button **"+ Ask Eva to add it"** (80 px, teal, white) and "to the family calendar".
- States (from `server.plans`): asking → "Asking Eva to add it · Sat 28 Nov" + "Eva updates the family calendar in a few minutes." + "Never mind"; added → teal check "On the family calendar · Sat 28 Nov" + neutral "× Take it off"; removing → "Asking Eva to take it off"; failed → Eva's note in faint text and "Try again". A tap answers with a toast ("Asked Eva to add …").

**Browse sheet** ("See all")
- Same card. "What's on in Tokyo" 44 px display + "N events · from Tokyo Cheapo". 4 × 2 tiles a page: photo 200 px tall (radius 18), title 22/28 600 (2 lines), meta 18/24 (dates · km, or the plan's state). Paged with "‹ Back" / "Page 1 of 3" / "More ›" pill buttons — **single taps, no swiping or scrolling**.
- Sheets close when the board returns to its resting view.

## Week in review (ASC-36, 2026-11-25) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the existing tokens, like "What's on in Tokyo" (no `design/*.dc.html` yet). Once approved, capture it as a design file, or ask before changing its values. Numbers: `server/week.ts` (pure, tested), sent as `week` in every state. Words, timing and who gets cheered: `web/week.js` (pure, tested).
- **When:** all of Sunday (until night mode). `?week=1` shows it any day; `?week=demo` uses sample numbers.
- **Calm view:** the "This week" card takes the list card's place (Today/Tomorrow) in the right column; weather and Next up stay. Today's rows are still in the active view. **Active view:** the same card first in the right column; Countdowns gives way if it doesn't fit.
- **Card:** `.rc-card`; eyebrow star + "THIS WEEK", date range right (20 px 600 muted). One row per girl: 56 px avatar, name 24 px 700 + level word 24 px 600 muted, a 14 px bar (`--surface-200` track, teal fill), meta 20 px muted ("12 of 14 done · 2 left today"), and a 64 px hanamaru stamp (teal with a check when done, a ring when not; "はなまる" 15 px under it). Rows only for people with chores due that week, girls only.
- **Not all or nothing:** words per level — perfect "Perfect week!", ≥75% "Great week", ≥40% "Good week", any "Off to a start", none "Fresh start Monday". Never a red or a cross; what's still open today reads as "N left today".
- **Something special for a perfect week:** the row turns `--accent-soft` with a teal star on the avatar and the word in teal; a whole-screen confetti party (the countdown tile's, Eva excited) plays once per girl per week, remembered in this browser, including for a late Sunday finish. Tapping the card replays it. Both girls perfect: the card glows (`--glow-accent`) with "Everyone, every chore. Amazing week!".
- **Counting:** Monday–Sunday in Tokyo, today included. Due = the schedule's occurrences in the week; done = uncancelled ticks in the week, capped at due; an overdue chore with nothing due this week that still got ticked counts as done. Hanamaru homework is a Notion chore found by title (hanamaru / はなまる / 花丸) or icon `hanamaru`.
- **Eva comments:** hermes' `eva-board-bubble` skill reads `week` and says something about it on Sunday (praise what went well, invite what's open, never single anyone out).

## Holidays (ASC-40, 2026-11-26) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the board's particle palette (celebrate.js) and tokens, like "What's on in Tokyo" (no `design/*.dc.html` yet). Once approved, capture it as a design file, or ask before changing its values. Dates, zodiac and all the artwork: `web/holiday.js` (pure, tested).
- **The big five:** New Year (1 Jan), Valentine's Day (14 Feb, now also in `server/occasions.ts`), Halloween (31 Oct), Thanksgiving (4th Thursday of Nov), Christmas (25 Dec).
- **Countdown party:** on top of the kind's particles, a **featured character** (`heroHtml`): one element on one transform animation, inside the 5.6 s party, removed with the sky. Turkey struts along the bottom; a ghost floats across; Santa's sleigh and Cupid's winged heart fly across the top; New Year's is a round seal with the coming year's 干支 kanji ("Year of the Sheep"), which rises to the centre, holds and fades. Particle counts are trimmed so tile + sky + character stays ≤ 40 elements.
- **On the day itself** (`holidayOn`, checked every minute): a garland across the top 78 px of the calm view (one static SVG: a string in 12 swags with a motif hanging from each), painted over the photo and under everything else; and Eva's bubble gets a 3 px ring in the holiday's colour plus a 52 px badge at its top-right corner. Nothing on the day loops or moves. Night view is untouched.
- **Preview:** `?holiday=<kind>` shows a day's decoration on any day; with `?debug=1`, `wb.party('<kind>')` plays a holiday's sky from the console.

## Santa tracker (2026-12-23) — built the same evening, no design file
From **23 Dec 18:00 to the end of 25 Dec** (Japan time, every year) the countdown tile is Santa's. There is no `design/*.dc.html`, so this section is the spec. `web/santa.js` is pure and tested (moment in, where he is and every line of text out); `web/santaview.js` draws; `app.js` owns the timing. The server knows nothing about it, and nothing is pushed.
- **He follows midnight.** Each stop in `ROUTE` is reached just after 0:00 on 25 December *there*, so he takes off at 18:30 on the 24th, starts in Kiribati at 19:00, is in **Japan 0:00–0:37**, and is home by 21:00 on the 25th. Offsets are December's (southern summer time included). Stops must stay in time order, at least 7 min apart; the test checks it.
- **Tile** (replaces the whole Coming-up rotation meanwhile): Santa's face on `--cool-soft`, then 18 / 32 / 20 px lines as in the celebration. Its text room is ~195 px, so tile wording is shorter than the full screen's ("Was here at 0:00"); names over 10 characters drop to 26 px.
- **Full screen** (`#santa`, z 4, under the alarm card): tap the tile. Closes with the X or after 5 min untouched (`SANTA_OPEN_MS`). Until take-off, the **workshop**: the sack grows with the percentage (60 → 100% by 18:00 on the 24th), the checklist ticks off through the day, a tap throws one more present in ("Ho ho ho!"). After, the **map**: Japan pink and near the middle, his trail, now / next stop / our house / gifts delivered. Always dark, whatever the theme. Colours are the particle palette (`holiday.js` `C`) on `#07122b`.
- **Night** (24 → 25 December): the same map behind the clock in the night view's own dim tones on pure black; Japan and "Home" warm up (`#a8875a`) while he is here. The clock sits along the bottom instead of jumping, and the picture shifts up to ±16 px every 10 min for burn-in. Tapping his line opens the full screen; anywhere else wakes the board as usual. On the 23rd the night view only gains a "Santa is packing" line.
- **Silk:** transforms and opacity only; sleigh and trail are on their own layers over the static land, so moving him never repaints it. Scenes are drawn once and then only moved and reworded (`updateScene`).
- `web/worldmap.js` is generated from Natural Earth 1:110m (public domain); its projection must match `mapXY()`.
- Preview with `?at=2026-12-24T23:40` (any date and time).

## New Year (ASC-234, 2026-12-30): built like the Santa tracker, no design file
From **26 Dec 0:00 to the end of 3 Jan** (Japan time, every year: the morning after Santa goes home to the end of 三が日) the countdown tile is New Year's. No `design/*.dc.html`, so this section is the spec; drafted from the Santa tracker's tokens and the particle palette, once approved capture it as a design file or ask before changing its values. `web/newyear.js` is pure and tested (moment in, phase, the world, fortunes, every line of text and the sounds out); `web/newyearview.js` draws; `app.js` (`drawNy`) owns the timing, the Audio element and what is kept in this browser (`localStorage` `wallboard.newyear`: the year's bells, whose fortunes are drawn, whether the last minute already opened itself). The server knows nothing about it.
- **Phases:** `countdown` until 23:59:00 on the 31st, `final` (the last minute), `party` (0:00–0:10), then `new`. The scene's sky follows the hour: night before 5:00 and from 17:00, the first sunrise (初日の出) on the morning of the 1st until 10:00, day otherwise.
- **Tile** (replaces the Coming-up rotation meanwhile, the Santa tile's layout): a sheep's face on `--warm-soft`; "New Year in" / "3 sleeps" (kids count sleeps; on the 31st the time, "5 h 12 min"; in the last minute seconds) / "Year of the Sheep" in `--warm`. After midnight "Happy New Year!" / "2027!". Tap: the full screen.
- **Full screen** (`#newyear`, the `#santa` overlay's class, always dark): three tabs top right (Shrine, Around the world, Fortunes; 64 px pills, chosen gold), the X, closes after 5 min untouched (never in the last minute or the party).
  - **Shrine: Ikejiri Inari.** Torii in the hanamaru red `#d8283a`, the hall, two Inari foxes, stone lanterns (lit at night), a sheep in a red scarf, and a bell tower. Card (the workshop card's style): "2027 in" + the big count (days and hours, then hours and minutes, then m:ss), "丁未 · Year of the Fire Sheep", and **除夜の鐘**: tap anywhere on the scene to ring the bell (the striker swings, the bell sways, "Gonnn…" / "ゴーン", a generated temple gong), counting to 108 with a mint bar; at 108 "All 108 rung. Bye-bye, worries!". After midnight the card is "あけまして おめでとう" and hatsumōde's four steps (二礼二拍手一礼), and a tap shakes the shrine bell's rope ("Make a wish!" / "Clap clap!", little bells).
  - **Around the world:** the Santa map. Every city lights gold at its own 0:00 on 1 January (the Santa route's cities and December offsets, grouped into time zones); a pink dashed **Midnight** line at the longitude where the sun says midnight, shown only while the New Year is travelling; a gold ring pings on the next place. Cards: "Already New Year in" (N of 32 time zones), "Next to celebrate · 22:00" (+ "in 30 min" under 3 h), "Our house", "America · New York" (14:00 on 1 Jan our time: next year's other home).
  - **Fortunes (おみくじ):** one column per person (household order): avatar, name, their sign's kanji. A wobbling omikuji box and "Tap to draw"; the tap shakes the box, a numbered stick drops, the slip unfolds (2.6 s) and stays drawn for the year. Slip: cream, red edge, "No. N · 2027", the rank at 88 px red (大吉 Great blessing, 中吉, 吉, 小吉; never a bad one), a headline from the person's sign against the year's, then 願望 Wishes, 学問 Study (kids) or 仕事 Work, 転居 Moving and 旅行 Travel, and a lucky colour and item.
- **Fortunes are rules, not a script** (`fortune()`): the sign's bond with the year's sign, as a nengajō reads it — own year (年男 / 年女, from `household.js` `toshi`), the six best-friend pairs (六合: Horse and Sheep), the four teams of three (三合), the opposite sign (冲), else steady. Own / friend / team are 大吉; the girls are never below 中吉 and are 大吉 unless opposite. Lines come from pools, one step per seat in the household so nobody shares a line, from a per-year start: stable once drawn, new next year. `PLANS` names what a year holds (2027: the move to Chigasaki, then America); a year without plans gets health and a generic trip instead. Signs are by calendar year as in Japan (`household.js` `sign`).
- **Midnight:** at 23:59:00 on the 31st the full screen opens by itself on the shrine (once a year: closing it is respected) and counts the last minute at 420 px over a dim veil, a tick for each of the last ten seconds; at 0:00 the party: six fireworks (static dot rings that scale and fade, looping), the year's seal (未) rises, "2027", "あけましておめでとう!", "Happy New Year! Year of the Sheep", with a bell fanfare. Sounds are generated (`CUES`) at the hanamaru jingle's level (55); `?sound=off` mutes them all.
- **Night:** one line under the clock, the Santa line's style: "New Year in 2 sleeps" / "New Year in 1 h 20 min", "Year of the Sheep · 丁未"; after, "Happy New Year 2027!" / "あけましておめでとう". Tap it for the full screen.
- **Silk:** transforms and opacity only; the scene is drawn once per phase, tab and sky (`sceneKey`) and then only reworded; the midnight line moves by transform. Party: 6 animated elements plus the words.
- Preview with `?at=2026-12-31T23:58:50` (the last minute and the party), `?at=2027-01-01T07:10` (sunrise), `?at=2026-12-31T21:30` (the map mid-way).

## Month calendar (ASC-41, 2026-11-26) — drafted, awaiting approval
**Decisions (Michael, 2026-11-26):** family iCloud calendar only (no work calendar), read-only for now, layout per Eva's proposal. Reference: `design/MonthCalendar.dc.html` — a static snapshot of the sheet at real size with the sample month; `web/styles.css` `.mc-*` is copied into it, so change both together. Data: the `month` panel (`monthPanel` in `server/calendar.ts`, README). Dates and layout: `web/month.js` (pure, tested); markup: `web/monthview.js` (pure strings).
- **Opening:** tap the Today card — the calm view's `rc-card` (wakes the active view, then opens the sheet) or the active view's Today card, which shows "Month ›" (the `wk-all` style) at the right of its heading. The calm card has no extra text. Sunday's "This week" card and the evening Tomorrow card don't open it.
- **Sheet:** the Tokyo sheets' card (1600 × 920, backdrop, 72 px X; tapping the backdrop closes; closes when the board goes back to rest). Padding 28 × 48 × 40. Head row (72 px): Month / Week toggle as the `evd-day` chips (chosen = teal), title 44/52 display 600 ("November 2026", or "23 – 29 November 2026"), then ‹ › round buttons (72 px, 40% when there's nowhere to go).
- **Range:** last month, this month, next month — the server sends exactly that. Weeks step by seven days and stop at the weeks holding the 1st of last month and the last day of next month.
- **Month grid:** always six Monday-first weeks (weeks run Mon–Sun, like the week in review), gap 8. Weekday row 18 px 600 uppercase muted. Day cell: `--surface-200`, radius 18, padding 6 × 8, 2 px border (teal when it's the tapped day); days outside the month have no fill and 45% opacity. Top row: the day number (display 22 px, in a 34 px pill; teal with white for today) and, when more than two events, "+N" (18 px 600 muted) at the right. Then **at most 2 chips**: 26 px pills, 16 px 600, time in display figures then title, single line with ellipsis. Chip colours are the avatar's (`--ma-bg/--ma-fg`, `--sa-bg/--sa-fg`, Nozomi amber, Michael blue); events for nobody or for several people use `--surface-300` with ink.
- **Day list** (right, 440 px, 1 px `--line` rule on its left, padding-left 32): weekday eyebrow, date 36/44 display 600, then the Today card's rows (`.ev`: time or "ALL DAY", title, 32 px avatars). Empty: "Nothing on the calendar". Opens on today; tapping a day in another month moves to that month.
- **Week:** a 76 px hour column then seven columns. Header per day: weekday + number (today's in the teal pill). An "ALL DAY" row (up to 2 chips + "+N more", 16 px). Then the hour grid: 7:00–21:00, stretched to whole hours for anything earlier or later; day columns `--surface-200` (today `--accent-soft`), radius 12, 1 px `--line` hour lines, hour labels display 16 px muted. Events are blocks in the chip colours, radius 8, 1 px `--surface-100` edge, 16/20 600; no end = one hour; never under 30 min tall; overlapping events share the column in side-by-side lanes.
- **Silk:** the card slides in once, when the sheet opens; after that taps and panel updates replace only the card's contents, so it never re-slides. Changing month, week or mode fades the body in (`sd-fade-in`, 0.2 s, opacity only, off under reduced motion); picking a day in the shown month just updates. Everything re-renders from strings.
- **Not yet:** adding or removing events. (Editing came with ASC-168, below.)

## Editing events and their alarms on the month sheet (ASC-168, 2026-12-13) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the month sheet's and the Sound sheet's tokens (no `design/*.dc.html` yet), like "Alarm sounds". Once approved, capture it as a design file, or ask before changing its values. Rules: `web/alarms.js` (pure, tested); markup: `editorSheet`/`dayPanel` in `web/monthview.js`; taps: `editorAction` in app.js; storage: `server/alarms.ts` and `server/edits.ts` (pure, tested).
- **Why:** Michael asked (via Eva) to adjust events and their alarms (ASC-167's warning and alarm) on the wall, in the calendar view, and to see the alarms there beside the events.
- **Day list:** under each timed row, its alarms (18 px 600 muted, speaker icon): "Warning 16:45 · Alarm 17:00", or "No alarms" in faint. The routine (school run, bedtime; the `routine` panel) is listed too, title muted, never as grid chips. Rows from today on are buttons with a faint › at the right; past rows (45%) aren't. An edit being saved shows a "Saving…" pill (`--accent-soft`, teal), a failed one "Couldn’t save" in `--alert`. Row padding 10 × 16 (was the Today card's 14 × 16) to fit the extra line. Week blocks open the editor too; an edited one has a dashed teal edge.
- **Editor** (replaces the sheet's body; head: "‹ <weekday>" back pill and the title at 44 px). Left, the event: TITLE (the meal form's 76 px input; the second place the board takes typing, since a title can't be tapped), DAY (‹ › round buttons around the date at 36 px display; never before today), STARTS / ENDS (− + round buttons, 15 min steps; each moves on its own, the start never reaching the end — Michael, 2026-12-13), "This repeats: a change here is for this day only." for an occurrence; at the foot, the status line (teal while saving or saved, `--alert` with the reason when it failed), **Save to the calendar** (`evd-go`; disabled until something changed; "Try again" after a failure) and **Put it back** once an edit exists. A routine item or a multi-day event explains why only its alarms (or nothing) change here. Right, a 680 px `--surface-200` panel, ALARMS: WARNING BEFORE chips (Off, 5 min, 10 min, 15 min, 30 min, 1 hour; `evd-day`, chosen teal) with "A gentle sound and a banner at 16:30" under them, ALARM AT THE START (On / Off) with "The alarm and a red card at 17:00" (both lines follow the day and times being edited, before they are saved), and a note that sounds and loudness are on the Alarm sounds sheet and these are for that day only. All-day events: "All-day events have no alarms."; started ones: their alarms are done.
- **Alarms are the board's**, saved at once (`PUT /api/alarms`, shown before the answer, put back with a toast on failure), per event key, so they follow an event that moves; only non-defaults are stored, pruned when their day passes. `timedItems()` gives each item its `warn`/`alarm`, `cueFor` honours them, and the Next-up card's warm ring starts at the item's own warning (none without one).
- **Edits are written by the board** (Michael, 2026-12-13; it first went through hermes like the Tokyo plans). `POST /api/edits` records the request and the server writes it at once over CalDAV as Eva (`server/caldav.ts` finds and PUTs, `server/icsedit.ts` rewrites the resource; README "Writing the calendar" for the credentials), one write at a time per event, reporting done or failed with a note on the edit. The board lays every edit over the feed at once (`withEdits`), so nothing jumps back while the published feed catches up (the server re-fetches it right after a write and again a minute later); a done edit is dropped once the feed shows it (same key, or same day, time and title if it was re-created).
- **Keys:** an event's `key` is its iCal UID, plus the original start (ms) for an occurrence of a repeating event (RECURRENCE-ID), so it survives a change of title, time or day. Routine keys are `leave@YYYY-MM-DD` and `bedtime@YYYY-MM-DD`.

## Meal planner (ASC-69, 2026-11-29) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the month sheet's and the Tokyo sheets' tokens (no `design/*.dc.html` yet). Once approved, capture it as a design file, or ask before changing its values. Data and rules: `server/meals.ts` (pure, tested; README "Meals"); words, steppers and the picker's order: `web/meals.js` (pure, tested); markup: `web/mealview.js` (pure strings).
- **Ownership:** the board holds the plan (not Notion, not the calendar). The family plans by touch and can add or edit meals on the board (the one place the board takes typing); a suggested week comes from hermes' `eva-meals` skill, which also fills in the nutrition of meals typed without it. Targets are Cadence's goals, copied in by hermes' poller (ASC-90), for anyone in `CADENCE_PEOPLE`; anyone else (Nozomi, for now) has a goal set on the board's Targets tab (2026-12-01).
- **Active view (2026-11-29, after the first look on the Echo):** the right column overflowed on Sundays (This week + Pickup + Meals), so the "Pickup" card is gone (it was only ever dummy content) and the meals card moved to the middle column, under Chores. It is **"Today", one short row** (Michael: the meals belong in the planner, and a tall card cut off Chores' pay row): a `.card` (≈130 px) with a 28 px dinner icon at the left and a chevron at the right, and between them one `--surface-200` tile (radius 16) per adult plus anyone else with a target, in household order: 30 px avatar + name and the verdict (right, toned), then "1,500 / 2,000 kcal" with an 8 px bar, then "120 / 180 g protein" (teal) with a teal bar, both fractions of the target, capped. Without a target the tile is one line, "0 kcal · No target". The card always shows (2026-12-01): it is the way into the planner, and hiding it with no targets hid the planner after ASC-90's wipe. The whole card opens the planner. Not on the calm view yet (space budget).
- **Cadence is the food log** (ASC-90, replacing Nov 29's "the plan is the food log"): the board keeps the meal plan and nothing else about food. Cadence reads the plan (`GET /api/cadence/plan`, README) to log a planned meal in a tap; logging something different there never changes the plan. Nothing on the board or in hermes records food eaten (Quick add, `/ate` and `eva_meals.py log` are gone), and there is no "eaten" anywhere in the UI: the day view shows the plan against the goal.
- **Planner sheet** (the 1600 × 920 sheet): Plan / Targets chips, title ("This week" + date range), ‹ › through last / this / next week.
  - Head: (ASC-71) one **Meal planner** button replaces "Copy last week" and "Ask Eva", and Eva's week is reviewed in the planner, not previewed over the grid — see "Meal planner with Eva" below. (Before: Copy last week and Ask Eva in the head; an `--accent-soft` bar with Show hers / No thanks / Use it.)
  - **One day at a time, one person at a time** (2026-11-29, after the Echo: a week of names truncated to nothing, then four person columns clipped their meals). A strip of 7 day buttons (64 px, `--surface-200`; teal ring + `--accent-soft` for the shown day, today's date in a teal pill, a teal dot when the day has a plan, past days 60%). Under it, left: a 270 px **rail of people** (household order plus anyone else the day names), each a 96 px `--surface-200` button with 48 px avatar, name, planned kcal / target and a small bar; the chosen one is `--accent-soft` with a teal ring. The sheet opens on the first person with a target. Right: one summary line for that person (planned kcal / target 28 px, the bar with the target mark at 80%, protein grams / goal in teal, "P 34/37% F 25/28% C 42/35%", the verdict right, ellipsised), then **a full-width row per slot** (`--surface-200`, radius 20, 150 px slot label): their meals as `--surface-100` cards (up to 360 px; cached picture 112 px at the left when there is one; name 21/26 600, "N kcal · N g protein", and for a shared meal a teal "Everyone" / "With Nozomi, Michael" line plus a teal left edge), then a dashed 88 px "+" (or a full-width "+ Add lunch" when the slot is empty). **A card opens the meal's details for that person; "+" opens the picker for that person.** A shared meal is one plan item with several eaters: taking it off or swapping it from one person's day changes only that person.
  - **Day | Week** (2026-11-29, Michael: "I love the day view; I also want a week view"). The head toggle is Day / Week; **Targets moved out of the head** to a small muted "Targets" link (sliders icon) at the foot of the people rail, since they are rarely changed. The Meal planner button stays in the head for both.
  - **The Week view is the planner's review grid over the board's own week** (ASC-100, 2026-12-04, Michael: the per-person week "is not easy to read; the Meal Planner design looks much better"). Values from `design/MealPlannerReview.dc.html`, markup `weekBoard` in `web/plannerview.js`, taps `weekAction` (`mw-*`) in app.js. The whole household at once, no person to pick: rows from `weekRows` (the review's `reviewRows` from Settings — one row per adult for slots eaten each, 100 px breakfast / 116 px lunch; one "Together" row for a shared slot filling the rest — plus a together Snack row only if the week plans a snack); 34 px day heads (a button: **opens that day's Day view**; today ringed teal); the review's cards (together: picture strip, "N kcal a serving", portion chips "Mi 1¼"; repeats on consecutive days merge into one wide "Mon – Fri" card; a day with a second dish in the row shows a dark "+N" tag and never merges). Past cards at 60%. Left rail 240 px "A day, on average": each adult's average over the days that plan them something, snack allowance included, against the target (or "No target" / "Nothing planned yet"), the girls' dinner note, Targets at the foot. **Changing a meal:** an empty cell opens the picker for that row (that person, or everyone who eats together). A card opens the review's 580 px drawer over the grid (the head stays visible): where + name + kcal/protein; PORTIONS −/+ per adult (only that person on their own row); a note when the girls share it or it is shared with another adult (then swap / take off is just for this person); "Also planned" for a cell's other dishes (each opens its details); "Swap for one of ours" (4 tiles: standards, the slot's, most used); "All our meals" (the full picker, one-day cards only); on a wide card "Change just one day" day chips (each opens that day's meal details); then Details and "Take it off". A change from a wide card applies to every day it covers, with one Undo toast.
  - **The drawer shows the meal itself** (ASC-106, 2026-12-04: a tapped meal only let Michael change it; he asked for its picture and details, as the Meal Planner shows them). Drafted from the Details page's values, awaiting approval. The Week drawer is `min(1240px, 100%)` wide (the rail stays visible) with the name across the top and two columns under it, split by a 1 px `--line` rule (gap 32): **left, what the meal is** — the Details page's markup (`web/mealinfo.js`, shared with `detailView`): the picture at 240 × 180 beside kcal per serving (64 px display, "kcal per serving" 20 px) and "ONE SERVING · …"; the PROTEIN / FAT / CARBS tiles (grams at 32 px); ingredients for one serving as 24 px ruled rows, **at most 4** then "and N more" (Details has the full list); then where it came from, "Recipe: kurashiru.com" and Eva's note on one ellipsised line. Its usual slot is left out here (the row says it). Still estimating: "Eva is working out the nutrition", no tiles. **Right, 516 px: the old drawer's changes**, unchanged (portions, notes, Also planned, swap, All our meals, Change just one day, Details, Take it off). Worst case checked at 1920 × 1080: a two-line serving, eight ingredients and a note fit with nothing clipped.
  - Picker (tap a cell): "‹ Day" + "Michael's lunch" and the day, and a teal "+ New meal" at the right of the head; "WHO'S EATING · TAP TO SHARE" avatar toggles (default: the person whose cell was tapped; tap others to share); the slot's planned meals with × to take one off (toast + Undo); then library tiles 4 × 3 a page (standards first with an amber edge, then meals for this slot, then most used, then A–Z), each with name, "N kcal · N g protein" (or "Eva is working out the nutrition"), a star to make it a standard (top right) and an ⓘ for its details (bottom right). Tapping a planned meal's name also opens its details. Tap a tile → added, back to the week, toast + Undo. Paged with Back / More (single taps). Empty library: a hint to tap New meal or ask Eva to plan a week.
  - **Meal details** (tap a meal anywhere): head "‹ Week" (or the slot, from the picker), name 44 px, star. Left: the dish's picture (360 × 270, radius 20; the board's cached copy) beside kcal per serving at 88 px display, the macro tiles and "ONE SERVING · 1 bowl (about 350 g)"; PROTEIN / FAT / CARBS tiles (grams at 44 px, a bar and "N% of calories"; protein's tile `--accent-soft`); ingredients for one serving as ruled rows (name, grams muted; "~15 g · Eva's guess" for a guessed weight); at the bottom where it came from (From a photo / Added on the board / From Eva's suggested week / Added by Eva), "Recipe: kurashiru.com" (shown, not opened), its usual slot, and Eva's note. A meal still being estimated shows "Eva is working out the nutrition" in place of the numbers. Right (the side panel): from the grid, "PLANNED · Lunch · Sun 29 Nov", "WHO'S EATING · TAP TO SHARE" toggles (2 × 2; tap to share it or take someone off), and "Swap for Michael" / "Take it off for Michael" (just that person when shared; toast + Undo); from the picker, "ADD TO" with a teal "Add it". At the bottom: Edit and "Remove from list" (archive; toast + Undo).
  - **Every meal is a recipe** (Michael, 2026-11-29): hermes finds dishes on recipe / healthy-eating sites (simple, Japanese-supermarket ingredients) and gives `ingredients` (one serving, grams), `portion`, `image` (the recipe page's photo) and `recipeUrl`. A new meal in a suggested week is refused without ingredients and portion. The server downloads each `image` once, shrinks it to an 800 × 600 JPEG with sharp next to the state file (`meal-images/`), and the board only ever shows `/meal-images/<file>` — never a hotlink. Picker tiles show it as a 116 px strip on the left. An ingredient typed without grams is guessed by hermes and marked `guessed` until someone types the weight.
  - **New / edit meal** — the only typing on the wall (Silk's on-screen keyboard; fields sit high since the keyboard covers the bottom, and the stage rescales to what's visible). Head: "‹ Cancel", title, teal "Save" ("Save and add to dinner" when opened from a slot). Left: NAME (76 px field, 32 px text), "USUALLY EATEN AT" slot chips (`evd-day`), NUTRITION · ONE SERVING as four 64 px number fields (kcal, protein g, fat g, carbs g) with the hint "Don't know? Leave all four empty and Eva works them out". All four or none. Right: INGREDIENTS · OPTIONAL rows (name, grams, ×), "+ Add ingredient" (up to 8). A meal saved without numbers is *estimating*: the board asks hermes (`estimateMessage`, session `eva-board-meals-<day>`) to fill it in; it counts as 0 kcal until then. Text typed is never redrawn under the cursor: SSE updates skip the sheet while the form is open.
  - Targets tab, per person (2026-12-01): a row with Calories and Protein / Fat / Carbs percent, grams under. **Someone in Cadence** (`cadenceGoals`, from `CADENCE_PEOPLE`): read-only (`.ml-step` without −/+), "From Cadence" at the right, or "No target · set it in Cadence". **Anyone else:** the −/+ steppers (64 px `.ml-sb`; calories by 50, a macro point taken from carbs, carbs from fat), a × to clear (toast + Undo), or "+ Set a target" (starts at 2,000 kcal 30/30/40). The note says which is which.
- **Not yet:** grocery list, weight goals, a nutrition target per kid. Day panel with all four people on targets may clip its last row. (Portions, the calm view's dinner and the planner flow came with ASC-71, below.)

## Meal planner with Eva (ASC-71, 2026-11-29) — designed, built
Reference: `design/MealPlanner*.dc.html` (Entry, Start, Planning, Review, Settings, Calm). Flow and decisions: DESIGN.md "Meal planner with Eva". Rules: `web/planner.js` (pure, tested); markup: `web/plannerview.js`; taps: `plannerAction` in app.js; server: `server/meals.ts` (settings, portions, requests, the draft).
- **Decisions (Michael, 2026-11-29):** Nozomi and Michael eat different breakfasts and lunches; dinner is usually the same, with different portions. Who eats what is configuration (Settings, rarely changed), not part of each ask. Snacks are never shared and never planned: an allowance per person is set aside. The calm view shows dinner tonight and no tracking. Out for dinner, a shopping list and a Cadence fitness item are future work. **Lunch is always an obento, and changes daily** (2026-11-29, ASC-72; repeats within the week are fine): `LUNCH_RULE` rides in every message the board sends Eva about the plan, and the eva-meals skill says the same, since its old "the same lunch Mon–Fri" was why a week came back with one lunch.
- **Way in:** the plan sheet's head has one button (`plannerButton`), replacing Copy last week + Ask Eva: teal "Meal planner"; `--accent-soft` with teal text "Eva is planning…" while a request is out; teal with a 4 px `--accent-soft` ring and a white dot "Eva's plan is ready" when a draft waits. While a draft waits, the active view's Meals card becomes "Eva planned next week" (64 px Eva disc, 24 px bold, "35 meals · 3 new recipes · tap to look it over" 19 px muted, chevron) and a tap opens the draft. The planner opens on Eva's week if she has one, else the plan sheet's week if it's next week or later, else next week.
- **Start:** "‹ Week", "Plan a week with Eva", Settings (sliders). WHICH WEEK chips (this week · rest of it / next / the one after), START FROM cards (132 px; chosen `--accent-soft` with a 3 px teal edge), ASKS chips (64 px; on = teal). Right column 440 px: each adult's target, how the plan is shaped, the library count, the 96 px **Ask Eva to plan it** and a dashed "Just copy last week as it is" (which copies and closes the planner, Undo toast).
- **Planning:** an `--accent-soft` banner (120 px Eva disc, "Eva is planning next week" 40 px, the request's chips) with **Close for now** and **Never mind**, over a dashed ghost grid.
- **Review:** "‹ Week", "Eva's plan" + dates, a dashed "Draft · not on the board yet" chip, Redo unpinned, Use this plan. Left rail 240 px: each adult's average day *including the snack allowance* against their target (bar with the target at 80%, protein grams, a verdict: on target within 90–108% and ≥90% of the protein goal), the girls' note, Eva's note. Grid: 112 px labels × 7 days; one row per adult for slots eaten "each", 100 px (breakfast) / 116 px (lunch); a together row fills the rest. Cards: dinner tall (58 px picture strip, name, "N kcal a serving", portion chips "Mi 1¼"); one day's own meal a row card (12 px strip); consecutive repeats with the same meal, portions and pin merge into a wide card (96 px picture, "Mon – Fri · …"). NEW tag for a draft meal not in our library, a pin badge, a teal 2 px edge once the family changed it, an Eva badge while asking. An empty day is a dashed "+".
- **Drawer** (580 px, over the grid's right, tap the card again or × to close): where + name + kcal/protein + source, pin toggle; PORTIONS rows with −/+ per adult (and the kids' one-serving line); "Swap for one of Eva's other picks" (her `alts` for the cell, up to 3, each with its delta: protein when it moves ≥4 g, else kcal); "Or one of ours" (4 tiles); "Ask Eva:" More protein / Lighter / Quicker → a teal pending line with Never mind until her `swap` lands. A change on a wide card applies to every day it covers. Swapping puts the old meal at the front of the cell's alternates, so the family can swap straight back.
- **Redo unpinned** sends `redo`: the server keeps every pinned or edited cell (`keep`) and puts them back over whatever Eva returns; the first ask's start and asks carry over. A toast-style bar "Eva is redoing the unpinned meals · Keeping N…" with Never mind.
- **Use this plan** approves (only new meals the week uses join the library), closes the planner on that week, and toasts "Next week is planned" with **Undo** — the server keeps the old week and the draft for 10 minutes (`unapproveSuggestion`), and Undo also removes the library meals that came with it.
- **Settings:** per slot "Each of us | Together" (segmented, 56 px, chosen teal); dinner together shows "Joining:" toggles for Mariko and Sarina; per adult a card with Snack allowance −/+ 50 (0–1000) and "Plans to" (target − allowance).
- **Portions elsewhere:** the plan's cards say "¾ serving · 360 kcal · 32 g protein"; a planned meal's details has a PORTION stepper for that person (adults only). Day and week totals scale with portions, and the day summary includes the snack allowance ("incl. 150 kcal for snacks"). Nothing eaten is taken from it. The Snack row shows only if a plan puts something there.
- **Calm view:** "Dinner tonight" row (96 × 72 picture, eyebrow with the dinner icon, dish 30 px 600, ellipsis) at the foot of the Today card; after the 18:30 switch, at the top of the Tomorrow card until 20:00; gone when nothing is planned. Nothing else about meals on the calm view. The list's compaction rules trim rows before it.
- **Evening theme:** a few day-only values came straight from the design (`#fbf4e7` ghost cells, `#efe3cf` delta pill, `#ecd2b6` calm picture tile); the calm row is gone by evening, the rest is in the sheet.

## Alarm sounds (ASC-124, 2026-12-06) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the month sheet's tokens (no `design/*.dc.html` yet), like "What's on in Tokyo". Once approved, capture it as a design file, or ask before changing its values. Library, levels and settings rules: `web/sounds.js` (pure, tested); markup: `web/soundview.js`; taps: `soundAction` in app.js; storage: `server/sound.ts` (pure, tested), `sound` in every state.
- **Why:** the kids said the countdown chimes didn't catch their attention. Michael asked for a choice of sounds (robots, cute, bells, chimes), a fun named loudness, set separately for the first warning and the 5-minute warning, with a default and an override per alarm type.
- **Alarm types** are the Next-up card's sources: `leave` (school run), `bedtime`, `event` (calendar). **Stages:** `first` and `final`; since ASC-167 `first` is the 15-minute warning and `final` the alarm at the start time (ids kept: they are stored; sheet chips "15-minute warning" / "Alarm"). Settings: `default.{first,final}` = `{sound, level}`, always set; `leave|bedtime|event.{first,final}` = `{sound, level}`, each field null for "same as every alarm".
- **Sounds** are note lists synthesised by `chime.js` `render` (voices: blip, bell, sine, square, gong; vibrato, tremolo, glides). 20 in four groups of five. **Adding one is a few lines in `SOUNDS` plus a deploy**; ids are stored, so never rename one. An unknown id (a sound since removed) plays the default's sound. The server only checks an id's shape.
- **Levels** are 5…100 in steps of 5. Volume runs on a dB scale (5 ≈ −23 dB, 100 = full scale; every sound is normalised first, so they are equally loud at one level). Five bands: Let me know (5), Get my attention (25), Can't miss it (45, plays twice), Drop everything (65, twice, soft-clipped for punch), Create panic (85, three times, driven hardest). Browser audio can't go past full scale, so repeats and drive are how the top bands get louder; the Echo's own volume is still the ceiling.
- **Sheet** (the 1600 × 920 sheet): opened by a 72 px speaker `round-btn` left of Home in the active view's head (16 px apart). Head: "Alarm sounds" + type chips (`evd-day`: Every alarm, School run, Bedtime, Calendar; an amber dot on a type that overrides anything). Under it: stage chips (15-minute warning, Alarm; were First warning, 5 minutes to go), one muted line of when it goes off, and a teal "Play it" pill. Left, a 520 px `--surface-200` panel, HOW LOUD: the band's name at 44 px display (teal, then amber for Drop everything, `--alert` for Create panic) with the number, its note, a 20-bar meter (bars 28 → 180 px tall, tap one to set the level; filled bars in their band's colour), the band names under it, and −/+ round buttons. Right, SOUND: four columns (Robots, Cute, Bells, Chimes) of 72 px tiles; chosen = teal. On a type other than Every alarm, each panel has a "Same as every alarm" chip (on = following the default: the meter dims and the inherited sound's tile gets a dashed teal edge); tapping a sound or a level gives the type its own, tapping the chip again goes back.
- **Every tap plays the result** at the chosen level (a new sound stops the one playing), so nobody has to wait for a countdown to hear it. Changes show at once and save whole to `PUT /api/sound`; a failed save puts the old settings back with a toast. hermes can read and replace them (`/api/eva/sound`, README).

## Event alarms (ASC-167, 2026-12-13) — drafted, awaiting approval
**Status:** drafted straight into `web/` from the board's tokens (no `design/*.dc.html` yet), like the holidays. Once approved, capture it as a design file, or ask before changing its values. When: `cueFor` in `web/chime.js`; words and markup: `web/eventalert.js`; timeline: `styles.css` `.ev-*`.
- **Warning (15 min before), gentle, amber:** a 900 px banner (`--surface-100`, radius 28, 3 px `--warm` ring) drops in at the top centre: an 88 px `--warm-soft` disc with the item's icon (nudges three times), "IN 15 MIN · 20:30" (24 px 700 uppercase `--warm`), the title 40 px 600, avatars 52 px at the right. Up 30 s, fades; `pointer-events: none`. The Next-up card gets a 3 px `--warm` ring and its eyebrow and count turn `--warm` until the start.
- **Alarm (at the start), urgent, red:** a `rgba(29,23,18,.55)` veil over the whole stage, above the sheets and toast (z 7), with a 1000 px card (radius 48, 6 px `--alert` ring and a ring pulsing outward every 1.2 s) that pops in and shakes three times: a 160 px `--alert` disc with the icon in white, "Time to leave!" / "Time for bed!" / "Starting now" at 96 px display 600 `--alert`, the title 48 px, 72 px avatars, "Tap to close". A tap anywhere on it closes it, as does "Alexa, stop" on the Echo Show (`tellKiosk` in app.js, `wallboard-kiosk/webapi-test/HANDOFF.md`), and either cuts the sound short; otherwise 2 min.
- Reduced motion: no nudge, shake or pulse; the banner and card still show.
- **Preview:** `?sound=warning|alarm` plays one, with its visual, on a tap; with `?debug=1`, `wb.alert('warning'|'alarm')` from the console (the next timed thing, or a sample).

## Hanamaru done (ASC-166, 2026-12-13) — drafted, awaiting approval
**Status:** drafted straight into `web/` (no `design/*.dc.html` yet), like the holidays. Once approved, capture it as a design file, or ask before changing its values. Artwork, burst, words and the jingle: `web/hanamaru.js` (pure, tested); the timeline: `styles.css` `.hm-*`; `hanamaru()` in app.js owns the overlay and the Audio element.
- **When:** a girl ticks her hanamaru homework done in the active view's Chores (the chore found as in "Week in review": title hanamaru / はなまる / 花丸 or icon `hanamaru`). Every tick, not once a week. Un-ticking it, or the toast's Undo, ends it at once.
- **What:** a full-stage veil (`rgba(29,23,18,.32)`) with a 640 px cream card (`#fffaf1`, 1 px `#c9b89c`, radius 48) centred above the toast. In it a 440 px 花丸 in teacher's-pen red `#d8283a` (stroke 9 on a 300 box): the spiral draws from the centre out (0.35–0.95 s), then the eight-loop petal ring in one continuous stroke (0.95–1.95 s); it lands with a wobble and 16 petals and dots burst from it (2 s), and "はなまる!" (84 px, red) and "Mariko · homework done!" (34 px, ink) pop in under it. Eva goes `excited`. Fades by 4.8 s.
- **Sound:** a generated jingle in step with the drawing (pop, a rising whistle for the spiral, a music-box note per petal, a twinkle, "ta-da" on a long high C), about 3.4 s, at level 55 on the alarm sheet's scale (the default first warning's), played once. `?sound=off` mutes it.
- **The toast stays usable:** the overlay never takes a tap (`pointer-events: none`) and sits under the toast (z 4 vs 5).
- **Silk:** stroke-dashoffset, transforms and opacity only; 22 elements, removed when it ends. Reduced motion: no drawing, wobble or burst; the finished stamp and words show and fade.
- **Preview:** with `?debug=1`, `wb.hanamaru('sarina')` plays it from the console.

## Household and behaviour (don't regress)
- Only Mariko (11) and Sarina (8) have chores. Michael and Nozomi appear in the schedule only.
- Every chore tap answers instantly, with an 8 s Undo toast. Single taps only: no long-press or swipe. Text entry only in the meal planner's add/edit form (ASC-69, Michael's ask); everywhere else, taps.
- Pay: "¥N to pay" (¥100 per chore, from the board's log) + Mark paid (amber) → "Paid up"; second line "Last paid <date>". Mark paid pays exactly what is owed — a second tap while one is in flight does nothing, and a 409 (balance changed) toasts "Balance changed" with no retry wording. Paid more than earned shows "¥N credit" in ink-muted with no button, never "Paid up". Bath order alternates nightly (`web/bath.js`, ASC-34: rolled forward a night at a time, so days the board was off still count); Swap overrides tonight, counts as history, and tomorrow alternates from it.
- Photos: landscape fills the screen; a portrait goes in the left half with the right half plain. **One photo at a time — never pair portraits.**
- Leave-for-school is real now (`server/routine.ts`): 7:55 Mon–Fri, shown only in the 45 min before (DESIGN.md). Never in the evening, never at weekends.
- Bedtime 20:30 Sun–Thu, 21:00 Fri–Sat: a schedule row plus the countdown card in the 30 min before; night mode runs 22:00–06:00.
- Countdown tile ("Coming up", ASC-25) rotates every 20 s, nearest first, through the nearest calendar birthday (always included), the nearest major JP/US holiday and the nearest one-off school event from the calendar (`server/occasions.ts`, `occasions` panel), plus everything Eva pushed in `countdowns` (merged and deduped in `web/comingup.js`; hers win a same-day clash). DESIGN.md has the rules. Tapping it celebrates as described above (particles copied into `web/celebrate.js`, `countTile()`/`celebrate()` in app.js).
- Event alarms (ASC-167, DESIGN.md "Countdown chimes", "Event alarms" above): for every timed thing (school run, bedtime, each timed calendar event) a warning 15 min before and the alarm at the start (each changeable per event on the month sheet, ASC-168), each a sound and a visual, once per event per day, never at night or for dummy content. Which sound and how loud is the family's (ASC-124, "Alarm sounds" above). Policy and synthesis are pure in `web/chime.js` (tested), words and markup in `web/eventalert.js` (tested); `chimeCheck()`/`showAlert()` in app.js own the clock, the overlay and the Audio element.
- The page background is fully solid, so nothing from the Echo's own screen shows through.

## Silk constraints
Low-powered Chromium. CSS transitions only (theme switch is a 1.5 s crossfade on variables), no blur filters, no video, pre-sized images. Test with `?theme=day`, `?time=7:42`, `?mode=ambient|active|night`, `?debug=1`.
