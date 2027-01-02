# Echo Show 15 — Alexa Web API for Games probe

A throwaway test of the **other** route onto the Echo Show: instead of a sideloaded
LAT app (which gets no touch — see `../README.md` and `../../wallboard/ECHO-SHOW-15.md`),
run the board inside a **custom Alexa skill** that renders a full-screen web app in
Amazon's first-party runtime, which *does* get touch.

This probe does not load the board. It loads a diagnostic page that answers:

1. **Does touch reach a skill's web app on this Echo?** (A LAT app gets none.)
2. **What engine renders it** — is it the same Chromium (138) the device WebView is?
3. **How long does the session stay up** — idle, and with a 60 s heartbeat?

Nothing here is sensitive: no token, no board, no keys. The runtime blocks
localStorage, so results show **on screen** — photograph them, as with the LAT test.

## Pieces

| Piece | Where it lives | Status |
|---|---|---|
| Web page | `web/index.html` → `https://eva-board.exe.xyz/echo-test/` | **deployed** to the VM (nginx static path) |
| Skill endpoint | `skill/endpoint/server.js` → `https://eva-board.exe.xyz/echo-skill/` | **deployed + running** (systemd `echo-skill`, nginx proxy) |
| Interaction model | `skill/interactionModels/custom/en-US.json` | paste into the skill's JSON editor |
| AWS Lambda alt | `skill/lambda/index.js` | only if you'd rather run on Lambda than the VM |

Both the page and the endpoint are already live. In any browser:
`https://eva-board.exe.xyz/echo-test/` shows the page (outside a skill it says
"Alexa: library not loaded", which is expected); `https://eva-board.exe.xyz/echo-skill/`
shows a one-line "endpoint here" text.

## Set up the skill (your Amazon developer account)

Amazon retired Alexa-hosted skills, so the skill uses **Provision your own** and points
at the endpoint already running on the VM. You paste no code — just the interaction
model and the endpoint URL.

1. [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask) →
   **Create Skill**. Name "Eva board test". Model: **Custom**. Hosting: **Provision your own**. Create.
2. **Build** → **Invocation** → confirm the invocation name is `eva board test`.
3. **Build** → **Interfaces** → turn on **Alexa Web API for Games** → **Save Interfaces**.
4. **Build** → **JSON Editor** → paste `skill/interactionModels/custom/en-US.json` → **Save Model**.
5. **Build** → **Endpoint** → **HTTPS**:
   - Default Region: `https://eva-board.exe.xyz/echo-skill/`
   - SSL certificate type: **My development endpoint is a sub-domain of a domain that has a wildcard
     certificate from a certificate authority**. The certificate is `*.exe.xyz`; with the plain
     "trusted certificate authority" option Alexa never calls the endpoint and says it is
     "unable to reach the requested skill".
   - Keep the trailing slash: without it nginx answers with a redirect.
   - **Save Endpoints**.
6. **Build Model** (top of the Build page) and wait for it to finish.
7. Send me the **Skill ID** (shown on Build → Endpoint, `amzn1.ask.skill.…`) so I can pin the
   endpoint to it. Until then it answers any caller — fine for a quick test, but don't leave it.
8. On the **Echo Show 15** (same Amazon account), say: **"Alexa, open Eva board test."**

The page should fill the screen. If it says the device can't show it, the HTML interface
didn't enable — redo step 3 and Build Model again.

## What to photograph

A photo of the screen right after launch, then one after a tap or two, then leave it
untouched and photograph it again at intervals (and whenever it drops to the Alexa home).

- **Engine** line — the user-agent. Confirms the rendering engine and version.
- **TOUCH down / POINTER / CLICK** — tap the blue panel. If TOUCH down rises, **touch works**
  (the thing LAT couldn't do). CLICK with `detail=0` means a remote/voice press, not a finger.
- **Uptime** (big number) — how long the page has stayed loaded.
- **heartbeat sent / acked** — if "acked" climbs, the page↔skill channel is live. Whether the
  heartbeat actually *extends* the session is what the idle test tells us.
- If it **drops to the Alexa home screen**, note the uptime it reached. That is the session cap
  on this device (the skill asks for 300 s; a device may clamp lower).

## Reading it

| Result | Meaning |
|---|---|
| TOUCH down rises | Touch works in a skill web app — the LAT blocker is gone |
| Engine is Chromium 138-ish | Same engine as the device WebView; a memory-freeze would still apply |
| Drops at ~300 s idle | Honours the requested timeout; a heartbeat/relaunch is needed for always-on |
| Drops far sooner | Device clamps the session; persistence is the hard part |
| Stays up past 300 s | Heartbeat is extending it — promising for a kiosk |

## Revert (removes everything this added)

On the VM:

```bash
ssh eva-board.exe.xyz '
  sudo systemctl disable --now echo-skill
  sudo rm -f /etc/systemd/system/echo-skill.service
  sudo systemctl daemon-reload
  rm -rf /home/exedev/echo-skill
  sudo rm -rf /var/www/echo-test
  sudo sed -i "/location \/echo-test\//,/^  }$/d;/location \/echo-skill\//,/^  }$/d" /etc/nginx/sites-available/buddy-router
  sudo nginx -t && sudo systemctl reload nginx'
```

(Timestamped backups of the nginx config, `buddy-router.bak.<epoch>`, are in
`/etc/nginx/sites-available/` and can be restored wholesale.) Delete the skill from the
Alexa console when done. None of this is part of the board or buddy deploys.

## Notes

- The VM changes are two nginx locations — `/echo-test/` (static page) and `/echo-skill/`
  (proxy to the `echo-skill` systemd service on `127.0.0.1:8090`) — plus that service.
  None of it touches the board's Node server (`:8080`), buddy (`:8700`), or either deploy.
- The endpoint skips full Alexa request-signature verification (a certification
  requirement, not needed for a private dev test); it pins the skill id once `EVA_SKILL_ID`
  is set. That's why it's throwaway — don't leave it running.
- TLS is terminated by the exe.dev edge and proxied to nginx on `:8000`, so the page is
  reachable over the valid edge certificate the Echo already trusts.
- Alexa client library: `https://cdn.html.games.alexa.a2z.com/alexa-html/latest/alexa-html.js`.
