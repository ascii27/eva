import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { People } from './people.ts';
import { tempDir } from './temp.ts';

const SCRIPT = fileURLToPath(new URL('./invite.ts', import.meta.url));

test('prints a code that works, and cuts phones off', () => {
  const env = { ...process.env, DATA_DIR: tempDir() };
  const run = (...args: string[]) => execFileSync(process.execPath, [SCRIPT, ...args], { env, encoding: 'utf8' });
  const code = /[2-9A-Z]{4} [2-9A-Z]{4}/.exec(run('Parent one'))![0];
  const people = new People(env.DATA_DIR);
  const { token } = people.join(code)!;
  assert.match(run('--revoke', 'Parent one'), /1 phone/);
  assert.equal(people.personOf(token), null);
});

test('has no way to add a child', () => {
  const env = { ...process.env, DATA_DIR: tempDir() };
  for (const args of [['--child', 'X'], ['X', '--child'], [], ['--revoke']]) {
    const got = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: 'utf8' });
    assert.equal(got.status, 2, args.join(' '));
  }
});
