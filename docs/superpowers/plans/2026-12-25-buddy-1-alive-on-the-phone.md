# Buddy step 1: alive on the phone. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An iPhone app where Luna, Mochi, Spark and Stella move, react to touch and words, and speak fixed lines in a chosen Kokoro voice, measured on an iPhone SE.

**Architecture:** A new Expo app in `buddy/app`. A pure `Performer` turns events and time into about 40 pose numbers; a WebGL vertex shader bends each painting from them. Eva's Kokoro and speech-recognition code is copied in and drives the mouth from real audio.

**Tech Stack:** Expo SDK 57, React Native 0.86.3, React 19.2.3, TypeScript 6, `expo-gl`, `react-native-executorch` 0.9.3, `react-native-audio-api` 0.13.2, `expo-speech-recognition`, jest-expo, oxlint, EAS.

**Spec:** `docs/superpowers/specs/2026-12-25-buddy-design.md`. Movement reference: `buddy/design/prototype/` (`rig.js` to read, `golden.json` to test against, `index.html` to look at).

## Where this plan sits

The spec has seven build steps. Each gets its own plan, written when the one before it is finished, because the SE measurements here decide things later plans rely on.

| Plan | Covers | Risk scenarios |
|---|---|---|
| **1 (this one)** | Characters, touch, voice, fixed lines | None needed: no model is called |
| 2 | Gateway on `eva-board`, sign-in, real conversation | **Runner and reply scenarios built first; every deploy and app update is blocked without a pass from here on** |
| 3 | Make it mine, memory | Memory scenarios added |
| 4 | Conversation review, `get_help`, alerts, parents' page | All 120+, alerts included |
| 5, 6, 7 | Board and Eva; homework and pictures; parents' week | Added with each feature |

## Global Constraints

- Everything lives in `buddy/app/`, with its own `package.json` and lockfile. Never run `eas init`, `expo install` or `npm install` at the repo root for this work, and never change Eva's `app.json`, `eas.json` or `src/`.
- Expo project **Eva Buddy**, id `2a8f4027-fd88-4eab-b0ec-ef27fdb0c079`. Bundle id `dev.galloway.buddy`. App name `Buddy`, slug from the Expo project.
- iOS only, iPhone only, **portrait**, deployment target 17.0. Layout must work at 375 × 667 points.
- Builds use the `preview` profile, never `development`.
- **No API key, token or secret in the app.** No `EXPO_PUBLIC_*` secret, no network call except downloading the Kokoro model.
- Speech recognition is on the phone only: `requiresOnDeviceRecognition: true`, and refuse rather than fall back.
- Kokoro is the only voice. If it fails, show the text and "I lost my voice". Never use the system voice.
- This repository is public: no child's name, no real conversation, in code, tests, commits or PRs.
- Movement numbers come from `buddy/design/prototype/rig.js`. Do not invent new ones.
- Files under `src/character/` and `src/behaviour/`, except `renderer.ts` and `Stage.tsx`, import neither React nor React Native.
- 60 frames a second on an iPhone SE (3rd generation) while speaking; speech starts within 1 s of the text.
- Read the versioned docs at https://docs.expo.dev/versions/v57.0.0/ before using an Expo API.
- Commit messages start `Buddy:`. End with the attribution line your session gives you.

## Review Focus

1. **The app goes to the background mid-sentence or mid-hold.** Speech and the microphone stop; on return she is idle, not frozen or still "listening". (Task 9)
2. **A long frame** (a call banner, a slow load). Springs must not explode: `dt` is capped at 0.05 s. (Task 3)
3. **She changes character or voice while the buddy is talking.** The old speech stops, the mouth closes, the new one starts clean. (Tasks 8, 9)
4. **Talk button tapped, not held, or nothing heard.** She gets "I didn't catch that", never a stuck listening face. (Task 9)
5. **No Wi-Fi or a full phone on first run**, so the 350 MB voice cannot download. She still works in text, and can retry. (Task 8)

## File Structure

