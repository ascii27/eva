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
```

The label is for telling people apart here: use it again for the same person's second phone. **There is no way to add a
child**, on purpose: nobody is told yet if a child says something worrying (step 4 of the design), and OpenAI has not yet
approved zero data retention, which their rules ask for with children under 13.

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
