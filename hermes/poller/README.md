# eva-poll: how app data reaches hermes

`eva_poll.py` runs every 15 minutes on the hermes host (orbit-python) from a
systemd user timer. It asks each of Eva's apps what changed since it last looked,
and starts a hermes run only when something is new. A quiet tick is one GET per
app and no LLM. It replaces the Jester intake cron job (ASC-68, ASC-77).

Design: `docs/superpowers/specs/2026-11-29-app-data-to-hermes-design.md`, "The poller".
The hermes side is `hermes/skills/eva-intake/`.

```
timer ─▶ eva_poll.py ─▶ GET /api/eva/changes?after=<cursor>   (each app, ≤500 items/tick)
             │ nothing new → exit 0
             │ new → digest (counted and grouped in code; raw items share a 40 KB budget)
             ▼
         POST 127.0.0.1:8642/v1/chat/completions  (X-Hermes-Session-Key: eva-intake)
             │ 200 → save cursors (atomically)
             │ anything else → keep cursors, so the same rows come back next tick
```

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

## Keys (`~/.hermes/.env`)

An app without a key isn't polled. Trove also needs its URL.

| app | key | base URL (default) |
|---|---|---|
| cadence | `EVA_APP_KEY` (already there) | `CADENCE_BASE_URL` (already there) |
| nihongo | `NIHONGO_EVA_API_KEY` | `NIHONGO_EVA_URL` (`https://spruce-cedar.exe.xyz`) |
| trove | `TROVE_EVA_API_KEY` (already there) | `TROVE_EVA_URL`, no default (already there: `https://trove.int.exe.xyz`, the exe.dev VM-to-VM integration, so the share stays private). Trove is skipped unless both are set. |

hermes: `API_SERVER_KEY` and `API_SERVER_PORT`, which are already there for the desk.

## Install on orbit-python

```bash
# from this repo
ssh orbit-python.exe.xyz mkdir -p .hermes/eva-poll .config/systemd/user
scp hermes/poller/eva_poll.py orbit-python.exe.xyz:.hermes/eva-poll/eva_poll.py
scp hermes/poller/eva-poll.{service,timer} orbit-python.exe.xyz:.config/systemd/user/
scp -r hermes/skills/eva-intake orbit-python.exe.xyz:.hermes/skills/

ssh orbit-python.exe.xyz
hermes gateway restart                       # the skill list is cached in-process
python3 ~/.hermes/eva-poll/eva_poll.py status            # which apps have keys
python3 ~/.hermes/eva-poll/eva_poll.py --init cadence --from 2026-11-08
python3 ~/.hermes/eva-poll/eva_poll.py --init nihongo --from 2026-11-08
python3 ~/.hermes/eva-poll/eva_poll.py --dry-run         # the digest the first tick will send
export XDG_RUNTIME_DIR=/run/user/$(id -u)                # non-interactive ssh has no user bus otherwise
systemctl --user daemon-reload && systemctl --user enable --now eva-poll.timer
journalctl --user -u eva-poll -n 50
```

`--init APP --from DATE` sets the cursor to just before the app's first item on
or after that date (UTC midnight). Don't start at 0, which would replay every
workout ever logged. Don't start now either: that drops what Jester never
delivered. A few weeks back gives Eva the recent history once.

## Tests

```bash
cd hermes/poller && python3 -m unittest -v test_eva_poll
```
