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
| Web page | `web/index.html` → served at `https://eva-board.exe.xyz/echo-test/` | **deployed** to the VM (nginx static path) |
| Skill backend | `skill/lambda/index.js` | paste into an Alexa-hosted skill |
| Interaction model | `skill/interactionModels/custom/en-US.json` | paste into the skill's JSON editor |

The page is already live — open `https://eva-board.exe.xyz/echo-test/` in any browser
to see it (outside a skill it just shows "Alexa: library not loaded", which is expected).

## Set up the skill (your Amazon developer account)

1. [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask) →
   **Create Skill**. Name "Eva board test". Model: **Custom**. Hosting: **Alexa-hosted (Node.js)**. Create.
2. **Build** tab → **Invocation** → confirm the invocation name is `eva board test`.
3. **Build** tab → **Interfaces** → turn on **Alexa Web API for Games** → **Save Interfaces**.
4. **Build** tab → **JSON Editor** → paste `skill/interactionModels/custom/en-US.json` → **Save** → **Build Model**.
5. **Code** tab → open `lambda/index.js`, replace its contents with `skill/lambda/index.js` → **Save** → **Deploy**.
6. On the **Echo Show 15** (signed in to the same Amazon account), say:
   **"Alexa, open Eva board test."**

The page should fill the screen. If it says the device can't show it, the HTML
interface didn't enable — redo step 3 and rebuild.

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
  sudo rm -rf /var/www/echo-test
  sudo sed -i "/location \/echo-test\//,/^  }$/d" /etc/nginx/sites-available/buddy-router
  sudo nginx -t && sudo systemctl reload nginx'
```

(A timestamped backup of the nginx config, `buddy-router.bak.<epoch>`, is also in
`/etc/nginx/sites-available/` and can be restored wholesale.) Delete the skill from the
Alexa console when done. None of this is part of the board or buddy deploys.

## Notes

- The VM change is a single nginx `location /echo-test/` serving a static file — it does
  not touch the board's Node server (`:8080`), buddy (`:8700`), or either deploy.
- TLS is terminated by the exe.dev edge and proxied to nginx on `:8000`, so the page is
  reachable over the valid edge certificate the Echo already trusts.
- Alexa client library: `https://cdn.html.games.alexa.a2z.com/alexa-html/latest/alexa-html.js`.
