---
name: eva-intake
description: Use when a message starts "Eva intake, tick …" or "Eva intake, weekly review …", or when asked what Eva learned from Michael's apps, how his workouts / weight / sleep / BP / Japanese study / reading have been trending, or what happened in them in the last 7 or 30 days. The tick is a digest of what changed in Michael's apps (Cadence workouts, vitals and food log, nihongo-practice Japanese reviews, Trove reading), sent by the eva-poll timer; every item is already in a local store Eva can query. Also covers Michael's food log and calorie trends. Covers what each kind means, what to do with it, which wiki pages to keep current, how to skip items already handled, and when to end without doing anything.
---

# Eva intake: what Michael's apps report

Every 15 minutes a plain script (`~/.hermes/eva-poll/eva_poll.py`, no agent) asks
each of Michael's apps what changed. It wakes you only when something is new.
The message you get is a **digest**. For each app it has:

- a summary the script already counted and grouped ("1 session, 42 reviews, 35 got
  it; missed: …; by skill: …"). Trust the counts. You don't need to recount them.
- `Raw items:`, one JSON object per line: `{"seq", "kind", "occurred_at", "data"}`.
  Null fields are left out. A big batch (a backfill, a long study day) keeps the
  digest short by ending an app's raw items with "(N more raw items, seq a–b, left
  out …)". The summary above it still counts those items. Work from the summary
  for them, and count them as handled: mark through the app's highest seq.

Before you're woken, the script has already written every item to a **local
store** (`~/.hermes/eva-poll/store/`: SQLite plus a raw archive; nothing leaves
this machine). The digest's first line names the **run** (`run 812`): the store
keeps that run's summary and your reply. Counting and storing are the script's
job; meaning is yours. What you learn goes in two places: the run's takeaways
(`learned`, below), and, when it is a pattern, the wiki.

## The store: looking back

```bash
S=~/.hermes/eva-poll/eva_store.py
python3 $S recent cadence --days 7     # or nihongo / trove, --days 30; --json for the raw rollups
python3 $S review                       # trends + "how Eva can help" notes, goals first
python3 $S last-run                     # the last run: digest summary, your reply, its takeaways
python3 $S learned --run 812 "Sun 29 Nov: 42 reviews, 83%; 食べる missed again (3rd time this week)"
python3 $S correct cadence 1042 --reason "weight typo, Michael said 70.4" --data '{…full corrected data…}'
python3 $S stats
```

