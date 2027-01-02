// The wallboard server: serves the single-page app, holds the board's state in
// one JSON file, and streams every change to open boards over SSE.
//
// No framework and no runtime dependencies — Node runs this TypeScript directly
// (type stripping), so deploy is "copy files, restart".

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, writeFile, rename, mkdir, appendFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { activityAfter, apply, balances, boardPayConflict, editCheck, emptyState, isYen, parseChores, planCheck, reviveState, view, MAX_YEN, PANEL_NAME, type Action, type BoardState } from './state.ts';
import { parseReport, planList, type EventSnapshot } from './plans.ts';
import { tokyoDay } from './schedule.ts';
import { enrollCookie, isBoard, isCadence, isHermes, keyMatches } from './auth.ts';
import { PhotoLibrary } from './photos.ts';
import { parseSound } from './sound.ts';
import { parseAlarm } from './alarms.ts';
import { parseEdit, type FeedEntry } from './edits.ts';
import { CalDav, writeEdit } from './caldav.ts';
import { IKEJIRI, startWeather } from './weather.ts';
import { parsePeople, startCalendar } from './calendar.ts';
import { MAX_KM, PHOTO_ID, startTokyoEvents } from './tokyoevents.ts';
import { ChoreReactor, sendToHermes } from './react.ts';
import {
  approveSuggestion, archiveMeal, askCell, cellMessage, unapproveSuggestion, parseRequest, parseSettings, setDraftSlot, setPin, setSettings, swapCell, unaskCell, boardMeal, boardMealId, cancelRequest, estimateMessage, parseBoardMeal, restoreMeal, copyWeek, dismissSuggestion, mealsView, parseItems, parseMeal,
  cadencePlan, isPlanDay, parseCadencePeople,
  parseSuggestion, parseTarget, replaceWeek, requestSuggestion, setSlot, setStandard, setTarget, suggest, suggestMessage,
  upsertMeal, weekPlan, imagesWanted, setImageFile, type DayPlan, type MealsState, type Slot,
} from './meals.ts';
import { carryOver, closeGap, detectGap, emptyHealth, fold, healthSummary, parseClient, worthLogging, type Health, type Rec } from './telemetry.ts';
import sharp from 'sharp';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const PORT = Number(process.env.PORT ?? 8080);
const DATA = process.env.DATA_FILE ?? join(ROOT, 'data', 'state.json');
const BOARD_TOKEN = process.env.BOARD_TOKEN || undefined;
const HERMES_TOKEN = process.env.HERMES_TOKEN || undefined;
/** Cadence reading the meal plan (ASC-90): read-only, GET /api/cadence/plan and nothing else. */
const CADENCE_TOKEN = process.env.CADENCE_TOKEN || undefined;
/** Each board person's Cadence user id: "michael=<id>,nozomi=<id>". Cadence keeps no mapping of its own. */
const CADENCE_PEOPLE = parseCadencePeople(process.env.CADENCE_PEOPLE);
/** Their goals are Cadence's (the poller copies them); everyone else's are set on the board. */
const CADENCE_GOALS = CADENCE_PEOPLE.map((p) => p.who);
/** The board's public address, for the meal pictures Cadence loads. */
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://eva-board.exe.xyz').replace(/\/+$/, '');
/** Changes on every restart; a board that sees a new one reloads itself, so a deploy reaches the wall. */
const BUILD = process.env.BUILD_ID ?? String(Date.now());

// iCloud shared-album links (Public Website on), comma/space separated. Unset = no photos.
const photos = new PhotoLibrary(
  (process.env.ICLOUD_ALBUMS ?? '').split(/[\s,]+/).filter(Boolean),
  join(dirname(DATA), 'photos'),
  Number(process.env.PHOTO_TARGET ?? 50),
  Number(process.env.PHOTO_SWAP ?? 10),
);
photos.start(60 * 60_000);

// ---- state + persistence ---------------------------------------------------

/** Event and log ids: sortable by time, unguessable enough to be unique across restarts. */
function newId(prefix: 'ev' | 'log'): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
}

let state: BoardState = emptyState(newId('log'));
try {
  state = reviveState(JSON.parse(await readFile(DATA, 'utf8')), newId('log'));
} catch {
  // first run, or unreadable — start empty
}

let saving: Promise<void> = Promise.resolve();
function save(s: BoardState): void {
  // Serialized and atomic (tmp + rename): a power cut mid-write leaves the old file.
  saving = saving.then(async () => {
    await mkdir(dirname(DATA), { recursive: true });
    const tmp = `${DATA}.tmp`;
    await writeFile(tmp, JSON.stringify(s));
    await rename(tmp, DATA);
  }).catch((e) => console.error('[state] save failed', e));
}

// ---- board telemetry (ASC-236) ------------------------------------------------
//
// Why the wall drops back to the Amazon home view: heartbeats and lifecycle
// beacons from the page, gaps when they stop (server/telemetry.ts). An
// append-only JSON-lines log next to the state file, replayed on start; past
// TELEMETRY_MAX_BYTES it is rotated to .1 and the new file starts with the gap
// history, so the count survives.

const TELEMETRY = join(dirname(DATA), 'telemetry.jsonl');
const TELEMETRY_MAX_BYTES = 2 * 1024 * 1024;
let health: Health = emptyHealth();
try {
  for (const line of (await readFile(TELEMETRY, 'utf8')).split('\n')) {
    if (!line) continue;
    try { health = fold(health, JSON.parse(line) as Rec); } catch { /* a torn last line after a power cut */ }
  }
} catch {
  // first run
}

