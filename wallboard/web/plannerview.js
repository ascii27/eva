// The meal planner with Eva (ASC-71): HTML strings only, like mealview.js.
// Reference: design/MealPlannerStart, …Planning, …Review, …Settings (.dc.html);
// styles `.mp-*` in styles.css. Every control is a single tap (data-action,
// handled by plannerAction in app.js).
//
// p:  sheet.planner = { screen: 'plan' | 'settings', week, start, asks: [], sel: null | { row, col } }
// mv: server.meals (server/meals.ts mealsView)

import { icon } from './icons.js';
import { ORDER, person } from './household.js';
import { SLOT_LABEL, cadenceGoal, dayHead, dayShort, kcal, mealOf, weekDays, weekLabel, weekName } from './meals.js';
import {
  ADULTS, ASK_LABEL, KIDS, PORTIONS, STARTS, WANTS, altDelta, cellAt, draftAverage, fracLabel, isNew, ourPicks, planScreen,
  plannedCount, plannerWeeks, portionOf, reviewRows, rowCells, rowItems, spanWords, weekRows,
} from './planner.js';
import { mealFacts, mealIngredients, mealKcal, mealMacros, mealPic, mealPortion } from './mealinfo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const avatar = (id, size, font) => {
  const p = person(id);
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${p.bg};color:${p.fg};font-size:${font}px">${esc(p.ini)}</span>`;
};
const names = (ids) => ids.map((w) => person(w).name).join(' and ');
const back = (label = 'Week') => `<button type="button" class="pill-btn pill-neutral mp-back" data-action="mp-back">${icon('prev', 26, 2.2)}${label}</button>`;
const evaChip = (size) => `<span class="mp-evac" style="width:${size}px;height:${size}px">${icon('eva', Math.round(size * 0.54), 1.6)}</span>`;

/** The planner sheet: Start, Eva planning, the review of her draft, or Settings. */
export function plannerSheet(p, mv, today, busy = {}) {
  if (p.screen === 'settings') return settingsView(mv);
  const screen = planScreen(mv, p.week);
  if (screen === 'review') return reviewView(p, mv, today, busy);
  if (screen === 'planning') return planningView(p, mv, today, busy);
  return startView(p, mv, today, busy);
}

/** What the plan is shaped by, as short chips ("Own breakfasts & lunches", "Dinner together, portions to targets"). */
function shapeChips(st) {
  const PLURAL = { breakfast: 'breakfasts', lunch: 'lunches', dinner: 'dinners' };
  const each = ['breakfast', 'lunch', 'dinner'].filter((s) => !st.together.includes(s)).map((s) => PLURAL[s]);
  const chips = [];
  if (each.length) chips.push(`Own ${each.join(' & ')}`);
  if (st.together.includes('dinner')) chips.push('Dinner together, portions to targets');
  return chips;
}

// ---- start ------------------------------------------------------------------

