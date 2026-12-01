# eva-poll: how app data reaches hermes

`eva_poll.py` runs every 15 minutes on the hermes host (orbit-python) from a
systemd user timer. It asks each of Eva's apps what changed since it last looked,
and starts a hermes run only when something is new. A quiet tick is one GET per
app and no LLM. It replaces the Jester intake cron job (ASC-68, ASC-77). Jester was retired on
2026-11-30 (ASC-80).

Design: `docs/superpowers/specs/2026-11-29-app-data-to-hermes-design.md`, "The poller".
The hermes side is `hermes/skills/eva-intake/`.

```
timer ─▶ eva_poll.py ─▶ GET /api/eva/changes?after=<cursor>   (each app, ≤500 items/tick)
             │ every fetched item → store (eva.db + archive); a failed write leaves
             │   that app out of the digest and its cursor where it was
             │ nothing new → exit 0
             │ new → digest (counted and grouped in code; raw items share a 40 KB budget)
             ▼
         POST 127.0.0.1:8642/v1/chat/completions  (X-Hermes-Session-Key: eva-intake)
             │ 200 → save cursors (atomically)
             │ anything else → keep cursors, so the same rows come back next tick
```

## Goals: Cadence → the kitchen board (ASC-90)

Cadence owns each person's nutrition goal (a daily calorie goal and a PFC split
in whole percents adding up to 100); the board's meal planner keeps a read-only
copy and plans to it. Every tick, after the feeds:

1. `GET <board>/api/eva/meals` (bearer `WALLBOARD_TOKEN`): `cadence` maps each
   board person to their Cadence user id (the board's `CADENCE_PEOPLE`), and
   `targets` is the board's copy.
2. For each person, Cadence's `GET /api/food/goals?user_id=<id>` (the Eva key)
   and read `current`.
3. When it differs from the board's copy, `PUT <board>/api/eva/meals/targets/<who>`
   `{kcal, protein, fat, carbs}`; when `current` is null or lacks any of
   `calories`, `protein_pct`, `fat_pct`, `carbs_pct`, `DELETE` it (the board
   shows "No target"). Grams are never converted into a goal.

A plain sync: hermes is not woken for it. A person whose goal can't be read
keeps their board target; the others still sync. Failures are the `goals`
target in `status.json`, alerted like the others. Skipped without
`WALLBOARD_TOKEN` (`WALLBOARD_URL` defaults to `https://eva-board.exe.xyz`) or
the Cadence key.

## State: `~/.hermes/eva-poll/`

| file | written by | what |
|---|---|---|
| `cursors.json` | poller, only after hermes answers 200 | `{app: seq}`: the next tick asks for items after this |
| `handled.json` | the eva-intake skill (`eva_poll.py mark`) | `{app: seq}`: the highest item hermes has acted on. The poller drops items at or below it, so a redelivery (hermes acted, but its 200 was lost) repeats nothing. It only ever goes up. |
| `status.json` | poller | per app and for `hermes`: `last_success`, `last_error`, `last_error_at`, `failing_since`, `alerted`, `cursor` |

A target that has failed for 2 hours (8 ticks) gets one line in `#eva-direct`
through `eva_slack.py post`. It gets one more line when it recovers, and nothing
in between. The line doesn't mention the desk, so it isn't spoken. Any failure
exits non-zero, so `systemctl --user status eva-poll` and the journal show it.

The summary lines always go in. Raw items share `RAW_BUDGET_CHARS` (40 KB), and
the digest names any it leaves out, because hermes truncates a very long message
without saying so: the first live backfill (196 KB) lost its whole Trove section.

## The store: `~/.hermes/eva-poll/store/` (ASC-83)

`eva_store.py` keeps every item the poller fetched, so Eva can look back and
reason about trends instead of forgetting each digest once it's read. Standard
library `sqlite3`; nothing leaves the host.

| path | what |
|---|---|
| `eva.db` | SQLite, WAL, page cache capped at 8 MB. `events` is append-only (triggers refuse UPDATE and DELETE), deduped on `(app, seq)`. A wrong event gets a row in `corrections` (newest wins; no replacement voids it), and everything reads the `effective_events` view. `daily_summary` and `weekly_summary` are rebuilt per tick only for the dates it touched. `runs` and `learnings` hold each tick and weekly review: the digest summary, hermes' reply, and the skill's one-line takeaways. |
| `archive/YYYY-MM/<app>.jsonl.gz` | every newly stored raw item, appended per tick (by ingest month). The DB can be rebuilt from it: `eva_store.py rebuild`. |
| `backup/eva-YYYY-MM-DD.db` | a daily copy through the SQLite backup API, taken by the first tick of the day along with `PRAGMA optimize`; the last 7 are kept. |

Order of a tick: fetch → store → digest → hermes → cursors. `mark` refuses a
seq the store doesn't hold, so nothing is marked handled before it is stored.
Each wake is a `run`; its id is in the digest's first line, so the skill
records its takeaways against it.

Why SQLite: the writes are small append-only batches every 15 minutes and the
reads are recent windows and weekly rollups, a few tens of thousands of rows a
year. A server DB would cost memory for nothing; plain JSON files make windowed
queries slow; DuckDB can read the archive or this file later if the analysis
grows.

```bash
S=~/.hermes/eva-poll/eva_store.py
python3 $S recent nihongo --days 30      # what happened, per day, plus the total
python3 $S review                         # trends + "how Eva can help" notes
python3 $S last-run                       # what the last run saw and learned
python3 $S correct cadence 1042 --reason "…" --data '{…}'   # or --void
python3 $S stats
```

The weekly review (`eva-review.timer`, Sunday 20:00 Tokyo) runs
`eva_poll.py review`: it computes the trends and sends them to hermes as
"Eva intake, weekly review", and the eva-intake skill writes them into the wiki
pages listed in `skills/eva-intake/wiki-pages.md`.

## Keys (`~/.hermes/.env`)

An app without a key isn't polled. Trove also needs its URL.

| app | key | base URL (default) |
|---|---|---|
| cadence | `EVA_APP_KEY` (already there) | `CADENCE_BASE_URL` (already there) |
| nihongo | `NIHONGO_EVA_API_KEY` | `NIHONGO_EVA_URL` (`https://spruce-cedar.exe.xyz`) |
| trove | `TROVE_EVA_API_KEY` (already there) | `TROVE_EVA_URL`, no default (already there: `https://trove.int.exe.xyz`, the exe.dev VM-to-VM integration, so the share stays private). Trove is skipped unless both are set. |
| board (goals sync) | `WALLBOARD_TOKEN` (already there for the board skills) | `WALLBOARD_URL` (`https://eva-board.exe.xyz`) |

hermes: `API_SERVER_KEY` and `API_SERVER_PORT`, which are already there for the desk.

## Install on orbit-python

Install and update with the repo's install script, not scp (the
`hermes-install` Claude Code skill, `.claude/skills/hermes-install/SKILL.md`):

