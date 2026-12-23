import tempfile
import unittest
from pathlib import Path

import agent_works as aw

AW = aw.AGENT_WORKS
EVA = "U0B7PD9CWSX"

# Message text as Agent Works' ticketMessage() writes it (agent-works src/eva.ts).
QUESTION = (
    f"<@{EVA}> *ASC-95* has a question and is blocked until it's answered\n"
    "Q: How far should Eva go?\n"
    "   1. Notify-only — just tell Michael\n"
    "   2. Two-way — relay his answers\n"
    "   3. Full — decide on her own\n"
    "To answer, reply in this thread: `[[answer N #q1a2b3]]` to pick option N, or "
    "`[[answer #q1a2b3: your words]]`. One per question, in order."
)
TWO_QUESTIONS = (
    f"<@{EVA}> *ASC-95* has a question and is blocked until it's answered\n"
    "Q: Colour?\n   1. Red\n   2. Blue\n"
    "Q: Size?\n   1. S\n   2. M\n   3. L\n"
    "To answer, reply in this thread: `[[answer N #q9f8e7]]` to pick option N, or "
    "`[[answer #q9f8e7: your words]]`. One per question, in order."
)
PERMISSION = (
    f"<@{EVA}> *ASC-95* needs permission to use Bash and is blocked until someone approves\n"
    "Run npm install: npm install left-pad\n"
    "To answer, reply in this thread: `[[allow #p4c5d6]]` (this once only), or "
    "`[[deny #p4c5d6: what to do instead]]`."
)
REVIEW = (
    f"<@{EVA}> *ASC-95* ready for Michael to verify — deployed at https://eva-board.exe.xyz/, PR https://github.com/x/y/pull/2\n"
    "Deploy: healthz ok, build abc1234 live\n"
    "Agent's last message: \"done, tests pass\"\n"
    "To send the agent a message, reply in this thread: `[[tell: your words]]`.\n"
    "To ship (rebase, CI, squash-merge), only after Michael explicitly says yes to shipping it, "
    "reply in this thread: `[[ship #s7e8f9]]`."
)
# A call auto mode refused (ASC-104): a permission prompt Michael answers.
BLOCKED = (
    f"<@{EVA}> *ASC-95* was blocked by auto mode from using Bash and needs Michael's OK to go ahead\n"
    "Run: npm run deploy\n"
    "Auto mode's reason: deploys to a remote host\n"
    "To answer, reply in this thread: `[[allow #p1b2c3]]` (this once only), or "
    "`[[deny #p1b2c3: what to do instead]]`."
)
MERGED = "*ASC-95* merged (https://github.com/x/y/pull/2)"
# Status-only posts (ASC-98): they mention Eva, and nothing is needed from Michael.
STATUS_ONLY = "Status only: nothing needed from Michael. Now: {}."
STARTED = f'<@{EVA}> *ASC-95* started working on "Let Eva send replies"\n' + STATUS_ONLY.format("working")
PROGRESS = f"<@{EVA}> *ASC-95* progress: plan settled, writing tests\n" + STATUS_ONLY.format("working")
HEARTBEAT = (f"<@{EVA}> *ASC-95* still working (no update for 5 min)\nDoing: tests\n"
             "Agent's latest message: \"running jest\"\n" + STATUS_ONLY.format("in review — working on feedback"))
DEPLOY = f"<@{EVA}> *ASC-95* deploy started\n" + STATUS_ONLY.format("working — deploying")
# The reviewers found problems (ASC-117): the agent fixes them, Michael isn't needed.
REVIEW_FAILED = (f"<@{EVA}> *ASC-95* failed review; its agent is told what to fix\n- Shell injection in the log route\n"
                 + STATUS_ONLY.format("in review — the agent is fixing what the reviewers found"))
# What a failed review looks like once Michael is needed.
REVIEW_BLOCKED = (f"<@{EVA}> *ASC-95* The reviewers couldn't check this commit\n"
                  "Michael can run the reviewers again, or ship anyway with a reason, on the board.")