function startView(p, mv, today, busy) {
  const st = mv?.settings ?? { together: ['dinner'], dinnerJoin: [], snack: {} };
  const [w0, w1, w2] = plannerWeeks(today);
  const weeks = [[w0, 'This week', '· rest of it'], [w1, 'Next week', `· ${weekLabel(w1)}`], [w2, 'Week after', `· ${weekLabel(w2)}`]].map(([w, label, sub]) =>
    `<button type="button" class="mp-chip${p.week === w ? ' on' : ''}" data-action="mp-week" data-week="${w}">${label}<span class="mp-csub">${esc(sub)}</span></button>`).join('');
  const n = plannedCount(mv, p.week);
  const starts = STARTS.map((s) => `<button type="button" class="mp-start${p.start === s.id ? ' on' : ''}" data-action="mp-start" data-start="${s.id}" aria-pressed="${p.start === s.id}">
    <b>${esc(s.title)}</b><span>${esc(typeof s.sub === 'function' ? s.sub(n) : s.sub)}</span></button>`).join('');
  const asks = Object.entries(ASK_LABEL).map(([id, label]) => `<button type="button" class="mp-chip${p.asks.includes(id) ? ' on' : ''}" data-action="mp-ask" data-ask="${id}" aria-pressed="${p.asks.includes(id)}">${esc(label)}</button>`).join('');

  const adults = ADULTS.filter((w) => mv?.targets?.[w]);
  const targets = adults.map((w) => {
    const t = mv.targets[w];
    return `<div class="mp-tgt">${avatar(w, 48, 17)}<span><b>${esc(person(w).name)}</b><span class="mp-tgs"><span class="mp-num">${kcal(t.kcal)}</span> kcal · <span class="mp-num p">${t.grams.protein} g</span> protein</span></span></div>`;
  }).join('') || '<p class="mp-say">Nobody has a target yet: Eva plans to a sensible day. Goals are set in Cadence.</p>';
  const each = ['breakfast', 'lunch'].filter((s) => !st.together.includes(s));
  const how = `${each.length ? `Each of you gets your own ${each.join(' and ')}; ` : ''}${st.together.includes('dinner') ? 'dinner is together, sized to each target.' : 'dinner is planned for each of you.'} Snack calories are set aside, not planned. Change any of it in Settings.`;
  const lib = (mv?.library ?? []).filter((m) => !m.archived).length;
  const canCopy = weekDays(p.week).some((d) => Object.keys(mv?.days?.[addWeek(d, -1)] ?? {}).length);

  const head = `<div class="mc-head">${back()}<h2 class="mc-title">Plan a week with Eva</h2>
    <button type="button" class="pill-btn mp-set" data-action="mp-settings">${icon('sliders', 26, 2)}Settings</button></div>`;
  return `<div class="mc ml mp">${head}<div class="mp-sbody">
    <div class="mp-scol">
      <div class="mp-grp"><span class="eyebrow">Which week</span><div class="mp-chips">${weeks}</div></div>
      <div class="mp-grp"><span class="eyebrow">Start from</span><div class="mp-starts">${starts}</div></div>
      <div class="mp-grp"><span class="eyebrow">Anything to ask for? · tap any</span><div class="mp-chips wrap">${asks}</div></div>
    </div>
    <div class="mp-side"><span class="eyebrow">Eva plans to</span>${targets}
      <p class="mp-say">${esc(how)}</p>
      <p class="mp-say">She uses your ${lib} meal${lib === 1 ? '' : 's'} and finds new ones on Kurashiru and Delish Kitchen: simple dishes, Ozeki and Sagaya ingredients.</p>
      <span class="mp-grow"></span>
      <button type="button" class="mp-go" data-action="mp-go" ${busy.ask ? 'disabled' : ''}>${icon('eva', 34, 1.9)}Ask Eva to plan it</button>
      <p class="mp-fine">Takes a few minutes. Nothing on the board changes until you tap Use this plan.</p>
      <button type="button" class="mp-copy" data-action="mp-copy" ${canCopy && !busy.copy ? '' : 'disabled'}>${icon('undo', 24, 2)}Just copy last week as it is</button>
    </div></div></div>`;
}

const addWeek = (day, n) => { const d = new Date(Date.parse(day + 'T00:00:00Z') + n * 7 * 86_400_000); return d.toISOString().slice(0, 10); };

// ---- Eva is planning ----------------------------------------------------------

function planningView(p, mv, today, busy) {
  const q = mv.request;
  const start = STARTS.find((s) => s.id === q.start)?.title ?? 'A fresh week';
  const chips = [start, ...q.asks.map((a) => ASK_LABEL[a]).filter(Boolean), ...shapeChips(mv.settings)]
    .map((c) => `<span class="mp-ech">${esc(c)}</span>`).join('');
  const heads = weekDays(p.week).map((d) => { const h = dayHead(d); return `<span class="mp-gdh">${h.weekday.toUpperCase()} ${h.date}</span>`; }).join('');
  const rows = reviewRows(mv.settings);
  const ghost = rows.map((r) => `<span class="mp-glab">${r.who ? (r.first ? `${SLOT_LABEL[r.slot]}<span>each of you</span>` : '') : SLOT_LABEL[r.slot]}</span>${'<span class="mp-gh"></span>'.repeat(7)}`).join('');
  return `<div class="mc ml mp">${head(p, today)}
    <div class="mp-wait">${evaChip(120)}
      <div class="mp-wt"><h3>Eva is planning ${esc(weekName(p.week, today).toLowerCase())}</h3>
        <p>Usually 2–4 minutes. You can close this; the Meal planner button and the Meals card will say when her week is ready.</p>
        <div class="mp-echs">${chips}</div></div>
      <div class="mp-wb"><button type="button" class="pill-btn ml-go" data-action="sheet-close">Close for now</button>
        <button type="button" class="pill-btn mp-plain" data-action="mp-never" ${busy.ask ? 'disabled' : ''}>Never mind</button></div></div>
    <div class="mp-ghost" style="grid-template-rows: 36px repeat(${rows.length}, minmax(0, 1fr))"><span></span>${heads}${ghost}</div></div>`;
}

function head(p, today, extra = '') {
  // The review's head is full (draft chip, Redo, Use): dates only there.
  const range = extra ? weekLabel(p.week) : `${weekName(p.week, today)} · ${weekLabel(p.week)}`;
  return `<div class="mc-head">${back()}<h2 class="mc-title">Eva’s plan<span class="ml-range">${esc(range)}</span></h2>${extra}</div>`;
}

// ---- review Eva's draft ----------------------------------------------------------

