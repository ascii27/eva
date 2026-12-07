// The Sound sheet's markup (ASC-124): HTML strings only, no DOM, like
// monthview.js. Opened from the active view's speaker button. Rules (which
// sound and level an alarm gets) live in sounds.js; taps in app.js `soundAction`.
//
// view: { kind: 'sound', type: 'default' | 'leave' | 'bedtime' | 'event', stage: 'first' | 'final' }

import { icon } from './icons.js';
import {
  BANDS, GROUPS, LEVEL_MAX, LEVEL_MIN, LEVEL_STEP, SOUNDS, STAGES, TYPES,
  band, bandIndex, hasOverride, resolve, soundById,
} from './sounds.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The meter's colour climbs with the band: teal, then amber, then alert red.
const TONE = ['accent', 'accent', 'accent', 'warm', 'alert'];

/** One line under the stage chips: when this alarm goes off. */
export function whenLine(type, stage) {
  if (stage === 'final') return type === 'default' ? 'When 5 minutes are left, for every countdown.' : 'When 5 minutes are left.';
  const t = TYPES.find((x) => x.id === type);
  if (type === 'default') return 'When a countdown starts: school run 45 min before, bedtime 30, calendar 60.';
  return `When its countdown starts, ${t.starts} minutes before.`;
}

export function soundSheet(view, settings) {
  const r = resolve(settings, view.type, view.stage);
  const inheritable = view.type !== 'default';
  const types = TYPES.map((t) => `<button type="button" class="evd-day${view.type === t.id ? ' on' : ''}" data-action="snd-type" data-type="${t.id}">${esc(t.name)}${hasOverride(settings, t.id) ? '<span class="snd-dot" aria-label="(changed)"></span>' : ''}</button>`).join('');
  const stages = STAGES.map((s) => `<button type="button" class="evd-day${view.stage === s.id ? ' on' : ''}" data-action="snd-stage" data-stage="${s.id}">${esc(s.name)}</button>`).join('');
  const head = `<div class="mc-head"><h2 class="mc-title">Alarm sounds</h2><div class="mc-toggle">${types}</div></div>`;
  const sub = `<div class="snd-sub"><div class="mc-toggle">${stages}</div><span class="snd-when">${esc(whenLine(view.type, view.stage))}</span>
    <button type="button" class="pill-btn snd-play" data-action="snd-play">${icon('play', 28, 2)}Play it</button></div>`;
  return `<div class="mc snd">${head}${sub}<div class="snd-body">${loudness(r, inheritable)}${picker(r, inheritable)}</div></div>`;
}

const sameChip = (field, own, what) =>
  `<button type="button" class="evd-day snd-same${own ? '' : ' on'}" data-action="snd-same" data-field="${field}" aria-pressed="${own ? 'false' : 'true'}">Same as every alarm${what ? ` · ${esc(what)}` : ''}</button>`;

function loudness(r, inheritable) {
  const b = band(r.level);
  const tone = TONE[bandIndex(r.level)];
  const bars = [];
  for (let l = LEVEL_MIN, i = 0; l <= LEVEL_MAX; l += LEVEL_STEP, i++) {
    const h = 28 + Math.round((i / ((LEVEL_MAX - LEVEL_MIN) / LEVEL_STEP)) * 152);
    const on = l <= r.level;
    bars.push(`<button type="button" class="snd-bar${on ? ` on t-${TONE[bandIndex(l)]}` : ''}" style="height:${h}px" data-action="snd-level" data-level="${l}" aria-label="${esc(`${band(l).name}, ${l}`)}"></button>`);
  }
  const names = BANDS.map((x, i) => `<span class="${x === b ? 'on' : ''}">${esc(x.name)}</span>`).join('');
  return `<section class="snd-loud${!inheritable || r.own.level ? '' : ' inherit'}">
    <div class="snd-eyebrow">How loud</div>
    ${inheritable ? sameChip('level', r.own.level) : ''}
    <div class="snd-name t-${tone}"><span>${esc(b.name)}</span><span class="snd-num">${r.level}</span></div>
    <div class="snd-note">${esc(b.note)}</div>
    <div class="snd-meter" role="group" aria-label="Loudness">${bars.join('')}</div>
    <div class="snd-bands">${names}</div>
    <div class="snd-steps">
      <button type="button" class="round-btn" data-action="snd-step" data-dir="-1" aria-label="Quieter" ${r.level <= LEVEL_MIN ? 'disabled' : ''}>${icon('minus', 32, 2)}</button>
      <span>Quieter · louder</span>
      <button type="button" class="round-btn" data-action="snd-step" data-dir="1" aria-label="Louder" ${r.level >= LEVEL_MAX ? 'disabled' : ''}>${icon('plus', 32, 2)}</button>
    </div>
  </section>`;
}

function picker(r, inheritable) {
  const cols = GROUPS.map((g) => {
    const tiles = SOUNDS.filter((s) => s.group === g.id).map((s) => {
      const chosen = s.id === r.sound;
      const cls = chosen ? (!inheritable || r.own.sound ? ' on' : ' inherit') : '';
      return `<button type="button" class="snd-tile${cls}" data-action="snd-pick" data-sound="${s.id}" aria-pressed="${chosen}">${esc(s.name)}</button>`;
    }).join('');
    return `<div class="snd-col"><div class="snd-eyebrow">${esc(g.name)}</div>${tiles}</div>`;
  }).join('');
  return `<section class="snd-pick">
    <div class="snd-eyebrow">Sound · tap one to hear it</div>
    ${inheritable ? sameChip('sound', r.own.sound, r.own.sound ? '' : soundById(r.sound)?.name) : ''}
    <div class="snd-grid">${cols}</div>
  </section>`;
}
