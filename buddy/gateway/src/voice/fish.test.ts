import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { flush } from '../openai/fakes.ts';
import { FishVoice } from './fish.ts';

const clock = { now: 0 };
let logged: string[] = [];
beforeEach(() => {
  clock.now = 0;
  logged = [];
  mock.method(console, 'error', (l: string) => logged.push(l));
});
afterEach(() => mock.restoreAll());

type Ask = { url: string; init: RequestInit };

function setup(answer: (a: Ask) => Promise<Response>) {
  const asks: Ask[] = [];
  const voice = new FishVoice({
    key: 'fish-secret', voice: 'v1', privateWords: ['Plumbo'], now: () => clock.now,
    fetch: ((url: string, init: RequestInit) => {
      asks.push({ url, init });
      return answer({ url, init });
    }) as typeof fetch,
  });
  const say = async (text: string, signal = new AbortController().signal) => {
    const sound: number[][] = [];
    const how = await voice.say({ text, character: 'luna', signal }, { sound: (pcm) => sound.push([...pcm]) });
    return { how, sound };
  };
  return { voice, asks, say };
}

function streaming(...chunks: number[][]) {
  return new Response(new ReadableStream({
    start(c) {
      for (const chunk of chunks) c.enqueue(Uint8Array.from(chunk));
      c.close();
    },
  }));
}

test('asks for one sentence, with its feeling, and sends nothing else', async () => {
  const { asks, say } = setup(async () => streaming([1, 2]));
  await say('[[face joy]] You did it, [[face shy]] you know!');
  const { url, init } = asks[0];
  assert.equal(url, 'https://api.fish.audio/v1/tts');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.headers, { Authorization: 'Bearer fish-secret', 'Content-Type': 'application/json', model: 's3-pro' });
  assert.deepEqual(JSON.parse(String(init.body)), {
    text: '[delighted] You did it, [embarrassed][soft tone] you know!', reference_id: 'v1', format: 'pcm', sample_rate: 24000, latency: 'balanced',
  });
});

test('a sentence with no face has no mark, and unknown tokens are gone', async () => {
  const { asks, say } = setup(async () => streaming([1, 2]));
  await say('[[wave]] Hello.');
  assert.equal(JSON.parse(String(asks[0].init.body)).text, 'Hello.');
});

test('sound is passed on as it comes, in whole samples', async () => {
  const { say } = setup(async () => streaming([1, 2, 3], [4], [5], [6, 7, 8]));
  assert.deepEqual(await say('Hi.'), { how: 'ok', sound: [[1, 2], [3, 4], [5, 6, 7, 8]] });
});

test('any refusal is a failure, logged without the words or the answer', async () => {
  for (const status of [402, 429, 500]) {
    const { say } = setup(async () => new Response('bad words: secret', { status }));
    assert.equal((await say('A secret.')).how, 'failed');
    assert.match(logged.at(-1)!, new RegExp(String(status)));
  }
  const { say } = setup(async () => { throw new Error('secret'); });
  assert.equal((await say('A secret.')).how, 'failed');
  assert.ok(!logged.some((l) => l.includes('secret')));
});

test('no sound at all is a failure', async () => {
  const { say } = setup(async () => streaming());
  assert.equal((await say('Hi.')).how, 'failed');
});

for (const [what, answer] of [
  ['no answer', () => new Promise<Response>(() => {})],
  ['an answer with no sound', async () => new Response(new ReadableStream())],
] as const) {
  test(`${what} in 2.5 s is a failure, and the request is dropped`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { asks, say } = setup(answer);
    const said = say('Hi.');
    await flush();
    t.mock.timers.tick(2499);
    await flush();
    assert.equal(asks[0].init.signal!.aborted, false);
    t.mock.timers.tick(1);
    assert.equal((await said).how, 'failed');
    assert.equal(asks[0].init.signal!.aborted, true);
  });
}

test('sound that stops half way is a failure', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { say } = setup(async () => new Response(new ReadableStream({ start: (c) => c.enqueue(Uint8Array.of(1, 2)) })));
  const said = say('Hi.');
  await flush();
  t.mock.timers.tick(5000);
  assert.deepEqual(await said, { how: 'failed', sound: [[1, 2]] });
});

test('an interruption stops the download', async () => {
  let dropped = false;
  const { say, voice } = setup(async () => new Response(new ReadableStream({ start: (c) => c.enqueue(Uint8Array.of(1, 2)), cancel: () => void (dropped = true) })));
  for (let i = 0; i < 4; i++) {
    const stop = new AbortController();
    const said = say('Hi.', stop.signal);
    await flush();
    stop.abort();
    await said;
    assert.equal(dropped, true);
  }
  assert.equal(voice.allows('Hi.'), true, 'and is nobody\'s failure');
  assert.deepEqual(logged, []);
});

test('will not say what looks identifying', () => {
  const { voice } = setup(async () => streaming([1, 2]));
  assert.equal(voice.allows('Hello.'), true);
  assert.equal(voice.allows('Hello Plumbo.'), false);
});

test('rests for five minutes after three failures in a row', async () => {
  let status = 500;
  const { voice, say } = setup(async () => (status === 200 ? streaming([1, 2]) : new Response('', { status })));
  await say('a');
  await say('b');
  status = 200;
  await say('c');
  status = 500;
  await say('d');
  await say('e');
  assert.equal(voice.allows('Hi.'), true);
  await say('f');
  assert.equal(voice.allows('Hi.'), false);
  clock.now += 5 * 60_000;
  assert.equal(voice.allows('Hi.'), true);
  await say('g');
  assert.equal(voice.allows('Hi.'), true, 'and starts counting again');
});