SHIPPING = f"<@{EVA}> *ASC-95* shipping started: rebase, CI, then squash-merge\n" + STATUS_ONLY.format("shipping")
SNAPSHOT = ("✓ ASC-95 is working (waiting for CI).\nPR https://github.com/x/y/pull/2\n"
            "Agent's latest message: \"pushing\"\nAsked the agent for a fresh update; it will post here.")


def msg(ts, text, user=AW, thread_ts=None, **extra):
    m = {"ts": ts, "user": user, "text": text, **extra}
    if thread_ts:
        m["thread_ts"] = thread_ts
    return m


def parent(ts="100.0", ticket="ASC-95", **extra):
    return msg(ts, f"*{ticket}* · Let Eva send replies &amp; instructions (Agent Works) · <https://linear.app/x|Linear>", **extra)


class BotToken(unittest.TestCase):
    def test_environment_wins(self):
        self.assertEqual(aw.bot_token({"SLACK_BOT_TOKEN": "from-env"}), "from-env")

    def test_falls_back_to_hermes_env_file(self):
        with tempfile.TemporaryDirectory() as home:
            Path(home, ".env").write_text('export SLACK_BOT_TOKEN="from-file"\n')
            self.assertEqual(aw.bot_token({"HERMES_HOME": home}), "from-file")

    def test_missing_everywhere_exits(self):
        with tempfile.TemporaryDirectory() as home, self.assertRaises(SystemExit):
            aw.bot_token({"HERMES_HOME": home})


class Parents(unittest.TestCase):
    def test_reads_ticket_and_title(self):
        self.assertEqual(aw.parse_parent(parent()), ("ASC-95", "Let Eva send replies & instructions (Agent Works)"))

    def test_only_agent_works_opens_threads(self):
        self.assertIsNone(aw.parse_parent(parent(user="U0B8PG51C5N")))

    def test_status_messages_are_not_parents(self):
        self.assertIsNone(aw.parse_parent(msg("1.0", MERGED)))

    def test_finds_newest_parent_for_ticket(self):
        found = aw.find_parent([parent("100.0"), parent("300.0", "ASC-96"), parent("200.0")], "asc-95")
        self.assertEqual(found["ts"], "200.0")
        self.assertIsNone(aw.find_parent([parent()], "ASC-1"))


class OpenAsk(unittest.TestCase):
    def test_question_with_option_counts(self):
        ask = aw.open_ask([parent(), msg("101.0", QUESTION)])
        self.assertEqual((ask["ref"], ask["kind"], ask["questions"]), ("q1a2b3", "question", [3]))

    def test_two_questions(self):
        self.assertEqual(aw.open_ask([msg("101.0", TWO_QUESTIONS)])["questions"], [2, 3])

    def test_permission(self):
        ask = aw.open_ask([msg("101.0", PERMISSION)])
        self.assertEqual((ask["ref"], ask["kind"]), ("p4c5d6", "permission"))

    def test_slack_escaping_is_undone(self):
        escaped = PERMISSION.replace("<@", "&lt;@").replace(">", "&gt;")
        self.assertEqual(aw.open_ask([msg("101.0", escaped)])["ref"], "p4c5d6")

    def test_closed_by_a_tick(self):
        thread = [msg("101.0", QUESTION), msg("102.0", "x", user=EVA), msg("103.0", "✓ Answered ASC-95 for Eva: 2. Two-way")]
        self.assertIsNone(aw.open_ask(thread))

    def test_a_cross_leaves_it_open(self):
        thread = [msg("101.0", QUESTION), msg("103.0", f"<@{EVA}> ✗ Question 1 has no option 7. Nothing was sent.")]
        self.assertEqual(aw.open_ask(thread)["ref"], "q1a2b3")

    def test_a_tell_tick_leaves_it_open(self):
        thread = [msg("101.0", QUESTION), msg("103.0", '✓ Sent to ASC-95: "hang on"')]
        self.assertEqual(aw.open_ask(thread)["ref"], "q1a2b3")

    def test_newest_prompt_wins(self):
        thread = [msg("101.0", QUESTION), msg("105.0", PERMISSION)]
        self.assertEqual(aw.open_ask(thread)["ref"], "p4c5d6")

    def test_a_later_update_replaces_it(self):
        self.assertIsNone(aw.open_ask([msg("101.0", QUESTION), msg("105.0", REVIEW)]))

    def test_others_quoting_the_format_dont_count(self):
        self.assertIsNone(aw.open_ask([msg("101.0", QUESTION, user="U0B8PG51C5N")]))

    def test_blocked_by_auto_mode_is_a_permission(self):
        ask = aw.open_ask([msg("101.0", BLOCKED)])
        self.assertEqual((ask["ref"], ask["kind"]), ("p1b2c3", "permission"))


