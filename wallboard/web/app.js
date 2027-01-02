// The wallboard. Three views (ambient / active / night) on one fixed 1920×1080
// stage, one SSE stream carrying the server's state, and dummy content filling
// whatever Eva hasn't pushed yet.
//
// Test hooks (query string, combinable):
//   ?mode=ambient|active|night   pin the resting view instead of following the clock
//   ?time=21:45                  pretend it's this time (the clock still ticks)
//   ?at=2026-12-24T23:40         pretend it's this date and time (the Santa tracker, a holiday,
//                                New Year: ?at=2026-12-31T23:58 for the last minute and the party)
//   ?debug=1                     show Silk's viewport size — DESIGN.md asks to confirm it
//   ?eva=new                     replay Eva's new-message arrival a moment after load
//                                (with the dummy message if nothing was pushed)
//   ?sound=off                   no event alarms or hanamaru jingle; ?sound=warning|alarm plays that
//                                cue, with its banner or card, on every tap (to hear it on the Echo's speaker)
//   ?week=1                      show the Sunday "This week" card on any day (ASC-36);
//                                ?week=demo with sample numbers instead of the board's

import { isStale, retryDelay, shouldReload } from './link.js';
import { BEAT_MS, countLoad, lifecycleKind, newSession, readLast, report, writeLast } from './telemetry.js';
import { icon, glyph, star, weatherIcon } from './icons.js';
import { BITS, BALLOONS, FLAKES, RAIN, UP, SNOW, FLAKE_SVG, TILE_ICONS } from './celebrate.js';
import { ORDER, person } from './household.js';
import { dummy, dummyMonth } from './dummy.js';
import { monthSheet } from './monthview.js';
import { monthRange, stepMonth, stepWeek } from './month.js';
import { EvaSpot, evaMessage, evaSig } from './eva.js';
import { comingUp, shownAt } from './comingup.js';
import { BIG, badgeUrl, garlandSvg, heroHtml, holidayOn, motifSvg } from './holiday.js';
import { santaAt, words as santaWords } from './santa.js';
import { nightHtml, sceneHtml, tileHtml as santaTile, tossGift, updateScene } from './santaview.js';
import { newYearAt, renderCue, secondsLeft, words as nyWords } from './newyear.js';
import { fortuneCol, ring as nyRing, sceneHtml as nySceneHtml, sceneKey as nySceneKey, tileHtml as nyTile, updateScene as nyUpdate } from './newyearview.js';
import { WX_BACK_MS, nextWxFace, wxFace } from './wxface.js';
import { WARN_MIN, wav, cueFor } from './chime.js';
import { alarmOf, draftOf, editBody, isDefaultAlarm, shiftDay, shiftEnd, shiftStart, withEdits, withEditsOn, TIME_STEP } from './alarms.js';
import { ALARM_SHOW_MS, WARNING_SHOW_MS, alertHtml, alertText } from './eventalert.js';
import { HANAMARU_MS, hanamaruHtml, isHanamaru, renderJingle } from './hanamaru.js';
import { LEVEL_STEP, renderAlarm, resolve as resolveSound, stageOf, typeOf, withChange } from './sounds.js';
import { soundSheet } from './soundview.js';
import { LEVEL_WORDS, hanamaruState, markCheered, metaLine, percent, rangeLabel, showWeek, toCheer } from './week.js';
import { formBody, formFor, mealsSheet, planPerson, todayCard } from './mealview.js';
import { draftCard, togetherWho } from './plannerview.js';
import { ADULTS, cellAt, dinnerTonight, plannerWeek, plannerWeeks, replaceItem, reviewRows, rowCells, rowItem, stepPortion, stepSnack, swapInRow, takeOffRow, toggleJoin, weekRows } from './planner.js';
import { SLOT_LABEL, DEFAULT_TARGET, cadenceGoal, stepTarget, addDays, addItem, defaultWho, dropEater, shareWith, mondayOf, removeItem, slotItems, toggleWho, weekDays, weekName, dayShort, mealOf } from './meals.js';
import { cardEvents, cardMeta, chipLabel, dateLine, dayChoices, defaultDay, hoursLine, page as eventPage, placeLine, planState, priceLine } from './events.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);

const IDLE_MS = 60_000;          // active → resting view after a minute untouched
const TOAST_MS = 8_000;          // undo window
const LEAVE_WINDOW_MIN = 45;     // the leave-by card only exists inside this window
const BED_WINDOW_MIN = 30;       // …and the bedtime one inside this (DESIGN.md "Routine")
const PHOTO_MS = 4 * 60_000;     // memory crossfade, 3–5 min in the design
const NIGHT_MOVE_MS = 10 * 60_000;

// ---- time ------------------------------------------------------------------

const offset = (() => {
  const at = Date.parse(q.get('at') ?? '');        // no zone in it: the board's local time
  if (Number.isFinite(at)) return at - Date.now();
  const m = /^(\d{1,2}):(\d{2})$/.exec(q.get('time') ?? '');
  if (!m) return 0;
  const want = new Date();
  want.setHours(+m[1], +m[2], 0, 0);
  return want.getTime() - Date.now();
})();
const now = () => new Date(Date.now() + offset);
const minutesOfDay = (d) => d.getHours() * 60 + d.getMinutes();
/** The board's local date, "2026-11-18". */
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "7:55" / "18:30" → minutes since midnight. */
function parseHM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? ''));
  return m ? +m[1] * 60 + +m[2] : null;
}
const fmtHM = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Night view 22:00–06:00; the day theme starts as night ends.
const NIGHT_START = 22 * 60;
const NIGHT_END = 6 * 60;
function isNight(d) {
  const m = minutesOfDay(d);
  return m >= NIGHT_START || m < NIGHT_END;
}

// Themes by time of day (DESIGN.md): Morning paper 06:00–21:00, Haven Night
// (dark) until 22:00, then the night view. ?theme=day|evening pins it.
function themeFor(d) {
  const pinned = q.get('theme');
  if (pinned === 'day' || pinned === 'evening') return pinned;
  const m = minutesOfDay(d);
  return m >= NIGHT_END && m < 21 * 60 ? 'day' : 'evening';
}

let themeTimer = null;
function applyTheme(animate) {
  const st = $('stage');
  const next = themeFor(now());
  if (st.dataset.theme === next) return;
  if (animate) {
    // Crossfade colours only while switching; see .stage.theming in styles.css.
    clearTimeout(themeTimer);
    st.classList.add('theming');
    themeTimer = setTimeout(() => st.classList.remove('theming'), 1600);
  }
  st.dataset.theme = next;
}

// The big holidays' own day (ASC-40, CLAUDE.md "Holidays"): a garland across
// the top of the photo and a badge + ring on Eva's bubble. ?holiday=<kind>
// previews one on any day.
function applyHoliday() {
  const st = $('stage');
  const d = now();
  const pinned = q.get('holiday');
  const kind = BIG.includes(pinned) ? pinned : holidayOn(d.getFullYear(), d.getMonth() + 1, d.getDate());
  if ((st.dataset.holiday ?? null) === kind) return;
  if (kind) {
    st.dataset.holiday = kind;
    st.style.setProperty('--holiday-badge', badgeUrl(kind));
  } else {
    delete st.dataset.holiday;
    st.style.removeProperty('--holiday-badge');
  }
  $('amb-deco').innerHTML = kind ? garlandSvg(kind) : '';
}

// ---- state -------------------------------------------------------------------

let server = null;               // BoardState from the server
const pending = new Map();       // chore id → done, sent but not yet confirmed
const DUMMY = dummy();

// What only this browser needs to remember across a reload (which week it has
// already cheered). Pay is the server's. A `bath` key left by the old bath
// order (ASC-34, removed in ASC-48) is dropped on load.
let local = loadLocal();
function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem('wallboard.local') ?? 'null');
    if (s && typeof s === 'object') { const { bath, ...rest } = s; return rest; }
  } catch {}
  return {};
}
function saveLocal() {
  try { localStorage.setItem('wallboard.local', JSON.stringify(local)); } catch {}
}

/** A panel Eva pushed wins; otherwise the dummy. Pushed-but-empty stays empty. */
function content(key) {
  const p = server?.panels?.[key];
  return p ? p.data : DUMMY[key];
}

/**
 * Countdowns, nearest first: what Eva pushed plus the server's defaults (the
 * nearest birthday, major holiday and school event, server/occasions.ts),
 * merged in web/comingup.js. The dummy ones only when the server has neither.
 */
function countdowns() {
  const pushed = server?.panels?.countdowns ? server.panels.countdowns.data ?? [] : null;
  const defaults = server?.panels?.occasions ? server.panels.occasions.data ?? [] : null;
  const d = now();
  const today = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return comingUp(pushed ?? (defaults ? null : DUMMY.countdowns), defaults, today);
}

// The calm tile rotates through them (ASC-25): one every ROTATE_MS, crossfading
// in place. It holds still mid-celebration and while the calm strip is hidden,
// and a re-render in between keeps showing the same one.
const ROTATE_MS = 20_000;
const FADE_MS = 400;          // matches .sd-count > * in styles.css
let rotStep = 0;
let rotFresh = false;         // the next strip render fades the tile's content in
const shownCountdown = () => shownAt(countdowns(), rotStep);

function rotate() {
  if (Date.now() < partyUntil || view !== 'ambient' || countdowns().length < 2 || santaNow() || nyNow()) return;
  const tile = document.querySelector('#amb-strip .sd-count');
  const swap = () => {
    if (Date.now() < partyUntil) return;           // tapped mid-fade: the party has the tile now
    rotStep += 1;
    rotFresh = !reduceMotion();
    $('amb-strip').innerHTML = strip().join('');
  };
  if (!tile || reduceMotion()) return swap();
  tile.classList.add('is-out');
  setTimeout(swap, FADE_MS);
}

function chores() {
  return (server?.chores ?? []).map((c) => (pending.has(c.id) ? { ...c, done: pending.get(c.id) } : c));
}

/** People with chores, household order first, then anyone the board doesn't know. */
function choreGroups() {
  const list = chores();
  const ids = [...new Set(list.map((c) => c.who ?? 'anyone'))];
  ids.sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
  return ids.map((id) => {
    const items = list.filter((c) => (c.who ?? 'anyone') === id);
    const n = items.filter((c) => c.done).length;
    return { id, p: person(id), items, n, all: items.length > 0 && n === items.length };
  });
}

// ---- views -------------------------------------------------------------------

let view = null;
let idleTimer = null;

const resting = () => {
  const m = q.get('mode');
  if (m === 'ambient' || m === 'night' || m === 'active') return m;
  return isNight(now()) ? 'night' : 'ambient';
};

function show(next, { dim = false } = {}) {
  view = next;
  for (const v of ['ambient', 'active', 'night']) $(v).classList.toggle('on', v === next);
  $('active').classList.toggle('dimmed', next === 'active' && dim);
  if (next !== 'active') { hideToast(); sheet = null; }
  renderAll();
  armIdle();
}

function armIdle() {
  clearTimeout(idleTimer);
  if (view === 'active' && resting() !== 'active') idleTimer = setTimeout(() => show(resting()), IDLE_MS);
}

// ---- render: shared bits -------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function avatar(id, size, font) {
  const p = person(id);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${p.bg};color:${p.fg};font-size:${font}px">${esc(p.ini)}</span>`;
}

/** Minutes until the leave-by time, or null when outside its window. */
function leaveMinutes() {
  const lb = content('leave-by');
  const at = parseHM(lb?.at);
  if (at == null) return null;
  const mins = at - minutesOfDay(now());
  return mins > 0 && mins <= LEAVE_WINDOW_MIN ? mins : null;
}

/**
 * The one countdown card, if a window is open: the school run (45 min before)
 * or bedtime (30 min before). They never overlap — one is morning, one evening.
 */
function countdown() {
  const m = leaveMinutes();
  if (m != null) return { item: content('leave-by'), mins: m, icon: 'leave', verb: 'out the door by' };
  const bt = content('bedtime');
  const at = parseHM(bt?.at);
  if (at == null) return null;
  const mins = at - minutesOfDay(now());
  return mins > 0 && mins <= BED_WINDOW_MIN ? { item: bt, mins, icon: 'moon', verb: 'in bed by' } : null;
}

/** Sort key: all-day events (from the calendar) before anything timed. */
const startOf = (e) => (e.allDay ? -1 : parseHM(e.start ?? e.at));
const timeLabel = (e) => (e.allDay ? 'All day' : fmtMin(parseHM(e.start ?? e.at)));
const fmtMin = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

function schedule() {
  const items = [...(content('schedule') ?? [])];
  const lb = content('leave-by');
  if (lb?.at) items.push({ at: lb.at, title: lb.label, who: lb.who, leave: true });
  return items.filter((e) => startOf(e) != null).sort((a, b) => startOf(a) - startOf(b));
}

function owedYen(id) { return server?.balances?.[id]?.owed ?? 0; }
const yen = (n) => `¥${n.toLocaleString('en-US')}`;
/** "Mon 14 Nov", the Tokyo date of a timestamp, built by hand so locale order can't change it. */
function paidDate(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo', weekday: 'short', day: 'numeric', month: 'short',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}`;
}
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

// ---- render: ambient -----------------------------------------------------------

function renderAmbient() {
  fitRightColumn();
  cheerWeek();

  // Mid-celebration, leave the strip alone: a re-render would restart the burst.
  if (Date.now() >= partyUntil) $('amb-strip').innerHTML = strip().join('');
}

// ---- calm right column (CLAUDE.md "Calm view: right column changes through the day")
//
// Who has what today, so the family can prepare: a "Next up" card when
// something starts within the hour, then a per-person "Today" card; after
// dinner (everything done, or 18:30) "Tomorrow". Never more than two cards. Reference:
// design/DayFlow.dc.html. Everything here sits on a card, never on the photo.

const SOON_MIN = 60;                    // "Next up" appears this long before an event
const EVENING_SWITCH = 18 * 60 + 30;    // Today → Tonight + Tomorrow, at the latest
const PILL_MAX = 3;                     // more than this per person: next 2 + "+N more"

/**
 * A schedule entry, normalised: start/end in minutes (end defaults to start +
 * 60 for the done state), arrays never missing. Accepts the older `at` too.
 */
function normEvent(e, i) {
  const start = e?.allDay ? null : parseHM(e?.start ?? e?.at);
  const end = parseHM(e?.end) ?? (start == null ? null : start + 60);
  return {
    ...e, id: e?.id ?? `e${i}`, start, end,
    who: Array.isArray(e?.who) ? e.who : [],
    bring: Array.isArray(e?.bring) ? e.bring : [],
    icon: e?.icon ?? 'calendar',
  };
}

/** `schedule` / `tomorrow` as events, or null when it isn't a list (absent, or the old shape). */
function events(key) {
  let list = content(key);
  // The family's edits from the month sheet show at once (ASC-168), real calendar days only.
  if (server?.panels?.[key] && server.edits?.length) list = withEditsOn(list, server.edits, key === 'tomorrow' ? addDays(todayKey(), 1) : todayKey());
  return Array.isArray(list) ? list.map(normEvent).filter((e) => e.allDay || e.start != null) : null;
}

// Bedtime is routine, not "who has what": it gets its own countdown and a
// place in Tonight, but no pill on the girls' rows.
const isBedtime = (e) => e.id === 'bedtime' || e.title === 'Bedtime';
const todayEvents = () => (events('schedule') ?? []).filter((e) => !isBedtime(e));

/** Rain in the forecast between now and `endMin`. */
function rainBefore(endMin) {
  const t = minutesOfDay(now());
  return (content('weather')?.hourly ?? []).some((h) => {
    const m = parseHM(h.time);
    return m != null && m > t - 60 && m < endMin && (h.cond === 'rain' || h.cond === 'storm');
  });
}

const sameLabel = (a, b) => String(a.label).toLowerCase() === String(b.label).toLowerCase();
function unionBring(lists) {
  const out = [];
  for (const b of lists.flat()) if (b?.label && !out.some((x) => sameLabel(x, b))) out.push(b);
  return out;
}

/**
 * Every timed thing today that can have a Next-up card and an alarm: the school
 * run, bedtime and each timed calendar event, each with its card's window and
 * the panel it comes from (`source`, so dummy content never rings).
 */
function timedItems() {
  const c = [];
  const lb = content('leave-by');
  const ls = parseHM(lb?.at);
  if (ls != null) {
    c.push({ id: 'leave', akey: `leave@${todayKey()}`, source: 'leave-by', window: LEAVE_WINDOW_MIN, start: ls, end: 24 * 60, who: lb.who ?? [], icon: 'bag', label: lb.label ?? 'Leave for school', title: `by ${lb.at}`, bring: lb.bring ?? [] });
  }
  const bt = content('bedtime');
  const bs = parseHM(bt?.at);
  if (bs != null) {
    c.push({ id: 'bedtime', akey: `bedtime@${todayKey()}`, source: 'bedtime', window: BED_WINDOW_MIN, start: bs, end: bs, who: bt.who ?? [], icon: 'moon', label: bt.label ?? 'Bedtime', title: `by ${bt.at}`, bring: [] });
  }
  for (const e of todayEvents()) if (!e.allDay && e.start != null) c.push({ ...e, akey: e.key ?? e.id, source: 'schedule', window: SOON_MIN, label: 'Next up' });
  // Each one's own alarms (ASC-168): the warning's lead (null: none) and whether the alarm rings.
  return c.map((e) => { const a = alarmOf(server?.alarms, e.akey); return { ...e, warn: a.warning, alarm: a.alarm }; });
}

/**
 * The soonest thing starting within its window, or null: an event within the
 * hour, the school run inside its 45 min, bedtime inside its 30. Events that
 * start at the same minute share the card (Swim + Nozomi's pickup), so its
 * avatars and bring list are the union. Always counted down to a real start
 * time, never relative to page load.
 */
