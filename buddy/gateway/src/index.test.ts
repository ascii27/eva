import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { startServer } from './index.ts';
import type { WebSocketLike } from './openai/session.ts';
import { People } from './people.ts';
import { tempDir } from './temp.ts';
import type { FromGateway, FromPhone } from './wire.ts';

const clock = { now: Date.now() };
const config = { port: 0, dataDir: tempDir(), openaiKey: 'k', fishKey: null, fishVoice: null, liveVoice: false, idSalt: 's', privateWords: [] };
/** OpenAI, as far as this server can tell: answers every question with its own words back. */
const openai = new WebSocketServer({ port: 0, host: '127.0.0.1' });
const heard: { headers: Record<string, unknown>; items: string[] }[] = [];
openai.on('connection', (socket, req) => {
  const call = { headers: req.headers, items: [] as string[] };
  heard.push(call);
  const emit = (e: object) => socket.send(JSON.stringify(e));
  socket.on('message', (raw) => {
    const e = JSON.parse(String(raw));
    if (e.type === 'session.update') emit({ type: 'session.updated' });
    if (e.item) call.items.push(e.item.content[0].text);
    if (e.type !== 'response.create') return;
    emit({ type: 'response.created', response: {} });
    emit({ type: 'response.output_text.delta', item_id: 'm', delta: `You said ${call.items.at(-1)}.` });
    emit({ type: 'response.done', response: { status: 'completed' } });
  });
});

let server: Awaited<ReturnType<typeof startServer>>;
let base = '';
before(async () => {
  server = await startServer(config, {
    now: () => clock.now,
    connect: (_, headers) => new WebSocket(`ws://127.0.0.1:${(openai.address() as AddressInfo).port}`, { headers }) as unknown as WebSocketLike,
    pingMs: 50,
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  openai.close();
});

test('listens on this machine only', () => assert.equal((server.address() as AddressInfo).address, '127.0.0.1'));

test('says it is well, and when it started', async () => {
  const res = await fetch(`${base}/buddy/healthz`);
  const body = await res.json() as { ok: boolean; build: string };
  assert.equal(body.ok, true);
  assert.ok(Math.abs(Date.now() - Number(body.build)) < 60_000);
});

test('anything else is an empty 404', async () => {
  for (const path of ['/', '/healthz', '/buddy/', '/buddy/healthz/x']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), '', path);
  }
});

const join = (body: string, address = '192.0.2.1') =>
  fetch(`${base}/buddy/join`, { method: 'POST', body, headers: { 'X-Forwarded-For': `203.0.113.9, ${address}` } });

test('a phone joins with a code', async () => {
  const people = new People(config.dataDir, () => clock.now);
  const res = await join(JSON.stringify({ code: people.invite('Parent one').code }));
  assert.equal(res.status, 200);
  const { token } = await res.json() as { token: string };
  assert.equal(people.personOf(token)?.label, 'Parent one');
});

test('a wrong code is refused, and guessing is stopped for a minute', async () => {
  const people = new People(config.dataDir, () => clock.now);
  for (const body of ['{"code":"WRONGONE"}', '{', '{"code":7}', 'null', `{"code":"${'A'.repeat(5000)}"}`]) {
    assert.equal((await join(body, '192.0.2.2')).status, 403);
  }
  const right = () => JSON.stringify({ code: people.invite('Parent two').code });
  assert.equal((await join(right(), '192.0.2.2')).status, 429);
  assert.equal((await join(right(), '192.0.2.3')).status, 200);
  clock.now += 60_001;
  assert.equal((await join(right(), '192.0.2.2')).status, 200);
});

const tokenFor = (label: string) => {
  const people = new People(config.dataDir, () => clock.now);
  return people.join(people.invite(label).code)!.token;
};

