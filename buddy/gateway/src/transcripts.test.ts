import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Diary } from './diary.ts';
import { People } from './people.ts';
import { tempDir } from './temp.ts';

const SCRIPT = fileURLToPath(new URL('./transcripts.ts', import.meta.url));
const MINUTE = 60_000;
const run = (dir: string, ...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });

function family() {
  const dir = tempDir();
  const people = new People(dir);
  const clock = { now: 0 };
  const diaryOf = (label: string) => new Diary(dir, people.personOf(people.join(people.invite(label).code)!.token)!.id, () => clock.now);
  const one = diaryOf('Parent one');
  const two = diaryOf('Parent two');
  clock.now = Date.now() - 3 * 86_400_000;
  one.add({ lang: 'en', said: 'old hello', replied: '[[face joy]] Hi! [[face happy]] You.', cut: false });
  clock.now += 5 * MINUTE;
  one.add({ lang: 'en', said: 'wait', replied: 'I was', cut: true });
  clock.now = Date.now() - 60 * MINUTE;
  one.add({ lang: 'ja', said: '火を\nつけたい', replied: 'やめてね。', cut: false, flag: 'stop' });
  one.add({ lang: 'en', said: 'after the limit', replied: '', cut: false });
  two.add({ lang: 'en', said: 'only two', replied: 'Yes.', cut: false });
  return dir;
}

test('prints everything everyone said, a conversation at a time', () => {
  const { stdout, status } = run(family());
  assert.equal(status, 0);
  const lines = stdout.split('\n');
  assert.deepEqual(lines.filter((l) => l.startsWith('# ')), ['# Parent one', '# Parent two']);
  assert.equal(lines.filter((l) => l.startsWith('## ')).length, 3);
  assert.match(stdout, /They: old hello\n +Buddy: Hi! You\.\n/);
  assert.match(stdout, /Buddy: I was \(cut off\)\n/);
  assert.match(stdout, /They: 火を つけたい\n +Buddy: やめてね。\n +FLAG: stop, a fixed line\n/);
  assert.match(stdout, /They: after the limit\n +Buddy: \(nothing\)\n/);
});

test('can be narrowed to flagged conversations, to days and to one person', () => {
  const dir = family();
  const flagged = run(dir, '--flagged').stdout;
  assert.match(flagged, /火を[^]*after the limit/, 'all of that conversation');
  assert.doesNotMatch(flagged, /old hello|only two|Parent two/);
  assert.doesNotMatch(run(dir, '--days', '1').stdout, /old hello/);
  assert.match(run(dir, '--days', '4').stdout, /old hello/);
  assert.doesNotMatch(run(dir, 'Parent two').stdout, /old hello/);
  assert.match(run(dir, 'Parent two').stdout, /only two/);
});

test('says so when there is nothing, and refuses what it does not know', () => {
  assert.match(run(family(), '--days', '4', 'Nobody').stderr, /nobody called/i);
  for (const args of [['--all'], ['--days'], ['--days', 'x'], ['--days', '0'], ['a', 'b']]) assert.equal(run(family(), ...args).status, 2, args.join(' '));
  const wrong = join(tempDir(), 'typo');
  assert.equal(run(wrong).status, 1);
  assert.equal(existsSync(wrong), false, 'makes no new folder');
});
