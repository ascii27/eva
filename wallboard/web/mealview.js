// The meal planner sheet's markup (ASC-69): HTML strings only, no DOM, like
// monthview.js. Styles: `.ml-*` in styles.css. Every control is a single tap
// (data-action, handled in app.js): no typing, swiping or scrolling on the wall.
//
// view: { tab: 'plan' | 'targets', week: monday, day, pick: null | { day, slot, who, page }, preview }
// mv:   server.meals (server/meals.ts mealsView)
// busy: { copy, ask, approve } — a request in flight disables its button

import { icon } from './icons.js';
import { ORDER, person } from './household.js';
import {
  SLOTS, SLOT_ICON, SLOT_LABEL, dayHead, dayShort, dayVerdict, eatenAsPlanned, kcal, macroSplit, mealMeta, mealOf,
  panelPeople, pickerPage, shownDays, slotItems, targetGrams, weekDays, weekHasPlan, weekLabel, weekName, addDays, mondayOf, dayHead as head,
} from './meals.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const avatar = (id, size = 32, font = 13) => {
  const p = person(id);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${p.bg};color:${p.fg};font-size:${font}px">${esc(p.ini)}</span>`;
};
const everyone = (who) => ORDER.every((p) => who.includes(p));

/** The whole sheet body. */
export function mealsSheet(v, mv, today, busy = {}) {
  if (v.pick) return picker(v, mv);
  const tabs = [['plan', 'Plan'], ['targets', 'Targets']].map(([k, label]) =>
    `<button type="button" class="evd-day ${v.tab === k ? 'on' : ''}" data-action="ml-tab" data-tab="${k}">${label}</button>`).join('');
  const weeks = mv?.weeks ?? [];
  const i = weeks.indexOf(v.week);
  const nav = v.tab === 'plan' ? `<div class="mc-nav"><button type="button" class="round-btn" data-action="ml-week" data-dir="-1" aria-label="Week before" ${i > 0 ? '' : 'disabled'}>${icon('prev', 32, 2)}</button>
    <button type="button" class="round-btn" data-action="ml-week" data-dir="1" aria-label="Week after" ${i >= 0 && i < weeks.length - 1 ? '' : 'disabled'}>${icon('next', 32, 2)}</button></div>` : '';
  const title = v.tab === 'plan'
    ? `<h2 class="mc-title">${esc(weekName(v.week, today))}<span class="ml-range">${esc(weekLabel(v.week))}</span></h2>`
    : '<h2 class="mc-title">Daily targets</h2>';
  const head = `<div class="mc-head"><div class="mc-toggle">${tabs}</div>${title}${nav}</div>`;
  return `<div class="mc ml">${head}<div class="mc-body ml-body">${v.tab === 'targets' ? targetsBody(mv) : planBody(v, mv, today, busy)}</div></div>`;
}

// ---- plan ------------------------------------------------------------------------

