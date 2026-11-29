---
name: eva-intake
description: Use when a message starts "Eva intake, tick …". It is a digest of what changed in Michael's apps (Cadence workouts and vitals, nihongo-practice Japanese reviews, later Trove reading), sent by the eva-poll timer. Covers what each kind of item means, what to do with it, how to skip items already handled, and when to end without doing anything.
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

Each app is the only copy of its own data. Nobody else is going to interpret
these events, so this run is where Eva learns what Michael actually did.
Counting is the script's job; meaning is yours.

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

### cadence: workouts and vitals (https://cadence-fitness.exe.xyz)

Cadence has no coaching logic of its own. Eva owns all the tuning, and these
events are how she senses what Michael did. All dates in `data` are local
calendar dates. `user_id` is the Cadence account: only Eva-coached accounts
(today only Michael's) appear here.

| kind | what it means | what Eva does |
|---|---|---|
| `workout_logged` | A session saved: `status` completed / partial / missed / swapped, `session_type`, `duration_minutes`, `rounds_completed`, `rating` 1–5, `readiness` great / tired / joint_pain, `swap_reason`, `variant` primary / fallback / swapped, `day_context`, `routine_version`. | Upsert by `log_id`: a re-save of the same day replaces the earlier one, and the latest `occurred_at` wins (the summary already folds re-saves in). A `fallback` on an office day is recorded as `partial`, which is constrained adherence, not a miss. |
| `milestone` | A 7, 14 or 30-day streak of planned days done. | A positive consistency signal, and a reason to consider progression, within the joint constraint. |
| `routine_reverted` | Michael pressed Revert on a routine Eva pushed: `from_version` was rejected, and `to_version` is active again. | **Important.** Don't re-apply that change. Remember what it was and that he didn't want it. Ask why before tuning in that direction again. |
| `session_delayed` | A session pushed back a day (`from_date` → `to_date`; `negated_*` is what the target day lost). | A timing adjustment, not a skip. One delay means nothing. A pattern (the same weekday, the same session type) is a reason to move that session. |
| `session_delay_reverted` | The matching delay (`delay_id`) was undone. | Cancel whatever you drew from that delay. |
| `health_logged` | Vitals for `entry_date`: weight, BP, pulse, sleep minutes and quality. Any field may be missing. | Recovery and readiness context, not adherence. Trends matter, single readings don't. Short or poor sleep together with `readiness: tired` supports easing load. |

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

### nihongo: Japanese study (https://spruce-cedar.exe.xyz)

| kind | what it means | what Eva does |
|---|---|---|
| `review_logged` | One card graded: `result` got_it / missed, `skill` (vocab, grammar, particle, conjugation, reading, listening, explain, kanji), `front` and `meaning` (name the card by these), `box_before` → `box_after` (the Leitner box), `total_reviews` / `total_missed`, `suspended`, `session_id`. | Notice where he's weak: cards missed repeatedly, a skill that keeps scoring low, and lapses on mature cards (box 3+ → 1, which the summary lists). `suspended: true` means 8 or more lifetime misses, so the card has dropped out of rotation and is worth a different approach. Also notice whether he studied at all, and how much. |
| `milestone` | A 7, 14 or 30-day study streak, on `session_date`. | Worth acknowledging the next time you talk to him. |

Leitner boxes go 1→1 day, 2→3 days, 3→7 days, 4→14 days, 5→30 days. `0 → 1` is a
first exposure and `3 → 4` is a promotion. Don't relay every review: one session
is one line in your memory ("Sun 29 Nov: 42 reviews, 83%; still missing 食べる
and the て-form of 行く"), plus any weak spot that has become a pattern.

### trove: saved reading (when it joins)

`saved` (something he saved, with its summary and topics) and `read` (an entry in
the reading log). Note what he's reading about. It's context for conversation,
not a task.

### Anything else

An app or kind not listed here: note it, don't act on it, and mention it in your
reply so the skill can be updated.

## 3. Record what you learned

Write durable takeaways to memory: patterns, weak spots, streaks, a rejected
routine change, a joint-pain run. Don't write one row per event. The apps keep
the events, and `GET /api/state` (Cadence) reconciles current state when you
need it.

## 4. Mark the items handled

Do this last, once everything you decided to do is done:

```bash
python3 ~/.hermes/eva-poll/eva_poll.py mark cadence <highest cadence seq> nihongo <highest nihongo seq>
```

Mark only the apps in this digest, each with the highest `seq` you handled
(for an app whose raw items were left out in part, that is the highest seq in
its `## app (seq a–b)` heading). If
part of the work failed, for example a routine write that didn't verify, don't
mark that app. It will come back next tick.

## 5. End quietly when there's nothing to do

Most digests are routine: a workout done as planned, a study session. If nothing
in the digest is worth acting on, mark the items, reply with one short line
("nothing to act on: 1 workout as planned, 1 nihongo session"), and stop. Don't
message anyone, and don't change anything.

## When to say something

Only for something Michael would want to hear before his next check-in: a
second joint-pain session in a few days, or a routine you just changed. Post one
line in `#eva-direct` with the `eva-desk-slack` skill's `post` command, and
don't mention the desk. Everything else waits for the next conversation.

## Your reply

The script logs your reply in its journal and nothing else reads it. Keep it to
one or two lines: what you did, or that there was nothing to do.
