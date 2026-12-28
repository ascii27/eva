import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FACES } from './faces.ts';

test('she has the faces the app can draw', () => {
  const pose = readFileSync(new URL('../../../app/src/character/pose.ts', import.meta.url), 'utf8');
  const names = /export type FaceName =([^;]+);/.exec(pose)![1].match(/\w+/g);
  assert.deepEqual([...FACES].sort(), names!.sort());
});