class OpenShip(unittest.TestCase):
    def test_review_offers_its_ref(self):
        self.assertEqual(aw.open_ship([parent(), msg("101.0", REVIEW)]), "s7e8f9")

    def test_snapshot_offers_it_too(self):
        snap = "✓ ASC-95 is in review — waiting for Michael to verify.\nTo ship (rebase, CI, squash-merge), only after Michael explicitly says yes to shipping it, reply in this thread: `[[ship #sabcde]]`."
        self.assertEqual(aw.open_ship([msg("101.0", REVIEW), msg("102.0", snap)]), "sabcde")

    def test_replies_that_leave_it(self):
        thread = [msg("101.0", REVIEW), msg("102.0", '✓ Sent to ASC-95: "tweak the colour"')]
        self.assertEqual(aw.open_ship(thread), "s7e8f9")

    def test_closed_by_shipping_or_a_later_update(self):
        self.assertIsNone(aw.open_ship([msg("101.0", REVIEW), msg("102.0", "✓ Shipping ASC-95 for Eva: rebase, CI, then squash-merge.")]))
        self.assertIsNone(aw.open_ship([msg("101.0", REVIEW), msg("102.0", PROGRESS)]))
        self.assertIsNone(aw.open_ship([msg("101.0", REVIEW), msg("102.0", SHIPPING)]))

    def test_none_without_a_review(self):
        self.assertIsNone(aw.open_ship([parent(), msg("101.0", QUESTION)]))
        self.assertIsNone(aw.open_ship([msg("101.0", REVIEW, user="U0B8PG51C5N")]))


