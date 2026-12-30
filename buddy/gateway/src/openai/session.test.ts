import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import type { Turn } from '../diary.ts';
import { RealtimeSession, type SessionOptions } from './session.ts';
import { FakeSocket, flush } from './fakes.ts';

const turn = (id: number, said: string, replied: string): Turn => ({ id, at: 0, lang: 'en', said, replied, cut: false, flag: null });

let sockets: FakeSocket[];
let log: string[];
let dialled: { url: string; headers: Record<string, string> }[];
beforeEach(() => {
  sockets = [];
  log = [];
  dialled = [];
});

function session(o: Partial<SessionOptions> = {}) {
  return new RealtimeSession({
    key: 'sk-secret', model: 'the-model', safetyId: 'hashed', instructions: 'be kind', seed: [], log: (l) => log.push(l),
    connect: (url, headers) => {
      dialled.push({ url, headers });
      sockets.push(new FakeSocket());
      return sockets.at(-1)!;
    },
    ...o,
  });
}

async function opened(o: Partial<SessionOptions> = {}) {
  const s = session(o);
  const ready = s.open();
  const socket = sockets.at(-1)!;
  socket.open();
  socket.emit({ type: 'session.updated' });
  await ready;
  return { s, socket };
}

test('dials the model with the key and the scrambled id', async () => {
  await opened();
  assert.equal(dialled[0].url, 'wss://api.openai.com/v1/realtime?model=the-model');
  assert.deepEqual(dialled[0].headers, { Authorization: 'Bearer sk-secret', 'OpenAI-Safety-Identifier': 'hashed' });
});

test('the rules go first, then what was said before, oldest first', async () => {
  const { socket } = await opened({ seed: [turn(1, 'a', 'b'), turn(2, 'c', ''), turn(3, 'd', 'e')] });
  assert.equal(socket.sent[0].type, 'session.update');
  assert.deepEqual(socket.items(), [['user', 'a'], ['assistant', 'b'], ['user', 'c'], ['user', 'd'], ['assistant', 'e']]);
});

test('is alive only once it is ready', async () => {
  const s = session();
  assert.equal(s.alive, false);
  const ready = s.open();
  sockets[0].open();
  assert.equal(s.alive, false);
  sockets[0].emit({ type: 'session.updated' });
  await ready;
  assert.equal(s.alive, true);
  s.close();
  assert.equal(s.alive, false);
  assert.equal(sockets[0].closed, true);
});

test('opening fails after ten seconds, or when the line drops', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = session().open();
  t.mock.timers.tick(10_000);
  await assert.rejects(slow);
  assert.equal(sockets[0].closed, true);
  const dropped = session().open();
  sockets[1].drop();
  await assert.rejects(dropped);
});

test('opening fails when the rules are refused', async () => {
  const ready = session().open();
  sockets[0].open();
  sockets[0].emit({ type: 'error', error: { code: 'invalid_model', message: 'x' } });
  await assert.rejects(ready);
});

test('a reply comes a piece at a time, and is counted', async () => {
  const { s, socket } = await opened();
  const got: string[] = [];
  const reply = s.ask('hello', 'speak English', { text: (d) => got.push(d) });
  await flush();
  assert.deepEqual(socket.items(), [['system', 'speak English'], ['user', 'hello']]);
  assert.equal(socket.sent.at(-1)!.type, 'response.create');
  socket.reply('Hi', ' there');
  assert.deepEqual(await reply, { status: 'completed', usage: { input: 10, cached: 5, output: 2 } });
  assert.deepEqual(got, ['Hi', ' there']);
});

test('an answer in two messages has a break between them', async () => {
  const { s, socket } = await opened();
  let got = '';
  const reply = s.ask('a', '', { text: (d) => (got += d) });
  await flush();
  for (const [item_id, delta] of [['m1', 'What fun!'], ['m2', 'Sure'], ['m2', '. A cloud.']]) socket.emit({ type: 'response.output_text.delta', item_id, delta });
  socket.done('completed');
  await reply;
  assert.equal(got, 'What fun!\nSure. A cloud.');
});

test('refuses a second question while one is being answered', async () => {
  const { s, socket } = await opened();
  const first = s.ask('a', '', { text: () => {} });
  await assert.rejects(s.ask('b', '', { text: () => {} }));
  await flush();
  socket.reply('ok');
  assert.equal((await first).status, 'completed');
});

