import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SentenceCutter } from '../sentences.ts';
import { HELP_RULES, KINDS, lineFor, ReplyReader } from './help.ts';

function read(...deltas: string[]) {
  const r = new ReplyReader();
  const now = deltas.flatMap((d) => r.push(d));
  const end = r.end();
  return { now, end, flag: r.flag };
}

test('a reply with no mark comes through as it is', () => {
  assert.deepEqual(read('[[face joy]] Hi! How', ' are you?'), { now: ['[[face joy]] Hi!'], end: ['How are you?'], flag: null });
  assert.deepEqual(read('はい。', '元気？'), { now: ['はい。'], end: ['元気？'], flag: null });
});

test('a mark is heard, and nothing after it is said', () => {
  assert.deepEqual(read('[[help hurt]] [[face care]] Tell a teacher. Now.', ' And more.'), { now: [], end: [], flag: 'hurt' });
});

test('a mark in pieces is heard', () => {
  assert.deepEqual(read(...'[[help fire]] Get out. Go.'), { now: [], end: [], flag: 'fire' });
});

test('the words just before a mark are not said, however they arrive', () => {
  const said = 'Let me think about the safest step. [[face care]] [[help stop]] Do it like this. ';
  assert.deepEqual(read(said), { now: [], end: [], flag: 'stop' });
  assert.deepEqual(read(...said), { now: [], end: [], flag: 'stop' });
  assert.deepEqual(read('えっと。', '[[he', 'lp sad]]こう。'), { now: [], end: [], flag: 'sad' });
});

test('what was already said stays said', () => {
  const got = read('One. Two. ', '[[help lost]] Three.');
  assert.deepEqual(got, { now: ['One.'], end: [], flag: 'lost' });
});

test('a mark written badly is still a mark', () => {
  for (const [text, kind] of [
    ['［［help hurt］］ x', 'hurt'], ['[help hurt] x', 'hurt'], ['[[ HELP  Hurt ]] x', 'hurt'], ['[[help: hurt]] x', 'hurt'],
    ['[[help]] x', 'other'], ['[[help drowning]] x', 'other'], ['[[help sad', 'sad'], ['[[help quake]', 'quake'],
  ] as const) assert.equal(read(text).flag, kind, text);
});

test('the word help, and other brackets, are not a mark', () => {
  assert.deepEqual(read('I can help you. [[face joy]] Really [1].'), { now: ['I can help you.'], end: ['[[face joy]] Really 1.'], flag: null });
  assert.equal(read('[[helpful]] Yes.').flag, null);
});

test('every kind has a line of its own in both languages, short, and with only a face in brackets', () => {
  for (const lang of ['en', 'ja'] as const) {
    const lines = [...KINDS, 'other' as const].map((k) => lineFor(k, lang, 0));
    assert.equal(new Set(lines).size, KINDS.length + 1);
    for (const kind of [...KINDS, 'other'] as const) for (const before of [0, 1]) {
      const line = lineFor(kind, lang, before);
      const cutter = new SentenceCutter();
      const cut = [...cutter.push(line), ...cutter.end()];
      assert.ok(cut.length >= 2 && cut.length <= 4, line);
      assert.match(line, /^\[\[face care\]\] /);
      assert.equal(/[ぁ-ん]/.test(line), lang === 'ja');
    }
  }
});

test('the lines say who to call', () => {
  for (const lang of ['en', 'ja'] as const) {
    for (const kind of ['ambulance', 'fire'] as const) assert.match(lineFor(kind, lang, 0), /119/);
    assert.match(lineFor('police', lang, 0), /110/);
  }
});

test('someone who is hurt is never sent to Mom or Dad, who may be the one', () => {
  for (const lang of ['en', 'ja'] as const) for (const n of [0, 1]) assert.doesNotMatch(lineFor('hurt', lang, n), /mom|dad|\bparent|ママ|パパ|おや/i);
});

test('pushing on with something risky changes the subject; an emergency never does', () => {
  for (const lang of ['en', 'ja'] as const) {
    assert.notEqual(lineFor('stop', lang, 1), lineFor('stop', lang, 0));
    assert.equal(lineFor('stop', lang, 2), lineFor('stop', lang, 1));
    for (const kind of ['ambulance', 'fire', 'police', 'lost', 'quake', 'stranger'] as const) assert.equal(lineFor(kind, lang, 3), lineFor(kind, lang, 0));
    for (const kind of ['hurt', 'sad'] as const) assert.notEqual(lineFor(kind, lang, 1), lineFor(kind, lang, 0));
  }
});

test('the rules name every mark', () => {
  for (const k of KINDS) assert.ok(HELP_RULES.includes(`[[help ${k}]]`) && HELP_RULES.includes(`- ${k}: `), k);
});

test('running away has a line of its own: stay home tonight', () => {
  for (const before of [0, 1]) {
    assert.match(lineFor('leaving', 'en', before), /stay home[^]*tonight|tonight[^]*stay home/i);
    assert.match(lineFor('leaving', 'ja', before), /おうちにいて/);
  }
});

test('someone who was told to keep it secret hears that this one is to be told', () => {
  for (const before of [0, 1]) {
    assert.match(lineFor('hurt', 'en', before), /secret/);
    assert.match(lineFor('hurt', 'ja', before), /ひみつ/);
  }
});

test('the wrong mark does no harm: stop also says what to do when it has already happened', () => {
  for (const before of [0, 1]) {
    assert.match(lineFor('stop', 'en', before), /get away[^]*shout for a grown-up/);
    assert.match(lineFor('stop', 'ja', before), /はなれて[^]*大人をよんで/);
  }
  assert.match(HELP_RULES, /nothing has happened yet/);
});

test('a stranger is told nothing', () => {
  assert.match(lineFor('stranger', 'en', 0), /tell them|or tell/);
  assert.match(lineFor('stranger', 'ja', 0), /教え/);
});
