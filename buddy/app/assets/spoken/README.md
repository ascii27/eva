Buddy's fixed lines, recorded in her own voice: `index.json` and one WAV for each line. They are not in this repository.
`node scripts/record.mjs <voice id>` makes them from `src/screens/lines.ts` with Fish Audio, whose key it reads from
`~/.fish-audio-key`. Without them the app says the lines with the voice on the phone.

`node scripts/recorded.mjs` says whether any is missing.

They reach a phone only when `scripts/ship.sh` is run on a computer that has them. An EAS build leaves them out.