function nextUp() {
  const t = minutesOfDay(now());
  const c = timedItems().filter((e) => e.start - t > 0 && e.start - t <= e.window);
  if (!c.length) return null;
  c.sort((a, b) => a.start - b.start);
  const group = c.filter((e) => e.start === c[0].start);
  const who = ORDER.filter((id) => group.some((e) => e.who.includes(id)));
  for (const e of group) for (const id of e.who) if (!who.includes(id)) who.push(id);
  const bring = unionBring(group.map((e) => e.bring));
  // The girls are out until evening, so any rain later today means an umbrella now.
  if (rainBefore(Math.max(...group.map((e) => e.end))) && !bring.some((b) => b.icon === 'umbrella')) bring.push({ icon: 'umbrella', label: 'Umbrella' });
  return { ...group[0], who, bring, mins: c[0].start - t, ids: new Set(group.map((e) => e.id)) };
}

/** Today is over: every timed item done, or 18:30, whichever is first. */
function dayOver() {
  const t = minutesOfDay(now());
  if (t >= EVENING_SWITCH) return true;
  const timed = todayEvents().filter((e) => !e.allDay);
  return timed.length > 0 && timed.every((e) => e.end <= t);
}

const rcHead = (ic, label, extra = '') =>
  `<div class="rc-eyebrow">${icon(ic, 30, ic === 'clock' || ic === 'moon' ? 1.75 : 1.9)}<span>${esc(label)}</span>${extra}</div>`;

/**
 * Weather, the right column's first card (CLAUDE.md "Weather: top-right card"):
 * condition in a tinted circle, the temperature now, today's high ↑ and low ↓,
 * and one line of what's coming. Never trimmed by the space budget.
 *
 * Tapping it (ASC-27) rotates the card's face — now → hourly → daily → now —
 * instead of opening the active view, and a rotated card goes back to now after
 * WX_BACK_MS. Every face is the same 128 px card, so the space budget is unchanged.
 */
let wxShown = 'now';
let wxTimer = null;
let wxFresh = false;

const wxArrow = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const WX_UP = 'M12 19V5M6 11l6-6 6 6';
const WX_DOWN = 'M12 5v14M6 13l6 6 6-6';

function weatherCard() {
  const w = content('weather');
  if (!w?.now) return '';
  const face = wxFace(wxShown, w);
  const cls = `rc-wx rc-wx-${face}${wxFresh ? ' is-in' : ''}`;
  const open = (said) => `<div class="${cls}" data-action="weather" role="button" aria-label="${esc(`${said}. Tap for ${{ now: 'the next hours', hourly: 'the next days', daily: 'now' }[face]}.`)}">`;
  // One cell per slot: label, condition icon in its tint, then the numbers.
  const cell = (label, cond, nums) => {
    const [ic, fg] = weatherIcon(cond);
    return `<div class="rc-wx-slot"><span class="rc-wx-when">${esc(label)}</span><span class="rc-wx-ic" style="color:${fg}">${icon(ic, 44, 1.9)}</span>${nums}</div>`;
  };

  if (face === 'hourly') {
    const said = w.hourly.map((h) => `${h.time} ${h.temp}°`).join(', ');
    return `${open(`Next hours: ${said}`)}${w.hourly.map((h) =>
      cell(h.time, h.cond, `<span class="rc-wx-deg">${esc(h.temp)}°</span>`)).join('')}</div>`;
  }
  if (face === 'daily') {
    const said = w.daily.map((d) => `${d.day} high ${d.high}° low ${d.low}°`).join(', ');
    return `${open(`Next days: ${said}`)}${w.daily.map((d) =>
      cell(d.day, d.cond, `<span class="rc-wx-hilo"><b>${esc(d.high)}°</b><span>${esc(d.low)}°</span></span>`)).join('')}</div>`;
  }

  const [ic, fg, bg] = weatherIcon(w.now.cond);
  const hl = [
    w.high != null ? `<span class="rc-wx-up">${wxArrow(WX_UP)}<b>${esc(w.high)}°</b></span>` : '',
    w.low != null ? `<span class="rc-wx-down">${wxArrow(WX_DOWN)}<b>${esc(w.low)}°</b></span>` : '',
  ].join('');
  // `summary` is the panel's older one-liner ("High 19° · rain from 18:00").
  const ahead = w.ahead ?? w.summary ?? '';
  const said = [w.now.label, `${w.now.temp}°`, w.high != null && `high ${w.high}°`, w.low != null && `low ${w.low}°`].filter(Boolean).join(', ');
  return `${open(`${said}. ${ahead}`)}
    <span class="rc-wx-disc" style="background:${bg};color:${fg}">${icon(ic, 64, 1.9)}</span>
    <span class="rc-wx-temp">${esc(w.now.temp)}°</span>
    <div class="rc-wx-text">${hl ? `<div class="rc-wx-hl">${hl}</div>` : ''}<span class="rc-wx-ahead">${esc(ahead)}</span></div></div>`;
}

/** A tap on the weather card: the next face, and back to now after a while. */
function rotateWeather() {
  clearTimeout(wxTimer);
  showWeather(nextWxFace(wxShown, content('weather')));
  if (wxShown !== 'now') wxTimer = setTimeout(() => showWeather('now'), WX_BACK_MS);
}

/** Switch the card's face, fading the new one in (only this render, not every repaint). */
function showWeather(face) {
  wxShown = face;
  if (view !== 'ambient') return;
  wxFresh = true;
  fitRightColumn();
  wxFresh = false;
}

const bringPills = (list) => list.map((b) => `<span class="rc-bp">${icon(b.icon ?? 'bag', 26, 1.9)}${esc(b.label)}</span>`).join('');

function pill(e, state) {
  const time = e.allDay ? '' : `<span class="t">${esc(fmtMin(e.start))}</span>`;
  const tick = state === 'done' ? icon('check', 22, 3) : '';
  const said = { done: 'done', next: 'next', up: 'later' }[state];
  return `<span class="rc-pill ${state}" role="img" aria-label="${esc(`${e.allDay ? 'All day' : fmtMin(e.start)} ${e.title}: ${said}`)}">${icon(e.icon, 28, 1.9)}${time}<span class="w">${esc(e.title)}</span>${tick}</span>`;
}

/**
 * One row's pills. `t` is null for a day that hasn't started (tomorrow). More
 * than `cap` items: the next two plus a "+N more" pill.
 */
function pills(items, t, nextIds, cap) {
  const sorted = [...items].sort((a, b) => (a.allDay ? -1 : a.start) - (b.allDay ? -1 : b.start));
  const done = (e) => t != null && !e.allDay && e.end <= t;
  const isNext = (e) => [...e.ids].some((id) => nextIds.has(id));
  // Their next item within the hour lights up even when the card shows something else.
  const soon = t == null ? null : sorted.find((e) => !e.allDay && e.start > t && e.start - t <= SOON_MIN);
  let list = sorted.map((e) => ({ e, s: done(e) ? 'done' : isNext(e) || e === soon ? 'next' : 'up' }));
  let more = 0;
  if (list.length > cap) {
    const left = list.filter((x) => x.s !== 'done');
    const shown = (left.length ? left : list.slice(-2)).slice(0, 2);
    more = list.length - shown.length;
    list = shown;
  }
  return list.map((x) => pill(x.e, x.s)).join('') + (more ? morePill(more) : '');
}

const morePill = (n) => `<span class="rc-pill up more"><span class="w">+${n} more</span></span>`;

/**
 * The same thing (title + time) for several people is one event shared by all
 * of them — the girls' 7:55 School is one row, not two.
 */
function mergeShared(list) {
  const out = [];
  for (const e of list) {
    const twin = out.find((x) => x.title === e.title && x.start === e.start && !!x.allDay === !!e.allDay);
    if (twin) {
      twin.who = [...new Set([...twin.who, ...e.who])];
      twin.bring = unionBring([twin.bring, e.bring]);
      twin.ids.add(e.id);
    } else out.push({ ...e, ids: new Set([e.id]) });
  }
  return out;
}

/**
 * Rows of a list card: one per group of people sharing items, in household
 * order (a shared row before its first person's own), people with nothing left
 * out, anything for no one we know last.
 */
function rowsOf(list) {
  const rows = new Map();
  for (const e of mergeShared(list)) {
    const who = ORDER.filter((id) => e.who.includes(id));
    const key = who.join('+');
    if (!rows.has(key)) rows.set(key, { who, items: [] });
    rows.get(key).items.push(e);
  }
  const rank = (r) => (r.who.length ? ORDER.indexOf(r.who[0]) * 10 - r.who.length : 1e3);
  return [...rows.values()].sort((a, b) => rank(a) - rank(b));
}

/**
 * A list card's rows at compaction `level` (CLAUDE.md "Space budget"): 0 is
 * the full card; 1 caps every row at 2 pills; each level after drops one more
 * row from the bottom behind a "+N more" row. `last` says nothing is left to drop.
 */
function listRows(list, t, nextIds, level) {
  const rows = rowsOf(list);
  if (!rows.length) return { html: '<span class="rc-free">Nothing scheduled</span>', last: true };
  const cap = level === 0 ? PILL_MAX : 2;
  const drop = Math.min(Math.max(level - 1, 0), rows.length);
  const kept = rows.slice(0, rows.length - drop);
  const hidden = rows.slice(kept.length).reduce((n, r) => n + r.items.length, 0);
  const shared = rows.some((r) => r.who.length > 1);
  const face = (r) => {
    const avs = r.who.length
      ? r.who.map((id, i) => `<span class="rc-ov"${i ? ' style="margin-left:-14px"' : ''}>${avatar(id, 48, 20)}</span>`).join('')
      : `<span class="avatar rc-home" aria-label="Everyone">${icon('home', 30, 1.9)}</span>`;
    return shared ? `<span class="rc-slot">${avs}</span>` : avs;
  };
  const html = kept.map((r) => `<div class="rc-row">${face(r)}<div class="rc-pills">${pills(r.items, t, nextIds, cap)}</div></div>`).join('')
    + (hidden ? `<div class="rc-row"><div class="rc-pills">${morePill(hidden)}</div></div>` : '');
  return { html, last: drop === rows.length };
}

/**
 * The calm right column at compaction `level`. At most two cards: Next up (if
 * any) and one list — Today, or Tomorrow after the switch. Returns the html and
 * whether this is the most compact it gets.
 */
function rightColumn(level = 0) {
  const t = minutesOfDay(now());
  const up = nextUp();
  const nextIds = up?.ids ?? new Set();
  const evening = dayOver();
  const out = [weatherCard()];
  if (up) {
    const avs = up.who.length ? `<span class="rc-avs">${up.who.map((id) => avatar(id, 44, 16)).join('')}</span>` : '';
    out.push(`<div class="rc-card rc-next${up.warn != null && up.mins <= up.warn ? ' is-soon' : ''}">${rcHead(up.icon, up.label, avs)}
      <div class="rc-count"><span class="big">${up.mins}</span><span class="unit">min</span><span class="what">${esc(up.title)}</span></div>
      ${up.bring.length ? `<div class="rc-bring"><span class="rc-k">Bring</span>${bringPills(up.bring)}</div>` : ''}</div>`);
  }
  // Sunday (ASC-36): the week in review takes the list card's place all day.
  // Today's and tomorrow's rows are still one tap away in the active view.
  const wk = weekCard('rc-card');
  if (wk) {
    out.push(wk);
    return { html: out.join(''), last: true };
  }
  if (!evening) {
    const rows = listRows(todayEvents(), t, nextIds, level);
    out.push(`<div class="rc-card" data-action="month" role="button" aria-label="Today. Tap for the month.">${rcHead('clock', 'Today')}${rows.html}${dinnerRow(false)}</div>`);
    return { html: out.join(''), last: rows.last };
  }
  // After dinner: tomorrow, and what to pack for it tonight.
  const tm = events('tomorrow');
  if (!tm) return { html: out.join(''), last: true };
  const pack = unionBring(tm.map((e) => e.bring));
  const rows = listRows(tm, null, new Set(), level);
  // Tonight's dinner rides at the top of Tomorrow until 20:00 (ASC-71).
  const dinner = t < 20 * 60 ? dinnerRow(true) : '';
  out.push(`<div class="rc-card">${dinner}${rcHead('clock', `Tomorrow · ${WEEKDAYS[(now().getDay() + 1) % 7]}`)}${rows.html}
    ${pack.length ? `<div class="rc-bring rc-pack"><span class="rc-k">Pack tonight</span>${bringPills(pack)}</div>` : ''}</div>`);
  return { html: out.join(''), last: rows.last };
}

/**
 * "Dinner tonight" (ASC-71, design/MealPlannerCalm.dc.html): the dish and its
 * picture, nothing else (tracking stays in the active view). Nothing planned: no row.
 */
function dinnerRow(top) {
  const d = dinnerTonight(server?.meals, todayKey());
  if (!d) return '';
  const pic = d.imageFile ? `<img src="/meal-images/${esc(d.imageFile)}" alt="">` : icon('plate', 30, 1.6);
  return `<div class="rc-dinner${top ? ' top' : ''}"><span class="rc-dph">${pic}</span>
    <span class="rc-dt"><span class="eyebrow">${icon('dinner', 22, 1.9)}Dinner tonight</span><span class="rc-dn">${esc(d.name)}</span></span></div>`;
}

/**
 * Render the right column, compacting until it fits above the strip. The
 * column clips (overflow: hidden) as a backstop, so it can never overlap.
 */
function fitRightColumn() {
  const el = $('amb-right');
  for (let level = 0; ; level++) {
    const { html, last } = rightColumn(level);
    el.innerHTML = html;
    if (last || el.scrollHeight <= el.clientHeight) return;
  }
}

// ---- Week in review (ASC-36, web/week.js) -------------------------------------
//
// All of Sunday the calm right column's list card becomes "This week": per
// girl, how much of the week's chores she did (server/week.ts counts them from
// the board's log, Monday to Sunday, today included), and her hanamaru
// homework as a stamp. A perfect week gets the star and, once per girl per
// week, a whole-screen party; a late Sunday finish still gets it. Every other
// level gets a warm word, and what's still open today is shown as "N left today".

const WEEK_DEMO = {
  start: '2026-11-16', end: '2026-11-22', sunday: true,
  people: [
    { who: 'mariko', done: 14, due: 14, left: 0, level: 'perfect', hanamaru: { due: 1, done: 1 }, chores: [] },
    { who: 'sarina', done: 11, due: 14, left: 2, level: 'great', hanamaru: { due: 1, done: 0 }, chores: [] },
  ],
};

/** The week to show now, girls only, household order; null when it isn't Sunday (or nothing to show). */
function weekNow() {
  const pin = q.get('week');
  if (!showWeek(now().getDay(), pin === '1' || pin === 'demo')) return null;
  const w = pin === 'demo' ? WEEK_DEMO : server?.week;
  const people = (w?.people ?? []).filter((p) => person(p.who).kid)
    .sort((a, b) => (ORDER.indexOf(a.who) + 1 || 99) - (ORDER.indexOf(b.who) + 1 || 99));
  return people.length ? { ...w, people } : null;
}

function weekRow(p) {
  const perfect = p.level === 'perfect';
  const badge = perfect ? `<span class="sd-star wr-star">${star(18)}</span>` : '';
  const hm = hanamaruState(p);
  const stamp = hm ? `<span class="wr-hm ${hm}" role="img" aria-label="Hanamaru homework: ${hm === 'done' ? 'done' : 'not done yet'}">${icon('hanamaru', 40, 1.9)}${
    hm === 'done' ? `<span class="sd-tick">${icon('check', 16, 3.5)}</span>` : ''}<span class="wr-hm-l">はなまる</span></span>` : '';
  return `<div class="wr-row${perfect ? ' perfect' : ''}">
    <span class="wr-av">${avatar(p.who, 56, 22)}${badge}</span>
    <div class="wr-body"><div class="wr-head"><span class="wr-name">${esc(person(p.who).name)}</span><span class="wr-word">${esc(LEVEL_WORDS[p.level] ?? '')}</span></div>
      <div class="wr-bar" role="img" aria-label="${esc(metaLine(p))}"><span style="width:${percent(p)}%"></span></div>
      <span class="wr-meta">${esc(metaLine(p))}</span></div>${stamp}</div>`;
}

/** The "This week" card, with the given card classes, or '' when it isn't showing. */
function weekCard(cls) {
  const w = weekNow();
  if (!w) return '';
  const any = w.people.some((p) => p.level === 'perfect');
  // On the calm view a perfect week's card replays the party on tap.
  const tap = any && cls === 'rc-card' ? ' data-action="week" role="button" aria-label="This week. Tap to celebrate."' : '';
  const all = w.people.every((p) => p.level === 'perfect');
  return `<div class="${cls} rc-week${all ? ' all' : ''}"${tap}>${rcHead('star', 'This week', `<span class="wr-range">${esc(rangeLabel(w.start, w.end))}</span>`)}
    ${w.people.map(weekRow).join('')}
    ${all ? `<div class="wr-all">${star(26)}<span>Everyone, every chore. Amazing week!</span></div>` : ''}</div>`;
}

/** Party for a perfect week the board hasn't cheered yet (once per girl per week, remembered across reloads). */
function cheerWeek() {
  const w = weekNow();
  if (!w || view !== 'ambient' || Date.now() < partyUntil) return;
  const who = toCheer(w, local.cheered);
  if (!who.length) return;
  local = { ...local, cheered: markCheered(w, local.cheered, who) };
  saveLocal();
  party('week', 'confetti');
}

// Calm strip, both themes (PaperV3HaloLandscape.dc.html by day, Main.dc.html in
// the evening): big signals readable from across the kitchen — one icon per
// chore, one countdown. Counts, chore names and pay live in
// the active view.
const DOT_ROOM = 345;   // px for the chore dots in a kid tile at 1920 wide