```
buddy/app/
  app.json eas.json package.json tsconfig.json fingerprint.config.js metro.config.js index.ts App.tsx
  assets/characters/<id>/{base,eye0,eye1}.png    generated from the prototype's art
  modules/eva-reading, modules/eva-listening     copied from Eva
  tools/export-art.py                            writes the PNGs and src/character/art.ts
  src/character/   how a character is built and drawn
    types.ts       CharacterDef, Part, Eye, Pose, Weights
    cast.ts        the four definitions and WORLD colours
    art.ts         generated: sizes, eye positions, image requires
    pose.ts        NEUTRAL, FACES, STIFFNESS, DAMPING, stepPose
    parts.ts       loose ears, hair, arms, tails: stepParts
    weights.ts     how much each point follows each part
    warp.ts        the bend in plain TypeScript (tests, bench)
    shader.ts      the same bend in GLSL
    shapes.ts      points to triangles: fill, stroke
    features.ts    mouths, lash lines, brows, blush, tears, sparkles, particles
    renderer.ts    owns the GL context
    Stage.tsx      the React component
  src/behaviour/   what she does and when
    mood.ts        word lists, English and Japanese
    performer.ts   modes, idle life, gestures, touch
    script.ts      [[face joy]] tokens to a timed list
  src/speech/      copied from Eva, plus voices.ts and say.ts
  src/screens/     HomeScreen.tsx, BenchScreen.tsx, lines.ts
```

---

### Task 1: Project, repo wiring and Expo link

**Files:**
- Create: `buddy/app/{package.json,app.json,eas.json,tsconfig.json,fingerprint.config.js,metro.config.js,index.ts,App.tsx,.gitignore}`, `buddy/app/src/__tests__/config.test.ts`
- Modify: root `package.json` (jest), root `tsconfig.json`, root `metro.config.js`, `.github/workflows/ci.yml`, `CLAUDE.md`

**Interfaces:**
- Produces: scripts `npm test`, `npm run lint`, `npm run typecheck` inside `buddy/app`.

- [ ] **Step 1: Switch to the branch** `buddy-1-alive`, which already holds the design, this plan and the prototype: `git checkout buddy-1-alive`.
- [ ] **Step 2: Scaffold** with `npx create-expo-app@latest buddy/app --template blank-typescript@sdk-57 --no-install`, delete its sample content and any nested `.git`, then `cd buddy/app && npm install`. Match Eva's versions of `expo`, `react`, `react-native`, `typescript`, `oxlint`, `jest`, `jest-expo`. Then `npx expo install expo-gl expo-asset expo-font expo-dev-client expo-updates expo-build-properties expo-linear-gradient expo-keep-awake @react-native-async-storage/async-storage`.
- [ ] **Step 3: Write the failing test** `config.test.ts`:

```ts
import app from '../../app.json';
import eas from '../../eas.json';
test('is a separate portrait iPhone app linked to Eva Buddy', () => {
  expect(app.expo.orientation).toBe('portrait');
  expect(app.expo.platforms).toEqual(['ios']);
  expect(app.expo.ios.bundleIdentifier).toBe('dev.galloway.buddy');
  expect(app.expo.ios.supportsTablet).toBe(false);
  expect(app.expo.extra.eas.projectId).toBe('2a8f4027-fd88-4eab-b0ec-ef27fdb0c079');
  expect(app.expo.updates.url).toBe('https://u.expo.dev/2a8f4027-fd88-4eab-b0ec-ef27fdb0c079');
  expect(app.expo.runtimeVersion).toEqual({ policy: 'fingerprint' });
  expect(eas.build.preview).toMatchObject({ distribution: 'internal', channel: 'preview' });
});
test('ships no secrets', () => {
  expect(JSON.stringify(app)).not.toMatch(/sk-|EXPO_PUBLIC/);
});
```

