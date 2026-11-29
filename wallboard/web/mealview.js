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
  SLOTS, SLOT_ICON, SLOT_LABEL, dayHead, dayShort, dayVerdict, eatenAsPlanned, kcal, macroSplit, mealMeta, mealOf,
  pickerPage, shownDays, slotItems, targetGrams, trackRows, weekDays, weekHasPlan, weekLabel, weekName, addDays, mondayOf, dayHead as head,
} from './meals.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const avatar = (id, size = 32, font = 13) => {
  const p = person(id);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${p.bg};color:${p.fg};font-size:${font}px">${esc(p.ini)}</span>`;
};
const everyone = (who) => ORDER.every((p) => who.includes(p));

/** The whole sheet body. */
export function mealsSheet(v, mv, today, busy = {}) {
  if (v.form) return formView(v, mv, busy);
  if (v.detail) return detailView(v, mv);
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
  const quick = v.tab === 'plan' ? headActions(v, mv, today, busy) : '';
  const head = `<div class="mc-head"><div class="mc-toggle">${tabs}</div>${title}${quick}${nav}</div>`;
  return `<div class="mc ml">${head}<div class="mc-body ml-body">${v.tab === 'targets' ? targetsBody(mv) : planBody(v, mv, today, busy)}</div></div>`;
}

// ---- plan ------------------------------------------------------------------------

