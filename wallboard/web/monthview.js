// The month sheet's markup (ASC-41): HTML strings only, no DOM, so the same
// code draws the live sheet (app.js) and the sample boards in
// design/MonthCalendar.dc.html. Styles: `.mc-*` in
// styles.css, copied into the design file.
//
// view: { mode: 'month' | 'week', ym: "2026-11", day: "2026-11-26", edit? } — `day`
// is the selected day in month mode and any day of the shown week in week mode.
// `edit` (ASC-168) is the event open in the editor: { key, date, draft, original }.
//
// extra (ASC-168): { routine, alarms, nowMin, busy } — the routine's school runs
// and bedtimes (listed under each day, never as chips), the per-event alarm
// settings, the minute of today (what has passed gets no alarm controls) and
// whether a save is in flight.

import { icon } from './icons.js';
import { person } from './household.js';
import { alarmLine, alarmOf, alarmTimes, editStatus, sameDraft, toMin, warningLabel, WARNING_CHOICES } from './alarms.js';
import {
  WEEKDAY_SHORT, byDay, canStepMonth, canStepWeek, cellChips, dayLabel, monthGrid, monthLabel,
  toneOf, weekDays, weekLabel, weekLayout,
} from './month.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A chip's colours: the one person's avatar colours, or neutral when it's shared. */
function toneStyle(e) {
  const t = toneOf(e);
  if (t === 'shared') return '';
  const p = person(t);
  return ` style="background:${p.bg};color:${p.fg}"`;
}

const avatar = (id) => {
  const p = person(id);
  return `<span class="avatar" style="width:32px;height:32px;background:${p.bg};color:${p.fg};font-size:13px">${esc(p.ini)}</span>`;
};

const chipText = (e) => `${e.allDay ? '' : `<span class="mc-ct">${esc(e.start)}</span>`}${esc(e.title)}`;
const chip = (e) => `<span class="mc-chip${toneOf(e) === 'shared' ? ' shared' : ''}"${toneStyle(e)}>${chipText(e)}</span>`;
const more = (n) => (n ? `<span class="mc-more">+${n} more</span>` : '');
const count = (n) => (n ? `<span class="mc-count">+${n}</span>` : '');

/** The whole sheet body. `entries` is the `month` panel (edits laid over); `today` the board's "YYYY-MM-DD". */
export function monthSheet(view, entries, today, extra = {}) {
  const grouped = byDay(entries);
  if (view.edit) return editorSheet(view, grouped, today, extra);
  const month = view.mode !== 'week';
  const canPrev = month ? canStepMonth(view.ym, -1, today) : canStepWeek(view.day, -1, today);
  const canNext = month ? canStepMonth(view.ym, 1, today) : canStepWeek(view.day, 1, today);
  const toggle = ['month', 'week'].map((m) => `<button type="button" class="evd-day ${view.mode === m || (m === 'month' && month) ? 'on' : ''}" data-action="mc-mode" data-mode="${m}">${m === 'month' ? 'Month' : 'Week'}</button>`).join('');
  const head = `<div class="mc-head"><div class="mc-toggle">${toggle}</div>
    <h2 class="mc-title">${esc(month ? monthLabel(view.ym) : weekLabel(view.day))}</h2>
    <div class="mc-nav"><button type="button" class="round-btn" data-action="mc-step" data-dir="-1" aria-label="${month ? 'Last month' : 'Last week'}" ${canPrev ? '' : 'disabled'}>${icon('prev', 32, 2)}</button>
    <button type="button" class="round-btn" data-action="mc-step" data-dir="1" aria-label="${month ? 'Next month' : 'Next week'}" ${canNext ? '' : 'disabled'}>${icon('next', 32, 2)}</button></div></div>`;
  return `<div class="mc">${head}<div class="mc-body">${month ? monthBody(view, grouped, today, extra) : weekBody(view, grouped, today)}</div></div>`;
}

