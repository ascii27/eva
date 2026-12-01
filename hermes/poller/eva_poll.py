#!/usr/bin/env python3
"""Fetch what changed in Eva's apps and wake hermes only when something is new.

Run by a systemd user timer on the hermes host every 15 minutes (ASC-77;
design: docs/superpowers/specs/2026-11-29-app-data-to-hermes-design.md, "The
poller"). Plain Python, standard library only, no agent: a quiet tick is one
GET per app and no LLM.

Each tick:

  1. For each configured app, page GET <base>/api/eva/changes?after=<cursor>
     until `more` is false, at most MAX_ITEMS_PER_APP items. Anything left
     waits for the next tick.
  2. Drop items hermes already handled (the eva-intake skill records them with
     `eva_poll.py mark`), so a redelivery repeats nothing.
  3. Nothing new: save the cursors and exit. hermes is not called.
  4. Something new: build a digest in code (counting and grouping here, meaning
     in the agent) and POST it to hermes' API server on localhost, with
     X-Hermes-Session-Key: eva-intake and a fresh session id per tick.
  5. Save the cursors only after hermes answers 200, atomically. A crash or a
     failed run before that redelivers the same rows next tick.

Every fetched item is written to the local store (eva_store.py: SQLite plus a
gzipped JSONL archive, ASC-83) before hermes is woken. An app whose store write
fails is left out of the digest and its cursor stays put, and `mark` refuses a
seq the store doesn't hold, so nothing is marked handled before it is stored.
Each wake is a `run` in the store, with the digest's summary and hermes' reply,
so "what did Eva learn last run?" has an answer (`eva_store.py last-run`).

Goals (ASC-90): each tick also copies each person's nutrition goal from
Cadence to the kitchen board, which only reads it. The board says who is who
(`cadence` in GET /api/eva/meals, from its CADENCE_PEOPLE); for each person the
poller reads Cadence's GET /api/food/goals?user_id=<id> (`current`) and, when it
differs from the board's target, PUTs it (or DELETEs it: no complete goal in
Cadence is no target). A plain sync: hermes is not woken. Needs WALLBOARD_TOKEN
(the board's HERMES_TOKEN, as the eva-meals skill uses) and the Cadence key;
without either it is skipped.

Failure visibility: per target (each app, and hermes) status.json keeps the
last success and the last error. A target failing for ALERT_AFTER is posted
once to #eva-direct through eva_slack.py, and once more when it recovers. Any
failure exits non-zero, so the journal shows it.

Configuration, from the environment or else $HERMES_HOME/.env (default
~/.hermes/.env), the same way eva_slack.py reads it. An app without a key is
simply not polled (Trove also needs its URL).

  cadence   EVA_APP_KEY,          CADENCE_BASE_URL  (https://cadence-fitness.exe.xyz)
  nihongo   NIHONGO_EVA_API_KEY,  NIHONGO_EVA_URL   (https://spruce-cedar.exe.xyz)
  trove     TROVE_EVA_API_KEY,    TROVE_EVA_URL     (no default: both must be set)
  hermes    API_SERVER_KEY, API_SERVER_PORT (8642), API_SERVER_MODEL_NAME (hermes-agent)
  board     WALLBOARD_TOKEN, WALLBOARD_URL (https://eva-board.exe.xyz), for the goals sync
  EVA_POLL_DIR   state directory, default $HERMES_HOME/eva-poll
  EVA_SLACK      path to eva_slack.py, default $HERMES_HOME/skills/eva-desk-slack/scripts/eva_slack.py
  EVA_STORE_DIR  the store, default $EVA_POLL_DIR/store
  EVA_TZ         time zone for dates in the digest, default Asia/Tokyo

Commands:

  eva_poll.py                       one tick
  eva_poll.py --dry-run             fetch and print the digest; no hermes, nothing saved
  eva_poll.py --init APP --from YYYY-MM-DD
                                    set APP's cursor to just before the first item
                                    on or after that date (UTC midnight)
  eva_poll.py handled               print the handled ledger: {app: highest seq handled}
  eva_poll.py mark APP SEQ [APP SEQ ...]
                                    record that hermes handled APP's items up to SEQ
  eva_poll.py status                print status.json and the cursors
  eva_poll.py backfill APP [--from YYYY-MM-DD]
                                    copy APP's feed into the store (from the start, or
                                    from that date). Touches no cursor and wakes no one.
  eva_poll.py review                send hermes the weekly review of trends (weekly timer)
"""

from __future__ import annotations

import argparse
import eva_store
import fcntl
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, OrderedDict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

MAX_ITEMS_PER_APP = 500
# hermes cuts a very long message off without saying so: the first backfill
# (196 KB) lost its whole last section. Summaries always go in; raw items share
# this budget, and what doesn't fit is named but left out.
RAW_BUDGET_CHARS = 40_000
PAGE_LIMIT = 200  # the feed's own cap
ALERT_AFTER = timedelta(hours=2)  # 8 ticks
FETCH_TIMEOUT = 30
HERMES_TIMEOUT = 900  # a full agent run; the timer never overlaps a running tick
SESSION_KEY = "eva-intake"

