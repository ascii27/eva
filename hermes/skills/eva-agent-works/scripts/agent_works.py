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

Commands:

  waiting [--hours H]
        tickets whose latest Agent Works message is still waiting on Michael,
        newest first, one JSON object per line:
        {"ticket", "title", "thread", "kind", "ref", "message", "at"}
  thread ASC-NN [--limit N]
        the ticket's thread, oldest first, one JSON object per line:
        {"ts", "from": "agent-works"|"michael"|"you"|"<user id>", "text"}
  reply ASC-NN TEXT [--wait SECONDS]
        relay Michael's answer: TEXT must be only directives
        ([[answer ...]], [[allow ...]], [[deny ...]], [[tell: ...]]), and an
        answer, allow or deny must quote the ref of the prompt the thread is
        showing now. It is checked here first, posted in the ticket's thread,
        and Agent Works' confirmation is printed.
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
from pathlib import Path

CHANNEL = os.environ.get("AGENT_WORKS_CHANNEL", "C0CNTL9FN8L")
AGENT_WORKS = os.environ.get("AGENT_WORKS_BOT", "U0CNTL6K3KN")
MICHAEL = os.environ.get("MICHAEL_SLACK_USER", "U0B8PG51C5N")
API = "https://slack.com/api/"

# The thread parent Agent Works opens per ticket (eva.ts threadParent):
#   *ASC-95* · title (project) · <url|Linear>
PARENT_RE = re.compile(r"^\*([A-Z][A-Z0-9]*-\d+)\*\s*·\s*(.*?)(?:\s*·\s*<[^>]*>)?\s*$", re.S)
# Same grammar as Agent Works' parseDirectives (src/eva.ts). Change both together.
DIRECTIVE_RE = re.compile(r"\[\[\s*(answer|allow|deny|tell|ship)\b([\s\S]*?)\]\]", re.I)
ARGS_RE = re.compile(r"^(\d+)?\s*(?:#([a-z0-9]+))?\s*(?::\s*([\s\S]*))?$", re.I)
SHIP_WORDS = re.compile(r"\bship\b|\bharness\s+ship\b|\bsquash-?merge\b", re.I)
# The "To answer, reply in this thread: `[[answer N #q1a2b3]]` ..." line of a prompt.
ASK_LINE_RE = re.compile(r"^To answer, reply in this thread:.*?#([qp][0-9a-f]+)", re.M)
# Agent Works' confirmations that close a prompt (eva.ts EvaInbox.answer / .permission).
CLOSED_RE = re.compile(r"^✓ (Answered|Allowed once|Denied) ", re.M)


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


def is_update(text: str) -> bool:
    """An Agent Works status message (starts "*ASC-NN* ...", maybe after a mention)."""
    return bool(re.match(r"^\*[A-Z][A-Z0-9]*-\d+\*", strip_mentions(text)))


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
    """Whether an Agent Works status message is one that needs him (it mentions Eva)."""
    return update_text.lstrip().startswith("<@")


def update_kind(text: str) -> str:
    t = strip_mentions(text)
    if "has a question" in t:
        return "question"
    if "needs permission" in t:
        return "permission"
    if "shipping stopped" in t:
        return "ship_halted"
    if "ready for Michael to verify" in t:
        return "review"
    if "stopped and is waiting" in t:
        return "waiting"
    return "attention"


# ---- checking a reply before it goes out (pure) ----------------------------

def parse_directives(text: str) -> list:
    """As Agent Works reads them. Each is a dict with "kind" and, where given,
    "option", "ref", "text"; a token it can't read is {"kind": "malformed"}."""
    out = []
    for m in DIRECTIVE_RE.finditer(text):
        kind = m.group(1).lower()
        rest = m.group(2).strip()
        bad = {"kind": "malformed", "token": m.group(0)}
        if kind == "ship":
            out.append({"kind": "ship"})
            continue
        if kind == "tell":
            said = re.sub(r"^:\s*", "", rest).strip()
            out.append({"kind": "tell", "text": said} if rest.startswith(":") and said else bad)
            continue
        a = ARGS_RE.match(rest)
        if not a:
            out.append(bad)
            continue
        option = int(a.group(1)) if a.group(1) else None
        ref = a.group(2).lower() if a.group(2) else None
        words = (a.group(3) or "").strip() or None
        if kind == "answer":
            ok = (option is None) != (words is None)
        elif kind == "allow":
            ok = option is None and words is None
        else:
            ok = option is None
        out.append({"kind": kind, "option": option, "ref": ref, "text": words} if ok else bad)
    return out


