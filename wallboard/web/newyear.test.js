import test from 'node:test';
import assert from 'node:assert/strict';
import { BELLS, CUES, renderCue, PARTY_MS, ZONE_COUNT, bigCount, bond, eto, fortune, midnightOf, newYearAt, secondsLeft, span, words, worldAt, worldWords } from './newyear.js';
import { PEOPLE, ORDER } from './household.js';
import { STOPS } from './santa.js';

// Japan time → absolute ms. Month is 0-based like Date.UTC.
const jst = (y, mo, d, h = 0, mi = 0, s = 0) => Date.UTC(y, mo, d, h - 9, mi, s);
const SEC = 1000;
const MIN = 60 * SEC;

test('New Year runs from 26 December to the end of 3 January, Japan time', () => {
  assert.equal(newYearAt(jst(2026, 11, 25, 23, 59)), null);         // Santa's last evening
  assert.equal(newYearAt(jst(2026, 11, 26, 0)).phase, 'countdown');
  assert.equal(newYearAt(jst(2026, 11, 26, 0)).year, 2027);
  assert.equal(newYearAt(jst(2027, 0, 3, 23, 59)).phase, 'new');
  assert.equal(newYearAt(jst(2027, 0, 3, 23, 59)).year, 2027);
  assert.equal(newYearAt(jst(2027, 0, 4, 0)), null);
  assert.equal(newYearAt(jst(2027, 6, 1)), null);
  // 25 Dec 15:00 UTC is already the 26th in Japan
  assert.equal(newYearAt(Date.UTC(2026, 11, 25, 15)).phase, 'countdown');
});

test('the last minute, then ten minutes of party, then the New Year', () => {
  const m = midnightOf(2027);
  assert.equal(m, jst(2027, 0, 1));
  assert.equal(newYearAt(m - MIN - 1).phase, 'countdown');
  assert.equal(newYearAt(m - MIN).phase, 'final');
  assert.equal(newYearAt(m - 1).phase, 'final');
  assert.equal(newYearAt(m).phase, 'party');
  assert.equal(newYearAt(m + PARTY_MS - 1).phase, 'party');
  assert.equal(newYearAt(m + PARTY_MS).phase, 'new');
});

test('kids count sleeps', () => {
  assert.equal(newYearAt(jst(2026, 11, 26, 9)).sleeps, 6);
  assert.equal(newYearAt(jst(2026, 11, 30, 23, 59)).sleeps, 2);
  assert.equal(newYearAt(jst(2026, 11, 31, 0, 1)).sleeps, 1);
  assert.equal(newYearAt(jst(2027, 0, 1, 9)).sleeps, 0);
});

test('the sky follows the hour, with the first sunrise on the morning of the 1st', () => {
  assert.equal(newYearAt(jst(2027, 0, 1, 0, 30)).sky, 'night');
  assert.equal(newYearAt(jst(2027, 0, 1, 6, 50)).sky, 'sunrise');
  assert.equal(newYearAt(jst(2027, 0, 1, 12)).sky, 'day');
  assert.equal(newYearAt(jst(2027, 0, 2, 7)).sky, 'day');
  assert.equal(newYearAt(jst(2026, 11, 31, 20)).sky, 'night');
});

test('the year’s full sign: 2027 is the Fire Sheep, 丁未', () => {
  assert.deepEqual(eto(2027), { kanji: '丁未', sign: '未', name: 'Sheep', element: 'Fire' });
  assert.equal(eto(2026).kanji, '丙午');
  assert.equal(eto(2024).kanji, '甲辰');
  assert.equal(eto(1984).kanji, '甲子');
});

test('the big count: days and hours, hours and minutes, then m:ss', () => {
  assert.deepEqual(bigCount(2 * 86400 * SEC + 5 * 3600 * SEC + 30 * SEC), [['2', 'days'], ['5', 'h']]);
  assert.deepEqual(bigCount(86400 * SEC + 10 * SEC), [['1', 'day'], ['0', 'h']]);
  assert.deepEqual(bigCount(3 * 3600 * SEC + 12 * MIN), [['3', 'h'], ['12', 'min']]);
  assert.deepEqual(bigCount(9 * MIN + 5 * SEC), [['9:05', '']]);
  assert.deepEqual(bigCount(500), [['0:01', '']]);
  assert.equal(secondsLeft(59_200), 60);
  assert.equal(secondsLeft(1), 1);
  assert.equal(span(61 * MIN), '1 h 1 min');
});

test('the tile: sleeps, then the time on the 31st, then seconds, then Happy New Year', () => {
  const at = (ms) => words(newYearAt(ms), ms);
  assert.deepEqual([at(jst(2026, 11, 29, 8)).eyebrow, at(jst(2026, 11, 29, 8)).title], ['New Year in', '3 sleeps']);
  assert.equal(at(jst(2026, 11, 31, 18, 48)).title, '5 h 12 min');
  assert.equal(at(jst(2026, 11, 31, 23, 59, 50)).title, '10 s');
  assert.equal(at(jst(2026, 11, 31, 18)).sub, 'Year of the Sheep');
  assert.equal(at(jst(2026, 11, 31, 18)).nightSub, 'Year of the Sheep · 丁未');
  assert.deepEqual([at(jst(2027, 0, 1, 0, 1)).eyebrow, at(jst(2027, 0, 1, 0, 1)).title], ['Happy New Year!', '2027!']);
  assert.equal(at(jst(2027, 0, 2, 10)).night, 'Happy New Year 2027!');
  // Every tile title fits the tile's room (CLAUDE.md "Santa tracker": over 10 characters drops a size)
  for (let ms = jst(2026, 11, 26); ms < jst(2027, 0, 4); ms += 17 * MIN) assert.ok(at(ms).title.length <= 11, at(ms).title);
});

