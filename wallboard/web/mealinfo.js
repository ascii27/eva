// What a meal is, as HTML strings: its picture, nutrition, one serving,
// ingredients and where it came from. Shared by the meal Details page
// (mealview.js detailView) and the Week view's drawer (plannerview.js
// weekDrawer, ASC-106), so a tapped meal shows the same facts in both.
// Styles: `.ml-d*`, `.ml-ing*`, `.ml-facts` in styles.css.

import { icon } from './icons.js';
import { SLOT_ICON, SLOT_LABEL, kcal, macroSplit } from './meals.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtG = (g) => (Math.round(g * 10) / 10).toLocaleString('en-US');

const SOURCE = {
  photo: ['photo', 'From a photo'], board: ['plus', 'Added on the board'],
  suggestion: ['eva', 'From Eva’s suggested week'], eva: ['eva', 'Added by Eva'],
};

/** "kurashiru.com" from a recipe URL (the board shows where, it doesn't open it). */
export function recipeSite(url) {
  try { return url ? new URL(url).hostname.replace(/^www\./, '') : null; } catch { return null; }
}

/** The cached picture, or nothing. */
export const mealPic = (m) => (m?.imageFile ? `<img class="ml-dpic" src="/meal-images/${esc(m.imageFile)}" alt="">` : '');

const estimating = (m) => m.estimating && !m.nutrition.kcal;

/** kcal a serving, big; a note while Eva is still estimating. */
export function mealKcal(m) {
  if (estimating(m)) return `<div class="ml-est"><span class="ml-eva">${icon('eva', 32, 1.9)}</span>Eva is working out the nutrition. It shows here in a few minutes.</div>`;
  return `<div class="ml-dk"><span class="n">${kcal(m.nutrition.kcal)}</span><span class="u">kcal per serving</span></div>`;
}

/** Protein, fat and carbs: grams and their share of calories (nothing while estimating). */
export function mealMacros(m) {
  if (estimating(m)) return '';
  const n = m.nutrition;
  const split = macroSplit(n);
  return `<div class="ml-dmacs">${['protein', 'fat', 'carbs'].map((k) => `<div class="ml-dmac${k === 'protein' ? ' p' : ''}">
        <span class="k">${k}</span><span class="g">${fmtG(n[k])} g</span>
        <span class="ml-track"><span class="ml-fill ${k === 'protein' ? 'good' : ''}" style="width:${split ? split[k] : 0}%"></span></span>
        <span class="pc">${split ? `${split[k]}% of calories` : '–'}</span></div>`).join('')}</div>`;
}

/** What one serving is ("2 fillets and rice"), when the recipe says. */
export const mealPortion = (m) => (m.portion ? `<div class="ml-portion"><span class="eyebrow">One serving</span><span>${esc(m.portion)}</span></div>` : '');

/**
 * Ingredients for one serving. `max` caps the rows (the wall doesn't scroll);
 * the rest become "and N more".
 */
export function mealIngredients(m, max = Infinity) {
  const all = m.ingredients ?? [];
  if (!all.length) return '';
  const shown = all.slice(0, max);
  const rest = all.length - shown.length;
  return `<div class="ml-ings"><span class="eyebrow">Ingredients · one serving</span>${shown.map((g) =>
    `<div class="ml-ing"><span>${esc(g.name)}</span><span class="muted">${g.grams == null ? 'Eva is guessing' : `${g.guessed ? '~' : ''}${fmtG(g.grams)} g${g.guessed ? ' · Eva’s guess' : ''}`}</span></div>`).join('')}${rest > 0 ? `<div class="ml-ing more muted">and ${rest} more</div>` : ''}</div>`;
}

/** Where it came from, the recipe's site, its usual slot (unless `slot: false`), and any note. */
export function mealFacts(m, { slot = true } = {}) {
  const [srcIcon, srcText] = SOURCE[m.source] ?? SOURCE.eva;
  const site = recipeSite(m.recipeUrl);
  return `<div class="ml-facts"><span>${icon(srcIcon, 22, 1.9)}${esc(srcText)}</span>${site ? `<span>${icon('book', 22, 1.9)}Recipe: ${esc(site)}</span>` : ''}${slot && m.slot ? `<span>${icon(SLOT_ICON[m.slot], 22, 1.9)}Usually ${esc(SLOT_LABEL[m.slot].toLowerCase())}</span>` : ''}${m.note ? `<span class="ml-note">${esc(m.note)}</span>` : ''}</div>`;
}

/** The whole of it: picture beside the numbers and the serving, then ingredients and facts. */
export function mealInfo(m, { maxIngredients = Infinity } = {}) {
  return `<div class="ml-dtop">${mealPic(m)}<div class="ml-dnum">${mealKcal(m)}${mealMacros(m)}${mealPortion(m)}</div></div>${mealIngredients(m, maxIngredients)}${mealFacts(m)}`;
}
