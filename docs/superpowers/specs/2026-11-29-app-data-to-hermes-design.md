# How app data reaches hermes: retire Jester, poll the apps

Linear: ASC-68. Status: **direction decided 2026-11-29 (Michael): deprecate hermes-jester. A 15-minute poll fetches from each app, and each app protects its feed with its own API key.** Built and rolled out; Jester was retired on 2026-11-30 (see Migration). This doc was the contract the build tickets worked from.

## Why

The hermes intake job polls the hermes-jester relay about every 30 minutes, and only bookmarks come through. Japanese practice and Cadence workouts are not clearly reaching hermes. Reading the code showed:

- **Both apps already push to Jester.** Cadence sends `cadence_event` through a durable outbox. nihongo-practice sends `nihongo_event` fire-and-forget: no retry, so a Jester outage loses events silently. Trove has no Jester or hermes code at all.
- **Jester can't show a failure.** It has no leases, retries or dead letters. An item nobody acks stays unread forever, and the feed is oldest first, so a pile of unacked items of one type can crowd every page. The likely cause of the symptom is an intake job that understands only bookmarks, which Jester has no way to reveal.
- **The apps already keep the data.** A workout, a review and a save are each a row in the app's own database. Jester holds a second copy of the same thing, plus its own service, keys, schemas and VM.

Pulling straight from the apps removes the service and the silent loss together. It is the same choice the chores ledger made (ASC-24, `2026-11-16-chores-ledger-design.md`: "No jester queue … polling it is enough").

## Goals

- **One owner per dataset.** Each app is the source of truth for its own data and the only copy of it.
- **No LLM run unless something arrived.** The poll is plain code. A quiet tick costs three HTTP GETs.
- **Nothing lost, nothing silent.** A missed tick is caught up on the next one. An app that stays unreachable is reported in `#eva-direct`.
- **Each app's API is closed to the world**, except a narrow read-only feed behind a key that only hermes holds.

## Non-goals

- No push to hermes, and no "something changed" ping. A 15-minute delay costs nothing for coaching signals.
- No new writes. Eva's write-backs keep going straight to each app (Cadence's `PUT /api/routine` with `EVA_APP_KEY`). This design is only about reads.
- No real-time anything.

## Architecture

```
 orbit-python (hermes VM)
 ┌───────────────────────────────────────────────┐
 │ systemd timer, every 15 min                    │
 │   eva_poll.py  (no LLM)                        │
 │     for each app: GET /api/eva/changes?after=N │──▶ cadence-fitness.exe.xyz
 │     nothing new? exit                          │──▶ spruce-cedar.exe.xyz (nihongo)
 │     new rows? build a digest ──┐               │──▶ trove-app.exe.xyz
 │                                ▼               │
 │   hermes API server (localhost) — one agent run│
 │     skill: eva-intake                          │
 │   200 → save cursors                           │
 └───────────────────────────────────────────────┘
```

### The feed contract (the same in all three apps)

```
GET /api/eva/changes?after=<seq>&limit=<n ≤ 200>
Authorization: Bearer <app's Eva key>

200 {
  "items": [ { "seq": 1042, "kind": "workout_logged", "occurred_at": "2026-11-29T07:12:00Z", "data": { … } }, … ],
  "next": 1042,       // pass as `after` next time; equals `after` when there are no items
  "more": false       // true → call again straight away
}
```

- **`seq` is an integer that only goes up**, taken from an autoincrement row id the app already has (or adds). It's not a timestamp: two rows in the same millisecond, or a clock step, would make a timestamp cursor skip or repeat rows.
- **Out-of-order commits.** In Postgres (nihongo), a lower `bigserial` id can commit *after* a higher one, so a cursor could step past it. The feed returns only rows committed more than 60 s ago, which closes that window for a single-user app. SQLite serialises writes, so Cadence and Trove don't have the problem, but they apply the same rule so all three behave alike.
- **Read-only, and gated per app on what Eva may see.** Cadence returns only users with `eva_coached`, as it does today when enqueuing.
- `kind` and `data` keep the event vocabulary the apps already use (`docs/cadence-event-contract.md`, `nihongo-practice/docs/hermes-type.md`), so the hermes skill's reading of them carries over.

### The key

