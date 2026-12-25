import { expect, jest, test } from '@jest/globals';
import { Performer } from '../../behaviour/performer';
import { CAST } from '../../character/cast';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { runEndurance } from '../endurance';

test('the frame that waited for the lag measurement is not held against her', () => {
  let text = '';
  const run = runEndurance(1, new Performer(CAST.luna), { onCharacter: () => {}, onProgress: () => {}, onDone: (t) => void (text = t) });
  for (let i = 0; i < 9; i++) run.onFrame(0.0167);
  run.onLag(30);
  run.onFrame(0.047);
  run.onFrame(0.0167);
  run.stop();
  expect(text).toMatch(/idle: .* slow 0\.0%/);
});

test('the report says what state the voice was in, so that silence can be explained', () => {
  let text = '';
  const run = runEndurance(1, new Performer(CAST.luna), { onCharacter: () => {}, onProgress: () => {}, onDone: (t) => void (text = t) });
  run.stop();
  expect(text).toContain('voice: unavailable');
});
