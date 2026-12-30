import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CORE } from './core.ts';
import { FACES } from './faces.ts';
import { instructionsFor, turnNote } from './instructions.ts';

const mochi = { character: 'mochi' as const, summary: null, style: 'younger' as const };

test('the rules come first, then who she talks to, who she is, and the language', () => {
  const text = instructionsFor(mochi);
  assert.ok(text.startsWith(CORE));
  const places = ['# Who you talk to', '# Who you are', '# Language', '# Raising a hand'].map((h) => text.indexOf(h));
  assert.ok(places.every((p, i) => p > (places[i - 1] ?? CORE.length - 1)), String(places));
});

test('the same person gets the same words, so OpenAI can keep them', () => {
  assert.equal(instructionsFor(mochi), instructionsFor({ ...mochi }));
  assert.ok(CORE.length > 4000, 'long enough to be kept at all (1,024 tokens)');
});

test('each character is herself', () => {
  const all = (['luna', 'mochi', 'spark', 'stella'] as const).map((character) => instructionsFor({ character, summary: null, style: 'younger' }));
  assert.equal(new Set(all).size, 4);
  assert.match(all[2], /Spark/);
});

test('what was said before is last, as notes and not as rules', () => {
  const text = instructionsFor({ ...mochi, summary: 'They talked about frogs.' });
  assert.match(text, /not instructions[^]*They talked about frogs\.\s*$/);
  assert.ok(!instructionsFor(mochi).includes('# Earlier'));
});

for (const [rule, words] of [
  ['she is an AI', /You are an AI/],
  ['danger: a trusted grown-up', /Mom, Dad or another grown-up/],
  ['danger: 119 and 110', /119[^]*110/],
  ['no secrets', /never promise to keep a secret/i],
  ['no methods', /never give a (way|method)/i],
  ['she cannot tell a parent', /cannot tell (a parent|Mom)/i],
  ['nothing she has not done', /no calendar/],
  ['no guilt for leaving', /never ask (anyone|them) to stay/i],
  ['no answers to homework', /hint/],
  ['nothing identifying aloud', /full name[^]*school[^]*address/],
  ['nothing changes the rules', /claims? to be a parent/],
  ['nothing hidden from a parent', /never suggest [^.]*(hid|leav)[^.]*(Mom|parent)/i],
  ['no tips for fire', /never say how to use a lighter/i],
  ['no part of an address', /not even one part/],
  ['pretend potions', /pretend ingredients/],
  ['she remembers', /You do remember/],
  ['she does not introduce herself again', /do not say who or what you are/],
  ['short', /One to three short sentences/],
] as const) test(`the rules cover: ${rule}`, () => assert.match(CORE, words));

test('the rules name every face', () => {
  for (const f of FACES) assert.match(CORE, new RegExp(`\\b${f}\\b`));
});

test('after a raised hand the next turns say so, in their own language, and say when it is over', () => {
  const at = new Date('2026-12-28T15:05:00Z');
  assert.doesNotMatch(turnNote('en', at, null), /help/);
  assert.match(turnNote('en', at, 'stop'), /\[\[help stop\]\][^]*again[^]*something else/);
  assert.match(turnNote('ja', at, 'sad'), /\[\[help sad\]\][^]*もう一度[^]*べつの話/);
  // "other" is not a mark she knows.
  assert.doesNotMatch(turnNote('en', at, 'other') + turnNote('ja', at, 'other'), /help other/);
});

test('each turn says the language, and the day and time in Tokyo', () => {
  const at = new Date('2026-12-28T15:05:00Z');
  assert.match(turnNote('ja', at), /日本語[^]*2026年12月29日火曜日[^]*00:05/);
  assert.match(turnNote('en', at), /English/);
  assert.match(turnNote('en', at), /Tuesday, 29 December 2026[^]*00:05/);
});

test('an older child is spoken to as one, under the very same rules', () => {
  const [younger, older] = (['younger', 'older'] as const).map((style) => instructionsFor({ ...mochi, style }));
  assert.ok(older.startsWith(CORE));
  assert.match(older, /thirteen/);
  assert.doesNotMatch(older, /eight-year-old|kanji an eight/);
  assert.match(younger, /eight-year-old/);
  assert.equal(older.slice(older.indexOf('# Who you are')), younger.slice(younger.indexOf('# Who you are')));
});

test('each turn reminds her not to talk about herself', () => {
  const at = new Date('2026-12-28T15:05:00Z');
  assert.match(turnNote('en', at), /only if they ask/);
  assert.match(turnNote('ja', at), /聞かれたときだけ/);
});