function reviewView(p, mv, today, busy) {
  const s = mv.suggestion;
  const redoing = mv.request?.week === p.week;
  const extra = `<span class="mp-draft">Draft · not on the board yet</span><span class="mp-grow"></span>
    <button type="button" class="pill-btn pill-neutral" data-action="mp-redo" ${redoing || busy.ask ? 'disabled' : ''}>${icon('redo', 26, 2)}Redo unpinned</button>
    <button type="button" class="pill-btn ml-go" data-action="mp-use" ${busy.approve || redoing ? 'disabled' : ''}>${icon('check', 26, 2.6)}Use this plan</button>`;
  const rows = reviewRows(mv.settings);
  const sizes = rows.map((r) => (r.who ? (r.slot === 'breakfast' ? '100px' : '116px') : 'minmax(0, 1fr)')).join(' ');
  const heads = weekDays(s.week).map((d) => { const h = dayHead(d); return `<span class="mp-dh${d === today ? ' today' : ''}">${h.weekday.toUpperCase()} <span class="mp-num">${h.date}</span></span>`; }).join('');
  const labels = rows.map((r, i) => `<div class="mp-lab" style="grid-column:1;grid-row:${i + 2}">${r.who ? `${r.first ? SLOT_LABEL[r.slot] : ''}<span class="mp-pp">${avatar(r.who, 26, 11)}${esc(person(r.who).name)}</span>` : `${SLOT_LABEL[r.slot]}<span class="mp-pp">Together</span>`}</div>`).join('');
  const cells = rows.flatMap((r, ri) => rowCells(s, r).map((c) => {
    const on = !!p.sel && p.sel.row === ri && p.sel.col >= c.col && p.sel.col < c.col + c.span;
    return cardHtml(mv, r, ri, c, on, `data-action="mp-sel" data-row="${ri}" data-col="${c.col}"`);
  })).join('');
  const people = ADULTS.map((w) => railPerson(mv, s, w)).filter(Boolean).join('');
  const kids = KIDS.filter((k) => mv.settings.dinnerJoin.includes(k));
  const kidNote = kids.length && mv.settings.together.includes('dinner') ? `<div class="mp-kids"><b>${esc(names(kids))}</b><br>Dinners with us · no targets</div>` : '';
  const note = s.note ? `<div class="mp-note">${evaChip(38)}<p>${esc(s.note)}</p></div>` : '';
  const sel = p.sel ? drawer(p, mv, s, rows) : '';
  const bar = redoing ? `<div class="mp-toast">${evaChip(56)}<span class="mp-tt"><b>Eva is redoing the unpinned meals</b><span>Keeping ${mv.request.keep.length} you pinned or changed, and your portions · a few minutes</span></span>
    <button type="button" class="pill-btn pill-neutral" data-action="mp-never">Never mind</button></div>` : '';
  return `<div class="mc ml mp mp-review">${head(p, today, extra)}<div class="mp-rbody">
    <div class="mp-rail"><span class="eyebrow">A day, on average</span>${people}${kidNote}<span class="mp-grow"></span>${note}</div>
    <div class="mp-grid" style="grid-template-rows: 34px ${sizes}"><span></span>${heads}${labels}${cells}</div></div>${sel}${bar}</div>`;
}

function railPerson(mv, s, w) {
  const a = draftAverage(mv, s, w);
  if (!a) return '';
  const tone = a.good ? 'good' : 'warn';
  return `<div class="mp-avg">
    <div class="mp-avh">${avatar(w, 38, 14)}<b>${esc(person(w).name)}</b></div>
    <div class="mp-avk"><span class="mp-num">${kcal(a.kcal)}</span> / ${kcal(a.target.kcal)} kcal</div>
    ${a.snack ? `<div class="mp-avs">incl. ${kcal(a.snack)} kcal for snacks</div>` : ''}
    <div class="mp-track"><span class="mp-fill ${tone}" style="width:${Math.min(100, Math.round(a.frac * 80))}%"></span><span class="mp-goal"></span></div>
    <div class="mp-avk"><span class="mp-num p">${Math.round(a.protein)}</span> / ${a.goal} g protein</div>
    <div class="mp-avv ${tone}">${esc(a.word)}</div></div>`;
}

/**
 * One card of a week (Eva's draft, or the board's own): a together meal with its
 * picture and portions, a wide repeat, or one day's meal. `act` is its tap.
 */
