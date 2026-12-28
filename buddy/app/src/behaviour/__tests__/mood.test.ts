import { expect, test } from '@jest/globals';
import { moodOf, topicOf } from '../mood';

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

test('asking for a joke gets a joke, not the story', () => {
  expect(topicOf('Tell me a joke')?.id).toBe('joke');
  expect(topicOf('tell me something funny')?.id).toBe('joke');
  expect(topicOf('tell me a funny story')?.id).toBe('story');
  expect(topicOf('tell me about the sea')?.id).toBe('story');
});
