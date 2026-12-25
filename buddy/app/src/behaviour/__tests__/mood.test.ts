import { expect, test } from '@jest/globals';
import { moodOf } from '../mood';

test.each([
  ['I got 100 on my test!', 'excited'],
  ['やった！', 'excited'],
  ['My friend was mean to me', 'care'],
  ['悲しい', 'care'],
  ['tell me a story', 'excited'],
  ['おやすみ', 'sleepy'],
  ['what is 7 times 8', null],
  ['', null],
])('%s → %s', (text, face) => {
  expect(moodOf(text)).toBe(face);
});