function monthBody(view, grouped, today, extra) {
  const wd = WEEKDAY_SHORT.map((d) => `<span class="mc-wd">${d}</span>`).join('');
  const cells = monthGrid(view.ym).flat().map((day) => {
    const { chips, more: n } = cellChips(grouped.get(day));
    const cls = ['mc-day', day.slice(0, 7) !== view.ym ? 'out' : '', day === today ? 'today' : '', day === view.day ? 'on' : ''].filter(Boolean).join(' ');
    const { weekday, date } = dayLabel(day);
    return `<button type="button" class="${cls}" data-action="mc-day" data-day="${day}" aria-label="${weekday} ${date}">
      <span class="mc-top"><span class="mc-n">${Number(day.slice(8))}</span>${count(n)}</span>${chips.map(chip).join('')}</button>`;
  }).join('');
  return `<div class="mc-grid">${wd}${cells}</div>${dayPanel(view.day, grouped.get(view.day) ?? [], today, extra)}`;
}

/** The routine's items on `day`, as day-list rows. */
const routineOn = (routine, day) => (routine ?? []).filter((r) => r?.date === day).map((r) => ({ ...r, routine: true }));

/** All of a day's rows: calendar events and the routine, all-day first, then by time. */
export function dayRows(list, routine, day) {
  const rows = [...list, ...routineOn(routine, day)];
  const at = (e) => (e.allDay ? -1 : toMin(e.start) ?? 0);
  return rows.map((e, i) => [e, i]).sort(([a, i], [b, j]) => at(a) - at(b) || i - j).map(([e]) => e);
}

/** Has this item's start passed? Earlier days, or today before now. */
const isPast = (e, today, nowMin) => e.date < today || (e.date === today && !e.allDay && nowMin != null && (toMin(e.start) ?? 0) <= nowMin);

/** The selected day's full list, beside the grid: the Today card's rows, each with its alarms (ASC-168). Tap one to change it. */
function dayPanel(day, list, today, extra) {
  const { weekday, date } = dayLabel(day);
  const rows = dayRows(list, extra.routine, day).map((e) => {
    const chips = (e.who ?? []).map(avatar).join('');
    const past = isPast({ ...e, date: day }, today, extra.nowMin);
    const a = alarmOf(extra.alarms, e.key);
    const al = e.allDay || past ? '' : `<span class="mc-al${a.warning == null && !a.alarm ? ' off' : ''}">${icon('sound', 20, 2)}${esc(alarmLine(e.start, a))}</span>`;
    const st = editStatus(e.edit);
    const badge = st && st.cls !== 'done' ? `<span class="mc-edit ${st.cls}">${st.cls === 'pending' ? 'Saving…' : 'Couldn’t save'}</span>` : '';
    const meta = chips || al ? `<div class="meta">${chips}${al}</div>` : '';
    const tap = e.key && !past ? ` data-action="mc-ev" data-key="${esc(e.key)}" data-day="${day}"` : '';
    return `<${tap ? 'button type="button"' : 'div'} class="ev${e.routine ? ' routine' : ''}${past ? ' past' : ''}"${tap}><span class="t${e.allDay ? ' allday' : ''}">${e.allDay ? 'All day' : esc(e.start)}</span>
      <div class="body"><span class="title">${esc(e.title)}</span>${badge}${meta}</div>${tap ? `<span class="mc-go">${icon('next', 24, 2)}</span>` : ''}</${tap ? 'button' : 'div'}>`;
  }).join('');
  return `<div class="mc-side"><div class="mc-side-head"><span class="eyebrow">${esc(weekday)}</span><span class="mc-date">${esc(date)}</span></div>
    <div class="mc-list">${rows || '<div class="ev-empty">Nothing on the calendar</div>'}</div></div>`;
}

/** The entry the editor is open on: a calendar event (edits laid over) or a routine item. */
export function editorEntry(view, grouped, routine) {
  const k = view.edit?.key;
  if (!k) return null;
  for (const list of grouped.values()) { const e = list.find((x) => x.key === k); if (e) return e; }
  const r = (routine ?? []).find((x) => x.key === k);
  return r ? { ...r, routine: true } : null;
}