- [ ] **Step 4: Link the Expo project**, from inside `buddy/app` only: `npm install --global eas-cli && eas init --id 2a8f4027-fd88-4eab-b0ec-ef27fdb0c079`. If the slug or owner disagrees with the Expo project, take the Expo project's. If `eas` is not signed in, ask Michael to run `! eas login`.
- [ ] **Step 5: Fill in the config.** Copy the shape of Eva's `eas.json` (`preview` only), `fingerprint.config.js` and `metro.config.js` (keep the `react-native-gesture-handler` stub, drop the wallboard line). Infoplist strings: microphone "Hold the button to talk to your buddy."; speech recognition "Your words are turned into text on this iPhone. The sound never leaves it.". `ITSAppUsesNonExemptEncryption: false`.
- [ ] **Step 6: Keep the root blind to it.** Add `<rootDir>/buddy/` to root jest `testPathIgnorePatterns`, `buddy` to root tsconfig `exclude`, `/\/buddy\/.*/` to root Metro `blockList`. Root `fingerprint.config.js`: check `npx expo-updates fingerprint:generate --platform ios` gives the same hash before and after this task; if not, add `buddy/**/*` to `ignorePaths`.
- [ ] **Step 7: Add CI job** `buddy-app` to `ci.yml`, copying the wallboard job's shape: `npm ci`, `npm run typecheck`, `npm run lint`, `npx jest --ci` in `buddy/app`.
- [ ] **Step 8: Verify.** In `buddy/app`: `npm test`, `npm run typecheck`, `npm run lint` pass. At the root: `npm test`, `npx tsc --noEmit`, `npm run lint` pass with the same test count as before.
- [ ] **Step 9: Document.** Add a short "Buddy (`buddy/`)" section to `CLAUDE.md`: separate project, own Expo project, commands, the no-secrets rule, link to the spec. Commit.

### Task 2: Art and character definitions

**Files:**
- Create: `buddy/app/tools/export-art.py`, `buddy/app/assets/characters/**`, `src/character/{types,cast,art}.ts`
- Test: `src/character/__tests__/cast.test.ts`

**Interfaces:**
- Produces:

```ts
export type Vec = readonly [number, number];
export type CharacterId = 'luna' | 'mochi' | 'spark' | 'stella';
export type WorldId = 'sakura' | 'starlight' | 'soda' | 'sunset';
export type PartUse = 'hair' | 'earL' | 'earR' | 'flopL' | 'flopR' | 'arm' | 'tail';
export interface Part { poly: readonly Vec[]; soft: number; piv: Vec; tip: Vec; k: number; on: 'head' | 'body'; use: PartUse; amp: number }
export interface MouthDef { at: Vec; w: number; h: number; kind: 'girl' | 'muzzle' | 'led'; line: string; in: string; tongue?: string }
export interface CharacterDef { id: CharacterId; name: string; world: WorldId; chip: string; mid: Vec; face: Vec; neck: Vec; foot: Vec;
  mouth: MouthDef; head: readonly Vec[]; hsoft: number; parts: readonly Part[]; cheeks: readonly [Vec, Vec];
  lash?: string; led?: string; brows?: readonly (readonly [number, number, number])[]; browAt?: readonly Vec[]; browLine?: string; float: boolean }
export type Box = readonly [x: number, y: number, w: number, h: number];
export interface EyeArt { c: Vec; r: Vec; side: -1 | 1; box: Box; image: number }
export interface CharacterArt { w: number; h: number; box: Box; image: number; eyes: readonly EyeArt[] }
export const CAST: Record<CharacterId, CharacterDef>;   // cast.ts
export const WORLD: Record<WorldId, readonly string[]>; // cast.ts, 7 colours each
export const ART: Record<CharacterId, CharacterArt>;    // art.ts, image = require('…png')
```

