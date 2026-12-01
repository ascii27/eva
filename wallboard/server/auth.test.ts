import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { isCadence, isHermes } from './auth.ts';

const req = (authorization?: string) => ({ headers: authorization ? { authorization } : {} }) as IncomingMessage;

test('Cadence’s token opens only its own check, and no other token opens it (ASC-90)', () => {
  assert.equal(isCadence(req('Bearer cad-token'), 'cad-token'), true);
  assert.equal(isCadence(req('Bearer hermes-token'), 'cad-token'), false);
  assert.equal(isCadence(req('Bearer cad-token-and-more'), 'cad-token'), false);
  assert.equal(isCadence(req('cad-token'), 'cad-token'), false);
  assert.equal(isCadence(req(), 'cad-token'), false);
  assert.equal(isHermes(req('Bearer cad-token'), 'hermes-token'), false);
  // Unset: open, for local dev only (like the other two).
  assert.equal(isCadence(req(), undefined), true);
});
