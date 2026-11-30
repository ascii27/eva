import gzip
import json
import sqlite3
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import eva_store as es

# 2026-11-29 12:00 JST, a Sunday.
NOW = datetime(2026, 11, 29, 3, 0, tzinfo=timezone.utc)
TODAY = date(2026, 11, 29)


def ev(seq, kind, occurred_at, **data):
    return {"seq": seq, "kind": kind, "occurred_at": occurred_at, "data": data}


def day(n_back: int) -> str:
    return (TODAY - timedelta(days=n_back)).isoformat()


def at(n_back: int, hour_utc: int = 0) -> str:
    return f"{day(n_back)}T{hour_utc:02d}:00:00Z"


def workout(seq, n_back, status="completed", log_id=None, hour=22, **extra):
    return ev(seq, "workout_logged", at(n_back, hour), log_id=log_id or f"log{seq}", status=status,
              session_date=day(n_back), session_type="strength", **extra)


def review(seq, n_back, result="got_it", front="猫", skill="vocab", box_before=1, **extra):
    return ev(seq, "review_logged", at(n_back), result=result, front=front, meaning="m", skill=skill,
              box_before=box_before, box_after=box_before + 1 if result == "got_it" else 1,
              session_id=f"s{n_back}", reviewed_at=at(n_back), **extra)


def health(seq, n_back, **vals):
    return ev(seq, "health_logged", at(n_back), entry_date=day(n_back), **vals)


def food(seq, n_back, entry_id, calories, meal="lunch", **extra):
    return ev(seq, "food_logged", at(n_back), entry_id=entry_id, local_date=day(n_back), meal=meal,
              name=f"food {entry_id}", calories=calories, protein_g=calories / 20, **extra)


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name)
        self.store = es.Store(self.root, "Asia/Tokyo")

    def tearDown(self):
        self.store.close()
        self.dir.cleanup()