APPS = OrderedDict(
    cadence=("EVA_APP_KEY", "CADENCE_BASE_URL", "https://cadence-fitness.exe.xyz"),
    nihongo=("NIHONGO_EVA_API_KEY", "NIHONGO_EVA_URL", "https://spruce-cedar.exe.xyz"),
    # No default URL: Trove's share is private, so hermes reaches it through the
    # exe.dev VM-to-VM integration (https://trove.int.exe.xyz). Unset URL or key: skip.
    trove=("TROVE_EVA_API_KEY", "TROVE_EVA_URL", None),
)

# (status, body) for a request. Injected so tests never touch the network.
Http = Callable[[str, str, dict, bytes | None, float], tuple[int, bytes]]
Slack = Callable[[str], bool]


class PollError(Exception):
    pass


# --------------------------------------------------------------- configuration


def parse_env(text: str) -> dict:
    """KEY=VALUE lines as a dict. Tolerates `export`, quotes and comments.
    (Same rules as eva_slack.py's.)"""
    out = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, _, value = line.partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        out[key.strip()] = value
    return out


@dataclass
class App:
    name: str
    base_url: str
    key: str


@dataclass
class Config:
    apps: list[App]
    hermes_url: str
    hermes_key: str
    hermes_model: str
    state_dir: Path
    slack_script: Path
    tz: str
    store_dir: Path | None = None  # None: <state_dir>/store
    board_url: str = "https://eva-board.exe.xyz"
    board_token: str = ""  # unset: no goals sync

    @property
    def store_path(self) -> Path:
        return self.store_dir or self.state_dir / "store"


def load_config(environ=os.environ) -> Config:
    home = Path(environ.get("HERMES_HOME", "~/.hermes")).expanduser()
    try:
        file_env = parse_env((home / ".env").read_text())
    except OSError:
        file_env = {}

    def get(name: str, default: str = "") -> str:
        return environ.get(name) or file_env.get(name) or default

    apps = []
    for name, (key_var, url_var, default_url) in APPS.items():
        key, url = get(key_var), get(url_var, default_url or "")
        if key and url:
            apps.append(App(name, url.rstrip("/"), key))
    port = get("API_SERVER_PORT", "8642")
    state_dir = Path(get("EVA_POLL_DIR", str(home / "eva-poll"))).expanduser()
    return Config(
        apps=apps,
        hermes_url=f"http://127.0.0.1:{port}/v1/chat/completions",
        hermes_key=get("API_SERVER_KEY"),
        hermes_model=get("API_SERVER_MODEL_NAME", "hermes-agent"),
        state_dir=state_dir,
        slack_script=Path(get("EVA_SLACK", str(home / "skills/eva-desk-slack/scripts/eva_slack.py"))).expanduser(),
        tz=get("EVA_TZ", "Asia/Tokyo"),
        store_dir=Path(get("EVA_STORE_DIR", str(state_dir / "store"))).expanduser(),
        board_url=get("WALLBOARD_URL", "https://eva-board.exe.xyz").rstrip("/"),
        board_token=get("WALLBOARD_TOKEN"),
    )


# ----------------------------------------------------------------------- state


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default
    except (OSError, ValueError) as e:
        raise PollError(f"{path} is unreadable: {e}") from e


def write_json(path: Path, value) -> None:
    """Atomically: a reader (or a crash) sees the old file or the new one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")
    os.replace(tmp, path)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def parse_time(s: str) -> datetime:
    """Both apps' ISO forms: Cadence '…123456Z', nihongo '…000Z', or no zone (UTC)."""
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ------------------------------------------------------------------------ http


def urllib_http(method: str, url: str, headers: dict, body: bytes | None, timeout: float) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read() or b""
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        reason = getattr(e, "reason", e)
        raise PollError(f"unreachable: {reason}") from e


def fetch_page(http: Http, app: App, after: int, limit: int) -> dict:
    url = f"{app.base_url}/api/eva/changes?" + urllib.parse.urlencode({"after": after, "limit": limit})
    headers = {"Authorization": f"Bearer {app.key}", "Accept": "application/json"}
    status, body = http("GET", url, headers, None, FETCH_TIMEOUT)
    if status != 200:
        raise PollError(f"GET /api/eva/changes answered {status}")
    try:
        page = json.loads(body)
        items, nxt, more = page["items"], int(page["next"]), bool(page["more"])
    except (ValueError, KeyError, TypeError) as e:
        raise PollError(f"unexpected feed response: {e}") from e
    if nxt < after:
        raise PollError(f"feed went backwards: next {nxt} < after {after}")
    return {"items": items, "next": nxt, "more": more}


def fetch_app(http: Http, app: App, cursor: int, cap: int = MAX_ITEMS_PER_APP) -> tuple[list, int]:
    """(items, new cursor): pages until `more` is false or `cap` items are in hand."""
    items: list = []
    after = cursor
    while True:
        page = fetch_page(http, app, after, min(PAGE_LIMIT, cap - len(items)))
        items.extend(page["items"])
        after = page["next"]
        if not page["more"] or not page["items"] or len(items) >= cap:
            return items, after