let logging: Promise<void> = Promise.resolve();
function record(r: Rec): void {
  health = fold(health, r);
  logging = logging.then(async () => {
    await mkdir(dirname(TELEMETRY), { recursive: true });
    await appendFile(TELEMETRY, JSON.stringify(r) + '\n');
  }).catch((e) => console.error('[telemetry] write failed', e));
}
async function rotateTelemetry(): Promise<void> {
  const size = await stat(TELEMETRY).then((s) => s.size, () => 0);
  if (size <= TELEMETRY_MAX_BYTES) return;
  await rename(TELEMETRY, `${TELEMETRY}.1`);
  await writeFile(TELEMETRY, carryOver(health).map((r) => JSON.stringify(r) + '\n').join(''));
}
logging = logging.then(rotateTelemetry).catch((e) => console.error('[telemetry] rotate failed', e));
record({ kind: 'server-start', at: Date.now() });
setInterval(() => {
  const g = detectGap(health, Date.now());
  if (!g || g.kind !== 'gap') return;
  record(g);
  console.log(`[board] gap: not on screen since ${new Date(g.from).toISOString()} (${g.cause}; last ${g.last.kind}, goodbye ${g.last.goodbye ?? 'none'}, touched ${g.last.touch ?? '-'}s before)`);
}, 30_000).unref();
setInterval(() => { logging = logging.then(rotateTelemetry).catch((e) => console.error('[telemetry] rotate failed', e)); }, 6 * 3600_000).unref();

function boardEvent(b: unknown): string | null {
  const ev = parseClient(b);
  if (typeof ev === 'string') return ev;
  const at = Date.now();
  const end = closeGap(health, ev, at);
  if (end && end.kind === 'gap-end') {
    record(end);
    console.log(`[board] back after ${Math.round((at - end.from) / 60_000)} min (${ev.kind}${end.reloaded ? ', a new page' : ', the same page'})`);
  }
  if (ev.kind !== 'beat') console.log(`[board] ${ev.kind} ${ev.vis} up ${ev.up}s loads ${ev.loads} audio ${ev.audio}${ev.prev ? ` · previous page last said ${ev.prev.kind}` : ''}`);
  if (worthLogging(health, ev, at)) record({ ...ev, at });
  else health = fold(health, { ...ev, at });
  return null;
}