function planBody(v, mv, today, busy) {
  const preview = !!(v.preview && mv?.suggestion?.week === v.week);
  const days = shownDays(mv, v.week, preview);
  const heads = weekDays(v.week).map((d) => {
    const h = dayHead(d);
    const cls = ['ml-dh', d === today ? 'today' : '', d === v.day ? 'on' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-action="ml-day" data-day="${d}" aria-label="${esc(dayShort(d))}"><span class="mc-wd">${h.weekday}</span><span class="mc-n">${h.date}</span></button>`;
  }).join('');
  const rows = SLOTS.map((slot) => `<div class="ml-slot"><span class="ico">${icon(SLOT_ICON[slot], 26, 1.9)}</span>${SLOT_LABEL[slot]}</div>${
    weekDays(v.week).map((d) => cell(mv, days, d, slot, d === v.day, preview, d < today)).join('')}`).join('');
  const grid = `<div class="ml-grid"><span></span>${heads}${rows}</div>`;
  return `<div class="ml-main">${actions(v, mv, today, busy, preview)}${grid}</div>${dayPanel(mv, v.day, today, preview ? days : null)}`;
}

function cell(mv, days, day, slot, on, preview, past) {
  const items = slotItems(days, day, slot);
  const chips = items.slice(0, 3).map((it) => {
    const m = mealOf(mv, it.mealId);
    const ate = !preview && eatenAsPlanned(mv, day, slot, it.mealId);
    const who = everyone(it.who) ? '' : `<span class="ml-who">${it.who.map((w) => esc(person(w).ini)).join(' ')}</span>`;
    return `<span class="ml-chip${ate ? ' ate' : ''}">${ate ? icon('check', 16, 3) : ''}<span class="ml-cn">${esc(m?.name ?? 'A meal')}</span>${who}</span>`;
  }).join('');
  const more = items.length > 3 ? `<span class="mc-more">+${items.length - 3} more</span>` : '';
  const cls = ['ml-cell', on ? 'on' : '', preview ? 'preview' : '', past ? 'past' : '', items.length ? '' : 'empty'].filter(Boolean).join(' ');
  const label = `${SLOT_LABEL[slot]}, ${dayShort(day)}: ${items.length ? items.map((it) => mealOf(mv, it.mealId)?.name ?? 'a meal').join(', ') : 'nothing yet'}`;
  // Previewing Eva's week is look-only: the cells don't open the picker.
  const act = preview ? '' : ` data-action="ml-pick" data-day="${day}" data-slot="${slot}"`;
  return `<button type="button" class="${cls}"${act} aria-label="${esc(label)}">${chips}${more}${items.length || preview ? '' : `<span class="ml-plus">${icon('plus', 28, 2)}</span>`}</button>`;
}

/** The row over the grid: Eva's suggestion, or the asking state, or the two shortcuts. */
function actions(v, mv, today, busy, preview) {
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
  if (v.week < mondayOf(today)) return `<div class="ml-bar"><span class="ml-bs">A week that’s over · plans stay to copy from</span></div>`;
  const prev = addDays(v.week, -7);
  const canCopy = weekHasPlan(mv, prev);
  return `<div class="ml-bar">
    <button type="button" class="pill-btn pill-neutral" data-action="ml-copy" ${canCopy && !busy.copy ? '' : 'disabled'}>${icon('undo', 26, 2)}Copy last week</button>
    <button type="button" class="pill-btn pill-neutral" data-action="ml-ask" ${busy.ask ? 'disabled' : ''}>${icon('eva', 28, 1.9)}Ask Eva for a week</button></div>`;
}

/** The selected day, per person: planned against their target, and what was eaten. */
function dayPanel(mv, day, today, previewDays) {
  const people = panelPeople(mv, day, previewDays);
  const rows = people.map((w) => {
    const t = mv?.targets?.[w] ?? null;
    const tot = previewDays ? previewTotal(mv, previewDays, day, w) : mv?.totals?.[day]?.[w] ?? { planned: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, eaten: null };
    const verdict = dayVerdict(tot.planned, t);
    const split = macroSplit(tot.planned);
    const bar = t ? `<span class="ml-track"><span class="ml-fill ${verdict?.tone ?? ''}" style="width:${Math.min(100, Math.round((verdict?.frac ?? 0) * 80))}%"></span><span class="ml-goal"></span></span>` : '';
    const kc = t ? `${kcal(tot.planned.kcal)} <span class="muted">/ ${kcal(t.kcal)} kcal</span>` : `${kcal(tot.planned.kcal)} kcal`;
    const macros = ['protein', 'fat', 'carbs'].map((k) => {
      const got = split ? `${split[k]}%` : '–';
      return `<span class="ml-mac${k === 'protein' ? ' p' : ''}"><span class="k">${k}</span><span class="v">${got}</span>${t ? `<span class="g">goal ${t[k]}%</span>` : ''}</span>`;
    }).join('');
    const eaten = tot.eaten ? `<span class="ml-eaten">${icon('check', 18, 3)}Eaten ${kcal(tot.eaten.kcal)} kcal · ${Math.round(tot.eaten.protein)} g protein</span>` : '';
    return `<div class="ml-person">${avatar(w, 48, 18)}<div class="ml-pb"><span class="ml-pk">${kc}</span>${bar}
      <span class="ml-macs">${macros}</span>${verdict ? `<span class="ml-verdict ${verdict.tone}">${esc(verdict.word)}</span>` : ''}${eaten}</div></div>`;
  }).join('');
  const weekday = head(day).weekday;
  const date = dayShort(day).slice(4);
  return `<div class="mc-side ml-side"><div class="mc-side-head"><span class="eyebrow">${esc(weekday)}${day === today ? ' · today' : ''}</span><span class="mc-date">${esc(date)}</span></div>
    ${rows || '<div class="ev-empty">No targets yet · set them under Targets</div>'}</div>`;
}

/** While previewing Eva's week the server has no totals for it: sum her plan here. */
function previewTotal(mv, days, day, who) {
  const planned = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const slot of SLOTS) for (const it of slotItems(days, day, slot)) {
    const m = mealOf(mv, it.mealId);
    if (!m || !it.who.includes(who)) continue;
    for (const k of Object.keys(planned)) planned[k] += m.nutrition[k];
  }
  return { planned, eaten: null };
}

// ---- picker ----------------------------------------------------------------------

function picker(v, mv) {
  const { day, slot, who } = v.pick;
  const items = slotItems(mv?.days, day, slot);
  const back = `<button type="button" class="pill-btn pill-neutral" data-action="ml-unpick">${icon('prev', 26, 2)}Week</button>`;
  const head = `<div class="mc-head">${back}<h2 class="mc-title">${SLOT_LABEL[slot]}<span class="ml-range">${esc(dayShort(day))}</span></h2></div>`;
  const whoRow = `<div class="ml-whorow"><span class="eyebrow">Who’s eating</span>${ORDER.map((p) =>
    `<button type="button" class="ml-wb ${who.includes(p) ? 'on' : ''}" data-action="ml-who" data-who="${p}" aria-pressed="${who.includes(p)}">${avatar(p, 44, 16)}<span>${esc(person(p).name)}</span></button>`).join('')}</div>`;
  const current = items.length ? `<div class="ml-current"><span class="eyebrow">Planned</span>${items.map((it, i) => {
    const m = mealOf(mv, it.mealId);
    return `<span class="ml-cur"><span class="ml-cn">${esc(m?.name ?? 'A meal')}</span>${everyone(it.who) ? '' : it.who.map((w) => avatar(w, 28, 11)).join('')}
      <button type="button" class="ml-x" data-action="ml-remove" data-index="${i}" aria-label="Take ${esc(m?.name ?? 'it')} off">${icon('close', 22, 2.4)}</button></span>`;
  }).join('')}</div>` : '';
  const pg = pickerPage(mv, slot, v.pick.page ?? 0);
  const tiles = pg.items.map((m) => `<div class="ml-tile${m.standard ? ' std' : ''}">
      <button type="button" class="ml-tb" data-action="ml-add" data-id="${esc(m.id)}"><span class="ml-tn">${esc(m.name)}</span><span class="ml-tm">${esc(mealMeta(m))}</span>${m.source === 'photo' ? `<span class="ml-src">${icon('photo', 18, 1.9)}From a photo</span>` : ''}</button>
      <button type="button" class="ml-star ${m.standard ? 'on' : ''}" data-action="ml-star" data-id="${esc(m.id)}" aria-pressed="${m.standard}" aria-label="${m.standard ? 'Standard' : 'Make it a standard'}">${icon('star', 28, 2)}</button></div>`).join('');
  const empty = pg.total ? '' : `<div class="ml-none"><span class="ml-eva">${icon('eva', 40, 1.9)}</span><span><b>No meals yet.</b> Send Eva a photo of a meal on Slack, or tell her a dish and its ingredients, and it lands here.</span></div>`;
  const foot = pg.pages > 1 ? `<div class="evb-foot"><button type="button" class="pill-btn pill-neutral" data-action="ml-page" data-dir="-1" ${pg.page === 0 ? 'disabled' : ''}>${icon('prev', 26, 2)}Back</button>
    <span class="evb-page">Page ${pg.page + 1} of ${pg.pages}</span>
    <button type="button" class="pill-btn pill-neutral" data-action="ml-page" data-dir="1" ${pg.page === pg.pages - 1 ? 'disabled' : ''}>More${icon('next', 26, 2)}</button></div>` : '';
  return `<div class="mc ml">${head}<div class="ml-pick">${whoRow}${current}
    <span class="eyebrow ml-libh">Tap a meal to add it · ${icon('star', 18, 2)} keeps it at the top</span>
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
