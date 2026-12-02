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
    f"<@{EVA}> *ASC-95* ready for Michael to verify — PR https://github.com/x/y/pull/2\n"
    "Agent's last message: \"done, tests pass\"\n"
    "To send the agent a message, reply in this thread: `[[tell: your words]]`. Shipping is only approved at the desk."
)
MERGED = "*ASC-95* merged (https://github.com/x/y/pull/2)"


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

    def test_tell_needs_no_prompt(self):
        self.assertEqual(self.ok("[[tell: rebase on main first]]", None)[0]["text"], "rebase on main first")

    def test_never_ships(self):
        self.refused("[[ship]]", None, "never relayed")
        self.refused("[[tell: ship it]]", None, "never relayed")
        self.refused("[[tell: run harness ship]]", None, "never relayed")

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

    def test_only_mentions_wait_on_michael(self):
        self.assertTrue(aw.waiting_on_michael(REVIEW))
        self.assertFalse(aw.waiting_on_michael(MERGED))

    def test_kinds(self):
        self.assertEqual(aw.update_kind(QUESTION), "question")
        self.assertEqual(aw.update_kind(PERMISSION), "permission")
        self.assertEqual(aw.update_kind(REVIEW), "review")
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* stopped and is waiting for Michael"), "waiting")
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* shipping stopped: CI failed"), "ship_halted")
        self.assertEqual(aw.update_kind(f"<@{EVA}> *ASC-95* Session ended unexpectedly"), "attention")


if __name__ == "__main__":
    unittest.main()
