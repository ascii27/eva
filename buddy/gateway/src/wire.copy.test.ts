import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url));

test('the app has the same messages, byte for byte', () => {
  assert.ok(read('./wire.ts').equals(read('../../app/src/gateway/wire.ts')), 'copy src/wire.ts over buddy/app/src/gateway/wire.ts');
});
