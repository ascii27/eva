import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACES } from '../who/faces.ts';
import { CUES, cueFor } from './cues.ts';

test('every face has a feeling', () => {
  assert.deepEqual(Object.keys(CUES).sort(), [...FACES].sort());
  assert.equal(cueFor('joy'), '[delighted]');
  for (const none of [null, 'evil', 'toString']) assert.equal(cueFor(none), '');
});
