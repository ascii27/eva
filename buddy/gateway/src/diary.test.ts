import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Diary, purgeAll } from './diary.ts';
import { tempDir } from './temp.ts';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const turn = (said: string) => ({ lang: 'en' as const, said, replied: `re ${said}`, cut: false });
const saids = (d: Diary, n = 20) => d.recent(n).map((t) => t.said);

test('keeps turns in order and gives the latest', () => {
  const d = new Diary(tempDir(), 'aa11', () => NOW);
  d.add({ lang: 'ja', said: '一', replied: '二', cut: true });
  for (const s of ['b', 'c']) d.add(turn(s));
  assert.deepEqual(d.recent(20)[0], { id: 1, at: NOW, lang: 'ja', said: '一', replied: '二', cut: true, flag: null });
  assert.deepEqual(saids(d, 2), ['b', 'c']);
});

test('two people never meet', () => {
  const dir = tempDir();
  const [a, b] = [new Diary(dir, 'aa11'), new Diary(dir, 'bb22')];
  a.add(turn('only a'));
  b.add(turn('only b'));
  assert.deepEqual(saids(a), ['only a']);
  assert.deepEqual(saids(b), ['only b']);
  const files = readdirSync(join(dir, 'diaries')).sort();
  assert.deepEqual(files, ['aa11.db', 'bb22.db']);
  assert.ok(!readFileSync(join(dir, 'diaries', 'aa11.db')).includes('only b'));
  assert.equal(statSync(join(dir, 'diaries')).mode & 0o777, 0o700);
  assert.equal(statSync(join(dir, 'diaries', 'aa11.db')).mode & 0o777, 0o600);
});

test('a name that is not an id is refused', () => {
  for (const id of ['../people', 'Parent one', '']) assert.throws(() => new Diary(tempDir(), id));
});

test('a summary stands in for the turns before it', () => {
  const d = new Diary(tempDir(), 'aa11');
  for (const s of ['a', 'b', 'c']) d.add(turn(s));
  assert.equal(d.summary(), null);
  d.summarise('they said a and b', 2);
  assert.equal(d.summary(), 'they said a and b');
  assert.deepEqual(saids(d), ['c']);
});

test('what is over 31 days old goes, and the summary made from it', () => {
  const clock = { now: NOW - 32 * DAY };
  const dir = tempDir();
  const d = new Diary(dir, 'aa11', () => clock.now);
  d.add(turn('old secret'));
  clock.now = NOW - 30 * DAY;
  d.add(turn('newer'));
  d.summarise('old secret, then newer', 2);
  clock.now = NOW;
  assert.equal(d.purge(), 1);
  assert.equal(d.summary(), null);
  assert.deepEqual(saids(d), ['newer']);
  assert.ok(!readFileSync(join(dir, 'diaries', 'aa11.db')).includes('old secret'), 'really gone from the file');
});

test('a summary made from newer turns stays', () => {
  const clock = { now: NOW - 30 * DAY };
  const d = new Diary(tempDir(), 'aa11', () => clock.now);
  d.add(turn('newer'));
  d.summarise('newer', 1);
  clock.now = NOW;
  assert.equal(d.purge(), 0);
  assert.equal(d.summary(), 'newer');
});

test('a summary made from an older summary goes when that one would have', () => {
  const clock = { now: NOW - 32 * DAY };
  const d = new Diary(tempDir(), 'aa11', () => clock.now);
  d.add(turn('old'));
  d.summarise('old', 1);
  clock.now = NOW - 5 * DAY;
  d.add(turn('new'));
  d.summarise('old and new', 2);
  clock.now = NOW;
  d.purge();
  assert.equal(d.summary(), null);
  assert.deepEqual(saids(d), ['new']);
});

test('an id is never used again after a purge', () => {
  const clock = { now: NOW - 40 * DAY };
  const d = new Diary(tempDir(), 'aa11', () => clock.now);
  d.add(turn('old'));
  clock.now = NOW;
  d.purge();
  d.add(turn('new'));
  assert.equal(d.recent(1)[0].id, 2);
});

test('the daily purge reaches everyone', () => {
  const dir = tempDir();
  for (const id of ['aa11', 'bb22']) new Diary(dir, id, () => NOW - 40 * DAY).add(turn('old'));
  assert.equal(purgeAll(dir, () => NOW), 2);
  assert.equal(purgeAll(tempDir(), () => NOW), 0);
});

test('flags are counted by kind and time', () => {
  const clock = { now: NOW };
  const d = new Diary(tempDir(), 'aa11', () => clock.now);
  d.add({ ...turn('a'), flag: 'stop' });
  clock.now += 1000;
  d.add({ ...turn('b'), flag: 'stop' });
  d.add({ ...turn('c'), flag: 'sad' });
  d.add(turn('d'));
  assert.equal(d.flagged('stop', NOW), 2);
  assert.equal(d.flagged('stop', NOW + 1), 1);
  assert.deepEqual(d.recent(9).map((t) => t.flag), ['stop', 'stop', 'sad', null]);
});

test('the last flag since then, whatever came after it', () => {
  const clock = { now: NOW };
  const d = new Diary(tempDir(), 'aa11', () => clock.now);
  assert.equal(d.lastFlag(0), null);
  d.add({ ...turn('a'), flag: 'stop' });
  d.add({ ...turn('b'), flag: 'sad' });
  d.add(turn('c'));
  assert.equal(d.lastFlag(NOW), 'sad');
  assert.equal(d.lastFlag(NOW + 1), null);
});

test('the transcript holds every turn, summarised or not', () => {
  const clock = { now: NOW };
  const d = new Diary(tempDir(), 'aa11', () => clock.now);
  for (const s of ['a', 'b', 'c']) {
    d.add(turn(s));
    clock.now += DAY;
  }
  d.summarise('a and b', 2);
  assert.deepEqual(d.since(0).map((t) => t.said), ['a', 'b', 'c']);
  assert.deepEqual(d.since(NOW + DAY).map((t) => t.said), ['b', 'c']);
});