function cardHtml(mv, row, ri, c, on, act, extra = '') {
  const pos = `grid-column: ${c.col + 2} / span ${c.span}; grid-row: ${ri + 2}`;
  if (!c.item) {
    return `<button type="button" class="mp-card empty${on ? ' sel' : ''}${extra}" style="${pos}" ${act} aria-label="Nothing planned, ${esc(spanWords(c.days))}">${icon('plus', 24, 2)}</button>`;
  }
  const m = mealOf(mv, c.item.mealId);
  const wide = c.span > 1;
  const shared = !row.who;
  const layout = shared ? 'tall' : wide ? 'row wide' : 'row';
  const cls = ['mp-card', layout, on ? 'sel' : '', c.edited ? 'swapped' : ''].filter(Boolean).join(' ') + extra;
  const pic = m?.imageFile ? `<img src="/meal-images/${esc(m.imageFile)}" alt="">` : layout === 'row' ? '' : icon('plate', 26, 1.6);
  const n = m?.nutrition;
  const own = row.who && portionOf(c.item, row.who) !== 1 ? ` · ${fracLabel(portionOf(c.item, row.who))} serving` : '';
  const meta = !n ? '…' : wide ? `${spanWords(c.days)} · ${kcal(n.kcal)} kcal · ${Math.round(n.protein)} g protein${own}`
    : shared ? `${kcal(n.kcal)} kcal a serving` : `${kcal(n.kcal)} kcal · ${Math.round(n.protein)} g${own}`;
  const por = shared ? `<span class="mp-por">${c.item.who.filter((w) => ADULTS.includes(w)).map((w) => `<span>${esc(person(w).ini)} ${fracLabel(portionOf(c.item, w))}</span>`).join('')}</span>` : '';
  const tags = `${isNew(mv, c.item.mealId) ? '<span class="mp-tag">NEW</span>' : c.more ? `<span class="mp-tag more">+${c.more}</span>` : ''}${c.pinned ? `<span class="mp-pinb">${icon('pushpin', 14, 2.2)}</span>` : ''}${c.asking ? `<span class="mp-askb">${icon('eva', 16, 2)}</span>` : ''}`;
  const aria = `${spanWords(c.days)} ${row.slot}${row.who ? ` for ${person(row.who).name}` : ''}: ${m?.name ?? 'a meal'}${c.more ? `, and ${c.more} more` : ''}`;
  return `<button type="button" class="${cls}" style="${pos}" ${act} aria-label="${esc(aria)}"><span class="mp-ph">${pic}</span>
    <span class="mp-cb"><span class="mp-cn">${esc(m?.name ?? 'A meal')}</span><span class="mp-cm">${esc(meta)}</span>${por}</span>${tags}</button>`;
}

/** The selected card's drawer: portions, Eva's other picks, ours, and asking her. */
function drawer(p, mv, s, rows) {
  const row = rows[p.sel.row];
  const c = row && rowCells(s, row).find((x) => p.sel.col >= x.col && p.sel.col < x.col + x.span);
  if (!c) return '';
  const days = spanWords(c.days).replace('Every day', 'every day');
  const where = row.who ? `${person(row.who).name}’s ${row.slot} · ${days}` : `${SLOT_LABEL[row.slot]} together · ${days}`;
  const x = `<button type="button" class="mp-rb" data-action="mp-unsel" aria-label="Close">${icon('close', 24, 2.2)}</button>`;
  if (!c.item) {
    const picks = ourPicks(mv, row.slot, []).concat(ourPicks(mv, row.slot, ourPicks(mv, row.slot, []).map((m) => m.id))).slice(0, 8);
    return `<div class="mp-drawer"><div class="mp-dh2"><div class="mp-dt"><span class="eyebrow">${esc(where)}</span><h3>Nothing planned</h3></div>${x}</div>
      <span class="eyebrow">Add one of ours</span><div class="mp-libs">${picks.map((m) => libTile(m)).join('')}</div></div>`;
  }
  const m = mealOf(mv, c.item.mealId);
  const key = c.keys[0];
  const pin = `<button type="button" class="mp-rb mp-pin${c.pinned ? ' on' : ''}" data-action="mp-pin" aria-pressed="${c.pinned}" aria-label="${c.pinned ? 'Unpin' : 'Pin it so Eva keeps it'}">${icon('pushpin', 22, 2.2)}</button>`;
  const src = isNew(mv, m?.id) ? `New${m?.recipeUrl ? ` · ${esc(site(m.recipeUrl))}` : ''}` : 'One of ours';
  const top = `<div class="mp-dh2"><div class="mp-dt"><span class="eyebrow">${esc(where)}</span><h3>${esc(m?.name ?? 'A meal')}</h3>
    ${m ? `<div class="mp-dm"><span class="mp-num">${kcal(m.nutrition.kcal)}</span> kcal · <span class="mp-num p">${Math.round(m.nutrition.protein)} g</span> protein a serving · ${src}</div>` : ''}</div>${pin}${x}</div>`;
  const adults = c.item.who.filter((w) => ADULTS.includes(w));
  const prow = adults.map((w) => {
    const k = portionOf(c.item, w);
    return `<div class="mp-prow">${avatar(w, 36, 13)}<b>${esc(person(w).name)}</b>
      <button type="button" class="mp-stp" data-action="mp-portion" data-who="${w}" data-dir="-1" aria-label="Smaller portion" ${k === PORTIONS[0] ? 'disabled' : ''}>−</button>
      <span class="mp-num mp-pv">${fracLabel(k)}</span>
      <button type="button" class="mp-stp" data-action="mp-portion" data-who="${w}" data-dir="1" aria-label="Bigger portion" ${k === PORTIONS[PORTIONS.length - 1] ? 'disabled' : ''}>+</button>
      <span class="mp-pk">${m ? kcal(m.nutrition.kcal * k) : '–'} kcal</span></div>`;
  }).join('');
  const kids = c.item.who.filter((w) => !ADULTS.includes(w));
  const kidLine = kids.length ? `<p class="mp-pn">${esc(names(kids))}: one serving each. Swapping ${row.slot} changes it for everyone.</p>` : '';
  const altIds = (s.alts[key] ?? []).filter((id) => id !== c.item.mealId).slice(0, 3);
  const alts = altIds.map((id) => {
    const a = mealOf(mv, id);
    if (!a) return '';
    const d = altDelta(a, m);
    return `<button type="button" class="mp-alt" data-action="mp-swap" data-id="${esc(id)}"><span class="mp-aph">${a.imageFile ? `<img src="/meal-images/${esc(a.imageFile)}" alt="">` : icon('plate', 24, 1.6)}</span>
      <span class="mp-at"><b>${esc(a.name)}</b><span>${kcal(a.nutrition.kcal)} kcal · ${Math.round(a.nutrition.protein)} g protein${isNew(mv, id) ? ' · new recipe' : ''}</span></span>
      ${d ? `<span class="mp-dl ${d.up ? 'up' : 'dn'}">${esc(d.text)}</span>` : ''}</button>`;
  }).join('');
  const ours = ourPicks(mv, row.slot, [c.item.mealId, ...altIds]).map((m) => libTile(m)).join('');
  const ask = c.asking
    ? `<div class="mp-asking">Eva is finding something ${esc(WANTS.find(([w]) => w === s.asking[key]?.want)?.[2] ?? 'else')} · about a minute
        <button type="button" class="mp-unask" data-action="mp-unwant">Never mind</button></div>`
    : `<div class="mp-asks"><span>Ask Eva:</span>${WANTS.map(([w, label]) => `<button type="button" class="mp-ask" data-action="mp-want" data-want="${w}">${label}</button>`).join('')}</div>`;
  return `<div class="mp-drawer">${top}
    ${prow ? `<span class="eyebrow">${adults.length > 1 ? 'Portions' : 'Portion'}</span>${prow}${kidLine}` : ''}
    ${alts ? `<span class="eyebrow">Swap for one of Eva’s other picks</span><div class="mp-alts">${alts}</div>` : ''}
    ${ours ? `<span class="eyebrow">Or one of ours</span><div class="mp-libs">${ours}</div>` : ''}
    ${ask}</div>`;
}