function strip() {
  const who = (id, badge = '') => {
    const p = person(id);
    return `<div class="sd-who"><span class="avatar sd-av" style="background:${p.bg};color:${p.fg}">${esc(p.ini)}${badge}</span><span class="sd-name">${esc(p.name)}</span></div>`;
  };
  const out = choreGroups().filter((g) => person(g.id).kid).map((g) => {
    const n = g.items.length;
    // Four fit at the design's 64 px; more shrink to share the room.
    const size = Math.min(64, Math.floor((DOT_ROOM - 12 * (n - 1)) / Math.max(n, 1)));
    const dots = g.items.map((c) => `<span class="sd-dot${c.done ? ' on' : ''}" role="img" aria-label="${esc(c.title)}: ${c.done ? 'done' : 'to do'}" style="width:${size}px;height:${size}px">${icon(c.icon, Math.round(size * 36 / 64), 2)}${
      c.done ? `<span class="sd-tick">${icon('check', 18, 3.5)}</span>` : ''}</span>`).join('');
    const badge = g.all ? `<span class="sd-star">${star(24)}</span>` : '';
    return `<div class="strip-card sd-kid">${who(g.id, badge)}<div class="sd-dots">${dots}</div></div>`;
  });
  const santa = santaNow();
  const ny = santa ? null : nyNow();
  const cd = santa || ny ? null : shownCountdown();
  if (santa) out.push(santaTile(santaWords(santa, now().getTime())));
  if (ny) out.push(nyTile(nyWords(ny, now().getTime())));
  if (cd) out.push(countTile(cd, Date.now() < partyUntil && partyKind === 'count', rotFresh));
  rotFresh = false;
  return out;
}

// The countdown tile and its celebration (design/EventTiles.dc.html): tap it
// and the icon wiggles, a burst plays, the text swaps to the day and how many
// sleeps; back after 4 s. What it looks like and how it celebrates depends on
// the countdown's `kind` (CLAUDE.md "Countdown kinds", design/EventIcons.dc.html).

/** kind → [icon, colour, effect]. Unknown kinds are `holiday`; no kind at all is a visit. */
const KINDS = {
  holiday: ['star', 'warm', 'confetti'],
  visit: ['gift', 'warm', 'confetti'],
  birthday: ['cake', 'pink', 'balloons'],
  trip: ['plane', 'cool', 'confetti'],
  move: ['box', 'warm', 'confetti'],
  anniversary: ['heart', 'pink', 'hearts'],
  recital: ['music', 'violet', 'notes'],
  sports: ['medal', 'warm', 'confetti'],
  ceremony: ['cap', 'violet', 'confetti'],
  school: ['bag', 'teal', 'confetti'],
  'new-year': ['sunrise', 'warm', 'zodiac'],
  setsubun: ['oni', 'warm', 'beans'],
  hinamatsuri: ['dolls', 'pink', 'petals'],
  hanami: ['sakura', 'pink', 'petals'],
  kodomo: ['carp', 'cool', 'confetti'],
  tanabata: ['tanabata', 'violet', 'stars'],
  obon: ['lantern', 'warm', 'lanterns'],
  tsukimi: ['tsukimi', 'violet', 'stars'],
  valentine: ['heart', 'pink', 'cupid'],
  easter: ['egg', 'violet', 'confetti'],
  'parents-day': ['flower', 'pink', 'hearts'],
  july4: ['firework', 'cool', 'confetti'],
  halloween: ['pumpkin', 'warm', 'ghosts'],
  thanksgiving: ['pie', 'warm', 'turkey'],
  christmas: ['tree', 'green', 'xmas'],
  summer: ['sun', 'warm', 'confetti'],
  autumn: ['leaf', 'warm', 'leaves'],
  winter: ['snow', 'cool', 'snow'],
  spring: ['sakura', 'pink', 'petals'],
};
const kindOf = (cd) => (!cd?.kind ? 'visit' : Object.hasOwn(KINDS, cd.kind) ? cd.kind : 'holiday');

/** Pink and violet are the girls' colours, so they follow the theme like their avatars. */
const TONES = {
  warm: { disc: 'var(--warm-soft)', fg: 'var(--warm)', ink: 'var(--warm)' },
  cool: { disc: 'var(--cool-soft)', fg: 'var(--cool)', ink: 'var(--cool)' },
  teal: { disc: 'var(--accent-soft)', fg: 'var(--accent)', ink: 'var(--accent)' },
  pink: { disc: 'var(--sa-bg)', fg: 'var(--sa-fg)', ink: 'var(--sa-ink)' },
  violet: { disc: 'var(--ma-bg)', fg: 'var(--ma-fg)', ink: 'var(--ma-ink)' },
  green: { disc: 'var(--green-soft)', fg: 'var(--green)', ink: 'var(--green)' },
};