Use `recent`/`review` before deciding something is a pattern: the digest only
shows this tick, the store shows the weeks around it. Events are never edited.
If Michael tells you a logged value was wrong, record a `correct`ion (with
`--void` for an entry that shouldn't exist); every trend reads the corrected
record, and the original stays for the audit trail.

"What did you learn last run?" is `last-run`: answer from its `learnings`, and
from its summary if there are none.

This run is not a conversation with Michael. **Don't message him from here**:
no Slack, no desk. What you learn feeds the conversations he does have with you
(the morning brief, the daily workout and Japanese check-in, the evening recap).
The one exception is in "When to say something" below.

## 1. Skip what you already handled

```bash
python3 ~/.hermes/eva-poll/eva_poll.py handled      # {"cadence": 1040, "nihongo": 5512}
```

Ignore any item whose `seq` is at or below its app's number. The script already
drops them, so normally there are none. A digest can still be delivered twice,
for example when your previous run finished but the script never saw its answer,
so check anyway. Dedupe on `(app, seq)`. `seq` is unique within an app and only
goes up.

## 2. Read each kind

### cadence: workouts, vitals and food (https://cadence-fitness.exe.xyz)

Cadence has no coaching logic of its own. Eva owns all the tuning, and these
events are how she senses what Michael did. All dates in `data` are local
calendar dates. `user_id` is the Cadence account: only Eva-coached accounts
(today only Michael's) appear here.

| kind | what it means | what Eva does |
|---|---|---|
| `workout_logged` | A session saved or corrected: `status` completed / partial / missed / swapped, `session_type`, `duration_minutes`, `rounds_completed`, `rating` 1–5, `readiness` great / tired / joint_pain, `swap_reason`, `variant` primary / fallback / swapped, `day_context`, `routine_version`. | Upsert by `log_id`: a re-save of the same day replaces the earlier one, and the latest `occurred_at` wins (the summary already folds re-saves in). A `fallback` on an office day is recorded as `partial`, which is constrained adherence, not a miss. |
| `milestone` | A 7, 14 or 30-day streak of planned days done. | A positive consistency signal, and a reason to consider progression, within the joint constraint. |
| `routine_reverted` | Michael pressed Revert on a routine Eva pushed: `from_version` was rejected, and `to_version` is active again. | **Important.** Don't re-apply that change. Remember what it was and that he didn't want it. Ask why before tuning in that direction again. |
| `session_delayed` | A session pushed back a day (`from_date` → `to_date`; `negated_*` is what the target day lost). | A timing adjustment, not a skip. One delay means nothing. A pattern (the same weekday, the same session type) is a reason to move that session. |
| `session_delay_reverted` | The matching delay (`delay_id`) was undone. | Cancel whatever you drew from that delay. |
| `health_logged` | Vitals for `entry_date`: weight, BP, pulse, sleep minutes and quality. Any field may be missing. | Recovery and readiness context, not adherence. Trends matter, single readings don't. Short or poor sleep together with `readiness: tired` supports easing load. |
| `food_logged` | A food log entry added or changed (typed, searched, photo or label estimate, a saved meal, or you logging it from conversation). The entry as it now stands: `entry_id`, `local_date`, `meal`, `name`, `quantity`, `calories`, `protein_g` / `carbs_g` / `fat_g` (null means unknown, not zero), `source`, `confidence` for estimates, `dismissed`. | Upsert by `entry_id`. `dismissed: true` means he marked it as not eaten: the store keeps it but leaves it out of totals. Food is **context for the weight goal**, not a score: reason over daily totals and weekly averages (`recent cadence` shows each day's `food`), never comment on single meals. |
| `food_deleted` | An entry was removed (`entry_id`, `local_date`). | Drop it. The store already takes it out of that day's totals. |

**Joint longevity is the binding constraint.** `joint_pain` in `readiness` or
`swap_reason` (often a `mobility` session) is the strongest signal in the feed.
Recurring joint pain means reduce load, ahead of any progression.

Changing the routine: use the `cadence-hermes-workouts` skill (`PUT /api/routine`
with `EVA_APP_KEY`; it is a full replacement, and you verify with `GET /api/state`).
Only change it for a **pattern** across several sessions, never for one item.
Change one thing at a time, write the `reason` for Michael (he sees it in the
app), and never re-apply a change he reverted. When the evidence is thin, leave
the routine alone and just remember what you saw. Full contract:
`docs/cadence-event-contract.md` in the cadence-fitness repo.

Food is private. A patchy logging week (food on only a few days) makes the
averages unreliable: say so rather than drawing conclusions. Calorie and weight
numbers are never spoken aloud in a shared room unless Michael asks for them.

### nihongo: Japanese study (https://spruce-cedar.exe.xyz)

| kind | what it means | what Eva does |
|---|---|---|
| `review_logged` | One card graded: `result` got_it / missed, `skill` (vocab, grammar, particle, conjugation, reading, listening, explain, kanji), `front` and `meaning` (name the card by these), `box_before` → `box_after` (the Leitner box), `total_reviews` / `total_missed`, `suspended`, `session_id`. | Notice where he's weak: cards missed repeatedly, a skill that keeps scoring low, and lapses on mature cards (box 3+ → 1, which the summary lists). `suspended: true` means 8 or more lifetime misses, so the card has dropped out of rotation and is worth a different approach. Also notice whether he studied at all, and how much. |
| `milestone` | A 7, 14 or 30-day study streak, on `session_date`. | Worth acknowledging the next time you talk to him. |

Leitner boxes go 1→1 day, 2→3 days, 3→7 days, 4→14 days, 5→30 days. `0 → 1` is a
first exposure and `3 → 4` is a promotion. Don't relay every review: one session
is one `learned` line ("Sun 29 Nov: 42 reviews, 83%; still missing 食べる
and the て-form of 行く"), plus any weak spot that has become a pattern.

### trove: saved reading (when it joins)

`saved` (something he saved, with its summary and topics) and `read` (an entry in
the reading log). Note what he's reading about. It's context for conversation,
not a task.

### Anything else

An app or kind not listed here: note it, don't act on it, and mention it in your
reply so the skill can be updated.

## 3. Weigh it: goals first

Read every digest in this order, and spend your attention the same way:

1. **Michael's goals** (wiki `concepts/goals-and-focus`): health and weight
   toward about 68 kg with joint longevity as the binding constraint, the US
   transition, keeping his Japanese fluent, being present with his
   daughters, FY27 planning. A joint-pain run, weight moving away from 68, a week
   with no Japanese: these come first.
2. **Well-being**: sleep, blood pressure, readiness and mood signals (`tired`,
   low ratings, swaps).
3. **Habits**: consistency, time of day, office days against WFH days
   (`day_context`, wiki `concepts/weekly-schedule`).

Reading only becomes conversation context.

## 4. Record what you learned

**Every run that isn't quiet:** one `learned --run N` line per app session
worth remembering, in the shape "Sun 29 Nov: 42 reviews, 83%; still missing 食べる
and the て-form of 行く". One line per session, not per event: the store already
has every event. This is what "what did you learn last run?" reads.

**When something is a pattern** (it holds across several sessions or days,
checked with `recent` or `review`, not one item): update the wiki. Use the
llm-wiki skill's rules: read `~/wiki/SCHEMA.md`, `index.md` and the tail of
`log.md` first; update the page; bump `updated`; add any new page to
`index.md`; append one line to `log.md`. The pages and their layout are in
[wiki-pages.md](wiki-pages.md):

| page | holds |
|---|---|
| `concepts/habits` | workout consistency, time-of-day patterns, office vs WFH days |
| `concepts/health-trends` | weight toward 68 kg, BP, sleep, readiness and joint-pain runs |
| `concepts/japanese-progress` | streaks, volume, accuracy by skill, weak and suspended cards |
| `concepts/reading-interests` | what he's reading about (Trove) |
| `concepts/eva-intake-log` | one line per day of takeaways, newest first |

Each trend page ends with **How Eva can help**: what she could do about it, and
where (morning brief, daily check-in, evening recap). Those notes are what the
briefs and check-ins read, so keep them current and short, and remove one when
it no longer holds.

The intake log gets at most one line per day per app, written on the day's
first non-quiet run and amended by later ones; quiet ticks write nothing to
the wiki. Keep rejected routine changes and joint-pain runs in your built-in
memory too, since they matter on every workout turn.

## 5. Mark the items handled

Do this last, once everything you decided to do is done:

```bash
python3 ~/.hermes/eva-poll/eva_poll.py mark cadence <highest cadence seq> nihongo <highest nihongo seq>
```

Mark only the apps in this digest, each with the highest `seq` you handled
(for an app whose raw items were left out in part, that is the highest seq in
its `## app (seq a–b)` heading). If
part of the work failed, for example a routine write that didn't verify, don't
mark that app. It will come back next tick. `mark` refuses a seq the store
doesn't hold yet; if it does, say so in your reply and leave the app unmarked.

## 6. End quietly when there's nothing to do

Most digests are routine: a workout done as planned, a study session. If nothing
in the digest is worth acting on, mark the items, reply with one short line
("nothing to act on: 1 workout as planned, 1 nihongo session"), and stop. Don't
message anyone, and don't change anything. A routine session still gets its one
`learned` line if it is the day's first; the wiki waits for a pattern.

## Weekly review

On Sunday evening (Tokyo) the timer sends "Eva intake, weekly review, run N"
with the output of `eva_store.py review`: eight weeks of workouts, vitals
against the 68 kg goal, Japanese streaks and weak spots, reading topics, and
rule-based **How Eva can help** candidates, goals first. The numbers are
computed; the candidates are only rules, so judge each one against what you
know (a known holiday, an injury he already told you about).

1. Bring each trend page in [wiki-pages.md](wiki-pages.md) up to date: its
   **Now** section from the review, one line for the week in its **History**,
   and its **How Eva can help** notes, in your own words, only the ones that hold.
2. Append one line to `log.md` (`## [date] update | Weekly intake review`).
3. `learned --run N` one line: the single most important thing this week.
4. No marking, no routine change from the review alone, no message to Michael.
   The notes reach him through the next brief or check-in.

## When to say something

Only for something Michael would want to hear before his next check-in: a
second joint-pain session in a few days, or a routine you just changed. Post one
line in `#eva-direct` with the `eva-desk-slack` skill's `post` command, and
don't mention the desk. Everything else waits for the next conversation.

## Your reply

The script logs your reply in its journal and keeps it with the run in the
store. Keep it to one or two lines: what you did, or that there was nothing
to do.