function planBody(v, mv, today, busy) {
  const preview = !!(v.preview && mv?.suggestion?.week === v.week);
  const days = shownDays(mv, v.week, preview);
  // One day at a time (a week of names didn't fit the wall): the week is a strip of days to tap.
  const strip = weekDays(v.week).map((d) => {
    const h = dayHead(d);
    const planned = SLOTS.some((sl) => slotItems(days, d, sl).length);
    const cls = ['ml-dh', d === today ? 'today' : '', d === v.day ? 'on' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-action="ml-day" data-day="${d}" aria-label="${esc(dayShort(d))}"><span class="mc-wd">${h.weekday}</span><span class="mc-n">${h.date}</span><span class="ml-dot${planned ? ' on' : ''}"></span></button>`;
  }).join('');
  const people = dayPeople(days, v.day);
  const heads = people.map((w) => personHead(mv, days, v.day, w, preview)).join('');
  const rows = SLOTS.map((slot) => `<div class="ml-slot"><span class="ico">${icon(SLOT_ICON[slot], 26, 1.9)}</span>${SLOT_LABEL[slot]}</div>${
    people.map((w) => cell(mv, days, v.day, slot, w, preview, v.day < today)).join('')}`).join('');
  const grid = `<div class="ml-grid" style="grid-template-columns: 150px repeat(${people.length}, minmax(0, 1fr))"><span></span>${heads}${rows}</div>`;
  return `<div class="ml-main">${actions(v, mv, today, busy, preview)}<div class="ml-strip">${strip}</div>${grid}</div>`;
}

/** The day's columns: the household, plus anyone else a plan names. */
function dayPeople(days, day) {
  const extra = new Set();
  for (const sl of SLOTS) for (const it of slotItems(days, day, sl)) for (const w of it.who) if (!ORDER.includes(w)) extra.add(w);
  return [...ORDER, ...[...extra].sort()];
}

/** A person's column head: their day against their target, protein first. */
function personHead(mv, days, day, w, preview) {
  const t = mv?.targets?.[w] ?? null;
  const tot = preview ? previewTotal(mv, days, day, w) : mv?.totals?.[day]?.[w] ?? { planned: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, eaten: null };
  const verdict = dayVerdict(tot.planned, t);
  const split = macroSplit(tot.planned);
  const kc = t ? `${kcal(tot.planned.kcal)}<span class="muted"> / ${kcal(t.kcal)} kcal</span>` : `${kcal(tot.planned.kcal)}<span class="muted"> kcal</span>`;
  const bar = t ? `<span class="ml-track"><span class="ml-fill ${verdict?.tone ?? ''}" style="width:${Math.min(100, Math.round((verdict?.frac ?? 0) * 80))}%"></span><span class="ml-goal"></span></span>` : '';
  const mac = (k, lbl) => `<span class="${k === 'protein' ? 'p' : ''}">${lbl} ${split ? split[k] : '–'}${t ? `<span class="muted">/${t[k]}</span>` : ''}%</span>`;
  const eaten = tot.eaten ? `<span class="ml-eaten">${icon('check', 16, 3)}Ate ${kcal(tot.eaten.kcal)} kcal</span>` : '';
  return `<div class="ml-ph">${avatar(w, 44, 16)}<div class="ml-phb"><span class="ml-phn">${esc(person(w).name)}</span>
    <span class="ml-pk">${kc}</span>${bar}<span class="ml-pm">${mac('protein', 'P')}${mac('fat', 'F')}${mac('carbs', 'C')}</span>
    ${verdict && split ? `<span class="ml-verdict ${verdict.tone}">${esc(verdict.word)}</span>` : ''}${eaten}</div></div>`;
}

/** One person's slot: the meals they eat there. Shared ones carry the others' initials. */
function cell(mv, days, day, slot, w, preview, past) {
  const all = slotItems(days, day, slot);
  const mine = all.map((it, i) => ({ it, i })).filter(({ it }) => it.who.includes(w));
  const chips = mine.slice(0, 2).map(({ it, i }) => {
    const m = mealOf(mv, it.mealId);
    const ate = !preview && eatenAsPlanned(mv, day, slot, it.mealId);
    const others = it.who.filter((x) => x !== w);
    // A family meal (everyone) just gets the edge mark; a partly shared one says with whom.
    const shared = others.length && !everyone(it.who) ? `<span class="ml-shared">${icon('people', 16, 2)}${others.map((x) => esc(person(x).ini)).join(' ')}</span>` : '';
    const act = ` data-action="ml-meal" data-id="${esc(it.mealId)}" data-day="${day}" data-slot="${slot}" data-index="${i}" data-for="${w}"${preview ? ' data-preview="1"' : ''}`;
    const meta = m && !(m.estimating && !m.nutrition.kcal) ? `<span class="ml-cm">${kcal(m.nutrition.kcal)} kcal · ${Math.round(m.nutrition.protein)} g P</span>` : '';
    return `<button type="button" class="ml-chip${ate ? ' ate' : ''}${others.length ? ' sh' : ''}"${act}><span class="ml-cn">${ate ? icon('check', 16, 3) : ''}${esc(m?.name ?? 'A meal')}</span>${meta}${shared}</button>`;
  }).join('');
  const more = mine.length > 2 ? `<span class="mc-more">+${mine.length - 2} more</span>` : '';
  const cls = ['ml-cell', preview ? 'preview' : '', past ? 'past' : '', mine.length ? '' : 'empty'].filter(Boolean).join(' ');
  const label = `${person(w).name}’s ${SLOT_LABEL[slot].toLowerCase()}, ${dayShort(day)}: ${mine.length ? mine.map(({ it }) => mealOf(mv, it.mealId)?.name ?? 'a meal').join(', ') : 'nothing yet'}`;
  // Previewing Eva's week is look-only: the cells don't open the picker.
  const act = preview ? '' : ` data-action="ml-pick" data-day="${day}" data-slot="${slot}" data-for="${w}"`;
  const plus = preview ? '' : `<span class="ml-plus">${icon('plus', mine.length ? 20 : 28, 2)}</span>`;
  return `<div class="${cls}"${act} role="button" aria-label="${esc(label)}">${chips}${more}${plus}</div>`;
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
  return '';
}

/** Copy last week and Ask Eva sit in the head, so the day gets the height. */
function headActions(v, mv, today, busy) {
  if (mv?.suggestion?.week === v.week || mv?.request?.week === v.week) return '';
  if (v.week < mondayOf(today)) return '<span class="ml-hnote">A week that’s over</span>';
  const canCopy = weekHasPlan(mv, addDays(v.week, -7));
  return `<div class="ml-hact"><button type="button" class="pill-btn pill-neutral" data-action="ml-copy" ${canCopy && !busy.copy ? '' : 'disabled'}>${icon('undo', 26, 2)}Copy last week</button>
    <button type="button" class="pill-btn pill-neutral" data-action="ml-ask" ${busy.ask ? 'disabled' : ''}>${icon('eva', 28, 1.9)}Ask Eva</button></div>`;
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
  const back = `<button type="button" class="pill-btn pill-neutral" data-action="ml-unpick">${icon('prev', 26, 2)}Day</button>`;
  const forWhom = who.length === 1 ? `${person(who[0]).name}’s ${SLOT_LABEL[slot].toLowerCase()}` : SLOT_LABEL[slot];
  const head = `<div class="mc-head">${back}<h2 class="mc-title">${v.pick.swap ? 'Swap · ' : ''}${esc(forWhom)}<span class="ml-range">${esc(dayShort(day))}</span></h2>
    <button type="button" class="pill-btn ml-go ml-new" data-action="ml-new">${icon('plus', 26, 2.2)}New meal</button></div>`;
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
  const backTo = v.pick ? SLOT_LABEL[v.pick.slot] : 'Day';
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
    const ate = eatenAsPlanned(mv, d.day, d.slot, m.id);
    // Sharing: tap someone to add them to this meal, or take them off it.
    const who = it ? `<span class="eyebrow ml-sh-h">${icon('people', 18, 2)}Who’s eating · tap to share</span><div class="ml-dwho">${ORDER.map((p) =>
      `<button type="button" class="ml-wb sm ${it.who.includes(p) ? 'on' : ''}" data-action="ml-dwho" data-who="${p}" aria-pressed="${it.who.includes(p)}">${avatar(p, 36, 14)}<span>${esc(person(p).name)}</span></button>`).join('')}</div>` : '';
    const forName = d.for && it && it.who.length > 1 ? ` for ${person(d.for).name}` : '';
    context = `<span class="eyebrow">Planned</span><span class="ml-ctx">${esc(SLOT_LABEL[d.slot])} · ${esc(dayShort(d.day))}</span>
      ${ate ? `<span class="ml-eaten">${icon('check', 18, 3)}Eaten as planned</span>` : ''}${who}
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
 * "Today's nutrition", under the chores: per person with a target, what's been
 * eaten (photo logs) and what's planned, against their day. Empty (the card
 * hides) until someone has a target.
 */
export function todayCard(mv, today) {
  const rows = trackRows(mv, today);
  if (!rows.length) return '';
  const bar = (b, label) => `<span class="ml-ttrack" aria-label="${esc(label)}"><span class="ml-tplan" style="width:${Math.round(b.planned * 100)}%"></span><span class="ml-teat" style="width:${Math.round(b.eaten * 100)}%"></span></span>`;
  const cols = rows.map((r) => {
    const ate = r.eaten;
    return `<div class="ml-tcol">
      <span class="ml-tp">${avatar(r.who, 36, 14)}<span>${esc(person(r.who).name)}</span></span>
      <span class="ml-tline"><span class="ml-tn">${kcal(ate?.kcal ?? 0)}</span><span class="muted"> / ${kcal(r.target.kcal)} kcal</span></span>
      ${bar(r.bar, 'Calories eaten and planned')}
      <span class="ml-tline p"><span class="k">Protein</span><span class="ml-tn sm">${Math.round(ate?.protein ?? 0)}</span><span class="muted"> / ${r.grams.protein} g</span></span>
      ${bar(r.protein, 'Protein eaten and planned')}
      <span class="ml-tsub">${ate ? '' : 'Nothing logged yet · '}Planned ${kcal(r.planned.kcal)} kcal${r.verdict && r.planned.kcal ? ` · <b class="${r.verdict.tone}">${esc(r.verdict.word)}</b>` : ''}</span></div>`;
  }).join('');
  return `<div class="card-head"><span class="ico-muted">${icon('dinner', 32)}</span><span class="card-title">Today’s nutrition</span>
    <span class="ml-tkey"><span class="ml-teat"></span>Eaten<span class="ml-tplan"></span>Planned</span><span class="wk-all">Plan${icon('next', 22, 2)}</span></div>
    <div class="ml-tcols" style="grid-template-columns: repeat(${rows.length}, minmax(0, 1fr))">${cols}</div>`;
}
