// What the board shows when an event alarm goes off (ASC-167): the warning, a
// banner 15 minutes before, and the alarm, a full-screen card at the start.
// Pure: the words and the markup (HTML strings, like monthview.js). app.js owns
// the element, the timers and the sound (chimeCheck, showAlert).

import { icon } from './icons.js';

/** How long the warning banner stays up, ms. It never takes a tap. */
export const WARNING_SHOW_MS = 30_000;
/** How long the alarm card stays up if nobody taps it, ms. */
export const ALARM_SHOW_MS = 120_000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The school run and bedtime say what to do; a calendar event says its name.
const NOW = { leave: 'Time to leave!', bedtime: 'Time for bed!' };

/**
 * The words for one cue. `items` are the things starting together (the board's
 * timed items: `{id, label, title, icon, start}`), `mins` how long until they
 * start. Returns `{icon, title, when}`.
 */
export function alertText(items, mins) {
  const first = items[0] ?? {};
  const routine = first.id === 'leave' || first.id === 'bedtime';
  const title = routine ? first.label : items.map((e) => e.title).filter(Boolean).join(' · ') || 'Next up';
  const at = routine ? String(first.title ?? '').replace(/^by /, '') : hm(first.start);
  return {
    icon: first.icon || 'clock',
    title,
    now: routine ? NOW[first.id] : 'Starting now',
    soon: mins > 0 ? `In ${mins} min${at ? ` · ${at}` : ''}` : 'Now',
  };
}

const hm = (m) => (Number.isFinite(m) ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : '');

/**
 * The markup for `cue` ('warning' | 'alarm') with `text` from alertText and
 * `avs`, the avatars as HTML (app.js draws those).
 */
export function alertHtml(cue, text, avs = '') {
  if (cue === 'alarm') {
    return `<div class="ev-card" data-action="alarm-off" role="alertdialog" aria-label="${esc(`${text.title}. ${text.now} Tap to close.`)}">
      <span class="ev-ring" aria-hidden="true"></span>
      <span class="ev-ic">${icon(text.icon, 96, 1.9)}</span>
      <span class="ev-now">${esc(text.now)}</span>
      <span class="ev-title">${esc(text.title)}</span>
      ${avs ? `<span class="ev-avs">${avs}</span>` : ''}
      <span class="ev-hint">Tap to close</span></div>`;
  }
  return `<div class="ev-banner" role="status" aria-label="${esc(`${text.title}. ${text.soon}.`)}">
    <span class="ev-ic">${icon(text.icon, 52, 1.9)}</span>
    <span class="ev-text"><span class="ev-soon">${esc(text.soon)}</span><span class="ev-title">${esc(text.title)}</span></span>
    ${avs ? `<span class="ev-avs">${avs}</span>` : ''}</div>`;
}