const timeStep = (field, label, value) => `<div class="mce-step"><span class="evd-k">${label}</span><div class="mce-row">
  <button type="button" class="round-btn" data-action="mce-time" data-field="${field}" data-dir="-1" aria-label="${label} earlier">${icon('minus', 30, 2.2)}</button>
  <span class="mce-val">${esc(value ?? '—')}</span>
  <button type="button" class="round-btn" data-action="mce-time" data-field="${field}" data-dir="1" aria-label="${label} later">${icon('plus', 30, 2.2)}</button></div></div>`;

/**
 * The editor (ASC-168): the event on the left (title, day, times; saved to the
 * family calendar by the server), its alarms on the right (saved on the board
 * at once). The routine and all-day events show only what applies to them.
 */
function editorSheet(view, grouped, today, extra) {
  const e = editorEntry(view, grouped, extra.routine);
  const back = `<button type="button" class="pill-btn pill-neutral evd-back" data-action="mce-back">${icon('prev', 26, 2)}${esc(dayLabel(view.edit.date).weekday)}</button>`;
  if (!e) {
    return `<div class="mc"><div class="mc-head">${back}</div><div class="mc-body"><div class="ev-empty">This event is no longer on the calendar.</div></div></div>`;
  }
  const d = view.edit.draft;
  const { weekday, date } = dayLabel(d.date);
  const head = `<div class="mc-head">${back}<h2 class="mc-title mce-title">${esc(e.title)}</h2></div>`;

  let left;
  if (e.routine) {
    left = `<span class="evd-k">${e.id === 'leave' ? 'School run' : 'Bedtime'}</span>
      <div class="mce-fact">${icon(e.icon ?? 'clock', 30, 1.9)}<span>${esc(weekday)} ${esc(date)} · ${esc(e.start)}</span></div>
      <p class="mce-note">Part of the board’s daily routine, not the family calendar, so only its alarms change here.</p>`;
  } else if (e.span) {
    left = `<span class="evd-k">Event</span><div class="mce-fact">${icon('calendar', 30, 1.9)}<span>Several days, all day</span></div>
      <p class="mce-note">This runs over several days. Change it in the calendar app; its days are shown here as they are.</p>`;
  } else {
    const st = editStatus(e.edit);
    const shown = { date: e.date, start: e.allDay ? null : e.start, end: e.end ?? null, title: e.title };
    const differs = !sameDraft(d, shown);
    const failed = e.edit?.status === 'failed';
    const canSave = !extra.busy && !!d.title.trim() && (differs || failed);
    const canRevert = !extra.busy && !!e.edit && !sameDraft(view.edit.original, shown);
    left = `<span class="evd-k">Title</span>
      <input class="ml-in name mce-in" data-f="mce-title" maxlength="200" value="${esc(d.title)}" autocomplete="off" enterkeyhint="done">
      <div class="mce-step"><span class="evd-k">Day</span><div class="mce-row">
        <button type="button" class="round-btn" data-action="mce-day" data-dir="-1" aria-label="Day before" ${d.date <= today ? 'disabled' : ''}>${icon('prev', 30, 2.2)}</button>
        <span class="mce-val">${esc(weekday.slice(0, 3))} ${esc(date)}</span>
        <button type="button" class="round-btn" data-action="mce-day" data-dir="1" aria-label="Day after">${icon('next', 30, 2.2)}</button></div></div>
      ${d.start == null ? '<div class="mce-fact">All day</div>' : `<div class="mce-times">${timeStep('start', 'Starts', d.start)}${timeStep('end', 'Ends', d.end)}</div>`}
      ${e.repeats ? '<p class="mce-note">This repeats: a change here is for this day only.</p>' : ''}
      <div class="mce-foot">
        ${st ? `<span class="evd-status mce-st ${st.cls}">${esc(st.text)}</span>` : ''}
        <div class="evd-actions"><button type="button" class="pill-btn evd-go" data-action="mce-save" ${canSave ? '' : 'disabled'}>${icon('check', 28, 2.4)}${failed && !differs ? 'Try again' : 'Save to the calendar'}</button>
        ${canRevert ? '<button type="button" class="pill-btn pill-neutral" data-action="mce-revert">Put it back</button>' : ''}</div>
        <span class="evd-note">Changes the family calendar, for everyone’s phones too.</span>
      </div>`;
  }

  const past = isPast({ ...e, date: e.date ?? view.edit.date }, today, extra.nowMin);
  let right;
  if (e.allDay || e.span) {
    right = '<p class="mce-note">All-day events have no alarms.</p>';
  } else if (past) {
    right = '<p class="mce-note">This has started, so its alarms are done for today.</p>';
  } else {
    const a = alarmOf(extra.alarms, e.key);
    // When they go off follows the times being edited, saved or not.
    const t = alarmTimes(d.start ?? e.start, a);
    const chips = [null, ...WARNING_CHOICES].map((w) => `<button type="button" class="evd-day ${a.warning === w ? 'on' : ''}" data-action="mce-warn" data-w="${w ?? ''}">${esc(warningLabel(w))}</button>`).join('');
    right = `<div class="mce-al"><span class="evd-k">Warning before</span><div class="evd-days">${chips}</div>
        <span class="mce-when">${t.warning ? `A gentle sound and a banner at ${esc(t.warning)}` : 'No warning'}</span></div>
      <div class="mce-al"><span class="evd-k">Alarm at the start</span><div class="evd-days">
        <button type="button" class="evd-day ${a.alarm ? 'on' : ''}" data-action="mce-alarm" data-on="1">On</button>
        <button type="button" class="evd-day ${a.alarm ? '' : 'on'}" data-action="mce-alarm" data-on="0">Off</button></div>
        <span class="mce-when">${t.alarm ? `The alarm and a red card at ${esc(t.alarm)}` : 'No alarm'}</span></div>
      <p class="mce-note">Sounds and loudness are on the Alarm sounds sheet. These are just for ${esc(d.date === today ? 'today' : `${weekday} ${date}`)}.</p>`;
  }
  return `<div class="mc">${head}<div class="mc-body mce"><div class="mce-ev">${left}</div><div class="mce-alarms"><span class="eyebrow">${icon('sound', 24, 2)}Alarms</span>${right}</div></div></div>`;
}

