import contextlib
import io
import json
import tempfile
import unittest
import urllib.parse
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import eva_poll as ep
import eva_store as es

T0 = datetime(2026, 11, 29, 3, 0, tzinfo=timezone.utc)


def item(seq, kind="workout_logged", occurred_at="2026-11-28T07:00:00Z", **data):
    return {"seq": seq, "kind": kind, "occurred_at": occurred_at, "data": data}


class FakeApps:
    """The feeds and hermes, in memory. `feeds[app]` is that app's full log;
    `hermes_status` is what the API server answers."""

    def __init__(self, feeds, hermes_status=200):
        self.feeds = feeds
        self.hermes_status = hermes_status
        self.gets = []
        self.posts = []
        self.down = set()

    def __call__(self, method, url, headers, body, timeout):
        if method == "POST":
            self.posts.append({"url": url, "headers": headers, "body": json.loads(body)})
            reply = {"choices": [{"message": {"content": "noted"}}]}
            return self.hermes_status, json.dumps(reply).encode()
        parsed = urllib.parse.urlparse(url)
        app = parsed.hostname.split(".")[0]
        if app in self.down:
            raise ep.PollError("unreachable: connection refused")
        q = urllib.parse.parse_qs(parsed.query)
        after, limit = int(q["after"][0]), int(q["limit"][0])
        assert limit <= ep.PAGE_LIMIT
        self.gets.append((app, after, limit))
        rows = [i for i in self.feeds.get(app, []) if i["seq"] > after]
        page = rows[:limit]
        return 200, json.dumps({
            "items": page,
            "next": page[-1]["seq"] if page else after,
            "more": len(rows) > limit,
        }).encode()


class Slack:
    def __init__(self, works=True):
        self.posted = []
        self.works = works

    def __call__(self, text):
        self.posted.append(text)
        return self.works


def config(state_dir, apps=("cadence", "nihongo")):
    return ep.Config(
        apps=[ep.App(a, f"https://{a}.test", f"key-{a}") for a in apps],
        hermes_url="http://127.0.0.1:8642/v1/chat/completions",
        hermes_key="hk",
        hermes_model="hermes-agent",
        state_dir=Path(state_dir),
        slack_script=Path("/nonexistent"),
        tz="Asia/Tokyo",
    )


def cursors(state_dir):
    return ep.read_json(Path(state_dir) / "cursors.json", {})


def status(state_dir):
    return ep.read_json(Path(state_dir) / "status.json", {})


def quiet(*_):
    pass


class Paging(unittest.TestCase):
    def test_pages_until_more_is_false(self):
        feed = [item(s) for s in range(1, 451)]
        http = FakeApps({"cadence": feed})
        items, cursor = ep.fetch_app(http, ep.App("cadence", "https://cadence.test", "k"), 0)
        self.assertEqual([i["seq"] for i in items], list(range(1, 451)))
        self.assertEqual(cursor, 450)
        self.assertEqual(http.gets, [("cadence", 0, 200), ("cadence", 200, 200), ("cadence", 400, 100)])

    def test_caps_at_500_and_leaves_the_rest_for_next_tick(self):
        feed = [item(s) for s in range(1, 701)]
        http = FakeApps({"cadence": feed})
        items, cursor = ep.fetch_app(http, ep.App("cadence", "https://cadence.test", "k"), 0)
        self.assertEqual(len(items), 500)
        self.assertEqual(cursor, 500)
        self.assertEqual(http.gets[-1], ("cadence", 400, 100))

    def test_starts_from_the_saved_cursor(self):
        with tempfile.TemporaryDirectory() as d:
            ep.write_json(Path(d) / "cursors.json", {"cadence": 3})
            http = FakeApps({"cadence": [item(s) for s in range(1, 6)]})
            self.assertTrue(ep.tick(config(d, ["cadence"]), http, Slack(), T0, log=quiet))
            self.assertEqual(http.gets[0], ("cadence", 3, 200))
            raw = [json.loads(l)["seq"] for l in http.posts[0]["body"]["messages"][0]["content"].splitlines() if l.startswith("{")]
            self.assertEqual(raw, [4, 5])
            self.assertEqual(cursors(d), {"cadence": 5})

    def test_a_backwards_cursor_is_an_error(self):
        def http(*_):
            return 200, json.dumps({"items": [], "next": 2, "more": False}).encode()

        with self.assertRaises(ep.PollError):
            ep.fetch_page(http, ep.App("cadence", "https://c", "k"), 5, 200)

    def test_bad_status_is_an_error(self):
        with self.assertRaises(ep.PollError):
            ep.fetch_page(lambda *_: (401, b""), ep.App("cadence", "https://c", "k"), 0, 200)