test('midnight goes round the world: Kiritimati first, Japan at 0:00, New York the next afternoon', () => {
  const y = 2027;
  const before = worldAt(jst(2026, 11, 31, 18, 59), y);
  assert.equal(before.zonesDone, 0);
  assert.equal(before.next.name, 'Kiritimati');
  assert.equal(before.next.at, jst(2026, 11, 31, 19));
  assert.ok(before.done.every((d) => !d));

  const atHome = worldAt(jst(2027, 0, 1, 0), y);
  const tokyo = STOPS.findIndex((s) => s.city === 'Tokyo');
  assert.ok(atHome.done[tokyo]);
  assert.ok(!atHome.done[STOPS.findIndex((s) => s.city === 'Beijing')]);
  assert.equal(atHome.last.name, 'Tokyo');
  assert.equal(atHome.usAt, jst(2027, 0, 1, 14));

  const after = worldAt(jst(2027, 0, 1, 20), y);
  assert.equal(after.zonesDone, ZONE_COUNT);
  assert.equal(after.next, null);
  assert.equal(worldWords(newYearAt(jst(2027, 0, 1, 20)), after, jst(2027, 0, 1, 20)).already, 'Everywhere!');
});

test('the midnight line is where the sun says midnight, and only while the New Year travels', () => {
  assert.equal(worldAt(jst(2026, 11, 28, 12), 2027).midnightLon, null);
  assert.equal(worldAt(Date.UTC(2026, 11, 31, 12), 2027).midnightLon, -180);   // UTC noon: the date line
  assert.equal(worldAt(Date.UTC(2027, 0, 1, 0), 2027).midnightLon, 0);    // UTC midnight: Greenwich
  assert.equal(worldAt(Date.UTC(2026, 11, 31, 15), 2027).midnightLon, 135);    // Japan, give or take
});

test('the world cards say it in words', () => {
  const ms = jst(2026, 11, 31, 21, 30);
  const w = worldWords(newYearAt(ms), worldAt(ms, 2027), ms);
  assert.match(w.already, /^\d+ of \d+ time zones$/);
  assert.match(w.nextKey, /^Next to celebrate · \d+:\d\d$/);
  assert.equal(w.japan, 'New Year in 2 h 30 min');
  assert.equal(w.us, '14:00 on 1 Jan');
  const later = jst(2027, 0, 1, 9);
  assert.equal(worldWords(newYearAt(later), worldAt(later, 2027), later).us, 'Today at 14:00');
  assert.equal(worldWords(newYearAt(later), worldAt(later, 2027), later).japan, 'We’re in 2027!');
});

test('zodiac bonds against the year: own year, best friends, teams, opposites', () => {
  assert.equal(bond('Sheep', 'Sheep'), 'own');
  assert.equal(bond('Horse', 'Sheep'), 'friend');      // 午未 六合
  assert.equal(bond('Rabbit', 'Sheep'), 'team');       // 亥卯未 三合
  assert.equal(bond('Boar', 'Sheep'), 'team');
  assert.equal(bond('Ox', 'Sheep'), 'opposite');       // 丑未 冲
  assert.equal(bond('Rooster', 'Sheep'), 'steady');
  assert.equal(bond('Rat', 'Ox'), 'friend');
  assert.equal(bond('Nope', 'Sheep'), 'steady');
});

test('everyone in the house has a sign, and 2027 is Mariko’s own year', () => {
  for (const id of ORDER) assert.ok(PEOPLE[id].sign, id);
  const f = fortune({ id: 'mariko', ...PEOPLE.mariko }, 2027);
  assert.equal(f.bond, 'own');
  assert.equal(f.rank.kanji, '大吉');
  assert.match(f.headline, /年女/);
  assert.equal(fortune({ id: 'michael', ...PEOPLE.michael }, 2027).bond, 'friend');
});

test('fortunes are stable, never bad, kids always well, and mention the year’s plans', () => {
  for (const year of [2027, 2028, 2029, 2033]) {
    const seen = new Set();
    ORDER.forEach((id, seat) => {
      const p = { id, ...PEOPLE[id] };
      const f = fortune(p, year, seat);
      assert.deepEqual(fortune(p, year, seat), f);
      for (const l of [f.lines[0], f.lines[2], f.lines[3]]) { assert.ok(!seen.has(l.v), `${year} shared: ${l.v}`); seen.add(l.v); }
      assert.ok(['大吉', '中吉', '吉', '小吉'].includes(f.rank.kanji));
      if (p.kid) assert.ok(['大吉', '中吉'].includes(f.rank.kanji));
      assert.equal(f.lines.length, 4);
      assert.ok(f.no >= 1 && f.no <= 50);
      assert.ok(f.lines.every((l) => l.v && l.k && l.jp));
      if (year === 2027) {
        assert.match(f.lines[2].v, /Chigasaki/);
        assert.match(f.lines[3].v, /America/);
      } else assert.doesNotMatch(f.lines.map((l) => l.v).join(' '), /Chigasaki|America/);
    });
  }
  assert.equal(fortune({ id: 'mariko', ...PEOPLE.mariko }, 2027).lines[1].k, 'Study');
  assert.equal(fortune({ id: 'nozomi', ...PEOPLE.nozomi }, 2027).lines[1].k, 'Work');
});

test('108 bells', () => assert.equal(BELLS, 108));

test('every sound renders, normalised, and never clips', () => {
  for (const name of Object.keys(CUES)) {
    const pcm = renderCue(name);
    let peak = 0;
    for (const x of pcm) peak = Math.max(peak, Math.abs(x));
    assert.ok(pcm.length > 1000, name);
    assert.ok(peak > 0.05 && peak <= 1, `${name} peak ${peak}`);
  }
});