// Three motions, many particles (CLAUDE.md: rain/burst, rise, fall). Rise and
// fall reuse the balloon and snow paths from EventTiles with another shape on
// them, trimmed to ≤ 40 elements per party (tile burst + sky). Colours are the
// board's own particle palette (celebrate.js).
const FILLED = (body) => `<svg width="100%" height="100%" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;
const SHAPES = {
  hearts: { colors: ['#f5b3c8', '#8c2a4f'], scale: 0.7, svg: FILLED(glyph('heart')) },
  notes: { colors: ['#c9b6f5', '#4a3480'], scale: 0.7,
    svg: `<svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyph('music')}</svg>` },
  lanterns: { colors: ['#f2c27a'], scale: 0.8, css: 'border-radius: 50%; box-shadow: inset -6px -8px 0 rgba(0,0,0,0.08)' },
  leaves: { colors: ['#934606', '#f2c27a'], scale: 0.9, svg: FILLED('<path d="M5 19C5 10 10 4 20 4c0 10-6 15-15 15z"/>') },
  petals: { colors: ['#f5b3c8', '#fbdde6'], scale: 0.8, aspect: 0.75, css: 'border-radius: 70% 0 70% 0' },
  stars: { colors: ['#c9b6f5', '#4a3480', '#f2c27a'], scale: 0.7, svg: FILLED(glyph('star')) },
  beans: { colors: ['#934606', '#5f5345'], scale: 0.45, css: 'border-radius: 50%' },
  // The big holidays (ASC-40): each mixes its motifs (web/holiday.js), and the
  // party also brings that holiday's featured character (heroHtml).
  turkey: { looks: [['leaf', '#934606'], ['leaf', '#f2c27a'], ['leaf', '#8c2a4f']], scale: 0.9 },
  ghosts: { looks: [['ghost'], ['pumpkin', '#934606']], scale: 0.85 },
  xmas: { looks: [['ornament', '#8c2a4f'], ['ornament', '#2f6b3c'], ['star', '#f2c27a'], ['ornament', '#24559e'], ['ornament', '#f2c27a']], scale: 1.1 },
  cupid: { looks: [['heart', '#8c2a4f'], ['arrow', '#934606'], ['heart', '#f5b3c8']], scale: 0.75 },
};
const RISE = new Set(['hearts', 'notes', 'lanterns', 'ghosts', 'cupid']);
const FALL = new Set(['leaves', 'petals', 'stars', 'beans', 'turkey', 'xmas']);
const FALL_SKY = 26;                                  // + 14 at the tile = 40
const HERO_FALL_SKY = 24;                             // + 14 at the tile + the character (2) = 40
const HERO_RAIN_SKY = 20;                             // + 16 at the tile + the seal (4) = 40
const HALLOWEEN = ['#934606', '#f2c27a', '#4a3480', '#c9b6f5'];   // orange + purple confetti
const NEW_YEAR = ['#8c2a4f', '#f2c27a', '#f5b3c8', '#934606'];    // red + gold, as on a nengajō
const HERO_FX = new Set(['turkey', 'ghosts', 'xmas', 'cupid', 'zodiac']);

/** A particle's path and timing without its look, so another shape can ride it. */
const motion = (st) => st.split(';').map((x) => x.trim())
  .filter((x) => x && !/^(background|border-radius|box-shadow|width|height)\s*:/.test(x)).join('; ');
const widthOf = (st) => Number(/(?:^|;)\s*width:\s*(\d+)px/.exec(st)?.[1] ?? 20);

function particle(cls, st, fx, i) {
  const sh = SHAPES[fx];
  const w = Math.round(widthOf(st) * sh.scale);
  const h = Math.round(w * (sh.aspect ?? 1));
  if (sh.looks) {
    const [name, c] = sh.looks[i % sh.looks.length];
    return `<span class="${cls} wb-nostr" style="${motion(st)}; width: ${w}px; height: ${h}px">${motifSvg(name, c)}</span>`;
  }
  const c = sh.colors[i % sh.colors.length];
  const look = sh.svg ? `color: ${c}` : `background: ${c}; ${sh.css}`;
  return `<span class="${cls} wb-nostr" style="${motion(st)}; width: ${w}px; height: ${h}px; ${look}">${sh.svg ?? ''}</span>`;
}
const recolor = (st, i, pal) => st.replace(/background: #[0-9a-f]{6}/i, `background: ${pal[i % pal.length]}`);

/** The burst at the tile's icon. */
function burstAt(fx) {
  if (fx === 'confetti') return BITS.map((st) => `<span class="wb-bit" style="${st}"></span>`).join('');
  if (fx === 'halloween') return BITS.map((st, i) => `<span class="wb-bit" style="${recolor(st, i, HALLOWEEN)}"></span>`).join('');
  if (fx === 'zodiac') return BITS.map((st, i) => `<span class="wb-bit" style="${recolor(st, i, NEW_YEAR)}"></span>`).join('');
  if (fx === 'balloons') return BALLOONS.map((st) => `<span class="wb-balloon" style="${st}"></span>`).join('');
  if (fx === 'snow') return FLAKES.map((st) => `<span class="wb-flake" style="${st}">${FLAKE_SVG}</span>`).join('');
  if (RISE.has(fx)) return BALLOONS.map((st, i) => particle('wb-balloon', st, fx, i)).join('');
  return FLAKES.map((st, i) => particle('wb-flake', st, fx, i)).join('');
}

/** The whole-screen part of the party (EventTiles' .wb-sky). */
function sky(fx) {
  if (fx === 'balloons') return UP.map((st) => `<span class="wb-up" style="${st}"></span>`).join('');
  if (fx === 'snow') return SNOW.map((st) => `<span class="wb-snow" style="${st}">${FLAKE_SVG}</span>`).join('');
  if (fx === 'halloween') return RAIN.map((st, i) => `<span class="wb-rain" style="${recolor(st, i, HALLOWEEN)}"></span>`).join('');
  if (fx === 'zodiac') return RAIN.slice(0, HERO_RAIN_SKY).map((st, i) => `<span class="wb-rain" style="${recolor(st, i, NEW_YEAR)}"></span>`).join('');
  if (RISE.has(fx)) return UP.map((st, i) => particle('wb-up', st, fx, i)).join('');
  if (FALL.has(fx)) return SNOW.slice(0, HERO_FX.has(fx) ? HERO_FALL_SKY : FALL_SKY).map((st, i) => particle('wb-snow', st, fx, i)).join('');
  return RAIN.map((st) => `<span class="wb-rain" style="${st}"></span>`).join('');
}

/** How long a party lasts: EventTiles' sky runs longer for things that rise or fall. */
const partyMs = (fx) => (fx === 'confetti' || fx === 'halloween' ? 4800 : 5600);
let partyUntil = 0;
let partyTimer = null;
let partyKind = null;          // 'count' (the countdown tile) or 'week' (a perfect week)

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function countTile(cd, party, fresh = false) {
  const kind = kindOf(cd);
  const [ic, tone, fx] = KINDS[kind];
  // A birthday in the household takes the birthday person's colours.
  const p = kind === 'birthday' && cd.who ? person(cd.who) : null;
  const look = p ? { disc: p.bg, fg: p.fg, ink: `var(--${cd.who.slice(0, 2)}-ink, ${p.fg})` } : TONES[tone];
  const svg = TILE_ICONS[ic] ?? glyph(ic);           // gift and cake have a lid/flame that moves
  const burst = party ? burstAt(fx) : '';
  const n = Number(cd.days);
  const d = now();
  const when = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const date = `${SHORT_DAYS[when.getDay()]} ${when.getDate()}${when.getMonth() === d.getMonth() ? '' : ` ${SHORT_MONTHS[when.getMonth()]}`}`;
  const text = party
    ? `<span class="wb-party-text wb-fit"><span class="sd-head" style="color:${look.ink}">${esc(cd.headline ?? cd.label)}</span><span class="sd-date">${esc(date)}</span><span class="sd-sleeps">${n} ${n === 1 ? 'sleep' : 'sleeps'} to go</span></span>`
    : `<span class="wb-fit"><span class="sd-num" style="color:${look.ink}">${esc(cd.days)}</span><span class="sd-lbl">${n === 1 ? 'day' : 'days'}</span><span class="sd-what">${esc(cd.label)}</span></span>`;
  return `<div class="strip-card sd-count wb-event${party ? ' is-party' : fresh ? ' is-in' : ''}" data-action="celebrate" role="button" aria-label="${esc(cd.label)} in ${esc(days(n))}. Tap to celebrate.">
    <span class="sd-disc wb-gift" style="background:${look.disc};color:${look.fg}"><svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="overflow:visible">${svg}</svg>${burst}</span>${text}</div>`;
}

function celebrate() {
  const cd = shownCountdown();
  const kind = kindOf(cd);
  // The year the countdown lands in: New Year's zodiac sign is the coming year's.
  const d = now();
  const year = new Date(d.getFullYear(), d.getMonth(), d.getDate() + Number(cd?.days ?? 0)).getFullYear();
  party('count', KINDS[kind][2], heroHtml(kind, year));
}

/** A whole-screen party: the countdown tile's, or a perfect week's (ASC-36). `hero` is a big holiday's featured character. */
function party(kind, fx, hero = '') {
  const ms = partyMs(fx);
  clearTimeout(partyTimer);
  partyUntil = Date.now() + ms;
  partyKind = kind;
  // Fresh elements every time, so a second tap replays from the start.
  $('amb-strip').innerHTML = strip().join('');
  $('amb-sky').innerHTML = sky(fx) + hero;
  $('amb-sky').hidden = false;
  evaFace();                                             // she cheers along
  partyTimer = setTimeout(() => {
    partyUntil = 0;
    partyKind = null;
    $('amb-sky').hidden = true;
    $('amb-sky').innerHTML = '';                         // particles removed when the party ends
    renderAmbient();
    evaFace();
  }, ms);
}

// Memories: two stacked layers, crossfaded, each drifting very slowly.
//
// Source, first that has anything: a `memories` panel Eva pushed, then the
// server's rotating set from the iCloud albums, then the dummy placeholders.
// Order is a shuffle bag: random, but nothing repeats until everything in the
// current set has been shown once.
//
// Layout per photo by width ÷ height (DESIGN.md): ≥ 1.2 full-bleed; anything
// else (portrait or square-ish) alone in the left half. Portraits are never
// paired: one photo at a time, always.
let serverPhotos = [];
let bag = [];
let photoFront = 'mem-a';

async function loadPhotos() {
  try {
    const r = await fetch('/api/photos');
    if (r.ok) serverPhotos = (await r.json()).photos.map((p) => ({ src: `/photos/${p.id}.jpg`, caption: p.caption, w: p.w, h: p.h }));
  } catch {}
}

function photoSource() {
  if (server?.panels?.memories) return server.panels.memories.data ?? [];
  return serverPhotos.length ? serverPhotos : DUMMY.memories;
}

/** Unknown size (e.g. a pushed panel without w/h) is treated as landscape. */
const ratio = (p) => (p.w && p.h ? p.w / p.h : 16 / 9);

function refillBag(list) {
  const valid = new Set(list.map((p) => p.src));
  bag = bag.filter((p) => valid.has(p.src));
  if (!bag.length) {
    bag = list.slice();
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  }
}

/** The next slide: always exactly one photo. Mutates the bag. */
function nextSlide(list) {
  refillBag(list);
  const first = bag.pop();
  return { layout: ratio(first) >= 1.2 ? 'full' : 'single', photos: [first] };
}

/** A barely-there zoom and pan: ≤3.5% scale and ≤12 px drift over the slide's whole turn. */
function kenBurns(el) {
  const r = () => Math.random() * 2 - 1;
  el.classList.remove('kb');
  el.style.setProperty('--kb-from', String(1 + Math.random() * 0.01));
  el.style.setProperty('--kb-to', String(1.02 + Math.random() * 0.015));
  el.style.setProperty('--kb-x', `${Math.round(r() * 12)}px`);
  el.style.setProperty('--kb-y', `${Math.round(r() * 8)}px`);
  el.style.setProperty('--kb-dur', `${PHOTO_MS + 5000}ms`);
  void el.offsetWidth;
  el.classList.add('kb');
}

function loadImg(src, cls) {
  const img = new Image();
  img.className = cls;
  img.alt = '';
  img.src = src;
  return (img.decode ? img.decode() : new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; })).then(() => img);
}

let slideSeq = 0;
async function nextPhoto() {
  const list = photoSource();
  if (!list.length) { $('amb-caption').innerHTML = ''; return; }
  const slide = nextSlide(list);
  const seq = ++slideSeq;
  let imgs;
  try {
    imgs = await Promise.all(slide.photos.map((p) => loadImg(p.src, slide.layout)));
  } catch {
    return;   // a photo rotated out server-side: keep the current one up
  }
  if (seq !== slideSeq) return;
  const back = photoFront === 'mem-a' ? 'mem-b' : 'mem-a';
  const layer = $(back);
  layer.replaceChildren(...imgs);
  kenBurns(layer);
  layer.classList.add('shown');
  $(photoFront).classList.remove('shown');
  photoFront = back;
  const cap = slide.photos[0].caption;
  $('amb-caption').innerHTML = cap ? `${icon('photo', 26)}<span>Memories · ${esc(cap)}</span>` : '';
}

// ---- render: active ------------------------------------------------------------

function renderActive() {
  const w = content('weather');
  const hours = [];
  if (w?.now) hours.push({ h: 'Now', cond: w.now.cond, temp: w.now.temp, now: true });
  for (const x of w?.hourly ?? []) hours.push({ h: x.time, cond: x.cond, temp: x.temp });
  $('act-hourly').innerHTML = hours.map((x) => {
    const [ic, col] = weatherIcon(x.cond);
    return `<div class="hour ${x.now ? 'now' : ''}"><span class="h">${esc(x.h)}</span><span style="display:flex;color:${col}">${icon(ic, 32)}</span><span class="deg">${esc(x.temp)}°</span></div>`;
  }).join('');

  // Schedule: past rows fade, the next thing (or the leave-by, inside its window) is highlighted.
  const t = minutesOfDay(now());
  const lm = leaveMinutes();
  let items = schedule();
  const nextIdx = lm != null ? items.findIndex((e) => e.leave) : items.findIndex((e) => !e.allDay && startOf(e) > t);
  // Leave-by only appears in the list while it's still ahead.
  items = items.map((e, i) => ({ ...e, i })).filter((e) => !e.leave || startOf(e) > t);
  // Too many rows: drop the earliest finished timed events; all-day rows stay pinned on top.
  for (let k; items.length > 7 && (k = items.findIndex((e) => !e.allDay && startOf(e) <= t)) >= 0;) items.splice(k, 1);
  $('act-schedule').innerHTML = `<div class="card-head"><span class="ico-muted">${icon('calendar', 32)}</span><span class="card-title">Today</span><span class="wk-all">Month${icon('next', 22, 2)}</span></div>${
    items.length ? items.map((e) => {
      const next = e.i === nextIdx;
      const past = !e.allDay && startOf(e) <= t;
      const until = startOf(e) - t;
      const chips = (e.who ?? []).map((id) => avatar(id, 32, 13)).join('');
      const sub = next && until <= 60 ? `<span class="sub soon">in ${until} min</span>` : e.sub ? `<span class="sub">${esc(e.sub)}</span>` : '';
      return `<div class="ev ${next ? 'next' : ''} ${past ? 'past' : ''}"><span class="t${e.allDay ? ' allday' : ''}">${esc(timeLabel(e))}</span>
        <div class="body"><span class="title">${esc(e.title)}</span>${chips || sub ? `<div class="meta">${chips}${sub}</div>` : ''}</div></div>`;
    }).join('') : '<div class="ev-empty">Nothing on today</div>'
  }`;

  renderChores();


  // Today's nutrition sits under the chores, where the middle column has room.
  // Today's nutrition: only once someone has a target.
  // While Eva's draft waits, the card says so instead (ASC-71); a tap opens it.
  const draft = draftCard(server?.meals, todayKey());
  const track = draft || todayCard(server?.meals, todayKey());
  $('act-meals').hidden = !track;
  $('act-meals').classList.toggle('mp-ready', !!draft);
  $('act-meals').innerHTML = track;

  // Right column: leave-by, countdowns. Eva's bubble sits above
  // these in its own mount (#act-bubble), so a re-render never restarts her.
  // (The old "Pickup" card was dummy content only; dropped in ASC-69.)
  const side = [];
  const wkReview = weekCard('card side-week');
  if (wkReview) side.push(wkReview);
  const due = countdown();
  if (due) {
    side.push(`<div class="card side-go glow">
      <span class="eyebrow" style="color:var(--accent)">${esc(due.item.label)}</span>
      <div class="mins"><span class="big">${due.mins}</span><span class="unit">min</span><span class="by">by ${esc(due.item.at)}</span></div></div>`);
  }
  const cds = countdowns();
  if (cds.length) {
    side.push(`<div class="card side-count" id="act-count"><span class="eyebrow">Countdowns</span>${cds.map((c) =>
      `<div class="count-row"><span class="l">${esc(c.label)}</span><span class="r"><span class="num">${esc(c.days)}</span> days</span></div>`).join('')}</div>`);
  }
  const wk = weekendCard();
  if (wk) side.push(wk);
  $('act-side').innerHTML = side.join('');
  fitWeekend();
}

// ---- What's on in Tokyo (ASC-35) ------------------------------------------------
//
// The server's `tokyo-events` panel (server/tokyoevents.ts) — no dummy fallback:
// absent means the server hasn't read the feed yet, so the card isn't shown.
// Tapping an event opens its detail sheet, where the family asks Eva to put it
// on the calendar (POST /api/plans/<id>); hermes does it and reports back, and
// the plan's state arrives in `server.plans`. Words and choices: web/events.js.

const tokyoEvents = () => {
  const d = server?.panels?.['tokyo-events']?.data;
  return Array.isArray(d) ? d : null;
};
const plans = () => server?.plans ?? [];
const planOf = (id) => plans().find((p) => p.id === id);
const todayKey = () => dayKey(now());

/** The photo, or the calendar glyph where there is none. */
const evPhoto = (e, size = 32) => (e.image ? `<img src="${esc(e.image)}" alt="" decoding="async">` : icon('calendar', size, 1.6));

function evMeta(e) {
  const ps = planState(planOf(e.id));
  if (ps?.state === 'added') return `<span class="wk-meta added">On the calendar · ${esc(ps.day.split(' ').slice(0, 2).join(' '))}</span>`;
  if (ps) return `<span class="wk-meta">${esc(ps.label)}</span>`;
  return `<span class="wk-meta">${esc(cardMeta(e, todayKey()))}</span>`;
}
const evBadge = (e) => (planState(planOf(e.id))?.state === 'added' ? `<span class="wk-badge">${icon('check', 18, 3)}</span>` : '');

function weekendCard() {
  const list = tokyoEvents();
  const card = cardEvents(list, plans(), todayKey());
  if (!card) return null;
  return `<div class="card side-wk" id="act-wk"><button type="button" class="wk-head" data-action="events"><span class="eyebrow">${esc(card.title)}</span><span class="wk-all">See all ${list.length}${icon('next', 22, 2.2)}</span></button>
    <div class="wk-rows" id="wk-rows">${card.items.map((e) => `<button type="button" class="wk-row" data-action="event" data-id="${esc(e.id)}">
      <span class="wk-photo">${evPhoto(e)}${evBadge(e)}</span>
      <span class="wk-text"><span class="wk-title">${esc(e.title)}</span>${evMeta(e)}</span></button>`).join('')}</div></div>`;
}

/**
 * The active view's right column never scrolls, so the card takes the height
 * that's left and hides the rows that don't fit. If not even one fits, the
 * Countdowns card gives way (the calm view's tile rotates through the same
 * countdowns); if one still doesn't fit, the card goes rather than show a stub.
 */
function fitWeekend() {
  const box = $('wk-rows');
  if (!box) {
    // No weekend card, but Sunday's "This week" can still push Countdowns off the
    // bottom: it gives way, as it does for the weekend card (the calm tile has them).
    const side = $('act-side');
    if ($('act-count') && side.scrollHeight > side.clientHeight + 0.5) $('act-count').remove();
    return;
  }
  const fit = () => {
    const limit = box.getBoundingClientRect().bottom;
    for (const row of box.children) row.hidden = false;
    let shown = 0;
    for (const row of box.children) {
      row.hidden = row.getBoundingClientRect().bottom > limit + 0.5;
      if (!row.hidden) shown++;
    }
    return shown;
  };
  if (fit()) return;
  if ($('act-count')) { $('act-count').remove(); if (fit()) return; }
  $('act-wk').remove();
}

// The sheet over the active view: null, { kind: 'detail', id, day, from }, { kind: 'browse', page },
// or { kind: 'month', mode: 'month' | 'week', ym, day } (ASC-41, web/monthview.js).
let sheet = null;
const asking = new Set();   // event ids with a request in flight

function openEvent(id, from = sheet?.kind === 'browse' ? sheet : null) {
  const e = tokyoEvents()?.find((x) => x.id === id);
  if (!e) return;
  sheet = { kind: 'detail', id, day: planOf(id)?.day ?? defaultDay(dayChoices(e, todayKey()), todayKey()), from };
  renderSheet();
}

function renderSheet(force = false) {
  const el = $('sheet');
  if (!sheet || view !== 'active') { el.hidden = true; el.innerHTML = ''; return; }
  // Someone is typing a meal: a broadcast must not redraw the fields under them.
  if (!force && sheet.kind === 'meals' && sheet.form && el.querySelector('.ml-form')) return;
  // …or an event's title (ASC-168).
  if (!force && sheet.kind === 'month' && sheet.edit && document.activeElement?.dataset?.f === 'mce-title') return;
  const close = `<button type="button" class="round-btn sheet-x" data-action="sheet-close" aria-label="Close">${icon('close', 32, 2)}</button>`;
  const body = sheet.kind === 'month' ? monthSheet(sheet, monthEntries(), todayKey(), { routine: server?.panels?.routine?.data ?? [], alarms: server?.alarms, nowMin: minutesOfDay(now()), busy: editBusy })
    : sheet.kind === 'meals' ? mealsSheet(sheet, server?.meals, todayKey(), mealBusy)
    : sheet.kind === 'sound' ? soundSheet(sheet, server?.sound)
    : sheet.kind === 'detail' ? detailSheet() : browseSheet();
  const inner = `${body}${close}`;
  // Already open: swap only the card's contents, so the card stays put instead of
  // replaying its slide-in on every tap and every panel update.
  const card = el.hidden ? null : el.querySelector('.sheet-card');
  if (card) card.innerHTML = inner;
  else el.innerHTML = `<div class="sheet-back" data-action="sheet-close"></div><div class="sheet-card" role="dialog" aria-modal="true">${inner}</div>`;
  el.hidden = false;
}

// ---- alarm sounds (ASC-124): the Sound sheet (web/soundview.js) ------------------
//
// Every change is shown at once and saved whole to /api/sound; a failed save puts
// the board's copy back. Picking a sound or a level plays it, so the family
// hears what they chose without waiting for a countdown.

let soundSaving = Promise.resolve();
function changeSound(field, value) {
  const before = server?.sound;
  const next = withChange(before, sheet.type, sheet.stage, field, value);
  if (server) server.sound = next;
  renderSheet();
  soundSaving = soundSaving.then(async () => {
    try {
      const res = await fetch('/api/sound', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sound: next }) });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      if (server && server.sound === next) server.sound = before;
      renderSheet();
      showToast({ ok: false, title: 'Couldn’t save the sound', sub: 'Check the connection and tap again', undo: null });
    }
  });
}

function soundAction(action, el) {
  if (sheet?.kind !== 'sound') return;
  const now = () => resolveSound(server?.sound, sheet.type, sheet.stage);
  switch (action) {
    case 'snd-type': sheet.type = el.dataset.type; return renderSheet();
    case 'snd-stage': sheet.stage = el.dataset.stage; return renderSheet();
    case 'snd-play': { const r = now(); return playSound(r.sound, r.level); }
    case 'snd-pick': changeSound('sound', el.dataset.sound); break;
    case 'snd-level': changeSound('level', Number(el.dataset.level)); break;
    case 'snd-step': changeSound('level', now().level + Number(el.dataset.dir) * LEVEL_STEP); break;
    case 'snd-same': {
      const r = now();
      const field = el.dataset.field;
      // On: follow every alarm again. Off: keep what it plays now, as its own.
      changeSound(field, r.own[field] ? null : r[field]);
      break;
    }
    default: return;
  }
  const r = now();
  playSound(r.sound, r.level);
}

// ---- meal planner (ASC-69) --------------------------------------------------------
//
// `server.meals` (server/meals.ts). The active view's "Meals today" card opens the
// planner sheet (web/mealview.js): a week grid, a picker per slot, and targets.
// Every change is a set sent to /api/meals/… and comes back over SSE; nothing is
// optimistic, since a family member watching the grid wants what the board holds.

const mealBusy = {};   // { copy, ask, approve }: a request in flight

function openMeals() {
  if (view !== 'active') show('active');
  const today = todayKey();
  sheet = { kind: 'meals', tab: 'plan', mode: 'day', week: mondayOf(today), day: today, who: planPerson(server?.meals), pick: null, preview: false, detail: null, form: null };
  renderSheet();
}

async function mealsCall(method, path, body) {
  const r = await fetch(`/api/meals${path}`, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error ?? String(r.status));
  return out;
}
const mealsFailed = (title = 'Couldn’t save that') => showToast({ ok: false, title, sub: 'Check the connection and tap again', undo: null });

/** Set one slot. `undo` restores the list it had. */
async function setMealSlot(day, slot, items, toast) {
  const before = slotItems(server?.meals?.days, day, slot);
  try {
    await mealsCall('PUT', `/days/${day}/${slot}`, { items });
    if (toast) showToast({ ok: true, ...toast, undo: () => setMealSlot(day, slot, before).catch(() => mealsFailed('Couldn’t undo that')) });
  } catch {
    mealsFailed();
  }
}

async function mealAction(action, el) {
  if (sheet?.kind !== 'meals') return;
  const mv = server?.meals;
  const pick = sheet.pick;
  switch (action) {
    case 'ml-tab': sheet.tab = el.dataset.tab; sheet.pick = null; sheet.detail = null; sheet.wsel = null; break;
    case 'ml-week': {
      const weeks = mv?.weeks ?? [];
      const i = weeks.indexOf(sheet.week) + Number(el.dataset.dir);
      if (i < 0 || i >= weeks.length) return;
      sheet.week = weeks[i];
      sheet.day = weekDays(sheet.week).includes(todayKey()) ? todayKey() : sheet.week;
      sheet.preview = false;
      sheet.wsel = null;
      break;
    }
    case 'ml-day': sheet.day = el.dataset.day; break;
    case 'ml-person': sheet.who = el.dataset.who; break;
    case 'ml-mode': sheet.tab = 'plan'; sheet.mode = el.dataset.mode; sheet.pick = null; sheet.detail = null; sheet.wsel = null; break;
    case 'ml-open-day': sheet.mode = 'day'; sheet.day = el.dataset.day; sheet.wsel = null; break;
    case 'ml-pick': {
      // From a person's column: planning for them; the picker can share it with others.
      const { day, slot } = el.dataset;
      sheet.day = day;
      // A together row of the week (ASC-100) names everyone who eats it.
      const who = el.dataset.for ? [el.dataset.for] : el.dataset.with ? el.dataset.with.split(',') : defaultWho(slotItems(mv?.days, day, slot));
      sheet.pick = { day, slot, who, page: 0, swap: null };
      break;
    }
    case 'ml-unpick': sheet.pick = null; break;
    case 'ml-meal': {
      const { id, day, slot, index } = el.dataset;
      sheet.detail = day ? { id, day, slot, index: Number(index), for: el.dataset.for ?? null, preview: el.dataset.preview === '1' } : { id };
      break;
    }
    case 'ml-unmeal': sheet.detail = null; break;
    case 'ml-swap': {
      // Swap it for this person only: whoever shares it keeps it.
      const { day, slot, index } = sheet.detail;
      const it = slotItems(mv?.days, day, slot)[index];
      const who = sheet.detail.for ? [sheet.detail.for] : [...(it?.who ?? defaultWho([]))];
      sheet.detail = null;
      sheet.day = day;
      sheet.pick = { day, slot, who, page: 0, swap: it ? { index, mealId: it.mealId } : null };
      break;
    }
    case 'ml-unplan': {
      const { day, slot, index } = sheet.detail;
      const before = slotItems(mv?.days, day, slot);
      const gone = mealOf(mv, before[index]?.mealId)?.name ?? 'It';
      const forWho = sheet.detail.for;
      sheet.detail = null;
      renderSheet(true);
      const shared = forWho && (before[index]?.who.length ?? 0) > 1;
      return setMealSlot(day, slot, dropEater(before, index, forWho), { title: `${gone} taken off${shared ? ` for ${person(forWho).name}` : ''}`, sub: `${SLOT_LABEL[slot]} · ${dayShort(day)}` });
    }
    case 'ml-portion': {
      const d = sheet.detail;
      if (!d || d.index == null || !d.for) return;
      const items = slotItems(mv?.days, d.day, d.slot);
      const it = items[d.index];
      const next = it && stepPortion(it, d.for, Number(el.dataset.dir));
      if (!next) return;
      await setMealSlot(d.day, d.slot, items.map((x, i) => (i === d.index ? next : x)));
      return;
    }
    case 'ml-dwho': {
      const { day, slot, index } = sheet.detail;
      const items = shareWith(slotItems(mv?.days, day, slot), index, el.dataset.who);
      if (!items) return;
      const name = person(el.dataset.who).name;
      const on = items[index].who.includes(el.dataset.who);
      return setMealSlot(day, slot, items, { title: on ? `Shared with ${name}` : `${name} taken off`, sub: `${mealOf(mv, items[index].mealId)?.name ?? ''} · ${SLOT_LABEL[slot].toLowerCase()}` });
    }
    case 'ml-archive': {
      const m = mealOf(mv, el.dataset.id);
      if (!m) return;
      try {
        await mealsCall('DELETE', `/library/${encodeURIComponent(m.id)}`);
        sheet.detail = null;
        showToast({ ok: true, title: `${m.name} removed from the list`, sub: 'Plans that have it keep it', undo: () => mealsCall('POST', `/library/${encodeURIComponent(m.id)}/restore`).catch(() => mealsFailed('Couldn’t undo that')) });
      } catch { mealsFailed(); }
      break;
    }
    case 'ml-new': sheet.form = formFor(null, pick?.slot, pick ? { day: pick.day, slot: pick.slot, who: [...pick.who] } : null); break;
    case 'ml-edit': sheet.form = formFor(mealOf(mv, el.dataset.id)); break;
    case 'ml-f-slot': sheet.form.slot = sheet.form.slot === el.dataset.slot ? null : el.dataset.slot; break;
    case 'ml-f-ing': sheet.form.ingredients.push({ name: '', grams: '' }); break;
    case 'ml-f-uning': sheet.form.ingredients.splice(Number(el.dataset.i), 1); break;
    case 'ml-f-cancel': sheet.form = null; break;
    case 'ml-f-save': return saveMealForm();
    case 'ml-who': pick.who = toggleWho(pick.who, el.dataset.who); break;
    case 'ml-page': pick.page = (pick.page ?? 0) + Number(el.dataset.dir); break;
    case 'ml-add': {
      let base = slotItems(mv?.days, pick.day, pick.slot);
      // Swapping: take the old meal off for these people first (if it is still where it was).
      const sw = pick.swap;
      if (sw && base[sw.index]?.mealId === sw.mealId && sw.mealId !== el.dataset.id) {
        for (const w of pick.who) { const k = base.findIndex((it) => it.mealId === sw.mealId); if (k >= 0) base = dropEater(base, k, w); }
      }
      const items = addItem(base, el.dataset.id, pick.who);
      const { day, slot } = pick;
      sheet.pick = null;
      sheet.detail = null;
      renderSheet(true);
      if (!items) return showToast({ ok: false, title: 'Already planned', sub: 'Pick someone else, or take one off first', undo: null });
      const name = mealOf(mv, el.dataset.id)?.name ?? 'It';
      return setMealSlot(day, slot, items, { title: `${name} · ${SLOT_LABEL[slot].toLowerCase()}`, sub: dayShort(day) });
    }
    case 'ml-remove': {
      const before = slotItems(mv?.days, pick.day, pick.slot);
      const gone = mealOf(mv, before[Number(el.dataset.index)]?.mealId)?.name ?? 'It';
      return setMealSlot(pick.day, pick.slot, (pick.who.length === 1 ? dropEater(before, Number(el.dataset.index), pick.who[0]) : removeItem(before, Number(el.dataset.index))), { title: `${gone} taken off${pick.who.length === 1 && (before[Number(el.dataset.index)]?.who.length ?? 0) > 1 ? ` for ${person(pick.who[0]).name}` : ''}`, sub: `${SLOT_LABEL[pick.slot]} · ${dayShort(pick.day)}` });
    }
    case 'ml-star': {
      const m = mealOf(mv, el.dataset.id);
      if (!m) return;
      try {
        await mealsCall('PUT', `/library/${encodeURIComponent(m.id)}`, { standard: !m.standard });
        showToast({ ok: true, title: m.standard ? `${m.name} is no longer a standard` : `${m.name} is a standard`, sub: m.standard ? '' : 'It stays at the top of the list', undo: null });
      } catch { mealsFailed(); }
      return;
    }
    case 'ml-copy': {
      const to = sheet.week, from = addDays(to, -7);
      if (mealBusy.copy) return;
      mealBusy.copy = true;
      renderSheet();
      try {
        const { previous } = await mealsCall('POST', '/copy', { from, to });
        showToast({ ok: true, title: 'Copied last week', sub: 'Tap a meal to swap it', undo: () => mealsCall('PUT', `/weeks/${to}`, { days: previous }).catch(() => mealsFailed('Couldn’t undo that')) });
      } catch (e) { mealsFailed(e.message === 'nothing planned that week to copy' ? 'Nothing to copy' : 'Couldn’t copy last week'); }
      finally { mealBusy.copy = false; renderSheet(); }
      return;
    }
    case 'ml-ask': case 'ml-unask': {
      if (mealBusy.ask) return;
      mealBusy.ask = true;
      renderSheet();
      try {
        if (action === 'ml-ask') {
          await mealsCall('POST', '/suggest', { week: sheet.week });
          showToast({ ok: true, title: 'Asked Eva for a week', sub: 'She plans it to everyone’s targets in a few minutes', undo: null });
        } else await mealsCall('DELETE', '/suggest');
      } catch { mealsFailed('Couldn’t ask Eva'); }
      finally { mealBusy.ask = false; renderSheet(); }
      return;
    }
    case 'ml-preview': sheet.preview = !sheet.preview; break;
    case 'ml-approve-swap': {
      // Eva's week, but not this one meal: take the week, then swap it like any planned meal.
      const d = sheet.detail;
      if (mealBusy.approve || !d) return;
      mealBusy.approve = true;
      renderSheet(true);
      try {
        const items = slotItems(mv?.suggestion?.days, d.day, d.slot);
        await mealsCall('POST', '/suggestion/approve');
        const it = items[d.index];
        sheet.preview = false;
        sheet.detail = null;
        sheet.day = d.day;
        sheet.pick = { day: d.day, slot: d.slot, who: d.for ? [d.for] : [...(it?.who ?? [])], page: 0, swap: it ? { index: d.index, mealId: it.mealId } : null };
        showToast({ ok: true, title: 'Eva’s week is the plan', sub: 'Now pick the swap', undo: null });
      } catch { mealsFailed(); }
      finally { mealBusy.approve = false; renderSheet(true); }
      return;
    }
    case 'ml-approve': case 'ml-dismiss': {
      if (mealBusy.approve) return;
      mealBusy.approve = true;
      renderSheet();
      try {
        if (action === 'ml-approve') {
          await mealsCall('POST', '/suggestion/approve');
          showToast({ ok: true, title: 'Eva’s week is the plan', sub: 'Tap a meal to swap it', undo: null });
        } else await mealsCall('DELETE', '/suggestion');
        sheet.preview = false;
      } catch { mealsFailed(); }
      finally { mealBusy.approve = false; renderSheet(); }
      return;
    }
    case 'ml-target': case 'ml-target-set': {
      // Only a goal set on the board: Cadence's are read-only here (ASC-90).
      const who = el.dataset.who;
      if (cadenceGoal(mv, who)) return;
      const t = mv?.targets?.[who];
      const next = action === 'ml-target-set' ? (t ? null : { ...DEFAULT_TARGET })
        : t ? stepTarget({ kcal: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs }, el.dataset.field, Number(el.dataset.dir)) : null;
      if (!next) return;
      try { await mealsCall('PUT', `/targets/${who}`, next); } catch { mealsFailed(); }
      return;
    }
    case 'ml-target-clear': {
      const who = el.dataset.who;
      const t = mv?.targets?.[who];
      if (!t || cadenceGoal(mv, who)) return;
      const keep = { kcal: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs };
      try {
        await mealsCall('DELETE', `/targets/${who}`);
        showToast({ ok: true, title: `${person(who).name}’s target cleared`, sub: '', undo: () => mealsCall('PUT', `/targets/${who}`, keep).catch(() => mealsFailed('Couldn’t undo that')) });
      } catch { mealsFailed(); }
      return;
    }
    default: return;
  }
  renderSheet(true);
}

// ---- meal planner with Eva (ASC-71) — web/planner.js, web/plannerview.js -----------
//
// sheet.planner = { screen: 'plan' | 'settings', week, start, asks, sel: { row, col } | null }.
// Which screen a week shows (Start, Eva planning, her draft) follows server.meals.

function openPlanner(week = null) {
  const mv = server?.meals;
  const today = todayKey();
  const weeks = plannerWeeks(today);
  // Planning ahead: next week, unless Eva has one going or the sheet is on a later week.
  const w = mv?.suggestion || mv?.request ? plannerWeek(mv, today) : weeks.slice(1).includes(week) ? week : plannerWeek(mv, today);
  sheet.planner = { screen: 'plan', week: w, start: 'fresh', asks: [], sel: null };
  sheet.pick = null; sheet.detail = null; sheet.form = null;
}

/** The draft cell the drawer is on, and every day it covers. */
function selectedCell() {
  const p = sheet?.planner, s = server?.meals?.suggestion;
  if (!p?.sel || !s) return null;
  const row = reviewRows(server.meals.settings)[p.sel.row];
  const cell = row && rowCells(s, row).find((c) => p.sel.col >= c.col && p.sel.col < c.col + c.span);
  return cell ? { row, cell, s } : null;
}

/** Change the selected cell on every day it covers: `next(item)` → the item to put there. */
async function changeCell(next) {
  const x = selectedCell();
  if (!x) return;
  try {
    for (const day of x.cell.days) {
      const items = x.s.days[day]?.[x.row.slot] ?? [];
      const it = rowItem(x.s.days, day, x.row);
      const out = it ? replaceItem(items, it, next(it)) : [...items, next(null)];
      await mealsCall('PUT', `/suggestion/days/${day}/${x.row.slot}`, { items: out });
    }
  } catch { mealsFailed(); }
}

// ---- the plan sheet's Week view (ASC-100, web/plannerview.js weekBoard) --------------
//
// A card covers one or more days (a repeat is one wide card), so a change from
// its drawer is a set per day, undone together.

/** The board's week card the drawer is on. */
function weekCell() {
  const mv = server?.meals;
  if (!sheet?.wsel || !mv) return null;
  const s = { week: sheet.week, days: mv.days ?? {} };
  const row = weekRows(mv.settings, s.days, s.week)[sheet.wsel.row];
  const cell = cellAt(s, row, sheet.wsel.col);
  return cell?.item ? { row, cell } : null;
}

/** Change every day a card covers: `fn(items, index)` gives a day's new slot, or null to leave it. */
async function changeWeekCell(fn, toast) {
  const x = weekCell();
  if (!x) return;
  const mv = server?.meals;
  const changes = x.cell.days.map((day, k) => {
    const before = slotItems(mv?.days, day, x.row.slot);
    return { day, before, items: fn(before, x.cell.indexes[k]) };
  }).filter((c) => c.items);
  if (!changes.length) return;
  const slot = x.row.slot;
  try {
    for (const c of changes) await mealsCall('PUT', `/days/${c.day}/${slot}`, { items: c.items });
    if (toast) {
      showToast({
        ok: true, ...toast,
        undo: async () => { try { for (const c of changes) await mealsCall('PUT', `/days/${c.day}/${slot}`, { items: c.before }); } catch { mealsFailed('Couldn’t undo that'); } },
      });
    }
  } catch { mealsFailed(); }
}

async function weekAction(action, el) {
  if (sheet?.kind !== 'meals') return;
  const mv = server?.meals;
  switch (action) {
    case 'mw-sel': {
      const next = { row: Number(el.dataset.row), col: Number(el.dataset.col) };
      sheet.wsel = sheet.wsel && sheet.wsel.row === next.row && sheet.wsel.col === next.col ? null : next;
      break;
    }
    case 'mw-unsel': sheet.wsel = null; break;
    case 'mw-portion': {
      const who = el.dataset.who, dir = Number(el.dataset.dir);
      await changeWeekCell((items, i) => { const next = items[i] && stepPortion(items[i], who, dir); return next ? items.map((x, k) => (k === i ? next : x)) : null; });
      return;
    }
    case 'mw-swap': {
      const x = weekCell();
      if (!x) return;
      const name = mealOf(mv, el.dataset.id)?.name ?? 'It';
      const forWho = x.row.who && x.cell.item.who.length > 1 ? ` for ${person(x.row.who).name}` : '';
      await changeWeekCell((items, i) => swapInRow(items, i, x.row, el.dataset.id), { title: `${name}${forWho}`, sub: `${SLOT_LABEL[x.row.slot]} · ${x.cell.days.length > 1 ? `${dayShort(x.cell.days[0])} – ${dayShort(x.cell.days[x.cell.days.length - 1])}` : dayShort(x.cell.days[0])}` });
      return;
    }
    case 'mw-off': {
      const x = weekCell();
      if (!x) return;
      const name = mealOf(mv, x.cell.item.mealId)?.name ?? 'It';
      const forWho = x.row.who && x.cell.item.who.length > 1 ? ` for ${person(x.row.who).name}` : '';
      sheet.wsel = null;
      renderSheet(true);
      await changeWeekCell((items, i) => takeOffRow(items, i, x.row), { title: `${name} taken off${forWho}`, sub: `${SLOT_LABEL[x.row.slot]} · ${x.cell.days.map((d) => dayShort(d).slice(0, 3)).join(', ')}` });
      return;
    }
    case 'mw-pick': {
      // One day only: the full picker, swapping this meal (for this person on their row).
      const x = weekCell();
      if (!x || x.cell.days.length !== 1) return;
      const day = x.cell.days[0], index = x.cell.indexes[0];
      sheet.pick = { day, slot: x.row.slot, who: x.row.who ? [x.row.who] : [...x.cell.item.who], page: 0, swap: { index, mealId: x.cell.item.mealId } };
      break;
    }
    default: return;
  }
  renderSheet(true);
}

async function plannerAction(action, el) {
  if (sheet?.kind !== 'meals') return;
  const mv = server?.meals;
  if (action === 'mp-open') { openPlanner(sheet.week); return renderSheet(true); }
  const p = sheet.planner;
  if (!p) return;
  switch (action) {
    case 'mp-back': sheet.planner = null; break;
    case 'mp-week': p.week = el.dataset.week; p.sel = null; break;
    case 'mp-start': p.start = el.dataset.start; break;
    case 'mp-ask': p.asks = p.asks.includes(el.dataset.ask) ? p.asks.filter((a) => a !== el.dataset.ask) : [...p.asks, el.dataset.ask]; break;
    case 'mp-settings': p.screen = 'settings'; break;
    case 'mp-unsettings': p.screen = 'plan'; break;
    case 'mp-go': case 'mp-redo': {
      if (mealBusy.ask) return;
      mealBusy.ask = true;
      renderSheet(true);
      try {
        await mealsCall('POST', '/suggest', action === 'mp-redo' ? { week: p.week, redo: true } : { week: p.week, start: p.start, asks: p.asks });
        p.sel = null;
      } catch { mealsFailed('Couldn’t ask Eva'); }
      finally { mealBusy.ask = false; renderSheet(true); }
      return;
    }
    case 'mp-never': {
      try { await mealsCall('DELETE', '/suggest'); } catch { mealsFailed(); }
      return;
    }
    case 'mp-copy': {
      const to = p.week, from = addDays(to, -7);
      if (mealBusy.copy) return;
      mealBusy.copy = true;
      renderSheet(true);
      try {
        const { previous } = await mealsCall('POST', '/copy', { from, to });
        sheet.planner = null;
        sheet.week = to;
        sheet.day = weekDays(to).includes(todayKey()) ? todayKey() : to;
        showToast({ ok: true, title: 'Copied last week', sub: 'Tap a meal to swap it', undo: () => mealsCall('PUT', `/weeks/${to}`, { days: previous }).catch(() => mealsFailed('Couldn’t undo that')) });
      } catch (e) { mealsFailed(e.message === 'nothing planned that week to copy' ? 'Nothing to copy' : 'Couldn’t copy last week'); }
      finally { mealBusy.copy = false; renderSheet(true); }
      return;
    }
    case 'mp-use': {
      if (mealBusy.approve) return;
      mealBusy.approve = true;
      renderSheet(true);
      const week = p.week;
      try {
        await mealsCall('POST', '/suggestion/approve');
        sheet.planner = null;
        sheet.week = week;
        sheet.day = weekDays(week).includes(todayKey()) ? todayKey() : week;
        const who = ADULTS.filter((w) => mv?.targets?.[w]).map((w) => person(w).name);
        const kids = (mv?.settings?.dinnerJoin ?? []).length ? ' and the girls’ dinners' : '';
        showToast({
          ok: true, title: `${weekName(week, todayKey())} is planned`, sub: `On the board for ${who.join(', ') || 'everyone'}${kids}`,
          undo: () => mealsCall('POST', '/suggestion/unapprove').then(() => { if (sheet?.kind === 'meals') { openPlanner(week); renderSheet(true); } }).catch(() => mealsFailed('Couldn’t undo that')),
        });
      } catch { mealsFailed(); }
      finally { mealBusy.approve = false; renderSheet(true); }
      return;
    }
    case 'mp-sel': {
      const next = { row: Number(el.dataset.row), col: Number(el.dataset.col) };
      p.sel = p.sel && p.sel.row === next.row && p.sel.col === next.col ? null : next;
      break;
    }
    case 'mp-unsel': p.sel = null; break;
    case 'mp-portion': {
      const who = el.dataset.who, dir = Number(el.dataset.dir);
      await changeCell((it) => stepPortion(it, who, dir) ?? it);
      return;
    }
    case 'mp-swap': {
      const id = el.dataset.id;
      const x = selectedCell();
      if (!x) return;
      const who = x.row.who ? [x.row.who] : togetherWho(mv?.settings, x.row.slot);
      await changeCell((it) => (it ? { ...it, mealId: id } : { mealId: id, who }));
      return;
    }
    case 'mp-pin': {
      const x = selectedCell();
      if (!x?.cell.keys.length) return;
      try { for (const key of x.cell.keys) await mealsCall('POST', '/suggestion/pin', { key, pinned: !x.cell.pinned }); } catch { mealsFailed(); }
      return;
    }
    case 'mp-want': case 'mp-unwant': {
      const x = selectedCell();
      const key = x?.cell.keys[0];
      if (!key) return;
      try {
        if (action === 'mp-want') await mealsCall('POST', '/suggestion/ask', { key, want: el.dataset.want });
        else await mealsCall('DELETE', '/suggestion/ask', { key });
      } catch { mealsFailed('Couldn’t ask Eva'); }
      return;
    }
    case 'mp-together': case 'mp-join': case 'mp-snack': {
      const st = mv?.settings;
      if (!st) return;
      let next = st;
      if (action === 'mp-together') {
        const on = el.dataset.on === '1', slot = el.dataset.slot;
        if (st.together.includes(slot) === on) return;
        next = { ...st, together: on ? ['breakfast', 'lunch', 'dinner'].filter((x) => x === slot || st.together.includes(x)) : st.together.filter((x) => x !== slot) };
      } else if (action === 'mp-join') next = toggleJoin(st, el.dataset.who);
      else {
        const n = stepSnack(st.snack?.[el.dataset.who] ?? 0, Number(el.dataset.dir));
        if (n == null) return;
        next = { ...st, snack: { ...st.snack, [el.dataset.who]: n } };
      }
      try { await mealsCall('PUT', '/settings', next); } catch { mealsFailed(); }
      return;
    }
    default: return;
  }
  renderSheet(true);
}

/** Save the add/edit form; a new meal opened from a slot also goes into that slot. */
async function saveMealForm() {
  const f = sheet?.form;
  if (!f || mealBusy.save) return;
  const b = formBody(f);
  if (typeof b === 'string') return showToast({ ok: false, title: b, sub: '', undo: null });
  mealBusy.save = true;
  renderSheet(true);
  try {
    const r = f.id ? await mealsCall('PUT', `/library/${encodeURIComponent(f.id)}`, b) : await mealsCall('POST', '/library', b);
    const id = f.id ?? r.id;
    const est = b.nutrition ? '' : ' · Eva works out the nutrition';
    if (f.addTo) {
      // The new meal isn't in server.meals until the broadcast lands, so build the slot list by hand.
      const items = addItem(slotItems(server?.meals?.days, f.addTo.day, f.addTo.slot), id, f.addTo.who) ?? null;
      if (items) await mealsCall('PUT', `/days/${f.addTo.day}/${f.addTo.slot}`, { items });
      showToast({ ok: true, title: `${b.name} · ${SLOT_LABEL[f.addTo.slot].toLowerCase()}`, sub: `${dayShort(f.addTo.day)}${est}`, undo: null });
      sheet.pick = null;
      sheet.detail = null;
    } else {
      showToast({ ok: true, title: f.id ? `${b.name} saved` : `${b.name} added`, sub: est.replace(' · ', ''), undo: null });
      if (f.id) sheet.detail = { ...(sheet.detail ?? {}), id };
    }
    sheet.form = null;
  } catch (e) {
    showToast({ ok: false, title: 'Couldn’t save the meal', sub: e.message && e.message.length < 60 ? e.message : 'Check the connection and tap Save again', undo: null });
  } finally {
    mealBusy.save = false;
    renderSheet(true);
  }
}

// The form's fields write straight into its state, so a redraw (adding an
// ingredient row) keeps what was typed. Typing counts as using the board.
$('sheet').addEventListener('input', (e) => {
  if (sheet?.kind === 'month' && sheet.edit && e.target?.dataset?.f === 'mce-title') {
    sheet.edit.draft.title = e.target.value;
    // Only the buttons depend on it: redraw on the next tap or blur, not under the fingers.
    armIdle();
    return;
  }
  const f = sheet?.form;
  const k = e.target?.dataset?.f;
  if (!f || !k) return;
  if (k === 'ing-name' || k === 'ing-grams') {
    const row = f.ingredients[Number(e.target.dataset.i)];
    if (row) {
      row[k === 'ing-name' ? 'name' : 'grams'] = e.target.value;
      // Typing a weight replaces Eva's guess; renaming the ingredient makes it a new one.
      if (row.guessed) { delete row.guessed; e.target.closest('.ml-nin')?.classList.remove('guess'); }
    }
  } else f[k] = e.target.value;
  armIdle();
});
$('sheet').addEventListener('focusin', () => armIdle());

// ---- month calendar (ASC-41) ----------------------------------------------------

/** The `month` panel (the family calendar, server/calendar.ts); the sample month until the server has one. */
function monthEntries() {
  const p = server?.panels?.month;
  if (p) return withEdits(Array.isArray(p.data) ? p.data : [], server?.edits);
  return dummyMonth(todayKey());
}

/** Tap the Today card: from the calm view this wakes the active view first. */
function openMonth() {
  if (view !== 'active') show('active');
  const today = todayKey();
  sheet = { kind: 'month', mode: 'month', ym: today.slice(0, 7), day: today };
  renderSheet();
}

/** Keep the month and the selected day together, inside last / this / next month. */
function monthTo(ym, day) {
  const today = todayKey();
  if (!monthRange(today).includes(ym)) return;
  sheet.ym = ym;
  sheet.day = day ?? (ym === today.slice(0, 7) ? today : `${ym}-01`);
}

function monthAction(action, el) {
  if (sheet?.kind !== 'month') return;
  const today = todayKey();
  const shown = () => (sheet.mode === 'week' ? `week ${sheet.day}` : `month ${sheet.ym}`);
  const before = shown();
  if (action === 'mc-mode') {
    sheet.mode = el.dataset.mode === 'week' ? 'week' : 'month';
    if (sheet.mode === 'month') monthTo(sheet.day.slice(0, 7), sheet.day);
  } else if (action === 'mc-day') {
    const day = el.dataset.day;
    if (day.slice(0, 7) === sheet.ym) sheet.day = day;
    else monthTo(day.slice(0, 7), day);
  } else if (action === 'mc-step') {
    const dir = Number(el.dataset.dir);
    if (sheet.mode === 'week') {
      sheet.day = stepWeek(sheet.day, dir, today);
      const r = monthRange(today);
      const ym = sheet.day.slice(0, 7);
      sheet.ym = r.includes(ym) ? ym : r[ym < r[0] ? 0 : 2];
    } else monthTo(stepMonth(sheet.ym, dir, today));
  }
  renderSheet();
  // A new month, week or mode fades in under the head row; picking a day in the shown month just updates.
  if (shown() !== before) $('sheet').querySelector('.mc-body')?.classList.add('is-in');
}

// ---- editing an event and its alarms (ASC-168, web/alarms.js) ---------------------
//
// A row in the month sheet's day list opens the editor. Alarms save at once to
// /api/alarms (shown straight away; a failed save puts them back). An event's
// title, day and time go to /api/edits, and the server writes them to the
// family calendar; the board lays the change over the feed until it shows it.

let editBusy = false;

/** The entry a key names, as the sheet shows it (edits laid over), else the routine's. */
function editorTarget(key) {
  return monthEntries().find((e) => e.key === key)
    ?? (server?.panels?.routine?.data ?? []).find((r) => r?.key === key) ?? null;
}

function openEditor(key, day) {
  if (sheet?.kind !== 'month' || !key) return;
  const e = editorTarget(key);
  if (!e) return;
  const draft = draftOf({ ...e, date: e.date ?? day });
  const ed = server?.edits?.find((x) => x.key === key);
  const original = ed ? { date: ed.from.date, start: ed.from.start, end: ed.from.end ?? null, title: ed.from.title } : { ...draft };
  sheet.edit = { key, date: day, draft, original };
  renderSheet(true);
}

async function saveAlarm(e, change) {
  const before = server.alarms ?? {};
  const a = { ...alarmOf(before, e.key), ...change };
  const next = { ...before };
  if (isDefaultAlarm(a)) delete next[e.key]; else next[e.key] = { date: e.date, ...a };
  server.alarms = next;
  renderSheet(true);
  try {
    const r = await fetch('/api/alarms', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: e.key, date: e.date, ...a }) });
    if (!r.ok) throw new Error(String(r.status));
  } catch {
    server.alarms = before;
    renderSheet(true);
    showToast({ ok: false, title: 'Couldn’t save the alarm', sub: 'Check the connection and tap again', undo: null });
  }
}

async function sendEdit(e, draft, toast) {
  if (editBusy) return;
  editBusy = true;
  renderSheet(true);
  try {
    const r = await fetch('/api/edits', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(editBody(e, sheet.edit.original, draft)) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(b.error ?? String(r.status));
    if (b.edit && server) server.edits = [...(server.edits ?? []).filter((x) => x.key !== b.edit.key), b.edit];
    showToast({ ok: true, title: toast, sub: 'Saving it to the family calendar', undo: null });
  } catch (err) {
    showToast({ ok: false, title: 'Couldn’t save the change', sub: err.message && err.message.length < 60 ? err.message : 'Check the connection and tap again', undo: null });
  } finally {
    editBusy = false;
    renderSheet(true);
  }
}

function editorAction(action, el) {
  const ed = sheet?.kind === 'month' ? sheet.edit : null;
  if (!ed) return;
  const e = editorTarget(ed.key);
  const today = todayKey();
  if (action === 'mce-back' || !e) { sheet.edit = null; return renderSheet(true); }
  const dir = Number(el.dataset.dir);
  switch (action) {
    case 'mce-day': ed.draft = shiftDay(ed.draft, dir, today); break;
    case 'mce-time': ed.draft = el.dataset.field === 'end' ? shiftEnd(ed.draft, dir * TIME_STEP) : shiftStart(ed.draft, dir * TIME_STEP); break;
    case 'mce-warn': return saveAlarm(e, { warning: el.dataset.w === '' ? null : Number(el.dataset.w) });
    case 'mce-alarm': return saveAlarm(e, { alarm: el.dataset.on === '1' });
    case 'mce-save': return sendEdit(e, ed.draft, `Changed ${ed.draft.title.trim() || e.title}`);
    case 'mce-revert': ed.draft = { ...ed.original }; return sendEdit(e, ed.original, `Put back ${ed.original.title}`);
  }
  renderSheet(true);
}

function detailSheet() {
  const e = tokyoEvents()?.find((x) => x.id === sheet.id);
  if (!e) { sheet = sheet.from; return sheet ? browseSheet() : '<div class="evb"><span class="evb-sub">This event has gone from the list.</span></div>'; }
  const today = todayKey();
  const fact = (ic, text, cls = '') => `<div class="evd-fact ${cls}"><span class="ico">${icon(ic, 30, 1.9)}</span><span>${esc(text)}</span></div>`;
  const hours = hoursLine(e), place = placeLine(e);
  // The post's opening paragraph or the page's summary, whichever says more (some posts open with one line).
  const about = (e.about?.length ?? 0) >= (e.summary?.length ?? 0) ? e.about : e.summary;
  const back = sheet.from ? `<button type="button" class="pill-btn pill-neutral evd-back" data-action="sheet-back">${icon('prev', 26, 2)}All events</button>` : '';
  const where = [e.locality, 'Tokyo Cheapo'].filter(Boolean).join(' · ');
  return `<div class="evd-photo">${evPhoto(e, 96)}</div><div class="evd-body">
    <div class="evd-top">${back}<span class="eyebrow">${esc(where)}</span></div>
    <h2 class="evd-title">${esc(e.title)}</h2>
    <div class="evd-facts">${fact('calendar', dateLine(e, today))}${hours ? fact('clock', hours) : ''}${place ? fact('pin', place) : ''}${fact('yen', priceLine(e), e.price || e.free ? '' : 'unknown')}</div>
    ${about ? `<p class="evd-about">${esc(about)}</p>` : ''}
    <div class="evd-plan">${planBlock(e, today)}</div></div>`;
}

function planBlock(e, today) {
  const ps = planState(planOf(e.id));
  const busy = asking.has(e.id);
  if (ps?.state === 'added' || ps?.state === 'remove-failed') {
    return `<span class="evd-status added">${icon('check', 28, 2.6)}On the family calendar · ${esc(ps.day)}</span>
      ${ps.state === 'remove-failed' ? `<span class="evd-note">${esc(ps.label)}</span>` : ''}
      <div class="evd-actions"><button type="button" class="pill-btn pill-neutral" data-action="plan-remove" ${busy ? 'disabled' : ''}>${icon('close', 26, 2)}Take it off</button></div>`;
  }
  if (ps?.state === 'adding' || ps?.state === 'removing') {
    return `<span class="evd-status">${esc(ps.label)} · ${esc(ps.day)}</span>
      <span class="evd-note">Eva updates the family calendar in a few minutes.</span>
      ${ps.state === 'adding' ? `<div class="evd-actions"><button type="button" class="pill-btn pill-neutral" data-action="plan-remove" ${busy ? 'disabled' : ''}>Never mind</button></div>` : ''}`;
  }
  const days = dayChoices(e, today);
  if (!days.length) return '<span class="evd-status">This has finished.</span>';
  const day = days.includes(sheet.day) ? sheet.day : defaultDay(days, today);
  const chips = days.length > 1 ? `<span class="evd-k">Which day?</span><div class="evd-days">${days.map((d) =>
    `<button type="button" class="evd-day ${d === day ? 'on' : ''}" data-action="event-day" data-day="${d}">${esc(chipLabel(d))}</button>`).join('')}</div>` : '';
  const failed = ps?.state === 'add-failed' ? `<span class="evd-note">${esc(ps.label)}</span>` : '';
  return `${chips}${failed}<div class="evd-actions"><button type="button" class="pill-btn evd-go" data-action="plan-add" data-day="${day}" ${busy ? 'disabled' : ''}>${icon('plus', 28, 2.2)}${ps?.state === 'add-failed' ? 'Try again' : 'Ask Eva to add it'}</button>
    <span class="evd-note">to the family calendar${days.length > 1 ? '' : ` · ${esc(chipLabel(day))}`}</span></div>`;
}

function browseSheet() {
  const list = tokyoEvents() ?? [];
  const pg = eventPage(list, sheet.page ?? 0);
  sheet.page = pg.page;
  const today = todayKey();
  return `<div class="evb"><div class="evb-head"><h2 class="evb-title">What’s on in Tokyo</h2><span class="evb-sub">${list.length} events · from Tokyo Cheapo</span></div>
    <div class="evb-grid">${pg.items.map((e) => `<button type="button" class="evb-tile" data-action="event" data-id="${esc(e.id)}">
      <span class="wk-photo">${evPhoto(e, 48)}${evBadge(e)}</span><span class="wk-title">${esc(e.title)}</span>${
      planOf(e.id) ? evMeta(e) : `<span class="wk-meta">${esc([dateLine(e, today), e.km != null ? `${Math.round(e.km)} km` : null].filter(Boolean).join(' · '))}</span>`}</button>`).join('')}</div>
    ${pg.pages > 1 ? `<div class="evb-foot"><button type="button" class="pill-btn pill-neutral" data-action="browse-page" data-dir="-1" ${pg.page === 0 ? 'disabled' : ''}>${icon('prev', 26, 2)}Back</button>
      <span class="evb-page">Page ${pg.page + 1} of ${pg.pages}</span>
      <button type="button" class="pill-btn pill-neutral" data-action="browse-page" data-dir="1" ${pg.page === pg.pages - 1 ? 'disabled' : ''}>More${icon('next', 26, 2)}</button></div>` : ''}</div>`;
}

async function askPlan(id, body) {
  const e = tokyoEvents()?.find((x) => x.id === id);
  if (asking.has(id)) return;
  asking.add(id);
  renderSheet();
  try {
    const r = await fetch(`/api/plans/${encodeURIComponent(id)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(String(r.status));
    const title = e?.title ?? planOf(id)?.title ?? 'it';
    showToast({ ok: true, title: body.want === 'add' ? `Asked Eva to add ${title}` : `Asked Eva to take off ${title}`, sub: 'She updates the family calendar in a few minutes', undo: null });
  } catch {
    showToast({ ok: false, title: 'Couldn’t ask Eva', sub: 'Check the connection and tap again', undo: null });
  } finally {
    asking.delete(id);
    renderSheet();
  }
}

