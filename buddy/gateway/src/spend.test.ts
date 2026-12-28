import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SMALL_MODEL, TALK_MODEL } from './openai/prices.ts';
import { Spend } from './spend.ts';
import { tempDir } from './temp.ts';

const HOUR = 3_600_000;
/** 23:30 on 30 January in Tokyo. */
const LATE = Date.parse('2027-01-30T14:30:00Z');
const dollars = (n: number) => ({ input: 0, cached: 0, output: (n / 2.4) * 1e6 });

function setup(at = LATE) {
  const clock = { now: at };
  const dir = tempDir();
  return { clock, dir, spend: new Spend(dir, () => clock.now) };
}

test('a person stops at $0.50 a day, and starts again at midnight in Tokyo', () => {
  const { spend, clock } = setup();
  spend.addModel('a', TALK_MODEL, dollars(0.49));
  assert.equal(spend.modelAllowed('a'), true);
  spend.addModel('a', TALK_MODEL, dollars(0.011));
  assert.equal(spend.modelAllowed('a'), false);
  assert.equal(spend.modelAllowed('b'), true);
  clock.now += HOUR;
  assert.equal(spend.modelAllowed('a'), true);
});

test('everyone stops at $10 a month, until the next month', () => {
  const { spend, clock } = setup();
  for (let i = 0; i < 21; i++) spend.addModel(`p${i}`, TALK_MODEL, dollars(0.48));
  assert.equal(spend.modelAllowed('new'), false);
  clock.now += HOUR; // the 31st
  assert.equal(spend.modelAllowed('new'), false);
  clock.now += 24 * HOUR;
  assert.equal(spend.modelAllowed('new'), true);
});

test('her voice is counted apart: $0.30 a day each, $15 a month in all', () => {
  const { spend } = setup();
  spend.addVoice('a', 19_900);
  assert.equal(spend.voiceAllowed('a'), true);
  spend.addVoice('a', 200);
  assert.equal(spend.voiceAllowed('a'), false);
  assert.equal(spend.modelAllowed('a'), true);
  assert.equal(spend.voiceAllowed('b'), true);
  for (let i = 0; i < 50; i++) spend.addVoice(`p${i}`, 19_900);
  assert.equal(spend.voiceAllowed('b'), false);
});

test('the small model counts too, and nothing is forgotten in a restart', () => {
  const { spend, dir, clock } = setup();
  spend.addModel('a', SMALL_MODEL, { input: 1e6, cached: 0, output: 0 });
  assert.equal(new Spend(dir, () => clock.now).modelAllowed('a'), false);
});