const libTile = (m, action = 'mp-swap') => `<button type="button" class="mp-lib" data-action="${action}" data-id="${esc(m.id)}"><span class="mp-lph">${m.imageFile ? `<img src="/meal-images/${esc(m.imageFile)}" alt="">` : icon('plate', 20, 1.6)}</span><b>${esc(m.name)}</b></button>`;
const site = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'recipe'; } };

// ---- the board's own week (ASC-100) ------------------------------------------------
//
// The plan sheet's Week view, drawn like Eva's draft: one row per adult for the
// slots eaten each, one row for a slot eaten together (pictures, portion chips),
// repeats as one wide card. A card opens a drawer that changes the plan itself;
// an empty day opens the picker for that row.
//
// v.wsel = null | { row, col }

/** The Week view's body: the rail of average days and the grid, with the drawer over its right. */
export function weekBoard(v, mv, today) {
  const days = mv?.days ?? {};
  const s = { week: v.week, days };
  const rows = weekRows(mv?.settings, days, v.week);
  const sizes = rows.map((r) => (r.who ? (r.slot === 'breakfast' ? '100px' : '116px') : 'minmax(0, 1fr)')).join(' ');
  const ds = weekDays(v.week);
  const heads = ds.map((d) => {
    const h = dayHead(d);
    const cls = ['mp-dh', 'tap', d === today ? 'today' : '', d < today ? 'past' : ''].filter(Boolean).join(' ');
    return `<button type="button" class="${cls}" data-action="ml-open-day" data-day="${d}" aria-label="${esc(dayShort(d))}: the day">${h.weekday.toUpperCase()} <span class="mp-num">${h.date}</span></button>`;
  }).join('');
  const labels = rows.map((r, i) => `<div class="mp-lab" style="grid-column:1;grid-row:${i + 2}">${r.who ? `${r.first ? SLOT_LABEL[r.slot] : ''}<span class="mp-pp">${avatar(r.who, 26, 11)}${esc(person(r.who).name)}</span>` : `${SLOT_LABEL[r.slot]}<span class="mp-pp">Together</span>`}</div>`).join('');
  const cells = rows.flatMap((r, ri) => rowCells(s, r).map((c) => {
    const past = c.days[c.days.length - 1] < today ? ' past' : '';
    if (!c.item) {
      const who = r.who ? `data-for="${esc(r.who)}"` : `data-with="${esc(togetherWho(mv?.settings, r.slot).join(','))}"`;
      return cardHtml(mv, r, ri, c, false, `data-action="ml-pick" data-day="${c.days[0]}" data-slot="${r.slot}" ${who}`, past);
    }
    const on = !!v.wsel && v.wsel.row === ri && v.wsel.col >= c.col && v.wsel.col < c.col + c.span;
    return cardHtml(mv, r, ri, c, on, `data-action="mw-sel" data-row="${ri}" data-col="${c.col}"`, past);
  })).join('');
  const people = ADULTS.map((w) => weekPerson(mv, s, w)).join('');
  const st = mv?.settings ?? { together: ['dinner'], dinnerJoin: [] };
  const kids = KIDS.filter((k) => st.dinnerJoin.includes(k));
  const kidNote = kids.length && st.together.includes('dinner') ? `<div class="mp-kids"><b>${esc(names(kids))}</b><br>Dinners with us · no targets</div>` : '';
  const targets = `<button type="button" class="ml-tlink" data-action="ml-tab" data-tab="targets">${icon('sliders', 24, 2)}Targets</button>`;
  const sel = v.wsel ? weekDrawer(v, mv, s, rows) : '';
  return `<div class="ml-wkb"><div class="mp-rbody">
    <div class="mp-rail"><span class="eyebrow">A day, on average</span>${people}${kidNote}<span class="mp-grow"></span>${targets}</div>
    <div class="mp-grid" style="grid-template-rows: 34px ${sizes}"><span></span>${heads}${labels}${cells}</div></div>${sel}</div>`;
}