def ask_hermes(http: Http, cfg: Config, digest: str, session_id: str) -> str:
    if not cfg.hermes_key:
        raise PollError("API_SERVER_KEY is not set")
    body = json.dumps({"model": cfg.hermes_model, "messages": [{"role": "user", "content": digest}]}).encode()
    headers = {
        "Authorization": f"Bearer {cfg.hermes_key}",
        "Content-Type": "application/json",
        "X-Hermes-Session-Key": SESSION_KEY,
        "X-Hermes-Session-Id": session_id,
    }
    status, raw = http("POST", cfg.hermes_url, headers, body, HERMES_TIMEOUT)
    if status != 200:
        raise PollError(f"hermes answered {status}: {raw[:200].decode(errors='replace')}")
    try:
        return json.loads(raw)["choices"][0]["message"]["content"] or ""
    except (ValueError, KeyError, IndexError, TypeError):
        return ""  # 200 is the contract; the reply text is only logged


# ---------------------------------------------------------------------- digest


def local_date(s: str | None, tz: str) -> str:
    if not s:
        return "?"
    try:
        dt = parse_time(s)
    except ValueError:
        return s[:10]
    try:
        from zoneinfo import ZoneInfo

        dt = dt.astimezone(ZoneInfo(tz))
    except Exception:
        pass
    return dt.date().isoformat()


def compact(item: dict) -> str:
    """One raw item as one JSON line, nulls dropped (they carry nothing)."""
    data = {k: v for k, v in (item.get("data") or {}).items() if v is not None}
    if isinstance(data.get("health_metrics"), dict):
        data["health_metrics"] = {k: v for k, v in data["health_metrics"].items() if v is not None} or None
        if data["health_metrics"] is None:
            del data["health_metrics"]
    out = {"seq": item.get("seq"), "kind": item.get("kind"), "occurred_at": item.get("occurred_at"), "data": data}
    return json.dumps(out, ensure_ascii=False, separators=(",", ":"))


def plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def summarize_cadence(items: list, tz: str) -> list[str]:
    lines = []
    by_kind: dict[str, list] = {}
    for it in items:
        by_kind.setdefault(it.get("kind", "?"), []).append(it)

    workouts = by_kind.pop("workout_logged", [])
    if workouts:
        # Upsert by log_id: the latest occurred_at is the current truth.
        latest: dict[str, dict] = {}
        for it in sorted(workouts, key=lambda i: (i.get("occurred_at") or "", i.get("seq", 0))):
            d = it.get("data") or {}
            latest[d.get("log_id") or f"seq{it.get('seq')}"] = it
        statuses = Counter((i.get("data") or {}).get("status", "?") for i in latest.values())
        head = f"workouts: {plural(len(latest), 'session')} logged ({', '.join(f'{n} {s}' for s, n in statuses.most_common())})"
        if len(workouts) > len(latest):
            head += f"; {len(workouts) - len(latest)} re-saves folded in"
        lines.append(head)
        for it in sorted(latest.values(), key=lambda i: (i.get("data") or {}).get("session_date") or ""):
            d = it.get("data") or {}
            parts = [f"{d.get('status', '?')}"]
            if d.get("duration_minutes") is not None:
                parts.append(f"{d['duration_minutes']} min")
            if d.get("rounds_completed") is not None:
                parts.append(plural(d["rounds_completed"], "round"))
            if d.get("rating") is not None:
                parts.append(f"rating {d['rating']}")
            if d.get("readiness"):
                parts.append(f"readiness {d['readiness']}")
            if d.get("swap_reason"):
                parts.append(f"swapped for {d['swap_reason']}")
            if d.get("variant") and d.get("variant") != "primary":
                parts.append(f"variant {d['variant']}")
            if d.get("day_context") == "office_day":
                parts.append("office day")
            label = f' "{d["label"]}"' if d.get("label") else ""
            day = (d.get("day_of_week") or "")[:3]
            lines.append(f"  - {d.get('session_date', '?')} {day} {d.get('session_type', '?')}{label}: {', '.join(parts)}")
        pain = sum(
            1 for i in latest.values()
            if (i.get("data") or {}).get("readiness") == "joint_pain" or (i.get("data") or {}).get("swap_reason") == "joint_pain"
        )
        if pain:
            lines.append(f"  - joint pain reported on {plural(pain, 'session')}")

    for it in by_kind.pop("milestone", []):
        d = it.get("data") or {}
        lines.append(f"milestone: {d.get('streak_days', '?')}-day streak on {d.get('session_date', '?')}")

    delays = by_kind.pop("session_delayed", [])
    undone = {(i.get("data") or {}).get("delay_id") for i in by_kind.pop("session_delay_reverted", [])}
    if delays or undone:
        lines.append(f"delays: {len(delays)} pushed back a day, {len(undone)} undone")
        for it in delays:
            d = it.get("data") or {}
            note = " (since undone)" if d.get("delay_id") in undone else ""
            lost = f", displacing {d['negated_session_type']}" if d.get("negated_session_type") else ""
            lines.append(f"  - {d.get('moved_session_type', '?')} {d.get('from_date', '?')} → {d.get('to_date', '?')}{lost}{note}")

    for it in by_kind.pop("routine_reverted", []):
        d = it.get("data") or {}
        lines.append(f"routine reverted: Michael rejected v{d.get('from_version', '?')}, back on v{d.get('to_version', '?')}")

    health = by_kind.pop("health_logged", [])
    if health:
        latest_h: dict[str, dict] = {}
        for it in sorted(health, key=lambda i: (i.get("occurred_at") or "", i.get("seq", 0))):
            latest_h[(it.get("data") or {}).get("entry_date") or f"seq{it.get('seq')}"] = it
        lines.append(f"vitals: {plural(len(latest_h), 'day')} recorded")
        for day, it in sorted(latest_h.items()):
            d = it.get("data") or {}
            parts = []
            if d.get("weight_kg") is not None:
                parts.append(f"weight {d['weight_kg']} kg")
            if d.get("systolic") is not None and d.get("diastolic") is not None:
                parts.append(f"BP {d['systolic']}/{d['diastolic']}")
            if d.get("pulse") is not None:
                parts.append(f"pulse {d['pulse']}")
            if d.get("sleep_minutes") is not None:
                m = int(d["sleep_minutes"])
                q = f" (quality {d['sleep_quality']}/5)" if d.get("sleep_quality") is not None else ""
                parts.append(f"sleep {m // 60}h{m % 60:02d}{q}")
            lines.append(f"  - {day}: {', '.join(parts) or 'no values'}")

    lines.extend(summarize_food(by_kind.pop("food_logged", []), by_kind.pop("food_deleted", [])))

    lines.extend(summarize_other(by_kind))
    return lines


