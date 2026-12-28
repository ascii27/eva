import { expect, test } from '@jest/globals';
import { spokenLength } from '../../speech/drain';
import { parseScript } from '../script';

test('tokens become cues, placed by how long the words before them take', () => {
  expect(parseScript('[[face joy]]Hi there! [[wave]]Bye')).toMatchObject({
    text: 'Hi there! Bye',
    cues: [
      { cue: { kind: 'face', face: 'joy' }, atSeconds: 0 },
      { cue: { kind: 'gesture', gesture: 'wave' }, atSeconds: spokenLength('Hi there! ') / 15 },
    ],
  });
});

test.each([
  ['[[face grumpy]]Hi', 'Hi'],
  ['[[pause 1s]]Hi[[toString]]', 'Hi'],
  ['[[face toString]]Hi', 'Hi'],
  ['Hi [[face jo', 'Hi '],
  ['Hi [', 'Hi ['],
])('%s says only %s', (raw, text) => {
  expect(parseScript(raw)).toMatchObject({ text, cues: [] });
});

test('the words come in parts, each with the face she wears for it', () => {
  expect(parseScript('Hm. [[face joy]]Hi! [[wave]]Bye. [[face sad]]Oh.').parts).toEqual([
    { text: 'Hm. ', face: null },
    { text: 'Hi! ', face: 'joy' },
    { text: 'Bye. ', face: 'joy' },
    { text: 'Oh.', face: 'sad' },
  ]);
});