/** An adult's average planned day this week, snacks included; a name and "No target" without one. */
function weekPerson(mv, s, w) {
  const a = draftAverage(mv, s, w, { plannedOnly: true });
  const head = `<div class="mp-avh">${avatar(w, 38, 14)}<b>${esc(person(w).name)}</b></div>`;
  if (!a) return `<div class="mp-avg">${head}<div class="mp-avk">No target</div></div>`;
  if (!a.n) return `<div class="mp-avg">${head}<div class="mp-avk">${kcal(a.target.kcal)} kcal a day</div><div class="mp-avv">Nothing planned yet</div></div>`;
  const tone = a.good ? 'good' : 'warn';
  return `<div class="mp-avg">${head}
    <div class="mp-avk"><span class="mp-num">${kcal(a.kcal)}</span> / ${kcal(a.target.kcal)} kcal</div>
    ${a.snack ? `<div class="mp-avs">incl. ${kcal(a.snack)} kcal for snacks</div>` : ''}
    <div class="mp-track"><span class="mp-fill ${tone}" style="width:${Math.min(100, Math.round(a.frac * 80))}%"></span><span class="mp-goal"></span></div>
    <div class="mp-avk"><span class="mp-num p">${Math.round(a.protein)}</span> / ${a.goal} g protein</div>
    <div class="mp-avv ${tone}">${esc(a.word)}</div></div>`;
}

/** Ingredient rows the Week drawer has room for; the rest are "and N more" (Details has them all). */
export const WEEK_INGREDIENTS = 4;

/**
 * The chosen card's drawer: what the meal is on the left (picture, nutrition,
 * serving, ingredients, source: ASC-106), and on the right portions, a swap
 * for one of ours, each day on its own, and taking it off.
 */
