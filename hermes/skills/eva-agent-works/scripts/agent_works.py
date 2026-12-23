#!/usr/bin/env python3
"""Eva's side of #agent-works, where Agent Works keeps one thread per ticket.

Standard library only, with a fixed channel, for the same reason as
eva-desk-slack's eva_slack.py (ASC-49): a plain `python3 agent_works.py ...`
raises no finding in hermes' command scanner, so it runs without asking, at
the desk and in cron alike. It posts as hermes' own bot, which is the user id
Agent Works accepts directives from (its config's `slack.eva`).

Configuration (all optional):

  SLACK_BOT_TOKEN       hermes' bot token; read from $HERMES_HOME/.env
                        (default ~/.hermes/.env) when absent from the environment
  AGENT_WORKS_CHANNEL   default C0CNTL9FN8L (#agent-works)
  AGENT_WORKS_BOT       the Agent Works app's bot user, default U0CNTL6K3KN
  MICHAEL_SLACK_USER    default U0B8PG51C5N
  EVA_TZ                Michael's time zone, default Asia/Tokyo. The hermes
                        host's clock is UTC: never judge the hour from it.

Commands:

  now
        Michael's local time, and whether it is night there, one JSON object:
        {"time": "Sun 2026-12-13 09:53", "tz": "Asia/Tokyo", "hour": 9,
         "night": false}
        night is 22:00 to 06:00, the desk's own night (it dims and sleeps then).
        Decide "is it late?" from this, never from your own clock (ASC-169).
  ping ASC-NN TEXT
        tell Michael in the ticket's thread: posts TEXT there starting with his
        mention, so Slack notifies him (his phone's Do Not Disturb holds it at
        night). Refuses any [[...]]: directives go only through `reply`.
        Prints {"ticket", "thread", "ts"} on success.
  waiting [--hours H]
        tickets whose latest Agent Works message is still waiting on Michael,
        newest first, one JSON object per line:
        {"ticket", "title", "thread", "kind", "ref", "message", "at"}
  status [--hours H]
        where every active ticket is, newest first, one JSON object per line:
        {"ticket", "title", "phase", "since", "minutes_ago", "last", "thread"}
        phase starts with one of: started, working, waiting on Michael,
        needs attention, in review, shipping, shipped, stopped. since is in
        Michael's time zone (EVA_TZ). Threads whose
        newest post is a merge more than a day old are left out.
  thread ASC-NN [--limit N]
        the ticket's thread, oldest first, one JSON object per line:
        {"ts", "from": "agent-works"|"michael"|"you"|"<user id>", "text"}
  reply ASC-NN TEXT [--wait SECONDS]
        relay Michael's answer: TEXT must be only directives
        ([[answer ...]], [[allow ...]], [[deny ...]], [[tell: ...]],
        [[status]], [[ship #s...]]), and an answer, allow or deny must quote
        the ref of the prompt the thread is showing now. [[ship #s...]] goes
        alone, only on Michael's explicit yes, with the ship ref the thread
        is showing now (it changes with every new commit). It is checked here first, posted in
        the ticket's thread, and Agent Works' confirmation is printed whole
        (for [[status]] it is a several-line snapshot of the ticket).
        Exit 0: Agent Works confirmed with a check mark.
        Exit 4: refused, here or by Agent Works (the reason is printed).
        Exit 3: posted, but Agent Works did not confirm within the wait.

The channel is fixed. This script cannot post anywhere else.
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

CHANNEL = os.environ.get("AGENT_WORKS_CHANNEL", "C0CNTL9FN8L")
AGENT_WORKS = os.environ.get("AGENT_WORKS_BOT", "U0CNTL6K3KN")
MICHAEL = os.environ.get("MICHAEL_SLACK_USER", "U0B8PG51C5N")
TZ = os.environ.get("EVA_TZ", "Asia/Tokyo")
API = "https://slack.com/api/"
# Michael's night, as the desk's (src/face/sleep.ts SLEEPY_START/END_HOUR): 22:00 to 06:00.
NIGHT_START, NIGHT_END = 22, 6

# The thread parent Agent Works opens per ticket (eva.ts threadParent):
#   *ASC-95* · title (project) · <url|Linear>
PARENT_RE = re.compile(r"^\*([A-Z][A-Z0-9]*-\d+)\*\s*·\s*(.*?)(?:\s*·\s*<[^>]*>)?\s*$", re.S)
# Same grammar as Agent Works' parseDirectives (src/eva.ts). Change both together.
DIRECTIVE_RE = re.compile(r"\[\[\s*(answer|allow|deny|tell|status|ship)\b([\s\S]*?)\]\]", re.I)
ARGS_RE = re.compile(r"^(\d+(?:\s*,\s*\d+)*)?\s*(?:#([a-z0-9]+))?\s*(?::\s*([\s\S]*))?$", re.I)
SHIP_WORDS = re.compile(r"\bship\b|\bharness\s+ship\b|\bsquash-?merge\b", re.I)
# The "To answer, reply in this thread: `[[answer N #q1a2b3]]` ..." line of a prompt.
ASK_LINE_RE = re.compile(r"^To answer, reply in this thread:.*?#([qp][0-9a-f]+)", re.M)
# The ship line of a review post or snapshot (eva.ts shipLine): "To ship ... `[[ship #s1a2b3]]`."
SHIP_LINE_RE = re.compile(r"^To ship\b.*?\[\[ship #(s[0-9a-f]+)\]\]", re.M)
# Agent Works' confirmation that a ship started (eva.ts EvaInbox.ship).
SHIPPED_RE = re.compile(r"^✓ Shipping ", re.M)
# Agent Works' confirmations that close a prompt (eva.ts EvaInbox.answer / .permission).
CLOSED_RE = re.compile(r"^✓ (Answered|Allowed once|Denied) ", re.M)
# The last line of a status-only post (ASC-98 ticketMessage): "... Now: <phase>."
STATUS_ONLY_RE = re.compile(r"^Status only: nothing needed from Michael\.(?: Now: (.+)\.)?\s*$", re.M)
# Agent Works' answer to [[status]] (eva.ts statusSnapshot): "✓ ASC-98 is <phase> (<note>)."
SNAPSHOT_RE = re.compile(r"^✓ [A-Z][A-Z0-9]*-\d+ is (.+?)(?: \(.*\))?\.\s*$", re.M)
# The first line's summary after "*ASC-NN* ", by kind (eva.ts classify). Change both together.
KIND_PREFIXES = [
    ("has a question", "question"),
    ("needs permission", "permission"),
    ("was blocked by auto mode", "permission"),
    ("stopped and is waiting", "waiting"),
    ("ready for Michael to verify", "review"),
    ("shipping stopped", "ship_halted"),
    ("shipping started", "shipping"),
    ("started working on", "started"),
    ("deploy started", "deploy_started"),
    ("failed review;", "review_failed"),
    ("progress:", "progress"),
    ("still working", "progress"),
    ("merged", "merged"),
]
# Kinds that need Michael. "failed" posts read as attention here (their line is the alert).
NEEDS_MICHAEL = {"question", "permission", "waiting", "attention", "failed", "review", "ship_halted"}
# What a post that carries no "Now:" phrase means for where the ticket is (eva.ts phase()).
KIND_PHASE = {
    "review": "in review — waiting for Michael to verify",
    "ship_halted": "in review — shipping stopped",
    "merged": "shipped",
    "attention": "needs attention",
    "failed": "needs attention",
    "started": "started",
    "progress": "working",
    "deploy_started": "working — deploying",
    "review_failed": "in review — the agent is fixing what the reviewers found",
    "shipping": "shipping",
}
WAITING_PHASE = {
    "question": "waiting on Michael — has a question",
    "permission": "waiting on Michael — needs permission",
    "waiting": "waiting on Michael — stopped and waiting",
}


class Refused(Exception):
    """A reply this script will not post. The message says why, for Michael."""


def die(msg: str, code: int = 1) -> None:
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(code)


# ---- Slack plumbing (as in eva_slack.py) -----------------------------------

def parse_env(text: str) -> dict:
    """KEY=VALUE lines as a dict. Tolerates `export`, quotes and comments."""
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


def bot_token(environ=os.environ) -> str:
    token = environ.get("SLACK_BOT_TOKEN")
    if token:
        return token
    env_file = Path(environ.get("HERMES_HOME", "~/.hermes")).expanduser() / ".env"
    try:
        token = parse_env(env_file.read_text()).get("SLACK_BOT_TOKEN", "")
    except OSError:
        token = ""
    if not token:
        die(f"SLACK_BOT_TOKEN is not set and not in {env_file}")
    return token


def call(method: str, params: dict, post: bool = False) -> dict:
    token = bot_token()
    if post:
        req = urllib.request.Request(API + method, data=json.dumps(params).encode(), method="POST")
        req.add_header("Content-Type", "application/json; charset=utf-8")
    else:
        req = urllib.request.Request(API + method + "?" + urllib.parse.urlencode(params))
    req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body = json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        die(f"slack answered {e.code}")
    except urllib.error.URLError as e:
        die(f"slack unreachable: {e.reason}")
    if not body.get("ok"):
        die(f"slack refused {method}: {body.get('error', 'unknown error')}")
    return body


def decode(text: str) -> str:
    """Slack escapes &, < and > in message text."""
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")


def strip_mentions(text: str) -> str:
    return re.sub(r"<@[A-Z0-9]+>\s*", "", text).strip()


# ---- reading the channel (pure) --------------------------------------------

def parse_parent(msg: dict) -> tuple | None:
    """(ticket, title) if msg opens an Agent Works ticket thread."""
    if msg.get("user") != AGENT_WORKS:
        return None
    m = PARENT_RE.match(decode(msg.get("text", "")).strip())
    return (m.group(1), m.group(2).strip()) if m else None


def find_parent(messages: list, ticket: str) -> dict | None:
    """The newest thread parent for ticket among top-level messages."""
    for msg in sorted(messages, key=lambda m: float(m.get("ts", 0)), reverse=True):
        p = parse_parent(msg)
        if p and p[0].upper() == ticket.upper():
            return msg
    return None


def who(msg: dict, me: str | None) -> str:
    user = msg.get("user") or msg.get("bot_id") or "?"
    if user == AGENT_WORKS:
        return "agent-works"
    if user == MICHAEL:
        return "michael"
    if me and user == me:
        return "you"
    return user


def open_ask(replies: list) -> dict | None:
    """The prompt the thread is showing now, if it is still open:
    {"ref", "kind": "question"|"permission", "questions": [option count, ...], "ts", "text"}.

    It is the latest Agent Works message carrying a "To answer, reply in this
    thread" line, unless a later Agent Works confirmation closed it, or a later
    Agent Works message (the agent moved on) replaced it."""
    ask = None
    for msg in sorted(replies, key=lambda m: float(m.get("ts", 0))):
        if msg.get("user") != AGENT_WORKS:
            continue
        text = decode(msg.get("text", ""))
        m = ASK_LINE_RE.search(text)
        if m:
            ask = {"ref": m.group(1), "ts": msg.get("ts"), "text": text,
                   "kind": "question" if m.group(1).startswith("q") else "permission",
                   "questions": count_options(text)}
        elif CLOSED_RE.search(text):
            ask = None
        elif strip_mentions(text).startswith(("✓", "✗")):
            continue  # a confirmation that leaves the prompt as it was
        elif ask and is_update(text):
            ask = None  # a newer update (review, waiting, merged) without a prompt
    return ask


def open_ship(replies: list) -> str | None:
    """The ship ref the thread is offering now (#s..., without the #), if any.

    It is the latest Agent Works message with a "To ship" line (a review post or
    a [[status]] snapshot), unless a later "✓ Shipping" or a later update without
    one (new commits, the agent back at work, shipping stopped) replaced it."""
    ref = None
    for msg in sorted(replies, key=lambda m: float(m.get("ts", 0))):
        if msg.get("user") != AGENT_WORKS:
            continue
        text = decode(msg.get("text", ""))
        m = SHIP_LINE_RE.search(text)
        if m:
            ref = m.group(1)
        elif SHIPPED_RE.search(strip_mentions(text)) or is_update(text):
            ref = None
    return ref


def is_update(text: str) -> bool:
    """An Agent Works status message (starts "*ASC-NN* ...", maybe after a mention),
    not the "*ASC-NN* · title" that opens the thread."""
    t = strip_mentions(text)
    return bool(re.match(r"^\*[A-Z][A-Z0-9]*-\d+\*", t)) and not PARENT_RE.match(t)


def count_options(text: str) -> list:
    """Option counts per question, from the "Q:" and "   N. label" lines."""
    counts = []
    for line in text.splitlines():
        if line.startswith("Q: "):
            counts.append(0)
        elif counts and re.match(r"^\s+\d+\.\s", line):
            counts[-1] += 1
    return counts


def latest_update(replies: list) -> dict | None:
    """The newest Agent Works status message in a thread (not a ✓/✗ line)."""
    for msg in sorted(replies, key=lambda m: float(m.get("ts", 0)), reverse=True):
        if msg.get("user") == AGENT_WORKS and is_update(decode(msg.get("text", ""))):
            return msg
    return None


def waiting_on_michael(update_text: str) -> bool:
    """Whether an Agent Works status message needs him: by its kind, never by
    the mention (status posts mention Eva too), and never a status-only post."""
    if STATUS_ONLY_RE.search(update_text):
        return False
    return update_kind(update_text) in NEEDS_MICHAEL


def update_kind(text: str) -> str:
    """The kind of an Agent Works post, from its first line: "*ASC-NN* <summary>".
    When one post carries several events, the one that needs Michael leads."""
    first = strip_mentions(text).split("\n", 1)[0]
    summary = re.sub(r"^\*[A-Z][A-Z0-9]*-\d+\*\s*", "", first)
    for prefix, kind in KIND_PREFIXES:
        if summary.startswith(prefix):
            return kind
    return "attention"


def first_line(text: str) -> str:
    return strip_mentions(text).split("\n", 1)[0].strip()


def waiting_row(parent: dict, thread: list) -> dict | None:
    """The `waiting` line for a ticket thread, or None if nothing in it needs Michael."""
    p = parse_parent(parent)
    update = latest_update(thread)
    if not p or not update or not waiting_on_michael(decode(update.get("text", ""))):
        return None
    text = strip_mentions(decode(update.get("text", "")))
    kind = update_kind(text)
    ask = open_ask(thread)
    if kind in ("question", "permission") and not ask:
        return None  # answered, here or at his desk
    return {"ticket": p[0], "title": p[1], "thread": parent["ts"], "kind": kind,
            "ref": ask["ref"] if ask else None, "message": text, "at": update.get("ts")}


def thread_phase(thread: list, waiting_at: str | None) -> tuple | None:
    """(phase, message) for a ticket thread: the newest Agent Works message that
    says where the ticket is. waiting_at is the ts `waiting` lists for this
    thread, if any: a question, permission or waiting post counts only while
    it is still waiting on Michael, otherwise the post before it decides."""
    for msg in sorted(thread, key=lambda m: float(m.get("ts", 0)), reverse=True):
        if msg.get("user") != AGENT_WORKS:
            continue
        text = decode(msg.get("text", ""))
        snap = SNAPSHOT_RE.search(strip_mentions(text))
        if snap:
            return snap.group(1), msg
        if not is_update(text):
            continue  # the thread's parent, or a ✓/✗ confirmation
        now = STATUS_ONLY_RE.search(text)
        if now and now.group(1):
            return now.group(1), msg
        kind = update_kind(text)
        if kind in WAITING_PHASE:
            if waiting_at is not None and msg.get("ts") == waiting_at:
                return WAITING_PHASE[kind], msg
            continue
        return KIND_PHASE.get(kind, "needs attention"), msg
    return None


# ---- checking a reply before it goes out (pure) ----------------------------

def parse_directives(text: str) -> list:
    """As Agent Works reads them. Each is a dict with "kind" and, where given,
    "option" (or "options", for several picks), "ref", "text"; a token it can't read is {"kind": "malformed"}."""
    out = []
    for m in DIRECTIVE_RE.finditer(text):
        kind = m.group(1).lower()
        rest = m.group(2).strip()
        bad = {"kind": "malformed", "token": m.group(0)}
        if kind == "status":
            out.append(bad if rest else {"kind": "status"})
            continue
        if kind == "tell":
            said = re.sub(r"^:\s*", "", rest).strip()
            out.append({"kind": "tell", "text": said} if rest.startswith(":") and said else bad)
            continue
        a = ARGS_RE.match(rest)
        if not a:
            out.append(bad)
            continue
        # "1,3" picks several (answer only): each once, in order, as Agent Works reads it.
        picks = sorted({int(n) for n in a.group(1).split(",")}) if a.group(1) else []
        option = picks[0] if len(picks) == 1 else None
        ref = a.group(2).lower() if a.group(2) else None
        words = (a.group(3) or "").strip() or None
        if kind == "ship":
            ok = not picks and words is None
        elif kind == "answer":
            ok = (not picks) != (words is None)
        elif kind == "allow":
            ok = not picks and words is None
        else:
            ok = not picks
        if not ok:
            out.append(bad)
            continue
        d = {"kind": kind, "option": option, "ref": ref, "text": words}
        if len(picks) > 1:
            d["options"] = picks
        out.append(d)
    return out


def check_reply(text: str, ask: dict | None, ship: str | None = None) -> list:
    """The directives in text, or Refused if Agent Works would (or should) refuse them.
    ask is open_ask() and ship is open_ship() of the ticket's thread."""
    if DIRECTIVE_RE.sub("", text).strip():
        raise Refused("A reply carries directives only. Say anything else to Michael, not to the thread.")
    ds = parse_directives(text)
    if not ds:
        raise Refused("No directive. Use [[answer N #ref]], [[answer #ref: words]], [[allow #ref]], [[deny #ref: ...]], [[tell: ...]], [[status]] or [[ship #ref]].")
    for d in ds:
        if d["kind"] == "malformed":
            raise Refused(f"Can't read {d['token']}.")
        if d["kind"] == "tell" and SHIP_WORDS.search(d["text"]):
            raise Refused("Shipping isn't told to the agent. On Michael's explicit yes, send [[ship #ref]] with the thread's ship ref.")
    ships = [d for d in ds if d["kind"] == "ship"]
    if ships:
        if len(ds) > 1:
            raise Refused("[[ship #ref]] goes in a reply of its own.")
        if ship is None:
            raise Refused("The thread isn't offering a ship ref (not in review, the agent is still working, or it's already shipping). Nothing was sent.")
        if not ships[0]["ref"]:
            raise Refused(f"Quote the ship ref: [[ship #{ship}]], and only after Michael said yes to shipping it.")
        if ships[0]["ref"] != ship:
            raise Refused(f"#{ships[0]['ref']} isn't the version in review now; it ships with #{ship}. New commits since: check with Michael again.")
        return ds
    answers = [d for d in ds if d["kind"] == "answer"]
    perms = [d for d in ds if d["kind"] in ("allow", "deny")]
    if answers and perms:
        raise Refused("One reply answers a question or a permission prompt, not both.")
    if len(perms) > 1:
        raise Refused("One permission prompt takes one [[allow]] or [[deny]].")
    prompted = answers or perms
    if not prompted:
        return ds
    if ask is None:
        raise Refused("The thread isn't showing an open prompt (answered already, or the agent moved on). Nothing was sent.")
    for d in prompted:
        if not d["ref"]:
            raise Refused(f"Quote the prompt's ref: #{ask['ref']}.")
        if d["ref"] != ask["ref"]:
            raise Refused(f"#{d['ref']} isn't the open prompt; the agent is now asking #{ask['ref']}. Check his answer still fits it.")
    if answers and ask["kind"] != "question":
        raise Refused(f"#{ask['ref']} is a permission prompt: use [[allow #{ask['ref']}]] or [[deny #{ask['ref']}: ...]].")
    if perms and ask["kind"] != "permission":
        raise Refused(f"#{ask['ref']} is a question: use [[answer N #{ask['ref']}]].")
    if answers:
        qs = ask["questions"]
        if qs and len(answers) != len(qs):
            raise Refused(f"The agent asked {len(qs)} question(s) and this answers {len(answers)}. One [[answer]] per question, in order.")
        for i, d in enumerate(answers):
            for n in d.get("options") or ([d["option"]] if d["option"] is not None else []):
                if qs and not 1 <= n <= qs[i]:
                    raise Refused(f"Question {i + 1} has no option {n}.")
    return ds


def confirmation(replies: list, after_ts: str) -> dict | None:
    """Agent Works' ✓/✗ answer to our post: the first of its messages after
    after_ts that starts with a mark (the ✗ may start with a mention of us)."""
    for msg in sorted(replies, key=lambda m: float(m.get("ts", 0))):
        if float(msg.get("ts", 0)) <= float(after_ts) or msg.get("user") != AGENT_WORKS:
            continue
        text = strip_mentions(decode(msg.get("text", "")))
        if text.startswith(("✓", "✗")):
            return {"ok": not any(line.startswith("✗") for line in text.splitlines()), "text": text}
    return None


# ---- Michael's clock and pings (pure) -------------------------------------

def local(at: float, tz: str = TZ) -> datetime:
    """A Unix time in Michael's time zone. The host runs on UTC."""
    return datetime.fromtimestamp(at, timezone.utc).astimezone(ZoneInfo(tz))


def clock(at: float, tz: str = TZ) -> dict:
    """The `now` line: his local time and whether it is night there."""
    t = local(at, tz)
    return {"time": t.strftime("%a %Y-%m-%d %H:%M"), "tz": tz, "hour": t.hour,
            "night": t.hour >= NIGHT_START or t.hour < NIGHT_END}


def ping_text(text: str) -> str:
    """TEXT as a thread post that notifies Michael. Refused if it carries a directive:
    Agent Works acts on any [[...]] Eva posts in a ticket's thread."""
    if "[[" in text or "]]" in text:
        raise Refused("a ping can't carry [[...]]: Agent Works would read it as a directive. Relay directives with `reply`")
    body = strip_mentions(text).strip()
    if not body:
        raise Refused("nothing to say")
    return f"<@{MICHAEL}> {body}"


# ---- Slack reads -----------------------------------------------------------

def top_level(oldest: str | None = None, max_messages: int = 600) -> list:
    """Top-level messages in #agent-works, newest first, paging up to max_messages."""
    out, cursor = [], None
    while len(out) < max_messages:
        params = {"channel": CHANNEL, "limit": 200}
        if oldest:
            params["oldest"] = oldest
        if cursor:
            params["cursor"] = cursor
        body = call("conversations.history", params)
        out.extend(body.get("messages", []))
        cursor = (body.get("response_metadata") or {}).get("next_cursor")
        if not cursor:
            break
    return out


def replies(thread_ts: str, limit: int = 200) -> list:
    """The whole thread, parent first."""
    return call("conversations.replies", {"channel": CHANNEL, "ts": thread_ts, "limit": limit}).get("messages", [])


def thread_of(ticket: str) -> dict:
    parent = find_parent(top_level(), ticket)
    if not parent:
        die(f"no thread for {ticket} in #agent-works (Agent Works opens one the first time it posts about a ticket)", 2)
    return parent


def my_user_id() -> str | None:
    try:
        return call("auth.test", {}).get("user_id")
    except SystemExit:
        return None


# ---- commands --------------------------------------------------------------

def active_threads(hours: float):
    """(parent, thread) for every ticket thread active in the last `hours`."""
    oldest = time.time() - hours * 3600
    for parent in top_level():
        if not parse_parent(parent) or float(parent.get("latest_reply") or parent.get("ts", 0)) < oldest:
            continue
        yield parent, replies(parent["ts"])


def status_row(parent: dict, thread: list, now: float) -> dict | None:
    """The `status` line for a ticket thread, or None to leave it out."""
    p = parse_parent(parent)
    if not p:
        return None
    w = waiting_row(parent, thread)
    found = thread_phase(thread, w["at"] if w else None)
    if not found:
        return None
    phase, msg = found
    newest = latest_update(thread)
    if newest and update_kind(decode(newest.get("text", ""))) == "merged" and now - float(newest["ts"]) > 86400:
        return None  # shipped a while ago: no longer in flight
    at = float(msg.get("ts", 0))
    return {"ticket": p[0], "title": p[1], "phase": phase,
            "since": local(at).strftime("%Y-%m-%d %H:%M"),
            "minutes_ago": int(max(0, now - at) // 60),
            "last": first_line(decode(msg.get("text", ""))), "thread": parent["ts"]}


def cmd_waiting(args) -> None:
    rows = [r for r in (waiting_row(p, t) for p, t in active_threads(args.hours)) if r]
    for row in sorted(rows, key=lambda r: float(r["at"]), reverse=True):
        print(json.dumps(row, ensure_ascii=False))


def cmd_status(args) -> None:
    now = time.time()
    rows = [r for r in (status_row(p, t, now) for p, t in active_threads(args.hours)) if r]
    for row in sorted(rows, key=lambda r: r["minutes_ago"]):
        print(json.dumps(row, ensure_ascii=False))


def cmd_thread(args) -> None:
    parent = thread_of(args.ticket)
    me = my_user_id()
    for msg in replies(parent["ts"])[-args.limit:]:
        print(json.dumps({"ts": msg.get("ts"), "from": who(msg, me), "text": decode(msg.get("text", ""))}, ensure_ascii=False))


def cmd_now(args) -> None:
    print(json.dumps(clock(time.time()), ensure_ascii=False))


def cmd_ping(args) -> None:
    try:
        text = ping_text(args.text)
    except Refused as e:
        die(f"not sent: {e}", 4)
    parent = thread_of(args.ticket)
    posted = call("chat.postMessage", {"channel": CHANNEL, "thread_ts": parent["ts"], "text": text}, post=True)
    print(json.dumps({"ticket": args.ticket.upper(), "thread": parent["ts"], "ts": posted.get("ts")}))


def cmd_reply(args) -> None:
    parent = thread_of(args.ticket)
    try:
        thread = replies(parent["ts"])
        check_reply(args.text, open_ask(thread), open_ship(thread))
    except Refused as e:
        die(f"not sent: {e}", 4)
    posted = call("chat.postMessage", {"channel": CHANNEL, "thread_ts": parent["ts"], "text": args.text}, post=True)
    sent_ts = posted.get("ts", "0")
    deadline = time.monotonic() + args.wait
    while time.monotonic() < deadline:
        time.sleep(2)
        c = confirmation(replies(parent["ts"]), sent_ts)
        if c:
            print(c["text"])
            sys.exit(0 if c["ok"] else 4)
    die(f"posted (ts {sent_ts}), but Agent Works did not confirm within {args.wait}s: Agent Works may not be running on Michael's Mac", 3)


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description="Eva's side of #agent-works")
    sub = p.add_subparsers(dest="cmd", required=True)
    w = sub.add_parser("waiting")
    w.add_argument("--hours", type=float, default=48, help="only threads active this recently")
    s = sub.add_parser("status")
    s.add_argument("--hours", type=float, default=48, help="only threads active this recently")
    t = sub.add_parser("thread")
    t.add_argument("ticket")
    t.add_argument("--limit", type=int, default=30)
    sub.add_parser("now")
    g = sub.add_parser("ping")
    g.add_argument("ticket")
    g.add_argument("text")
    r = sub.add_parser("reply")
    r.add_argument("ticket")
    r.add_argument("text")
    r.add_argument("--wait", type=int, default=30)
    args = p.parse_args(argv)
    {"waiting": cmd_waiting, "status": cmd_status, "thread": cmd_thread, "reply": cmd_reply,
     "now": cmd_now, "ping": cmd_ping}[args.cmd](args)


if __name__ == "__main__":
    main()