- [ ] **Step 1: Write failing tests:** every character has 2 eyes, sides `-1` then `1`; at most 12 parts (the shader's limit); `parts.length` is luna 6, mochi 7, spark 6, stella 10; every eye box lies inside the picture box; `CAST.stella.float` is true and the others false.
- [ ] **Step 2: Write `export-art.py`.** Run `buddy/design/prototype/prep.py` (needs pillow, numpy, scipy in a throwaway venv outside the repo), decode the WebP images in its `art.json`, and write PNGs with **colour already multiplied by alpha**, because `expo-gl` does not do that on upload and un-multiplied edges show halos. Generate `art.ts`. Delete `art.json` and `plates.png` afterwards.
- [ ] **Step 3: Port `CAST` and `WORLD`** from `rig.js` with the numbers unchanged. Leave the `hello` lines for Task 9.
- [ ] **Step 4:** Tests pass. The 12 PNGs total under 4 MB. Commit.

### Task 3: Expressions and springs

**Files:** Create `src/character/pose.ts`; test `src/character/__tests__/pose.test.ts`

**Interfaces:**
- Produces:

```ts
export type Pose = Record<PoseKey, number>;            // PoseKey = keys of N in rig.js
export const NEUTRAL: Pose;
export type FaceName = 'calm'|'happy'|'joy'|'excited'|'surprised'|'sad'|'care'|'curious'|'think'|'shy'|'proud'|'pout'|'sleepy'|'wink';
export const FACES: Record<FaceName, Partial<Pose>>;
export interface Springs { value: Pose; velocity: Pose }
export function newSprings(): Springs;
export function stepPose(s: Springs, target: Pose, h: number): void;     // one step of h seconds, in place
export function advance(dt: number, step: (h: number) => void): void;    // caps dt at 0.05, steps of at most 1/120
```

- [ ] **Step 1: Write failing tests.** Load `../../../../design/prototype/golden.json`. For `joy`, `sad`, `surprised`: 120 steps of `1/120` from `NEUTRAL` toward `{...NEUTRAL, ...FACES[f]}` match `golden.springs[f]` at steps 30, 60, 90, 120, every key within `0.001`. Also: `advance(3, step)` calls `step` 6 times with a total of `0.05`; after 10,000 random targets every value stays finite.
- [ ] **Step 2: Run,** expect failure. **Step 3: Port** `N`, `FACES`, `STIFF` (default 120), `ZETA` (default .9) and the integration line from `rig.js`. **Step 4:** Pass. Commit.

### Task 4: The bend

**Files:** Create `src/character/{weights,parts,warp}.ts`; tests `src/character/__tests__/{weights,parts,warp}.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces:

```ts
export interface Weights { h: number; dome: number; rim: number; p: number[] }
export function weigh(c: CharacterDef, x: number, y: number): Weights;
export interface PartState { a: number; v: number; flip: number; px: number | null; py: number | null; vx: number; vy: number }
export function newParts(c: CharacterDef): PartState[];
export function stepParts(c: CharacterDef, s: PartState[], pose: Pose, t: number, calm: number, h: number): void;
export interface Bend { pose: Pose; angles: readonly number[]; breath: number; t: number; calm: number }
export function warp(c: CharacterDef, b: Bend, x: number, y: number, w: Weights): [number, number];
```

- [ ] **Step 1: Write failing tests** against `golden.json`:
  - `weights[id]`: every listed point, every field within `0.001`.
  - `warp[id][pose]` for `rest`, `joy`, `sad`, `turned`: `t=0`, `breath=.5`, `calm=1`, `angles[i] = i%2 ? -.1 : .1`; x and y within `0.02` px.
  - `physics[id]`: replay the loop in `golden.mjs` (120 steps, `hx` rising to 12 over 12 steps, `ear .3`, `arm .2`); angles at every 20th step within `0.001`.
  - With `NEUTRAL`, zero angles, zero breath, any point moves less than `0.01` px, except Stella, who floats.
- [ ] **Step 2:** Fail. **Step 3:** Port `step`, `inside`, `weigh`, `warp`, `physics`. Pass state in; no module-level mutable state. **Step 4:** Pass. Commit.

### Task 5: Eyes, mouths and little marks

**Files:** Create `src/character/{shapes,features}.ts`; tests `src/character/__tests__/{shapes,features}.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Mesh { xy: number[]; rgba: number[]; index: number[] }   // rgba premultiplied, 0..1
export function strokeMesh(points: readonly Vec[], width: number, colour: string, alpha?: number): Mesh;  // round joins and caps
export function columnMesh(x: number[], top: number[], bottom: number[], colour: string): Mesh;          // filled shape, as vertical strips
export function blobMesh(r: Vec, inner: string, innerAlpha: number): Mesh;                                // fades to clear at the rim
export interface Feature { at: Vec; mesh: Mesh }                           // mesh is relative to `at`; it moves with the picture there
export interface EyeState { lid: number; arc: number; lidLine: [number, number, number] | null }
export function eyeState(c: CharacterDef, e: EyeArt, p: Pose, blink: number): EyeState;
export function faceFeatures(c: CharacterDef, a: CharacterArt, p: Pose, blink: number, t: number): Feature[];
export type BitKind = 'heart' | 'star' | 'z' | 'note';
export interface Bit { kind: BitKind; x: number; y: number; vx: number; vy: number; r: number; a: number; life: number; spin: number }
export function bitMeshes(bits: readonly Bit[]): Feature[];                // screen space, not bent
```

- [ ] **Step 1: Write failing tests:**
  - `columnMesh` with N columns gives `2N` points and `6(N-1)` indices; no index is out of range; no NaN when top equals bottom.
  - `eyeState`: `NEUTRAL`, blink 1 → lid 1, arc 0. `happy: 1` → arc 1. `wink: 1` closes only the eye with `side: 1`. blink 0 → lid 0.
  - The tongue never leaves the mouth: for each of the three mouth kinds at `mo` .1, .5, 1.1 and `smile` -.8, 0, 1.2, every tongue vertex is inside the mouth's top and bottom at that x, within `0.5` px.
  - Tears appear when `tear > .25`, sparkles when `shine > .2`, and neither on an eye with lid under .4.
  - `spark` produces no lash feature; its eyes and mouth use the colour `#7FF3F4`.
- [ ] **Step 2:** Fail. **Step 3:** Port `lidOf`, `arcOf`, `lidLine`, `lash`, `mouth`, `extras`, `heart`, `star4`. Sample curves at 16 points. Where the prototype clips the tongue, use `columnMesh` with the tongue's top and bottom limited to the mouth's. Draw `z` and `note` as strokes, not text. **Step 4:** Pass. Commit.

### Task 6: Drawing on the graphics card

**Files:** Create `src/character/{shader,renderer}.ts`, `src/character/Stage.tsx`, `src/screens/BenchScreen.tsx`; test `src/character/__tests__/shader.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 5.
- Produces (`Scene` and `TouchEvent2` go in `types.ts`, so `src/behaviour` never imports a React file):

```ts
export interface Scene { character: CharacterDef; bend: Bend; blink: number; bits: readonly Bit[]; thinking: boolean }
export interface Renderer { setCharacter(id: CharacterId): Promise<void>; resize(w: number, h: number): void; draw(s: Scene): void; dispose(): void }
export function createRenderer(gl: ExpoWebGLRenderingContext): Renderer;
export function placement(c: CharacterDef, a: CharacterArt, w: number, h: number): { scale: number; x: number; y: number };
// Stage.tsx
export function Stage(p: { character: CharacterId; onFrame: (dt: number) => Scene; onTouch: (e: TouchEvent2) => void; style?: ViewStyle }): JSX.Element;
export interface TouchEvent2 { kind: 'down' | 'move' | 'up'; x: number; y: number; dx: number; dy: number }  // in the prototype's 0..200 stage units
```

- [ ] **Step 1: Write failing tests** for what can be tested without a screen: `placement` fits every character inside 375 × 330 and 390 × 420 with nothing cut off at the sides; the GLSL declares `a_pos a_uv a_base a_p0 a_p1 a_p2` and has no `for` loop bounded by a uniform.
- [ ] **Step 2: Write the shader.** The vertex shader is `warp()` in GLSL. Attributes: position, uv, `(h, dome, rim, 0)` and three `vec4` of part weights (12 at most). Uniforms: pose values, and per part `(cos, sin, pivot x, pivot y)`. A second pair of uniforms moves the eye layers (gaze, wide, squash), as `draw()` does in `rig.js`. Precision `highp` in both shaders. Fragment: the picture with the sliding lid, or a flat colour for features. Blending `ONE, ONE_MINUS_SRC_ALPHA`.
- [ ] **Step 3: Write the renderer.** Grid 52 × 52 for the picture, 12 × 12 for each eye. Weights are computed once per character on load and never per frame. Features reuse the same vertex shader with the weights at their `at` point. One reused buffer for all features; no allocation of GL objects per frame.
- [ ] **Step 4: Write `Stage`.** `GLView` with `msaaSamples={4}`, one `requestAnimationFrame` loop, paused when `AppState` is not `active`, everything released on unmount.
- [ ] **Step 5: Write `BenchScreen`:** pick character, pose and part angles; a **Compare** switch that draws 16 dots twice, once placed by `warp()` in TypeScript and once by the shader. They must sit on top of each other.
- [ ] **Step 6: Verify in the iPhone SE (3rd generation) simulator** with `npx expo start --ios`. For each character and each of `rest`, `joy`, `sad`, `turned`: Compare shows single dots; the picture matches `index.html` side by side; no dark or white halo at the edges on the starlight and sakura colours. Save the screenshots for the review, outside the repo. Commit.

### Task 7: Her behaviour

**Files:** Create `src/behaviour/{mood,performer}.ts`; tests `src/behaviour/__tests__/{mood,performer}.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 4, 5; `Scene` from Task 6.
- Produces:

```ts
export function moodOf(text: string): FaceName | null;
export type Mode = 'idle' | 'listen' | 'think' | 'talk';
export type Gesture = 'wave' | 'clap' | 'palm' | 'palm2' | 'both' | 'stretch' | 'hum' | 'peek' | 'hair';
export interface MouthShape { open: number; width: number }
export class Performer {
  constructor(character: CharacterDef, opts?: { random?: () => number; calm?: number });   // calm .3 when Reduce Motion is on
  setCharacter(c: CharacterDef): void;
  setMode(m: Mode): void;
  wear(face: FaceName, seconds: number): void;
  gesture(g: Gesture, seconds?: number): void;
  hop(power?: number): void;
  typing(text: string): void;               // '' when the box is empty
  hearing(partial: string): void;
  touch(e: TouchEvent2): void;
  mouth: () => MouthShape;                  // set by the speech layer; closed by default
  onSay: (line: string) => void;            // "Hey! That tickles!", "I was not sleeping!"
  frame(dt: number): Scene;
}
```

- [ ] **Step 1: Write failing tests for `moodOf`:** "I got 100 on my test!" and "やった！" → `excited`; "My friend was mean to me" and "悲しい" → `care`; "tell me a story" → `excited`; "おやすみ" → `sleepy`; "what is 7 times 8" → null; "" → null.
- [ ] **Step 2: Write failing tests for `Performer`** with a seeded `random` and 60 fps frames:
  - Left alone 41 s, she wears `sleepy`; a touch then wakes her, calls `onSay('I was not sleeping!')` and she is no longer asleep.
  - She blinks at least 5 times in 30 s, and both lids return to 1.
  - In `listen`, `pose.lean` settles above 0; back in `idle` it returns to within 0.02 of 0 inside 2 s.
  - In `talk`, `pose.mo` follows `mouth()`; when `mouth()` returns closed, `mo` is under 0.05 within 0.3 s.
  - The sixth quick poke wears `pout` and says "Hey! That tickles!". Pokes in `talk` or `think` change nothing.
  - Stroking the head more than 50 units wears `joy` and adds a heart.
  - `setCharacter` mid-gesture leaves no gesture, no bits, and finite values.
  - With `calm: .3`, the largest idle head movement is under half of that with `calm: 1`.
- [ ] **Step 3:** Fail, then port `live`, `RULES` (patterns and faces only), the touch handlers, `hop`, `puff`, `twitch`, `flick` and the idle timers, and the per-character differences. **Step 4:** Pass. Wire into `BenchScreen` and play with each character in the simulator. Commit.

### Task 8: Her voice

**Files:**
- Copy from Eva, noting the source commit in each file's first line: `src/speech/{kokoro,audioOut,jitter,earcon,mouth,drain}.ts`, `src/face/lipsync.ts` → `src/speech/lipsync.ts`, `src/speech/japanese/*`, their tests and test data, `modules/eva-reading`
- Create: `src/speech/{voices,visemes,say}.ts`, `src/behaviour/script.ts`; tests beside them

**Interfaces:**
- Produces:

```ts
// voices.ts
export type VoiceId = 'heart'|'river'|'sarah'|'adam'|'michael'|'santa'|'emma'|'daniel';
export const VOICES: readonly { id: VoiceId; label: string; accent: 'American' | 'British'; japanese: boolean }[];  // japanese true for heart only, for now
// kokoro.ts, changed from Eva's
export type VoiceState = { state: 'unavailable' | 'loading' | 'ready' | 'error'; } | { state: 'downloading'; progress: number };
export function loadVoice(v: VoiceId, onState: (s: VoiceState) => void): Promise<void>;
// visemes.ts
export type VisemeKey = 'sil'|'MBP'|'AA'|'AH'|'EE'|'IH'|'OH'|'OO'|'DT'|'FV'|'L'|'K'|'TH';
export function shapeOf(v: VisemeKey): MouthShape;
// script.ts
export type Cue = { kind: 'face'; face: FaceName } | { kind: 'gesture'; gesture: Gesture };
export interface Script { text: string; cues: { cue: Cue; atSeconds: number }[] }
export function parseScript(raw: string): Script;        // "[[face joy]] Hi! [[wave]]"
// say.ts
export interface Speaking { stop(): void }
export function say(raw: string, on: { onStart(): void; onCue(c: Cue): void; onWords(shown: string): void; onDone(spoken: boolean): void }): Speaking;
```

- [ ] **Step 1: Copy, then make the copied tests pass** unchanged apart from import paths. Check that `kokoro.ts` no longer reads `kokoroConfig`, that nothing imports AsyncStorage or `cuts.ts`, and that `VIS` from Eva's `visemes.ts` was not brought along: only the key names are needed.
- [ ] **Step 2: Write failing tests:**
  - `shapeOf('sil')` and `shapeOf('MBP')` have `open: 0`; `AA`, `AH` open at least .8; `OO` is narrower than .6; `EE` wider than 1.
  - `parseScript('[[face joy]]Hi there! [[wave]]Bye')`: text `Hi there! Bye`; first cue at 0 s; `wave` at `spokenLength('Hi there! ') / 15` s. Unknown tokens are dropped from the text and the cues. An unfinished `[[face jo` at the end is dropped.
  - `loadVoice` while another voice is ready stops speech, calls `delete()` on the old engine, then loads. Two quick calls end on the second voice. A failed download reports `error`, and calling again retries.
  - `say` when no voice is ready shows the whole text at reading speed, fires its cues, and ends with `onDone(false)`.
  - `stop()` silences at once and no callback fires afterwards.
- [ ] **Step 3: Implement.** Cues run on a clock that advances **only while `onFlowing` is true**, so a face change does not cut the speech into pieces (Eva drains the audio at each cue; Buddy does not, my call, because the gap is audible). `onWords` reveals text on the same clock. Voice constants come from `react-native-executorch` (`KOKORO_AMERICAN_ENGLISH_FEMALE_HEART` and so on), required lazily as Eva does. The chosen voice is saved in AsyncStorage as `buddy.voice.v1`.
- [ ] **Step 4:** Pass. Commit.

### Task 9: The home screen

**Files:**
- Create: `src/screens/{HomeScreen.tsx,lines.ts}`, `src/speech/listen.ts` (from Eva's `stt.ts`: command profile only, no wake word, no noise filter), `modules/eva-listening` (copied); `src/screens/round.ts`
- Modify: `App.tsx`; tests `src/screens/__tests__/{round,lines}.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `round.ts`, a pure state machine the later conversation plan will reuse:

```ts
export type RoundState = { at: 'idle' } | { at: 'listening'; lang: Lang; heard: string } | { at: 'waiting'; text: string } | { at: 'talking' };
export type RoundEvent = { type: 'press'; lang: Lang } | { type: 'partial'; text: string } | { type: 'release' } | { type: 'slideAway' }
  | { type: 'final'; text: string } | { type: 'send'; text: string } | { type: 'reply' } | { type: 'done' } | { type: 'fail' } | { type: 'background' } | { type: 'switch' };
export type RoundEffect = 'startMic' | 'stopMic' | 'abortMic' | 'stopSpeech' | 'ask' | 'didNotCatch';
export function next(s: RoundState, e: RoundEvent): { state: RoundState; effects: RoundEffect[] };
export type Lang = 'en' | 'ja';
```

- [ ] **Step 1: Write failing tests for `next`:** press while talking gives `stopSpeech` then `startMic`; release then an empty final gives `didNotCatch` and `idle`; a tap shorter than any speech does the same; `slideAway` gives `abortMic` and never `ask`; `background` from every state ends in `idle` with the microphone and speech stopped; `switch` while talking gives `stopSpeech` and `idle`; a `final` arriving in `idle` is ignored.
- [ ] **Step 2: Write `lines.ts`:** `replyTo(text, characterId): string` from the prototype's `RULES`, `OTHER` and `hello` lines, tokens rewritten as `[[…]]`. Test: every token used in every line is a known face or gesture.
- [ ] **Step 3: Build the screen** at 375 × 667 after `buddy/design/Main.dc.html`: world background, `Stage`, dialogue box, talk button at least 72 pt, type box, EN / 日本 switch on the talk button (remembered), four character buttons, voice picker with a sample for each. A "Test version" label. A long press on that label opens `BenchScreen`. Every button has an accessibility label. Font M PLUS Rounded 1c through `@expo-google-fonts/m-plus-rounded-1c`.
- [ ] **Step 4: Voice download:** ask "Get my voice (350 MB)? Best on Wi-Fi." with progress and Retry. Text chat works before, during and after a failure.
- [ ] **Step 5: Check in the simulator:** typing, touch, all four characters, keyboard open without covering the text box, Reduce Motion on. Speech and the recogniser need the phone. All tests, typecheck and lint pass. Commit.

### Task 10: Prove it on an iPhone SE

**Files:** Modify `src/screens/BenchScreen.tsx`; create `src/screens/stats.ts`, `docs/buddy/2026-12-step-1-measurements.md`; test `src/screens/__tests__/stats.test.ts`

**Interfaces:** Produces `frameStats(ms: number[]): { fps: number; p95: number; slowShare: number }` where slow means over 20 ms.

- [ ] **Step 1:** Test and write `frameStats`. 60 frames of 16.7 ms gives fps 60 within .1 and slowShare 0; one 100 ms frame in 60 gives slowShare 1/60.
- [ ] **Step 2: Add "Run the test" to the bench:** 20 minutes of each character in turn speaking the fixed lines in English and Japanese, recording frames while speaking and while idle, seconds from `say()` to `onStart`, and how many times speech ran dry. Shows the numbers in large text and copies them.
- [ ] **Step 3: Build:** `cd buddy/app && eas build --profile preview --platform ios`. The phone must be registered (`eas device:create`) and Apple sign-in may be needed: ask Michael to do those.
- [ ] **Step 4: Michael runs it on the iPhone SE** and sends the numbers. Pass: at least 58 fps and slowShare under 2% while speaking, speech starts within 1 s, no crash or restart in 20 minutes, no underrun. Listen to Japanese in every voice and set `japanese` in `voices.ts` for those that pass.
- [ ] **Step 5: If it fails,** try in this order, measuring after each: GL at 2/3 resolution; picture grid 36 × 36; 30 fps while speaking; the frame loop on `expo-gl`'s worklet thread. If it still fails, stop and report: the voice choice goes back to Michael.
- [ ] **Step 6:** Write the measurements file, commit, open a pull request titled `Buddy step 1: alive on the phone` containing the numbers, what was only checked in a simulator, and what Michael should try. Do not merge it.
