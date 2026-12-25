import { expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { remember, remembered } from '../../remembered';
import { VOICES } from '../voices';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

test('eight voices, and only Heart is trusted with Japanese so far', () => {
  expect(VOICES).toHaveLength(8);
  expect(VOICES.filter((v) => v.japanese).map((v) => v.id)).toEqual(['heart']);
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