class CursorsOnlyAfterHermes(unittest.TestCase):
    def feeds(self):
        return {"cadence": [item(1), item(2)], "nihongo": [item(10, "review_logged", result="got_it")]}

    def test_saved_after_200(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds())
            self.assertTrue(ep.tick(config(d), http, Slack(), T0, log=quiet))
            self.assertEqual(len(http.posts), 1)
            self.assertEqual(cursors(d), {"cadence": 2, "nihongo": 10})

    def test_not_saved_when_hermes_fails(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds(), hermes_status=502)
            self.assertFalse(ep.tick(config(d), http, Slack(), T0, log=quiet))
            self.assertEqual(cursors(d), {})
            self.assertEqual(status(d)["hermes"]["last_error"][:18], "hermes answered 50")
            # Next tick, hermes is back: the same rows are delivered again.
            http.hermes_status = 200
            self.assertTrue(ep.tick(config(d), http, Slack(), T0 + timedelta(minutes=15), log=quiet))
            self.assertEqual(cursors(d), {"cadence": 2, "nihongo": 10})
            body = lambda n: http.posts[n]["body"]["messages"][0]["content"].split("\n", 1)[1]
            self.assertEqual(body(0), body(1))

    def test_hermes_unreachable_counts_as_failure(self):
        def http(method, url, headers, body, timeout):
            if method == "POST":
                raise ep.PollError("unreachable: connection refused")
            return FakeApps(self.feeds())(method, url, headers, body, timeout)

        with tempfile.TemporaryDirectory() as d:
            self.assertFalse(ep.tick(config(d), http, Slack(), T0, log=quiet))
            self.assertEqual(cursors(d), {})

    def test_one_app_down_still_delivers_the_other(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds())
            http.down.add("nihongo")
            self.assertFalse(ep.tick(config(d), http, Slack(), T0, log=quiet))
            self.assertEqual(cursors(d), {"cadence": 2})
            self.assertIn("## cadence", http.posts[0]["body"]["messages"][0]["content"])
            self.assertNotIn("## nihongo", http.posts[0]["body"]["messages"][0]["content"])
            self.assertTrue(status(d)["nihongo"]["failing_since"])

    def test_request_shape(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds())
            ep.tick(config(d), http, Slack(), T0, log=quiet)
            post = http.posts[0]
            self.assertEqual(post["url"], "http://127.0.0.1:8642/v1/chat/completions")
            self.assertEqual(post["headers"]["X-Hermes-Session-Key"], "eva-intake")
            self.assertEqual(post["headers"]["X-Hermes-Session-Id"], "eva-intake-2026-11-29T03-00-00Z")
            self.assertEqual(post["headers"]["Authorization"], "Bearer hk")
            self.assertIn("eva-intake skill", post["body"]["messages"][0]["content"])

    def test_fresh_session_id_per_tick(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds(), hermes_status=500)
            ep.tick(config(d), http, Slack(), T0, log=quiet)
            ep.tick(config(d), http, Slack(), T0 + timedelta(minutes=15), log=quiet)
            ids = {p["headers"]["X-Hermes-Session-Id"] for p in http.posts}
            self.assertEqual(len(ids), 2)

    def test_cursor_file_is_written_atomically(self):
        with tempfile.TemporaryDirectory() as d:
            ep.tick(config(d), FakeApps(self.feeds()), Slack(), T0, log=quiet)
            self.assertEqual(sorted(p.name for p in Path(d).iterdir() if p.name.endswith(".tmp")), [])


