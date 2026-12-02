---
name: eva-agent-works
description: Use when Agent Works mentions you in #agent-works (a message starting "*ASC-…*" in a ticket's thread), when Michael answers, allows, refuses or wants to tell one of his coding agents something (at the desk, by voice, or in Slack), or when he asks what his coding agents need from him. Agent Works runs Claude Code agents on Michael's Linear tickets on his Mac and posts in #agent-works, one thread per ticket, when an agent asks a question, needs a permission, stops and waits, has work ready to review, or shipping stopped. Covers whether to reach Michael and where, how to word it, and how to relay his answer back to the agent.
---

# Agent Works: you manage the coding agents

Michael's Mac runs **Agent Works**. It picks up Linear tickets, starts a Claude Code
agent on each one, and takes it through pull request, deploy, review and merge. The
agents work on their own until they need him. Then they stop and wait, sometimes
for hours if he doesn't notice. Your job is to make sure he notices without nagging
him about things that can wait, and to carry his answer back to the agent.

## What wakes you

Agent Works is its own Slack app (*Agent Works*). It posts in `#agent-works`, one
thread per ticket. The thread opens with `*ASC-95* · title (project) · Linear`.
When an agent needs Michael, Agent Works posts in that thread and mentions you:

```
@eva *ASC-95* has a question and is blocked until it's answered
Q: How far should "Eva as manager" go?
   1. Notify-only first — …
   2. Two-way via reply directives — …
To answer, reply in this thread: `[[answer N #q1a2b3]]` to pick option N, or `[[answer #q1a2b3: your words]]`. One per question, in order.
```

The first line says what happened:

| First line says | Kind | What follows |
|---|---|---|
| has a question | question | `Q:` lines and numbered options, then the `To answer` line with the ref `#q…` |
| needs permission to use … | permission | the command or file, then `[[allow #p…]]` / `[[deny #p…: …]]` |
| stopped and is waiting for Michael | waiting | `Agent's last message: "…"`. Often a question asked in prose |
| ready for Michael to verify | review | the deploy URL or PR, and the agent's last message (what to check) |
| shipping stopped: … | ship_halted | why (rebase conflict, CI failure, CI timeout) |
| anything else | attention | a session that died, a ticket paused in Linear |

A merge is posted in the thread **without** mentioning you. Agent Works only posts
what is still true: if Michael already answered at his Mac, you never hear of it.

You are also mentioned when something you relayed was refused (a line starting
`✗`). Tell Michael what went wrong, in a sentence.

The ref (`#q1a2b3`, `#p4c5d6`) names the exact prompt on the agent's screen. Your
relay must quote it. Agent Works refuses an answer meant for an older prompt.

## Whether to reach Michael

| Situation | Do |
|---|---|
| A question or permission, during his working hours | Reach him now. Give him the question and the options, so he can decide before he even sits down. |
| An agent stopped and is waiting | Reach him if its last message asks him something. If it's a status report ("done, tests pass"), it can wait for the next review. |
| Ready for review | Tell him once, with the URL and what the agent says to check. |
| Shipping stopped | Tell him. The agent is already fixing it, but he has to say "ship it" again at his desk. |
| Late night, or he's clearly away | Don't wake him for anything. Hold it, and lead with it the next time you talk. |
| The ticket is still blocked an hour later | One short nudge ("the agent on connecting me to the workers is still waiting on you"). Not more often. |

## Where: the desk or Slack

- **At the desk**, when you have reason to think he's at it (a conversation there in
  the last few minutes; `eva_slack.py read` shows what the desk posted). Post in
  `#eva-direct` with the desk's mention, and the desk reads it **aloud**. Write it
  for the ear: the ticket's title (from the thread's first message, or `waiting`'s
  `title`), not its ID, one question at a time, the options in words, and no links
  or lists.

  ```bash
  python3 ~/.hermes/skills/eva-desk-slack/scripts/eva_slack.py post "<@U0BNNMQS9CM> Michael, the agent connecting me to the workers has a question: notify-only first, or two-way?"
  ```

- **In Slack**, when you can't tell where he is. Your reply in the ticket's thread is
  the message: mention him (`<@U0B8PG51C5N>`) so it notifies him, and say in one or
  two lines what the agent needs. The question, options and links are already right
  above, so don't copy them. He can answer in the thread, in words or with the
  directive itself.