class CheckReply(unittest.TestCase):
    q = {"ref": "q1a2b3", "kind": "question", "questions": [3]}
    p = {"ref": "p4c5d6", "kind": "permission", "questions": []}

    def ok(self, text, ask):
        return aw.check_reply(text, ask)

    def refused(self, text, ask, *words):
        with self.assertRaises(aw.Refused) as e:
            aw.check_reply(text, ask)
        for w in words:
            self.assertIn(w, str(e.exception))

    def test_answers(self):
        self.assertEqual(self.ok("[[answer 2 #q1a2b3]]", self.q)[0]["option"], 2)
        self.assertEqual(self.ok("[[answer #q1a2b3: blue, but lighter]]", self.q)[0]["text"], "blue, but lighter")

    def test_several_options_for_one_question(self):
        d = self.ok("[[answer 1,3 #q1a2b3]]", self.q)[0]
        self.assertEqual((d["options"], d["option"], d["text"]), ([1, 3], None, None))
        self.assertEqual(self.ok("[[answer 3, 1 ,3 #q1a2b3]]", self.q)[0]["options"], [1, 3])
        d = self.ok("[[answer 2 #q1a2b3]]", self.q)[0]
        self.assertEqual((d["option"], "options" in d), (2, False))

    def test_several_options_are_checked_against_the_prompt(self):
        self.refused("[[answer 1,4 #q1a2b3]]", self.q, "no option 4")
        ask = {"ref": "q9f8e7", "kind": "question", "questions": [2, 3]}
        self.refused("[[answer 1,2 #q9f8e7]] [[answer 1,4 #q9f8e7]]", ask, "Question 2 has no option 4")

    def test_a_list_is_for_answers_only(self):
        self.refused("[[allow 1,2 #p4c5d6]]", self.p, "Can't read")
        self.refused("[[deny 1,2 #p4c5d6]]", self.p, "Can't read")
        self.refused("[[ship 1,2 #s7e8f9]]", None, "Can't read")
        self.refused("[[answer 1,3 #q1a2b3: and words]]", self.q, "Can't read")
        self.refused("[[answer 1, #q1a2b3]]", self.q, "Can't read")

    def test_one_answer_per_question_in_order(self):
        ask = {"ref": "q9f8e7", "kind": "question", "questions": [2, 3]}
        self.assertEqual(len(self.ok("[[answer 2 #q9f8e7]] [[answer 3 #q9f8e7]]", ask)), 2)
        self.refused("[[answer 2 #q9f8e7]]", ask, "2 question(s)", "answers 1")
        self.refused("[[answer 1 #q9f8e7]] [[answer 4 #q9f8e7]]", ask, "Question 2 has no option 4")

    def test_option_out_of_range(self):
        self.refused("[[answer 4 #q1a2b3]]", self.q, "no option 4")

    def test_permission(self):
        self.assertEqual(self.ok("[[allow #p4c5d6]]", self.p)[0]["kind"], "allow")
        self.assertEqual(self.ok("[[deny #p4c5d6: use pnpm]]", self.p)[0]["text"], "use pnpm")
        self.assertEqual(self.ok("[[deny #p4c5d6]]", self.p)[0]["kind"], "deny")

    def test_ref_is_required_and_must_be_current(self):
        self.refused("[[answer 2]]", self.q, "#q1a2b3")
        self.refused("[[answer 2 #q000000]]", self.q, "now asking #q1a2b3")

    def test_kind_must_match_the_prompt(self):
        self.refused("[[allow #q1a2b3]]", self.q, "is a question")
        self.refused("[[answer 1 #p4c5d6]]", self.p, "permission prompt")

    def test_no_open_prompt(self):
        self.refused("[[answer 2 #q1a2b3]]", None, "isn't showing an open prompt")

    def test_status_needs_no_prompt_and_takes_nothing(self):
        self.assertEqual(self.ok("[[status]]", None), [{"kind": "status"}])
        self.assertEqual(self.ok("[[ STATUS ]]", self.q), [{"kind": "status"}])
        self.refused("[[status: what are you doing?]]", None, "Can't read")
        self.refused("[[status #q1a2b3]]", self.q, "Can't read")

    def test_tell_needs_no_prompt(self):
        self.assertEqual(self.ok("[[tell: rebase on main first]]", None)[0]["text"], "rebase on main first")

    def test_ships_with_the_current_ref_alone(self):
        self.assertEqual(aw.check_reply("[[ship #s7e8f9]]", None, "s7e8f9"), [{"kind": "ship", "option": None, "ref": "s7e8f9", "text": None}])

    def test_ship_refusals(self):
        def refused(text, ship, words):
            with self.assertRaises(aw.Refused) as e:
                aw.check_reply(text, None, ship)
            self.assertIn(words, str(e.exception))
        refused("[[ship]]", "s7e8f9", "#s7e8f9")
        refused("[[ship #s000000]]", "s7e8f9", "ships with #s7e8f9")
        refused("[[ship #s7e8f9]]", None, "isn't offering a ship ref")
        refused("[[ship #s7e8f9]] [[tell: thanks]]", "s7e8f9", "of its own")
        refused("[[ship 1 #s7e8f9]]", "s7e8f9", "Can't read")
        refused("[[ship #s7e8f9: now]]", "s7e8f9", "Can't read")

    def test_shipping_is_never_told(self):
        self.refused("[[tell: ship it]]", None, "[[ship #ref]]")
        self.refused("[[tell: run harness ship]]", None, "[[ship #ref]]")

    def test_directives_only(self):
        self.refused("Michael says: [[answer 2 #q1a2b3]]", self.q, "directives only")
        self.refused("sounds good", self.q, "directives only")
        self.refused("", self.q, "No directive")

    def test_malformed(self):
        self.refused("[[answer 2 #q1a2b3: and words]]", self.q, "Can't read")
        self.refused("[[allow 1 #p4c5d6]]", self.p, "Can't read")
        self.refused("[[tell]]", None, "Can't read")

    def test_not_both_kinds_or_two_permissions(self):
        self.refused("[[answer 2 #q1a2b3]] [[allow #q1a2b3]]", self.q, "not both")
        self.refused("[[allow #p4c5d6]] [[deny #p4c5d6]]", self.p, "one [[allow]]")


