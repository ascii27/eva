import assert from 'node:assert/strict';
import { test } from 'node:test';
import { costOf } from './prices.ts';

test('cached input is part of the input, at its own price', () => {
  const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 1e-9, `${got}`);
  near(costOf('gpt-realtime-2.1-mini', { input: 1e6, cached: 0, output: 0 }), 0.6);
  near(costOf('gpt-realtime-2.1-mini', { input: 1e6, cached: 1e6, output: 1e6 }), 0.06 + 2.4);
  near(costOf('gpt-5.4-mini', { input: 2e6, cached: 1e6, output: 1e6 }), 0.75 + 0.075 + 4.5);
});

test('an unknown model is not free', () => assert.throws(() => costOf('other', { input: 1, cached: 0, output: 0 })));
