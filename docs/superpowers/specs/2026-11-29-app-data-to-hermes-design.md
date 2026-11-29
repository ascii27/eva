# How app data reaches hermes: Cadence, nihongo-practice, Trove

Linear: ASC-68. Status: **brainstorm — proposed, not approved.** Nothing here is built. It records what exists today, weighs the three options from the ticket, and recommends one, so the build tickets can be cut from it.

## The problem as reported

The hermes intake job polls the hermes-jester relay roughly every 30 minutes, and only bookmarks come through. Japanese practice and Cadence workout submissions are not clearly reaching hermes.

## What exists today (read from the code, 2026-11-29)

**Both apps already push to Jester.** The pipe from the apps to the queue is built. What isn't clear is what hermes does with the queue.

| | Cadence (`~/dev/cadence-fitness`) | nihongo-practice (`~/dev/nihongo-practice`) | Trove (`~/dev/trove`) |
|---|---|---|---|
| Host | cadence-fitness.exe.xyz | spruce-cedar.exe.xyz | trove-app.exe.xyz |
| Sends to Jester? | Yes. Type `cadence_event` | Yes. Type `nihongo_event` | **No.** No Jester or hermes code at all |
| Event kinds | `workout_logged`, `milestone`, `routine_reverted`, `session_delayed`, `session_delay_reverted`, `health_logged` | `review_logged`, `milestone` | — |
| Delivery | Durable outbox, written in the same transaction as the user action. Drained every 60 s with backoff, at-least-once, 5 attempts, then `failed` with only a log line (`backend/app/services/outbox.py`) | **Fire-and-forget**: after commit, not awaited, no retry, no outbox. A Jester outage loses events, and the only trace is `console.error` (`server/src/services/hermes.ts`) | — |
| When unconfigured | Not a clean no-op. `JesterNotConfigured` counts as a failed attempt, so events burn their retries and end up `failed` | A clean no-op | — |
| Failure visible to Michael? | No. Settings has only static text | No | — |
| Write-back from Eva | Yes, direct to the app: `PUT /api/routine`, `PATCH /api/goals`, `GET /api/state` with `Bearer EVA_APP_KEY` | Planned (an Eva trainer API, in the Jul 2 lessons spec), not built | — |
| Read API a poller could use | Only `/api/state` and `/api/exercises` take the Eva key. Session and vitals lists need user auth. Limit/offset only, no cursor | Everything sits behind one shared `x-passcode`. No review-history list and no cursor | No app auth at all, only exe.dev's private share. No cursor |

**Jester** (`~/dev/hermes-jester`, lectern-queenside.exe.xyz) is a typed inbox. A type is registered with a JSON Schema, and senders `POST /api/item/{type}` with a write-scoped bearer key. Hermes reads `GET /api/items?unread=true&type=&since=&limit=` with a read-scoped key, oldest first, and acks with `POST /api/items/ack`. `GET /api/discover` describes every type. It has **no leases, retries, attempt counts or dead letters**. An item nobody acks stays unread forever, and the only sign is the dashboard's Unread count.

**The intake job** runs in hermes on `orbit-python.exe.xyz`. Its definition was not readable from this checkout. That gives two likely causes for the symptom, which still need checking against the job:

1. **The job filters by type.** If it calls `GET /api/items?type=<bookmark type>`, or its prompt only knows what to do with bookmarks, then `cadence_event` and `nihongo_event` are never read. They stay unread and nothing complains.
2. **Oldest-first paging can starve the feed.** If the job reads unread items of *every* type but acks only the ones it understands, the unacked Cadence and nihongo items pile up at the head of the feed. Every `limit`-sized page then fills with them, and newer items, bookmarks included, stop coming back at all.

Either way the fix is in the consumer, not in the apps. Neither app needs a new API to fix the symptom.

**Precedent.** The chores ledger (ASC-24, `2026-11-16-chores-ledger-design.md`) looked at Jester and chose "hermes polls the board" instead. The board already had a hermes-facing API, and the data has one writer per kind.

## The options

### 1. Push: apps call a hermes endpoint directly

Hermes' only inbound surface is its API server, which is `POST /v1/chat/completions`. Every push would be a **full agent run**, with hermes' ~20k-token persona prefix, its tools and its latency (see CLAUDE.md, "The hermes brain"), spent on a workout log. There is no queue, so a hermes restart or a long-running turn drops the event unless the sender retries, and nihongo does not retry. It also gives each app a credential to hermes' main agent endpoint, a much wider door than "submit one typed item". **Rejected.** Jester exists to avoid exactly this, and both apps already speak to it.

### 2. Pull: hermes polls each app

Each app stays the source of truth, which is the right instinct. The problem is that event-shaped data has no read API to poll. Every app would need a new key-authed list endpoint with a `since` cursor, and hermes would keep three cursors in three places. Cadence would need its session and vitals lists opened to the Eva key. nihongo would need a review-history endpoint and auth other than the shared passcode. Trove would need app-level auth for the first time. That rebuilds Jester's `unread`/`since`/`ack` three times. **Rejected for events.** Kept for *state*: see below.

### 3. Hybrid: scheduled pull plus a "something changed" ping