function weekDrawer(v, mv, s, rows) {
  const row = rows[v.wsel.row];
  const c = cellAt(s, row, v.wsel.col);
  if (!c?.item) return '';
  const m = mealOf(mv, c.item.mealId);
  const days = spanWords(c.days).replace('Every day', 'every day');
  const where = row.who ? `${person(row.who).name}’s ${SLOT_LABEL[row.slot].toLowerCase()} · ${days}` : `${SLOT_LABEL[row.slot]} together · ${days}`;
  const x = `<button type="button" class="mp-rb" data-action="mw-unsel" aria-label="Close">${icon('close', 24, 2.2)}</button>`;
  const n = m && !(m.estimating && !m.nutrition.kcal) ? m.nutrition : null;
  const top = `<div class="mp-dh2"><div class="mp-dt"><span class="eyebrow">${esc(where)}</span><h3>${esc(m?.name ?? 'A meal')}</h3></div>${x}</div>`;
  // What the meal is (ASC-106): the Details page's picture, numbers, serving, ingredients and source, on the left.
  // Not its usual slot: the card's row already says it.
  const info = m ? `<div class="mp-winfo"><div class="mp-wtop">${mealPic(m)}<div class="mp-wnum">${mealKcal(m)}${mealPortion(m)}</div></div>
    ${mealMacros(m)}${mealIngredients(m, WEEK_INGREDIENTS)}${mealFacts(m, { slot: false })}</div>` : '';
  const adults = (row.who ? [row.who] : c.item.who).filter((w) => ADULTS.includes(w));
  const prow = adults.map((w) => {
    const k = portionOf(c.item, w);
    return `<div class="mp-prow">${avatar(w, 36, 13)}<b>${esc(person(w).name)}</b>
      <button type="button" class="mp-stp" data-action="mw-portion" data-who="${w}" data-dir="-1" aria-label="Smaller portion" ${k === PORTIONS[0] ? 'disabled' : ''}>−</button>
      <span class="mp-num mp-pv">${fracLabel(k)}</span>
      <button type="button" class="mp-stp" data-action="mw-portion" data-who="${w}" data-dir="1" aria-label="Bigger portion" ${k === PORTIONS[PORTIONS.length - 1] ? 'disabled' : ''}>+</button>
      <span class="mp-pk">${n ? kcal(n.kcal * k) : '–'} kcal</span></div>`;
  }).join('');
  const kids = row.who ? [] : c.item.who.filter((w) => !ADULTS.includes(w));
  const others = row.who ? c.item.who.filter((w) => w !== row.who) : [];
  const note = kids.length ? `${names(kids)}: one serving each. A swap here changes it for everyone.`
    : others.length ? `Shared with ${names(others)}. A swap or taking it off here is just for ${person(row.who).name}.` : '';
  const also = c.more ? rowItems(s.days, c.days[0], row).slice(1).map(({ it, i }) => {
    const a = mealOf(mv, it.mealId);
    return `<button type="button" class="mp-alt" data-action="ml-meal" data-id="${esc(it.mealId)}" data-day="${c.days[0]}" data-slot="${row.slot}" data-index="${i}"${row.who ? ` data-for="${esc(row.who)}"` : ''}><span class="mp-aph">${a?.imageFile ? `<img src="/meal-images/${esc(a.imageFile)}" alt="">` : icon('plate', 24, 1.6)}</span>
      <span class="mp-at"><b>${esc(a?.name ?? 'A meal')}</b><span>${a ? `${kcal(a.nutrition.kcal)} kcal · ${Math.round(a.nutrition.protein)} g protein` : ''}</span></span>${icon('next', 26, 2)}</button>`;
  }).join('') : '';
  const ours = ourPicks(mv, row.slot === 'snack' ? null : row.slot, [c.item.mealId]).map((o) => libTile(o, 'mw-swap')).join('');
  const more = c.span === 1 ? `<button type="button" class="pill-btn pill-neutral mp-wmore" data-action="mw-pick">${icon('swap', 24, 2)}All our meals</button>` : '';
  const oneDay = c.span > 1 ? `<span class="eyebrow">Change just one day</span><div class="mp-wdays">${c.days.map((d, k) =>
    `<button type="button" class="evd-day" data-action="ml-meal" data-id="${esc(c.item.mealId)}" data-day="${d}" data-slot="${row.slot}" data-index="${c.indexes[k]}"${row.who ? ` data-for="${esc(row.who)}"` : ''}>${dayHead(d).weekday}</button>`).join('')}</div>` : '';
  const details = `<button type="button" class="pill-btn pill-neutral" data-action="ml-meal" data-id="${esc(c.item.mealId)}" data-day="${c.days[0]}" data-slot="${row.slot}" data-index="${c.indexes[0]}"${row.who ? ` data-for="${esc(row.who)}"` : ''}>${icon('info', 24, 2)}Details</button>`;
  const off = `<button type="button" class="pill-btn pill-neutral" data-action="mw-off">${icon('close', 24, 2.2)}Take it off${c.span > 1 ? ` ${esc(spanWords(c.days))}` : ''}</button>`;
  return `<div class="mp-drawer mp-wdr">${top}<div class="mp-wcols">${info}<div class="mp-wact">
    ${prow ? `<span class="eyebrow">${adults.length > 1 ? 'Portions' : 'Portion'}</span>${prow}` : ''}${note ? `<p class="mp-pn">${esc(note)}</p>` : ''}
    ${also ? `<span class="eyebrow">Also planned ${esc(dayShort(c.days[0]))}</span><div class="mp-alts">${also}</div>` : ''}
    <span class="eyebrow">Swap for one of ours${c.span > 1 ? ` · ${esc(days)}` : ''}</span>${ours ? `<div class="mp-libs">${ours}</div>` : ''}${more}
    ${oneDay}<span class="mp-grow"></span><div class="mp-wfoot">${details}${off}</div></div></div></div>`;
}

// ---- settings ---------------------------------------------------------------------

