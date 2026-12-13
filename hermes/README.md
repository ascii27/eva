# hermes/ — the Eva-back half

This directory is not device code. It is what runs on (or configures)
**hermes-agent**, kept in this repo so both halves of Eva version together.

The device half is `src/hermes/`.

## The two halves

```
hermes-agent (Eva-back)                    iPhone (Eva-front)
  durable memory, tools, slow work           eyes, ears, mouth, personality
  POST /v1/chat/completions  ◀── errand ──   src/hermes/useErrands.ts
  OpenAI-compatible, bearer auth             returns at once; the answer
                                             lands minutes later, spoken
                                             through the proactive queue
                             ◀── turn ────   src/hermes/useHermes.ts
                                             (the experimental hermes brain)
```

Two invariants. Break either and this stops being one assistant:

1. **hermes is never synchronously on the critical path of a local brain's
   spoken turn.** An errand returns at once and the round settles at local
   speed; the answer is delivered later.
2. **hermes is the sole writer of durable memory.** Two memories would mean two
   Evas who disagree about the week, with Michael as the sync layer — the thing
   this is escaping.

## What hermes has to provide

Just the API server. There is no bespoke endpoint, no queue, no webhook: hermes'
API server is OpenAI-compatible, so the device's existing OpenAI client talks to
it with a different `baseUrl` and two headers.

- `config/api-server.example.env` — the settings, and the one that bites (the
  default bind is loopback, which a phone cannot reach).

## Installing on the hermes host

Everything here runs on `orbit-python.exe.xyz`. Install and update it with
`hermes/install.py` (the `hermes-install` Claude Code skill drives it), never by
hand-copying: it compares by checksum, copies only what differs, leaves tests out,
restarts the gateway once if a skill changed (hermes caches its skill list), and
verifies. `hermes/manifest.json` maps the non-skill parts (the poller and its
units) to their host paths and lists each component's env keys, which are
reported by name only. `~/.hermes/.env` stays managed by hand.

```bash
python3 hermes/install.py check                 # read-only
python3 hermes/install.py install eva-meals     # prints the plan; --yes applies it
python3 hermes/install.py verify
```

## Skills

- `skills/eva-board-bubble/` — Eva's speech bubble on the kitchen board. Also used when the board itself tells hermes the girls ticked chores (ASC-29; `wallboard/server/react.ts`).
- `skills/eva-chores/` — the chores ledger: copies board activity into Notion, pushes chore definitions, records payments, answers allowance questions.
- `skills/eva-events/` — Tokyo events the family picked on the kitchen board: puts them on the family calendar, or takes them off, and reports back to the board.
- `skills/eva-desk-sleep/` — the `[[sleep]]` / `[[wake]]` directives that put the desk face to sleep or wake it.
- `skills/eva-desk-camera/` — the `[[look]]` request: asking to see through the desk camera, which the device always gates on a spoken yes (ASC-43). On the hermes brain the same rule rides in `DESK_PREAMBLE`; this skill is for asking over Slack.
- `skills/eva-desk-location/` — the `[[location]]` request: which town the desk is in, answered in Slack like `[[battery]]` with no spoken ask (ASC-44).
- `skills/eva-desk-battery/` — the `[[battery]]` request: hermes reads the desk phone's battery and charging state, answered by the desk in Slack (ASC-45).
- `skills/eva-desk-light/` — the `[[light]]` and `[[brightness]]` tokens: hermes measures the room's light through the desk camera (as a meter only) and reads or sets the screen brightness, answered by the desk in Slack (ASC-46).
- `skills/eva-intake/` — what Michael's apps report (Cadence workouts and vitals, nihongo reviews, Trove reading): what each kind means and what Eva does with it, deduped on `(app, seq)`. Woken by `poller/eva_poll.py` (ASC-77). Every item is in the local store first (`poller/eva_store.py`, ASC-83); the skill records each run's takeaways there, keeps the trend pages in `~/wiki` current, and handles the weekly review.
- `skills/eva-agent-works/` — Eva and the coding agents over Slack (ASC-93, ASC-96). Agent Works posts in `#agent-works`, one thread per ticket, and mentions hermes' bot when an agent needs Michael; the gateway wakes Eva in that thread. She decides whether to reach him at the desk (`eva-desk-slack`'s `post`, spoken) or in the thread, and relays his answer back as one directive reply (`[[answer 2 #q1a2b3]]`, `[[allow #p…]]`, `[[deny #p…: …]]`, `[[tell: …]]`) through `scripts/agent_works.py`, fixed to `#agent-works` like `eva_slack.py`. The script checks the reply against the prompt on screen (ref, option range, one answer per question, never shipping) and prints Agent Works' ✓/✗; `waiting` finds the prompt when he answers from another session. Since ASC-99 Agent Works also posts status updates (started, progress, heartbeat, deploy and shipping started, each ending `Status only: nothing needed from Michael. Now: <phase>.`): Eva notes them without reaching Michael, `status` sums up every active ticket's phase for "how are the agents doing?", and `[[status]]` asks Agent Works for a fresh snapshot of one. Since ASC-169 she tells Michael of everything that needs him at once, at any hour: `now` gives his Tokyo time (the host clock is UTC, and an after-midnight UTC review used to look like night and be held in a thread session the desk never sees), night only moves it from the desk to Slack, and `ping` posts the Slack nudge with his mention so it doesn't hinge on the gateway's reply. Two settings outside this repo make the wake work: hermes' `SLACK_ALLOWED_USERS` must include the Agent Works bot (`U0CNTL6K3KN`; `slack.allow_bots: mentions` is already set), and Agent Works' `slack.eva` must be hermes' bot (`U0B7PD9CWSX`), not the desk's. Keep hermes' `display.tool_preview_length` under about 70: the gateway posts a tool-progress message in the thread as Eva, and Agent Works would read an untruncated `agent_works.py reply … "[[answer …]]"` preview as a second directive. At 40 (the current value) the preview ends inside the script's path. Contract: `docs/superpowers/specs/2026-12-02-eva-slack-design.md` and `2026-12-02-eva-status-design.md` in the agent-works repo.
- `skills/eva-desk-slack/` — everything hermes does in `#eva-direct` (`ask battery|light|brightness|location`, `post`, `read`), through `scripts/eva_slack.py` rather than curl (ASC-49). Hand-built `curl … | python3 -c …` trips tirith's `curl_pipe_shell` finding. That finding is session-scoped by design, so `command_allowlist` can't cover it, and it asked for approval on every desk turn and is denied outright in cron. A plain `python3 eva_slack.py …` raises no finding. The script reads `SLACK_BOT_TOKEN` from `~/.hermes/.env` itself, because hermes strips it from the terminal tool's environment, and it can only reach `#eva-direct`. The `eva-desk-battery`, `-light` and `-location` skills point at it.

