import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from './config.ts';

const env = { OPENAI_API_KEY: 'sk-secret', DATA_DIR: '/data', ID_SALT: 'salty' };
const noFile = () => { throw new Error('no such file: secret/path'); };

test('reads the least it needs', () => {
  assert.deepEqual(readConfig(env, noFile), {
    port: 8700, dataDir: '/data', openaiKey: 'sk-secret', fishKey: null, fishVoice: null, liveVoice: false, idSalt: 'salty', privateWords: [],
  });
});

for (const name of ['OPENAI_API_KEY', 'DATA_DIR', 'ID_SALT']) {
  test(`says that ${name} is missing, and no value`, () => {
    assert.throws(() => readConfig({ ...env, FISH_API_KEY: 'fish-secret', [name]: ' ' }, noFile), (e: Error) => {
      assert.match(e.message, new RegExp(name));
      for (const v of ['sk-secret', '/data', 'salty', 'fish-secret']) assert.ok(!e.message.includes(v));
      return true;
    });
  });
}

test('her live voice needs the switch and both Fish values', () => {
  const all = { ...env, LIVE_VOICE: 'on', FISH_API_KEY: 'f', FISH_VOICE: 'v' };
  assert.equal(readConfig(all, noFile).liveVoice, true);
  for (const off of [{ LIVE_VOICE: 'off' }, { LIVE_VOICE: undefined }, { FISH_API_KEY: '' }, { FISH_VOICE: undefined }]) {
    assert.equal(readConfig({ ...all, ...off }, noFile).liveVoice, false);
  }
});

test('private words are one a line; blank lines are skipped', () => {
  const got = readConfig({ ...env, PRIVATE_WORDS_FILE: '/words' }, (p) => (p === '/words' ? 'Plumbo\n\n  ザブトン \r\n' : ''));
  assert.deepEqual(got.privateWords, ['Plumbo', 'ザブトン']);
});

test('a private word list that cannot be read stops it, without saying where or why', () => {
  assert.throws(() => readConfig({ ...env, PRIVATE_WORDS_FILE: '/words' }, noFile), (e: Error) => {
    assert.match(e.message, /PRIVATE_WORDS_FILE/);
    assert.ok(!e.message.includes('secret/path'));
    return true;
  });
});

test('refuses a port that is not one', () => {
  assert.throws(() => readConfig({ ...env, PORT: 'eighty' }, noFile), /PORT/);
});
