# Eva board kiosk

A minimal Android app: one full-screen WebView pinned to the kitchen wallboard
(`https://eva-board.exe.xyz/`), for the **1st-gen Amazon Echo Show 15**. It
replaces Silk / WallPanel, which keep freezing or dropping to the Amazon home
screen. Background and the hardware investigation that led here:
[`../wallboard/ECHO-SHOW-15.md`](../wallboard/ECHO-SHOW-15.md).

Not part of the board's Node project and **not deployed by the wallboard deploy**
— it's built and sideloaded onto the Echo separately.

## What it does

- Loads the board and nothing else (no address bar, no navigation off-site).
- **Recovers on its own**, which Silk does not:
  - main-frame load error → reload with backoff (3s → 60s);
  - renderer killed (the "freeze") → `onRenderProcessGone` rebuilds the WebView;
  - a good load resets the backoff.
- Persists the enrollment cookie across restarts.
- Immersive full-screen, landscape, screen kept on.
- Lets the board's own audio (alarms/chimes) autoplay.

It uses the device's **Android System WebView** engine. If the real problem is
that engine running low on memory on the photo-heavy board, this helps less — see
ECHO-SHOW-15.md's caveat; the fallback is to lighten the page.

## The gate: can this even be installed?

Amazon removed normal sideloading on the Show 15 (~Feb 2023). The remaining route
is **LAT (Amazon Live App Testing)**, which needs an Amazon developer account and
the device's firmware still exposing the app-testing path. Confirm that before
investing — it's the go/no-go.

## Configure

Edit `app/src/main/res/values/strings.xml`:

- `start_url` — what the app loads. Normally `board_url`.
- **First enrollment:** set `start_url` to `enroll_url` with the real
  `BOARD_TOKEN` (from `ssh eva-board.exe.xyz sudo cat /etc/wallboard.env`), launch
  once so the 10-year cookie is set, then set `start_url` back to `board_url` and
  rebuild. Don't commit the token.

`applicationId` (in `app/build.gradle`) must match the app you register for LAT.

## Build

Needs Android SDK (build-tools 34.0.0, platform-34 to compile; app targets
API 28) and a JDK 17. Not built in this repo's CI.

```bash
# from wallboard-kiosk/
./gradlew :app:assembleRelease      # with a Gradle wrapper, or use a local gradle
# output: app/build/outputs/apk/release/app-release-unsigned.apk
```

LAT needs a **signed** APK. Either add a `signingConfig` to `app/build.gradle`, or
sign the unsigned APK:

```bash
apksigner sign --ks my-release.jks --out eva-board.apk \
  app/build/outputs/apk/release/app-release-unsigned.apk
```

(There's no Gradle wrapper checked in yet — run `gradle wrapper` once, or build
with a locally installed `gradle`.)

## Install via LAT

1. Amazon Developer Console → create an app with this `applicationId`.
2. Live App Testing → upload `eva-board.apk` → add your account as a tester.
3. On the Echo, the LAT build appears under your account; launch it.

## Home screen (optional, later)

Launching it by hand each reboot is fine to start. To make it the device's home
screen and survive reboot you need root (`BookCatKid/hoya-runtime-root`) plus a
boot-redirect; see ECHO-SHOW-15.md. Not required to test.

## Status

Scaffold — **not yet built or run on the device.** Next: confirm LAT access, then
build, enroll, and compare stability against Silk.