// Chores are updated in place rather than re-rendered, so a broadcast landing
// mid-animation doesn't restart the check's pop or the card's glow.
let fresh = null;          // chore id just marked done; glows while its toast is up
let choreSig = '';
function renderChores() {
  const groups = choreGroups();
  const sig = groups.map((g) => g.id + ':' + g.items.map((c) => c.id + '/' + c.title + '/' + c.icon).join(',')).join('|');
  const cols = $('kid-cols');
  if (sig !== choreSig) {
    choreSig = sig;
    cols.innerHTML = groups.length ? groups.map((g) => `<div class="kid" data-who="${esc(g.id)}">
        <div class="kid-head">${avatar(g.id, 64, 24)}<div class="who"><span class="name">${esc(g.p.name)}</span><span class="status"></span></div><span class="star-slot" style="margin-left:auto"></span></div>
        <div class="segs"></div>
        <div class="kid-grid">${g.items.map((c) => `<button type="button" class="chore" data-action="chore" data-id="${esc(c.id)}">
          <span class="chore-icon">${icon(c.icon ?? 'chores', 36)}</span><span class="chore-label">${esc(c.title)}</span>
          <span class="chore-check" aria-hidden="true">${icon('check', 22, 3)}</span></button>`).join('')}</div>
        ${person(g.id).kid ? '<div class="pay"></div>' : ''}</div>`).join('')
      : '<div class="kid-empty">No chores yet — Eva hasn\'t sent any.</div>';
  }
  let total = 0, done = 0;
  for (const g of groups) {
    total += g.items.length; done += g.n;
    const col = cols.querySelector(`.kid[data-who="${CSS.escape(g.id)}"]`);
    if (!col) continue;
    const st = col.querySelector('.status');
    st.textContent = g.all ? 'All done' : `${g.n} of ${g.items.length} done`;
    st.classList.toggle('all', g.all);
    const slot = col.querySelector('.star-slot');
    if (g.all && !slot.firstChild) slot.innerHTML = `<span class="kid-star">${star(26)}</span>`;
    if (!g.all) slot.innerHTML = '';
    col.querySelector('.segs').innerHTML = g.items.map((c) => `<span class="${c.done ? 'on' : ''}"></span>`).join('');
    for (const c of g.items) {
      const btn = col.querySelector(`.chore[data-id="${CSS.escape(c.id)}"]`);
      btn.classList.toggle('is-done', c.done);
      btn.classList.toggle('is-fresh', c.done && fresh === c.id);
      btn.setAttribute('aria-pressed', String(c.done));
    }
    const pay = col.querySelector('.pay');
    if (pay) pay.innerHTML = payRow(g);
  }
  $('act-total').textContent = total ? `${done} of ${total} done` : '';
}

