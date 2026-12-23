import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_H, MAP_W, STOPS, checklist, mapXY, santaAt, span, trail, words } from './santa.js';

const jst = (d, h, m = 0, y = 2026) => Date.UTC(y, 11, d, h - 9, m);
const MIN = 60_000;

test('nothing before the 23rd evening or after Christmas Day, Japan time', () => {
  assert.equal(santaAt(jst(23, 17, 59)), null);
  assert.equal(santaAt(jst(23, 18)).phase, 'packing');
  assert.equal(santaAt(jst(25, 23, 59)).phase, 'home');
  assert.equal(santaAt(jst(26, 0)), null);
  assert.equal(santaAt(Date.UTC(2026, 5, 1)), null);
  assert.equal(santaAt(jst(24, 23, 0, 2027)).phase, 'flying');
});

test('the sleigh fills up and is full before take-off at 18:30', () => {
  assert.equal(santaAt(jst(23, 18)).pct, 60);
  assert.ok(santaAt(jst(24, 17, 59)).pct < 100);
  assert.equal(santaAt(jst(24, 18)).pct, 100);
  assert.equal(santaAt(jst(24, 18, 29)).phase, 'packing');
  assert.equal(santaAt(jst(24, 18, 30)).phase, 'flying');
  assert.ok(!checklist(jst(23, 21)).every((c) => c.done));
  assert.ok(checklist(jst(24, 18)).every((c) => c.done));
});

test('every stop is reached in order, inside the hour after its own midnight, with time to fly', () => {
  let prev = -Infinity;
  for (const s of STOPS) {
    const at = Date.UTC(2026, 11, 25) - s.off * 60 * MIN + s.min * MIN;
    assert.ok(at - prev >= 7 * MIN, `${s.city} is ${(at - prev) / MIN} min after the one before`);
    assert.ok(s.min >= 0 && s.min < 60, s.city);
    assert.equal(santaAt(at).here?.city, s.city);
    prev = at;
  }
});

test('Japan: counted down to, visited from 0:00, then remembered', () => {
  assert.equal(words(santaAt(jst(24, 20, 50)), jst(24, 20, 50)).japan, 'Japan in 3 h 10 min');
  assert.equal(santaAt(jst(24, 23, 59)).japan, 'before');
  const s = santaAt(jst(25, 0));
  assert.equal(s.japan, 'now');
  assert.equal(s.here.city, 'Sapporo');
  assert.equal(santaAt(jst(25, 0, 12)).here.city, 'Tokyo');
  assert.equal(santaAt(jst(25, 0, 40)).japan, 'after');
  assert.equal(words(santaAt(jst(25, 7)), jst(25, 7)).japan, 'Visited Japan at 0:00');
});

test('he moves smoothly: never a jump, always on the map, gifts only go up', () => {
  let prev = null;
  for (let t = jst(24, 18, 30); t < jst(26, 0); t += MIN) {
    const s = santaAt(t);
    const p = mapXY(s);
    assert.ok(p.x >= 0 && p.x < MAP_W && p.y >= 0 && p.y <= MAP_H, new Date(t).toISOString());
    if (prev) {
      const dx = Math.abs(p.x - prev.p.x);
      assert.ok(Math.min(dx, 360 - dx) < 12, `jump at ${new Date(t).toISOString()}`);
      assert.ok(Math.abs(p.y - prev.p.y) < 14, `jump at ${new Date(t).toISOString()}`);
      assert.ok(s.gifts >= prev.s.gifts);
    }
    prev = { p, s };
  }
});

test('the trail never draws a line across the whole map', () => {
  const d = trail(santaAt(jst(25, 22)));
  for (const run of d.split('M').filter(Boolean)) {
    const pts = run.split('L').map((x) => x.split(' ').map(Number));
    pts.slice(1).forEach((p, i) => assert.ok(Math.abs(p[0] - pts[i][0]) < 100));
  }
  assert.equal(trail(santaAt(jst(24, 9))), '');
});

test('spans read like a person', () => {
  assert.equal(span(190 * MIN), '3 h 10 min');
  assert.equal(span(120 * MIN), '2 h');
  assert.equal(span(1), '1 min');
});
