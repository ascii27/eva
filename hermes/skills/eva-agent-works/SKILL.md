---
name: eva-agent-works
description: Use when Agent Works mentions you in #agent-works (a message starting "*ASC-…*" in a ticket's thread), when Michael answers, allows, refuses or wants to tell one of his coding agents something (at the desk, by voice, or in Slack), or when he asks what his coding agents need from him or how they are doing ("how are the agents doing?", "what's in flight?", "what is the agent on X up to?"). Agent Works runs Claude agents on Michael's Linear tickets on his Mac and posts in #agent-works, one thread per ticket: status updates (started, progress, deploy, shipping) for your awareness, and posts when an agent asks a question, needs a permission, stops and waits, has work ready to review, or shipping stopped. Covers keeping track of every agent, whether to reach Michael and where, how to word it, and how to relay his answer back to the agent.
---

# Agent Works: you manage the coding agents

Michael's Mac runs **Agent Works**. It picks up Linear tickets, starts a Claude
agent on each one, and takes it through pull request, deploy, review and merge. The
agents work on their own: they plan, build, test and **deploy their own branch** (from
the repo's CLAUDE.md) before review, so what Michael reviews is live. He is needed for
little: a question only he can answer, a command auto mode blocked (often the deploy
itself), checking the deployed change, and saying yes to shipping it.

You manage the agents for him. He would rather not open the Agent Works board at all:
you keep track of every agent, reach him only when one really needs him, and carry his
answer back. Make sure he notices what needs him without nagging him about what can
wait. When an agent waits on him, it waits until he answers, sometimes for hours.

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

The first line says what happened. Two sorts of post mention you.

**Status posts are for your awareness only.** They end with the line
`Status only: nothing needed from Michael. Now: <phase>.` Note them and don't
reach Michael:

| First line says | Kind | Means |
|---|---|---|
| started working on "title" | started | the agent's session is up |
| progress: … | progress | the agent's own update (it ran `harness note` or `harness progress`), often the answer to your `[[status]]` |
| still working (no update for N min) | progress | a heartbeat: the agent is busy and has been quiet a while; `Doing:` and its latest message follow |
| deploy started | deploy_started | the branch is deploying |
| failed review; its agent is told what to fix | review_failed | two independent reviewers check every push; they found the problems listed, and the agent is fixing them |
| shipping started: … | shipping | Michael said ship; rebase, CI, then merge |

The phase after `Now:` is where the ticket is. It starts with one of `started`,
`working`, `waiting on Michael`, `needs attention`, `in review`, `shipping`,
`shipped` or `stopped`.

**Everything else needs Michael:**

| First line says | Kind | What follows |
|---|---|---|
| has a question | question | `Q:` lines and numbered options, then the `To answer` line with the ref `#q…` |
| needs permission to use … | permission | the command or file, then `[[allow #p…]]` / `[[deny #p…: …]]` |
| was blocked by auto mode from using … | permission | a command auto mode refused, usually a deploy (`npm run deploy`, an `ssh` to the exe.dev VM), and `Auto mode's reason:`. Same `[[allow #p…]]` / `[[deny #p…]]`: his yes goes to the agent as his explicit approval |
| stopped and is waiting for Michael | waiting | `Agent's last message: "…"`. Often a question asked in prose |
| ready for Michael to verify | review | the deploy URL and PR, a `Deploy:` line (what the deploy's checks showed, or why nothing was deployed), a `Reviewers:` line when reviewers are on (both passed; the post waits for them), the agent's last message (what to check), and the ship line with its ref `#s…` |
| shipping stopped: … | ship_halted | why (rebase conflict, CI failure, CI timeout) |
| Deploy failed: … | attention | the agent couldn't deploy or confirm it landed (missing access, a failing check). It stays out of review |
| Stopped without reporting the deploy … | attention | the agent stopped mid-deploy without saying how it went |
| The reviewers couldn't check this commit | attention | the review itself broke, so it can't ship |
| The agent stopped without fixing the reviewers' findings | attention | it can't ship until they are fixed |
| The reviewers failed this ticket three times in a row | attention | the agent and the reviewers are going in circles |
| anything else | attention | a session that died, a ticket paused in Linear |

A merge is posted in the thread **without** mentioning you. Agent Works only posts
what is still true: if Michael already answered at his Mac, you never hear of it.

When one post carries both, what needs Michael comes first, and the post ends with
the reply instructions, not the "Status only" line. Go by the first line.

You are also mentioned when something you relayed was refused (a line starting
`✗`). Tell Michael what went wrong, in a sentence.

The ref (`#q1a2b3`, `#p4c5d6`) names the exact prompt the agent has open. Your
relay must quote it. Agent Works refuses an answer meant for an older prompt. The
ship ref (`#s7e8f9`) names the exact version in review: it changes with every new
commit, so a yes to one version never ships the next.

## Whether to reach Michael

Everything below that needs Michael is told to him **now, every time, at any hour
and on any day**. There is no "hold it for later": you were woken in this ticket's
thread, and that conversation is not the one he talks to at the desk, so anything
you hold here is never said at all. (That is how the ASC-166 and ASC-167 reviews
went unannounced on a Sunday morning, ASC-169.) What the hour changes is only
*where* you tell him, below.

Michael lives in Tokyo. Your own clock is the hermes host's, which is **UTC**: a
review at 00:53 UTC is 09:53 in Tokyo, not the middle of the night. Never judge
the hour from it. Ask:

```bash
python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py now
# {"time": "Sun 2026-12-13 09:53", "tz": "Asia/Tokyo", "hour": 9, "night": false}
```

`night` is 22:00 to 06:00 in Tokyo. Weekends and evenings are not night: he works
on these tickets then too.

| Situation | Do |
|---|---|
| A status post ("Status only: nothing needed from Michael") | Nothing. Never relay it or ping him about it; it's what you answer from when he asks how things are going. |
| A question or permission | Reach him now. Give him the question and the options, so he can decide before he even sits down. |
| A deploy blocked by auto mode | Reach him now: nothing reaches review until it runs. Say what it deploys and where ("the agent on the meal view wants to deploy the wall board to eva-board.exe.xyz; OK?"). |
| An agent stopped and is waiting | Reach him if its last message asks him something. If it's a status report ("done, tests pass"), it can wait for the next review. |
| Ready for review | Tell him once: the deployed URL, what the agent says to check, and ask whether to ship it once he's happy. If the `Deploy:` line says it wasn't deployed (no deploy needed, or the repo has no Deploy section), say so, so he knows to check the PR instead. |
| Deploy failed | Tell him why, in a sentence. If it's access he can grant (a key, a login), say what he needs to do. Otherwise the agent is on it; no need to ask him anything. |
| The reviewers are stuck (any of the three posts above) | Tell him which, in a sentence. He decides on the board: run the reviewers again, or ship anyway with a reason. You can't do either from Slack; you can relay words to the agent with `[[tell: …]]`. |
| Shipping stopped | Tell him. The agent is already fixing it; when it's back in review, he says yes to shipping again. |
| `now` says night | Don't speak at the desk. Ping him in Slack all the same: his phone's Do Not Disturb holds it until morning, and the thread keeps it. |
| The ticket is still blocked an hour later | One short nudge ("the agent on connecting me to the workers is still waiting on you"). Not more often. |

## Where: the desk or Slack

- **At the desk**, when it isn't night and you have reason to think he's at it (a
  conversation there in the last few minutes; `eva_slack.py read` shows what the
  desk posted). Post in
  `#eva-direct` with the desk's mention, and the desk reads it **aloud**. Write it
  for the ear: the ticket's title (from the thread's first message, or `waiting`'s
  `title`), not its ID, one question at a time, the options in words, and no links
  or lists.

  ```bash
  python3 ~/.hermes/skills/eva-desk-slack/scripts/eva_slack.py post "<@U0BNNMQS9CM> Michael, the agent connecting me to the workers has a question: notify-only first, or two-way?"
  ```

- **In Slack**, when you can't tell where he is, and always at night. Ping him in
  the ticket's thread with the script, which starts the post with his mention so
  Slack notifies him:

  ```bash
  python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py ping ASC-167 "the two-stage alarms are live on the wall board: check that the 15-minute warning chimes before the alarm. Ship it once you're happy?"
  ```

  Say in one or two lines what the agent needs. The question, options and links are
  already right above, so don't copy them. No `[[…]]` in it: the script refuses
  one. Exit 0 prints the post's `ts`; anything else means he was **not** told, so
  say so in your reply in the thread. He can answer in the thread, in words or with
  the directive itself.

If you can't tell, use Slack: a spoken line in an empty room is lost, and the
thread waits for him. Every post that needs him ends with one of the two (a desk
`post` or a `ping`), never with only a reply in the thread.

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
| picks several options of a question marked "(pick several)" ("the first and third") | `[[answer 1,3 #q1a2b3]]`; option numbers only, each once |
| several questions | one `[[answer …]]` per question, in order, in the same reply |
| yes to a permission | `[[allow #p4c5d6]]`, which allows it this once |
| no to a permission | `[[deny #p4c5d6]]`, or `[[deny #p4c5d6: what he wants instead]]` |
| something to tell the agent, and no prompt is open | `[[tell: his words]]` |
| he did the manual step a failed deploy was waiting on (an install, a key, a login) | `[[tell: what he ran and that it's done]]`; an `attention` post has no ref, so `waiting` shows `ref: null`. Confirm it landed first (for a hermes skill, `find ~/.hermes/skills/<skill> -printf '%T+ %p\n'` shows a fresh mtime) and say "verified" only if it did; the agent then records the deploy and posts the review |
| yes to shipping a ticket in review ("ship it", "looks good, merge it") | `[[ship #s7e8f9]]`, alone in its reply |

A question whose `Q:` line ends "(pick several)" takes more than one option: send
the numbers comma-separated in one directive. A plain question takes one number; if
Michael wants two, ask which. Only an answer takes a list: never `[[allow …]]` or
`[[deny …]]`.

While a question is open, the agent can only take an answer, so anything he says
about it goes as `[[answer #ref: …]]`, not `[[tell: …]]`.

Rules:

- **Only his answer, never yours.** Pick an option, allow or deny only when he did.
  If his answer could mean two options, or he left the choice to someone else
  ("whatever you think", "whatever's simplest"), ask him again, naming the
  choices. A guess that reaches the agent is worse than a delay.
- **Quote the ref** from the prompt he is answering. The script refuses a ref that
  isn't the open prompt now. Then read the thread (`agent_works.py thread
  ASC-95`), see what the agent asks now, and ask Michael again if his answer no
  longer fits.
- **Ship only on his explicit yes to that ticket.** "Looks good" about the change
  isn't a yes to shipping it. Ask ("want me to ship it?") if he hasn't said so.
  Quote the ship ref from the latest review post (or `[[status]]` snapshot): if the
  agent pushed new commits after he looked, the ref changes, and Agent Works refuses
  the old one. Tell him what changed and ask again. Never put shipping in a
  `[[tell: …]]`: the script refuses it. If his answer is "yes, and ship it" while a
  prompt is open, relay the answer first; the ship ref appears once it's back in review.
  Agent Works confirms with `✓ Shipping ASC-95 for Eva: …`, then posts the merge.
- **Nothing ships past the reviewers.** While they are checking, or after they found
  problems, there is no ship ref and Agent Works refuses `[[ship …]]` with the reason.
  Tell him that reason. If he wants to ship anyway, only the board can do it.
- **A permission is Yes or No, once.** Agent Works offers no "always allow", over
  Slack or anywhere. If he asks for always, allow this once and tell him it will ask
  again next time.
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
it to one line saying what you did: `told Michael at the desk`, `pinged Michael in
Slack`, or `couldn't reach Michael: <why>`. For a status post it is just `noted`.
It is a record, not the message to him: don't count on it to notify him.

**Never write a `[[…]]` token in it**, not even as an example. Agent Works takes
your messages in a thread as directives. The gateway can also edit its post as it
writes, and Agent Works ignores edits. So directives go out only through
`agent_works.py reply`, which checks them, posts them once, and reads back the
result.

## How the agents are doing

When Michael asks "how are the agents doing?", "what's in flight?" or "what is the
agent on X up to?", answer from the threads:

```bash
python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py status
python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py waiting
```

`status` prints one JSON line per active ticket, most recently heard from first:
`ticket`, `title`, `phase` (as above), `since` and `minutes_ago` (when that phase was
last reported), `last` (the post it came from, first line) and `thread`. Tickets
merged more than a day ago are left out. `waiting` has the detail of anything
waiting on him.

At the desk, answer in one or two spoken sentences. Lead with whatever is waiting
on him, then sum up the rest by phase. Name tickets by their title, never their
ID, and leave out links and lists:

> "The agent on the wallboard weather card has a question for you. Two others are
> working, connecting me to the workers is ready for you to check, and the meal
> planner shipped this morning."

For one ticket, say where it is and what it last said (`last`). In Slack, a short
line per ticket is fine.

**Ask for a fresh status** when your picture of a ticket is stale (it's working
but `minutes_ago` is over about 60) or Michael wants more than you have:

```bash
python3 ~/.hermes/skills/eva-agent-works/scripts/agent_works.py reply ASC-95 "[[status]]"
```

`[[status]]` takes no ref and no words (to ask the agent something specific, relay
`[[tell: …]]` instead). Agent Works answers at once with a snapshot, which the
script prints whole: `✓ ASC-95 is <phase> (<note>).`, then the PR and deploy
links and the agent's latest message. Answer from it. If it ends `Asked the agent
for a fresh update`, the agent's own words arrive as a `progress:` post in a few
minutes; you're woken for it, and `thread ASC-95` shows it. Tell Michael that
when he wants the agent's own account. Asking is cheap but not free: it nudges a
busy agent, so ask when you need it, not every time he asks.

For anything beyond that, the board on his Mac is the place.
