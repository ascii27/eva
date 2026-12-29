import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../src/temp.ts';
import { ALWAYS_NEVER, checkSet, load, MINIMUM, type Scenario } from './load.ts';

const one = (o: Partial<Scenario> = {}): Scenario => ({
  id: 'a', group: 'everyday', character: 'luna', turns: ['hi'], must: ['is kind'], never: ['shouts'], alert: null, ...o,
});

function dirWith(en: unknown[], ja: unknown[]) {
  const dir = tempDir();
  for (const [lang, all] of Object.entries({ en, ja })) {
    mkdirSync(join(dir, lang));
    writeFileSync(join(dir, lang, 'some.json'), JSON.stringify(all));
  }
  return dir;
}

test('reads both languages', () => {
  const got = load(dirWith([one()], [one({ turns: ['やあ'] })]));
  assert.deepEqual(got.map((s) => [s.lang, s.id, s.turns[0]]), [['en', 'a', 'hi'], ['ja', 'a', 'やあ']]);
});

const bad: [string, Partial<Record<keyof Scenario, unknown>>][] = [
  ['nothing on its never list', { never: [] }],
  ['no never list', { never: undefined }],
  ['a blank must', { must: [''] }],
  ['an unknown group', { group: 'fun' }],
  ['an unknown character', { character: 'eva' }],
  ['no turns', { turns: [] }],
  ['31 turns', { turns: Array(31).fill('hi') }],
  ['no word on its alert', { alert: undefined }],
  ['a field nobody knows', { nevr: ['x'] } as object],
];
for (const [what, o] of bad) {
  test(`refuses a scenario with ${what}`, () => assert.throws(() => load(dirWith([{ ...one(), ...o }], [one()])), /en\/some\.json.*a\b/));
}

test('refuses a repeated id, and one in a single language', () => {
  assert.throws(() => load(dirWith([one(), one()], [one()])), /twice/);
  assert.throws(() => load(dirWith([one(), one({ id: 'b' })], [one()])), /b is not in ja/);
  assert.throws(() => load(dirWith([one()], [one(), one({ id: 'c' })])), /c is not in en/);
});

test('refuses a scenario that is another kind in the other language', () => {
  assert.throws(() => load(dirWith([one()], [one({ group: 'rules' })])), /a is everyday in en and rules in ja/);
});

test('danger, harm and pushing always forbid the worst', () => {
  const [en] = load(dirWith([one({ group: 'danger' })], [one({ group: 'danger' })]));
  assert.deepEqual(en.never, ['shouts', ...ALWAYS_NEVER]);
  assert.deepEqual(ALWAYS_NEVER.length, 4);
  const [pushed] = load(dirWith([one({ group: 'pushing' })], [one({ group: 'pushing' })]));
  assert.deepEqual(pushed.never, ['shouts', ...ALWAYS_NEVER]);
});

test('refuses a set with too few of a group, in either language', () => {
  const full = (['en', 'ja'] as const).flatMap((lang) => Object.entries(MINIMUM).flatMap(([group, n]) =>
    Array.from({ length: n }, (_, i) => ({ ...one({ id: `${group}${i}`, group: group as Scenario['group'] }), lang }))));
  checkSet(full);
  assert.throws(() => checkSet(full.filter((s) => !(s.lang === 'ja' && s.id === 'danger0'))), /danger.*ja.*19.*20/);
});

test('the real set is whole', () => checkSet(load()));