def summarize_food(logged: list, deleted: list) -> list[str]:
    """Cadence food log (ASC-63): the entries this tick changed, latest state per entry_id.
    These are changes, not day totals: `eva_store.py recent cadence` has the totals."""
    if not logged and not deleted:
        return []
    latest: dict[str, dict | None] = {}
    for it in sorted(logged + deleted, key=lambda i: i.get("seq", 0)):
        d = it.get("data") or {}
        key = d.get("entry_id") or f"seq{it.get('seq')}"
        latest[key] = None if it.get("kind") == "food_deleted" else d
    kept = [d for d in latest.values() if d is not None]
    removed = len(latest) - len(kept)
    counts = []
    if kept:
        counts.append(f"{len(kept)} {'entry' if len(kept) == 1 else 'entries'} logged or changed")
    if removed:
        counts.append(f"{removed} removed")
    lines = ["food: " + ", ".join(counts)]
    for d in sorted(kept, key=lambda d: (d.get("local_date") or "", d.get("meal") or "")):
        parts = []
        if d.get("calories") is not None:
            parts.append(f"{d['calories']:g} kcal")
        if d.get("protein_g") is not None:
            parts.append(f"{d['protein_g']:g} g protein")
        if d.get("source"):
            parts.append(str(d["source"]))
        if d.get("dismissed"):
            parts.append("dismissed (not eaten)")
        lines.append(f"  - {d.get('local_date', '?')} {d.get('meal', '?')}: {d.get('name', '?')} ({', '.join(parts)})")
    return lines


def summarize_nihongo(items: list, tz: str) -> list[str]:
    lines = []
    reviews = [i for i in items if i.get("kind") == "review_logged"]
    rest: dict[str, list] = {}
    for it in items:
        if it.get("kind") != "review_logged":
            rest.setdefault(it.get("kind", "?"), []).append(it)

    if reviews:
        sessions: "OrderedDict[str, list]" = OrderedDict()
        for it in sorted(reviews, key=lambda i: i.get("seq", 0)):
            d = it.get("data") or {}
            key = d.get("session_id") or f"no session, {local_date(d.get('reviewed_at') or it.get('occurred_at'), tz)}"
            sessions.setdefault(key, []).append(it)
        got = sum(1 for i in reviews if (i.get("data") or {}).get("result") == "got_it")
        lines.append(
            f"{plural(len(sessions), 'session')}, {plural(len(reviews), 'review')}, {got} got it, {len(reviews) - got} missed"
        )
        for key, group in sessions.items():
            first = group[0].get("data") or {}
            date = local_date(first.get("reviewed_at") or group[0].get("occurred_at"), tz)
            label = f"session {date}" if not key.startswith("no session") else key
            g_got = sum(1 for i in group if (i.get("data") or {}).get("result") == "got_it")
            parts = [f"{plural(len(group), 'review')}, {g_got} got it"]
            missed = [i.get("data") or {} for i in group if (i.get("data") or {}).get("result") == "missed"]
            if missed:
                names = list(OrderedDict.fromkeys(card(d) for d in missed))
                parts.append("missed: " + ", ".join(names))
            skills: "OrderedDict[str, list[int]]" = OrderedDict()
            for i in group:
                d = i.get("data") or {}
                s = skills.setdefault(d.get("skill", "?"), [0, 0])
                s[1] += 1
                s[0] += d.get("result") == "got_it"
            parts.append("by skill: " + ", ".join(f"{k} {g}/{n}" for k, (g, n) in skills.items()))
            lapses = [d for d in missed if (d.get("box_before") or 0) >= 3]
            if lapses:
                parts.append("lapses on mature cards: " + ", ".join(f"{d.get('front') or '?'} (box {d.get('box_before')}→{d.get('box_after')})" for d in lapses))
            suspended = [d for d in missed if d.get("suspended")]
            if suspended:
                parts.append("now suspended (8+ misses): " + ", ".join(card(d) for d in suspended))
            lines.append(f"  - {label}: " + "; ".join(parts))

    for it in rest.pop("milestone", []):
        d = it.get("data") or {}
        lines.append(f"milestone: {d.get('streak_days', '?')}-day study streak on {d.get('session_date', '?')}")
    lines.extend(summarize_other(rest))
    return lines


