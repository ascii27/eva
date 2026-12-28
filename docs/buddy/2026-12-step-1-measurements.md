# Buddy step 1: measurements

What was measured on the phone, what was only checked elsewhere, and the choices made along the way. The plan is
`docs/superpowers/plans/2026-12-25-buddy-1-alive-on-the-phone.md`, the design
`docs/superpowers/specs/2026-12-25-buddy-design.md`.

## The result

The last run, on 28 December 2026: iOS 27.3.1, release build, screen 375 x 667 at 2 (the size of an iPhone SE), 3
minutes, all four characters, Buddy's recorded voice.

| | Goal | Measured | |
|---|---|---|---|
| Frames a second, speaking | at least 58 | 59.9 | pass |
| Slow frames (over 20 ms), speaking | under 2% | 0.3% | pass |
| Speech starts | within 1 s | slowest 0.24 s, middle 0.03 s | pass |
| Gaps in her speech | none over 0.5 s (the plan: none) | none | pass |
| Lines not heard | 0 | 0 of 20 | pass |
| Picture behind the sound | at most 100 ms | at most 1 ms | pass |

Idle: 60.0 frames a second, 0.1% slow.

**These speech numbers are for the recorded lines.** They are made before she speaks, so they say little about step 2,
where new replies are made as she talks.

## The runs before it

| Run | Frames, speaking | Speech starts, slowest / middle | Gaps | |
|---|---|---|---|---|
| 1. 20 minutes, no voice had loaded | 60.0 | does not count | does not count | no crash |
| 2. 3 minutes, Kokoro | 60.0 | 2.31 s / 1.15 s | 30 in 19 lines | fail |
| 3. 3 minutes, recorded lines | 59.9 | 0.24 s / 0.03 s | none | pass |

Between 2 and 3, a 90-second comparison said the same four lines with the picture at 60 frames a second, at 30, and not
drawn at all. Speech was made at 1.25, 1.26 and 1.27 times real time, so **drawing is not what slows her voice**. The
gaps came from the library: it makes a short piece first and then a long one, on a phone that makes sound only about as
fast as it is spoken. Kokoro now makes one sentence at a time, so a wait can fall only between sentences.

## Not measured

- **Kokoro as it is now** (a sentence at a time, with feeling) has not been through the phone test. Worked out from the
  comparison, it would start in about 1.2 to 1.5 s, so it would probably still miss the 1 s goal.
- **Long talks with sound.** The 20-minute run was silent and the ones with sound were 3 minutes, so heat over a long
  talk is untested.
- **Memory.** The app cannot read its own use. No run crashed; that is the only evidence for "memory stable over 20
  minutes".
- **Japanese in each Kokoro voice.** Only Heart's is known to be good.

## Only checked in the simulator or by tests

- The four characters against the prototype, point for point, and the layout at the size of an iPhone SE.
- That the phone refuses to listen when it cannot do so without the network.
- Typing without a voice, a download that stops, and a very quick press of the talk button.

The phone test does not cover touch, the talk button or the microphone: those need trying by hand.

## Things to try

1. Poke her, stroke her, flick her ears, and leave her alone for a minute.
2. Hold the talk button and speak, in English and in Japanese. Slide away to cancel. Interrupt her while she speaks.
3. Refuse the microphone, and check that she explains and that typing still works.
4. Switch on airplane mode and open the app again: she should still speak.
5. Put the app away while she speaks: she should fall silent.
6. Talk for ten minutes or so and feel whether the phone is warm.

## Choices that differ from the plan, and what each costs if wrong

**Voice**
- Buddy's own voice was added and her fixed lines are recorded, because Kokoro lacked feeling. The recordings are not in
  this repository, so an update must be published from a computer that has them; otherwise she uses Kokoro. A line that
  is edited must be recorded again, or it is said in a different voice.
- Kokoro makes a whole sentence before saying it. A long first sentence starts later.
- Silence of up to 0.5 s between sentences passes. She could sound hesitant.
- The speed, pitch and loudness for each face are invented: the prototype has none for the voice. Some could sound odd.
- Four younger Kokoro voices were added to the planned eight, mixed from voice files in the app. The list is longer.
- The speech packages are pinned to the versions Eva uses. Both apps must be upgraded on purpose.
- Changing voice waits for the library's own loop to end, through a private part of the pinned version. An upgrade could
  break it.
- A download with no progress for 30 s is given up. On very slow Wi-Fi, someone must press Retry.
- Sound in the background is off. She stops when the app is closed.
- `[[pause]]` is dropped from spoken lines. Slightly less comic timing.

**Listening**
- The phone must have the on-device model for English too, not only for Japanese. A phone without it offers typing.
- Listening goes on through pauses until the button is let go.

**Picture and movement**
- Features take the cheek puff at their anchor and skip the painted-brow lift. Tiny differences from the prototype.
- The picture may trail the sound on a phone too slow to draw it; the test measures this.
- Idle restarts the 40 s before she dozes, and she does not wake by herself.
- Pokes and waking show words without sound, as in the prototype.
- Asking for a joke gets the joke; in the prototype it got the story.

**Test**
- 3 minutes instead of 20, which is why long talks are untested.
- It also fails for a picture over 100 ms behind, a line not heard, or a run cut short.
- Numbers leave the phone through the share sheet, which saves a native package.

**Code**
- `greet` is an extra event in `round.ts`, for when she speaks first; `replyTo` takes no character, as all four give the
  same answers. The renderer's placement and what the phone remembers have files of their own, so tests can load them.
- `react-native-safe-area-context` was added for phones with a notch.
- The design's scripts are left out of lint.
- Two small fixes to the home screen have no test: a voice sample cutting off a reply, and the keyboard opening under a
  held talk button.

## Left for later

- A voice already on the phone still asks the server about its files at launch, so poor Wi-Fi can delay it.
