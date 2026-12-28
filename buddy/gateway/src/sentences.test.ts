import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SentenceCutter } from './sentences.ts';

/** What came out as the pieces went in, and what was left for the end. */
function cut(...deltas: string[]): { now: string[]; end: string[] } {
  const c = new SentenceCutter();
  return { now: deltas.flatMap((d) => c.push(d)), end: c.end() };
}
const all = (...deltas: string[]) => {
  const { now, end } = cut(...deltas);
  return [...now, ...end];
};
const letters = (s: string) => [...s].filter((c) => /[\p{L}\p{N}]/u.test(c)).join('');

test('gives a sentence as soon as the next one begins', () => {
  assert.deepEqual(cut('Hello ther', 'e. How are you?', ' Fine.'), { now: ['Hello there.', 'How are you?'], end: ['Fine.'] });
  assert.deepEqual(cut('Hello.'), { now: [], end: ['Hello.'] });
});

test('a pair of brackets split across pieces never gets out in half', () => {
  const { now, end } = cut('Hi! [[fa', 'ce joy]] You did', ' it. Yes.');
  assert.deepEqual([now, end], [['Hi!', '[[face joy]] You did it.'], ['Yes.']]);
});

test('a face goes with the sentence after it, even with no space between', () => {
  assert.deepEqual(all('[[face sad]]Oh no.[[face care]]Tell me.'), ['[[face sad]] Oh no.', '[[face care]] Tell me.']);
  assert.deepEqual(all('えっ！[[face joy]]すごい！'), ['えっ！', '[[face joy]] すごい！']);
});

test('a face with nothing to say goes with the next words, and is dropped if there are none', () => {
  assert.deepEqual(all('[[face joy]] 🎉! Yay. [[face sad]]'), ['[[face joy]] Yay.']);
});

test('numbers, initials and titles do not end a sentence', () => {
  assert.deepEqual(all('It is 3.5 metres. You have P.E. tomorrow. Ask Mr. Sato. Okay'), ['It is 3.5 metres.', 'You have P.E. tomorrow.', 'Ask Mr. Sato.', 'Okay']);
  assert.deepEqual(all('1. Add the tens.\n2. Add the ones.'), ['1. Add the tens.', '2. Add the ones.']);
});

test('Japanese needs no space between sentences', () => {
  assert.deepEqual(cut('えっと。そうだね！'), { now: ['えっと。'], end: ['そうだね！'] });
  assert.deepEqual(all('「はい。」と言いました。次'), ['「はい。」', 'と言いました。', '次']);
  assert.deepEqual(all('本当！', '？すごい'), ['本当！？', 'すごい']);
  assert.deepEqual(all('Sure. こんにちは。 And more.'), ['Sure.', 'こんにちは。', 'And more.']);
});

test('a new line ends a sentence', () => {
  assert.deepEqual(all('What fun\n\nSure.\n- One\n- Two'), ['What fun', 'Sure.', 'One', 'Two']);
});

test('Markdown is not said', () => {
  assert.deepEqual(all('# Hello\nThis is **rea', 'lly** `big`, _you_ ~~know~~. '), ['Hello', 'This is really big, you know.']);
  assert.deepEqual(all('See [the doc. Part two](https://example.com/x) now. '), ['See the doc. Part two now.']);
});

test('sums keep their signs', () => {
  assert.deepEqual(all('So 7 * 8 is 56, and 3*2 is 6.'), ['So 7 × 8 is 56, and 3 × 2 is 6.']);
});

test('addresses and pictures are not said', () => {
  assert.deepEqual(all('Look at https://example.com/a?b=1. Nice 😀👍🏽! これhttps://example.com/をみて。'), ['Look at.', 'Nice!', 'これをみて。']);
});

test('unknown and unfinished tokens are dropped', () => {
  assert.deepEqual(all('[[wave]]Hi! [[face evil]]You. [[face jo'), ['Hi!', 'You.']);
  assert.deepEqual(all('Hi. [[ this is no token at all, only two brackets that nobody closed.'), ['Hi.', 'this is no token at all, only two brackets that nobody closed.']);
});

test('a long run with no full stop is cut at the last comma or space', () => {
  const { now } = cut(`${'word '.repeat(30)}and, ${'more '.repeat(30)}`);
  assert.ok(now.length > 0 && now.every((s) => s.length <= 200));
  assert.deepEqual(cut(`${'あ'.repeat(150)}、${'い'.repeat(100)}`).now, [`${'あ'.repeat(150)}、`]);
  const c = cut(`${'a'.repeat(195)} [[face joy]] b${'c'.repeat(30)}`);
  assert.deepEqual([...c.now, ...c.end], ['a'.repeat(195), `[[face joy]] b${'c'.repeat(30)}`]);
});

test('a bracket nobody closes cannot hold her up', () => {
  assert.ok(cut(`Well [${'word '.repeat(60)}`).now.length > 0);
});

test('nothing is nothing', () => assert.deepEqual(all('  ', '\n\n', '**', '!'), []));

test('no word is lost or changes place, however the reply is cut up', () => {
  const reply = 'Oh! Mr. Sato has 3.5 apples… and **you** have two; okay?\nえっと。そうだね！「うん。」って言った、よね。 (Really.) Then "Go!" she said. ' + 'on and on '.repeat(40);
  for (let size = 1; size < 12; size++) {
    const said = all(...(reply.match(new RegExp(`.{1,${size}}`, 'gsu')) ?? []));
    assert.equal(letters(said.join(' ')), letters(reply), `pieces of ${size}`);
  }
});
