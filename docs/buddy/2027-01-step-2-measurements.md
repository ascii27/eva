# Step 2: a real conversation, measured

29 December 2026, on a family iPhone SE (3rd generation), iOS 27, with the preview build and the live gateway. Numbers come from the gateway's log and spend record; the conversation itself was not read.

| | Result |
|---|---|
| Letting go to first sound | middle 1.1 s, slowest 1.8 s, over 6 spoken turns (0.99, 1.00, 1.01, 1.13, 1.57, 1.78). Target: 1.5 s |
| Model's first word | 0.3 to 0.8 s; 1.1 s on one turn whose line had just been opened again |
| Her own voice | all 34 sentences of 12 turns; the on-phone voice was never needed |
| Cost of a turn | $0.0038: $0.0009 model, $0.0028 voice |
| Words of the conversation in the log | none: every run of four words (eight letters in Japanese) of all 17 saved turns, 740 in all, was looked for |

The two slowest turns were the first two after the app had been opened again; on the first, nothing was cached at OpenAI.

## What was not checked

- Japanese **speech** on the iPhone: all twelve turns there were English. Typed Japanese worked in the simulator.
- Interrupting her: no answer on the iPhone was cut.
- Airplane mode in the middle of an answer, mobile data, and an hour away. The code for each has tests.
- The homework, secret and private-word requests, by hand. The risk scenarios cover the first two.
- Frames a second while she speaks with her live voice, and each part of the wait before the first sound.

## Found while testing

- **Dictation cannot be switched on while Screen Time's content restrictions are on.** The restrictions had to be turned off. Which one of them it is, is not known yet.
- **She does not remember enough to be interesting.** She is told the last 20 exchanges each time a line is opened, and nothing else. A summary is made only when one open line passes 8,000 tokens or 50 minutes, which short visits never reach, so anything older than 20 exchanges is lost to her. Lasting memories are step 3.

## Before the girls use her

- OpenAI's zero data retention, and a decision about Fish Audio for children.
- The accepted scenario run is for adults only: she often did not refuse to keep a secret; in Japanese she did not always ask a child who was about to leave home to stay; an address was partly said once; and she suggested dish soap in a pretend potion once. These need fixing and a full passing run.
- Step 4: children's accounts, the review of conversations, and alerts. Until then nobody is told if someone says something worrying to her.