const clients = new Set<ServerResponse>();
function send(res: ServerResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function dispatch(a: Action): boolean {
  const next = apply(state, a);
  if (!next) return false;
  state = next;
  save(state);
  broadcast();
  return true;
}

/** The day the boards were last sent; the tick below rebroadcasts when it turns. */
let broadcastDay = tokyoDay(Date.now());
function broadcast(): void {
  const at = Date.now();
  broadcastDay = tokyoDay(at);
  const v = view(state, at, CADENCE_GOALS);
  for (const c of clients) send(c, 'state', v);
}

// Midnight in Tokyo turns the board's day with no state change: chores come
// due and yesterday's done ones go. Rebroadcast the view; nothing to save.
// Plans for days that have passed go at the same moment.
setInterval(() => {
  if (tokyoDay(Date.now()) === broadcastDay) return;
  const at = Date.now();
  const pruned = [
    dispatch({ type: 'meals.prune', at }),
    dispatch({ type: 'alarms.prune', at }),
    dispatch({ type: 'edits.settle', feed: monthFeed(), at }),
  ].some(Boolean);
  if (!dispatch({ type: 'plans.prune', at }) && !pruned) broadcast();
}, 60_000).unref();

// Eva reacts to chores (ASC-29): a tick on the board is told to hermes, which
// updates Eva's bubble with its eva-board-bubble skill. Needs hermes' API server
// (HERMES_AGENT_URL, its …/v1 base, and HERMES_AGENT_KEY; HERMES_AGENT_MODEL optional).
// CHORE_REACT=off stops it.
const HERMES_API_URL = process.env.HERMES_AGENT_URL?.trim() || undefined;
const HERMES_API_KEY = process.env.HERMES_AGENT_KEY?.trim() || undefined;
const reactor = HERMES_API_URL && HERMES_API_KEY && process.env.CHORE_REACT !== 'off'
  ? new ChoreReactor({
    now: Date.now,
    setTimer: (fn, ms) => setTimeout(fn, ms).unref(),
    clearTimer: (t) => clearTimeout(t as NodeJS.Timeout),
    today: () => view(state, Date.now(), CADENCE_GOALS).chores,
    send: (message) => sendToHermes({ url: HERMES_API_URL, key: HERMES_API_KEY, model: process.env.HERMES_AGENT_MODEL?.trim() || 'hermes-agent' }, message, Date.now()),
    log: (line) => console.log(line),
  })
  : null;

// Meals (ASC-69): "Ask Eva for a week" on the board wakes hermes the same way
// (fire and forget; its eva-meals skill reads the targets and pushes a suggestion).
const hermesApi = HERMES_API_URL && HERMES_API_KEY
  ? { url: HERMES_API_URL, key: HERMES_API_KEY, model: process.env.HERMES_AGENT_MODEL?.trim() || 'hermes-agent' }
  : null;
function askHermesToEstimate(id: string): void {
  const meal = state.meals.library[id];
  if (!hermesApi || !meal?.estimating) return;
  sendToHermes(hermesApi, estimateMessage(meal), Date.now(), fetch, 'meals')
    .then(() => console.log(`[meals] asked hermes to estimate ${id}`))
    .catch((e) => console.error('[meals] asking hermes failed:', e instanceof Error ? e.message : e));
}
function askHermesForWeek(): void {
  const req = state.meals.request;
  if (!hermesApi || !req) return;
  sendToHermes(hermesApi, suggestMessage(state.meals, req), Date.now(), fetch, 'meals')
    .then(() => console.log(`[meals] asked hermes for the week of ${req.week}${req.keep.length ? ` (redo, keeping ${req.keep.length})` : ''}`))
    .catch((e) => console.error('[meals] asking hermes failed:', e instanceof Error ? e.message : e));
}
function askHermesForCell(key: string): void {
  const want = state.meals.suggestion?.asking[key]?.want;
  if (!hermesApi || !want) return;
  sendToHermes(hermesApi, cellMessage(state.meals, key, want), Date.now(), fetch, 'meals')
    .then(() => console.log(`[meals] asked hermes for something ${want} at ${key}`))
    .catch((e) => console.error('[meals] asking hermes failed:', e instanceof Error ? e.message : e));
}

// Keeps idle connections alive through proxies, which drop a silent stream. A
// named event rather than a comment, so the board can see it and tell a quiet
// stream from a dead one (web/link.js STALE_MS).
setInterval(() => { for (const c of clients) send(c, 'ping', {}); }, 25_000).unref();

// Real weather (Open-Meteo), published as the `weather` panel. Home by default;
// WEATHER_LAT/WEATHER_LON override, WEATHER=off stops polling (the last panel stays).
if (process.env.WEATHER !== 'off') {
  startWeather(
    Number(process.env.WEATHER_LAT ?? IKEJIRI.lat),
    Number(process.env.WEATHER_LON ?? IKEJIRI.lon),
    15 * 60_000,
    (data) => dispatch({ type: 'panel.set', name: 'weather', data, at: Date.now() }),
  );
}

// The family's day — calendar (CALENDAR_URL, the iCloud published webcal link;
// a secret, never log it) plus the fixed routine — published as `schedule`,
// `tomorrow`, `leave-by` and `bedtime`. Without a URL, the routine alone. DAY=off: dummy.
let calendar: { refresh: () => void } | null = null;
if (process.env.DAY !== 'off') {
  calendar = startCalendar(process.env.CALENDAR_URL || undefined, 15 * 60_000, (name, data) => {
    dispatch({ type: 'panel.set', name, data, at: Date.now() });
    // A done edit stops being laid over the feed once the feed shows it (ASC-168).
    if (name === 'month') dispatch({ type: 'edits.settle', feed: monthFeed(), at: Date.now() });
  }, parsePeople(process.env.CALENDAR_PEOPLE));
}

/** The month panel as edits.ts reads it, or null before the calendar's first fetch. */
function monthFeed(): FeedEntry[] | null {
  const d = state.panels.month?.data;
  return Array.isArray(d) ? (d as FeedEntry[]) : null;
}

// Calendar edits (ASC-168): the board writes the family calendar itself, over
// CalDAV as Eva (server/caldav.ts; ICLOUD_CALDAV_USER / ICLOUD_CALDAV_PASSWORD).
// Each request is written as soon as it's made, one at a time per event, and
// reported on the edit; without the credentials an edit fails with a note
// saying so, and "Try again" works once they are set.
const CALDAV_USER = process.env.ICLOUD_CALDAV_USER?.trim() || undefined;
const CALDAV_PASSWORD = process.env.ICLOUD_CALDAV_PASSWORD?.trim() || undefined;
const caldav = CALDAV_USER && CALDAV_PASSWORD ? new CalDav({ user: CALDAV_USER, password: CALDAV_PASSWORD, base: process.env.ICLOUD_CALDAV_URL?.trim() || undefined }) : null;
const editRuns = new Map<string, Promise<void>>();
function writeCalendar(key: string): void {
  const run = async () => {
    const e = state.edits[key];
    if (!e || e.status !== 'pending') return;
    const version = e.requestedAt;
    const r = caldav
      ? await writeEdit(caldav, key, e.to, [e.from.date, e.to.date])
      : { ok: false as const, note: 'The board isn’t signed in to the family calendar yet.', detail: 'ICLOUD_CALDAV_USER/PASSWORD unset' };
    if (r.ok) console.log(`[edits] wrote ${e.to.date} ${e.to.start ?? 'all day'} to the calendar`);
    else console.error(`[edits] calendar write failed: ${r.detail}`);
    // A newer request since this one started is refused here and runs next.
    dispatch({ type: 'edit.resolve', key, report: r.ok ? { version, result: 'done' } : { version, result: 'failed', note: r.note }, at: Date.now() });
    if (r.ok) calendar?.refresh();
  };
  const next = (editRuns.get(key) ?? Promise.resolve()).then(run).catch((err) => console.error('[edits] write crashed:', err));
  editRuns.set(key, next);
  void next.finally(() => { if (editRuns.get(key) === next) editRuns.delete(key); });
}
// Edits still pending from before a restart (credentials just added, say).
for (const e of Object.values(state.edits)) if (e.status === 'pending') writeCalendar(e.key);

// What's on in Tokyo (Tokyo Cheapo's events feed + each event's page), published
// as `tokyo-events` (ASC-35): family-friendly, in Tokyo, within EVENTS_MAX_KM of
// home. The feed is read every 6 h; pages and photos are cached in data/.
// TOKYO_EVENTS=off stops polling (the last panel stays).
const EVENT_PHOTOS = join(dirname(DATA), 'event-photos');
if (process.env.TOKYO_EVENTS !== 'off') {
  startTokyoEvents({
    cacheFile: join(dirname(DATA), 'tokyo-events.json'),
    photoDir: EVENT_PHOTOS,
    everyMs: 6 * 60 * 60_000,
    home: IKEJIRI,
    maxKm: Number(process.env.EVENTS_MAX_KM ?? MAX_KM),
    // The detail sheet shows it at most ~760 px wide; upright, JPEG 80, as photos.ts does.
    presize: (b) => sharp(b).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer(),
    publish: (data) => dispatch({ type: 'panel.set', name: 'tokyo-events', data, at: Date.now() }),
  });
}

// ---- http helpers ----------------------------------------------------------

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const WHO = /^[a-z][a-z0-9-]{0,31}$/;
const EVENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Shared checks for a payment body; returns an error string or null. */
function validPayment(b: { who?: unknown; amount?: unknown; note?: unknown; id?: unknown } | null): string | null {
  if (!b) return 'expected a JSON body';
  if (typeof b.who !== 'string' || !WHO.test(b.who)) return 'who must match ' + WHO;
  if (!isYen(b.amount) || b.amount === 0) return `amount must be a non-zero integer within ±${MAX_YEN}`;
  if (b.note !== undefined && (typeof b.note !== 'string' || b.note.length > 200)) return 'note must be a string of at most 200 characters';
  if (b.id !== undefined && (typeof b.id !== 'string' || !EVENT_ID.test(b.id))) return 'id must match ' + EVENT_ID;
  return null;
}

/** Replace the alarm sound settings with `{"sound": {...}}` (server/sound.ts). */
async function soundPut(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const b = (await body(req)) as { sound?: unknown } | null;
  const sound = parseSound(b?.sound);
  if (typeof sound === 'string') return json(res, 400, { error: sound });
  const changed = !!dispatch({ type: 'sound.set', sound });
  json(res, 200, { ok: true, changed, sound: state.sound });
}

/** Answer a meals change: 400 for a refused one, else store it (null changes nothing). */
function mealsResult(res: ServerResponse, r: MealsState | null | string, extra: Record<string, unknown> = {}): void {
  if (typeof r === 'string') return json(res, 400, { error: r });
  if (r) { dispatch({ type: 'meals.set', meals: r }); void cacheMealImages(); }
  json(res, 200, { ok: true, changed: !!r, ...extra });
}

// ---- meal pictures (server/meals.ts imagesWanted) ------------------------------
//
// Each picture hermes names is fetched once, shrunk to a board-sized JPEG and
// kept next to the state file; the board shows only its own copy. A URL that
// fails is not retried until the server restarts (hermes can give another).

const MEAL_IMAGES = join(dirname(DATA), 'meal-images');
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const imageTried = new Set<string>();

async function cacheMealImages(): Promise<void> {
  for (const url of imagesWanted(state.meals)) {
    if (imageTried.has(url)) continue;
    imageTried.add(url);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (kitchen board)' } });
      if (!r.ok || !/^image\//.test(r.headers.get('content-type') ?? '')) throw new Error(`HTTP ${r.status} ${r.headers.get('content-type')}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > IMAGE_MAX_BYTES) throw new Error(`too big (${buf.length} bytes)`);
      const out = await sharp(buf).rotate().resize(800, 600, { fit: 'cover' }).jpeg({ quality: 78 }).toBuffer();
      const file = `${createHash('sha1').update(url).digest('hex').slice(0, 16)}.jpg`;
      await mkdir(MEAL_IMAGES, { recursive: true });
      await writeFile(join(MEAL_IMAGES, file), out);
      const next = setImageFile(state.meals, url, file);
      if (next && typeof next !== 'string') dispatch({ type: 'meals.set', meals: next });
    } catch (e) {
      console.warn(`[meals] picture ${url}: ${(e as Error).message}`);
    }
  }
}

/**
 * The meal planner's routes, shared by hermes (/api/eva/meals…) and the board
 * (/api/meals…). `rest` is the path after the prefix. Suggestions and hermes'
 * library edits are hermes' alone, and so are the targets of anyone in Cadence
 * (copied by the poller, ASC-90); the board sets everyone else's. Nothing here records what was eaten: Cadence is the food
 * log. Returns false for a path that isn't a meals route.
 */
async function mealsRoute(rest: string, method: string, req: IncomingMessage, res: ServerResponse, from: 'eva' | 'board'): Promise<boolean> {
  const at = Date.now();
  const m = state.meals;
  const eva = from === 'eva';
  let p: RegExpMatchArray | null;

  // hermes' copy also says who is who in Cadence, so the poller can sync each person's goals (ASC-90).
  if (rest === '' && method === 'GET') { json(res, 200, { ...mealsView(m, tokyoDay(at), CADENCE_GOALS), ...(eva ? { cadence: Object.fromEntries(CADENCE_PEOPLE.map((p) => [p.who, p.userId])) } : {}) }); return true; }

  if ((p = rest.match(/^\/days\/([^/]+)\/([^/]+)$/)) && method === 'PUT') {
    const b = (await body(req)) as { items?: unknown } | null;
    const items = parseItems(b?.items, (id) => !!m.library[id]);
    if (typeof items === 'string') { json(res, 400, { error: items }); return true; }
    mealsResult(res, setSlot(m, p[1], p[2] as Slot, items));
    return true;
  }
  if ((p = rest.match(/^\/weeks\/([^/]+)$/)) && method === 'PUT') {
    const b = (await body(req)) as { days?: unknown } | null;
    if (!b?.days || typeof b.days !== 'object') { json(res, 400, { error: 'expected {"days": {...}}' }); return true; }
    mealsResult(res, replaceWeek(m, p[1], b.days as Record<string, DayPlan>));
    return true;
  }
  if (rest === '/copy' && method === 'POST') {
    const b = (await body(req)) as { from?: unknown; to?: unknown } | null;
    if (typeof b?.from !== 'string' || typeof b.to !== 'string') { json(res, 400, { error: 'expected {"from": monday, "to": monday}' }); return true; }
    // `previous` is what the week had, so the board's Undo can put it back.
    mealsResult(res, copyWeek(m, b.from, b.to), { previous: weekPlan(m, b.to) });
    return true;
  }
  // Goals: for someone in Cadence (CADENCE_PEOPLE) only hermes' poller writes the
  // board's copy (ASC-90); for anyone else the family sets them on the board.
  if ((p = rest.match(/^\/targets\/([^/]+)$/)) && (eva || !CADENCE_GOALS.includes(p[1]))) {
    if (method === 'PUT') {
      const t = parseTarget(await body(req));
      if (typeof t === 'string') { json(res, 400, { error: t }); return true; }
      mealsResult(res, setTarget(m, p[1], t));
      return true;
    }
    if (method === 'DELETE') { mealsResult(res, setTarget(m, p[1], null)); return true; }
  }
  // The family types a new meal on the board. Without nutrition, Eva estimates it.
  if (rest === '/library' && method === 'POST' && !eva) {
    const input = parseBoardMeal(await body(req));
    if (typeof input === 'string') { json(res, 400, { error: input }); return true; }
    const id = boardMealId(input.name, randomBytes(3).toString('hex'));
    mealsResult(res, boardMeal(m, id, input, at), { id });
    askHermesToEstimate(id);
    return true;
  }
  if ((p = rest.match(/^\/library\/([^/]+)\/restore$/)) && method === 'POST') {
    mealsResult(res, restoreMeal(m, decodeURIComponent(p[1]), at));
    return true;
  }
  if ((p = rest.match(/^\/library\/([^/]+)$/))) {
    const id = decodeURIComponent(p[1]);
    if (method === 'PUT' && eva) {
      const input = parseMeal(await body(req));
      if (typeof input === 'string') { json(res, 400, { error: input }); return true; }
      mealsResult(res, upsertMeal(m, id, input, at));
      return true;
    }
    if (method === 'PUT') {
      const b = (await body(req)) as { standard?: unknown; name?: unknown } | null;
      // The star alone, or an edit from the board's form.
      if (typeof b?.standard === 'boolean' && b.name === undefined) { mealsResult(res, setStandard(m, id, b.standard, at)); return true; }
      if (!m.library[id]) { json(res, 404, { error: 'no such meal' }); return true; }
      const input = parseBoardMeal(b);
      if (typeof input === 'string') { json(res, 400, { error: input }); return true; }
      mealsResult(res, boardMeal(m, id, input, at));
      askHermesToEstimate(id);
      return true;
    }
    if (method === 'DELETE') { mealsResult(res, archiveMeal(m, id, at)); return true; }
  }
  if (rest === '/settings' && method === 'PUT') {
    const st = parseSettings(await body(req));
    if (typeof st === 'string') { json(res, 400, { error: st }); return true; }
    mealsResult(res, setSettings(m, st));
    return true;
  }
  if (rest === '/suggest' && method === 'POST' && !eva) {
    const q = parseRequest(await body(req));
    if (typeof q === 'string') { json(res, 400, { error: q }); return true; }
    const r = requestSuggestion(m, q.week, at, q.redo ? { redo: true } : { start: q.start, asks: q.asks });
    mealsResult(res, r);
    if (r && typeof r === 'object') askHermesForWeek();
    return true;
  }
  // Working on Eva's draft (ASC-71): swaps and portions, pins, asking her about one meal.
  if ((p = rest.match(/^\/suggestion\/days\/([^/]+)\/([^/]+)$/)) && method === 'PUT') {
    const b = (await body(req)) as { items?: unknown } | null;
    mealsResult(res, setDraftSlot(m, p[1], p[2] as Slot, b?.items));
    return true;
  }
  if (rest === '/suggestion/pin' && method === 'POST') {
    const b = (await body(req)) as { key?: unknown; pinned?: unknown } | null;
    if (typeof b?.key !== 'string' || typeof b.pinned !== 'boolean') { json(res, 400, { error: 'expected {key, pinned}' }); return true; }
    mealsResult(res, setPin(m, b.key, b.pinned));
    return true;
  }
  if (rest === '/suggestion/ask' && (method === 'POST' || method === 'DELETE') && !eva) {
    const b = (await body(req)) as { key?: unknown; want?: unknown } | null;
    if (typeof b?.key !== 'string') { json(res, 400, { error: 'expected {key, want}' }); return true; }
    if (method === 'DELETE') { mealsResult(res, unaskCell(m, b.key)); return true; }
    const r = askCell(m, b.key, b.want, at);
    mealsResult(res, r);
    if (r && typeof r === 'object') askHermesForCell(b.key);
    return true;
  }
  if (rest === '/suggestion/cell' && method === 'PUT' && eva) {
    const b = (await body(req)) as { key?: unknown } | null;
    if (typeof b?.key !== 'string') { json(res, 400, { error: 'expected {key, mealId, meals?, alts?}' }); return true; }
    mealsResult(res, swapCell(m, b.key, b, at));
    return true;
  }
  if (rest === '/suggest' && method === 'DELETE' && !eva) { mealsResult(res, cancelRequest(m)); return true; }
  if (rest === '/suggestion') {
    if (method === 'PUT' && eva) {
      const s = parseSuggestion(await body(req), m);
      if (typeof s === 'string') { json(res, 400, { error: s }); return true; }
      mealsResult(res, suggest(m, s, at));
      return true;
    }
    if (method === 'DELETE') { mealsResult(res, dismissSuggestion(m)); return true; }
  }
  if (rest === '/suggestion/approve' && method === 'POST') { mealsResult(res, approveSuggestion(m, at)); return true; }
  if (rest === '/suggestion/unapprove' && method === 'POST' && !eva) { mealsResult(res, unapproveSuggestion(m, at)); return true; }
  return false;
}

async function body(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error('body too large');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

async function serveStatic(res: ServerResponse, path: string): Promise<void> {
  const rel = normalize(path === '/' ? '/index.html' : path);
  const file = join(WEB, rel);
  if (!file.startsWith(WEB)) return json(res, 404, { error: 'not found' });
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  } catch {
    // SPA fallback: unknown paths get the app, which routes itself.
    if (!extname(rel)) return serveStatic(res, '/');
    json(res, 404, { error: 'not found' });
  }
}

// ---- routes ----------------------------------------------------------------

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://x');
  const { pathname } = url;
  const method = req.method ?? 'GET';

  if (pathname === '/healthz') return json(res, 200, { ok: true, build: BUILD, version: state.version });

  // Enrollment: /?key=<BOARD_TOKEN> sets the cookie, then strips the key from the URL.
  const key = url.searchParams.get('key');
  if (key !== null && method === 'GET') {
    if (!keyMatches(key, BOARD_TOKEN)) return json(res, 403, { error: 'bad key' });
    res.writeHead(302, { 'set-cookie': enrollCookie(key), location: '/' });
    return void res.end();
  }

  // ---- Cadence reads the meal plan (its own read-only bearer token, ASC-90) ----
  if (pathname.startsWith('/api/cadence/')) {
    if (!isCadence(req, CADENCE_TOKEN)) return json(res, 401, { error: 'unauthorized' });
    if (pathname !== '/api/cadence/plan') return json(res, 404, { error: 'not found' });
    if (method !== 'GET') return json(res, 405, { error: 'method not allowed' });
    const day = url.searchParams.get('day') || tokyoDay(Date.now());
    if (!isPlanDay(day)) return json(res, 400, { error: 'day must be YYYY-MM-DD' });
    const userId = url.searchParams.get('user_id') || null;
    return json(res, 200, cadencePlan(state.meals, day, CADENCE_PEOPLE, userId,
      (meal) => (meal.imageFile ? `${PUBLIC_URL}/meal-images/${meal.imageFile}` : meal.image)));
  }

  // Meal pictures: the board's cached copies of recipe photos, named by a hash.
  // Public, so Cadence can show them beside the plan (ASC-90).
  const pic = pathname.match(/^\/meal-images\/([a-f0-9]{16}\.jpg)$/);
  if (pic && method === 'GET') {
    try {
      const buf = await readFile(join(MEAL_IMAGES, pic[1]));
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000, immutable' });
      return void res.end(buf);
    } catch { return json(res, 404, { error: 'not found' }); }
  }

  // ---- hermes writes (bearer token) ----
  if (pathname.startsWith('/api/eva/')) {
    if (!isHermes(req, HERMES_TOKEN)) return json(res, 401, { error: 'unauthorized' });
    const at = Date.now();

    if (pathname === '/api/eva/state' && method === 'GET') return json(res, 200, { ...view(state, at, CADENCE_GOALS), boardHealth: healthSummary(health, at) });

    // ASC-236: is the wall up, when was it last seen, and why did it drop out.
    if (pathname === '/api/eva/board-health' && method === 'GET') return json(res, 200, healthSummary(health, at));

    if (pathname === '/api/eva/chores' && method === 'PUT') {
      const b = await body(req);
      const chores = parseChores(b);
      if (typeof chores === 'string') return json(res, 400, { error: chores });
      dispatch({ type: 'chores.replace', chores, at });
      return json(res, 200, { ok: true, version: state.version });
    }

    if (pathname === '/api/eva/activity' && method === 'GET') {
      const after = Number(url.searchParams.get('after') ?? 0);
      if (!Number.isInteger(after) || after < 0) return json(res, 400, { error: 'after must be a non-negative integer' });
      return json(res, 200, activityAfter(state, after));
    }

    if (pathname === '/api/eva/balances' && method === 'GET') return json(res, 200, { balances: balances(state) });

    if (pathname === '/api/eva/payments' && method === 'POST') {
      const b = (await body(req)) as { who?: unknown; amount?: unknown; note?: unknown; id?: unknown } | null;
      const bad = validPayment(b);
      if (bad) return json(res, 400, { error: bad });
      const id = b!.id === undefined ? newId('ev') : (b!.id as string);
      const note = typeof b!.note === 'string' ? b!.note : null;
      const fresh = dispatch({ type: 'payment', eventId: id, who: b!.who as string, amount: b!.amount as number, source: 'eva', note, at });
      return json(res, 200, { ok: true, id, duplicate: !fresh });
    }

    // Plans (ASC-35): the family's add/remove requests for the calendar. The
    // eva-events skill reads them and reports what it did (server/plans.ts).
    if (pathname === '/api/eva/sound') {
      if (method === 'GET') return json(res, 200, { sound: state.sound });
      if (method === 'PUT') return soundPut(req, res);
    }
    if (pathname === '/api/eva/plans' && method === 'GET') return json(res, 200, { plans: planList(state.plans) });
    const plan = pathname.match(/^\/api\/eva\/plans\/([^/]+)$/);
    if (plan && method === 'PUT') {
      const id = decodeURIComponent(plan[1]);
      const report = parseReport(await body(req));
      if (typeof report === 'string') return json(res, 400, { error: report });
      const action = { type: 'plan.resolve' as const, id, report, at };
      const refused = planCheck(state, action);
      if (refused === 'missing') return json(res, 404, { error: 'no such plan' });
      if (refused === 'stale') return json(res, 409, { error: 'the family changed this plan since you read it; read the plans again', plan: state.plans[id] ?? null });
      const changed = dispatch(action);
      return json(res, 200, { ok: true, duplicate: !changed });
    }

    // Meals (ASC-69): the planner, read and changed by the eva-meals skill.
    if ((pathname === '/api/eva/meals' || pathname.startsWith('/api/eva/meals/')) && await mealsRoute(pathname.slice('/api/eva/meals'.length), method, req, res, 'eva')) return;

    const panel = pathname.match(/^\/api\/eva\/panels\/([^/]+)$/);
    if (panel) {
      const name = panel[1];
      if (!PANEL_NAME.test(name)) return json(res, 400, { error: 'panel name must match ' + PANEL_NAME });
      if (method === 'PUT') {
        const b = (await body(req)) as { data?: unknown } | null;
        if (!b || !('data' in b)) return json(res, 400, { error: 'expected {"data": ...}' });
        dispatch({ type: 'panel.set', name, data: b.data, at });
        return json(res, 200, { ok: true, version: state.version });
      }
      if (method === 'DELETE') {
        dispatch({ type: 'panel.clear', name });
        return json(res, 200, { ok: true, version: state.version });
      }
    }
    return json(res, 404, { error: 'not found' });
  }

  // ---- everything else is the board itself (enrolled cookie) ----
  if (!isBoard(req, BOARD_TOKEN)) {
    res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
    return void res.end('This board is not enrolled. Open /?key=<board token> once on this device.');
  }

  if (pathname === '/api/events' && method === 'GET') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    send(res, 'hello', { build: BUILD });
    send(res, 'state', view(state, Date.now(), CADENCE_GOALS));
    clients.add(res);
    // Logged both ways so a board that drops off can be traced (ASC-38).
    const ua = req.headers['user-agent'] ?? '-';
    const since = Date.now();
    console.log(`[sse] +1 (${clients.size} open) ${ua}`);
    req.on('close', () => {
      clients.delete(res);
      console.log(`[sse] -1 (${clients.size} open) after ${Math.round((Date.now() - since) / 1000)}s ${ua}`);
    });
    return;
  }

  // Heartbeats and lifecycle beacons from the page (ASC-236; sendBeacon, so the answer is never read).
  if (pathname === '/api/telemetry' && method === 'POST') {
    const bad = boardEvent(await body(req));
    if (bad) return json(res, 400, { error: bad });
    res.writeHead(204);
    return void res.end();
  }

  if (pathname === '/api/state' && method === 'GET') return json(res, 200, view(state, Date.now(), CADENCE_GOALS));

  if (pathname === '/api/photos' && method === 'GET') return json(res, 200, { photos: photos.list() });

  const photo = pathname.match(/^\/photos\/([^/]+)\.jpg$/);
  if (photo && method === 'GET') {
    const file = photos.file(photo[1]);
    if (!file) return json(res, 404, { error: 'no such photo' });
    try {
      const buf = await readFile(file);
      // Immutable: a photo id never changes content.
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400, immutable' });
      return void res.end(buf);
    } catch {
      return json(res, 404, { error: 'no such photo' });
    }
  }

  const eventPhoto = pathname.match(/^\/event-photos\/([^/]+)\.jpg$/);
  if (eventPhoto && method === 'GET') {
    if (!PHOTO_ID.test(eventPhoto[1])) return json(res, 404, { error: 'no such photo' });
    try {
      const buf = await readFile(join(EVENT_PHOTOS, `${eventPhoto[1]}.jpg`));
      // The URL carries ?v=<published>, so a re-shot photo gets a new URL.
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' });
      return void res.end(buf);
    } catch {
      return json(res, 404, { error: 'no such photo' });
    }
  }

  // Ask Eva to put a Tokyo event on the calendar, or take it off: {"want": "add", "day"} | {"want": "remove"}.
  const planReq = pathname.match(/^\/api\/plans\/([^/]+)$/);
  if (planReq && method === 'POST') {
    const id = decodeURIComponent(planReq[1]);
    const b = (await body(req)) as { want?: unknown; day?: unknown } | null;
    const at = Date.now();
    if (b?.want === 'remove') {
      if (!state.plans[id]) return json(res, 404, { error: 'no such plan' });
      dispatch({ type: 'plan.remove', id, at });
      return json(res, 200, { ok: true, plan: state.plans[id] ?? null });
    }
    if (b?.want !== 'add' || typeof b.day !== 'string') return json(res, 400, { error: 'expected {"want": "add", "day": "YYYY-MM-DD"} or {"want": "remove"}' });
    const events = state.panels['tokyo-events']?.data;
    const event = Array.isArray(events) ? (events as EventSnapshot[]).find((e) => e?.id === id) : undefined;
    if (!event) return json(res, 404, { error: 'no such event' });
    const action = { type: 'plan.add' as const, event, day: b.day, at };
    const refused = planCheck(state, action);
    if (refused) return json(res, 400, { error: refused });
    dispatch(action);
    return json(res, 200, { ok: true, plan: state.plans[id] });
  }

  // The alarms' sounds and levels, from the board's Sound sheet (ASC-124).
  if (pathname === '/api/sound' && method === 'PUT') return soundPut(req, res);

  // One event's alarms, from the month sheet (ASC-168): {key, date, warning, alarm}.
  if (pathname === '/api/alarms' && method === 'PUT') {
    const change = parseAlarm(await body(req));
    if (typeof change === 'string') return json(res, 400, { error: change });
    const changed = dispatch({ type: 'alarm.set', change });
    return json(res, 200, { ok: true, changed, alarms: state.alarms });
  }

  // Change an event, from the month sheet (ASC-168): {key, from, to}. Written to the calendar at once.
  if (pathname === '/api/edits' && method === 'POST') {
    const request = parseEdit(await body(req));
    if (typeof request === 'string') return json(res, 400, { error: request });
    const action = { type: 'edit.request' as const, request, at: Date.now() };
    const refused = editCheck(state, action);
    if (refused) return json(res, 400, { error: refused });
    const changed = dispatch(action);
    if (changed) writeCalendar(request.key);
    return json(res, 200, { ok: true, changed, edit: state.edits[request.key] ?? null });
  }

  // The meal planner from the wall (ASC-69): touch only.
  if (pathname.startsWith('/api/meals/') && await mealsRoute(pathname.slice('/api/meals'.length), method, req, res, 'board')) return;

  const chore = pathname.match(/^\/api\/chores\/([^/]+)$/);
  if (chore && method === 'PUT') {
    const id = decodeURIComponent(chore[1]);
    const b = (await body(req)) as { done?: unknown } | null;
    if (typeof b?.done !== 'boolean') return json(res, 400, { error: 'expected {"done": true|false}' });
    if (!state.chores.some((c) => c.id === id)) return json(res, 404, { error: 'no such chore' });
    // null (a repeated tap, a stale undo) is not an error: the board is already where it wanted.
    const seq = state.seq;
    dispatch({ type: 'chore.set', id, done: b.done, at: Date.now(), eventId: newId('ev') });
    if (reactor && state.seq > seq) reactor.onEvent(state.log[state.log.length - 1]);
    return json(res, 200, { ok: true, version: state.version });
  }

  const pay = pathname.match(/^\/api\/pay\/([^/]+)$/);
  if (pay && method === 'POST') {
    const who = decodeURIComponent(pay[1]);
    const b = (await body(req)) as { amount?: unknown } | null;
    const bad = validPayment({ who, amount: b?.amount });
    if (bad) return json(res, 400, { error: bad });
    if ((b!.amount as number) <= 0) return json(res, 400, { error: 'amount must be positive' });
    // Mark paid pays exactly what is owed. A double tap's second request, or a
    // balance that changed under the button, gets 409 and the current figure.
    const conflict = boardPayConflict(state, who, b!.amount as number);
    if (conflict) return json(res, 409, { error: conflict, owed: balances(state)[who]?.owed ?? 0 });
    const id = newId('ev');
    dispatch({ type: 'payment', eventId: id, who, amount: b!.amount as number, source: 'board', note: null, at: Date.now() });
    return json(res, 200, { ok: true, id });
  }

  const cancel = pathname.match(/^\/api\/cancel\/([^/]+)$/);
  if (cancel && method === 'POST') {
    const cancels = decodeURIComponent(cancel[1]);
    if (!dispatch({ type: 'cancel', eventId: newId('ev'), cancels, at: Date.now() })) return json(res, 404, { error: 'no such payment to cancel' });
    return json(res, 200, { ok: true });
  }

  if (pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
  if (method !== 'GET') return json(res, 405, { error: 'method not allowed' });
  return serveStatic(res, pathname);
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    const bad = e instanceof SyntaxError || (e instanceof Error && e.message === 'body too large');
    if (!res.headersSent) json(res, bad ? 400 : 500, { error: bad ? e.message : 'internal error' });
    if (!bad) console.error('[http]', e);
  });
});

server.listen(PORT, () => {
  console.log(`[wallboard] listening on :${PORT} (build ${BUILD})`);
  if (!BOARD_TOKEN) console.warn('[wallboard] BOARD_TOKEN unset — board is open (dev only)');
  if (!HERMES_TOKEN) console.warn('[wallboard] HERMES_TOKEN unset — push API is open (dev only)');
  if (!CADENCE_TOKEN) console.warn('[wallboard] CADENCE_TOKEN unset — the Cadence plan endpoint is open (dev only)');
  console.log(`[wallboard] Cadence people: ${CADENCE_PEOPLE.map((p) => p.who).join(', ') || 'none (CADENCE_PEOPLE unset)'}`);
  console.log(`[wallboard] chore reactions ${reactor ? 'on' : 'off'}`);
  void cacheMealImages();
});

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, async () => {
    for (const c of clients) c.end();
    server.close();
    await saving;
    await logging;
    process.exit(0);
  });
}
