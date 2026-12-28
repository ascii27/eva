import { expect, test } from '@jest/globals';
import { FACES } from '../../character/pose';
import { DELIVERY, deliveryOf } from '../feeling';
import { leadFor, piecesOf } from '../pieces';

const read = (s: string) => `<${s}>`;
const texts = (parts: Parameters<typeof piecesOf>[0]) => piecesOf(parts, 1, read).map((p) => p.say);

test('every face has a way of speaking, and calm changes nothing', () => {
  expect(Object.keys(DELIVERY).sort()).toEqual(Object.keys(FACES).sort());
  const plain = { speed: 1, cents: 0, loud: 1, pause: 1 };
  expect(deliveryOf('calm', 1)).toEqual(plain);
  expect(deliveryOf(null, 1)).toEqual(plain);
  expect(deliveryOf('excited', 0)).toEqual(plain);
});

test('sad is slower, lower and softer than excited, and less so with less feeling', () => {
  const sad = deliveryOf('sad', 1);
  const excited = deliveryOf('excited', 1);
  expect(sad.speed).toBeLessThan(excited.speed);
  expect(sad.cents).toBeLessThan(excited.cents);
  expect(sad.loud).toBeLessThan(excited.loud);
  expect(deliveryOf('sad', 0.5).cents).toBeCloseTo(sad.cents / 2);
});

test('a piece is one sentence, in the feeling of its part', () => {
  const pieces = piecesOf([{ text: 'Hi hi! ', face: 'joy' }, { text: 'I was hoping. What now?', face: 'curious' }], 1, read);
  expect(pieces.map((p) => p.say)).toEqual(['Hi hi!', 'I was hoping.', 'What now?']);
  expect(pieces.map((p) => p.delivery)).toEqual([deliveryOf('joy', 1), deliveryOf('curious', 1), deliveryOf('curious', 1)]);
});

test('marks that belong together stay together', () => {
  expect(texts([{ text: 'Wait, really?! You have P.E.! Oh no... that is hard.', face: null }])).toEqual([
    'Wait, really?!',
    'You have P.E.!',
    'Oh no...',
    'that is hard.',
  ]);
});

test('only a long opening sentence is cut at its comma, so that she starts sooner', () => {
  const long = 'I am an AI, so I am not really a real person.';
  expect(texts([{ text: `${long} ${long}`, face: null }])).toEqual(['I am an AI,', 'so I am not really a real person.', long]);
});

test('Japanese goes in as sounds, sentence by sentence', () => {
  const pieces = piecesOf([{ text: '体育があるよ！準備した？', face: 'happy' }, { text: 'Good.', face: null }], 1, read);
  expect(pieces.map((p) => [p.say, p.phonemize])).toEqual([
    ['<体育があるよ！>', false],
    ['<準備した？>', false],
    ['Good.', true],
  ]);
});

test('the pieces cover every letter, and one with nothing to say is left out', () => {
  const parts = [{ text: 'One 😀. ', face: null }, { text: '「」。', face: null }, { text: 'Two.', face: null }];
  const pieces = piecesOf(parts, 1, (s) => (s.includes('「') ? '' : s));
  expect(pieces.map((p) => p.say)).toEqual(['One 😀.', 'Two.']);
  expect(pieces.map((p) => [p.from, p.to])).toEqual([[0, 10], [10, 14]]);
  expect([...parts.map((p) => p.text).join('')]).toHaveLength(14);
});

test('emoji or marks alone are not sent to the voice', () => {
  expect(texts([{ text: '😀! ... Hi.', face: null }])).toEqual(['Hi.']);
});

test('no lead is needed with nothing more to make', () => {
  expect(leadFor([], 1)).toBe(0);
});

/** Play it out: made one after another, started when the first is made and the lead is there. The silences between. */
function gaps(sounds: number[], pause: number, rate: number): number[] {
  const left = sounds.map((seconds) => ({ seconds, pause }));
  let made = sounds[0] / rate;
  const held = sounds[0] + pause;
  let end = made + Math.max(0, leadFor(left.slice(1), rate) - held) + held;
  const silent: number[] = [];
  for (const s of sounds.slice(1)) {
    made += s / rate;
    if (made > end) silent.push(made - end);
    end = Math.max(end, made) + s + pause;
  }
  return silent;
}

test.each([
  [[0.8, 1.5, 1.2]],
  [[1, 1.3, 1.5, 2.1, 1.4]],
  [[0.6, 3.3, 2.4, 3.2]],
])('%p has no more than a breath between sentences, even when made slower than it plays', (sounds) => {
  for (const rate of [0.7, 0.9, 1, 1.3]) for (const g of gaps(sounds, 0.3, rate)) expect(g).toBeLessThanOrEqual(0.301);
});

test('she does not wait longer than she must', () => {
  expect(leadFor([{ seconds: 1, pause: 0.3 }], 1)).toBeCloseTo(0.7, 1);
});
