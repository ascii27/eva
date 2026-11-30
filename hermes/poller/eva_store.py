#!/usr/bin/env python3
"""Eva's local store of everything her apps reported (ASC-83).

The poller (eva_poll.py) writes every item it fetches here *before* it wakes
hermes, so what Eva learns is never only in an agent's head: each event is kept,
the trends are computed from it, and the eva-intake skill writes the takeaways
into the wiki. Standard library only.

Layout, under $EVA_STORE_DIR (default $EVA_POLL_DIR/store, i.e.
~/.hermes/eva-poll/store):

  eva.db                       SQLite, WAL. The query side.
  archive/YYYY-MM/<app>.jsonl.gz   every newly stored raw item, appended per tick
                               (by ingest month). The cheap source of truth:
                               `rebuild` re-creates the DB from it.
  backup/eva-YYYY-MM-DD.db     daily copy through the SQLite backup API (last 7)

Tables:

  events          (app, seq) primary key. APPEND-ONLY: triggers refuse UPDATE
                  and DELETE. A wrong event is fixed by a row in
  corrections     (app, seq, reason, replacement_data, created_at); the newest
                  correction wins, and NULL replacement_data voids the event.
  effective_events  the view everything else reads: events with corrections applied.
  daily_summary   one row per (app, local date), rebuilt for the dates a tick
  weekly_summary  touched (and per Monday-start week), so trend queries read a few
                  hundred small rows instead of scanning events.
  runs, learnings  each intake tick / weekly review, what the digest said, hermes'
                  reply, and the one-line takeaways the skill records.

Memory: the page cache is capped (CACHE_KB); queries aggregate in SQL or stream
a bounded window. Nothing loads a whole table.

Commands (`eva_store.py --help`):

  recent APP [--days N]        what happened in the last N days (default 7)
  trends [--json]              the computed trends
  review                       trends plus "how Eva can help" notes, as markdown
  last-run                     the last intake run: digest summary, reply, learnings
  learned [--run N] TEXT       record a takeaway for a run (default: the latest)
  correct APP SEQ --reason R (--data JSON | --void)
  rebuild                      re-ingest the archive (missing rows only) and rebuild rollups
  backup                       copy the DB now (the poller does this once a day)
  stats                        row counts and file size
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import sqlite3
import sys
from collections import Counter, OrderedDict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable

CACHE_KB = 8 * 1024  # bounded page cache, whatever the file size
BACKUPS_KEPT = 7

# Michael's goals, in priority order (wiki: concepts/goals-and-focus,
# concepts/health-tracking). Notes are ordered goal → well-being → habit.
WEIGHT_GOAL_KG = 68.0
FOOD_KINDS = ("food_logged", "food_deleted")  # Cadence food log (ASC-63)
FOOD_NUTRIENTS = ("calories", "protein_g", "carbs_g", "fat_g")
PRIORITY = {"goal": 0, "wellbeing": 1, "habit": 2, "context": 3}

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
  app         TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  kind        TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  local_date  TEXT NOT NULL,
  local_hour  INTEGER,
  data        TEXT NOT NULL,
  ingested_at TEXT NOT NULL,
  PRIMARY KEY (app, seq)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS events_app_kind_time ON events (app, kind, occurred_at);
CREATE INDEX IF NOT EXISTS events_local_date ON events (local_date);
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
  BEGIN SELECT RAISE(ABORT, 'events is append-only: record a correction instead'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
  BEGIN SELECT RAISE(ABORT, 'events is append-only: record a correction instead'); END;

CREATE TABLE IF NOT EXISTS corrections (
  id               INTEGER PRIMARY KEY,
  app              TEXT NOT NULL,
  seq              INTEGER NOT NULL,
  reason           TEXT NOT NULL,
  replacement_data TEXT,
  created_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS corrections_event ON corrections (app, seq);
CREATE TRIGGER IF NOT EXISTS corrections_no_update BEFORE UPDATE ON corrections
  BEGIN SELECT RAISE(ABORT, 'corrections are append-only: record a newer one'); END;
CREATE TRIGGER IF NOT EXISTS corrections_no_delete BEFORE DELETE ON corrections
  BEGIN SELECT RAISE(ABORT, 'corrections are append-only: record a newer one'); END;

CREATE VIEW IF NOT EXISTS effective_events AS
  SELECT e.app, e.seq, e.kind, e.occurred_at, e.local_date, e.local_hour,
         COALESCE(c.replacement_data, e.data) AS data, e.ingested_at, c.id AS correction_id
  FROM events e
  LEFT JOIN corrections c
    ON c.id = (SELECT max(x.id) FROM corrections x WHERE x.app = e.app AND x.seq = e.seq)
  WHERE c.id IS NULL OR c.replacement_data IS NOT NULL;

CREATE TABLE IF NOT EXISTS daily_summary (
  app TEXT NOT NULL, local_date TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (app, local_date)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS weekly_summary (
  app TEXT NOT NULL, week_start TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (app, week_start)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS runs (
  id      INTEGER PRIMARY KEY,
  kind    TEXT NOT NULL,          -- tick | review
  at      TEXT NOT NULL,
  counts  TEXT NOT NULL,          -- {app: items in the digest}
  summary TEXT NOT NULL,          -- the digest's summary lines (or the review)
  reply   TEXT,                   -- hermes' reply, once it answered
  status  TEXT NOT NULL           -- sent | answered | failed
);
CREATE TABLE IF NOT EXISTS learnings (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
"""


class StoreError(Exception):
    pass


# ------------------------------------------------------------------------ time


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def parse_time(s: str) -> datetime:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def to_local(dt: datetime, tz: str) -> datetime:
    try:
        from zoneinfo import ZoneInfo

        return dt.astimezone(ZoneInfo(tz))
    except Exception:
        return dt


def today_in(now: datetime, tz: str) -> date:
    return to_local(now, tz).date()


def week_start(d: str | date) -> str:
    d = date.fromisoformat(d) if isinstance(d, str) else d
    return (d - timedelta(days=d.weekday())).isoformat()


def event_local(item: dict, tz: str) -> tuple[str, int | None]:
    """(local date, local hour) an item belongs to. Cadence's own dates are
    already local calendar dates, so they win; otherwise the moment it happened
    (a review's reviewed_at, a save's saved_at, else occurred_at) in `tz`."""
    d = item.get("data") or {}
    when = d.get("reviewed_at") or d.get("saved_at") or d.get("read_at") or item.get("occurred_at")
    local_dt = None
    if when:
        try:
            local_dt = to_local(parse_time(when), tz)
        except ValueError:
            pass
    day = d.get("session_date") or d.get("entry_date")
    if not day and str(item.get("kind") or "").startswith("food_"):
        day = d.get("local_date")  # Cadence food log: the day the food counts toward
    if not day:
        day = local_dt.date().isoformat() if local_dt else str(item.get("occurred_at") or "")[:10] or "unknown"
    return str(day)[:10], (local_dt.hour if local_dt else None)