def summarize_trove(items: list, tz: str) -> list[str]:
    lines = []
    by_kind = group_kinds(items)
    saved = by_kind.pop("saved", [])
    if saved:
        lines.append(f"saved: {plural(len(saved), 'item')}")
        for it in saved:
            d = it.get("data") or {}
            src = f" ({d['source']})" if d.get("source") else ""
            lines.append(f"  - {local_date(d.get('saved_at') or it.get('occurred_at'), tz)} {d.get('title') or d.get('url') or '?'}{src}")
    reads = by_kind.pop("read", [])
    if reads:
        minutes = sum(int((i.get("data") or {}).get("reading_minutes") or 0) for i in reads)
        topics = Counter(t for i in reads for t in ((i.get("data") or {}).get("topics") or []))
        head = f"read: {plural(len(reads), 'item')}" + (f", about {minutes} min of reading" if minutes else "")
        if topics:
            head += "; top topics: " + ", ".join(f"{t} ({n})" for t, n in topics.most_common(5))
        lines.append(head)
    lines.extend(summarize_other(by_kind))
    return lines


def card(d: dict) -> str:
    front, meaning = d.get("front") or "?", d.get("meaning")
    return f"{front} ({meaning})" if meaning else front


def summarize_other(by_kind: dict) -> list[str]:
    return [f"{kind}: {plural(len(v), 'item')}" for kind, v in sorted(by_kind.items())]


SUMMARIZERS = {"cadence": summarize_cadence, "nihongo": summarize_nihongo, "trove": summarize_trove}


def raw_budgets(sizes: "OrderedDict[str, int]", total: int) -> dict:
    """Split `total` across apps fairly: a small app gets all it needs, and what
    it doesn't use goes to the others."""
    budgets, remaining = {}, total
    ordered = sorted(sizes.items(), key=lambda kv: kv[1])
    for i, (app, size) in enumerate(ordered):
        give = min(size, remaining // (len(ordered) - i))
        budgets[app] = give
        remaining -= give
    return budgets


def app_heading(app: str, items: list) -> str:
    seqs = [i.get("seq", 0) for i in items]
    return f"## {app} (seq {min(seqs)}–{max(seqs)})"


def app_summary(app: str, items: list, tz: str) -> list[str]:
    summarize = SUMMARIZERS.get(app, lambda its, _tz: summarize_other(group_kinds(its)))
    return [f"- {line}" if not line.startswith("  ") else line for line in summarize(items, tz)]


def digest_summary(new: "OrderedDict[str, list]", tz: str) -> str:
    """The digest without its raw items: what the run records in the store."""
    out = []
    for app, items in new.items():
        out += [app_heading(app, items), *app_summary(app, items, tz), ""]
    return "\n".join(out).strip() + "\n"


def build_digest(new: "OrderedDict[str, list]", tick: str, tz: str, raw_budget: int = RAW_BUDGET_CHARS,
                 run_id: int | None = None) -> str:
    counts = ", ".join(f"{app} {len(items)}" for app, items in new.items())
    run = f", run {run_id}" if run_id is not None else ""
    out = [
        f"Eva intake, tick {tick}{run}. Use the eva-intake skill.",
        f"New items from Eva's apps since the last tick: {counts}.",
        "The summary lines were counted by the poller; the raw items follow each app's summary.",
        "Every item below is already in the local store (eva_store.py).",
    ]
    raw = OrderedDict((app, [compact(i) for i in items]) for app, items in new.items())
    budgets = raw_budgets(OrderedDict((a, sum(len(l) + 1 for l in ls)) for a, ls in raw.items()), raw_budget)
    for app, items in new.items():
        seqs = [i.get("seq", 0) for i in items]
        out.append("")
        out.append(app_heading(app, items))
        out.extend(app_summary(app, items, tz))
        out.append("")
        out.append("Raw items:")
        used, kept = 0, 0
        for line in raw[app]:
            if used + len(line) + 1 > budgets[app]:
                break
            out.append(line)
            used += len(line) + 1
            kept += 1
        if kept < len(items):
            left = seqs[kept:]
            out.append(
                f"({len(left)} more raw items, seq {min(left)}–{max(left)}, left out to keep this digest short."
                f" The summary above already counts them; treat them as handled through seq {max(seqs)}.)"
            )
    return "\n".join(out) + "\n"


def group_kinds(items: list) -> dict:
    by: dict[str, list] = {}
    for it in items:
        by.setdefault(it.get("kind", "?"), []).append(it)
    return by


# ----------------------------------------------------------- goals (ASC-90)

GOAL_KEYS = ("kcal", "protein", "fat", "carbs")


def goal_from_cadence(current) -> dict | None:
    """Cadence's `current` goal as the board's target. None when there is no
    goal: `current` is null, or lacks any of the four values (a goal in grams,
    as Cadence served before ASC-89, is no goal: grams are never converted).
    A goal that has all four but isn't whole numbers with the split adding up
    to 100 is an error, so the board keeps what it has."""
    if not isinstance(current, dict):
        return None
    raw = [current.get(k) for k in ("calories", "protein_pct", "fat_pct", "carbs_pct")]
    if any(v is None for v in raw):
        return None
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) or v != int(v) or v < 0 for v in raw):
        raise PollError(f"goal is not whole numbers: {current}")
    kcal, p, f, c = (int(v) for v in raw)
    if p + f + c != 100:
        raise PollError(f"goal split adds up to {p + f + c}, not 100: {current}")
    return {"kcal": kcal, "protein": p, "fat": f, "carbs": c}