function payRow(g) {
  const bal = server?.balances?.[g.id];
  const owe = bal?.owed ?? 0, last = bal?.lastPaidAt ?? null;
  const can = owe > 0;
  let color, a;
  if (can) { color = 'var(--warm)'; a = `${yen(owe)} to pay`; }
  // Paid more than earned (Eva recorded extra): show the credit, never "Paid up".
  else if (owe < 0) { color = 'var(--ink-muted)'; a = `${yen(-owe)} credit`; }
  else if (last != null) { color = 'var(--success)'; a = 'Paid up'; }
  else { color = 'var(--ink-muted)'; a = 'Nothing owed'; }
  const b = last != null ? `Last paid ${paidDate(last)}` : 'Not paid yet';
  return `<span style="display:flex;color:${color}">${icon('pay', 30)}</span>
    <div class="txt"><span class="a" style="color:${color}">${a}</span><span class="b">${b}</span></div>
    ${can ? `<button type="button" class="pill-btn pill-warm" data-action="pay" data-who="${esc(g.id)}">Mark paid</button>` : ''}`;
}

// ---- render: night -------------------------------------------------------------

function renderNight() {
  const w = content('weather')?.night;
  $('night-weather').innerHTML = w ? `<span style="display:flex">${icon(weatherIcon(w.cond)[0], 30)}</span><span>${esc(w.text)}</span>` : '';
  // Tomorrow's first commitment. `tomorrow` is a list of events now; the older
  // `{at, title}` shape still reads.
  const raw = content('tomorrow');
  const first = Array.isArray(raw)
    ? raw.map(normEvent).filter((e) => !e.allDay && e.start != null).sort((a, b) => a.start - b.start)[0]
    : null;
  const tm = first ? { at: fmtMin(first.start), title: `Tomorrow · ${first.title}` } : raw?.at ? raw : null;
  $('night-tomorrow').innerHTML = tm ? `<span class="num">${esc(tm.at)}</span><span>${esc(tm.title)}</span>` : '';
}

