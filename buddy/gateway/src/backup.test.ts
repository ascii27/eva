import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { copyAll } from './backup.ts';
import { openDb } from './db.ts';
import { tempDir } from './temp.ts';

function withOne(path: string, word: string): DatabaseSync {
  const db = openDb(path, 'CREATE TABLE IF NOT EXISTS t (word TEXT)');
  db.prepare('INSERT INTO t VALUES (?)').run(word);
  return db;
}
const wordIn = (path: string) => new DatabaseSync(path, { readOnly: true }).prepare('SELECT word FROM t').get()?.word;

test('copies every database, in the folders they are in, while they are open', async () => {
  const [from, to] = [tempDir(), join(tempDir(), 'copy')];
  const open = [withOne(join(from, 'people.db'), 'one'), withOne(join(from, 'diaries', 'a.db'), 'two')];
  assert.equal(await copyAll(from, to), 2);
  for (const db of open) db.close();
  assert.equal(wordIn(join(to, 'people.db')), 'one');
  assert.equal(wordIn(join(to, 'diaries', 'a.db')), 'two');
});

test('only the owner can read the copies', async () => {
  const [from, to] = [tempDir(), join(tempDir(), 'copy')];
  withOne(join(from, 'people.db'), 'one').close();
  await copyAll(from, to);
  assert.equal(statSync(to).mode & 0o077, 0);
  assert.equal(statSync(join(to, 'people.db')).mode & 0o077, 0);
});

test('an empty folder is an error: a backup of nothing must not look like a backup', async () => {
  const to = join(tempDir(), 'copy');
  await assert.rejects(copyAll(tempDir(), to), /no databases/);
  assert.equal(existsSync(to) ? readdirSync(to).length : 0, 0);
});