const share = (n, of) => `${((n / of) * 100).toFixed(3)}%`;

function weekBody(view, grouped, today) {
  const days = weekDays(view.day);
  const w = weekLayout(days, grouped);
  const span = (w.to - w.from) * 60;
  const pct = (m) => `${((m / span) * 100).toFixed(3)}%`;
  const heads = days.map((day, i) => `<div class="mc-wh${day === today ? ' today' : ''}"><span class="mc-wd">${WEEKDAY_SHORT[i]}</span><span class="mc-n">${Number(day.slice(8))}</span></div>`).join('');
  const allDay = w.days.map((d) => {
    const { chips, more: n } = cellChips(d.allDay);
    return `<div class="mc-ad">${chips.map(chip).join('')}${more(n)}</div>`;
  }).join('');
  const hours = Array.from({ length: w.to - w.from }, (_, i) => w.from + i);
  const lines = hours.map((h) => `<span class="mc-hl" style="top:${pct((h - w.from) * 60)}"></span>`).join('');
  const labels = hours.map((h) => `<span class="mc-hn" style="top:${pct((h - w.from) * 60)}">${h}:00</span>`).join('');
  const block = (t) => {
    const tone = toneOf(t.e);
    const p = tone === 'shared' ? null : person(tone);
    const style = `top:${pct(t.top)};height:${pct(t.height)};left:${share(t.lane, t.lanes)};width:${share(1, t.lanes)}${p ? `;background:${p.bg};color:${p.fg}` : ''}`;
    // A tap opens the editor (ASC-168), from today on.
    const tap = t.e.key && t.e.date >= today ? ` data-action="mc-ev" data-key="${esc(t.e.key)}" data-day="${t.e.date}"` : '';
    return `<div class="mc-blk${p ? '' : ' shared'}${t.e.edit && t.e.edit.status !== 'done' ? ' edited' : ''}" style="${style}"${tap}>${chipText(t.e)}</div>`;
  };
  const cols = w.days.map((d) => `<div class="mc-col${d.day === today ? ' today' : ''}">${lines}${d.timed.map(block).join('')}</div>`).join('');
  return `<div class="mc-week"><span></span>${heads}<span class="mc-adk">All day</span>${allDay}<div class="mc-hours">${labels}</div>${cols}</div>`;
}
