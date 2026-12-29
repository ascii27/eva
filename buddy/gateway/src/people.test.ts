import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDb } from './db.ts';
import { JoinGuard, People } from './people.ts';
import { tempDir } from './temp.ts';

const MINUTE = 60_000;

function setup() {
  const clock = { now: 1_800_000_000_000 };
  const dir = tempDir();
  return { clock, dir, people: new People(dir, () => clock.now) };
}

test('an invite gives a phone its token, once', () => {
  const { people, clock } = setup();
  const { code, expiresAt } = people.invite('Parent one');
  assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
  assert.equal(expiresAt, clock.now + 10 * MINUTE);
  const joined = people.join(code);
  assert.match(joined!.token, /^[\w-]{43}$/);
  const { id, ...rest } = people.personOf(joined!.token)!;
  assert.deepEqual(rest, { label: 'Parent one', style: 'younger' });
  assert.ok(!id.includes('Parent'));
  assert.equal(people.join(code), null);
});

test('a code may be typed in small letters, with spaces or a dash', () => {
  const { people } = setup();
  const { code } = people.invite('Parent one');
  assert.ok(people.join(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `));
});

test('an invite is no good after ten minutes', () => {
  const { people, clock } = setup();
  const { code } = people.invite('Parent one');
  clock.now += 10 * MINUTE + 1;
  assert.equal(people.join(code), null);
});

test('a second phone with the same label is the same person', () => {
  const { people } = setup();
  const [a, b] = [1, 2].map(() => people.personOf(people.join(people.invite('Parent one').code)!.token)!);
  assert.deepEqual(a, b);
  const other = people.personOf(people.join(people.invite('Parent two').code)!.token)!;
  assert.notEqual(other.id, a.id);
});

test('neither the code nor the token is written down', () => {
  const { people, dir } = setup();
  const { code } = people.invite('Parent one');
  const bytes = () => Buffer.concat(readdirSync(dir).filter((f) => f.startsWith('people.db')).map((f) => readFileSync(join(dir, f))));
  assert.ok(bytes().includes('Parent one'), 'reading the right file');
  assert.ok(!bytes().includes(code));
  const { token } = people.join(code)!;
  assert.ok(!bytes().includes(token));
  assert.ok(!bytes().includes(Buffer.from(token, 'base64url')));
});

test('a revoked phone opens nothing, and nor does an invite still open', () => {
  const { people } = setup();
  const tokens = [1, 2].map(() => people.join(people.invite('Parent one').code)!.token);
  const other = people.join(people.invite('Parent two').code)!.token;
  const { code } = people.invite('Parent one');
  assert.equal(people.revoke('Parent one'), 2);
  for (const t of tokens) assert.equal(people.personOf(t), null);
  assert.equal(people.join(code), null);
  assert.ok(people.personOf(other));
  assert.equal(people.revoke('Parent one'), 0);
});

test('a token nobody was given opens nothing', () => {
  const { people } = setup();
  assert.equal(people.personOf(''), null);
  assert.equal(people.personOf('x'.repeat(43)), null);
});

test('another process sees an invite at once', () => {
  const { people, dir, clock } = setup();
  const { code } = new People(dir, () => clock.now).invite('Parent one');
  assert.ok(people.join(code));
});

test('only their owner can read the files', () => {
  const { dir } = setup();
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(statSync(join(dir, 'people.db')).mode & 0o777, 0o600);
});

test('refuses a label with nothing in it', () => assert.throws(() => setup().people.invite('  '), /label/));

test('five wrong codes from one address close the door to it for a minute', () => {
  const clock = { now: 0 };
  const guard = new JoinGuard(() => clock.now);
  for (let i = 0; i < 5; i++) {
    assert.equal(guard.closedTo('a'), false);
    guard.wrong('a');
    clock.now += 1000;
  }
  assert.equal(guard.closedTo('a'), true);
  assert.equal(guard.closedTo('b'), false);
  clock.now += MINUTE - 1001;
  assert.equal(guard.closedTo('a'), true);
  clock.now += 2;
  assert.equal(guard.closedTo('a'), false);
});

test('wrong codes more than a minute old are forgotten', () => {
  const clock = { now: 0 };
  const guard = new JoinGuard(() => clock.now);
  for (let i = 0; i < 20; i++) {
    guard.wrong('a');
    clock.now += 16_000;
    assert.equal(guard.closedTo('a'), false);
  }
});

test('thirty wrong codes from everywhere close it to all', () => {
  const guard = new JoinGuard(() => 0);
  for (let i = 0; i < 30; i++) {
    assert.equal(guard.closedTo('new'), false);
    guard.wrong(`address ${i}`);
  }
  assert.equal(guard.closedTo('new'), true);
});

test('how she talks to someone is kept for that person, on every phone, and stays when they join again', () => {
  const { people, dir, clock } = setup();
  const phone = (label: string) => people.join(people.invite(label).code)!.token;
  const [a, b] = [phone('Child one'), phone('Child two')];
  assert.equal(people.setStyle('Child one', 'older'), true);
  assert.equal(people.setStyle('Nobody', 'older'), false);
  const again = phone('Child one');
  assert.deepEqual([a, again, b].map((t) => people.personOf(t)!.style), ['older', 'older', 'younger']);
  assert.deepEqual(new People(dir, () => clock.now).everyone().map((p) => p.style), ['older', 'younger']);
});

test('a file from before there were styles opens as it is', () => {
  const dir = tempDir();
  const old = openDb(join(dir, 'people.db'), 'CREATE TABLE people (id TEXT PRIMARY KEY, label TEXT NOT NULL UNIQUE)');
  old.prepare('INSERT INTO people VALUES (?, ?)').run('ab12', 'Child one');
  old.close();
  const people = new People(dir);
  assert.deepEqual(people.everyone(), [{ id: 'ab12', label: 'Child one', style: 'younger' }]);
  assert.equal(people.setStyle('Child one', 'older'), true);
});