class Phone {
  readonly got: FromGateway[] = [];
  readonly socket: WebSocket;
  constructor(token: string, o = {}) {
    this.socket = new WebSocket(`${base.replace('http', 'ws')}/buddy/talk`, { headers: { Authorization: `Bearer ${token}` }, ...o });
    this.socket.on('message', (raw, binary) => {
      if (!binary) this.got.push(JSON.parse(String(raw)));
    });
  }
  send(m: FromPhone) {
    this.socket.send(JSON.stringify(m));
  }
  async until(type: FromGateway['type']): Promise<FromGateway> {
    for (;;) {
      const m = this.got.find((g) => g.type === type);
      if (m) return m;
      await once(this.socket, 'message');
    }
  }
}

async function talk(token: string, text: string) {
  const phone = new Phone(token);
  await once(phone.socket, 'open');
  phone.send({ type: 'hello', character: 'luna', ownVoice: false });
  await phone.until('ready');
  phone.send({ type: 'say', id: 1, text, lang: 'en' });
  await phone.until('done');
  return phone;
}

test('two people talk, and neither is ever told what the other said', async () => {
  const [a, b] = [tokenFor('Parent a'), tokenFor('Parent b')];
  const first = await talk(a, 'apples');
  assert.deepEqual(first.got[1], { type: 'sentence', id: 1, n: 0, text: 'You said apples.', voice: 'phone' });
  first.socket.close();
  (await talk(b, 'pears')).socket.close();
  (await talk(a, 'plums')).socket.close();
  const [one, two, three] = heard.slice(-3);
  assert.ok(!two.items.some((t) => t.includes('apples')));
  assert.ok(three.items.some((t) => t.includes('apples')), 'her own turns are there');
  assert.ok(!three.items.some((t) => t.includes('pears')));
  assert.equal(one.headers['openai-safety-identifier'], three.headers['openai-safety-identifier']);
  assert.notEqual(one.headers['openai-safety-identifier'], two.headers['openai-safety-identifier']);
  assert.match(String(one.headers['openai-safety-identifier']), /^[0-9a-f]{64}$/);
});

test('without a good token the door stays shut', async () => {
  for (const token of ['', 'nonsense']) {
    const [, res] = await once(new Phone(token).socket.on('error', () => {}), 'unexpected-response');
    assert.equal(res.statusCode, 401);
  }
  const elsewhere = new WebSocket(`${base.replace('http', 'ws')}/buddy/other`, { headers: { Authorization: `Bearer ${tokenFor('Parent a')}` } });
  const [, res] = await once(elsewhere.on('error', () => {}), 'unexpected-response');
  assert.equal(res.statusCode, 404);
});

test('a phone that connects again replaces itself', async () => {
  const token = tokenFor('Parent a');
  const first = new Phone(token);
  await once(first.socket, 'open');
  const second = new Phone(token);
  await Promise.all([once(second.socket, 'open'), once(first.socket, 'close')]);
  second.send({ type: 'hello', character: 'luna', ownVoice: false });
  await second.until('ready');
  second.socket.close();
});

test('a phone that no longer answers is let go', async () => {
  const phone = new Phone(tokenFor('Parent a'), { autoPong: false });
  await once(phone.socket, 'close');
});

test('a phone that answers stays, until it is revoked', async () => {
  const phone = new Phone(tokenFor('Parent c'));
  await once(phone.socket, 'open');
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(phone.socket.readyState, WebSocket.OPEN);
  new People(config.dataDir).revoke('Parent c');
  await once(phone.socket, 'close');
});

test('a message far too long closes the line; one that makes no sense is ignored', async () => {
  const phone = new Phone(tokenFor('Parent a'));
  await once(phone.socket, 'open');
  phone.socket.send('nonsense');
  phone.socket.send(Buffer.from([1, 2, 3]));
  phone.send({ type: 'hello', character: 'luna', ownVoice: false });
  await phone.until('ready');
  phone.socket.send('x'.repeat(16 * 1024 + 1));
  await once(phone.socket, 'close');
});