class EmptyTick(unittest.TestCase):
    def test_nothing_new_never_calls_hermes(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [], "nihongo": []})
            self.assertTrue(ep.tick(config(d), http, Slack(), T0, log=quiet))
            self.assertEqual(http.posts, [])
            self.assertEqual(len(http.gets), 2)
            self.assertEqual(cursors(d), {})

    def test_already_handled_items_are_not_redelivered(self):
        # hermes acted and marked them, but its 200 never reached us.
        with tempfile.TemporaryDirectory() as d:
            ep.write_json(Path(d) / "handled.json", {"cadence": 2})
            http = FakeApps({"cadence": [item(1), item(2)]})
            self.assertTrue(ep.tick(config(d, ["cadence"]), http, Slack(), T0, log=quiet))
            self.assertEqual(http.posts, [])
            self.assertEqual(cursors(d), {"cadence": 2})

    def test_dry_run_calls_and_saves_nothing(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [item(1)]})
            out = []
            ep.tick(config(d, ["cadence"]), http, Slack(), T0, dry_run=True, log=out.append)
            self.assertEqual(http.posts, [])
            self.assertEqual(cursors(d), {})
            self.assertTrue(any("## cadence" in line for line in out))


class Alerts(unittest.TestCase):
    def test_fires_once_after_two_hours_and_clears_once(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [], "nihongo": []})
            http.down.add("nihongo")
            slack = Slack()
            for n in range(12):  # three hours of ticks
                ep.tick(config(d), http, slack, T0 + timedelta(minutes=15 * n), log=quiet)
            self.assertEqual(len(slack.posted), 1)
            self.assertIn("nihongo feed has been failing for 2h", slack.posted[0])
            self.assertIn("unreachable", slack.posted[0])

            http.down.clear()
            for n in range(12, 16):
                ep.tick(config(d), http, slack, T0 + timedelta(minutes=15 * n), log=quiet)
            self.assertEqual(len(slack.posted), 2)
            self.assertEqual(slack.posted[1], "eva-poll: the nihongo feed is working again.")
            self.assertFalse(status(d)["nihongo"]["alerted"])

    def test_short_outage_posts_nothing(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": []})
            http.down.add("cadence")
            slack = Slack()
            for n in range(7):  # 1h30
                ep.tick(config(d, ["cadence"]), http, slack, T0 + timedelta(minutes=15 * n), log=quiet)
            http.down.clear()
            ep.tick(config(d, ["cadence"]), http, slack, T0 + timedelta(hours=2), log=quiet)
            self.assertEqual(slack.posted, [])

    def test_hermes_failing_is_alerted(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [item(1)]}, hermes_status=500)
            slack = Slack()
            for n in range(9):
                ep.tick(config(d, ["cadence"]), http, slack, T0 + timedelta(minutes=15 * n), log=quiet)
            self.assertEqual(len(slack.posted), 1)
            self.assertIn("hermes intake run has been failing", slack.posted[0])

    def test_a_failed_post_is_retried(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": []})
            http.down.add("cadence")
            slack = Slack(works=False)
            for n in range(9):
                ep.tick(config(d, ["cadence"]), http, slack, T0 + timedelta(minutes=15 * n), log=quiet)
            self.assertEqual(len(slack.posted), 1)  # 2h00 is tick 8
            slack.works = True
            ep.tick(config(d, ["cadence"]), http, slack, T0 + timedelta(minutes=15 * 9), log=quiet)
            ep.tick(config(d, ["cadence"]), http, slack, T0 + timedelta(minutes=15 * 10), log=quiet)
            self.assertEqual(len(slack.posted), 2)

    def test_status_records_success_and_error(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": []})
            ep.tick(config(d, ["cadence"]), http, Slack(), T0, log=quiet)
            http.down.add("cadence")
            ep.tick(config(d, ["cadence"]), http, Slack(), T0 + timedelta(minutes=15), log=quiet)
            s = status(d)["cadence"]
            self.assertEqual(s["last_success"], "2026-11-29T03:00:00Z")
            self.assertEqual(s["last_error_at"], "2026-11-29T03:15:00Z")
            self.assertEqual(s["failing_since"], "2026-11-29T03:15:00Z")


class Init(unittest.TestCase):
    def test_cursor_lands_just_before_the_date(self):
        feed = [
            item(1, occurred_at="2026-10-01T00:00:00.123456Z"),
            item(2, occurred_at="2026-11-01T00:00:00Z"),
            item(4, occurred_at="2026-11-10T00:00:00Z"),
        ]
        with tempfile.TemporaryDirectory() as d:
            got = ep.init_cursor(config(d, ["cadence"]), FakeApps({"cadence": feed}), "cadence",
                                 datetime(2026, 11, 5, tzinfo=timezone.utc), log=quiet)
            self.assertEqual(got, 2)
            self.assertEqual(cursors(d), {"cadence": 2})

    def test_date_after_everything_is_the_end(self):
        with tempfile.TemporaryDirectory() as d:
            got = ep.init_cursor(config(d, ["cadence"]), FakeApps({"cadence": [item(1), item(2)]}), "cadence",
                                 datetime(2027, 1, 1, tzinfo=timezone.utc), log=quiet)
            self.assertEqual(got, 2)

    def test_unconfigured_app(self):
        with tempfile.TemporaryDirectory() as d, self.assertRaises(ep.PollError):
            ep.init_cursor(config(d, ["cadence"]), FakeApps({}), "trove", T0, log=quiet)


class Mark(unittest.TestCase):
    def test_marks_only_go_up(self):
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(io.StringIO()):
            cfg = config(d)
            ep.tick(cfg, FakeApps({"cadence": [item(n) for n in range(1, 11)],
                                   "nihongo": [item(n, "review_logged") for n in range(1, 6)]}), Slack(), T0, log=quiet)
            self.assertEqual(ep.mark(cfg, ["cadence", "10", "nihongo", "5"]), 0)
            self.assertEqual(ep.mark(cfg, ["cadence", "4"]), 0)
            self.assertEqual(ep.read_json(Path(d) / "handled.json", {}), {"cadence": 10, "nihongo": 5})
            self.assertEqual(ep.mark(cfg, ["nope", "1"]), 2)

    def test_refuses_a_seq_the_store_does_not_hold(self):
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(io.StringIO()) as err:
            cfg = config(d, ["cadence"])
            ep.tick(cfg, FakeApps({"cadence": [item(1), item(2)]}), Slack(), T0, log=quiet)
            self.assertEqual(ep.mark(cfg, ["cadence", "3"]), 1)
            self.assertIn("not in the store yet", err.getvalue())
            self.assertEqual(ep.read_json(Path(d) / "handled.json", {}), {})
            self.assertEqual(ep.mark(cfg, ["cadence", "2"]), 0)


def store(d):
    return es.Store(Path(d) / "store", "Asia/Tokyo")


class StoreFirst(unittest.TestCase):
    """ASC-83: every fetched item is stored before hermes is woken."""

    def feeds(self):
        return {"cadence": [item(1), item(2)], "nihongo": [item(10, "review_logged", result="got_it")]}

    def test_items_are_stored_and_the_run_recorded(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds())
            self.assertTrue(ep.tick(config(d), http, Slack(), T0, log=quiet))
            st = store(d)
            self.assertEqual((st.max_seq("cadence"), st.max_seq("nihongo")), (2, 10))
            run = st.last_run()
            self.assertEqual(run["status"], "answered")
            self.assertEqual(run["reply"], "noted")
            self.assertEqual(run["counts"], {"cadence": 2, "nihongo": 1})
            self.assertIn("## cadence (seq 1–2)", run["summary"])
            self.assertNotIn('{"seq"', run["summary"])  # summary only, no raw items
            st.close()
            first = http.posts[0]["body"]["messages"][0]["content"].splitlines()[0]
            self.assertIn(f"run {run['id']}", first)
            self.assertTrue(list((Path(d) / "store" / "archive").glob("*/cadence.jsonl.gz")))

    def test_hermes_failing_keeps_the_items_stored_and_the_cursor_put(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps(self.feeds(), hermes_status=502)
            self.assertFalse(ep.tick(config(d), http, Slack(), T0, log=quiet))
            self.assertEqual(cursors(d), {})
            st = store(d)
            self.assertEqual(st.max_seq("cadence"), 2)
            self.assertEqual(st.last_run()["status"], "failed")
            st.close()
            # The redelivery is stored once, not twice.
            http.hermes_status = 200
            self.assertTrue(ep.tick(config(d), http, Slack(), T0 + timedelta(minutes=15), log=quiet))
            st = store(d)
            self.assertEqual(st.stats()["apps"]["cadence"]["events"], 2)
            st.close()

    def test_a_store_that_cannot_open_blocks_hermes_and_cursors(self):
        with tempfile.TemporaryDirectory() as d:
            cfg = config(d)
            cfg.store_dir = Path(d) / "store"
            cfg.store_dir.write_text("not a directory")
            http = FakeApps(self.feeds())
            self.assertFalse(ep.tick(cfg, http, Slack(), T0, log=quiet))
            self.assertEqual(http.posts, [])
            self.assertEqual(cursors(d), {})
            self.assertTrue(status(d)["store"]["failing_since"])

    def test_a_failed_app_write_leaves_that_app_out(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [item(1)], "nihongo": [{"seq": 5, "kind": "review_logged"}]})  # no occurred_at
            self.assertFalse(ep.tick(config(d), http, Slack(), T0, log=quiet))
            content = http.posts[0]["body"]["messages"][0]["content"]
            self.assertIn("## cadence", content)
            self.assertNotIn("## nihongo", content)
            self.assertEqual(cursors(d), {"cadence": 1})
            self.assertIn("malformed", status(d)["store"]["last_error"])

    def test_dry_run_stores_nothing(self):
        with tempfile.TemporaryDirectory() as d:
            ep.tick(config(d, ["cadence"]), FakeApps({"cadence": [item(1)]}), Slack(), T0, dry_run=True, log=quiet)
            self.assertFalse((Path(d) / "store").exists())

    def test_backup_runs_once_a_day(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [item(1)]})
            for n in range(3):
                ep.tick(config(d, ["cadence"]), http, Slack(), T0 + timedelta(minutes=15 * n), log=quiet)
            backups = list((Path(d) / "store" / "backup").glob("eva-*.db"))
            self.assertEqual([b.name for b in backups], ["eva-2026-11-29.db"])


class Backfill(unittest.TestCase):
    def test_copies_the_feed_without_touching_cursors_or_hermes(self):
        feed = [item(n, occurred_at=f"2026-11-{n:02d}T00:00:00Z") for n in range(1, 30)]
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": feed})
            added = ep.backfill(config(d, ["cadence"]), http, "cadence", datetime(2026, 11, 10, tzinfo=timezone.utc), T0, log=quiet)
            self.assertEqual(added, 20)
            self.assertEqual(http.posts, [])
            self.assertEqual(cursors(d), {})
            again = ep.backfill(config(d, ["cadence"]), http, "cadence", None, T0, log=quiet)
            self.assertEqual(again, 9)  # only the ones before the 10th were missing


class Review(unittest.TestCase):
    def test_sends_the_weekly_review_and_records_it(self):
        with tempfile.TemporaryDirectory() as d:
            http = FakeApps({"cadence": [item(1, log_id="a", status="completed", session_date="2026-11-28")]})
            ep.tick(config(d, ["cadence"]), http, Slack(), T0, log=quiet)
            self.assertTrue(ep.review(config(d, ["cadence"]), http, T0, log=quiet))
            msg = http.posts[-1]["body"]["messages"][0]["content"]
            self.assertIn('section "Weekly review"', msg)
            self.assertIn("## How Eva can help", msg)
            self.assertIn("eva-intake-review-", http.posts[-1]["headers"]["X-Hermes-Session-Id"])
            st = store(d)
            self.assertEqual(st.last_run("review")["status"], "answered")
            st.close()


class FakeGoals:
    """The board's meals API and Cadence's goals, in memory (ASC-90). Any other
    URL goes to `rest` (the feeds and hermes)."""

    def __init__(self, goals, targets=None, people=None, rest=None):
        self.goals = goals  # user id -> Cadence's /api/food/goals body, or an int status
        self.targets = dict(targets or {})
        self.people = people if people is not None else {"michael": "u-mi", "nozomi": "u-no"}
        self.rest = rest
        self.writes = []

    def __call__(self, method, url, headers, body, timeout):
        p = urllib.parse.urlparse(url)
        if p.hostname == "board.test":
            assert headers["Authorization"] == "Bearer bt"
            if p.path == "/api/eva/meals" and method == "GET":
                return 200, json.dumps({"cadence": self.people, "targets": self.targets}).encode()
            who = p.path.rsplit("/", 1)[1]
            self.writes.append((method, who, json.loads(body) if body else None))
            if method == "PUT":
                self.targets[who] = json.loads(body)
            else:
                self.targets.pop(who, None)
            return 200, b'{"ok": true}'
        if p.path == "/api/food/goals":
            assert headers["Authorization"] == "Bearer key-cadence"
            g = self.goals[urllib.parse.parse_qs(p.query)["user_id"][0]]
            return (g, b"nope") if isinstance(g, int) else (200, json.dumps(g).encode())
        return self.rest(method, url, headers, body, timeout)


def goals_config(state_dir):
    cfg = config(state_dir, ["cadence"])
    cfg.board_url, cfg.board_token = "https://board.test", "bt"
    return cfg


GOAL = {"effective_from": "2026-12-01", "calories": 2200, "protein_pct": 36, "fat_pct": 28, "carbs_pct": 36}


class Goals(unittest.TestCase):
    def test_cadence_goal_shapes(self):
        self.assertEqual(ep.goal_from_cadence(GOAL), {"kcal": 2200, "protein": 36, "fat": 28, "carbs": 36})
        self.assertEqual(ep.goal_from_cadence({**GOAL, "calories": 2200.0}), {"kcal": 2200, "protein": 36, "fat": 28, "carbs": 36})
        self.assertIsNone(ep.goal_from_cadence(None))
        self.assertIsNone(ep.goal_from_cadence({**GOAL, "fat_pct": None}))
        # Today's Cadence (grams, before ASC-89): no goal, and never converted.
        self.assertIsNone(ep.goal_from_cadence({"calories": 2200, "protein_g": 180, "fat_g": 70, "carbs_g": 200}))
        with self.assertRaises(ep.PollError):
            ep.goal_from_cadence({**GOAL, "fat_pct": 30})
        with self.assertRaises(ep.PollError):
            ep.goal_from_cadence({**GOAL, "protein_pct": 35.5, "carbs_pct": 36.5})

    def test_copies_changed_goals_and_clears_missing_ones(self):
        http = FakeGoals(
            {"u-mi": {"current": GOAL}, "u-no": {"current": None}},
            targets={"nozomi": {"kcal": 1800, "protein": 30, "fat": 30, "carbs": 40, "grams": {}}},
        )
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(ep.sync_goals(goals_config(d), http, log=quiet))
        self.assertEqual(http.writes, [
            ("PUT", "michael", {"kcal": 2200, "protein": 36, "fat": 28, "carbs": 36}),
            ("DELETE", "nozomi", None),
        ])
        # The same goals next tick: nothing to write.
        http.targets["michael"]["grams"] = {"protein": 198}
        http.writes.clear()
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(ep.sync_goals(goals_config(d), http, log=quiet))
        self.assertEqual(http.writes, [])

    def test_one_failure_leaves_that_target_alone_and_the_rest_synced(self):
        http = FakeGoals({"u-mi": 500, "u-no": {"current": {**GOAL, "calories": 1700}}},
                         targets={"michael": {"kcal": 2000, "protein": 30, "fat": 30, "carbs": 40}})
        with tempfile.TemporaryDirectory() as d:
            err = ep.sync_goals(goals_config(d), http, log=quiet)
        self.assertIn("michael", err)
        self.assertEqual(http.writes, [("PUT", "nozomi", {"kcal": 1700, "protein": 36, "fat": 28, "carbs": 36})])
        self.assertEqual(http.targets["michael"]["kcal"], 2000)

    def test_skipped_without_a_board_token_or_cadence(self):
        http = FakeGoals({})
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(ep.sync_goals(config(d, ["cadence"]), http, log=quiet))
            no_cadence = goals_config(d)
            no_cadence.apps = []
            self.assertIsNone(ep.sync_goals(no_cadence, http, log=quiet))
        self.assertEqual(http.writes, [])

    def test_a_tick_syncs_goals_without_waking_hermes(self):
        feeds = FakeApps({"cadence": []})
        http = FakeGoals({"u-mi": {"current": GOAL}, "u-no": {"current": GOAL}}, rest=feeds)
        with tempfile.TemporaryDirectory() as d:
            self.assertTrue(ep.tick(goals_config(d), http, Slack(), T0, log=quiet))
            self.assertIsNotNone(status(d)["goals"]["last_success"])
            # A dry run reports but writes nothing.
            http.targets.clear(); http.writes.clear()
            self.assertTrue(ep.tick(goals_config(d), http, Slack(), T0, dry_run=True, log=quiet))
            self.assertEqual(http.writes, [])
        self.assertEqual(feeds.posts, [])

    def test_reads_the_board_settings(self):
        with tempfile.TemporaryDirectory() as home:
            Path(home, ".env").write_text("WALLBOARD_TOKEN=wt\n")
            cfg = ep.load_config({"HERMES_HOME": home})
            self.assertEqual((cfg.board_url, cfg.board_token), ("https://eva-board.exe.xyz", "wt"))


class Config(unittest.TestCase):
    def test_reads_hermes_env_file_and_skips_apps_without_a_key(self):
        with tempfile.TemporaryDirectory() as home:
            Path(home, ".env").write_text('EVA_APP_KEY="ck"\nAPI_SERVER_KEY=hk\nAPI_SERVER_PORT=9000\n')
            cfg = ep.load_config({"HERMES_HOME": home, "NIHONGO_EVA_API_KEY": "nk"})
            self.assertEqual([(a.name, a.key) for a in cfg.apps], [("cadence", "ck"), ("nihongo", "nk")])
            self.assertEqual(cfg.apps[0].base_url, "https://cadence-fitness.exe.xyz")
            self.assertEqual(cfg.hermes_url, "http://127.0.0.1:9000/v1/chat/completions")
            self.assertEqual(cfg.state_dir, Path(home) / "eva-poll")
            self.assertEqual(cfg.store_path, Path(home) / "eva-poll" / "store")

    def test_trove_needs_both_url_and_key(self):
        with tempfile.TemporaryDirectory() as home:
            only_key = ep.load_config({"HERMES_HOME": home, "TROVE_EVA_API_KEY": "tk"})
            self.assertEqual(only_key.apps, [])
            only_url = ep.load_config({"HERMES_HOME": home, "TROVE_EVA_URL": "https://trove.int.exe.xyz"})
            self.assertEqual(only_url.apps, [])
            both = ep.load_config({"HERMES_HOME": home, "TROVE_EVA_API_KEY": "tk", "TROVE_EVA_URL": "https://trove.int.exe.xyz/"})
            self.assertEqual([(a.name, a.base_url) for a in both.apps], [("trove", "https://trove.int.exe.xyz")])


class Digest(unittest.TestCase):
    def test_nihongo_session_becomes_one_summary_line_plus_raw_items(self):
        reviews = [
            item(100 + n, "review_logged", "2026-11-29T00:10:00Z", session_id="s1", skill="vocab",
                 result="got_it", front=f"w{n}", meaning="m", box_before=1, box_after=2)
            for n in range(5)
        ] + [
            item(105, "review_logged", "2026-11-29T00:11:00Z", session_id="s1", skill="grammar",
                 result="missed", front="食べる", meaning="to eat", box_before=4, box_after=1, suspended=None),
            item(106, "milestone", "2026-11-29T00:11:00Z", milestone_type="streak", streak_days=7, session_date="2026-11-29"),
        ]
        text = ep.build_digest(OrderedDict(nihongo=reviews), "T", "Asia/Tokyo")
        self.assertIn("- 1 session, 6 reviews, 5 got it, 1 missed", text)
        self.assertIn("session 2026-11-29: 6 reviews, 5 got it; missed: 食べる (to eat); by skill: vocab 5/5, grammar 0/1", text)
        self.assertIn("lapses on mature cards: 食べる (box 4→1)", text)
        self.assertIn("milestone: 7-day study streak on 2026-11-29", text)
        raw = [json.loads(l) for l in text.splitlines() if l.startswith("{")]
        self.assertEqual([r["seq"] for r in raw], list(range(100, 107)))
        self.assertNotIn("suspended", raw[5]["data"])  # nulls dropped

    def test_cadence_upserts_workouts_by_log_id(self):
        items = [
            item(1, occurred_at="2026-11-28T07:00:00Z", log_id="a", status="partial", session_date="2026-11-28",
                 session_type="run", day_of_week="saturday"),
            item(2, occurred_at="2026-11-28T08:00:00Z", log_id="a", status="completed", session_date="2026-11-28",
                 session_type="run", day_of_week="saturday", duration_minutes=30, readiness="joint_pain"),
            item(3, "health_logged", entry_date="2026-11-28", weight_kg=80.9, sleep_minutes=445, sleep_quality=4),
            item(4, "routine_reverted", from_version=4, to_version=3),
        ]
        text = ep.build_digest(OrderedDict(cadence=items), "T", "Asia/Tokyo")
        self.assertIn("workouts: 1 session logged (1 completed); 1 re-saves folded in", text)
        self.assertIn("2026-11-28 sat run: completed, 30 min, readiness joint_pain", text)
        self.assertIn("joint pain reported on 1 session", text)
        self.assertIn("2026-11-28: weight 80.9 kg, sleep 7h25 (quality 4/5)", text)
        self.assertIn("routine reverted: Michael rejected v4, back on v3", text)

    def test_cadence_food_upserts_by_entry_id_and_counts_removals(self):
        items = [
            item(10, "food_logged", entry_id="f1", local_date="2026-11-29", meal="lunch", name="Onigiri",
                 calories=210, protein_g=7, source="photo_estimate"),
            item(11, "food_logged", entry_id="f1", local_date="2026-11-29", meal="lunch", name="Onigiri",
                 calories=420, protein_g=14, source="photo_estimate"),
            item(12, "food_logged", entry_id="f2", local_date="2026-11-29", meal="snack", name="Chips",
                 calories=150, dismissed=True),
            item(13, "food_deleted", entry_id="f3", local_date="2026-11-28"),
        ]
        text = ep.build_digest(OrderedDict(cadence=items), "T", "Asia/Tokyo")
        self.assertIn("food: 2 entries logged or changed, 1 removed", text)
        self.assertIn("2026-11-29 lunch: Onigiri (420 kcal, 14 g protein, photo_estimate)", text)
        self.assertNotIn("210 kcal", text.split("Raw items")[0])
        self.assertIn("2026-11-29 snack: Chips (150 kcal, dismissed (not eaten))", text)
        self.assertNotIn("food_logged: ", text)  # not left to the unknown-kind counter

    def test_trove_lists_saves_and_totals_reading(self):
        items = [
            item(1, "saved", "2026-11-20T02:00:00Z", title="NFRs as guardrails", source="Thoughtworks",
                 saved_at="2026-11-20T02:00:00Z", topics=["architecture"]),
            item(2, "read", reading_minutes=12, topics=["architecture", "AI"]),
            item(3, "read", reading_minutes=5, topics=["architecture"]),
        ]
        text = ep.build_digest(OrderedDict(trove=items), "T", "Asia/Tokyo")
        self.assertIn("- saved: 1 item\n  - 2026-11-20 NFRs as guardrails (Thoughtworks)", text)
        self.assertIn("- read: 2 items, about 17 min of reading; top topics: architecture (2), AI (1)", text)

    def test_unknown_app_and_kind_are_counted(self):
        text = ep.build_digest(OrderedDict(newapp=[item(1, "a"), item(2, "a"), item(3, "b")]), "T", "UTC")
        self.assertIn("- a: 2 items", text)
        self.assertIn("- b: 1 item", text)

    def test_raw_items_share_a_budget_and_every_app_still_appears(self):
        # The first live backfill (370 nihongo reviews, 196 KB) was cut off by
        # hermes before the trove section; a big app must not crowd out a small one.
        big = [item(n, "review_logged", session_id="s", skill="kanji", result="got_it", front="x" * 200)
               for n in range(1, 301)]
        small = [item(n, "saved", title="t") for n in range(1, 4)]
        text = ep.build_digest(OrderedDict(nihongo=big, trove=small), "T", "UTC", raw_budget=5_000)
        self.assertLess(len(text), 8_000)
        trove = text[text.index("## trove"):]
        self.assertEqual(sum(1 for l in trove.splitlines() if l.startswith("{")), 3)
        nihongo = text[:text.index("## trove")]
        kept = [json.loads(l)["seq"] for l in nihongo.splitlines() if l.startswith("{")]
        self.assertTrue(kept and kept == list(range(1, len(kept) + 1)))
        self.assertIn(f"({300 - len(kept)} more raw items, seq {len(kept) + 1}–300, left out", nihongo)
        self.assertIn("handled through seq 300", nihongo)
        self.assertIn("- 1 session, 300 reviews, 300 got it", nihongo)  # the summary still counts all

    def test_budgets_give_leftovers_to_the_bigger_app(self):
        self.assertEqual(ep.raw_budgets(OrderedDict(a=100, b=10_000, c=50), 1_000), {"a": 100, "b": 850, "c": 50})
        self.assertEqual(ep.raw_budgets(OrderedDict(a=10, b=20), 1_000), {"a": 10, "b": 20})


if __name__ == "__main__":
    unittest.main()