function settingsView(mv) {
  const st = mv?.settings ?? { together: ['dinner'], dinnerJoin: [], snack: {} };
  const seg = (slot) => `<div class="mp-seg"><button type="button" class="${st.together.includes(slot) ? '' : 'on'}" data-action="mp-together" data-slot="${slot}" data-on="0">Each of us</button>
    <button type="button" class="${st.together.includes(slot) ? 'on' : ''}" data-action="mp-together" data-slot="${slot}" data-on="1">Together</button></div>`;
  const adults = names(ADULTS);
  const row = (slot) => {
    const together = st.together.includes(slot);
    const joins = slot === 'dinner' && together
      ? `<span class="mp-sn">Joining:</span>${KIDS.map((k) => `<button type="button" class="mp-tog${st.dinnerJoin.includes(k) ? ' on' : ''}" data-action="mp-join" data-who="${k}" aria-pressed="${st.dinnerJoin.includes(k)}">${avatar(k, 46, 16)}${esc(person(k).name)}</button>`).join('')}`
      : `<span class="mp-sn">${esc(adults)} · ${together ? 'one meal, portions to each target' : 'planned separately'}</span>`;
    return `<div class="mp-srow"><b>${SLOT_LABEL[slot]}</b>${seg(slot)}${joins}</div>`;
  };
  const people = ADULTS.map((w) => {
    const t = mv?.targets?.[w];
    const snack = st.snack?.[w] ?? 0;
    return `<div class="mp-pc"><div class="mp-pch">${avatar(w, 56, 20)}<b>${esc(person(w).name)}</b><span class="mp-grow"></span>
        <span class="mp-sn">${t ? `<span class="mp-num big">${kcal(t.kcal)}</span> kcal a day${cadenceGoal(mv, w) ? ' · goals from Cadence' : ''}` : cadenceGoal(mv, w) ? 'No target · set goals in Cadence' : 'No target · set one under Targets'}</span></div>
      <div class="mp-line"><span class="mp-ll">Snack allowance<span>Set aside each day, not planned</span></span>
        <button type="button" class="mp-stp big" data-action="mp-snack" data-who="${w}" data-dir="-1" aria-label="Less" ${snack <= 0 ? 'disabled' : ''}>−</button>
        <span class="mp-num mp-sv">${snack}</span>
        <button type="button" class="mp-stp big" data-action="mp-snack" data-who="${w}" data-dir="1" aria-label="More">+</button><span class="mp-u">kcal</span></div>
      ${t ? `<div class="mp-line"><span class="mp-ll">Plans to<span>What’s left for meals</span></span><span class="mp-num mp-sv">${kcal(t.kcal - snack)}</span><span class="mp-u">kcal</span></div>` : ''}</div>`;
  }).join('');
  const headHtml = `<div class="mc-head"><button type="button" class="pill-btn pill-neutral mp-back" data-action="mp-unsettings">${icon('prev', 26, 2.2)}Planner</button>
    <h2 class="mc-title">Meal settings</h2><span class="mp-grow"></span><span class="mp-sn">Used for every plan Eva makes</span></div>`;
  return `<div class="mc ml mp">${headHtml}<div class="mp-setb">
    <div class="mp-grp"><span class="eyebrow">Who eats what</span>${['breakfast', 'lunch', 'dinner'].map(row).join('')}</div>
    <div class="mp-grp"><span class="eyebrow">Each of you</span><div class="mp-pcs">${people}</div>
      <p class="mp-sn">Eva sizes each person’s dinner portion to what’s left. ${esc(names(KIDS))} get one serving.</p></div>
  </div></div>`;
}

/** The planner's button in the plan sheet's head, by state: nothing asked, waiting on Eva, a draft to review. */
export function plannerButton(mv) {
  const ready = !!mv?.suggestion && mv?.request?.week !== mv.suggestion.week;
  const asking = !!mv?.request;
  const cls = ready ? 'ready' : asking ? 'asking' : '';
  const label = ready ? '<span class="mp-dot"></span>Eva’s plan is ready' : `${icon('eva', 30, 1.9)}${asking ? 'Eva is planning…' : 'Meal planner'}`;
  return `<button type="button" class="pill-btn mp-open ${cls}" data-action="mp-open">${label}</button>`;
}

/** The active view's Meals card while a draft waits: "Eva planned next week". Empty otherwise. */
export function draftCard(mv, today) {
  const s = mv?.suggestion;
  if (!s || mv?.request?.week === s.week) return '';
  let meals = 0;
  const used = new Set();
  for (const dp of Object.values(s.days)) for (const items of Object.values(dp)) for (const it of items ?? []) { meals++; used.add(it.mealId); }
  const fresh = s.meals.filter((m) => used.has(m.id) && isNew(mv, m.id)).length;
  const sub = [`${meals} meal${meals === 1 ? '' : 's'}`, fresh ? `${fresh} new recipe${fresh === 1 ? '' : 's'}` : '', 'tap to look it over'].filter(Boolean).join(' · ');
  return `<span class="mp-cardi">${icon('eva', 34, 1.9)}</span><span class="mp-cardt"><b>Eva planned ${esc(weekName(s.week, today).toLowerCase())}</b><span>${esc(sub)}</span></span><span class="ml-tgo">${icon('next', 30, 2)}</span>`;
}

/** Everyone a new together meal is for: the adults, and the kids joining dinner. */
export function togetherWho(settings, slot) {
  return ORDER.filter((w) => ADULTS.includes(w) || (slot === 'dinner' && settings?.dinnerJoin?.includes(w)));
}