# ----------------------------------------------------------------------- open


def store_dir(environ=os.environ) -> Path:
    home = Path(environ.get("HERMES_HOME", "~/.hermes")).expanduser()
    poll = Path(environ.get("EVA_POLL_DIR", str(home / "eva-poll"))).expanduser()
    return Path(environ.get("EVA_STORE_DIR", str(poll / "store"))).expanduser()


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute(f"PRAGMA cache_size=-{CACHE_KB}")
    conn.execute("PRAGMA temp_store=FILE")
    conn.executescript(SCHEMA)
    return conn


class Store:
    """One open store: the DB plus its archive and backup directories."""

    def __init__(self, root: Path, tz: str = "Asia/Tokyo"):
        self.root = Path(root)
        self.tz = tz
        self.db_path = self.root / "eva.db"
        self.archive_dir = self.root / "archive"
        self.backup_dir = self.root / "backup"
        self.conn = connect(self.db_path)

    def close(self) -> None:
        self.conn.close()

    # ------------------------------------------------------------------ write

    def ingest(self, app: str, items: list, now: datetime, archive: bool = True) -> int:
        """Store `items` (deduped on (app, seq)), append the new ones to this
        month's archive, and rebuild the rollups for the dates they touched, all
        in one transaction. Returns how many were new. Raises StoreError, and
        then nothing is stored."""
        if not items:
            return 0
        at = iso(now)
        new_rows, touched = [], set()
        c = self.conn
        try:
            c.execute("BEGIN IMMEDIATE")
            for it in items:
                try:
                    seq = int(it["seq"])
                    kind = str(it["kind"])
                    occurred = str(it["occurred_at"])
                except (KeyError, TypeError, ValueError) as e:
                    raise StoreError(f"{app}: malformed item {str(it)[:120]}: {e}") from e
                day, hour = event_local(it, self.tz)
                data = json.dumps(it.get("data") or {}, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
                cur = c.execute(
                    "INSERT OR IGNORE INTO events (app, seq, kind, occurred_at, local_date, local_hour, data, ingested_at)"
                    " VALUES (?,?,?,?,?,?,?,?)",
                    (app, seq, kind, occurred, day, hour, data, at),
                )
                if cur.rowcount:
                    new_rows.append(it)
                    touched.add(day)
                    if kind in FOOD_KINDS:
                        touched.update(self._food_days(app, (it.get("data") or {}).get("entry_id")))
            if new_rows and archive:
                self._archive(app, new_rows, now)
            self._rebuild_rollups(app, touched, at)
            c.execute("COMMIT")
        except StoreError:
            c.execute("ROLLBACK")
            raise
        except (sqlite3.Error, OSError) as e:
            if c.in_transaction:
                c.execute("ROLLBACK")
            raise StoreError(f"store write failed: {e}") from e
        return len(new_rows)

    def _archive(self, app: str, items: list, now: datetime) -> None:
        month = now.astimezone(timezone.utc).strftime("%Y-%m")
        path = self.archive_dir / month / f"{app}.jsonl.gz"
        path.parent.mkdir(parents=True, exist_ok=True)
        # gzip members concatenate, so appending a new member per tick is valid.
        with gzip.open(path, "at", encoding="utf-8") as f:
            for it in items:
                f.write(json.dumps(it, ensure_ascii=False, separators=(",", ":")) + "\n")

    def correct(self, app: str, seq: int, reason: str, replacement: dict | None, now: datetime) -> int:
        """Record a fix for one event (None voids it). The event row is never touched."""
        if not reason.strip():
            raise StoreError("a correction needs a reason")
        row = self.conn.execute("SELECT local_date FROM events WHERE app=? AND seq=?", (app, seq)).fetchone()
        if row is None:
            raise StoreError(f"no event {app} {seq} in the store")
        data = None if replacement is None else json.dumps(replacement, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        c = self.conn
        c.execute("BEGIN IMMEDIATE")
        try:
            cur = c.execute(
                "INSERT INTO corrections (app, seq, reason, replacement_data, created_at) VALUES (?,?,?,?,?)",
                (app, seq, reason, data, iso(now)),
            )
            self._rebuild_rollups(app, {row["local_date"]}, iso(now))
            c.execute("COMMIT")
        except sqlite3.Error as e:
            c.execute("ROLLBACK")
            raise StoreError(f"correction failed: {e}") from e
        return int(cur.lastrowid)

    # ---------------------------------------------------------------- rollups

    def _rebuild_rollups(self, app: str, days: Iterable[str], at: str) -> None:
        weeks = set()
        for day in days:
            rows = self.conn.execute(
                "SELECT seq, kind, occurred_at, local_hour, data FROM effective_events"
                " WHERE app=? AND local_date=? ORDER BY occurred_at, seq",
                (app, day),
            )
            if app == "cadence":
                rows = self._without_moved_food(app, day, list(rows))
            summary = DAILY.get(app, daily_generic)(rows)
            self.conn.execute(
                "INSERT OR REPLACE INTO daily_summary (app, local_date, data, updated_at) VALUES (?,?,?,?)",
                (app, day, json.dumps(summary, ensure_ascii=False, sort_keys=True), at),
            )
            try:
                weeks.add(week_start(day))
            except ValueError:
                pass
        for ws in weeks:
            end = (date.fromisoformat(ws) + timedelta(days=6)).isoformat()
            dailies = [
                (r["local_date"], json.loads(r["data"]))
                for r in self.conn.execute(
                    "SELECT local_date, data FROM daily_summary WHERE app=? AND local_date BETWEEN ? AND ? ORDER BY local_date",
                    (app, ws, end),
                )
            ]
            self.conn.execute(
                "INSERT OR REPLACE INTO weekly_summary (app, week_start, data, updated_at) VALUES (?,?,?,?)",
                (app, ws, json.dumps(WEEKLY.get(app, weekly_generic)(dailies), ensure_ascii=False, sort_keys=True), at),
            )

    def _food_days(self, app: str, entry_id) -> set:
        """Every day a food entry has had an event on (an edit can move it)."""
        if not entry_id:
            return set()
        return {
            r["local_date"]
            for r in self.conn.execute(
                "SELECT DISTINCT local_date FROM events WHERE app=? AND kind IN ('food_logged','food_deleted')"
                " AND json_extract(data, '$.entry_id')=?",
                (app, str(entry_id)),
            )
        }

    def _without_moved_food(self, app: str, day: str, rows: list) -> list:
        """Drop a day's events for food entries whose latest event is on another
        day, so an entry moved to a different date counts only once."""
        ids = {_data(r).get("entry_id") for r in rows if r["kind"] in FOOD_KINDS} - {None}
        moved = set()
        for entry_id in ids:
            last = self.conn.execute(
                "SELECT local_date FROM effective_events WHERE app=? AND kind IN ('food_logged','food_deleted')"
                " AND json_extract(data, '$.entry_id')=? ORDER BY seq DESC LIMIT 1",
                (app, str(entry_id)),
            ).fetchone()
            if last is not None and last["local_date"] != day:
                moved.add(entry_id)
        if not moved:
            return rows
        return [r for r in rows if not (r["kind"] in FOOD_KINDS and _data(r).get("entry_id") in moved)]

    def rebuild_rollups(self, now: datetime) -> int:
        """Recompute every rollup, one date at a time (never a whole-table load)."""
        apps_days = list(self.conn.execute("SELECT DISTINCT app, local_date FROM events ORDER BY app, local_date"))
        c = self.conn
        c.execute("BEGIN IMMEDIATE")
        try:
            c.execute("DELETE FROM daily_summary")
            c.execute("DELETE FROM weekly_summary")
            by_app: dict[str, set] = {}
            for r in apps_days:
                by_app.setdefault(r["app"], set()).add(r["local_date"])
            for app, days in by_app.items():
                self._rebuild_rollups(app, days, iso(now))
            c.execute("COMMIT")
        except sqlite3.Error as e:
            c.execute("ROLLBACK")
            raise StoreError(f"rollup rebuild failed: {e}") from e
        return len(apps_days)

    def rebuild_from_archive(self, now: datetime) -> int:
        """Re-ingest every archived item (the DB keeps what it already has)."""
        added = 0
        for path in sorted(self.archive_dir.glob("*/*.jsonl.gz")):
            app = path.name.split(".")[0]
            batch: list = []
            with gzip.open(path, "rt", encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        batch.append(json.loads(line))
                    if len(batch) >= 500:
                        added += self.ingest(app, batch, now, archive=False)
                        batch = []
            added += self.ingest(app, batch, now, archive=False)
        return added

    # ------------------------------------------------------------------- runs

    def start_run(self, kind: str, now: datetime, counts: dict, summary: str) -> int:
        cur = self.conn.execute(
            "INSERT INTO runs (kind, at, counts, summary, status) VALUES (?,?,?,?, 'sent')",
            (kind, iso(now), json.dumps(counts, sort_keys=True), summary),
        )
        return int(cur.lastrowid)

    def finish_run(self, run_id: int, reply: str | None, ok: bool) -> None:
        self.conn.execute(
            "UPDATE runs SET reply=?, status=? WHERE id=?", (reply, "answered" if ok else "failed", run_id)
        )

    def add_learning(self, text: str, now: datetime, run_id: int | None = None) -> int:
        if run_id is None:
            row = self.conn.execute("SELECT max(id) AS id FROM runs").fetchone()
            run_id = row["id"]
            if run_id is None:
                raise StoreError("no run recorded yet")
        elif self.conn.execute("SELECT 1 FROM runs WHERE id=?", (run_id,)).fetchone() is None:
            raise StoreError(f"no run {run_id}")
        self.conn.execute(
            "INSERT INTO learnings (run_id, text, created_at) VALUES (?,?,?)", (run_id, text.strip(), iso(now))
        )
        return run_id

    def last_run(self, kind: str | None = None) -> dict | None:
        q = "SELECT * FROM runs" + (" WHERE kind=?" if kind else "") + " ORDER BY id DESC LIMIT 1"
        row = self.conn.execute(q, (kind,) if kind else ()).fetchone()
        if row is None:
            return None
        out = dict(row)
        out["counts"] = json.loads(out["counts"])
        out["learnings"] = [r["text"] for r in self.conn.execute("SELECT text FROM learnings WHERE run_id=? ORDER BY id", (row["id"],))]
        return out

    # -------------------------------------------------------------- maintenance

    def max_seq(self, app: str) -> int:
        row = self.conn.execute("SELECT max(seq) AS m FROM events WHERE app=?", (app,)).fetchone()
        return int(row["m"] or 0)

    def has_through(self, app: str, seq: int) -> bool:
        return self.max_seq(app) >= seq

    def meta(self, key: str) -> str | None:
        row = self.conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return row["value"] if row else None

    def set_meta(self, key: str, value: str) -> None:
        self.conn.execute("INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)", (key, value))

    def backup(self, now: datetime) -> Path:
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        dest = self.backup_dir / f"eva-{now.astimezone(timezone.utc):%Y-%m-%d}.db"
        tmp = dest.with_suffix(".db.tmp")
        target = sqlite3.connect(str(tmp))
        try:
            self.conn.backup(target, pages=256)
        finally:
            target.close()
        os.replace(tmp, dest)
        for old in sorted(self.backup_dir.glob("eva-*.db"))[:-BACKUPS_KEPT]:
            old.unlink()
        self.set_meta("last_backup", iso(now))
        return dest

    def daily_maintenance(self, now: datetime) -> bool:
        """Once a day: back up and `PRAGMA optimize`. True when it ran."""
        last = self.meta("last_backup")
        if last and now - parse_time(last) < timedelta(hours=23):
            return False
        self.backup(now)
        self.conn.execute("PRAGMA optimize")
        return True

    def stats(self) -> dict:
        counts = {
            r["app"]: {"events": r["n"], "max_seq": r["m"], "first": r["f"], "last": r["l"]}
            for r in self.conn.execute(
                "SELECT app, count(*) n, max(seq) m, min(local_date) f, max(local_date) l FROM events GROUP BY app"
            )
        }
        size = self.db_path.stat().st_size if self.db_path.exists() else 0
        return {
            "apps": counts,
            "corrections": self.conn.execute("SELECT count(*) FROM corrections").fetchone()[0],
            "runs": self.conn.execute("SELECT count(*) FROM runs").fetchone()[0],
            "db_bytes": size,
            "last_backup": self.meta("last_backup"),
        }

    # ------------------------------------------------------------------- read

    def recent(self, app: str, days: int, now: datetime) -> dict:
        """What happened in the last `days` local days, for one app: counts by
        kind, the daily rollups, and the week rollups that overlap."""
        today = today_in(now, self.tz)
        since = (today - timedelta(days=days - 1)).isoformat()
        kinds = {
            r["kind"]: r["n"]
            for r in self.conn.execute(
                "SELECT kind, count(*) n FROM effective_events WHERE app=? AND local_date>=? GROUP BY kind", (app, since)
            )
        }
        daily = OrderedDict(
            (r["local_date"], json.loads(r["data"]))
            for r in self.conn.execute(
                "SELECT local_date, data FROM daily_summary WHERE app=? AND local_date>=? ORDER BY local_date", (app, since)
            )
        )
        return {"app": app, "since": since, "through": today.isoformat(), "kinds": kinds, "days": daily,
                "total": WEEKLY.get(app, weekly_generic)(list(daily.items()))}

    def weekly(self, app: str, weeks: int, now: datetime) -> list[tuple[str, dict]]:
        since = week_start(today_in(now, self.tz) - timedelta(weeks=weeks - 1))
        return [
            (r["week_start"], json.loads(r["data"]))
            for r in self.conn.execute(
                "SELECT week_start, data FROM weekly_summary WHERE app=? AND week_start>=? ORDER BY week_start", (app, since)
            )
        ]

    def daily(self, app: str, days: int, now: datetime) -> list[tuple[str, dict]]:
        since = (today_in(now, self.tz) - timedelta(days=days - 1)).isoformat()
        return [
            (r["local_date"], json.loads(r["data"]))
            for r in self.conn.execute(
                "SELECT local_date, data FROM daily_summary WHERE app=? AND local_date>=? ORDER BY local_date", (app, since)
            )
        ]


# ------------------------------------------------------------- daily rollups
# Each takes an iterator of effective_events rows for one (app, local date) and
# returns a small JSON-able dict. Weekly ones fold a list of (date, daily dict).


def _data(row) -> dict:
    try:
        return json.loads(row["data"]) or {}
    except (ValueError, TypeError):
        return {}


def daily_cadence(rows) -> dict:
    workouts: dict[str, dict] = {}
    foods: dict[str, dict | None] = {}
    health = None
    out: dict = {"delays": 0, "delays_undone": 0, "milestones": [], "reverted": []}
    for r in rows:
        d, kind = _data(r), r["kind"]
        if kind == "food_logged":
            # Upsert by entry_id; the event carries the entry as it now stands.
            foods[str(d.get("entry_id") or f"seq{r['seq']}")] = d
        elif kind == "food_deleted":
            foods[str(d.get("entry_id") or f"seq{r['seq']}")] = None
        elif kind == "workout_logged":
            # Upsert by log_id: rows arrive in occurred_at order, so the last wins.
            workouts[str(d.get("log_id") or f"seq{r['seq']}")] = {
                "status": d.get("status"),
                "session_type": d.get("session_type"),
                "readiness": d.get("readiness"),
                "swap_reason": d.get("swap_reason"),
                "day_context": d.get("day_context"),
                "duration_minutes": d.get("duration_minutes"),
                "rating": d.get("rating"),
                "variant": d.get("variant"),
                "hour": r["local_hour"],
            }
        elif kind == "health_logged":
            health = {k: d.get(k) for k in ("weight_kg", "systolic", "diastolic", "pulse", "sleep_minutes", "sleep_quality")}
            health = {k: v for k, v in health.items() if v is not None} or None
        elif kind == "session_delayed":
            out["delays"] += 1
        elif kind == "session_delay_reverted":
            out["delays_undone"] += 1
        elif kind == "milestone":
            out["milestones"].append(d.get("streak_days"))
        elif kind == "routine_reverted":
            out["reverted"].append({"from": d.get("from_version"), "to": d.get("to_version")})
    ws = list(workouts.values())
    out["workouts"] = ws
    out["status"] = dict(Counter(w["status"] or "?" for w in ws))
    out["joint_pain"] = sum(1 for w in ws if "joint_pain" in (w["readiness"], w["swap_reason"]))
    out["tired"] = sum(1 for w in ws if w["readiness"] == "tired")
    out["office_day"] = any(w["day_context"] == "office_day" for w in ws)
    out["health"] = health
    out["food"] = food_day([f for f in foods.values() if f is not None])
    return out


def food_day(entries: list) -> dict | None:
    """A day's food totals. Dismissed entries (marked not eaten) are left out."""
    eaten = [e for e in entries if not e.get("dismissed")]
    if not entries:
        return None
    totals = {k: round(sum(float(e.get(k) or 0) for e in eaten), 1) for k in FOOD_NUTRIENTS}
    by_meal: Counter = Counter()
    for e in eaten:
        by_meal[e.get("meal") or "?"] += float(e.get("calories") or 0)
    return {**totals, "entries": len(eaten), "dismissed": len(entries) - len(eaten),
            "by_meal": {m: round(v) for m, v in by_meal.items()}}


def daily_nihongo(rows) -> dict:
    out = {"reviews": 0, "got": 0, "lapses": 0, "new": 0, "sessions": 0, "skills": {}, "hours": {}, "milestones": []}
    sessions = set()
    for r in rows:
        d = _data(r)
        if r["kind"] == "review_logged":
            out["reviews"] += 1
            got = d.get("result") == "got_it"
            out["got"] += got
            if not got and (d.get("box_before") or 0) >= 3:
                out["lapses"] += 1
            if (d.get("box_before") or 0) == 0:
                out["new"] += 1
            sessions.add(d.get("session_id") or "none")
            s = out["skills"].setdefault(d.get("skill") or "?", [0, 0])
            s[0] += got
            s[1] += 1
            if r["local_hour"] is not None:
                h = str(r["local_hour"])
                out["hours"][h] = out["hours"].get(h, 0) + 1
        elif r["kind"] == "milestone":
            out["milestones"].append(d.get("streak_days"))
    out["sessions"] = len(sessions)
    return out


def daily_trove(rows) -> dict:
    out = {"saved": 0, "read": 0, "minutes": 0, "topics": {}, "titles": []}
    for r in rows:
        d = _data(r)
        if r["kind"] in ("saved", "read"):
            out[r["kind"]] += 1
            out["minutes"] += int(d.get("reading_minutes") or 0)
            for t in d.get("topics") or []:
                out["topics"][t] = out["topics"].get(t, 0) + 1
            if d.get("title") and len(out["titles"]) < 10:
                out["titles"].append(d["title"])
    return out


def daily_generic(rows) -> dict:
    return {"kinds": dict(Counter(r["kind"] for r in rows))}


def _avg(xs: list) -> float | None:
    xs = [x for x in xs if x is not None]
    return round(sum(xs) / len(xs), 1) if xs else None


def weekly_cadence(dailies: list) -> dict:
    status: Counter = Counter()
    office: Counter = Counter()
    other: Counter = Counter()
    hours: Counter = Counter()
    jp = tired = delays = 0
    health = [d.get("health") or {} for _, d in dailies]
    food = [d["food"] for _, d in dailies if d.get("food") and d["food"].get("entries")]
    for _, d in dailies:
        status.update(d.get("status") or {})
        jp += d.get("joint_pain", 0)
        tired += d.get("tired", 0)
        delays += d.get("delays", 0) - d.get("delays_undone", 0)
        for w in d.get("workouts") or []:
            (office if w.get("day_context") == "office_day" else other)[w.get("status") or "?"] += 1
            if w.get("hour") is not None:
                hours[bucket(w["hour"])] += 1
    return {
        "status": dict(status),
        "sessions": sum(status.values()),
        "adherence": adherence(status),
        "office_day": dict(office),
        "other_days": dict(other),
        "joint_pain": jp,
        "tired": tired,
        "delays": delays,
        "weight_kg": _avg([h.get("weight_kg") for h in health]),
        "systolic": _avg([h.get("systolic") for h in health]),
        "diastolic": _avg([h.get("diastolic") for h in health]),
        "sleep_minutes": _avg([h.get("sleep_minutes") for h in health]),
        "sleep_quality": _avg([h.get("sleep_quality") for h in health]),
        "health_days": sum(1 for h in health if h),
        "time_of_day": dict(hours),
        # Food: averages over the days with food logged, not over 7.
        "food_days": len(food),
        "calories": _avg([f.get("calories") for f in food]),
        "protein_g": _avg([f.get("protein_g") for f in food]),
    }


def weekly_nihongo(dailies: list) -> dict:
    skills: dict[str, list] = {}
    hours: Counter = Counter()
    tot = Counter()
    days = 0
    for _, d in dailies:
        if d.get("reviews"):
            days += 1
        for k in ("reviews", "got", "lapses", "new", "sessions"):
            tot[k] += d.get(k, 0)
        for s, (g, n) in (d.get("skills") or {}).items():
            acc = skills.setdefault(s, [0, 0])
            acc[0] += g
            acc[1] += n
        for h, n in (d.get("hours") or {}).items():
            hours[bucket(int(h))] += n
    return {**dict(tot), "days_studied": days,
            "accuracy": round(tot["got"] / tot["reviews"], 3) if tot["reviews"] else None,
            "skills": skills, "time_of_day": dict(hours)}


def weekly_trove(dailies: list) -> dict:
    topics: Counter = Counter()
    tot = Counter()
    for _, d in dailies:
        for k in ("saved", "read", "minutes"):
            tot[k] += d.get(k, 0)
        topics.update(d.get("topics") or {})
    return {**dict(tot), "topics": dict(topics.most_common(10))}


def weekly_generic(dailies: list) -> dict:
    kinds: Counter = Counter()
    for _, d in dailies:
        kinds.update(d.get("kinds") or {})
    return {"kinds": dict(kinds)}


DAILY = {"cadence": daily_cadence, "nihongo": daily_nihongo, "trove": daily_trove}
WEEKLY = {"cadence": weekly_cadence, "nihongo": weekly_nihongo, "trove": weekly_trove}


def bucket(hour: int) -> str:
    if 5 <= hour < 12:
        return "morning"
    if 12 <= hour < 18:
        return "afternoon"
    if 18 <= hour < 23:
        return "evening"
    return "night"


def adherence(status: dict) -> float | None:
    """Share of logged sessions done in some form. A partial (an office-day
    fallback) and a swap count as done; only `missed` doesn't."""
    total = sum(status.values())
    if not total:
        return None
    return round((total - status.get("missed", 0)) / total, 3)


# ------------------------------------------------------------------- analysis


def trends(store: Store, now: datetime) -> dict:
    """Everything the weekly review and the skill reason about. Reads rollups
    (a few hundred rows) and bounded, indexed windows of events."""
    today = today_in(now, store.tz)
    return {
        "as_of": today.isoformat(),
        "workouts": workout_trends(store, now),
        "health": health_trends(store, now),
        "food": food_trends(store, now),
        "japanese": japanese_trends(store, now, today),
        "reading": reading_trends(store, now),
    }


def workout_trends(store: Store, now: datetime) -> dict:
    weeks = store.weekly("cadence", 8, now)
    by_week = [{"week": w, "sessions": d["sessions"], "adherence": d["adherence"], "status": d["status"],
                "joint_pain": d["joint_pain"], "tired": d["tired"]} for w, d in weeks]
    last14 = store.daily("cadence", 14, now)
    sessions = [(day, w) for day, d in last14 for w in d.get("workouts") or []]
    # Readiness run: the latest sessions in a row with the same not-great readiness.
    run_kind, run_len = None, 0
    for _, w in reversed(sessions):
        r = "joint_pain" if "joint_pain" in (w.get("readiness"), w.get("swap_reason")) else w.get("readiness")
        if r in ("joint_pain", "tired") and (run_kind in (None, r)):
            run_kind, run_len = r, run_len + 1
        else:
            break
    office: Counter = Counter()
    other: Counter = Counter()
    tod: Counter = Counter()
    for _, d in weeks:
        office.update(d.get("office_day") or {})
        other.update(d.get("other_days") or {})
        tod.update(d.get("time_of_day") or {})
    four = [w["adherence"] for w in by_week[-5:-1] if w["adherence"] is not None]
    return {
        "by_week": by_week,
        "this_week": by_week[-1] if by_week and by_week[-1]["week"] == week_start(today_in(now, store.tz)) else None,
        "prior_4wk_adherence": round(sum(four) / len(four), 3) if four else None,
        "joint_pain_14d": sum(d.get("joint_pain", 0) for _, d in last14),
        "joint_pain_dates_14d": [day for day, d in last14 if d.get("joint_pain")],
        "tired_14d": sum(d.get("tired", 0) for _, d in last14),
        "readiness_run": {"kind": run_kind, "sessions": run_len} if run_len else None,
        "office_day_adherence_8wk": adherence(office),
        "other_day_adherence_8wk": adherence(other),
        "office_day_sessions_8wk": sum(office.values()),
        "time_of_day_8wk": dict(tod),
        "milestones_14d": [m for _, d in last14 for m in d.get("milestones") or []],
        "reverted_14d": [r for _, d in last14 for r in d.get("reverted") or []],
    }


def health_trends(store: Store, now: datetime) -> dict:
    days = [(day, d["health"]) for day, d in store.daily("cadence", 56, now) if d.get("health")]
    today = today_in(now, store.tz)

    def window(lo: int, hi: int, key: str):
        return _avg([h.get(key) for day, h in days if lo <= (today - date.fromisoformat(day)).days < hi])

    out = {"readings_56d": len(days), "latest": days[-1] if days else None}
    for key in ("weight_kg", "systolic", "diastolic", "pulse", "sleep_minutes", "sleep_quality"):
        out[key] = {"last_7d": window(0, 7, key), "prior_7d": window(7, 14, key), "4wk_ago": window(28, 35, key)}
    w = out["weight_kg"]["last_7d"]
    out["weight_to_goal_kg"] = round(w - WEIGHT_GOAL_KG, 1) if w is not None else None
    out["short_sleep_nights_7d"] = sum(
        1 for day, h in days if (today - date.fromisoformat(day)).days < 7 and (h.get("sleep_minutes") or 999) < 360
    )
    return out


def food_trends(store: Store, now: datetime) -> dict:
    """Food log: daily averages over logged days, and how complete the logging is."""
    today = today_in(now, store.tz)
    days = [(day, d["food"]) for day, d in store.daily("cadence", 35, now) if d.get("food") and d["food"].get("entries")]

    def window(lo: int, hi: int, key: str):
        return _avg([f.get(key) for day, f in days if lo <= (today - date.fromisoformat(day)).days < hi])

    out = {k: {"last_7d": window(0, 7, k), "prior_7d": window(7, 14, k), "4wk_ago": window(28, 35, k)}
           for k in FOOD_NUTRIENTS}
    out["days_logged_7d"] = sum(1 for day, _ in days if (today - date.fromisoformat(day)).days < 7)
    out["last_logged"] = days[-1][0] if days else None
    return out


def japanese_trends(store: Store, now: datetime, today: date) -> dict:
    weeks = store.weekly("nihongo", 8, now)
    by_week = [{"week": w, "reviews": d.get("reviews", 0), "days_studied": d.get("days_studied", 0),
                "accuracy": d.get("accuracy"), "lapses": d.get("lapses", 0), "new": d.get("new", 0)} for w, d in weeks]
    # Streak: consecutive study days ending today (or yesterday: today may not be done yet).
    streak, expect, last_day = 0, today, None
    for r in store.conn.execute(
        "SELECT local_date, data FROM daily_summary WHERE app='nihongo' AND local_date<=? ORDER BY local_date DESC",
        (today.isoformat(),),
    ):
        if not json.loads(r["data"]).get("reviews"):
            continue
        d = date.fromisoformat(r["local_date"])
        if last_day is None:
            last_day = d
            if (today - d).days > 1:
                break
            streak, expect = 1, d - timedelta(days=1)
        elif d == expect:
            streak, expect = streak + 1, d - timedelta(days=1)
        else:
            break
    month = store.recent("nihongo", 30, now)["total"]
    skills = sorted(
        ({"skill": s, "got": g, "reviews": n, "accuracy": round(g / n, 3)} for s, (g, n) in (month.get("skills") or {}).items() if n),
        key=lambda x: x["accuracy"],
    )
    since = iso(now - timedelta(days=30))
    weak = [
        dict(r) for r in store.conn.execute(
            """SELECT json_extract(data,'$.front') AS front, json_extract(data,'$.meaning') AS meaning,
                      json_extract(data,'$.skill') AS skill,
                      sum(json_extract(data,'$.result')='missed') AS missed, count(*) AS reviews,
                      max(json_extract(data,'$.total_missed')) AS lifetime_missed
               FROM effective_events
               WHERE app='nihongo' AND kind='review_logged' AND occurred_at>=?
               GROUP BY front, skill HAVING missed>=2 ORDER BY missed DESC, reviews DESC LIMIT 10""",
            (since,),
        )
    ]
    suspended = [
        dict(r) for r in store.conn.execute(
            """SELECT json_extract(data,'$.front') AS front, json_extract(data,'$.meaning') AS meaning,
                      json_extract(data,'$.skill') AS skill, max(occurred_at) AS at
               FROM effective_events
               WHERE app='nihongo' AND kind='review_logged' AND occurred_at>=?
                 AND json_extract(data,'$.suspended') IN (1, 'true')
               GROUP BY front, skill ORDER BY at DESC LIMIT 20""",
            (iso(now - timedelta(days=90)),),
        )
    ]
    return {
        "streak_days": streak,
        "last_study_day": last_day.isoformat() if last_day else None,
        "days_since_study": (today - last_day).days if last_day else None,
        "by_week": by_week,
        "last_30d": {k: month.get(k) for k in ("reviews", "got", "accuracy", "days_studied", "lapses", "new")},
        "skills_30d": skills,
        "weak_cards_30d": weak,
        "suspended_90d": suspended,
        "time_of_day_30d": month.get("time_of_day"),
    }


def reading_trends(store: Store, now: datetime) -> dict:
    month = store.recent("trove", 30, now)["total"]
    return {"last_30d": month}


# --------------------------------------------------------------- how to help


def help_notes(t: dict) -> list[dict]:
    """What Eva could do about each trend, goals first. Rules, not judgment:
    the skill reads these as candidates and writes the ones that hold into the
    wiki, in its own words. Each note: priority, area, signal, suggestion, where
    (morning brief, check-in, evening recap)."""
    notes: list[dict] = []

    def add(priority, area, signal, suggestion, where):
        notes.append({"priority": priority, "area": area, "signal": signal, "suggestion": suggestion, "where": where})

    w, h, j = t["workouts"], t["health"], t["japanese"]

    # --- goals: health / weight, joint longevity, Japanese fluency
    if w["joint_pain_14d"] >= 2:
        add("goal", "workouts", f"joint pain on {w['joint_pain_14d']} sessions in 14 days ({', '.join(w['joint_pain_dates_14d'])})",
            "Ease load before any progression: propose a lighter or mobility-led week through cadence-hermes-workouts, one change, with a reason.",
            "daily check-in")
    elif w["joint_pain_14d"] == 1:
        add("goal", "workouts", "one joint-pain session in 14 days",
            "Watch, don't act: ask how the joint feels at the next workout check-in.", "daily check-in")
    gap = h.get("weight_to_goal_kg")
    wk = h["weight_kg"]
    if gap is not None:
        trend = ""
        if wk["4wk_ago"] is not None:
            delta = round(wk["last_7d"] - wk["4wk_ago"], 1)
            trend = f", {delta:+} kg over 4 weeks"
            if delta > 0.3:
                add("goal", "weight", f"7-day average {wk['last_7d']} kg{trend}, {gap:+} kg from {WEIGHT_GOAL_KG:g}",
                    "Moving away from the goal: raise it gently in the evening recap and look at what changed (sleep, office days, sessions missed).",
                    "evening recap")
            elif gap <= 0:
                add("goal", "weight", f"at or under {WEIGHT_GOAL_KG:g} kg (7-day average {wk['last_7d']})",
                    "Goal reached: acknowledge it, and ask whether to hold or set a maintenance range.", "morning brief")
            else:
                add("goal", "weight", f"7-day average {wk['last_7d']} kg{trend}, {gap:+} kg to go",
                    "On track or flat: no nudge; mention progress in the weekly look-back only.", "weekly review")
    if j["days_since_study"] is not None and j["days_since_study"] >= 3:
        add("goal", "japanese", f"no Japanese study for {j['days_since_study']} days",
            "Nudge once in the daily check-in with a small ask (one 10-minute session), not a streak guilt-trip.", "daily check-in")
    if j["suspended_90d"]:
        names = ", ".join(c["front"] or "?" for c in j["suspended_90d"][:5])
        add("goal", "japanese", f"{len(j['suspended_90d'])} suspended card{'s' if len(j['suspended_90d']) != 1 else ''} (8+ misses): {names}",
            "Suggest a different approach for these: a mnemonic, an example sentence from his day, or splitting the card. Offer, don't impose.",
            "daily check-in")
    weak_skills = [s for s in j["skills_30d"] if s["reviews"] >= 10 and s["accuracy"] < 0.7]
    if weak_skills:
        add("goal", "japanese", "weak skills (30d): " + ", ".join(f"{s['skill']} {round(s['accuracy'] * 100)}%" for s in weak_skills),
            "Suggest a short focused drill on the weakest skill, or more listening/reading input around it.", "daily check-in")
    lapses = (j["by_week"][-1]["lapses"] if j["by_week"] else 0) or 0
    if lapses >= 5:
        add("goal", "japanese", f"{lapses} lapses on mature cards this week",
            "Mature cards slipping: suggest shorter, more frequent sessions rather than long catch-ups.", "daily check-in")
    if j["streak_days"] in (7, 14, 30, 60, 100) or (j["streak_days"] and j["streak_days"] % 50 == 0):
        add("goal", "japanese", f"{j['streak_days']}-day study streak", "Acknowledge it once, briefly.", "morning brief")

    f = t.get("food") or {}
    if f.get("last_logged") and 0 < f["days_logged_7d"] <= 3:
        add("habit", "food", f"food logged on {f['days_logged_7d']} of the last 7 days",
            "Calorie averages are unreliable on patchy logging; offer to log by voice at the evening recap rather than nag.",
            "evening recap")

    # --- well-being: sleep, BP, readiness
    sl = h["sleep_minutes"]["last_7d"]
    if sl is not None and sl < 390:
        add("wellbeing", "sleep", f"sleep averaging {int(sl) // 60}h{int(sl) % 60:02d} this week ({h['short_sleep_nights_7d']} nights under 6h)",
            "Suggest an earlier wind-down in the evening recap; if readiness is also tired, ease the next session.", "evening recap")
    sy, di = h["systolic"]["last_7d"], h["diastolic"]["last_7d"]
    if sy is not None and di is not None and (sy >= 135 or di >= 85):
        add("wellbeing", "blood pressure", f"BP averaging {sy:g}/{di:g} this week",
            "Mention it plainly once, suggest re-measuring at a consistent time; not a diagnosis. If it holds for weeks, suggest a doctor.",
            "morning brief")
    run = w.get("readiness_run")
    if run and run["sessions"] >= 3:
        add("wellbeing", "readiness", f"last {run['sessions']} sessions reported {run['kind'].replace('_', ' ')}",
            "Check in on recovery (sleep, stress, schedule) before pushing anything harder.", "daily check-in")

    # --- habits: consistency, office vs WFH, time of day
    tw, prior = w.get("this_week"), w.get("prior_4wk_adherence")
    if tw and tw["adherence"] is not None and prior is not None and tw["adherence"] <= prior - 0.2:
        add("habit", "workouts", f"adherence this week {round(tw['adherence'] * 100)}% vs {round(prior * 100)}% over the prior 4 weeks",
            "Flag the slippage once, ask what got in the way; offer to move or shorten sessions rather than skip.", "daily check-in")
    od, ot = w.get("office_day_adherence_8wk"), w.get("other_day_adherence_8wk")
    if od is not None and ot is not None and w["office_day_sessions_8wk"] >= 3 and od <= ot - 0.2:
        add("habit", "workouts", f"office days {round(od * 100)}% done vs {round(ot * 100)}% on WFH days (8 weeks)",
            "Make office days lighter by design (the fallback variant) and keep the hard sessions on WFH days.", "weekly review")
    jw = j["by_week"]
    if len(jw) >= 2 and jw[-2]["reviews"] and jw[-1]["reviews"] < jw[-2]["reviews"] * 0.5 and (j["days_since_study"] or 0) < 3:
        add("habit", "japanese", f"study volume down: {jw[-1]['reviews']} reviews this week vs {jw[-2]['reviews']} last",
            "Ask whether the week is just busy; suggest a fixed small daily slot.", "daily check-in")

    # --- context: reading interests
    topics = (t["reading"]["last_30d"] or {}).get("topics") or {}
    if topics:
        add("context", "reading", "reading about " + ", ".join(list(topics)[:5]),
            "Conversation context: bring a saved piece up when it fits, never as a task.", "morning brief")

    notes.sort(key=lambda n: PRIORITY[n["priority"]])
    return notes


# --------------------------------------------------------------------- render


def pct(x) -> str:
    return "–" if x is None else f"{round(x * 100)}%"


def hm(minutes) -> str:
    return "–" if minutes is None else f"{int(minutes) // 60}h{int(minutes) % 60:02d}"


def render_review(t: dict, notes: list[dict]) -> str:
    w, h, j, r = t["workouts"], t["health"], t["japanese"], t["reading"]["last_30d"]
    out = [f"# Weekly review of Eva's app data, as of {t['as_of']}", ""]
    out.append("## Workouts (Cadence)")
    for wk in w["by_week"]:
        st = ", ".join(f"{n} {s}" for s, n in sorted(wk["status"].items()))
        out.append(f"- week of {wk['week']}: {wk['sessions']} sessions, adherence {pct(wk['adherence'])} ({st or 'none'})"
                   + (f", joint pain {wk['joint_pain']}" if wk["joint_pain"] else "") + (f", tired {wk['tired']}" if wk["tired"] else ""))
    if not w["by_week"]:
        out.append("- no workouts logged in 8 weeks")
    out.append(f"- joint pain: {w['joint_pain_14d']} in 14 days; tired: {w['tired_14d']} in 14 days"
               + (f"; current run: {w['readiness_run']['sessions']} × {w['readiness_run']['kind']}" if w["readiness_run"] else ""))
    out.append(f"- office days {pct(w['office_day_adherence_8wk'])} done vs WFH {pct(w['other_day_adherence_8wk'])} (8 weeks)")
    if w["time_of_day_8wk"]:
        out.append("- logged at: " + ", ".join(f"{k} {v}" for k, v in sorted(w["time_of_day_8wk"].items(), key=lambda kv: -kv[1])))
    for m in w["milestones_14d"]:
        out.append(f"- milestone: {m}-day streak")
    for rv in w["reverted_14d"]:
        out.append(f"- Michael reverted routine v{rv['from']} → v{rv['to']}: don't re-apply it")
    out += ["", "## Health (Cadence vitals)"]
    out.append(f"- readings in 8 weeks: {h['readings_56d']}")

    def row(label, key, fmt=lambda v: f"{v:g}"):
        v = h[key]
        f = lambda x: "–" if x is None else fmt(x)
        out.append(f"- {label}: last 7d {f(v['last_7d'])}, prior 7d {f(v['prior_7d'])}, 4 weeks ago {f(v['4wk_ago'])}")

    row("weight (kg)", "weight_kg")
    if h["weight_to_goal_kg"] is not None:
        out.append(f"  - {h['weight_to_goal_kg']:+} kg from the {WEIGHT_GOAL_KG:g} kg goal")
    row("systolic", "systolic")
    row("diastolic", "diastolic")
    row("sleep", "sleep_minutes", hm)
    row("sleep quality (1–5)", "sleep_quality")
    out += ["", "## Food (Cadence food log; private, never read aloud)"]
    f = t.get("food") or {}
    if f.get("last_logged"):
        out.append(f"- days logged in the last 7: {f['days_logged_7d']}; last logged {f['last_logged']}")
        for label, key in (("calories (kcal/day)", "calories"), ("protein (g/day)", "protein_g")):
            v = f[key]
            g = lambda x: "–" if x is None else f"{x:g}"
            out.append(f"- {label}: last 7d {g(v['last_7d'])}, prior 7d {g(v['prior_7d'])}, 4 weeks ago {g(v['4wk_ago'])}")
    else:
        out.append("- nothing logged in 5 weeks")
    out += ["", "## Japanese (nihongo-practice)"]
    out.append(f"- streak: {j['streak_days']} days; last studied {j['last_study_day'] or 'never'}")
    m = j["last_30d"]
    out.append(f"- last 30 days: {m.get('reviews') or 0} reviews on {m.get('days_studied') or 0} days, accuracy {pct(m.get('accuracy'))},"
               f" {m.get('lapses') or 0} lapses, {m.get('new') or 0} new cards")
    for wk in j["by_week"]:
        out.append(f"  - week of {wk['week']}: {wk['reviews']} reviews on {wk['days_studied']} days, {pct(wk['accuracy'])}")
    if j["skills_30d"]:
        out.append("- by skill (weakest first): " + ", ".join(f"{s['skill']} {pct(s['accuracy'])} of {s['reviews']}" for s in j["skills_30d"]))
    if j["weak_cards_30d"]:
        out.append("- missed most (30d): " + ", ".join(
            f"{c['front']}{' (' + c['meaning'] + ')' if c['meaning'] else ''} {c['missed']}/{c['reviews']}" for c in j["weak_cards_30d"]))
    if j["suspended_90d"]:
        out.append("- suspended: " + ", ".join(c["front"] or "?" for c in j["suspended_90d"]))
    if j["time_of_day_30d"]:
        out.append("- studies in the: " + ", ".join(f"{k} {v}" for k, v in sorted(j["time_of_day_30d"].items(), key=lambda kv: -kv[1])))
    out += ["", "## Reading (Trove)"]
    if r.get("saved") or r.get("read"):
        out.append(f"- last 30 days: {r.get('saved', 0)} saved, {r.get('read', 0)} read, {r.get('minutes', 0)} min")
        if r.get("topics"):
            out.append("- topics: " + ", ".join(f"{k} ({v})" for k, v in r["topics"].items()))
    else:
        out.append("- nothing in the last 30 days")
    out += ["", "## How Eva can help (goals first, then well-being, then habits)"]
    if not notes:
        out.append("- nothing stands out this week")
    for n in notes:
        out.append(f"- [{n['priority']} · {n['area']} · {n['where']}] {n['signal']}. {n['suggestion']}")
    return "\n".join(out) + "\n"


def render_recent(rec: dict) -> str:
    out = [f"# {rec['app']}: {rec['since']} → {rec['through']}", ""]
    out.append("- events: " + (", ".join(f"{k} {v}" for k, v in sorted(rec["kinds"].items())) or "none"))
    out.append("- total: " + json.dumps(rec["total"], ensure_ascii=False, sort_keys=True))
    for day, d in rec["days"].items():
        d = {k: v for k, v in d.items() if v not in (None, [], {}, 0, False)}
        if rec["app"] == "cadence":
            d.pop("workouts", None)
        out.append(f"- {day}: " + json.dumps(d, ensure_ascii=False, sort_keys=True))
    return "\n".join(out) + "\n"


# ----------------------------------------------------------------------- main


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="Eva's local store of app events (ASC-83).")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("recent", help="what happened in the last N days for an app")
    s.add_argument("app")
    s.add_argument("--days", type=int, default=7)
    s.add_argument("--json", action="store_true")
    s = sub.add_parser("trends", help="computed trends")
    s.add_argument("--json", action="store_true")
    sub.add_parser("review", help="trends plus how-to-help notes, markdown")
    sub.add_parser("last-run", help="the last intake run and what was learned")
    s = sub.add_parser("learned", help="record a takeaway for a run")
    s.add_argument("--run", type=int)
    s.add_argument("text")
    s = sub.add_parser("correct", help="record a correction for an event")
    s.add_argument("app")
    s.add_argument("seq", type=int)
    s.add_argument("--reason", required=True)
    g = s.add_mutually_exclusive_group(required=True)
    g.add_argument("--data", help="replacement data, JSON")
    g.add_argument("--void", action="store_true")
    sub.add_parser("rebuild", help="re-ingest the archive and rebuild all rollups")
    sub.add_parser("backup", help="back up the DB now")
    sub.add_parser("stats", help="row counts and size")
    a = p.parse_args(argv)

    tz = os.environ.get("EVA_TZ", "Asia/Tokyo")
    now = datetime.now(timezone.utc)
    store = Store(store_dir(), tz)
    try:
        if a.cmd == "recent":
            rec = store.recent(a.app, a.days, now)
            print(json.dumps(rec, ensure_ascii=False, indent=2) if a.json else render_recent(rec), end="" if not a.json else "\n")
        elif a.cmd == "trends":
            t = trends(store, now)
            print(json.dumps(t, ensure_ascii=False, indent=2) if a.json else render_review(t, help_notes(t)))
        elif a.cmd == "review":
            t = trends(store, now)
            print(render_review(t, help_notes(t)), end="")
        elif a.cmd == "last-run":
            print(json.dumps(store.last_run(), ensure_ascii=False, indent=2))
        elif a.cmd == "learned":
            run = store.add_learning(a.text, now, a.run)
            print(f"recorded for run {run}")
        elif a.cmd == "correct":
            repl = None if a.void else json.loads(a.data)
            cid = store.correct(a.app, a.seq, a.reason, repl, now)
            print(f"correction {cid} recorded for {a.app} {a.seq}")
        elif a.cmd == "rebuild":
            added = store.rebuild_from_archive(now)
            days = store.rebuild_rollups(now)
            print(f"rebuilt: {added} events added from the archive, {days} day rollups")
        elif a.cmd == "backup":
            print(store.backup(now))
        elif a.cmd == "stats":
            print(json.dumps(store.stats(), indent=2, sort_keys=True))
    except (StoreError, ValueError) as e:
        print(f"eva-store: {e}", file=sys.stderr)
        return 1
    finally:
        store.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