// ---- the Santa tracker (CLAUDE.md "Santa tracker"; web/santa.js, web/santaview.js) -----
//
// From the evening of 23 December to the end of the 25th the countdown tile is
// Santa's: tap it for the full screen, the workshop until he takes off and the
// world map after. Overnight he crosses a dim map on the night view. All of it
// is worked out from the clock; the server knows nothing about it.

const santaNow = () => santaAt(now().getTime());
const SANTA_OPEN_MS = 5 * 60_000;      // the full screen closes itself after this long untouched
let santaTimer = null;

const santaOpen = () => !$('santa').hidden;
function openSanta() {
  if (!santaNow()) return;
  $('santa').hidden = false;
  drawSanta();
  holdSanta();
}
function holdSanta() {
  clearTimeout(santaTimer);
  santaTimer = setTimeout(closeSanta, SANTA_OPEN_MS);
}
function closeSanta() {
  clearTimeout(santaTimer);
  $('santa').hidden = true;
  $('santa').innerHTML = '';
  delete $('santa').dataset.phase;
}

/** Bring whatever is showing him up to this second. Draws a scene once, then only moves and rewords it. */
function drawSanta() {
  const s = santaNow();
  const ms = now().getTime();
  if (santaOpen()) {
    if (!s) closeSanta();
    else {
      const el = $('santa');
      if (el.dataset.phase !== s.phase) { el.innerHTML = sceneHtml(s, ms); el.dataset.phase = s.phase; }
      updateScene(el, s, ms);
    }
  }
  if (view !== 'night') return;
  const flying = s != null && s.phase !== 'packing';
  const map = $('santa-night');
  $('night').classList.toggle('has-santa', flying);
  if (flying && map.hidden) map.innerHTML = nightHtml(s);
  if (!flying && !map.hidden) map.innerHTML = '';
  map.hidden = !flying;
  if (flying) updateScene(map, s, ms);
  const line = $('night-santa');
  line.hidden = !s;
  if (s) {
    const w = santaWords(s, ms);
    const html = `<span>${esc(w.night)}</span><span class="sub">${esc(w.nightSub)}</span>`;
    if (line.dataset.html !== html) { line.innerHTML = html; line.dataset.html = html; }
    $('night').classList.toggle('santa-here', s.japan === 'now');
  }
}

// ---- New Year (CLAUDE.md "New Year"; web/newyear.js, web/newyearview.js) ----------
//
// From 26 December to 3 January the countdown tile is New Year's: tap it for
// the full screen (the shrine, midnight going round the world, everyone's
// omikuji). At 23:59 on the 31st the full screen opens by itself for the last
// minute, ticks the last ten seconds and plays the party at midnight. Bells
// rung and fortunes drawn are kept in this browser, per year.

const nyNow = () => newYearAt(now().getTime());
const NY_OPEN_MS = 5 * 60_000;         // closes itself after this long untouched (never mid-countdown or mid-party)
let nyTimer = null;
let nyTab = 'shrine';
let nyLastSec = 0;                     // the last of the final seconds that ticked
const nyOpen = () => !$('newyear').hidden;

function nyStore(year) {
  try {
    const s = JSON.parse(localStorage.getItem('wallboard.newyear') ?? 'null');
    if (s?.year === year) return { year, bells: Number(s.bells) || 0, drawn: Array.isArray(s.drawn) ? s.drawn : [], auto: !!s.auto };
  } catch {}
  return { year, bells: 0, drawn: [], auto: false };
}
function nySave(st) { try { localStorage.setItem('wallboard.newyear', JSON.stringify(st)); } catch {} }

const NY_SOUNDS = new Map();
function nySound(name) {
  if (q.get('sound') === 'off') return;
  try {
    let url = NY_SOUNDS.get(name);
    if (!url) { url = URL.createObjectURL(new Blob([wav(renderCue(name))], { type: 'audio/wav' })); NY_SOUNDS.set(name, url); }
    // A new gong rings over the last one, as a real bell would; other sounds stop whatever is playing.
    if (name !== 'gong') playing?.pause();
    const a = new Audio(url);
    if (name !== 'gong') playing = a;
    a.play().catch(() => {});
  } catch {}
}

function openNy(tab = 'shrine') {
  if (!nyNow()) return;
  nyTab = tab;
  $('newyear').hidden = false;
  delete $('newyear').dataset.key;
  drawNy();
  holdNy();
}
function holdNy() {
  clearTimeout(nyTimer);
  nyTimer = setTimeout(() => {
    const n = nyNow();
    if (n && (n.phase === 'final' || n.phase === 'party')) holdNy();
    else closeNy();
  }, NY_OPEN_MS);
}
function closeNy() {
  clearTimeout(nyTimer);
  $('newyear').hidden = true;
  $('newyear').innerHTML = '';
  delete $('newyear').dataset.key;
}
function nyTabTo(tab) { nyTab = tab; drawNy(); }

function nyRingBell() {
  const n = nyNow();
  if (!n) return;
  nyRing($('newyear'));
  if (n.phase === 'new' || n.phase === 'party') return nySound('suzu');
  const st = nyStore(n.year);
  st.bells += 1;
  nySave(st);
  nySound('gong');
  nyUpdate($('newyear'), n, now().getTime(), st.bells);
}

function nyDraw(who) {
  const n = nyNow();
  if (!n) return;
  const st = nyStore(n.year);
  const col = document.querySelector(`#newyear .nf-col[data-who="${CSS.escape(who)}"]`);
  if (!col) return;
  const fresh = !st.drawn.includes(who);
  if (fresh) { st.drawn.push(who); nySave(st); }
  // A drawn slip, tapped again, draws again: the same fortune, shaken out of the box once more.
  col.outerHTML = fortuneCol(who, n.year, ORDER.indexOf(who), true, true);
  nySound('suzu');
}

/** Bring whatever shows New Year up to this second: the full screen, the night line, the last minute. */
function drawNy() {
  const n = nyNow();
  const ms = now().getTime();
  const el = $('newyear');
  if (n) {
    const st = nyStore(n.year);
    // The last minute opens the full screen by itself, once a year: closing it is respected.
    if (n.phase === 'final' && !st.auto) {
      st.auto = true;
      nySave(st);
      if (!nyOpen()) openNy('shrine');
    }
    if (nyOpen()) {
      const key = nySceneKey(n, nyTab);
      if (el.dataset.key !== key) { el.innerHTML = nySceneHtml(n, nyTab, st.drawn); el.dataset.key = key; }
      nyUpdate(el, n, ms, st.bells);
      if (n.phase === 'final') {
        const sec = secondsLeft(n.left);
        if (sec <= 10 && sec !== nyLastSec) nySound('tick');
        nyLastSec = sec;
      } else if (n.phase === 'party' && nyLastSec) {
        nyLastSec = 0;
        if (ms - n.midnight < 5_000) nySound('fanfare');
      }
    }
  } else if (nyOpen()) closeNy();

  const line = $('night-ny');
  if (view !== 'night' || !line) return;
  line.hidden = !n;
  if (n) {
    const w = nyWords(n, ms);
    const html = `<span>${esc(w.night)}</span><span class="sub">${esc(w.nightSub)}</span>`;
    if (line.dataset.html !== html) { line.innerHTML = html; line.dataset.html = html; }
  }
}

// Night burn-in: the block jumps somewhere new every 10 minutes.
function moveNight() {
  const el = $('night-block');
  // Santa's map fills the night, so nothing can jump: the whole picture shifts a little instead.
  const r = () => Math.round(Math.random() * 32 - 16);
  $('night').style.setProperty('--night-shift', `${r()}px, ${r()}px`);
  el.style.opacity = '0';
  setTimeout(() => {
    el.style.left = `${120 + Math.round(Math.random() * (stageW - 1020))}px`;
    // Eva hangs under the block now, so keep the whole stack on screen.
    el.style.top = `${100 + Math.round(Math.random() * Math.max(0, 1080 - 160 - el.offsetHeight))}px`;
    el.style.opacity = '1';
  }, 1600);
}

function renderAll() {
  if (view === 'ambient') renderAmbient();
  else if (view === 'active') { renderActive(); renderSheet(); }
  else if (view === 'night') renderNight();
  drawSanta();
  drawNy();
  syncEva();
  // Eva's bubble takes its height in the right column only now, so measure again.
  if (view === 'active') fitWeekend();
  chimeCheck();
}

// ---- event alarms (ASC-32 chimes; two stages ASC-167, web/chime.js + web/eventalert.js;
// sounds ASC-124, web/sounds.js) ----------------------------------------------------
//
// For every timed thing on the board (school run, bedtime, each calendar event):
// a gentle warning 15 minutes before, a sound plus a banner that slides in and
// the Next-up card turning warm; then the alarm at its start, a louder sound and
// a full-screen card until someone taps it. Which sound and how loud is the
// family's, per alarm type (the Sound sheet, `server.sound`). Each plays once per
// thing per day; what has played is kept in localStorage so a redeploy's reload
// doesn't replay it. Never at night.
// Silk only lets audio start after a tap, which the keep-alive's first tap
// already gives the page; a cue the browser refuses is still marked played, so
// it can't go off stale when someone finally touches the board.

const CUES = new Map();   // "sound@level" → object URL; a handful at most
function alarmUrl(sound, level) {
  const key = `${sound}@${level}`;
  let url = CUES.get(key);
  if (!url) {
    url = URL.createObjectURL(new Blob([wav(renderAlarm(sound, level))], { type: 'audio/wav' }));
    CUES.set(key, url);
    // Old previews from the Sound sheet: let them go.
    if (CUES.size > 12) { const [k, u] = CUES.entries().next().value; CUES.delete(k); URL.revokeObjectURL(u); }
  }
  return url;
}
let playing = null;   // the sound now playing, stopped by the next one so previews never pile up
function playSound(sound, level) {
  try {
    playing?.pause();
    const a = new Audio(alarmUrl(sound, level));
    a.volume = 1;
    playing = a;
    a.play().catch(() => {});
  } catch {}
}
/** Play the cue ('warning' | 'alarm') an alarm of this type gets. */
function playCue(name, type = 'event') {
  const { sound, level } = resolveSound(server?.sound, type, stageOf(name));
  playSound(sound, level);
}

function loadPlayed(day) {
  try {
    const s = JSON.parse(localStorage.getItem('wallboard.chimes') ?? 'null');
    if (s?.day === day && Array.isArray(s.played)) return new Set(s.played);
  } catch {}
  return new Set();
}
let chimes = { day: null, played: new Set() };

function chimeCheck() {
  if (q.get('sound') === 'off') return;
  const d = now();
  const day = dayKey(d);
  if (chimes.day !== day) chimes = { day, played: loadPlayed(day) };
  if (isNight(d) || !server) return;
  // Only real events ring: never one the dummy content is standing in for.
  const items = timedItems().filter((e) => server.panels?.[e.source]).map((e) => ({ ...e, key: `${e.id}@${e.start}` }));
  const { cue, items: hit, mark } = cueFor(items, minutesOfDay(d), chimes.played);
  if (!cue) return;
  mark.forEach((m) => chimes.played.add(m));
  try { localStorage.setItem('wallboard.chimes', JSON.stringify({ day, played: [...chimes.played] })); } catch {}
  playCue(cue, typeOf(hit[0].id));
  showAlert(cue, hit, hit[0].start - minutesOfDay(d));
}

// The visual half. The warning is a banner that never takes a tap and leaves by
// itself; the alarm covers the board until it is tapped (or ALARM_SHOW_MS).
let alertTimer = null;
function showAlert(cue, items, mins) {
  const el = $('ev-alert');
  clearTimeout(alertTimer);
  const who = ORDER.filter((id) => items.some((e) => e.who?.includes(id)));
  for (const e of items) for (const id of e.who ?? []) if (!who.includes(id)) who.push(id);
  const big = cue === 'alarm';
  const avs = who.map((id) => avatar(id, big ? 72 : 52, big ? 30 : 20)).join('');
  el.className = `ev-alert ev-${cue}`;
  el.innerHTML = alertHtml(cue, alertText(items, Math.max(0, mins)), avs);   // fresh elements: the entrance replays
  el.hidden = false;
  alertTimer = setTimeout(hideAlert, big ? ALARM_SHOW_MS : WARNING_SHOW_MS);
}
function hideAlert() {
  clearTimeout(alertTimer);
  const el = $('ev-alert');
  el.hidden = true;
  el.innerHTML = '';
}
/** Try one from the console or the URL: the next timed thing (or a made-up one), as if it were time. */
function testAlert(cue = 'alarm') {
  const t = minutesOfDay(now());
  const next = timedItems().filter((e) => e.start > t).sort((a, b) => a.start - b.start)[0]
    ?? { id: 'test', start: t, who: ['mariko', 'sarina'], icon: 'clock', label: 'Next up', title: 'Swimming' };
  playCue(cue, typeOf(next.id));
  showAlert(cue, [next], cue === 'alarm' ? 0 : WARN_MIN);
}

// ---- Eva (CLAUDE.md "Eva bubble") ----------------------------------------------
//
// One message, shown in up to three places: peeking on the calm view, under the
// bubble in the active view, asleep (no bubble) at night. The spots own their
// DOM and change it only when the message or her face changes, so the board's
// frequent re-renders never cut a blink or a pop short.

const EVA = {
  ambient: new EvaSpot($('amb-eva'), $('amb-bubble'), { size: 170, peek: true }),
  active: new EvaSpot($('act-eva'), $('act-bubble'), { size: 104, peek: true }),
  night: new EvaSpot($('night-eva'), null, { size: 130, theme: 'dark' }),
};
const BLINK_MIN = 6_000, BLINK_RAND = 14_000;   // a blink every 6–20 s while awake
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let evaShown;              // signature of the message on screen; undefined until first paint
let evaMsg = null;
let evaArriving = false;   // inside the ~1.2 s excited reaction to a new message
let evaTimers = [];

/** The pushed `eva` panel, else the old `note` one. Absent means nothing to say. */
function evaCurrent() {
  const p = server?.panels?.eva ?? server?.panels?.note;
  if (p) return evaMessage(p.data);
  return q.get('eva') === 'new' ? evaMessage(DUMMY.eva) : null;
}

const evaExpr = (spot) => spot === EVA.night ? 'sleepy'
  : evaArriving || Date.now() < partyUntil || Date.now() < hanamaruUntil ? 'excited'
  : evaMsg?.mood ?? 'happy';

function evaFace() {
  for (const spot of Object.values(EVA)) spot.setExpr(evaExpr(spot));
}

function syncEva() {
  const m = evaCurrent();
  const sig = evaSig(m);
  if (evaShown === undefined) {           // first paint: no fanfare
    // Wait for the server's first state, or every page load would "arrive".
    if (!server && q.get('eva') !== 'new') return evaFace();
    evaShown = sig;
    evaMsg = m;
    for (const spot of Object.values(EVA)) spot.setMessage(m);
  } else if (sig !== evaShown) evaArrive(m);
  evaFace();
}

/** A new message: old bubble fades → excited hop → new bubble pops → blink → mood. */
function evaArrive(m) {
  evaShown = evaSig(m);
  evaMsg = m;
  for (const t of evaTimers) clearTimeout(t);
  const spot = EVA[view];
  // Only the view on screen performs; the others just take the new text.
  for (const s of Object.values(EVA)) if (s !== spot) s.setMessage(m);
  if (!spot?.bubble || !m) { spot?.setMessage(m); evaArriving = false; return evaFace(); }
  const still = reduceMotion();
  evaArriving = true;
  evaFace();
  spot.fadeOut();
  if (!still) spot.hop();
  evaTimers = [
    setTimeout(() => spot.setMessage(m, { pop: !still }), still ? 0 : 150),
    setTimeout(() => { if (!still) spot.blink(); }, 1100),
    setTimeout(() => { evaArriving = false; evaFace(); }, 1200),
  ];
}

