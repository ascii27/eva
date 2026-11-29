// The meal planner sheet's markup (ASC-69): HTML strings only, no DOM, like
// monthview.js. Styles: `.ml-*` in styles.css. Every control is a single tap
// (data-action, handled in app.js), except the add/edit form's text fields,
// the only typing on the wall: no swiping or scrolling.
//
// view: { tab: 'plan' | 'targets', week: monday, day, pick: null | { day, slot, who, page }, preview,
//         detail: null | { id, day?, slot?, index? }, form: null | { id?, name, slot, kcal, protein, fat, carbs, ingredients, addTo? } }
// mv:   server.meals (server/meals.ts mealsView)
// busy: { copy, ask, approve } — a request in flight disables its button

import { icon } from './icons.js';
import { ORDER, person } from './household.js';
import {
  SLOTS, SLOT_ICON, SLOT_LABEL, dayHead, dayShort, dayVerdict, kcal, macroSplit, mealMeta, mealOf,
  pickerPage, shownDays, slotItems, withSnack, targetGrams, trackRows, weekDays, weekHasPlan, weekLabel, weekName, addDays, mondayOf, dayHead as head,
} from './meals.js';
import { PORTIONS, fracLabel, portionOf } from './planner.js';
import { plannerButton, plannerSheet } from './plannerview.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const avatar = (id, size = 32, font = 13) => {
  const p = person(id);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${p.bg};color:${p.fg};font-size:${font}px">${esc(p.ini)}</span>`;
};
const everyone = (who) => ORDER.every((p) => who.includes(p));

/** The whole sheet body. */
export function mealsSheet(v, mv, today, busy = {}) {
  if (v.planner && !v.form && !v.detail) return plannerSheet(v.planner, mv, today, busy);
  if (v.form) return formView(v, mv, busy);
  if (v.detail) return detailView(v, mv);
  if (v.pick) return picker(v, mv);
  // Day or week; targets are set rarely, so they sit at the foot of the people rail, not up here.
  const mode = v.mode === 'week' ? 'week' : 'day';
  const tabs = [['day', 'Day'], ['week', 'Week']].map(([k, label]) =>
    `<button type="button" class="evd-day ${v.tab === 'plan' && mode === k ? 'on' : ''}" data-action="ml-mode" data-mode="${k}">${label}</button>`).join('');
  const weeks = mv?.weeks ?? [];
  const i = weeks.indexOf(v.week);
  const nav = v.tab === 'plan' ? `<div class="mc-nav"><button type="button" class="round-btn" data-action="ml-week" data-dir="-1" aria-label="Week before" ${i > 0 ? '' : 'disabled'}>${icon('prev', 32, 2)}</button>
    <button type="button" class="round-btn" data-action="ml-week" data-dir="1" aria-label="Week after" ${i >= 0 && i < weeks.length - 1 ? '' : 'disabled'}>${icon('next', 32, 2)}</button></div>` : '';
  const title = v.tab === 'plan'
    ? `<h2 class="mc-title">${esc(weekName(v.week, today))}<span class="ml-range">${esc(weekLabel(v.week))}</span></h2>`
    : '<h2 class="mc-title">Daily targets</h2>';
  const quick = v.tab === 'plan' ? headActions(v, mv, today, busy) : '';
  const head = `<div class="mc-head"><div class="mc-toggle">${tabs}</div>${title}${quick}${nav}</div>`;
  return `<div class="mc ml">${head}<div class="mc-body ml-body">${v.tab === 'targets' ? targetsBody(mv) : planBody(v, mv, today, busy)}</div></div>`;
}

// ---- plan ------------------------------------------------------------------------

function planBody(v, mv, today, busy) {
  const preview = !!(v.preview && mv?.suggestion?.week === v.week);
  const days = shownDays(mv, v.week, preview);
  const week = v.mode === 'week';
  // One person at a time (four columns didn't fit their meals): a rail of people to tap.
  const people = weekPeople(days, v.week);
  const who = people.includes(v.who) ? v.who : planPerson(mv);
  const rail = people.map((w) => personTab(mv, days, week ? null : v.day, v.week, w, w === who, preview)).join('')
    + `<button type="button" class="ml-tlink" data-action="ml-tab" data-tab="targets">${icon('sliders', 24, 2)}Targets</button>`;
  const right = week ? weekGrid(mv, days, v.week, who, preview, today) : dayRows(mv, days, v.day, who, preview, today, v.week);
  return `<div class="ml-main">${actions(v, mv, today, busy, preview)}
    <div class="ml-pday"><div class="ml-rail">${rail}</div><div class="ml-pcol">${right}</div></div></div>`;
}