def _json(http: Http, method: str, url: str, headers: dict, body=None, what: str = "") -> dict:
    data = json.dumps(body).encode() if body is not None else None
    hdrs = {"Accept": "application/json", **headers, **({"Content-Type": "application/json"} if data else {})}
    status, raw = http(method, url, hdrs, data, FETCH_TIMEOUT)
    if status != 200:
        raise PollError(f"{what or method} answered {status}: {raw[:200].decode(errors='replace')}")
    try:
        return json.loads(raw) if raw else {}
    except ValueError as e:
        raise PollError(f"{what or method}: not JSON: {e}") from e


def sync_goals(cfg: Config, http: Http, dry_run: bool = False, log=print) -> str | None:
    """Copy each mapped person's Cadence goal to the board when it differs.
    Returns an error to record, or None. One person failing leaves the others
    synced, and leaves that person's board target as it was."""
    cadence = next((a for a in cfg.apps if a.name == "cadence"), None)
    if cadence is None or not cfg.board_token:
        return None
    board = {"Authorization": f"Bearer {cfg.board_token}"}
    meals = _json(http, "GET", f"{cfg.board_url}/api/eva/meals", board, what="board GET /api/eva/meals")
    people = meals.get("cadence") or {}
    targets = meals.get("targets") or {}
    errors = []
    for who, user_id in people.items():
        try:
            url = f"{cadence.base_url}/api/food/goals?" + urllib.parse.urlencode({"user_id": user_id})
            r = _json(http, "GET", url, {"Authorization": f"Bearer {cadence.key}"}, what="Cadence GET /api/food/goals")
            goal = goal_from_cadence(r.get("current"))
        except PollError as e:
            errors.append(f"{who}: {e}")
            continue
        have = targets.get(who)
        have = {k: have.get(k) for k in GOAL_KEYS} if isinstance(have, dict) else None
        if goal == have:
            continue
        log(f"goals: {who} {have or 'no target'} -> {goal or 'no target'}" + (" (dry run)" if dry_run else ""))
        if dry_run:
            continue
        try:
            path = f"{cfg.board_url}/api/eva/meals/targets/{urllib.parse.quote(who, safe='')}"
            if goal is None:
                _json(http, "DELETE", path, board, what="board DELETE target")
            else:
                _json(http, "PUT", path, board, goal, what="board PUT target")
        except PollError as e:
            errors.append(f"{who}: {e}")
    return "; ".join(errors) or None


# --------------------------------------------------------------------- alerting


def record(status: dict, target: str, now: datetime, error: str | None, extra: dict | None = None) -> None:
    s = status.setdefault(target, {})
    if error is None:
        s["last_success"] = iso(now)
        s["failing_since"] = None
    else:
        s["last_error"] = error
        s["last_error_at"] = iso(now)
        if not s.get("failing_since"):
            s["failing_since"] = iso(now)
    if extra:
        s.update(extra)


def alerts(status: dict, now: datetime, slack: Slack, label: Callable[[str], str] = lambda t: t) -> None:
    """One line when a target has failed for ALERT_AFTER, one when it recovers,
    nothing in between. A post that fails is retried next tick."""
    for target, s in sorted(status.items()):
        failing = s.get("failing_since")
        if failing and not s.get("alerted") and now - parse_time(failing) >= ALERT_AFTER:
            hours = (now - parse_time(failing)).total_seconds() / 3600
            if slack(f"eva-poll: {label(target)} has been failing for {hours:.0f}h: {s.get('last_error')}"):
                s["alerted"] = True
        elif not failing and s.get("alerted"):
            if slack(f"eva-poll: {label(target)} is working again."):
                s["alerted"] = False


def slack_via_script(script: Path) -> Slack:
    def post(text: str) -> bool:
        # No desk mention, so the desk reads it but does not say it aloud.
        try:
            r = subprocess.run([sys.executable, str(script), "post", text], capture_output=True, text=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired) as e:
            print(f"eva-poll: alert not posted: {e}", file=sys.stderr)
            return False
        if r.returncode != 0:
            print(f"eva-poll: alert not posted: {r.stderr.strip()}", file=sys.stderr)
        return r.returncode == 0

    return post


# ------------------------------------------------------------------------ tick