def check_reply(text: str, ask: dict | None) -> list:
    """The directives in text, or Refused if Agent Works would (or should) refuse them.
    ask is open_ask() of the ticket's thread."""
    if DIRECTIVE_RE.sub("", text).strip():
        raise Refused("A reply carries directives only. Say anything else to Michael, not to the thread.")
    ds = parse_directives(text)
    if not ds:
        raise Refused("No directive. Use [[answer N #ref]], [[answer #ref: words]], [[allow #ref]], [[deny #ref: ...]] or [[tell: ...]].")
    for d in ds:
        if d["kind"] == "malformed":
            raise Refused(f"Can't read {d['token']}.")
        if d["kind"] == "ship" or (d["kind"] == "tell" and SHIP_WORDS.search(d["text"])):
            raise Refused("Shipping is never relayed. Michael ships at the desk.")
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
            raise Refused(f"#{d['ref']} isn't the prompt on screen; the agent is now asking #{ask['ref']}. Check his answer still fits it.")
    if answers and ask["kind"] != "question":
        raise Refused(f"#{ask['ref']} is a permission prompt: use [[allow #{ask['ref']}]] or [[deny #{ask['ref']}: ...]].")
    if perms and ask["kind"] != "permission":
        raise Refused(f"#{ask['ref']} is a question: use [[answer N #{ask['ref']}]].")
    if answers:
        qs = ask["questions"]
        if qs and len(answers) != len(qs):
            raise Refused(f"The agent asked {len(qs)} question(s) and this answers {len(answers)}. One [[answer]] per question, in order.")
        for i, d in enumerate(answers):
            if d["option"] is not None and qs and not 1 <= d["option"] <= qs[i]:
                raise Refused(f"Question {i + 1} has no option {d['option']}.")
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

def cmd_waiting(args) -> None:
    oldest = str(time.time() - args.hours * 3600)
    rows = []
    for parent in top_level():
        p = parse_parent(parent)
        if not p or float(parent.get("latest_reply") or parent.get("ts", 0)) < float(oldest):
            continue
        thread = replies(parent["ts"])
        update = latest_update(thread)
        if not update or not waiting_on_michael(decode(update.get("text", ""))):
            continue
        text = strip_mentions(decode(update.get("text", "")))
        kind = update_kind(text)
        ask = open_ask(thread)
        if kind in ("question", "permission") and not ask:
            continue  # answered, here or at his desk
        rows.append({"ticket": p[0], "title": p[1], "thread": parent["ts"], "kind": kind,
                     "ref": ask["ref"] if ask else None, "message": text, "at": update.get("ts")})
    for row in sorted(rows, key=lambda r: float(r["at"]), reverse=True):
        print(json.dumps(row, ensure_ascii=False))


def cmd_thread(args) -> None:
    parent = thread_of(args.ticket)
    me = my_user_id()
    for msg in replies(parent["ts"])[-args.limit:]:
        print(json.dumps({"ts": msg.get("ts"), "from": who(msg, me), "text": decode(msg.get("text", ""))}, ensure_ascii=False))


def cmd_reply(args) -> None:
    parent = thread_of(args.ticket)
    try:
        check_reply(args.text, open_ask(replies(parent["ts"])))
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
    t = sub.add_parser("thread")
    t.add_argument("ticket")
    t.add_argument("--limit", type=int, default=30)
    r = sub.add_parser("reply")
    r.add_argument("ticket")
    r.add_argument("text")
    r.add_argument("--wait", type=int, default=30)
    args = p.parse_args(argv)
    {"waiting": cmd_waiting, "thread": cmd_thread, "reply": cmd_reply}[args.cmd](args)


if __name__ == "__main__":
    main()