class Confirmation(unittest.TestCase):
    def test_tick_after_our_post(self):
        thread = [msg("101.0", QUESTION), msg("102.0", "[[answer 2 #q1a2b3]]", user=EVA),
                  msg("103.0", "✓ Answered ASC-95 for Eva: 2. Two-way")]
        self.assertEqual(aw.confirmation(thread, "102.0"), {"ok": True, "text": "✓ Answered ASC-95 for Eva: 2. Two-way"})

    def test_cross_mentions_us(self):
        thread = [msg("103.0", f"<@{EVA}> ✗ That answer is for an earlier prompt")]
        self.assertFalse(aw.confirmation(thread, "102.0")["ok"])

    def test_mixed_lines_count_as_refused(self):
        thread = [msg("103.0", f"<@{EVA}> ✓ Sent to ASC-95: \"x\"\n✗ Not sent: shipping")]
        self.assertFalse(aw.confirmation(thread, "102.0")["ok"])

    def test_ignores_earlier_and_other_senders(self):
        thread = [msg("101.0", "✓ Answered ASC-95 for Michael: 1. A"), msg("104.0", "✓ looks right", user="U0B8PG51C5N")]
        self.assertIsNone(aw.confirmation(thread, "102.0"))


class Updates(unittest.TestCase):
    def test_latest_update_skips_confirmations(self):
        thread = [parent(), msg("101.0", QUESTION), msg("103.0", "✓ Answered ASC-95 for Eva: 2. Two-way")]
        self.assertEqual(aw.latest_update(thread)["ts"], "101.0")

    def test_needs_michael_by_kind(self):
        for text in (QUESTION, PERMISSION, REVIEW, f"<@{EVA}> *ASC-95* stopped and is waiting for Michael",
                     f"<@{EVA}> *ASC-95* shipping stopped: CI failed", f"<@{EVA}> *ASC-95* Session ended unexpectedly"):
            self.assertTrue(aw.waiting_on_michael(text), text)
        self.assertFalse(aw.waiting_on_michael(MERGED))

    def test_status_posts_never_wait_on_michael(self):
        for text in (STARTED, PROGRESS, HEARTBEAT, DEPLOY, SHIPPING):
            self.assertFalse(aw.waiting_on_michael(text), text)
        # Even one Agent Works doesn't recognise, as long as it says "Status only".
        self.assertFalse(aw.waiting_on_michael(f"<@{EVA}> *ASC-95* did something new\n" + STATUS_ONLY.format("working")))

    def test_reviewers_need_michael_only_when_they_are_stuck(self):
        self.assertFalse(aw.waiting_on_michael(REVIEW_FAILED))
        self.assertTrue(aw.waiting_on_michael(REVIEW_BLOCKED))
        self.assertEqual(aw.update_kind(REVIEW_BLOCKED), "attention")

    def test_needs_michael_leads_a_mixed_post(self):
        mixed = f"<@{EVA}> *ASC-95* ready for Michael to verify — PR x\n*ASC-95* progress: done\nTo send the agent a message, reply …"
        self.assertEqual(aw.update_kind(mixed), "review")
        self.assertTrue(aw.waiting_on_michael(mixed))

    def test_status_kinds(self):
        self.assertEqual(aw.update_kind(STARTED), "started")
        self.assertEqual(aw.update_kind(PROGRESS), "progress")
        self.assertEqual(aw.update_kind(HEARTBEAT), "progress")
        self.assertEqual(aw.update_kind(DEPLOY), "deploy_started")
        self.assertEqual(aw.update_kind(SHIPPING), "shipping")
        self.assertEqual(aw.update_kind(MERGED), "merged")
        self.assertEqual(aw.update_kind(REVIEW_FAILED), "review_failed")

    def test_kind_reads_the_first_line_only(self):
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* progress: the question has a question in it"), "progress")

    def test_kinds(self):
        self.assertEqual(aw.update_kind(QUESTION), "question")
        self.assertEqual(aw.update_kind(PERMISSION), "permission")
        self.assertEqual(aw.update_kind(BLOCKED), "permission")
        self.assertEqual(aw.update_kind(REVIEW), "review")
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* stopped and is waiting for Michael"), "waiting")
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* shipping stopped: CI failed"), "ship_halted")
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* Session ended unexpectedly"), "attention")