```bash
python3 hermes/install.py check poller eva-intake          # read-only: what differs, which keys are missing
python3 hermes/install.py install poller eva-intake --yes  # copy, daemon-reload, restart, verify
```

On a host that has never had the poller, install also enables `eva-poll.timer`
and `eva-review.timer`. Before the first tick, set the cursors by hand (the
script prints this step, because the dates are a choice):

```bash
ssh orbit-python.exe.xyz
python3 ~/.hermes/eva-poll/eva_poll.py status            # which apps have keys
python3 ~/.hermes/eva-poll/eva_poll.py --init cadence --from 2026-11-08
python3 ~/.hermes/eva-poll/eva_poll.py --init nihongo --from 2026-11-08
python3 ~/.hermes/eva-poll/eva_poll.py --dry-run         # the digest the first tick will send
journalctl --user -u eva-poll -n 50                      # needs XDG_RUNTIME_DIR=/run/user/$(id -u) over non-interactive ssh
```

Adding the store to a poller that is already running (ASC-83) was an install
of `poller` and `eva-intake`, then `systemctl --user enable --now eva-review.timer`,
then filling the store with history. A backfill touches no cursor and wakes no one:

```bash
python3 ~/.hermes/eva-poll/eva_poll.py backfill cadence
python3 ~/.hermes/eva-poll/eva_poll.py backfill nihongo
python3 ~/.hermes/eva-poll/eva_poll.py backfill trove
python3 ~/.hermes/eva-poll/eva_poll.py review --dry-run   # the first weekly review, printed
```

`--init APP --from DATE` sets the cursor to just before the app's first item on
or after that date (UTC midnight). Don't start at 0, which would replay every
workout ever logged. Don't start now either: that drops what Jester never
delivered. A few weeks back gives Eva the recent history once.

## Tests

```bash
cd hermes/poller && python3 -m unittest -v
```