class Ingest(Base):
    def test_dedupes_on_app_and_seq(self):
        self.assertEqual(self.store.ingest("cadence", [workout(1, 0), workout(2, 0)], NOW), 2)
        self.assertEqual(self.store.ingest("cadence", [workout(2, 0), workout(3, 0)], NOW), 1)
        self.assertEqual(self.store.ingest("nihongo", [review(1, 0)], NOW), 1)  # same seq, other app
        self.assertEqual(self.store.stats()["apps"]["cadence"]["events"], 3)

    def test_local_date_uses_the_apps_own_dates_then_the_time_zone(self):
        # 23:30 UTC on the 28th is the 29th in Tokyo.
        self.store.ingest("nihongo", [ev(1, "review_logged", "2026-11-28T23:30:00Z", result="got_it")], NOW)
        self.store.ingest("cadence", [ev(1, "health_logged", "2026-11-29T23:30:00Z", entry_date="2026-11-28")], NOW)
        rows = {(r["app"], r["local_date"], r["local_hour"]) for r in self.store.conn.execute("SELECT * FROM events")}
        self.assertEqual(rows, {("nihongo", "2026-11-29", 8), ("cadence", "2026-11-28", 8)})

    def test_events_are_append_only(self):
        self.store.ingest("cadence", [workout(1, 0)], NOW)
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.conn.execute("UPDATE events SET kind='x'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.conn.execute("DELETE FROM events")

    def test_a_malformed_item_stores_nothing(self):
        with self.assertRaises(es.StoreError):
            self.store.ingest("cadence", [workout(1, 0), {"seq": 2}], NOW)
        self.assertEqual(self.store.max_seq("cadence"), 0)
        self.assertFalse(list(self.root.glob("archive/*/*")))

    def test_new_items_are_archived_once(self):
        self.store.ingest("cadence", [workout(1, 0)], NOW)
        self.store.ingest("cadence", [workout(1, 0), workout(2, 0)], NOW)
        with gzip.open(self.root / "archive/2026-11/cadence.jsonl.gz", "rt") as f:
            seqs = [json.loads(l)["seq"] for l in f]
        self.assertEqual(seqs, [1, 2])

    def test_the_page_cache_is_bounded(self):
        self.assertEqual(self.store.conn.execute("PRAGMA cache_size").fetchone()[0], -es.CACHE_KB)
        self.assertEqual(self.store.conn.execute("PRAGMA journal_mode").fetchone()[0], "wal")


class Corrections(Base):
    def test_a_correction_changes_the_effective_record_not_the_event(self):
        self.store.ingest("cadence", [health(1, 0, weight_kg=80.0)], NOW)
        self.store.correct("cadence", 1, "typo: meant 70.0", {"entry_date": day(0), "weight_kg": 70.0}, NOW)
        raw = json.loads(self.store.conn.execute("SELECT data FROM events").fetchone()[0])
        eff = json.loads(self.store.conn.execute("SELECT data FROM effective_events").fetchone()[0])
        self.assertEqual((raw["weight_kg"], eff["weight_kg"]), (80.0, 70.0))
        self.assertEqual(self.store.recent("cadence", 1, NOW)["days"][day(0)]["health"]["weight_kg"], 70.0)

    def test_void_drops_the_event_from_everything_downstream(self):
        self.store.ingest("cadence", [workout(1, 0, "missed")], NOW)
        self.store.correct("cadence", 1, "logged by mistake", None, NOW)
        self.assertEqual(self.store.conn.execute("SELECT count(*) FROM effective_events").fetchone()[0], 0)
        self.assertEqual(self.store.recent("cadence", 1, NOW)["days"][day(0)]["status"], {})

    def test_corrections_are_append_only_and_need_a_known_event(self):
        with self.assertRaises(es.StoreError):
            self.store.correct("cadence", 9, "x", None, NOW)
        self.store.ingest("cadence", [workout(1, 0)], NOW)
        self.store.correct("cadence", 1, "x", None, NOW)
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.conn.execute("DELETE FROM corrections")


class Rollups(Base):
    def test_a_resave_replaces_the_session_by_log_id(self):
        self.store.ingest("cadence", [workout(1, 0, "partial", log_id="a", hour=1)], NOW)
        self.store.ingest("cadence", [workout(2, 0, "completed", log_id="a", hour=2)], NOW)
        d = self.store.recent("cadence", 1, NOW)["days"][day(0)]
        self.assertEqual(d["status"], {"completed": 1})

    def test_food_totals_upsert_by_entry_and_skip_dismissed_and_deleted(self):
        self.store.ingest("cadence", [
            food(1, 0, "a", 300), food(2, 0, "a", 500),          # edit: latest wins
            food(3, 0, "b", 200, meal="snack", dismissed=True),  # not eaten
            food(4, 0, "c", 400, meal="dinner"),
            ev(5, "food_deleted", at(0), entry_id="c", local_date=day(0)),
        ], NOW)
        f = self.store.recent("cadence", 1, NOW)["days"][day(0)]["food"]
        self.assertEqual((f["calories"], f["entries"], f["dismissed"]), (500, 1, 1))
        self.assertEqual(f["by_meal"], {"lunch": 500})

    def test_food_dates_come_from_the_entrys_local_date(self):
        # Logged today for yesterday: counts toward yesterday.
        self.store.ingest("cadence", [ev(1, "food_logged", at(0), entry_id="a", local_date=day(1), calories=300)], NOW)
        self.assertIn("food", self.store.recent("cadence", 2, NOW)["days"][day(1)])

    def test_a_food_entry_moved_to_another_day_counts_once(self):
        self.store.ingest("cadence", [food(1, 1, "a", 300)], NOW)
        self.store.ingest("cadence", [food(2, 0, "a", 300)], NOW)  # edited: local_date moved to today
        days = self.store.recent("cadence", 2, NOW)["days"]
        self.assertIsNone(days[day(1)]["food"])
        self.assertEqual(days[day(0)]["food"]["calories"], 300)
        self.assertEqual(self.store.recent("cadence", 7, NOW)["total"]["food_days"], 1)

    def test_recent_answers_seven_and_thirty_days(self):
        self.store.ingest("nihongo", [review(n, n) for n in range(0, 40)], NOW)
        self.assertEqual(self.store.recent("nihongo", 7, NOW)["total"]["reviews"], 7)
        self.assertEqual(self.store.recent("nihongo", 30, NOW)["total"]["reviews"], 30)
        self.assertEqual(self.store.recent("nihongo", 30, NOW)["kinds"], {"review_logged": 30})

    def test_weekly_adherence_counts_partial_and_swapped_as_done(self):
        # Mon 23 – Sun 29 Nov.
        self.store.ingest("cadence", [workout(1, 6), workout(2, 5, "partial"), workout(3, 4, "swapped"), workout(4, 3, "missed")], NOW)
        w = dict(self.store.weekly("cadence", 1, NOW))["2026-11-23"]
        self.assertEqual(w["sessions"], 4)
        self.assertEqual(w["adherence"], 0.75)

    def test_rebuild_from_archive_recreates_the_db(self):
        self.store.ingest("cadence", [workout(1, 0), health(2, 0, weight_kg=70)], NOW)
        self.store.ingest("nihongo", [review(1, 0)], NOW)
        before = self.store.recent("cadence", 7, NOW)
        self.store.close()
        (self.root / "eva.db").unlink()
        for p in self.root.glob("eva.db-*"):
            p.unlink()
        self.store = es.Store(self.root, "Asia/Tokyo")
        self.assertEqual(self.store.rebuild_from_archive(NOW), 3)
        self.assertEqual(self.store.recent("cadence", 7, NOW), before)


class Runs(Base):
    def test_last_run_holds_the_summary_reply_and_learnings(self):
        self.assertIsNone(self.store.last_run())
        with self.assertRaises(es.StoreError):
            self.store.add_learning("x", NOW)
        rid = self.store.start_run("tick", NOW, {"nihongo": 42}, "## nihongo (seq 1–42)\n- 1 session")
        self.store.finish_run(rid, "nothing to act on", ok=True)
        self.store.add_learning("still missing 食べる", NOW)
        run = self.store.last_run()
        self.assertEqual((run["id"], run["status"], run["reply"]), (rid, "answered", "nothing to act on"))
        self.assertEqual(run["learnings"], ["still missing 食べる"])
        self.assertEqual(run["counts"], {"nihongo": 42})


class Maintenance(Base):
    def test_backup_once_a_day_and_keep_seven(self):
        self.store.ingest("cadence", [workout(1, 0)], NOW)
        self.assertTrue(self.store.daily_maintenance(NOW))
        self.assertFalse(self.store.daily_maintenance(NOW + timedelta(hours=2)))
        for n in range(1, 10):
            self.assertTrue(self.store.daily_maintenance(NOW + timedelta(days=n)))
        backups = sorted(p.name for p in (self.root / "backup").glob("*.db"))
        self.assertEqual(len(backups), es.BACKUPS_KEPT)
        copy = sqlite3.connect(str(self.root / "backup" / backups[-1]))
        self.assertEqual(copy.execute("SELECT count(*) FROM events").fetchone()[0], 1)
        copy.close()


class Trends(Base):
    def seed(self):
        items = []
        seq = 0
        # Workouts: three weeks fully done, this week two missed, two with joint pain.
        for n in range(7, 28, 2):
            seq += 1
            items.append(workout(seq, n))
        items += [workout(100, 6, readiness="joint_pain"), workout(101, 4, "missed"), workout(102, 2, "missed"),
                  workout(103, 1, readiness="joint_pain")]
        self.store.ingest("cadence", items, NOW)
        # Weight going up, short sleep, high BP.
        self.store.ingest("cadence", [health(200 + n, n, weight_kg=71.0 if n > 20 else 72.0, sleep_minutes=330,
                                             systolic=140, diastolic=88) for n in range(0, 35)], NOW)
        # Japanese: a 4-day streak, one weak card, one suspended.
        rv = []
        s = 300
        for n in range(0, 4):
            for front, result in (("食べる", "missed"), ("猫", "got_it"), ("犬", "got_it")):
                s += 1
                rv.append(review(s, n, result, front=front, box_before=3 if front == "食べる" else 1))
        s += 1
        rv.append(review(s, 0, "missed", front="行く", skill="conjugation", suspended=True))
        self.store.ingest("nihongo", rv, NOW)
        self.store.ingest("trove", [ev(1, "read", at(2), topics=["platform", "AI"], reading_minutes=10)], NOW)

    def test_trends_and_help_notes(self):
        self.seed()
        t = es.trends(self.store, NOW)
        w, h, j = t["workouts"], t["health"], t["japanese"]
        self.assertEqual(w["joint_pain_14d"], 2)
        self.assertEqual(w["this_week"]["adherence"], 0.5)
        self.assertEqual(w["prior_4wk_adherence"], 1.0)
        self.assertEqual(w["readiness_run"], {"kind": "joint_pain", "sessions": 1})
        self.assertEqual(h["weight_kg"]["last_7d"], 72.0)
        self.assertEqual(h["weight_kg"]["4wk_ago"], 71.0)
        self.assertEqual(h["weight_to_goal_kg"], 4.0)
        self.assertEqual(j["streak_days"], 4)
        self.assertEqual(j["weak_cards_30d"][0]["front"], "食べる")
        self.assertEqual(j["weak_cards_30d"][0]["missed"], 4)
        self.assertEqual([c["front"] for c in j["suspended_90d"]], ["行く"])
        self.assertEqual(t["reading"]["last_30d"]["topics"], {"platform": 1, "AI": 1})

        notes = es.help_notes(t)
        areas = [(n["priority"], n["area"]) for n in notes]
        self.assertIn(("goal", "workouts"), areas)  # two joint-pain sessions
        self.assertIn(("goal", "weight"), areas)  # moving away from 68
        self.assertIn(("goal", "japanese"), areas)  # suspended card
        self.assertIn(("wellbeing", "sleep"), areas)
        self.assertIn(("wellbeing", "blood pressure"), areas)
        self.assertIn(("habit", "workouts"), areas)  # adherence slipped
        self.assertEqual(areas[-1], ("context", "reading"))
        order = [es.PRIORITY[p] for p, _ in areas]
        self.assertEqual(order, sorted(order))  # goals first, then well-being, then habits

        text = es.render_review(t, notes)
        self.assertIn("## How Eva can help", text)
        self.assertIn("食べる", text)
        self.assertIn("+4.0 kg from the 68 kg goal", text)

    def test_food_trend_and_patchy_logging_note(self):
        self.store.ingest("cadence", [food(1, 0, "a", 2000), food(2, 2, "b", 1800), food(3, 9, "c", 2400)], NOW)
        t = es.trends(self.store, NOW)
        f = t["food"]
        self.assertEqual(f["calories"]["last_7d"], 1900)
        self.assertEqual(f["calories"]["prior_7d"], 2400)
        self.assertEqual((f["days_logged_7d"], f["last_logged"]), (2, day(0)))
        notes = es.help_notes(t)
        self.assertIn(("habit", "food"), [(n["priority"], n["area"]) for n in notes])
        text = es.render_review(t, notes)
        self.assertIn("calories (kcal/day): last 7d 1900, prior 7d 2400", text)

    def test_an_empty_store_still_renders(self):
        t = es.trends(self.store, NOW)
        self.assertEqual(es.help_notes(t), [])
        self.assertIn("nothing stands out", es.render_review(t, []))

    def test_streak_allows_today_not_done_yet(self):
        self.store.ingest("nihongo", [review(1, 1), review(2, 2), review(3, 4)], NOW)
        j = es.trends(self.store, NOW)["japanese"]
        self.assertEqual((j["streak_days"], j["days_since_study"]), (2, 1))

    def test_no_study_for_days_is_a_nudge(self):
        self.store.ingest("nihongo", [review(1, 5)], NOW)
        notes = es.help_notes(es.trends(self.store, NOW))
        self.assertTrue(any("no Japanese study for 5 days" in n["signal"] for n in notes))


if __name__ == "__main__":
    unittest.main()