class Waiting(unittest.TestCase):
    def test_the_thread_parent_is_not_an_update(self):
        self.assertIsNone(aw.latest_update([parent()]))
        self.assertIsNone(aw.waiting_row(parent(), [parent()]))

    def test_status_posts_are_not_waiting(self):
        for post in (STARTED, PROGRESS, HEARTBEAT, DEPLOY, SHIPPING):
            self.assertIsNone(aw.waiting_row(parent(), [parent(), msg("101.0", post)]), post)

    def test_open_question_is_waiting(self):
        row = aw.waiting_row(parent(), [parent(), msg("101.0", STARTED), msg("102.0", QUESTION)])
        self.assertEqual((row["ticket"], row["kind"], row["ref"], row["at"]), ("ASC-95", "question", "q1a2b3", "102.0"))

    def test_progress_after_a_question_means_it_was_answered(self):
        self.assertIsNone(aw.waiting_row(parent(), [msg("102.0", QUESTION), msg("103.0", PROGRESS)]))


class Phase(unittest.TestCase):
    def phase(self, *thread):
        thread = [parent(), *thread]
        w = aw.waiting_row(parent(), thread)
        found = aw.thread_phase(thread, w["at"] if w else None)
        return found[0] if found else None

    def test_status_post_says_now(self):
        self.assertEqual(self.phase(msg("101.0", STARTED)), "working")
        self.assertEqual(self.phase(msg("101.0", STARTED), msg("102.0", HEARTBEAT)), "in review — working on feedback")
        self.assertEqual(self.phase(msg("101.0", DEPLOY)), "working — deploying")
        self.assertEqual(self.phase(msg("101.0", REVIEW_FAILED)), "in review — the agent is fixing what the reviewers found")

    def test_failed_review_without_a_phase_line(self):
        first = REVIEW_FAILED.split("\n")[0]
        self.assertEqual(self.phase(msg("101.0", first)), "in review — the agent is fixing what the reviewers found")
        self.assertFalse(aw.waiting_on_michael(first))

    def test_snapshot(self):
        self.assertEqual(self.phase(msg("101.0", STARTED), msg("102.0", "[[status]]", user=EVA), msg("103.0", SNAPSHOT)), "working")
        stopped = "✓ ASC-95 is stopped — Session ended."
        self.assertEqual(self.phase(msg("103.0", stopped)), "stopped — Session ended")

    def test_open_question_is_waiting_on_michael(self):
        self.assertEqual(self.phase(msg("101.0", STARTED), msg("102.0", QUESTION)), "waiting on Michael — has a question")

    def test_answered_question_falls_back_to_the_post_before(self):
        thread = (msg("101.0", PROGRESS), msg("102.0", QUESTION), msg("103.0", "✓ Answered ASC-95 for Eva: 2. Two-way"))
        self.assertEqual(self.phase(*thread), "working")

    def test_needs_michael_kinds(self):
        self.assertEqual(self.phase(msg("101.0", REVIEW)), "in review — waiting for Michael to verify")
        self.assertEqual(self.phase(msg("101.0", f"<@{EVA}> *ASC-95* shipping stopped: CI failed")), "in review — shipping stopped")
        self.assertEqual(self.phase(msg("101.0", f"<@{EVA}> *ASC-95* Session ended unexpectedly")), "needs attention")
        self.assertEqual(self.phase(msg("101.0", SHIPPING), msg("102.0", MERGED)), "shipped")

    def test_a_cross_says_nothing_about_where_it_is(self):
        self.assertEqual(self.phase(msg("101.0", PROGRESS), msg("103.0", f"<@{EVA}> ✗ Couldn't read [[x]]")), "working")

    def test_others_dont_count(self):
        self.assertIsNone(self.phase(msg("101.0", PROGRESS, user="U0B8PG51C5N")))