This buys latency nobody here needs. A workout or a review session is a coaching signal, so a 30-minute delay costs nothing. The ping would also need the same inbound hermes endpoint as option 1. **Rejected** until there is data whose value decays within minutes.

## Recommendation

**Keep Jester, and fix the consumer.** Jester is already option 1 with a queue in front of it: authenticated, schema-checked, durable. That answers the ticket's own objection to push ("no queue, so senders must retry"). The work is on the hermes side plus two small sender fixes.

The rule that falls out of this, for every app now and later:

| Kind of data | Path | Example |
|---|---|---|
| **Events**: something happened | App → Jester → hermes intake | `workout_logged`, `review_logged` |
| **State**: what is true now, owned by the app | Hermes reads the app's API when it needs it, with a per-app key | Cadence `GET /api/state`, the board's chores activity |
| **Writes back**: Eva changes something | Hermes → the app's API directly, with that app's key | Cadence `PUT /api/routine` |

Jester carries data one way only, app to hermes. It never relays writes.

### 1. Intake job: read every type, dispatch, ack only what was handled

- Poll `GET /api/items?unread=true` with **no `type=` filter**, paging until empty.
- Dispatch by type to one skill per app: the existing bookmark handling, a new `eva-cadence-intake`, and a new `eva-nihongo-intake`. Each skill reads its app's contract (`cadence-fitness/docs/cadence-event-contract.md`, `nihongo-practice/docs/hermes-type.md`), which also covers dedupe, since Cadence is at-least-once.
- **Ack only after the handler succeeded.** An item of an unknown type, or one whose handler failed, is *not* acked and is reported (next section). It is not silently skipped.
- Use `GET /api/discover` at the start of each run to learn the registered types. A new type with no handler then shows up as an alarm the first time an item of it arrives, rather than quietly piling up.
- Following ASC-24, the deterministic part (fetch, page, group by type, ack a list of ids) is a script, `eva_jester.py`, beside the skill. The agent reasons about what the events *mean*, not about paging. The script reads the Jester read key from `~/.hermes/.env` itself, as `eva_slack.py` does for Slack (ASC-49), so no curl pipe trips tirith.

### 2. Failure visibility: one place, and it speaks up

The gap today is that every failure is a log line on some VM. Proposed:

- **Jester:** add `GET /api/health/backlog` with unread count and **oldest unread age per type**. That single number exposes both the "type never consumed" and the "starved feed" cases.
- **Intake job:** if any type's oldest unread item is older than a threshold (say 2 h, four missed runs), hermes says so once in `#eva-direct`, and again only if it gets worse.
- **Cadence:** surface `failed` outbox rows (count and last error) on the Settings page in place of the static "streamed to Jester" text. Fix the unconfigured case so it is a no-op that says so, rather than five failed retries.
- **nihongo:** give it the Cadence treatment, a small outbox table written in the review's transaction plus a drain loop. It's the one sender that loses data when Jester blips. (The Jun 28 spec chose fire-and-forget deliberately; this reverses that, and the reason is this ticket.)

### 3. Trove

Trove has no outbound path and no auth. Treat it like the board: **hermes reads it**, when it wants to know what Michael saved or read, through a key-authed read endpoint that Trove would need to add (`GET /api/items?since=`, `GET /api/log?since=`). It should not push every save into Jester. Saves are *state* Trove owns, and Michael rarely needs hermes to react to one within 30 minutes. One open question: if bookmarks already reach Jester today, something other than Trove is sending them. Find it and decide whether it stays.

## Answers to the ticket's open questions

- **Does the Jester relay stay?** Yes, as the single inbound queue for events. It gains a backlog endpoint. It does not grow retries or dead letters, because the consumer acking only on success, plus the oldest-unread alarm, covers that.
- **Which apps expose read APIs today?** For state, only Cadence (`/api/state` with the Eva key). None has an event-history API with a cursor. That's why events go through Jester.
- **Auth model for an inbound endpoint.** There is no new inbound hermes endpoint. Senders keep Jester's per-sender, write-scoped bearer keys (one key per app, so one can be revoked alone). Hermes holds one read-scoped key. Each app that accepts writes from Eva has its own Eva key (Cadence's `EVA_APP_KEY` pattern).
- **Retry and failure visibility.** Senders retry through an outbox (Cadence today, nihongo to add). Hermes acks only on success. Jester's oldest-unread age per type is the one alarm, raised by hermes in `#eva-direct`.

## Before building: check the live job

1. On orbit-python: read the intake cron job's definition and prompt (`hermes cron list`, or wherever it is defined) and confirm which of the two causes applies.
2. In the Jester UI (`/ui/items`, or the dashboard Unread count) check the unread `cadence_event` and `nihongo_event` counts and the oldest item's date. Then the backlog can be processed once rather than lost.
3. Find out what currently writes bookmarks into Jester.

## Proposed build tickets

1. hermes: intake job reads all types, `eva_jester.py`, Cadence and nihongo intake skills, ack on success, and the oldest-unread alarm (this repo's `hermes/skills/`).
2. hermes-jester: `GET /api/health/backlog`.
3. nihongo-practice: outbox and drain for `nihongo_event`.
4. cadence-fitness: surface failed outbox rows, and make the unconfigured case a no-op.
5. trove: key-authed read endpoints with `since`, plus an `eva-trove` skill. Lowest priority.