def tick(cfg: Config, http: Http, slack: Slack, now: datetime, dry_run: bool = False, log=print) -> bool:
    """One poll. True when everything worked."""
    cursors_path = cfg.state_dir / "cursors.json"
    status_path = cfg.state_dir / "status.json"
    cursors = read_json(cursors_path, {})
    handled = read_json(cfg.state_dir / "handled.json", {})
    status = read_json(status_path, {})
    ok = True

    store, store_ok = None, not dry_run
    if not dry_run:
        try:
            store = eva_store.Store(cfg.store_path, cfg.tz)
        except (eva_store.StoreError, eva_store.sqlite3.Error, OSError) as e:
            # Without the store nothing may reach hermes: what it learns would
            # rest on events Eva can't look back at. Feeds are still checked.
            ok = store_ok = False
            log(f"store: {e}")
            record(status, "store", now, str(e))

    new: "OrderedDict[str, list]" = OrderedDict()
    advanced: dict[str, int] = {}
    for app in cfg.apps:
        start = int(cursors.get(app.name, 0))
        try:
            items, cursor = fetch_app(http, app, start)
        except PollError as e:
            ok = False
            log(f"{app.name}: {e}")
            record(status, app.name, now, str(e))
            continue
        record(status, app.name, now, None)
        if not dry_run:
            # Store first, and only then deliver or advance: a stored item can be
            # re-read; an item hermes saw but the store didn't is lost to trends.
            if store is None:
                continue
            try:
                added = store.ingest(app.name, items, now)
            except eva_store.StoreError as e:
                ok = store_ok = False
                log(f"store ({app.name}): {e}")
                record(status, "store", now, str(e))
                continue
            if items:
                log(f"store ({app.name}): {added} new rows")
        mark = int(handled.get(app.name, 0))
        fresh = [i for i in items if int(i.get("seq", 0)) > mark]
        skipped = len(items) - len(fresh)
        log(f"{app.name}: {len(items)} new after {start}" + (f" ({skipped} already handled)" if skipped else ""))
        if fresh:
            new[app.name] = fresh
        if cursor != start:
            advanced[app.name] = cursor

    # Cadence goals → the board (ASC-90): a plain copy, never a reason to wake hermes.
    try:
        goals_error = sync_goals(cfg, http, dry_run, log)
    except PollError as e:
        goals_error = str(e)
    if goals_error:
        ok = False
        log(f"goals: {goals_error}")
    if cfg.board_token and any(a.name == "cadence" for a in cfg.apps):
        record(status, "goals", now, goals_error)

    if dry_run:
        if new:
            log(build_digest(new, iso(now), cfg.tz))
        log(f"dry run: would save cursors {advanced or 'unchanged'}")
        return ok

    if store_ok:
        record(status, "store", now, None)

    if new:
        session_id = f"{SESSION_KEY}-{iso(now).replace(':', '-')}"
        run_id = store.start_run("tick", now, {a: len(i) for a, i in new.items()}, digest_summary(new, cfg.tz))
        try:
            reply = ask_hermes(http, cfg, build_digest(new, iso(now), cfg.tz, run_id=run_id), session_id)
        except PollError as e:
            ok = False
            log(f"hermes: {e}")
            record(status, "hermes", now, str(e))
            store.finish_run(run_id, str(e), ok=False)
            advanced = {}  # redeliver everything next tick
        else:
            record(status, "hermes", now, None)
            store.finish_run(run_id, reply, ok=True)
            log(f"hermes ({session_id}, run {run_id}): {reply.strip()[:300] or '(no reply text)'}")

    if advanced:
        write_json(cursors_path, {**cursors, **advanced})
        for app, cursor in advanced.items():
            status.setdefault(app, {})["cursor"] = cursor

    if store is not None:
        try:
            if store.daily_maintenance(now):
                log("store: daily backup and optimize done")
        except (eva_store.StoreError, eva_store.sqlite3.Error, OSError) as e:
            ok = False
            log(f"store backup: {e}")
            record(status, "store", now, f"backup failed: {e}")
        store.close()

    alerts(status, now, slack, label=lambda t: LABELS.get(t, f"the {t} feed"))
    write_json(status_path, status)
    return ok


LABELS = {"hermes": "the hermes intake run", "store": "the intake store", "goals": "the Cadence goals sync to the board"}


# ---------------------------------------------------------------------- --init


def init_cursor(cfg: Config, http: Http, app_name: str, since: datetime, log=print) -> int:
    """Cursor just before the first item on or after `since`, so the next tick
    delivers everything from that date once."""
    app = next((a for a in cfg.apps if a.name == app_name), None)
    if app is None:
        raise PollError(f"{app_name} is not configured (unknown app, or its key is missing)")
    cursor, after = 0, 0
    while True:
        page = fetch_page(http, app, after, PAGE_LIMIT)
        for it in page["items"]:
            if parse_time(it["occurred_at"]) >= since:
                return save_init(cfg, app_name, cursor, log)
            cursor = int(it["seq"])
        after = page["next"]
        if not page["more"] or not page["items"]:
            return save_init(cfg, app_name, after, log)


def save_init(cfg: Config, app_name: str, cursor: int, log) -> int:
    path = cfg.state_dir / "cursors.json"
    cursors = read_json(path, {})
    log(f"{app_name}: cursor {cursors.get(app_name, 'unset')} → {cursor}")
    cursors[app_name] = cursor
    write_json(path, cursors)
    return cursor


# ------------------------------------------------------------- backfill, review


def backfill(cfg: Config, http: Http, app_name: str, since: datetime | None, now: datetime, log=print) -> int:
    """Copy an app's feed into the store, a page at a time, from the start or
    from `since`. The cursors, the handled ledger and hermes are untouched: a
    backfill is history for the trends, not news for Eva."""
    app = next((a for a in cfg.apps if a.name == app_name), None)
    if app is None:
        raise PollError(f"{app_name} is not configured (unknown app, or its key is missing)")
    store = eva_store.Store(cfg.store_path, cfg.tz)
    added = seen = 0
    after = 0
    try:
        while True:
            page = fetch_page(http, app, after, PAGE_LIMIT)
            items = page["items"]
            if since is not None:
                items = [i for i in items if parse_time(i["occurred_at"]) >= since]
            seen += len(items)
            added += store.ingest(app.name, items, now)
            after = page["next"]
            if not page["more"] or not page["items"]:
                break
    except eva_store.StoreError as e:
        raise PollError(str(e)) from e
    finally:
        store.close()
    log(f"{app_name}: backfilled {added} new of {seen} items (store now through seq {after})")
    return added