class StatusRow(unittest.TestCase):
    def test_row(self):
        row = aw.status_row(parent(), [parent(), msg("100.0", STARTED), msg("160.0", PROGRESS)], now=760.0)
        self.assertEqual(row["ticket"], "ASC-95")
        self.assertEqual(row["title"], "Let Eva send replies & instructions (Agent Works)")
        self.assertEqual(row["phase"], "working")
        self.assertEqual(row["minutes_ago"], 10)
        self.assertEqual(row["last"], "*ASC-95* progress: plan settled, writing tests")
        self.assertEqual(row["thread"], "100.0")

    def test_old_merge_is_left_out(self):
        thread = [parent(), msg("101.0", SHIPPING), msg("200.0", MERGED)]
        self.assertEqual(aw.status_row(parent(), thread, now=200.0 + 3600)["phase"], "shipped")
        self.assertIsNone(aw.status_row(parent(), thread, now=200.0 + 2 * 86400))

    def test_thread_without_updates_is_left_out(self):
        self.assertIsNone(aw.status_row(parent(), [parent()], now=200.0))

    def test_since_is_in_michaels_time_zone(self):
        # 2026-12-13 00:52 UTC, when ASC-167's review was posted: 09:52 on a Sunday in Tokyo.
        at = 1797123120.0
        row = aw.status_row(parent(), [parent(), msg(str(at), PROGRESS)], now=at)
        self.assertEqual(row["since"], "2026-12-13 09:52")


class Clock(unittest.TestCase):
    def test_utc_small_hours_are_a_tokyo_morning(self):
        # The ASC-167 miss: the host read 00:52 UTC as night and held the review.
        c = aw.clock(1797123120.0, "Asia/Tokyo")
        self.assertEqual(c["time"], "Sun 2026-12-13 09:52")
        self.assertEqual(c["hour"], 9)
        self.assertFalse(c["night"])

    def test_night_is_ten_to_six(self):
        day = 1797123120.0 - 9 * 3600 - 52 * 60  # 2026-12-13 00:00 Tokyo
        for hour, night in [(5, True), (6, False), (21, False), (22, True), (23, True), (0, True)]:
            self.assertEqual(aw.clock(day + hour * 3600, "Asia/Tokyo")["night"], night, hour)

    def test_other_zone(self):
        self.assertEqual(aw.clock(1797123120.0, "UTC")["hour"], 0)


class Ping(unittest.TestCase):
    def test_mentions_michael(self):
        self.assertEqual(aw.ping_text("the wallboard alarms are live; ship it?"),
                         f"<@{aw.MICHAEL}> the wallboard alarms are live; ship it?")

    def test_mention_is_not_doubled(self):
        self.assertEqual(aw.ping_text(f"<@{aw.MICHAEL}> ready to check"), f"<@{aw.MICHAEL}> ready to check")

    def test_refuses_directives(self):
        for text in ["ship it? [[ship #s7e8f9]]", "reply [[answer 2 #q1a2b3]]", "half ]] token"]:
            with self.assertRaises(aw.Refused):
                aw.ping_text(text)

    def test_refuses_empty(self):
        with self.assertRaises(aw.Refused):
            aw.ping_text(f"<@{aw.MICHAEL}>  ")


if __name__ == "__main__":
    unittest.main()