/** The day: a strip of the week's days, the person's day against their target, then a row per slot. */
function dayRows(mv, days, day, who, preview, today, monday) {
  const strip = weekDays(monday).map((d) => {
    const h = dayHead(d);
    const planned = SLOTS.some((sl) => slotItems(days, d, sl).some((it) => it.who.includes(who)));
    const cls = ['ml-dh', d === today ? 'today' : '', d === day ? 'on' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-action="ml-day" data-day="${d}" aria-label="${esc(dayShort(d))}"><span class="mc-wd">${h.weekday}</span><span class="mc-n">${h.date}</span><span class="ml-dot${planned ? ' on' : ''}"></span></button>`;
  }).join('');
  // Snacks are an allowance, not planned (ASC-71): the row shows only for a logged one.
  const slots = SLOTS.filter((sl) => sl !== 'snack' || slotItems(days, day, sl).some((it) => it.who.includes(who)));
  const rows = slots.map((slot) => slotRow(mv, days, day, slot, who, preview, day < today)).join('');
  return `<div class="ml-strip">${strip}</div>${personSummary(mv, days, day, who, preview)}<div class="ml-rows">${rows}</div>`;
}

/** The week for one person: a column per day, a row per slot, the day's calories at the foot. Tap a day for its detail. */
function weekGrid(mv, days, monday, who, preview, today) {
  const t = mv?.targets?.[who] ?? null;
  const ds = weekDays(monday);
  const headRow = ds.map((d) => {
    const h = dayHead(d);
    const cls = ['ml-wh', d === today ? 'today' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-action="ml-open-day" data-day="${d}" aria-label="${esc(dayShort(d))}: the day"><span class="mc-wd">${h.weekday}</span><span class="mc-n">${h.date}</span></button>`;
  }).join('');
  const slots = SLOTS.filter((sl) => sl !== 'snack' || ds.some((d) => slotItems(days, d, sl).some((it) => it.who.includes(who))));
  const rows = slots.map((slot) => `<div class="ml-slot"><span class="ico">${icon(SLOT_ICON[slot], 24, 1.9)}</span>${SLOT_LABEL[slot]}</div>${ds.map((d) => {
    const mine = slotItems(days, d, slot).map((it, i) => ({ it, i })).filter(({ it }) => it.who.includes(who));
    const chips = mine.slice(0, 3).map(({ it, i }) => {
      const m = mealOf(mv, it.mealId);
      const meta = m && !(m.estimating && !m.nutrition.kcal) ? `${kcal(m.nutrition.kcal * portionOf(it, who))} kcal` : '…';
      return `<button type="button" class="ml-wchip${it.who.length > 1 ? ' sh' : ''}" data-action="ml-meal" data-id="${esc(it.mealId)}" data-day="${d}" data-slot="${slot}" data-index="${i}" data-for="${esc(who)}"${preview ? ' data-preview="1"' : ''}><span class="ml-cn">${esc(m?.name ?? 'A meal')}</span><span class="ml-cm">${meta}</span></button>`;
    }).join('');
    const more = mine.length > 3 ? `<span class="mc-more">+${mine.length - 3} more</span>` : '';
    const act = preview ? '' : ` data-action="ml-pick" data-day="${d}" data-slot="${slot}" data-for="${esc(who)}" role="button" aria-label="${esc(`${person(who).name}’s ${SLOT_LABEL[slot].toLowerCase()}, ${dayShort(d)}`)}"`;
    const cls = ['ml-wcell', mine.length ? '' : 'empty', d < today ? 'past' : '', preview ? 'preview' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}"${act}>${chips}${more}${!preview && !mine.length ? icon('plus', 24, 2) : ''}</div>`;
  }).join('')}`).join('');
  const foot = ds.map((d) => {
    const { planned } = dayTotal(mv, days, d, who, preview);
    const v = dayVerdict(planned, t);
    return `<span class="ml-wfoot ${planned.kcal && v ? v.tone : ''}">${planned.kcal ? `${kcal(planned.kcal)}<span class="muted"> kcal</span>` : '–'}</span>`;
  }).join('');
  const avg = weekAverage(mv, days, monday, who, preview);
  const sum = `<div class="ml-psum"><span class="ml-pk">${avg ? kcal(avg.kcal) : '–'}<span class="muted"> ${t ? `/ ${kcal(t.kcal)} ` : ''}kcal a day</span></span>
    ${t && avg ? `<span class="ml-pg">${Math.round(avg.protein)}<span class="muted"> / ${targetGrams(t).protein} g protein a day</span></span>` : ''}
    <span class="ml-wnote">${avg ? `Average of the ${avg.n} planned day${avg.n === 1 ? '' : 's'}` : 'Nothing planned yet. Ask Eva, or tap a day.'}</span></div>`;
  return `${sum}<div class="ml-week" style="grid-template-columns: 130px repeat(7, minmax(0, 1fr)); grid-template-rows: 56px repeat(${slots.length}, minmax(0, 1fr)) 36px"><span></span>${headRow}${rows}<span class="ml-wfl">Day</span>${foot}</div>`;
}

/** A person's average day over the planned days of a week (null when nothing is planned). */
function weekAverage(mv, days, monday, who, preview) {
  const tot = weekDays(monday).map((d) => dayTotal(mv, days, d, who, preview).planned).filter((p) => p.kcal > 0);
  if (!tot.length) return null;
  const sum = (k) => tot.reduce((s, p) => s + p[k], 0) / tot.length;
  return { kcal: sum('kcal'), protein: sum('protein'), n: tot.length };
}

/** Whose plan the sheet opens on: the first person with a target, else the first in the household. */
export function planPerson(mv) {
  return ORDER.find((p) => mv?.targets?.[p]) ?? ORDER[0];
}

/** The week's people: the household, plus anyone else a plan names. */
function weekPeople(days, monday) {
  const extra = new Set();
  for (const day of weekDays(monday)) for (const sl of SLOTS) for (const it of slotItems(days, day, sl)) for (const w of it.who) if (!ORDER.includes(w)) extra.add(w);
  return [...ORDER, ...[...extra].sort()];
}

const dayTotal = (mv, days, day, w, preview) =>
  preview ? previewTotal(mv, days, day, w) : { planned: withSnack(mv?.totals?.[day]?.[w]) ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 }, snack: mv?.totals?.[day]?.[w]?.snack ?? 0 };

/** A person in the rail: who, and their day's calories at a glance (the week view: their average day). */
function personTab(mv, days, day, monday, w, on, preview) {
  const t = mv?.targets?.[w] ?? null;
  const planned = day ? dayTotal(mv, days, day, w, preview).planned : weekAverage(mv, days, monday, w, preview) ?? { kcal: 0, protein: 0 };
  const verdict = dayVerdict(planned, t);
  const kc = t ? `${kcal(planned.kcal)}<span class="muted"> / ${kcal(t.kcal)}</span>` : `${kcal(planned.kcal)}<span class="muted"> kcal</span>`;
  const bar = t ? `<span class="ml-track sm"><span class="ml-fill ${verdict?.tone ?? ''}" style="width:${Math.min(100, Math.round((verdict?.frac ?? 0) * 80))}%"></span><span class="ml-goal"></span></span>` : '';
  return `<button type="button" class="ml-ptab${on ? ' on' : ''}" data-action="ml-person" data-who="${esc(w)}" aria-pressed="${on}">${avatar(w, 48, 18)}
    <span class="ml-ptb"><span class="ml-phn">${esc(person(w).name)}</span><span class="ml-pk">${kc}</span>${bar}</span></button>`;
}

/** The chosen person's day against their target, protein first: one line over their meals. */
function personSummary(mv, days, day, w, preview) {
  const t = mv?.targets?.[w] ?? null;
  const { planned, snack } = dayTotal(mv, days, day, w, preview);
  const verdict = dayVerdict(planned, t);
  const split = macroSplit(planned);
  const kc = t ? `${kcal(planned.kcal)}<span class="muted"> / ${kcal(t.kcal)} kcal</span>` : `${kcal(planned.kcal)}<span class="muted"> kcal</span>`;
  const bar = t ? `<span class="ml-track"><span class="ml-fill ${verdict?.tone ?? ''}" style="width:${Math.min(100, Math.round((verdict?.frac ?? 0) * 80))}%"></span><span class="ml-goal"></span></span>` : '';
  const mac = (k, lbl) => `<span class="${k === 'protein' ? 'p' : ''}">${lbl} ${split ? split[k] : '–'}${t ? `<span class="muted">/${t[k]}</span>` : ''}%</span>`;
  const grams = t ? `<span class="ml-pg">${Math.round(planned.protein)}<span class="muted"> / ${targetGrams(t).protein} g protein</span></span>` : '';
  const sn = snack && planned.kcal ? `<span class="ml-snk">incl. ${kcal(snack)} kcal for snacks</span>` : '';
  return `<div class="ml-psum" aria-label="${esc(person(w).name)}’s ${esc(dayShort(day))}"><span class="ml-pk">${kc}</span>${sn}${bar}${grams}
    <span class="ml-pm">${mac('protein', 'P')}${mac('fat', 'F')}${mac('carbs', 'C')}</span>
    ${verdict && split ? `<span class="ml-verdict ${verdict.tone}">${esc(verdict.word)}</span>` : t ? '' : '<span class="ml-verdict">No target</span>'}</div>`;
}

/** One slot for the chosen person: their meals as cards, then Add. Shared ones show who else. */
function slotRow(mv, days, day, slot, w, preview, past) {
  const all = slotItems(days, day, slot);
  const mine = all.map((it, i) => ({ it, i })).filter(({ it }) => it.who.includes(w));
  const cards = mine.map(({ it, i }) => {
    const m = mealOf(mv, it.mealId);
    const others = it.who.filter((x) => x !== w);
    const shared = others.length ? `<span class="ml-shared">${icon('people', 16, 2)}${everyone(it.who) ? 'Everyone' : `With ${others.map((x) => esc(person(x).name)).join(', ')}`}</span>` : '';
    const act = ` data-action="ml-meal" data-id="${esc(it.mealId)}" data-day="${day}" data-slot="${slot}" data-index="${i}" data-for="${esc(w)}"${preview ? ' data-preview="1"' : ''}`;
    const k = portionOf(it, w);
    const part = k !== 1 ? `${fracLabel(k)} serving · ` : '';
    const meta = !m || (m.estimating && !m.nutrition.kcal) ? 'Eva is working it out'
      : m.estimating && m.oneOff ? `${kcal(m.nutrition.kcal * k)} kcal · Eva is filling in the rest`
        : `${part}${kcal(m.nutrition.kcal * k)} kcal · ${Math.round(m.nutrition.protein * k)} g protein`;
    const tag = m?.oneOff ? `<span class="ml-one">${icon(m.source === 'photo' ? 'photo' : 'pen', 14, 2)}${m.source === 'photo' ? 'From a photo' : 'Quick add'}</span>` : '';
    const pic = m?.imageFile ? `<img class="ml-cpic" src="/meal-images/${esc(m.imageFile)}" alt="">` : '';
    return `<button type="button" class="ml-card${pic ? ' pic' : ''}${others.length ? ' sh' : ''}"${act}>${pic}<span class="ml-cb"><span class="ml-cn">${esc(m?.name ?? 'A meal')}</span><span class="ml-cm">${meta}</span>${shared}${tag}</span></button>`;
  }).join('');
  // Previewing Eva's week is look-only: no Add.
  const add = preview ? '' : `<button type="button" class="ml-add${mine.length ? '' : ' wide'}" data-action="ml-pick" data-day="${day}" data-slot="${slot}" data-for="${esc(w)}" aria-label="Add to ${esc(person(w).name)}’s ${esc(SLOT_LABEL[slot].toLowerCase())}">${icon('plus', 28, 2.2)}${mine.length ? '' : `<span>Add ${esc(SLOT_LABEL[slot].toLowerCase())}</span>`}</button>`
    // Quick add: just say what was eaten, no meal to keep.
    + `<button type="button" class="ml-add ml-qadd" data-action="ml-quick" data-day="${day}" data-slot="${slot}" data-for="${esc(w)}" aria-label="Quick add to ${esc(person(w).name)}’s ${esc(SLOT_LABEL[slot].toLowerCase())}">${icon('pen', 24, 2)}<span>Quick add</span></button>`;
  const none = preview && !mine.length ? '<span class="ml-rnone">Nothing</span>' : '';
  return `<div class="ml-row${past ? ' past' : ''}${preview ? ' preview' : ''}"><div class="ml-slot"><span class="ico">${icon(SLOT_ICON[slot], 26, 1.9)}</span>${SLOT_LABEL[slot]}</div>
    <div class="ml-ritems">${cards}${add}${none}</div></div>`;
}

/** The row over the grid: Eva's suggestion, or the asking state, or the two shortcuts. */
function actions(v, mv, today, busy, preview) {
  return '';
}

/** Before ASC-71: Eva's week as a bar over the grid. Kept for reference until the planner is approved. */
export function legacyActions(v, mv, today, busy, preview) {
  const s = mv?.suggestion;
  if (s?.week === v.week) {
    return `<div class="ml-bar ml-suggest"><span class="ml-eva">${icon('eva', 32, 1.9)}</span>
      <span class="ml-bt"><span class="ml-bh">Eva suggests a week</span><span class="ml-bs">${esc(s.note ?? 'Planned to your targets')}</span></span>
      <button type="button" class="pill-btn pill-neutral" data-action="ml-preview">${preview ? 'Show ours' : 'Show hers'}</button>
      <button type="button" class="pill-btn pill-neutral" data-action="ml-dismiss" ${busy.approve ? 'disabled' : ''}>No thanks</button>
      <button type="button" class="pill-btn ml-go" data-action="ml-approve" ${busy.approve ? 'disabled' : ''}>${icon('check', 26, 2.6)}Use it</button></div>`;
  }
  if (mv?.request?.week === v.week) {
    return `<div class="ml-bar"><span class="ml-eva">${icon('eva', 32, 1.9)}</span>
      <span class="ml-bt"><span class="ml-bh">Asking Eva for a week</span><span class="ml-bs">She plans it to everyone’s targets in a few minutes</span></span>
      <button type="button" class="pill-btn pill-neutral" data-action="ml-unask">Never mind</button></div>`;
  }
  return '';
}

/** Copy last week and Ask Eva sit in the head, so the day gets the height. */
function headActions(v, mv, today, busy) {
  // Copy last week and Ask Eva became one way in (ASC-71): the planner.
  return plannerButton(mv);
}

/** While previewing Eva's week the server has no totals for it: sum her plan here. */
function previewTotal(mv, days, day, who) {
  const planned = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const slot of SLOTS) for (const it of slotItems(days, day, slot)) {
    const m = mealOf(mv, it.mealId);
    if (!m || !it.who.includes(who)) continue;
    for (const k of Object.keys(planned)) planned[k] += m.nutrition[k];
  }
  return { planned };
}

// ---- picker ----------------------------------------------------------------------

function picker(v, mv) {
  const { day, slot, who } = v.pick;
  const items = slotItems(mv?.days, day, slot);
  const back = `<button type="button" class="pill-btn pill-neutral" data-action="ml-unpick">${icon('prev', 26, 2)}${v.mode === 'week' ? 'Week' : 'Day'}</button>`;
  const forWhom = who.length === 1 ? `${person(who[0]).name}’s ${SLOT_LABEL[slot].toLowerCase()}` : SLOT_LABEL[slot];
  const head = `<div class="mc-head">${back}<h2 class="mc-title">${v.pick.swap ? 'Swap · ' : ''}${esc(forWhom)}<span class="ml-range">${esc(dayShort(day))}</span></h2>
    <div class="ml-hact"><button type="button" class="pill-btn pill-neutral" data-action="ml-quick" data-day="${day}" data-slot="${slot}">${icon('pen', 24, 2)}Quick add</button>
    <button type="button" class="pill-btn ml-go ml-new" data-action="ml-new">${icon('plus', 26, 2.2)}New meal</button></div></div>`;
  const whoRow = `<div class="ml-whorow"><span class="eyebrow">Who’s eating · tap to share</span>${ORDER.map((p) =>
    `<button type="button" class="ml-wb ${who.includes(p) ? 'on' : ''}" data-action="ml-who" data-who="${p}" aria-pressed="${who.includes(p)}">${avatar(p, 44, 16)}<span>${esc(person(p).name)}</span></button>`).join('')}</div>`;
  const current = items.length ? `<div class="ml-current"><span class="eyebrow">Planned</span>${items.map((it, i) => {
    const m = mealOf(mv, it.mealId);
    return `<span class="ml-cur"><button type="button" class="ml-cn ml-link" data-action="ml-meal" data-id="${esc(it.mealId)}" data-day="${day}" data-slot="${slot}" data-index="${i}">${esc(m?.name ?? 'A meal')}</button>${everyone(it.who) ? '' : it.who.map((w) => avatar(w, 28, 11)).join('')}
      <button type="button" class="ml-x" data-action="ml-remove" data-index="${i}" aria-label="Take ${esc(m?.name ?? 'it')} off">${icon('close', 22, 2.4)}</button></span>`;
  }).join('')}</div>` : '';
  const pg = pickerPage(mv, slot, v.pick.page ?? 0);
  const tiles = pg.items.map((m) => `<div class="ml-tile${m.standard ? ' std' : ''}">
      <button type="button" class="ml-tb${m.imageFile ? ' pic' : ''}" data-action="ml-add" data-id="${esc(m.id)}">${m.imageFile ? `<img class="ml-tpic" src="/meal-images/${esc(m.imageFile)}" alt="">` : ''}<span class="ml-tn">${esc(m.name)}</span><span class="ml-tm">${esc(mealMeta(m))}</span>${m.source === 'photo' ? `<span class="ml-src">${icon('photo', 18, 1.9)}From a photo</span>` : ''}</button>
      <button type="button" class="ml-star ${m.standard ? 'on' : ''}" data-action="ml-star" data-id="${esc(m.id)}" aria-pressed="${m.standard}" aria-label="${m.standard ? 'Standard' : 'Make it a standard'}">${icon('star', 28, 2)}</button>
      <button type="button" class="ml-info" data-action="ml-meal" data-id="${esc(m.id)}" aria-label="About ${esc(m.name)}">${icon('info', 26, 2)}</button></div>`).join('');
  const empty = pg.total ? '' : `<div class="ml-none"><span class="ml-eva">${icon('eva', 40, 1.9)}</span><span><b>No meals yet.</b> Tap <b>New meal</b>, or send Eva a photo of a meal on Slack, and it lands here.</span></div>`;
  const foot = pg.pages > 1 ? `<div class="evb-foot"><button type="button" class="pill-btn pill-neutral" data-action="ml-page" data-dir="-1" ${pg.page === 0 ? 'disabled' : ''}>${icon('prev', 26, 2)}Back</button>
    <span class="evb-page">Page ${pg.page + 1} of ${pg.pages}</span>
    <button type="button" class="pill-btn pill-neutral" data-action="ml-page" data-dir="1" ${pg.page === pg.pages - 1 ? 'disabled' : ''}>More${icon('next', 26, 2)}</button></div>` : '';
  return `<div class="mc ml">${head}<div class="ml-pick">${whoRow}${current}
    <span class="eyebrow ml-libh">Tap a meal to add it · ${icon('star', 18, 2)} keeps it at the top · ${icon('info', 18, 2)} details</span>
    <div class="ml-tiles">${tiles}</div>${empty}${foot}</div></div>`;
}

// ---- targets ------------------------------------------------------------------------

function stepper(who, field, value, unit, sub) {
  return `<div class="ml-step"><span class="ml-sk">${field === 'kcal' ? 'Calories' : field === 'carbs' ? 'Carbs' : field[0].toUpperCase() + field.slice(1)}</span>
    <div class="ml-sc"><button type="button" class="round-btn ml-sb" data-action="ml-target" data-who="${who}" data-field="${field}" data-dir="-1" aria-label="Less ${field}">−</button>
    <span class="ml-sv"><span class="n">${esc(value)}</span><span class="u">${unit}</span></span>
    <button type="button" class="round-btn ml-sb" data-action="ml-target" data-who="${who}" data-field="${field}" data-dir="1" aria-label="More ${field}">+</button></div>
    <span class="ml-ss">${esc(sub)}</span></div>`;
}

function targetsBody(mv) {
  const rows = ORDER.map((w) => {
    const t = mv?.targets?.[w];
    const name = `${avatar(w, 56, 20)}<span class="ml-tname">${esc(person(w).name)}</span>`;
    if (!t) {
      return `<div class="ml-trow none">${name}<button type="button" class="pill-btn pill-neutral" data-action="ml-target-set" data-who="${w}">${icon('plus', 26, 2)}Set a target</button></div>`;
    }
    const g = targetGrams(t);
    return `<div class="ml-trow">${name}${stepper(w, 'kcal', kcal(t.kcal), 'kcal', 'a day')}${stepper(w, 'protein', t.protein, '%', `${g.protein} g`)}${stepper(w, 'fat', t.fat, '%', `${g.fat} g`)}${stepper(w, 'carbs', t.carbs, '%', `${g.carbs} g`)}
      <button type="button" class="ml-x ml-tclear" data-action="ml-target-clear" data-who="${w}" aria-label="Clear ${esc(person(w).name)}’s target">${icon('close', 24, 2.4)}</button></div>`;
  }).join('');
  return `<div class="ml-targets">${rows}<p class="ml-tnote">Percent of calories. Protein and fat take from carbs; carbs take from fat, so it always adds up to 100. You can also ask Eva to set them.</p></div>`;
}

// ---- details --------------------------------------------------------------------

const SOURCE = {
  photo: ['photo', 'From a photo'], board: ['plus', 'Added on the board'],
  suggestion: ['eva', 'From Eva’s suggested week'], eva: ['eva', 'Added by Eva'],
};

/** One meal: what it is, what's in it, and what you can do with it from here. */
function detailView(v, mv) {
  const d = v.detail;
  const m = mealOf(mv, d.id);
  const backTo = v.pick ? SLOT_LABEL[v.pick.slot] : v.mode === 'week' ? 'Week' : 'Day';
  const back = `<button type="button" class="pill-btn pill-neutral" data-action="ml-unmeal">${icon('prev', 26, 2)}${esc(backTo)}</button>`;
  if (!m) return `<div class="mc ml"><div class="mc-head">${back}</div><div class="ev-empty">This meal has gone from the list.</div></div>`;
  const inLib = mv?.library?.some((x) => x.id === m.id && !x.archived);
  const star = inLib ? `<button type="button" class="round-btn ml-star big ${m.standard ? 'on' : ''}" data-action="ml-star" data-id="${esc(m.id)}" aria-pressed="${m.standard}" aria-label="${m.standard ? 'Standard' : 'Make it a standard'}">${icon('star', 34, 2)}</button>` : '';
  const head = `<div class="mc-head">${back}<h2 class="mc-title ml-dtitle">${esc(m.name)}</h2>${star}</div>`;

  const n = m.nutrition;
  const split = macroSplit(n);
  const nutrition = m.estimating && !m.nutrition.kcal
    ? `<div class="ml-est"><span class="ml-eva">${icon('eva', 32, 1.9)}</span>Eva is working out the nutrition. It shows here in a few minutes.</div>`
    : `<div class="ml-dk"><span class="n">${kcal(n.kcal)}</span><span class="u">kcal per serving</span></div>
      <div class="ml-dmacs">${['protein', 'fat', 'carbs'].map((k) => `<div class="ml-dmac${k === 'protein' ? ' p' : ''}">
        <span class="k">${k}</span><span class="g">${fmtG(n[k])} g</span>
        <span class="ml-track"><span class="ml-fill ${k === 'protein' ? 'good' : ''}" style="width:${split ? split[k] : 0}%"></span></span>
        <span class="pc">${split ? `${split[k]}% of calories` : '–'}</span></div>`).join('')}</div>`;
  const ings = m.ingredients?.length ? `<div class="ml-ings"><span class="eyebrow">Ingredients · one serving</span>${m.ingredients.map((g) =>
    `<div class="ml-ing"><span>${esc(g.name)}</span><span class="muted">${g.grams == null ? 'Eva is guessing' : `${g.guessed ? '~' : ''}${fmtG(g.grams)} g${g.guessed ? ' · Eva’s guess' : ''}`}</span></div>`).join('')}</div>` : '';
  const [srcIcon, srcText] = SOURCE[m.source] ?? SOURCE.eva;
  const site = recipeSite(m.recipeUrl);
  const pic = m.imageFile ? `<img class="ml-dpic" src="/meal-images/${esc(m.imageFile)}" alt="">` : '';
  const portion = m.portion ? `<div class="ml-portion"><span class="eyebrow">One serving</span><span>${esc(m.portion)}</span></div>` : '';
  const facts = `<div class="ml-facts"><span>${icon(srcIcon, 22, 1.9)}${esc(srcText)}</span>${site ? `<span>${icon('book', 22, 1.9)}Recipe: ${esc(site)}</span>` : ''}${m.slot ? `<span>${icon(SLOT_ICON[m.slot], 22, 1.9)}Usually ${esc(SLOT_LABEL[m.slot].toLowerCase())}</span>` : ''}${m.note ? `<span class="ml-note">${esc(m.note)}</span>` : ''}</div>`;

  // Where it was opened from decides the main action.
  let context = '';
  if (d.preview) {
    // A meal in Eva's suggested week: swapping it means taking her week first.
    context = `<span class="eyebrow">In Eva’s suggested week</span><span class="ml-ctx">${esc(SLOT_LABEL[d.slot])} · ${esc(dayShort(d.day))}</span>
      <div class="ml-dact"><button type="button" class="pill-btn ml-go" data-action="ml-approve-swap">${icon('swap', 26, 2)}Use her week, swap this</button></div>`;
  } else if (d.day && d.slot && d.index != null) {
    const it = slotItems(mv?.days, d.day, d.slot)[d.index];
    // Sharing: tap someone to add them to this meal, or take them off it.
    const who = it ? `<span class="eyebrow ml-sh-h">${icon('people', 18, 2)}Who’s eating · tap to share</span><div class="ml-dwho">${ORDER.map((p) =>
      `<button type="button" class="ml-wb sm ${it.who.includes(p) ? 'on' : ''}" data-action="ml-dwho" data-who="${p}" aria-pressed="${it.who.includes(p)}">${avatar(p, 36, 14)}<span>${esc(person(p).name)}</span></button>`).join('')}</div>` : '';
    const forName = d.for && it && it.who.length > 1 ? ` for ${person(d.for).name}` : '';
    const k = it && d.for ? portionOf(it, d.for) : 1;
    const portion = it && d.for && !person(d.for).kid && it.who.includes(d.for) ? `<span class="eyebrow">${esc(person(d.for).name)}’s portion</span>
      <div class="mp-prow ml-dpor"><button type="button" class="mp-stp" data-action="ml-portion" data-dir="-1" aria-label="Smaller portion" ${k === PORTIONS[0] ? 'disabled' : ''}>−</button>
      <span class="mp-num mp-pv">${fracLabel(k)}</span><button type="button" class="mp-stp" data-action="ml-portion" data-dir="1" aria-label="Bigger portion" ${k === PORTIONS[PORTIONS.length - 1] ? 'disabled' : ''}>+</button>
      <span class="mp-pk">${m.nutrition.kcal ? `${kcal(m.nutrition.kcal * k)} kcal` : ''}</span></div>` : '';
    context = `<span class="eyebrow">Planned</span><span class="ml-ctx">${esc(SLOT_LABEL[d.slot])} · ${esc(dayShort(d.day))}</span>
      ${who}${portion}
      <div class="ml-dact"><button type="button" class="pill-btn pill-neutral" data-action="ml-swap">${icon('swap', 26, 2)}Swap${esc(forName)}</button>
      <button type="button" class="pill-btn pill-neutral" data-action="ml-unplan">${icon('close', 24, 2.4)}Take it off${esc(forName)}</button></div>`;
  } else if (v.pick && inLib) {
    context = `<span class="eyebrow">Add to</span><span class="ml-ctx">${esc(SLOT_LABEL[v.pick.slot])} · ${esc(dayShort(v.pick.day))}</span>
      <span class="ml-ctxwho">${v.pick.who.map((w) => avatar(w, 40, 15)).join('')}</span>
      <div class="ml-dact"><button type="button" class="pill-btn ml-go" data-action="ml-add" data-id="${esc(m.id)}">${icon('plus', 26, 2.2)}Add it</button></div>`;
  }
  const manage = inLib ? `<div class="ml-dact ml-manage"><button type="button" class="pill-btn pill-neutral" data-action="ml-edit" data-id="${esc(m.id)}">${icon('pen', 24, 2)}Edit</button>
    <button type="button" class="pill-btn pill-neutral" data-action="ml-archive" data-id="${esc(m.id)}">Remove from list</button></div>` : '';
  return `<div class="mc ml">${head}<div class="mc-body ml-detail"><div class="ml-dmain"><div class="ml-dtop">${pic}<div class="ml-dnum">${nutrition}${portion}</div></div>${ings}${facts}</div>
    <div class="mc-side ml-dside">${context}${manage}</div></div></div>`;
}

/** "kurashiru.com" from a recipe URL (the board shows where, it doesn't open it). */
export function recipeSite(url) {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') : null; } catch { return null; }
}

const fmtG = (g) => (Math.round(g * 10) / 10).toLocaleString('en-US');

// ---- add / edit ---------------------------------------------------------------------

/** Most ingredient rows the form offers (one serving). */
export const MAX_FORM_INGREDIENTS = 8;

/**
 * Typing on the wall: Silk's on-screen keyboard. The fields carry data-f so
 * app.js copies each keystroke into the form state, and the sheet isn't redrawn
 * under a field being typed in.
 */
function formView(v, mv, busy) {
  const f = v.form;
  if (f.quick) return quickView(f, busy);
  const field = (k, label, unit) => `<label class="ml-nf"><span class="k">${label}</span><span class="ml-nin">
    <input class="ml-in num" data-f="${k}" inputmode="decimal" autocomplete="off" value="${esc(f[k])}" aria-label="${label}"><span class="u">${unit}</span></span></label>`;
  const slots = SLOTS.map((sl) => `<button type="button" class="evd-day ${f.slot === sl ? 'on' : ''}" data-action="ml-f-slot" data-slot="${sl}">${SLOT_LABEL[sl]}</button>`).join('');
  const ings = f.ingredients.map((g, i) => `<div class="ml-irow">
    <input class="ml-in" data-f="ing-name" data-i="${i}" autocomplete="off" maxlength="80" value="${esc(g.name)}" placeholder="Ingredient" aria-label="Ingredient ${i + 1}">
    <span class="ml-nin${g.guessed ? ' guess' : ''}"><input class="ml-in num" data-f="ing-grams" data-i="${i}" inputmode="decimal" autocomplete="off" value="${esc(g.grams)}" placeholder="?" aria-label="Grams${g.guessed ? ' (Eva’s guess)' : ''}"><span class="u">${g.guessed ? '~g' : 'g'}</span></span>
    <button type="button" class="ml-x" data-action="ml-f-uning" data-i="${i}" aria-label="Remove ingredient">${icon('close', 22, 2.4)}</button></div>`).join('');
  const addTo = f.addTo ? ` and add to ${SLOT_LABEL[f.addTo.slot].toLowerCase()}` : '';
  const head = `<div class="mc-head"><button type="button" class="pill-btn pill-neutral" data-action="ml-f-cancel">${icon('prev', 26, 2)}Cancel</button>
    <h2 class="mc-title">${f.id ? 'Edit meal' : 'New meal'}</h2>
    <button type="button" class="pill-btn ml-go ml-save" data-action="ml-f-save" ${busy.save ? 'disabled' : ''}>${icon('check', 26, 2.6)}Save${esc(addTo)}</button></div>`;
  return `<div class="mc ml">${head}<div class="mc-body ml-form">
    <div class="ml-fcol">
      <label class="ml-fl"><span class="eyebrow">Name</span><input class="ml-in name" data-f="name" autocomplete="off" maxlength="80" value="${esc(f.name)}" placeholder="e.g. Okonomiyaki"></label>
      <label class="ml-fl"><span class="eyebrow">Portion · optional</span><input class="ml-in" data-f="portion" autocomplete="off" maxlength="80" value="${esc(f.portion)}" placeholder="e.g. 1 bowl, about 350 g"></label>
      <div class="ml-fl"><span class="eyebrow">Usually eaten at</span><div class="evd-days">${slots}</div></div>
      <div class="ml-fl"><span class="eyebrow">Nutrition · one serving</span>
        <div class="ml-nfs">${field('kcal', 'Calories', 'kcal')}${field('protein', 'Protein', 'g')}${field('fat', 'Fat', 'g')}${field('carbs', 'Carbs', 'g')}</div>
        <span class="ml-hint">${icon('eva', 22, 1.9)}Don’t know? Leave all four empty and Eva works them out${f.ingredients.length ? ' from the ingredients' : ''}.</span></div>
    </div>
    <div class="mc-side ml-fside"><span class="eyebrow">Ingredients · optional</span>${ings}
      ${f.ingredients.length < MAX_FORM_INGREDIENTS ? `<button type="button" class="pill-btn pill-neutral ml-addi" data-action="ml-f-ing">${icon('plus', 24, 2.2)}Add ingredient</button>` : ''}
      <span class="ml-hint">Weights for one serving. Not sure? Leave it empty and Eva guesses${f.ingredients.some((g) => g.guessed) ? '; ~g is her guess, type over it to correct' : ''}.</span></div>
  </div></div>`;
}

/** Quick add: what was eaten, for whom, and the numbers only if known. Not a meal to keep. */
function quickView(f, busy) {
  const { day, slot, who } = f.addTo;
  const field = (k, label, unit) => `<label class="ml-nf"><span class="k">${label}</span><span class="ml-nin">
    <input class="ml-in num" data-f="${k}" inputmode="decimal" autocomplete="off" value="${esc(f[k])}" aria-label="${label}"><span class="u">${unit}</span></span></label>`;
  const head = `<div class="mc-head"><button type="button" class="pill-btn pill-neutral" data-action="ml-f-cancel">${icon('prev', 26, 2)}Cancel</button>
    <h2 class="mc-title">Quick add<span class="ml-range">${esc(SLOT_LABEL[slot])} · ${esc(dayShort(day))}</span></h2>
    <button type="button" class="pill-btn ml-go ml-save" data-action="ml-f-save" ${busy.save ? 'disabled' : ''}>${icon('check', 26, 2.6)}Add it</button></div>`;
  const whoRow = ORDER.map((p) => `<button type="button" class="ml-wb sm ${who.includes(p) ? 'on' : ''}" data-action="ml-f-who" data-who="${p}" aria-pressed="${who.includes(p)}">${avatar(p, 36, 14)}<span>${esc(person(p).name)}</span></button>`).join('');
  return `<div class="mc ml">${head}<div class="mc-body ml-form ml-quick">
    <div class="ml-fcol">
      <label class="ml-fl"><span class="eyebrow">What was it?</span><input class="ml-in name" data-f="name" autocomplete="off" maxlength="80" value="${esc(f.name)}" placeholder="e.g. A slice of cheesecake"></label>
      <div class="ml-fl"><span class="eyebrow">If you know · optional</span><div class="ml-nfs two">${field('kcal', 'Calories', 'kcal')}${field('protein', 'Protein', 'g')}</div>
        <span class="ml-hint">${icon('eva', 22, 1.9)}Eva fills in the rest. It goes on the plan once, and doesn’t join your meals.</span></div>
    </div>
    <div class="mc-side ml-fside"><span class="eyebrow">Who ate it</span><div class="ml-dwho">${whoRow}</div></div>
  </div></div>`;
}

/** Quick add's starting state, for one person's slot. */
export function quickFor(day, slot, who) {
  return { quick: true, name: '', kcal: '', protein: '', addTo: { day, slot, who: [...who] } };
}

/** Quick add as a request body, or an error to show. */
export function quickBody(f) {
  const name = String(f.name ?? '').trim();
  if (!name) return 'What was it? Type a name';
  if (name.length > 80) return 'That name is too long';
  const out = { day: f.addTo.day, slot: f.addTo.slot, who: f.addTo.who, name };
  for (const k of ['kcal', 'protein']) {
    const raw = String(f[k] ?? '').trim().replace(',', '.');
    if (!raw) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > (k === 'kcal' ? 5000 : 500)) return 'Numbers only, please';
    out[k] = n;
  }
  return out;
}

/** The form's starting state: blank for a new meal (in this slot), or the meal's own values. */
export function formFor(meal, slot, addTo = null) {
  if (!meal) return { name: '', slot: slot ?? null, portion: '', kcal: '', protein: '', fat: '', carbs: '', ingredients: [], addTo };
  const n = meal.estimating && !meal.nutrition.kcal ? null : meal.nutrition;
  return {
    id: meal.id, name: meal.name, slot: meal.slot ?? null, portion: meal.portion ?? '',
    kcal: n ? String(n.kcal) : '', protein: n ? String(n.protein) : '', fat: n ? String(n.fat) : '', carbs: n ? String(n.carbs) : '',
    ingredients: (meal.ingredients ?? []).map((g) => ({ name: g.name, grams: g.grams == null ? '' : String(g.grams), ...(g.guessed ? { guessed: true } : {}) })), addTo: null,
  };
}

/**
 * The form as a request body, or an error to show. Nutrition is all four or
 * none; ingredient rows with no name are dropped, and a row with no weight is
 * sent as null for Eva to guess. Her guess stays marked until someone types over it.
 */
export function formBody(f) {
  const name = String(f.name ?? '').trim();
  if (!name) return 'Give the meal a name';
  if (name.length > 80) return 'That name is too long';
  const raw = ['kcal', 'protein', 'fat', 'carbs'].map((k) => String(f[k] ?? '').trim().replace(',', '.'));
  const filled = raw.filter(Boolean).length;
  if (filled && filled < 4) return 'Fill in all four numbers, or leave them all for Eva';
  let nutrition = null;
  if (filled) {
    const [kc, p, fa, c] = raw.map(Number);
    if ([kc, p, fa, c].some((x) => !Number.isFinite(x) || x < 0)) return 'Numbers only, please';
    if (kc > 5000 || p > 500 || fa > 500 || c > 500) return 'One of those numbers is too big for a serving';
    nutrition = { kcal: kc, protein: p, fat: fa, carbs: c };
  }
  const ingredients = [];
  for (const g of f.ingredients ?? []) {
    const iname = String(g.name ?? '').trim();
    if (!iname) continue;
    const typed = String(g.grams ?? '').trim().replace(',', '.');
    if (!typed) { ingredients.push({ name: iname.slice(0, 80), grams: null }); continue; }
    const grams = Number(typed);
    if (!Number.isFinite(grams) || grams <= 0 || grams > 5000) return `How many grams of ${iname}?`;
    ingredients.push({ name: iname.slice(0, 80), grams, ...(g.guessed ? { guessed: true } : {}) });
  }
  const portion = String(f.portion ?? '').trim().slice(0, 80);
  return { name, slot: f.slot ?? null, nutrition, ingredients, ...(portion ? { portion } : {}) };
}

// ---- the active view's card ----------------------------------------------------

/**
 * "Today", under the chores: one small tile per person with a target, what
 * today's plan gives them against it (the plan is the log: a photo of
 * something else changes the plan). Empty (the card hides) until someone has a target.
 */
export function todayCard(mv, today) {
  const rows = trackRows(mv, today);
  if (!rows.length) return '';
  const bar = (f, tone, label) => `<span class="ml-ttrack" aria-label="${esc(label)}"><span class="ml-tfill ${tone}" style="width:${Math.round(f * 100)}%"></span></span>`;
  const tiles = rows.map((r) => `<div class="ml-tcol">
      <span class="ml-tp">${avatar(r.who, 30, 12)}<span class="ml-tnm">${esc(person(r.who).name)}</span>${r.verdict && r.planned.kcal ? `<b class="ml-tv ${r.verdict.tone}">${esc(r.verdict.word)}</b>` : ''}</span>
      <span class="ml-tline"><span class="ml-tnum">${kcal(r.planned.kcal)}</span><span class="muted">/ ${kcal(r.target.kcal)} kcal</span>${bar(r.kcal, '', 'Calories against the target')}</span>
      <span class="ml-tline"><span class="ml-tnum p">${Math.round(r.planned.protein)}</span><span class="muted">/ ${r.grams.protein} g protein</span>${bar(r.protein, 'p', 'Protein against the target')}</span></div>`).join('');
  return `<span class="ml-ticon">${icon('dinner', 28)}</span><div class="ml-tcols" style="grid-template-columns: repeat(${rows.length}, minmax(0, 1fr))">${tiles}</div><span class="ml-tgo">${icon('next', 24, 2)}</span>`;
}
