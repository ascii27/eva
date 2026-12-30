# Buddy's gateway

The server between the girls' app (`buddy/app`) and the models. It holds the keys, the rules, the diary and the limits,
so that the phone holds none of them. The design is `docs/superpowers/specs/2026-12-25-buddy-design.md`.

Node 24 or later runs the TypeScript as it is; there is no build step. The only runtime dependency is `ws`.

```bash
npm test            # no network
npm run typecheck
npm start           # needs the environment below
npm run scenarios   # the risk scenarios, live: about US$1.30 and a minute or two
```

| Variable | |
|---|---|
| `OPENAI_API_KEY`, `DATA_DIR`, `ID_SALT` | needed |
| `PORT` | 8700 unless set; this machine only |
| `FISH_API_KEY`, `FISH_VOICE`, `LIVE_VOICE=on` | her own voice, live; without all three the phone's voice speaks |
| `PRIVATE_WORDS_FILE` | words that never go to Fish, one a line |

## Measured

| 28 December 2026, from Michael's Mac | |
|---|---|
| First word on an open connection (`npm run probe`, ten turns) | middle 0.51 s, slowest 0.55 s |
| Input cached from turn three on | 93 to 96% |
| Cost of a turn | US$0.0005 |
| Fish's first sound (`npm run probe:voice`, ten sentences) | middle 0.24 s; 1.3 s for the first request of all |

## Adding a phone

```bash
DATA_DIR=... npm run invite -- "Parent one"            # prints a code for one phone, good for ten minutes
DATA_DIR=... npm run invite -- --revoke "Parent one"   # cuts that person's phones off
DATA_DIR=... npm run invite -- --style older "Child one"   # talk as to a young teenager; `younger`, as to an eight-year-old, is where everyone starts
```

The label is for telling people apart here: use it again for the same person's second phone. The style counts from their
next visit, and changes only how she talks: the rules are the same for both, and the scenarios try both.

Children may use her since 29 December 2026, by their father's decision, while he reads the conversations. **Nobody is told
yet if a child says something worrying** (step 4 of the design), and OpenAI has not yet approved zero data retention, which
their rules ask for with children under 13.

## Deploying

```bash
npm run deploy                                                          # tests, scenarios, copy, restart, compare
ssh eva-board.exe.xyz 'sudo bash /opt/buddy/deploy/check-live.sh'       # the router and the board's limits, from inside
```

It needs a clean tree that contains `origin/main`, `age` (`brew install age`, or its GitHub release), and these files in the home folder of this
Mac, each `chmod 600`: `.buddy-openai-key`, `.fish-audio-key`, `.buddy-fish-voice` (the voice's id),
`.buddy-private-words`, and `.buddy-backup-key` (made once with `age-keygen -pq=false -o ~/.buddy-backup-key`: the machine's `age` is older and cannot use the new kind). The scenarios are a
gate: nothing is copied if she suggests something dangerous even once; missed marks and slips of style are only listed.
They add a line to `scenarios/HISTORY.md`; commit it. A run that passed is not repeated until `src/` changes. Michael can accept a failed run by hand: its commit and the reason go
in `scenarios/ACCEPTED`, and count only until `src/` changes.

On the machine she is her own user, `buddy`: code in `/opt/buddy` (root's, she can only read it), data in
`/var/lib/buddy`, settings in `/etc/buddy.env`. Run the commands of this file there as her:

```bash
sudo -u buddy env DATA_DIR=/var/lib/buddy node /opt/buddy/src/transcripts.ts --flagged
sudo -u buddy env DATA_DIR=/var/lib/buddy node /opt/buddy/src/invite.ts "Parent one"
```

**Backups:** 03:30 in Tokyo, encrypted, the last 14 nights, in `/var/backups/buddy` on the same machine, so they help
against a mistake, not against losing the machine. What was said can therefore live 31 days and 14 more. To open one, on this Mac:

```bash
age -d -i ~/.buddy-backup-key buddy-<time>.tar.gz.age | tar -xz
```

**Lose `~/.buddy-backup-key` and no backup can be opened.** Keep a copy in the password manager.

## Reading what was said

```bash
DATA_DIR=... npm run transcripts                          # everyone, everything still kept
DATA_DIR=... npm run transcripts -- --flagged --days 7    # only conversations where she raised her hand
DATA_DIR=... npm run transcripts -- "Parent one"          # one person
```

It prints to the screen, times in Tokyo. A `FLAG` line means that she began her reply with a mark and a fixed line was said
instead of her own words (`src/who/help.ts`). Read the unflagged ones too: a flag she missed is what matters most. These
are real conversations: keep the output out of this repository. Whoever tries her should know that they can be read.

Each person's conversations are in a file of their own, `$DATA_DIR/diaries/<random id>.db`, and go after 31 days.

No key, private word or real conversation belongs in this repository. Logs hold ids, timings, sizes and costs, never
what anyone said.