function evaBlinkLoop() {
  setTimeout(() => {
    if (!reduceMotion() && !evaArriving && document.visibilityState === 'visible') EVA[view]?.blink(Math.random() < 0.2);
    evaBlinkLoop();
  }, BLINK_MIN + Math.random() * BLINK_RAND);
}

/** ?eva=new and wb.evaNew(): play the arrival again with whatever is showing. */
function evaReplay() {
  evaShown = '\u0000';
  syncEva();
}

// ---- clock -------------------------------------------------------------------

let lastMinute = -1;
function tick() {
  const d = now();
  const set = (k, v) => document.querySelectorAll(`[data-clock="${k}"]`).forEach((el) => { if (el.textContent !== v) el.textContent = v; });
  set('time', fmtHM(d));
  set('date', `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`);
  set('weekday', WEEKDAYS[d.getDay()]);
  set('daymonth', `${d.getDate()} ${MONTHS[d.getMonth()]}`);
  const m = minutesOfDay(d);
  if (m !== lastMinute) {
    lastMinute = m;
    applyTheme(true);
    applyHoliday();
    // Day/night handover happens on its own, but never yanks the active view from under a finger.
    if (view !== 'active' && view !== resting()) show(resting());
    else renderAll();
  } else {
    if (santaOpen() || view === 'night') drawSanta();
    drawNy();
  }
}

// ---- toast + undo ------------------------------------------------------------

let toastTimer = null;
let undoFn = null;
function showToast({ ok, title, sub, undo }) {
  const t = $('toast');
  clearTimeout(toastTimer);
  undoFn = undo;
  t.classList.toggle('ok', ok);
  $('toast-chip').innerHTML = icon('check', 30, 3);
  $('toast-title').textContent = title;
  $('toast-sub').textContent = sub;
  const btn = t.querySelector('.toast-undo');
  btn.innerHTML = `${icon('undo', 28, 2)}Undo`;
  btn.hidden = !undo;
  // Restart the rise and drain animations for back-to-back taps.
  t.hidden = true; void t.offsetWidth; t.hidden = false;
  const bar = $('toast-timer');
  bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
  toastTimer = setTimeout(hideToast, TOAST_MS);
}
function hideToast() {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
  undoFn = null;
  if (fresh) { fresh = null; if (view === 'active') renderChores(); }
}

// ---- actions -----------------------------------------------------------------

async function setChore(id, done) {
  pending.set(id, done);
  renderChores();
  try {
    const r = await fetch(`/api/chores/${encodeURIComponent(id)}`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done }),
    });
    if (!r.ok) throw new Error(String(r.status));
    if (server?.chores.find((c) => c.id === id)?.done === done) pending.delete(id);
  } catch {
    pending.delete(id);
    if (fresh === id) fresh = null;
    renderChores();
    showToast({ ok: false, title: 'Couldn’t save that', sub: 'Check the connection and tap again', undo: null });
  }
}

function tapChore(id) {
  const c = chores().find((x) => x.id === id);
  if (!c) return;
  const next = !c.done;
  fresh = next ? id : null;
  setChore(id, next);
  if (isHanamaru(c)) { if (next) hanamaru(person(c.who).name); else endHanamaru(); }
  const g = choreGroups().find((x) => x.items.some((i) => i.id === id));
  showToast({
    ok: next,
    title: `${c.title} — ${next ? 'done' : 'back to to-do'}`,
    sub: `${g.p.name} · ${g.all ? 'all done for today' : `${g.n} of ${g.items.length}`}`,
    undo: () => { fresh = null; setChore(id, !next); if (next && isHanamaru(c)) endHanamaru(); },
  });
}

// ---- hanamaru (ASC-166, web/hanamaru.js) ---------------------------------------
//
// Ticking the hanamaru homework done draws a teacher's 花丸 over the whole
// screen with a happy jingle. The overlay never takes a tap (pointer-events:
// none), so the toast's Undo stays live under it; Undo, or un-ticking, ends it.

let hanamaruUntil = 0;
let hanamaruTimer = null;
let jingleUrl = null;
function hanamaru(name) {
  const el = $('hm-party');
  clearTimeout(hanamaruTimer);
  hanamaruUntil = Date.now() + HANAMARU_MS;
  el.innerHTML = hanamaruHtml(name);                    // fresh elements: a second tick replays from the start
  el.hidden = false;
  evaFace();
  if (q.get('sound') !== 'off') {
    try {
      jingleUrl ??= URL.createObjectURL(new Blob([wav(renderJingle())], { type: 'audio/wav' }));
      playing?.pause();
      const a = new Audio(jingleUrl);
      playing = a;
      a.play().catch(() => {});
    } catch {}
  }
  hanamaruTimer = setTimeout(endHanamaru, HANAMARU_MS);
}
function endHanamaru() {
  if (!hanamaruUntil) return;
  clearTimeout(hanamaruTimer);
  hanamaruUntil = 0;
  $('hm-party').hidden = true;
  $('hm-party').innerHTML = '';
  if (playing && jingleUrl && playing.src === jingleUrl) playing.pause();
  evaFace();
}

// One Mark paid in flight per person: a second tap while the first is pending
// does nothing. The server also refuses (409) any amount that isn't what is owed.
const paying = new Set();
async function pay(who) {
  const amount = owedYen(who);
  if (amount <= 0 || paying.has(who)) return;
  paying.add(who);
  try {
    const r = await fetch(`/api/pay/${encodeURIComponent(who)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount }),
    });
    if (r.status === 409) {
      showToast({ ok: false, title: 'Balance changed', sub: 'Nothing was recorded · check the new amount', undo: null });
      return;
    }
    if (!r.ok) throw new Error(String(r.status));
    const { id } = await r.json();
    showToast({
      ok: true, title: `Paid ${person(who).name} ${yen(amount)}`, sub: 'Eva will note it',
      undo: () => cancelPayment(id),
    });
  } catch {
    showToast({ ok: false, title: 'Couldn’t save that', sub: 'Check the connection and tap again', undo: null });
  } finally {
    paying.delete(who);
  }
}

async function cancelPayment(id) {
  try {
    const r = await fetch(`/api/cancel/${encodeURIComponent(id)}`, { method: 'POST' });
    if (!r.ok) throw new Error(String(r.status));
  } catch {
    // No "tap again": the undo button is gone with the toast, so there is nothing to tap.
    showToast({ ok: false, title: 'Couldn’t undo the payment', sub: 'The payment still stands · check the connection', undo: null });
  }
}

$('stage').addEventListener('pointerdown', () => { if (view === 'active') armIdle(); if (santaOpen()) holdSanta(); if (nyOpen()) holdNy(); });
$('stage').addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'wake': return show('active', { dim: view === 'night' });
    case 'celebrate': return celebrate();
    case 'santa': return openSanta();
    case 'santa-close': return closeSanta();
    case 'santa-gift': return tossGift($('santa'));
    case 'ny': return openNy();
    case 'ny-close': return closeNy();
    case 'ny-tab': return nyTabTo(el.dataset.tab);
    case 'ny-ring': return nyRingBell();
    case 'ny-draw': return nyDraw(el.dataset.who);
    case 'alarm-off': return hideAlert();
    case 'week': return party('week', 'confetti');
    case 'weather': return rotateWeather();
    case 'home': return show(resting());
    case 'chore': return tapChore(el.dataset.id);
    case 'pay': return pay(el.dataset.who);
    case 'undo': { const u = undoFn; hideToast(); if (u) u(); return; }
    case 'event': return openEvent(el.dataset.id);
    case 'month': return openMonth();
    case 'sound': sheet = { kind: 'sound', type: 'default', stage: 'first' }; return renderSheet();
    case 'meals': {
      openMeals();
      // Eva's draft waiting: straight into it.
      if (draftCard(server?.meals, todayKey())) { openPlanner(); renderSheet(true); }
      return;
    }
    case 'mc-mode': case 'mc-day': case 'mc-step': return monthAction(el.dataset.action, el);
    case 'mc-ev': return openEditor(el.dataset.key, el.dataset.day);
    case 'events': sheet = { kind: 'browse', page: 0 }; return renderSheet();
    case 'browse-page': sheet.page += Number(el.dataset.dir); return renderSheet();
    case 'sheet-back': sheet = sheet?.from ?? null; return renderSheet();
    case 'sheet-close': sheet = null; return renderSheet();
    case 'event-day': sheet.day = el.dataset.day; return renderSheet();
    case 'plan-add': return askPlan(sheet.id, { want: 'add', day: el.dataset.day });
    case 'plan-remove': return askPlan(sheet.id, { want: 'remove' });
    default:
      if (el.dataset.action.startsWith('snd-')) return soundAction(el.dataset.action, el);
      if (el.dataset.action.startsWith('mce-')) return editorAction(el.dataset.action, el);
      if (el.dataset.action.startsWith('mp-')) return plannerAction(el.dataset.action, el);
      if (el.dataset.action.startsWith('ml-')) return mealAction(el.dataset.action, el);
      if (el.dataset.action.startsWith('mw-')) return weekAction(el.dataset.action, el);
  }
});
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- live connection ---------------------------------------------------------

// EventSource retries by itself only after a network drop; a 502 or 401 closes
// it for good. So the board retries itself, with backoff, and a watchdog catches
// a stream that has gone silent. Policy in web/link.js (ASC-38).
let build = null;
let es = null;
let attempt = 0;           // retries since the last hello
let retryTimer = null;
let lastMessageAt = Date.now();
let offlineSince = null;   // null while connected
let reloading = false;

function connect() {
  clearTimeout(retryTimer);
  retryTimer = null;
  es?.close();
  const src = es = new EventSource('/api/events');
  lastMessageAt = Date.now();
  const alive = () => { lastMessageAt = Date.now(); };
  src.addEventListener('hello', (e) => {
    alive();
    const b = JSON.parse(e.data).build;
    if (build && b !== build) location.reload();   // redeployed: pick up the new page
    build = b;
    attempt = 0;
    offlineSince = null;
    $('offline').hidden = true;
  });
  src.addEventListener('state', (e) => {
    alive();
    server = JSON.parse(e.data);
    for (const [id, done] of pending) if (server.chores.find((c) => c.id === id)?.done === done) pending.delete(id);
    renderAll();
  });
  src.addEventListener('ping', alive);
  src.onerror = () => {
    if (src !== es) return;
    goneOffline();
    if (src.readyState === EventSource.CLOSED) retryLater();
  };
}

function goneOffline() {
  offlineSince ??= Date.now();
  $('offline').hidden = false;
}

function retryLater() {
  if (retryTimer) return;
  es?.close();
  retryTimer = setTimeout(connect, retryDelay(attempt++));
}

// Someone is using the board: the active view (unless pinned), a sheet or a toast.
const busy = () => sheet != null || santaOpen() || nyOpen() || !$('toast').hidden || (view === 'active' && resting() !== 'active');

function watchLink() {
  const t = Date.now();
  if (!retryTimer && isStale(t, lastMessageAt)) { goneOffline(); retryLater(); }
  if (!reloading && shouldReload({ now: t, offlineSince, busy: busy() })) {
    // Only reload onto a server that answers: a reload while it's down leaves
    // Silk on an error page, with no script left to retry.
    reloading = true;
    fetch('/', { cache: 'no-store' })
      .then((r) => { if (r.ok) location.reload(); })
      .catch(() => {})
      .finally(() => { reloading = false; });
  }
}

// ---- fit the stage to the screen -------------------------------------------------

// The design is 1920×1080, but Silk's toolbar eats height, so the real viewport
// is wider than 16:9. Rather than letterbox, keep the design's short side and
// stretch the long one to the screen's shape: every layout is flex, so the
// extra width lands in the gaps and columns instead of as black bars.
let stageW = 1920;
function fit() {
  const aspect = innerWidth / innerHeight;
  const w = aspect >= 16 / 9 ? Math.round(1080 * aspect) : 1920;
  const h = aspect >= 16 / 9 ? 1080 : Math.round(1920 / aspect);
  const s = innerWidth / w;
  stageW = w;
  const st = $('stage');
  st.style.width = `${w}px`;
  st.style.height = `${h}px`;
  st.style.transform = `scale(${s})`;
  if (q.get('debug')) {
    $('debug').hidden = false;
    $('debug').textContent = `viewport ${innerWidth}×${innerHeight} @${devicePixelRatio}x · stage ${w}×${h} · scale ${s.toFixed(3)} · ${navigator.userAgent.match(/Silk\/[\d.]+/)?.[0] ?? ''}`
      + ` · audio ${typeof keepAlive === 'undefined' ? '-' : keepAlive.paused ? 'paused' : 'playing'} · wakelock ${'wakeLock' in navigator ? (typeof wakeLock !== 'undefined' && wakeLock ? 'held' : 'free') : 'n/a'}`;
  }
}

// Silk's toolbar costs ~7% of the screen. Ask for fullscreen on the first tap
// (browsers only allow it inside a gesture); a reload drops it, and the next tap
// asks again. Silently does nothing where it isn't supported.
function goFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
  const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
  if (req) Promise.resolve(req.call(el)).catch(() => {});
}

// ---- keep alive ----------------------------------------------------------------
//
// The Echo Show returns to the Alexa home after a while; Amazon says Silk isn't
// meant for long-term viewing. The community workaround (keep-silk-open, used for
// Home Assistant dashboards on the Show 15) is a page that keeps playing audio, so
// Silk counts it as in use. Ours is a looped clip of true digital silence
// (all-zero samples, not just muted, since a muted element may not count as
// playing). Audio may only start inside a gesture, so it rides the same first tap as
// fullscreen; a minute timer restarts it if Alexa paused it. Screen Wake Lock is
// tried too, where Silk has it.

function silentWav(seconds = 2, rate = 8000) {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);   // samples stay zero: real silence
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

const keepAlive = new Audio(silentWav());
keepAlive.loop = true;
let keepAliveArmed = false;
let wakeLock = null;

function playSilence() {
  if (keepAliveArmed && keepAlive.paused) keepAlive.play().catch(() => {});
}

async function holdWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch {}
}

function armKeepAlive() {
  keepAliveArmed = true;
  playSilence();
  holdWakeLock();
}

setInterval(playSilence, 60_000);
// A wake lock is dropped whenever the page is hidden; take it back on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { holdWakeLock(); playSilence(); }
});

// ---- telemetry (ASC-236) ---------------------------------------------------------
//
// Why does the wall drop back to the Amazon home view? A heartbeat every minute
// and a beacon on each lifecycle change; the server records when they stop and
// what the page said last (server/telemetry.ts, GET /api/eva/board-health).
// sendBeacon, because it is the one request a page being put away still gets
// out; text/plain, because Silk may refuse a beacon with a JSON content type.

const tmSession = newSession();
const tmStarted = Date.now();
const tmLoads = countLoad(localStorage);
const tmPrev = readLast(localStorage);
let tmTouched = null;

function tmSend(kind, extra = {}) {
  const at = Date.now();
  const body = JSON.stringify(report({
    kind, session: tmSession, build, vis: document.visibilityState, startedAt: tmStarted, now: at, loads: tmLoads,
    touchedAt: tmTouched, audio: keepAliveArmed ? (keepAlive.paused ? 'paused' : 'playing') : 'off',
    wakeLock: 'wakeLock' in navigator ? (wakeLock ? 'held' : 'free') : 'n/a', ...extra,
  }));
  writeLast(localStorage, tmSession, kind, at);
  try {
    if (navigator.sendBeacon?.('/api/telemetry', new Blob([body], { type: 'text/plain' }))) return;
  } catch {}
  fetch('/api/telemetry', { method: 'POST', body, keepalive: true }).catch(() => {});
}

for (const type of ['visibilitychange', 'pagehide', 'pageshow', 'freeze', 'resume']) {
  const target = type === 'visibilitychange' || type === 'freeze' || type === 'resume' ? document : window;
  target.addEventListener(type, (e) => {
    const kind = lifecycleKind(type, document.visibilityState);
    if (kind) tmSend(kind, type === 'pagehide' || type === 'pageshow' ? { persisted: !!e.persisted } : {});
  });
}
addEventListener('pointerdown', () => { tmTouched = Date.now(); }, { capture: true, passive: true });
setInterval(() => tmSend('beat'), BEAT_MS);

addEventListener('pointerup', () => {
  goFullscreen();
  armKeepAlive();
  const test = q.get('sound');
  if ((test === 'warning' || test === 'alarm') && $('ev-alert').hidden) testAlert(test);
});

for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon, 32);
addEventListener('resize', fit);
applyTheme(false);
applyHoliday();
if (q.get('debug')) {
  setInterval(fit, 5000);   // keep the keep-alive status in the debug line fresh
  window.wb = { nextPhoto, applyTheme, evaNew: evaReplay, chime: playCue, alert: testAlert, sound: playSound,
    party: (k) => party('count', KINDS[k][2], heroHtml(k, now().getFullYear() + 1)),
    hanamaru: (who = 'mariko') => hanamaru(person(who).name) };   // wb.hanamaru('sarina')   // wb.party('christmas')   // step photos / themes / Eva from the console
}
fit();
show(resting());
tick();
setInterval(tick, 1000);
setInterval(rotate, ROTATE_MS);
loadPhotos().then(nextPhoto);
setInterval(nextPhoto, PHOTO_MS);
evaBlinkLoop();
if (q.get('eva') === 'new') setTimeout(evaReplay, 1500);
setInterval(loadPhotos, 30 * 60_000);   // the server swaps a few each hour
setInterval(moveNight, NIGHT_MOVE_MS);
connect();
setInterval(watchLink, 5_000);
tmSend('boot', { prev: tmPrev });
