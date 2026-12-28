# Buddy's gateway

The server between the girls' app (`buddy/app`) and the models. It holds the keys, the rules, the diary and the limits,
so that the phone holds none of them. The design is `docs/superpowers/specs/2026-12-25-buddy-design.md`.

Node 24 or later runs the TypeScript as it is; there is no build step. The only runtime dependency is `ws`.

```bash
npm test            # no network
npm run typecheck
npm start           # needs the environment below
```

| Variable | |
|---|---|
| `OPENAI_API_KEY`, `DATA_DIR`, `ID_SALT` | needed |
| `PORT` | 8700 unless set; this machine only |
| `FISH_API_KEY`, `FISH_VOICE`, `LIVE_VOICE=on` | her own voice, live; without all three the phone's voice speaks |
| `PRIVATE_WORDS_FILE` | words that never go to Fish, one a line |

No key, private word or real conversation belongs in this repository. Logs hold ids, timings, sizes and costs, never
what anyone said.
