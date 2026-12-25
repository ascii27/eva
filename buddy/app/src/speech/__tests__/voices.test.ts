import { expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rememberVoice, rememberedVoice } from '../rememberedVoice';
import { VOICES } from '../voices';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

test('eight voices, and only Heart is trusted with Japanese so far', () => {
  expect(VOICES).toHaveLength(8);
  expect(VOICES.filter((v) => v.japanese).map((v) => v.id)).toEqual(['heart']);
});

test('her choice is remembered; nothing, or nonsense, is Heart', async () => {
  expect(await rememberedVoice()).toBe('heart');
  await rememberVoice('emma');
  expect(await rememberedVoice()).toBe('emma');
  await AsyncStorage.setItem('buddy.voice.v1', 'toString');
  expect(await rememberedVoice()).toBe('heart');
});
