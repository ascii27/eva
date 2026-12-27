import { expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { remember, remembered } from '../../remembered';
import { blend, tuningOf, VOICES } from '../voices';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

test('her own voice comes first, then the four made on the phone, then the eight as they are', () => {
  expect(VOICES.map((v) => v.id).slice(0, 6)).toEqual(['buddy', 'a', 'c', 'i', 'd', 'heart']);
  expect(VOICES).toHaveLength(13);
  expect(tuningOf('buddy')).toEqual(tuningOf('a'));
  expect(tuningOf('a')).toEqual({ speed: 1.12, cents: 200, share: 1, feeling: 1 });
  expect(tuningOf('i')).toEqual({ speed: 1.12, cents: 200, share: 0.5, feeling: 1 });
  expect(tuningOf('d')).toEqual({ speed: 1.12, cents: 450, share: 0.7, feeling: 1 });
  expect(tuningOf('emma')).toEqual({ speed: 1, cents: 0, share: 1, feeling: 1 });
});

test('a blend is so much of one voice and the rest of the other', () => {
  const mixed = blend(new Float32Array([1, 2, 4]), new Float32Array([0, 4, 8]), 0.75);
  expect([...mixed]).toEqual([0.75, 2.5, 5]);
  expect(() => blend(new Float32Array(2), new Float32Array(3), 0.5)).toThrow();
});

test('what she chose is remembered; nonsense is nothing', async () => {
  expect(await remembered.voice()).toBeNull();
  await remember.voice('emma');
  expect(await remembered.voice()).toBe('emma');
  await AsyncStorage.setItem('buddy.voice.v1', 'toString');
  expect(await remembered.voice()).toBeNull();
  expect(await remembered.lang()).toBe('en');
  await remember.lang('ja');
  expect(await remembered.lang()).toBe('ja');
});
