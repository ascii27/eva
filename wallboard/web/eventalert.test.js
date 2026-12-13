import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertHtml, alertText } from './eventalert.js';

const swim = { id: 'e1', label: 'Next up', title: 'Swim', icon: 'swim', start: 16 * 60 + 30 };

test('alertText: a calendar event says its name, its time and how long to go', () => {
  assert.deepEqual(alertText([swim], 15), { icon: 'swim', title: 'Swim', now: 'Starting now', soon: 'In 15 min · 16:30' });
  assert.equal(alertText([swim], 0).soon, 'Now');
});

test('alertText: things starting together share the card', () => {
  assert.equal(alertText([swim, { ...swim, id: 'e2', title: 'Nozomi pickup' }], 15).title, 'Swim · Nozomi pickup');
});

test('alertText: the school run and bedtime say what to do', () => {
  const leave = { id: 'leave', label: 'Leave for school', title: 'by 7:55', icon: 'bag', start: 475 };
  assert.deepEqual(alertText([leave], 15), { icon: 'bag', title: 'Leave for school', now: 'Time to leave!', soon: 'In 15 min · 7:55' });
  assert.equal(alertText([{ id: 'bedtime', label: 'Bedtime', title: 'by 20:30', icon: 'moon', start: 1230 }], 0).now, 'Time for bed!');
});

test('alertHtml: the warning is a banner that takes no tap; the alarm a card you tap to close', () => {
  const w = alertHtml('warning', alertText([swim], 15));
  assert.match(w, /class="ev-banner"/);
  assert.doesNotMatch(w, /data-action/);
  assert.match(w, /In 15 min · 16:30/);
  const a = alertHtml('alarm', alertText([swim], 0), '<i>av</i>');
  assert.match(a, /data-action="alarm-off"/);
  assert.match(a, /Starting now/);
  assert.match(a, /<i>av<\/i>/);
});

test('alertHtml: titles are escaped', () => {
  assert.match(alertHtml('alarm', alertText([{ ...swim, title: '<b>Piano</b>' }], 0)), /&lt;b&gt;Piano/);
});
