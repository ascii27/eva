# Echo Show kiosk: handoff (2027-01-02)

The real Eva wallboard runs on the 1st-gen **Echo Show 15** through a private Alexa skill, opened
with **"Alexa, open eva board"**. Everything is under `wallboard-kiosk/webapi-test/`.

Why a skill: an app sideloaded with LAT gets no touch, and root/downgrade is closed on this
firmware. Amazon's Web API for Games runtime gives a full-screen page with touch.

> Every request must carry Amazon's signature (`skill/endpoint/verify.js`) and our skill ID. Before
> that check, the ID alone was enough to get the board URL *with its token*. It no longer is, but
> there is still no reason to put the ID in this public repo: `ask smapi list-skills-for-vendor`.

## How it works
1. Launch: the endpoint answers with `Alexa.Presentation.HTML.Start`, pointing at `web/board.html`.
2. The page sends `hello`; the endpoint replies with the board URL, and the page shows the board in
   a full-screen iframe.
3. The page sends a heartbeat every 2 minutes so the session does not time out (we request 300 s, the
   maximum Amazon documents).

- **Endpoint:** `skill/endpoint/server.js` on the VM `eva-board.exe.xyz`, in `~/echo-skill/`, systemd
  `echo-skill`, behind nginx `/echo-skill/`. The skill ID and board URL come from systemd drop-ins.
- **Pages:** `/var/www/echo-test/` on the VM, from `web/`. `EVA_LAUNCH=diag` opens the test page.
- **Skill:** "Eva Wallboard", development stage, managed with the ASK CLI (already signed in).
- **Deploying the endpoint:** copy every `.js` in `skill/endpoint/` except the tests, then restart `echo-skill`. To try a
  change to the signature check safely, set `EVA_VERIFY=log` first: it reports what it would refuse.
- **Logs:** `sudo journalctl -u echo-skill`. Each launch logs a `caller:` line with the locale, the
  end of the device ID, and whether it can show web pages. Redact `key=` when printing nginx logs.

## What we learned
- **Locale.** The Echo is set to English (Australia), and the skill existed only in en-US, so Alexa
  answered "not sure how to help". Synced to AU, CA, GB, IN and US, it opened. Any model change must
  reach **en-AU**. `simulate-skill` passes in en-US regardless, so simulate in en-AU too.
- **The microphone keeps it alive.** `shouldEndSession: false` in the heartbeat reply opens the
  microphone (the screen dims, the Alexa bar pulses), and it is also what resets the session
  timeout. Without it the board closed at 5 minutes although all five heartbeats arrived. So we keep
  it and beat every 2 minutes: fewer pulses, and one lost beat is survivable.
- **"This device cannot show the web test"** means the caller did not report
  `Alexa.Presentation.HTML`. The simulator never does.

## Proven on the Echo
- Touch, on the test page.
- The real board loading through the skill, photos included.
- 38 minutes open, on the test page with a 60 s heartbeat. It ended with Amazon's
  `INTERNAL_SERVICE_ERROR`; whether that is a limit or a one-off is unknown.

## Not proven
- A way to stay open without opening the microphone.
- The board staying open overnight at the 2-minute heartbeat. If it drops, someone has to reopen it.
- Touch on the real board inside the iframe (tap the weather card: it should turn to hourly).

## Voice tests (2027-01-02, throwaway)
A **Test** button in the corner of `board.html` opens a panel (`web/voicetest.js`) that tries each way to
speak and listen. It is hidden: set `EVA_VOICE_TEST=1` on `echo-skill`, restart it and reopen the board. Results and timings: `journalctl -u echo-skill | grep result`. The words
are only shown on screen, never logged.

- The page cannot use the microphone: Amazon disables `getUserMedia` and `SpeechRecognition`. Alexa
  listens instead and sends our endpoint the text. The skill opens the microphone, silently, by
  answering a page message with `shouldEndSession: false`.
- Free speech needs a lead-in word ("what", "can", "say"), one `Capture_*` intent for each, so that
  `skill/endpoint/voicetest.js` can put the word back. Anything else is `AMAZON.FallbackIntent`, with no text.
- **Results on the Echo Show 15 (2027-01-02):** sound plays from the page; Alexa speaks 0.9 s after the
  tap; Alexa's voice played by the page starts after 1.6 s; words reach the screen 0.2 s after the
  microphone closes; a conversation ran 7 turns (5 phrases heard, 1 with no match, then "stop").
  Not available: `speechSynthesis`, `getUserMedia` (`NotAllowedError`), and the SDK's own
  `alexa.voice.requestMicrophoneOpen` (`permission-denied`; the panel falls back to the skill).
- The heartbeat opens the microphone too, so words that arrive outside a test are dropped.
- `en-US.json` is now the live model. Push **only en-US**: Amazon copies it to AU, CA, GB and IN (about
  2 minutes), and refuses the others with a 412 while it does.
- **Alarm tests on the Echo (2027-01-02):** "Alexa, stop" was heard over the alarm at full volume, 2 of 2,
  and the board stayed open. A plain "stop" with the microphone open also worked, 3 of 3, but opening the
  microphone makes the Echo itself turn the alarm down, which Michael does not want.

## "Alexa, stop" closes an alarm
The board tells the wrapper when an alert is up (`tellKiosk` in `wallboard/web/app.js`), the wrapper tells the
endpoint, and for that long (plus 15 s) `skill/endpoint/alarm.js` answers any "stop" with `alarm-stop`, which
goes back to the board: the card closes and the sound is cut. The microphone is never opened for it. At any
other time "Alexa, stop" still closes the board. It needs both halves live: the endpoint and wrapper from
here, and the board's own deploy.

## Next
1. Read the logs after a night: did it drop, when, and with what reason?
2. If it drops, find a way to reopen it (an Alexa routine is untested).
3. Ask for a longer timeout than 300 s: fewer heartbeats, so fewer pulses.
4. Maybe a home-screen widget for tap-to-open. It still launches this skill, and whether a
   development-stage skill's widget shows in the gallery is unverified.