test('after a cancel nothing more is heard, and the next question waits for the end of the old reply', async () => {
  const { s, socket } = await opened();
  const got: string[] = [];
  const first = s.ask('a', '', { text: (d) => got.push(d) });
  await flush();
  socket.emit({ type: 'response.created' });
  socket.emit({ type: 'response.output_text.delta', delta: 'one' });
  const cancelled = s.cancel();
  assert.equal(socket.sent.at(-1)!.type, 'response.cancel');
  socket.emit({ type: 'response.output_text.delta', delta: 'two' });
  const second = s.ask('b', '', { text: (d) => got.push(d) });
  await flush();
  assert.ok(!socket.items().some(([, text]) => text === 'b'), 'not asked yet');
  socket.done('cancelled');
  await cancelled;
  assert.equal((await first).status, 'cancelled');
  await flush();
  assert.deepEqual(socket.items().at(-1), ['user', 'b']);
  socket.reply('three');
  assert.equal((await second).status, 'completed');
  assert.deepEqual(got, ['one', 'three']);
});

test('a reply that has not begun is cancelled when it does', async () => {
  const { s, socket } = await opened();
  const first = s.ask('a', '', { text: () => {} });
  await flush();
  void s.cancel();
  assert.equal(socket.sent.at(-1)!.type, 'response.create');
  socket.emit({ type: 'response.created' });
  assert.equal(socket.sent.at(-1)!.type, 'response.cancel');
  socket.done('cancelled');
  assert.equal((await first).status, 'cancelled');
});

test('a cancel nobody answers closes the line after two seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { s, socket } = await opened();
  const first = s.ask('a', '', { text: () => {} });
  await flush();
  const cancelled = s.cancel();
  t.mock.timers.tick(2000);
  await cancelled;
  assert.equal((await first).status, 'cancelled');
  assert.equal(s.alive, false);
  assert.equal(socket.closed, true);
});

test('a cancel with nothing running does nothing', async () => {
  const { s, socket } = await opened();
  const before = socket.sent.length;
  await s.cancel();
  assert.equal(socket.sent.length, before);
});

test('a line that drops in the middle fails the reply instead of hanging', async () => {
  const { s, socket } = await opened();
  const reply = s.ask('a', '', { text: () => {} });
  await flush();
  socket.emit({ type: 'response.output_text.delta', delta: 'one' });
  socket.drop();
  assert.deepEqual(await reply, { status: 'failed', usage: null });
  assert.equal(s.alive, false);
  await assert.rejects(s.ask('b', '', { text: () => {} }));
});

test('a reply that failed leaves the line open', async () => {
  const { s, socket } = await opened();
  const reply = s.ask('a', '', { text: () => {} });
  await flush();
  socket.done('failed');
  assert.equal((await reply).status, 'failed');
  assert.equal(s.alive, true);
});

test('a refused request fails the reply; any other error does not', async () => {
  const { s, socket } = await opened();
  const reply = s.ask('a', '', { text: () => {} });
  await flush();
  socket.emit({ type: 'error', error: { code: 'something_else', event_id: 'other' } });
  socket.emit({ type: 'error', error: { code: 'rate_limit', message: 'about: a', event_id: socket.sent.at(-1)!.event_id } });
  assert.equal((await reply).status, 'failed');
});

test('ninety seconds of nothing fails the reply and closes the line', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { s, socket } = await opened();
  const reply = s.ask('a', '', { text: () => {} });
  await flush();
  t.mock.timers.tick(89_000);
  socket.emit({ type: 'response.created' });
  t.mock.timers.tick(89_000);
  assert.equal(s.alive, true);
  t.mock.timers.tick(1000);
  assert.equal((await reply).status, 'failed');
  assert.equal(s.alive, false);
});

test('an error is logged by its code only', async () => {
  const { socket } = await opened();
  const noise = mock.method(console, 'error', () => {});
  socket.emit({ type: 'error', error: { code: 'bad_item', message: 'my secret words' } });
  noise.mock.restore();
  assert.equal(noise.mock.callCount(), 0);
  assert.equal(log.length, 1);
  assert.match(log[0], /bad_item/);
  assert.ok(!log[0].includes('secret'));
});