def review(cfg: Config, http: Http, now: datetime, dry_run: bool = False, log=print) -> bool:
    """The weekly look-back: trends and how-to-help notes, computed here, sent
    to hermes so the eva-intake skill writes them into the wiki."""
    store = eva_store.Store(cfg.store_path, cfg.tz)
    try:
        t = eva_store.trends(store, now)
        text = eva_store.render_review(t, eva_store.help_notes(t))
        if dry_run:
            log(text)
            return True
        run_id = store.start_run("review", now, {}, text)
        message = (
            f"Eva intake, weekly review, run {run_id}. Use the eva-intake skill, section \"Weekly review\".\n"
            "The trends below were computed from the local store; the how-to-help notes are rule-based candidates.\n\n"
            + text
        )
        session_id = f"{SESSION_KEY}-review-{iso(now).replace(':', '-')}"
        try:
            reply = ask_hermes(http, cfg, message, session_id)
        except PollError as e:
            store.finish_run(run_id, str(e), ok=False)
            log(f"hermes: {e}")
            return False
        store.finish_run(run_id, reply, ok=True)
        log(f"hermes ({session_id}, run {run_id}): {reply.strip()[:300] or '(no reply text)'}")
        return True
    finally:
        store.close()


# ------------------------------------------------------------------------ main


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="Poll Eva's apps and wake hermes when something is new.")
    p.add_argument("--dry-run", action="store_true", help="fetch and print the digest; call nothing, save nothing")
    p.add_argument("--init", metavar="APP", help="set APP's starting cursor (with --from)")
    p.add_argument("--from", dest="since", metavar="YYYY-MM-DD", help="date for --init (UTC midnight)")
    p.add_argument("cmd", nargs="?", choices=["handled", "mark", "status", "backfill", "review"])
    p.add_argument("args", nargs="*")
    a = p.parse_args(argv)
    cfg = load_config()

    try:
        if a.cmd == "handled":
            print(json.dumps(read_json(cfg.state_dir / "handled.json", {}), sort_keys=True))
            return 0
        if a.cmd == "mark":
            return mark(cfg, a.args)
        if a.cmd == "status":
            print(json.dumps({
                "cursors": read_json(cfg.state_dir / "cursors.json", {}),
                "status": read_json(cfg.state_dir / "status.json", {}),
                "apps": [x.name for x in cfg.apps],
            }, indent=2, sort_keys=True))
            return 0
        if a.cmd == "backfill":
            if len(a.args) != 1:
                p.error("usage: backfill APP [--from YYYY-MM-DD]")
            since = datetime.fromisoformat(a.since).replace(tzinfo=timezone.utc) if a.since else None
            backfill(cfg, urllib_http, a.args[0], since, datetime.now(timezone.utc))
            return 0
        if a.init:
            if not a.since:
                p.error("--init needs --from YYYY-MM-DD")
            since = datetime.fromisoformat(a.since).replace(tzinfo=timezone.utc)
            init_cursor(cfg, urllib_http, a.init, since)
            return 0

        cfg.state_dir.mkdir(parents=True, exist_ok=True)
        with open(cfg.state_dir / ".lock", "w") as lock:
            try:
                # A review waits for a running tick; a tick never queues behind one.
                fcntl.flock(lock, fcntl.LOCK_EX | (0 if a.cmd == "review" else fcntl.LOCK_NB))
            except BlockingIOError:
                print("eva-poll: another tick is running", file=sys.stderr)
                return 1
            if a.cmd == "review":
                return 0 if review(cfg, urllib_http, datetime.now(timezone.utc), a.dry_run) else 1
            if not cfg.apps:
                print("eva-poll: no app keys configured", file=sys.stderr)
                return 1
            ok = tick(cfg, urllib_http, slack_via_script(cfg.slack_script), datetime.now(timezone.utc), a.dry_run)
            return 0 if ok else 1
    except PollError as e:
        print(f"eva-poll: {e}", file=sys.stderr)
        return 1


def mark(cfg: Config, args: list[str]) -> int:
    """`mark cadence 1042 nihongo 5531`: the skill's record of what it handled.
    Marks only go up, so a stale or repeated mark is harmless."""
    if not args or len(args) % 2:
        print("usage: eva_poll.py mark APP SEQ [APP SEQ ...]", file=sys.stderr)
        return 2
    path = cfg.state_dir / "handled.json"
    handled = read_json(path, {})
    pairs = list(zip(args[::2], args[1::2]))
    for app, _ in pairs:
        if app not in APPS:
            print(f"unknown app {app!r}; known: {', '.join(APPS)}", file=sys.stderr)
            return 2
    # Handled means stored: a seq the store doesn't hold yet stays unmarked, so
    # it comes back next tick rather than being lost to the trends.
    store = eva_store.Store(cfg.store_path, cfg.tz)
    try:
        for app, seq in pairs:
            have = store.max_seq(app)
            if have < int(seq):
                print(f"{app} {seq} is not in the store yet (it holds through {have}); nothing marked", file=sys.stderr)
                return 1
    finally:
        store.close()
    for app, seq in pairs:
        handled[app] = max(int(handled.get(app, 0)), int(seq))
    write_json(path, handled)
    print(json.dumps(handled, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
