# Echo Show kiosk: handoff (2027-01-02)

The real Eva wallboard runs on the 1st-gen **Echo Show 15** through a private Alexa skill, opened
with **"Alexa, open eva board"**. Everything is under `wallboard-kiosk/webapi-test/`.

Why a skill: an app sideloaded with LAT gets no touch, and root/downgrade is closed on this
firmware. Amazon's Web API for Games runtime gives a full-screen page with touch.

> **Keep the skill ID out of this public repo.** The endpoint does not verify Amazon's request
> signature; it only checks the skill ID. Anyone who sends a `hello` with that ID gets the board URL
> back *with its token*. Find the ID with `ask smapi list-skills-for-vendor`. Real signature
> verification is the first item under "Next".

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
- Speech capture. The one "heard" phrase in the logs was a localhost test. The repo's
  `en-US.json` has `CaptureIntent`; the live skill does not.

## Next
1. Verify Amazon's request signature in the endpoint.
2. Read the logs after a night: did it drop, when, and with what reason?
3. If it drops, find a way to reopen it (an Alexa routine is untested).
4. Maybe a home-screen widget for tap-to-open. It still launches this skill, and whether a
   development-stage skill's widget shows in the gallery is unverified.