## App data: the poller

`poller/eva_poll.py` runs from a systemd user timer every 15 minutes. It pages
each app's `GET /api/eva/changes`, and only when something is new does it POST a
digest to the API server with `X-Hermes-Session-Key: eva-intake`, which wakes the
`eva-intake` skill. It replaces the Jester intake cron job (ASC-68). Jester itself was retired on 2026-11-30 (ASC-80). Before
waking hermes it writes every item to a local SQLite store (`poller/eva_store.py`,
ASC-83), which the trends, the weekly review and "what did you learn last run?"
read. Install, state files and keys are in `poller/README.md`.

## Headers the device sends

| Header | Value | Why |
|---|---|---|
| `X-Hermes-Session-Key` | `eva-device` | Stable long-term memory scope, so what hermes learns from the desk accumulates in one place. |
| `X-Hermes-Session-Id` | per errand, or per spoken session on the hermes brain | Keeps the desk's machinery out of hermes' actual transcript with Michael, and on the hermes brain is the only copy of the conversation. |

## Delegation

Landed 2026-08-29. Eva can hand hermes something to **do**, not only something
to find out: `tell_other_half` posts an instruction down the same
`/v1/chat/completions` endpoint the errand path already uses, returns at once,
and the report arrives minutes later through the proactive queue.

Two things live on the device rather than here. **The confirmation gate** — an
action that would change something already there is read back and waits for an
audible yes before anything is sent — because the microphone is the only half
that can hear one. And **the outbox**, a journal of actions sent and not yet
answered, so a relaunch mid-flight leaves a trace instead of silence.

The Runs API this section used to point at (`POST /v1/runs`, `run_id`, an SSE
event stream, `POST /v1/runs/{id}/approval`) is still the better shape
eventually — but writes already work over chat completions, and its approval is
server-side, which is the wrong end of the room. It becomes interesting when
something other than the desk needs to approve.

Design: `docs/superpowers/specs/2026-08-29-action-errands-design.md`.

## The kitchen board bubble

Added 2026-11-16. hermes writes the speech bubble of the small Eva on the
family wallboard (`wallboard/`, `https://eva-board.exe.xyz`) a few times a day.
The board side is the `eva` panel (`wallboard/README.md`); this side is
`skills/eva-board-bubble/`: a `SKILL.md` that says what is worth saying and how,
and `scripts/eva_bubble.py` (stdlib only) that reads the board and pushes to it.
The script enforces the length limits and refuses rather than trims, because the
board would cut an over-long message mid-sentence.

Setup on the hermes host:

1. `python3 hermes/install.py install eva-board-bubble --yes`.
2. Add to `~/.hermes/.env`:
   ```
   WALLBOARD_URL=https://eva-board.exe.xyz
   WALLBOARD_TOKEN=<the board's HERMES_TOKEN>
   ```
   (`ssh eva-board.exe.xyz sudo grep HERMES_TOKEN /etc/wallboard.env`). Check that
   hermes' terminal tool actually sees it: ask hermes to run
   `python3 ~/.hermes/skills/eva-board-bubble/scripts/eva_bubble.py read`. A
   "WALLBOARD_TOKEN is not set" means the variable isn't reaching the subprocess.
3. Schedule it. Ask hermes for a daily job at 06:30, 12:00, 15:30 and 18:30
   (Tokyo) whose prompt is: *"Update Eva's bubble on the kitchen board, using the
   eva-board-bubble skill."* The skill's time-of-day table is written for those
   four slots; the board hides the bubble from 21:30 to 06:30.

Each run is a full agent run (reading the calendar, maybe news), so it costs a
few seconds of hermes time, four times a day. The script keeps its own log of
what it pushed (`~/.hermes/eva-board/bubble-log.jsonl`) so hermes can avoid
repeating itself without relying on memory.

## Not here yet

Replay and the mem0 wiring. The outbox records what was sent and never
re-sends it: de-duplicating across a relaunch needs an idempotency key hermes
does not promise to honour, and a task added twice is worse than one Eva admits
losing track of.

Design: `docs/superpowers/specs/2026-08-21-hermes-bridge-design.md`.
