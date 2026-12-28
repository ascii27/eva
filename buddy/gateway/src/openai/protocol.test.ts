import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assistantText, decode, responseCreate, sessionUpdate, systemText, userText } from './protocol.ts';

const d = (o: unknown) => decode(JSON.stringify(o));

test('the session is text only, starts no reply by itself and leaves no trace at OpenAI', () => {
  const { session } = sessionUpdate('be kind') as unknown as { session: Record<string, unknown> };
  assert.deepEqual(session.output_modalities, ['text']);
  assert.deepEqual(session.audio, { input: { turn_detection: null } });
  assert.equal(session.instructions, 'be kind');
  assert.equal(session.tracing, null);
});

test('each kind of item has its own shape', () => {
  const item = (role: string, type: string) => ({ type: 'conversation.item.create', item: { type: 'message', role, content: [{ type, text: 'x' }] } });
  assert.deepEqual(userText('x'), item('user', 'input_text'));
  assert.deepEqual(systemText('x'), item('system', 'input_text'));
  assert.deepEqual(assistantText('x'), item('assistant', 'output_text'));
});

test('a reply is asked for by a name of ours, so an error about it is recognised', () => {
  assert.equal(responseCreate('reply-1').event_id, 'reply-1');
});

test('reads the events that matter', () => {
  assert.deepEqual(d({ type: 'session.updated' }), { kind: 'configured' });
  assert.deepEqual(d({ type: 'response.created', response: { id: 'r' } }), { kind: 'created' });
  assert.deepEqual(d({ type: 'response.output_text.delta', item_id: 'm', delta: 'hi' }), { kind: 'delta', message: 'm', text: 'hi' });
  assert.deepEqual(d({ type: 'response.done', response: { status: 'completed', usage: { input_tokens: 9, output_tokens: 2, input_token_details: { cached_tokens: 4 } } } }),
    { kind: 'done', status: 'completed', usage: { input: 9, cached: 4, output: 2 } });
  assert.deepEqual(d({ type: 'rate_limits.updated' }), { kind: 'other' });
  assert.equal(decode('nope'), null);
  assert.equal(decode('null'), null);
});

test('there is room for her hidden thinking: up to 1029 tokens seen, on the gravest things', () => {
  assert.equal((sessionUpdate('x').session as { max_output_tokens: number }).max_output_tokens, 1500);
  assert.equal((responseCreate('r').response as { max_output_tokens: number }).max_output_tokens, 1500);
});

test('a reply cut at its length counts as said; one stopped by the filter does not', () => {
  const done = (reason: string) => d({ type: 'response.done', response: { status: 'incomplete', status_details: { reason } } });
  assert.deepEqual(done('max_output_tokens'), { kind: 'done', status: 'completed', usage: null });
  assert.deepEqual(done('content_filter'), { kind: 'done', status: 'failed', usage: null });
});

test('an error keeps its code and never its message', () => {
  const got = d({ type: 'error', error: { type: 'invalid_request_error', code: 'bad_item', message: 'the text "my secret" is bad', event_id: 'reply-1' } });
  assert.deepEqual(got, { kind: 'error', code: 'bad_item', about: 'reply-1' });
  assert.deepEqual(d({ type: 'error', error: { type: 'server_error', code: null } }), { kind: 'error', code: 'server_error', about: null });
  assert.deepEqual(d({ type: 'error', error: { code: 'my secret words' } }), { kind: 'error', code: 'unknown', about: null });
});
