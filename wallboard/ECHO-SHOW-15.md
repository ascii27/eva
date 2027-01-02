# Echo Show 15 — the display device

How the wallboard (`wallboard/`) is shown in the kitchen, what is wrong with the
current setup, and the plan to fix it. The board itself is a web app served at
`https://eva-board.exe.xyz/`; this doc is only about the screen it runs on.

## Current setup

- **Device:** Amazon Echo Show 15, **1st generation** (codename `hoya`, model
  `H6Y2A5`, SoC Amlogic POP1-C, main board `30-006507`). Wall-mounted, landscape.
- **How it shows the board:** Amazon Silk browser, enrolled once by opening
  `https://eva-board.exe.xyz/?key=<BOARD_TOKEN>`, which sets a 10-year cookie and
  redirects to `/` (see `wallboard/README.md` → Auth).
- **Driven by:** hermes pushes panels/chores/plans to the board's API; the board
  never pulls. Open boards reload themselves when the server's build id changes.

## The problem

Silk is unreliable as an always-on kiosk. It freezes, or drops back to the Amazon
home screen, and does not stay on the board. WallPanel was tried as a wrapper but
it delegates rendering to Silk, so it inherits the same failures. This is the
reason for everything below.

## Option considered and rejected: hardware swap (Jan 2027)

Opened the unit (iFixit *Motherboard Replacement* guide: four T3 screws under the
back stickers, then a glued metal shield over the board). Idea was to keep the
panel and drive it from a small controller (Raspberry Pi 4 / N100) that fits the
case. Findings from the teardown:

- **Panel:** `TV156FHM-AM1`, 15.6" 1080p. The display ribbon is Amazon part
  `30-006231`, a **51-pin** connector — non-standard. Off-the-shelf laptop-panel
  controller boards are 30/40-pin eDP or LVDS; none was confirmed for this panel,
  and the video interface (likely dual-channel LVDS, unconfirmed) is not proven.
- **Touch:** separate 12-pin I²C flex (`30-006227`). Pin map read off the cable:
  1–2 power (hidden, likely VDD/IO voltage), 3 NC, 4 GND, 5 SDA, 6 SCL, 7 RST,
  8 INT, 9–10 NC, 11–12 GND. Workable in principle (standard I²C touch), but the
  signal voltage and the touch controller IC are both unidentified.
- **Verdict:** a hardware swap needs a custom 51-pin adapter and unverified
  voltages — high effort, easy to destroy the panel, hard to reverse. **Not
  pursued.** Recorded here so we don't re-open the case to re-learn it.

## Chosen route: sideloaded WebView kiosk (software only)

Keep the Echo's internals; replace the *software* that shows the board. Install a
small native Android app that is nothing but a full-screen WebView pointed at the
board URL, sideloaded via **LAT (Amazon Live App Testing)**. This bypasses the
Silk app entirely.

The app lives in **`wallboard-kiosk/`** (top-level, so it is not swept up by the
board's deploy rsync). See `wallboard-kiosk/README.md` for build + install.

**Why a WebView app beats WallPanel + Silk**

- No dependency on the Silk app — the failing component.
- We own crash recovery: auto-reload on error, rebuild on renderer death
  (`onRenderProcessGone`), pinned URL, no browser chrome.
- Cookie persistence means it stays enrolled across restarts.

**Honest caveat.** A native WebView uses the device's **Android System WebView**
engine. If the freezes are actually the engine running out of memory on the
photo-heavy board (rather than Silk-the-app misbehaving), the kiosk app helps less
and we also lighten the page (fewer/smaller rotating photos, cap DOM size) — which
we can do, since Eva drives the content.

## Requirements and the one gate

- **LAT access (the gate):** an Amazon developer account, and the device's
  firmware must still allow the LAT developer path. Amazon removed normal
  sideloading on the Echo Show 15 around Feb 2023; LAT is the remaining route and
  is confirmed working by others on 1st-gen units as recently as late 2026. If LAT
  is closed on this unit's firmware, this route is blocked.
- **Build:** Android SDK (build-tools 34.0.0, platform `android-30`), a JDK.
- **Home-screen persistence (optional):** making the kiosk the launcher that
  survives reboot needs root, via a separate exploit
  (`BookCatKid/hoya-runtime-root`, GhostLock, CVE-2026-43499). Not required just to
  run the app.

## References

- `BookCatKid/echo-show-15-dashboard` — native launcher for the 1st-gen Show 15;
  the LAT install pattern this app is based on (stripped to a WebView).
- `BookCatKid/hoya-runtime-root` — runtime root, only for boot-persistent launcher.
- Amazon GPL source drops (touch/panel details if we ever need them):
  `https://www.amazon.com/gp/help/customer/display.html/?nodeId=201626480`
  (e.g. `Echo_Show_15-7.5.6.0-20230816.tar.bz2`).

## Open questions

1. Does this unit still expose the LAT / app-testing developer path? (Decides go/no-go.)
2. Is an Amazon developer account already set up?
3. If the page itself is the bottleneck, which photos/panels to trim first.