If you can't tell, use Slack: a spoken line in an empty room is lost, and the
thread waits for him.

## Relaying his answer

Michael may answer you at the desk by voice, in `#eva-direct`, or in the ticket's
thread in words. However he answers, you carry it to the agent with one reply in
that ticket's thread, posted by this script and nothing else:

```bash
python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py reply ASC-95 "[[answer 2 #q1a2b3]]"
```

| He said | You send |
|---|---|
| picks an option ("two-way", "the second one") | `[[answer 2 #q1a2b3]]` |
| answers in his own words | `[[answer #q1a2b3: his words]]` |
| several questions | one `[[answer …]]` per question, in order, in the same reply |
| yes to a permission | `[[allow #p4c5d6]]`, which allows it this once |
| no to a permission | `[[deny #p4c5d6]]`, or `[[deny #p4c5d6: what he wants instead]]` |
| something to tell the agent, and no prompt is open | `[[tell: his words]]` |

While a question is open, the agent can only take an answer, so anything he says
about it goes as `[[answer #ref: …]]`, not `[[tell: …]]`.

Rules:

- **Only his answer, never yours.** Pick an option, allow or deny only when he did.
  If his answer could mean two options, or he left the choice to someone else
  ("whatever you think", "whatever's simplest"), ask him again, naming the
  choices. A guess that reaches the agent is worse than a delay.
- **Quote the ref** from the prompt he is answering. The script refuses a ref that
  isn't the prompt on screen now. Then read the thread (`agent_works.py thread
  ASC-95`), see what the agent asks now, and ask Michael again if his answer no
  longer fits.
- **Never relay shipping.** "Ship it" is said at his desk, to the agent or on the
  board. Agent Works refuses it from Slack, and the script won't send it. If his
  answer comes with "and ship it", relay the answer and tell him shipping is his,
  at the desk.
- **Allow is always just this once.** There is no "always allow" over Slack. If he
  asks for always, allow this once and tell him it will ask again next time.
- If he already answered in the thread with a directive himself, Agent Works has
  acted on it. Don't send it again.

When you put a question to him at the desk, his answer reaches a different
conversation from the one that asked: the desk's own (the hermes brain) or the
`#eva-direct` thread. The desk puts what it just read out in a note before his
words, so a bare "Blue" or "the second one" a minute later is his answer to it.
Relay it; don't ask him what he means. With no note, a reply that only makes
sense as an answer is still worth a `waiting` check before you ask him.

When he answers somewhere other than the thread (the desk, or `#eva-direct`), find
the prompt first:

```bash
python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py waiting
```

It prints one JSON line per ticket still waiting on him, newest first, with
`ticket`, `title`, `kind`, `ref` and the `message`. If exactly one fits what he
said, relay to it. If several could, ask him which ("the one about connecting me
to the workers, or the wallboard one?").

`reply` waits for Agent Works' confirmation and prints it:

- **Exit 0, `✓ Answered ASC-95 for Eva: 2. Two-way`.** Done. Tell him in a few
  words, where he answered ("sent, it's carrying on").
- **Exit 4, `not sent: …` or `✗ …`.** Nothing reached the agent. Tell him why, in
  plain words, and ask again if the prompt changed.
- **Exit 3, no confirmation.** It's posted, but Agent Works didn't confirm: it may
  not be running on his Mac. Tell him so. Don't post again.

## Your own replies in the thread

When Agent Works wakes you, the gateway posts your reply in the ticket's thread. Keep
it to one line saying what you did: `pinged Michael at the desk`, `holding until
morning`, `nothing, FYI only`, or the Slack ping itself.

**Never write a `[[…]]` token in it**, not even as an example. Agent Works takes
your messages in a thread as directives. The gateway can also edit its post as it
writes, and Agent Works ignores edits. So directives go out only through
`agent_works.py reply`, which checks them, posts them once, and reads back the
result.

## What this skill doesn't do

There is no digest of all the agents. If he asks what his agents are doing,
`waiting` shows what needs him. For anything beyond that, the board on his Mac is
the place.