- Each app reads one env var holding a long random key. The value is the same secret hermes holds for that app, stored in `~/.hermes/.env` on orbit-python. Cadence already has `EVA_APP_KEY` and reuses it. nihongo and Trove add `EVA_API_KEY`.
- The key is accepted **only on `/api/eva/*`**. It is not a second passcode for the whole app.
- Compared in constant time (`hmac.compare_digest` / `crypto.timingSafeEqual`).
- **Unset key → the Eva routes return 503 and are closed.** They never fall open. Cadence's `eva_app_key` currently defaults to a dev value, which has to go.
- Rotating a key is a manual edit of both env files. It's rare, and three keys don't justify anything fancier.

### Per app

**Cadence** (`~/dev/cadence-fitness`). The outbox table `outbox_events` is already an event log written in the same transaction as the user action, so it becomes the feed:
- Add an integer `seq` (a migrated autoincrement column, since SQLite can't add one with `ALTER`).
- Serve rows ordered by `seq`.
- Stop draining. Delete `services/jester.py` and the drain worker, and drop `status`/`attempts`/`next_attempt_at`/`last_error` once nothing reads them.
- Events are never deleted.
- The `eva_coached` gate at enqueue stays.
- Change the Settings page text from "streamed to Jester" to "Eva reads your progress".

**nihongo-practice** (`~/dev/nihongo-practice`). The `reviews` table (a `bigserial` id, one row per grade) is the log:
- `review_logged` items are served from it, joined to the item for `front`, `meaning` and skill.
- `milestone` (7, 14 and 30-day streaks) has no row today. Add a small `eva_events` table written in the review's transaction when a streak crosses a threshold, and merge it into the feed. That gives the feed one `seq` space across both tables, which means one table (`eva_events` holding both kinds) or a view with a shared sequence. The builder picks.
- Delete `server/src/services/hermes.ts`, `scripts/hermes-type.mjs` and the `HERMES_*` env vars.
- The new key sits beside the passcode middleware, not inside it.

**Trove** (`~/dev/trove`). Saves and the reading log:
- `kind: saved` comes from `items` in the saved and bookmark lanes (feed and X items stay out), and `kind: read` from the reading log.
- An item enters the feed only once its enrichment has finished or failed, so hermes sees the summary and topics rather than a bare URL. The cursor must never step past an item still being enriched. So `next` stops at the first unfinished item, and a later tick picks up from there.
- **Open question that blocks Trove: reachability.** Trove has no app-level auth. It is reachable only through exe.dev's private share, and every route behind it is open. Making the share public for hermes would expose all of Trove, not just `/api/eva/*`. Before building, find out whether orbit-python can reach trove-app VM-to-VM without the public proxy. If it can't, Trove needs auth on every route first, which is a bigger ticket. Cadence and nihongo are already public and don't have this problem.

### The poller (`hermes/poller/` in this repo)

`eva_poll.py`, run by a systemd user timer on orbit-python every 15 minutes. Plain Python with no agent, like `eva_slack.py` (ASC-49). It reads keys from `~/.hermes/.env` itself.

1. Load cursors from `~/.hermes/eva-poll/cursors.json`, one per app.
2. For each app, page `GET /api/eva/changes` until `more` is false, capped at 500 items per app per tick. Whatever is left waits for the next tick.
3. **Nothing new from any app → exit.** No LLM.
4. **Build a digest in code, not in the agent.** For example, 42 nihongo reviews become "nihongo: one session, 42 reviews, 35 got it; missed: …; by skill: …", with the raw items attached. Counting and grouping are code; meaning is the agent's job (the ASC-24 rule).
5. POST the digest to hermes' API server on localhost. Use `X-Hermes-Session-Key: eva-intake` and a fresh `X-Hermes-Session-Id` per tick, so intake stays out of Michael's transcript. The message names the `eva-intake` skill.
6. **Save the new cursors only after hermes returns 200**, written atomically (tmp file then rename). A crash before that redelivers the same rows next tick. The skill dedupes on `(app, seq)`, so the redelivery repeats nothing.
7. Per app, record the last success and last error in `~/.hermes/eva-poll/status.json`.

**Failure visibility.** If an app has failed for 2 hours (8 ticks), or the hermes run has failed for 2 hours, the poller posts one line to `#eva-direct` through `eva_slack.py post`. It posts once on failing and once on recovering, nothing in between. The poller exits non-zero on any failure, so `systemctl --user status eva-poll` and the journal show it as well.

**The skill** (`hermes/skills/eva-intake/`): what each kind means and what Eva does with it, taken from the two apps' existing contract docs. Examples: retune Cadence's routine after a pattern of delays, remember nihongo weak spots, note saved reading. It also covers the `(app, seq)` dedupe, and says that a digest with nothing worth acting on ends quietly.

**Why not hermes' own cron?** Its jobs are agent runs. Starting one every 15 minutes to discover there's nothing new is exactly the LLM session this design avoids. If hermes cron gains a script-only pre-check, the timer can move there.

## Migration

1. **Before anything: read the old intake job** on orbit-python and find **what writes bookmarks into Jester** (it isn't Trove). That writer moves to whichever app owns the data, or Trove's feed covers it.
2. Ship the Cadence and nihongo feeds and keys. Senders keep pushing to Jester for now.
3. Ship the poller and `eva-intake`. Set each cursor's starting point by hand with `eva_poll.py --init <app> --from <date>`. Starting at 0 would replay every workout ever logged. Starting "now" would drop whatever Jester never delivered. A date a few weeks back gives Eva the recent history once, and the dedupe makes the overlap harmless.
4. Run both paths for a few days. Then disable the old intake job and remove the senders (Cadence's drain and `jester.py`, nihongo's `hermes.ts`).
5. Trove, once the reachability question is answered.
6. Retire Jester: stop `jester.service`, archive the repo, delete the lectern-queenside VM. **Ask Michael before deleting the VM.** Its database is the only copy of anything it never delivered.

### Jester retired (ASC-80, 2026-11-30)

- **Senders at shutdown.** nihongo's sender was gone (ASC-79); its last attempts were 422s on Nov 29. The bookmark writer (`michael-iphone`) had been silent since Jul 10. The intake reader stopped on Nov 29 when its cron job was paused. **Cadence was still sending** (ASC-78 not yet done), so its outbox drain fails against a dead host until that ticket removes it. That loses nothing, because the poller reads Cadence directly.
- **Undelivered items.** At shutdown Jester held 559 items: 2 bookmarks, 56 `cadence_event` and 501 `nihongo_event`. Two were unread, both Cadence `health_logged` entries from Nov 29 and Nov 30. The poller's store already held both (Cadence seq 53 and 54), so nothing was handed to hermes. The 40 nihongo posts Jester rejected with 422 never reached its database, but nihongo keeps them and its feed covers them.
- **Export.** On Michael's Mac at `~/Archive/hermes-jester-2026-11-30/`: `jester.db` (a `.backup` taken after the service stopped, integrity checked), `jester.sql.gz` (a text dump of it), `jester.db.bak-predoc` (the July pre-migration backup), `jester-journal.log` (the service's whole journal), `jester.service` and `vm-code.tgz` (the deployed code, without `.venv` or `.env`). The deployed code matched GitHub.
- **Done.** `jester.service` was stopped and disabled, the `hermes-jester` GitHub repo archived, and the lectern-queenside VM deleted with Michael's OK. The hermes-side leftovers (the paused intake job, `hermes_jester.py` and its token, and stale skill references) are ASC-81.

## Build tickets

The apps come first, then hermes (Michael, 2026-11-29).

1. **ASC-74** (Cadence Fit): `seq` on `outbox_events`, `GET /api/eva/changes`, a closed-by-default `EVA_APP_KEY` with no dev default.
2. **ASC-75** (Nihongo Practice): `eva_events` for milestones, `GET /api/eva/changes`, `EVA_API_KEY`.
3. **ASC-76** (Trove): answer the reachability question, then `GET /api/eva/changes` and `EVA_API_KEY`.
4. **ASC-77** (Eva, blocked by 74 and 75): `hermes/poller/` and `hermes/skills/eva-intake/`, installed on orbit-python and run alongside Jester. It starts by reading the old intake job and finding the bookmark writer.
5. **ASC-78** (Cadence) and **ASC-79** (nihongo), both blocked by ASC-77: remove the Jester senders.
6. **ASC-80** (Eva, blocked by ASC-77): retire Jester. Michael's OK is needed before the VM is deleted.

## Answers to the ticket's open questions

- **Does the Jester relay stay?** No. It is deprecated, and retired once the poll has run alongside it.
- **Which apps expose read APIs today?** None that a poller can use. Cadence's Eva key reaches only `/api/state` and `/api/exercises`. nihongo is all passcode. Trove has no auth. None has a cursor. That's tickets 1, 2 and 4.
- **Auth model.** One key per app, held by hermes, accepted only on `/api/eva/*`, closed when unset. There is no inbound hermes endpoint at all.
- **Retry and failure visibility.** Nothing needs retrying: the apps keep the data, and the cursor only moves after hermes handled a batch. An app or hermes failing for 2 hours is posted once to `#eva-direct`.
