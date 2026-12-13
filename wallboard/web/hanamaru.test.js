import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BURST, HANAMARU_LEVEL, HANAMARU_MS, JINGLE, PETALS, SPIRAL, hanamaruHtml, isHanamaru, renderJingle } from './hanamaru.js';
import { RATE } from './chime.js';
import { amp } from './sounds.js';

test('the homework is found the same way the week review finds it', () => {
  assert.ok(isHanamaru({ title: 'Hanamaru homework', icon: null }));
  assert.ok(isHanamaru({ title: 'はなまる', icon: 'book' }));
  assert.ok(isHanamaru({ title: '花丸ドリル', icon: null }));
  assert.ok(isHanamaru({ title: 'Homework', icon: 'hanamaru' }));
  assert.ok(!isHanamaru({ title: 'Wash the dishes', icon: 'dishes' }));
  assert.ok(!isHanamaru(null));
});

const points = (d) => d.slice(1).split('L').map((p) => p.split(' ').map(Number));

test('artwork stays inside its 300 box, the petals close their loop, the spiral sits inside the petals', () => {
  const pet = points(PETALS), sp = points(SPIRAL);
  for (const [x, y] of [...pet, ...sp]) assert.ok(x >= 0 && x <= 300 && y >= 0 && y <= 300, `${x},${y} in the box`);
  const [a, b] = [pet[0], pet.at(-1)];
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5, 'petals end where they start');
  const r = ([x, y]) => Math.hypot(x - 150, y - 150);
  assert.ok(Math.max(...sp.map(r)) < Math.min(...pet.map(r)), 'spiral never touches a petal');
});

test('markup names who finished, escaped, and stays within the particle budget', () => {
  const html = hanamaruHtml('Mariko');
  assert.match(html, /Mariko · homework done!/);
  assert.match(html, /はなまる!/);
  assert.match(hanamaruHtml('<b>'), /&lt;b&gt;/);
  assert.match(hanamaruHtml(null), /Homework done!/);
  assert.ok(BURST.length + 6 <= 40, 'card, stamp, two paths, two words and the burst ≤ 40 elements');
});

test('the jingle: inside the party, at the chosen level, starts and ends on silence', () => {
  const pcm = renderJingle();
  const secs = pcm.length / RATE;
  assert.ok(secs > 2 && secs * 1000 < HANAMARU_MS, `${secs}s fits the party`);
  const peak = pcm.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
  assert.ok(Math.abs(peak - amp(HANAMARU_LEVEL)) < 1e-6, 'normalised to the level');
  assert.ok(Math.abs(pcm[0]) < 1e-3 && Math.abs(pcm.at(-1)) < 1e-3, 'no click at the ends');
  assert.ok(renderJingle(100).reduce((m, s) => Math.max(m, Math.abs(s)), 0) <= 1, 'never over full scale');
});

test('the petal notes line up with the drawing: they start as the spiral ends (~0.95 s)', () => {
  const firstBell = JINGLE.findIndex((n) => n.shape === 'bell');
  const at = JINGLE.slice(0, firstBell).reduce((t, n) => t + n.ms + (n.gap ?? 0), 0);
  assert.ok(Math.abs(at - 950) <= 50, `petals start at ${at} ms`);
});
