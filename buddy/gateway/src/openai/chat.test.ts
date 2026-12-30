import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { chat } from './chat.ts';

function answer(t: TestContext, status: number, body: unknown) {
  return t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body), { status }));
}
const good = { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 4 } } };

test('asks the small model once, storing nothing', async (t) => {
  const fetched = answer(t, 200, good);
  assert.deepEqual(await chat('sk-secret', { system: 's', user: 'u', safetyId: 'hashed' }), { text: 'ok', usage: { input: 9, cached: 4, output: 2 } });
  const [url, init] = fetched.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, 'https://api.openai.com/v1/chat/completions');
  assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer sk-secret');
  assert.deepEqual(JSON.parse(String(init.body)), {
    model: 'gpt-5.4-mini', store: false, safety_identifier: 'hashed',
    messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
  });
});

test('a schema fixes the shape of the answer', async (t) => {
  const fetched = answer(t, 200, good);
  await chat('k', { system: 's', user: 'u', schema: { type: 'object' } });
  const body = JSON.parse(String((fetched.mock.calls[0].arguments as unknown as [string, RequestInit])[1].body));
  assert.deepEqual(body.response_format, { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: { type: 'object' } } });
});

test('a refusal says its status and nothing of what was asked', async (t) => {
  answer(t, 400, { error: { message: 'your text "my secret" is bad' } });
  await assert.rejects(chat('k', { system: 's', user: 'my secret' }), (e: Error) => /400/.test(e.message) && !e.message.includes('secret'));
});

test('an answer cut short or empty is no answer', async (t) => {
  answer(t, 200, { ...good, choices: [{ message: { content: 'half' }, finish_reason: 'length' }] });
  await assert.rejects(chat('k', { system: 's', user: 'u' }));
});

test('an answer that is not JSON is not quoted', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('my secret'));
  await assert.rejects(chat('k', { system: 's', user: 'u' }), (e: Error) => !e.message.includes('secret'));
});
