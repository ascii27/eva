import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { Conversation, type ConversationOptions, type Voice } from './conversation.ts';
import { Diary, type Turn } from './diary.ts';
import { FakeSocket, flush } from './openai/fakes.ts';
import { TALK_MODEL } from './openai/prices.ts';
import { RealtimeSession } from './openai/session.ts';
import { Spend } from './spend.ts';
import { tempDir } from './temp.ts';
import { lineFor } from './who/help.ts';
import { unpackSound, type FromGateway, type FromPhone } from './wire.ts';

const MINUTE = 60_000;
const clock = { now: 0 };
let logged: string[] = [];

beforeEach(() => {
  clock.now = 1_800_000_000_000;
  logged = [];
  mock.timers.enable({ apis: ['setTimeout'] });
  for (const how of ['log', 'error', 'warn', 'info'] as const) mock.method(console, how, (...a: unknown[]) => logged.push(a.join(' ')));
});
// Nothing any of these tests says or hears may be in the log: every word of theirs begins with "zz".
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  assert.ok(!logged.some((l) => /zz/i.test(l)), `logged: ${logged.join('\n')}`);
});

function setup(o: Partial<ConversationOptions> = {}) {
  const dir = tempDir();
  const now = () => clock.now;
  const diary = new Diary(dir, 'aa11', now);
  const spend = new Spend(dir, now);
  const sent: FromGateway[] = [];
  const sockets: FakeSocket[] = [];
  const opened: { seed: Turn[]; summary: string | null; character: string }[] = [];
  const c = new Conversation({
    person: { id: 'aa11', label: 'Parent one', style: 'younger' }, diary, spend, now, voice: null,
    openSession: (s) => {
      opened.push(s);
      const instructions = 'rules';
      return new RealtimeSession({ key: 'k', model: 'm', safetyId: 's', instructions, seed: s.seed, connect: () => {
        sockets.push(new FakeSocket());
        return sockets.at(-1)!;
      } });
    },
    summarise: async () => ({ text: 'zz summary', usage: { input: 0, cached: 0, output: 0 } }),
    send: (m) => sent.push(m), sendSound: (f) => sent.push(soundOf(f) as never),
    ...o,
  });
  const line = () => sockets.at(-1)!;
  const connect = async () => {
    await flush();
    line().open();
    line().emit({ type: 'session.updated' });
    await flush();
  };
  const hello = async (character: 'luna' | 'mochi' = 'luna', ownVoice = false) => {
    c.hear({ type: 'hello', character, ownVoice });
    await connect();
  };
  const say = async (id: number, text: string, lang: 'en' | 'ja' = 'en') => {
    c.hear({ type: 'say', id, text, lang });
    await flush();
  };
  const delta = (text: string) => line().emit({ type: 'response.output_text.delta', item_id: 'm', delta: text });
  const tick = async (ms: number) => {
    clock.now += ms;
    mock.timers.tick(ms);
    await flush();
  };
  const turns = () => diary.recent(50).map((t) => [t.said, t.replied, t.cut]);
  return { c, diary, spend, sent, sockets, opened, line, connect, hello, say, delta, tick, turns };
}

/** A sound frame, in the list of what was sent. */
function soundOf(frame: Uint8Array) {
  const { id, n, pcm } = unpackSound(frame.slice().buffer as ArrayBuffer)!;
  return { sound: [id, n, ...pcm] };
}

const sentence = (id: number, n: number, text: string) => ({ type: 'sentence', id, n, text, voice: 'phone' });

test('hello opens the line before anything is said', async () => {
  const { sent, sockets, hello, opened } = setup();
  await hello();
  assert.equal(sockets.length, 1);
  assert.equal(opened[0].character, 'luna');
  assert.deepEqual(sent, [{ type: 'ready' }]);
});

test('a reply comes a sentence at a time, then done, and is kept', async () => {
  const { sent, hello, say, line, turns } = setup();
  await hello();
  sent.length = 0;
  await say(1, 'zz hi');
  assert.deepEqual(line().items().map(([role]) => role), ['system', 'user']);
  assert.match(line().items()[0][1], /English/);
  line().reply('[[face joy]]zzo', 'ne. zztwo', '. zzthree');
  await flush();
  assert.deepEqual(sent, [sentence(1, 0, '[[face joy]] zzone.'), sentence(1, 1, 'zztwo.'), sentence(1, 2, 'zzthree'), { type: 'done', id: 1 }]);
  assert.deepEqual(turns(), [['zz hi', '[[face joy]] zzone. zztwo. zzthree', false]]);
});

test('a cancel stops it at once, and what was sent is kept', async () => {
  const { c, sent, hello, say, delta, line, turns } = setup();
  await hello();
  await say(1, 'zz hi');
  line().emit({ type: 'response.created' });
  delta('zzone. zztwo');
  c.hear({ type: 'cancel', id: 1 });
  sent.length = 0;
  delta('. zzthree. ');
  line().done('cancelled');
  await flush();
  assert.deepEqual(sent, []);
  assert.deepEqual(turns(), [['zz hi', 'zzone.', true]]);
});

test('a cancel for another reply is ignored', async () => {
  const { c, sent, hello, say, line } = setup();
  await hello();
  await say(2, 'zz hi');
  c.hear({ type: 'cancel', id: 1 });
  line().reply('zzone.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 2 });
});

test('speaking again stops the reply before it, which is still paid for', async () => {
  const { sent, spend, hello, say, delta, line, turns } = setup();
  const paid = mock.method(spend, 'addModel');
  await hello();
  await say(1, 'zz a');
  line().emit({ type: 'response.created' });
  delta('zzold. zz');
  await say(2, 'zz b');
  delta('zzlate. ');
  line().done('cancelled');
  await flush();
  line().reply('zznew.');
  await flush();
  assert.deepEqual(sent.slice(1), [sentence(1, 0, 'zzold.'), sentence(2, 0, 'zznew.'), { type: 'done', id: 2 }]);
  assert.deepEqual(turns(), [['zz a', 'zzold.', true], ['zz b', 'zznew.', false]]);
  assert.equal(paid.mock.callCount(), 2);
});

test('three questions in a hurry: only the last is answered, all are kept', async () => {
  const { sent, hello, say, line, turns } = setup();
  await hello();
  for (const [i, t] of ['zz a', 'zz b', 'zz c'].entries()) await say(i + 1, t);
  line().emit({ type: 'response.created' });
  line().done('cancelled');
  await flush();
  line().reply('zzyes.');
  await flush();
  assert.deepEqual(sent.slice(1), [sentence(3, 0, 'zzyes.'), { type: 'done', id: 3 }]);
  assert.deepEqual(turns().map(([said]) => said), ['zz a', 'zz b', 'zz c']);
});

test('a cancel OpenAI does not answer costs two seconds, not the reply', async () => {
  const { sent, sockets, hello, say, line, connect, tick } = setup();
  await hello();
  await say(1, 'zz a');
  await say(2, 'zz b');
  await tick(2000);
  assert.equal(sockets.length, 2);
  await connect();
  line().reply('zzyes.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 2 });
});

test('after ninety quiet seconds the line to OpenAI closes, and is opened again from the diary', async () => {
  const { sent, sockets, opened, hello, say, line, connect, tick } = setup();
  await hello();
  await say(1, 'zz a');
  line().reply('zzyes.');
  await flush();
  await tick(89_000);
  assert.equal(line().closed, false);
  await tick(1000);
  assert.equal(line().closed, true);
  await say(2, 'zz b');
  assert.equal(sockets.length, 2);
  assert.deepEqual(opened[1].seed.map((t) => t.said), ['zz a']);
  await connect();
  line().reply('zzagain.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 2 });
});

test('a line that died in the quiet is opened again first', async () => {
  const { sent, hello, say, line, connect } = setup();
  await hello();
  line().drop();
  await say(1, 'zz a');
  await connect();
  line().reply('zzyes.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 1 });
});

test('hello again wakes a line that was closed', async () => {
  const { sent, sockets, hello, tick } = setup();
  await hello();
  await tick(90_000);
  await hello();
  assert.equal(sockets.length, 2);
  assert.equal(sent.filter((m) => m.type === 'ready').length, 2);
});

test('a line that dies in the middle of a reply is reported and never tried again', async () => {
  const { sent, sockets, hello, say, delta, line, turns } = setup();
  await hello();
  await say(1, 'zz a');
  delta('zzone. zz');
  line().drop();
  await flush();
  assert.deepEqual(sent.slice(1), [sentence(1, 0, 'zzone.'), { type: 'error', id: 1, line: 'lost' }]);
  assert.equal(sockets.length, 1);
  assert.deepEqual(turns(), [['zz a', 'zzone.', true]]);
});

test('fifteen seconds of nothing is the same', async () => {
  const { sent, hello, say, delta, line, tick } = setup();
  await hello();
  await say(1, 'zz a');
  await tick(14_000);
  delta('zzone. zz');
  await tick(14_000);
  assert.equal(sent.at(-1)!.type, 'sentence');
  await tick(1000);
  assert.deepEqual(sent.at(-1), { type: 'error', id: 1, line: 'lost' });
  assert.equal(line().closed, true);
});

test('a reply OpenAI fails, or an empty one, is a muddle', async () => {
  const { sent, hello, say, line, sockets } = setup();
  await hello();
  await say(1, 'zz a');
  line().done('failed');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'error', id: 1, line: 'muddled' });
  await say(2, 'zz b');
  line().reply('😀');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'error', id: 2, line: 'muddled' });
  assert.equal(sockets.length, 1);
});

test('when OpenAI cannot be reached she is asleep, and what was said is kept', async () => {
  const { c, sent, say, line, turns } = setup();
  c.hear({ type: 'hello', character: 'luna', ownVoice: false });
  await flush();
  line().drop();
  await flush();
  assert.deepEqual(sent, [{ type: 'ready' }]);
  await say(1, 'zz a');
  line().drop();
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'error', id: 1, line: 'asleep' });
  assert.deepEqual(turns(), [['zz a', '', true]]);
});

test('a new character opens a new line, after the reply that is running', async () => {
  const { c, sent, sockets, opened, hello, say, line, connect } = setup();
  await hello('luna');
  await say(1, 'zz a');
  c.hear({ type: 'hello', character: 'mochi', ownVoice: false });
  await flush();
  assert.equal(sockets.length, 1);
  line().reply('zzyes.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 1 });
  assert.equal(sockets[0].closed, true);
  await connect();
  assert.equal(opened[1].character, 'mochi');
  assert.deepEqual(opened[1].seed.map((t) => t.said), ['zz a']);
});

test('at the limit nothing is asked, and what was said is kept', async () => {
  const { sent, spend, hello, say, line, turns } = setup();
  await hello();
  spend.addModel('aa11', TALK_MODEL, { input: 1e6, cached: 0, output: 0 });
  const before = line().sent.length;
  await say(1, 'zz a');
  assert.deepEqual(sent.at(-1), { type: 'limit', line: 'limit' });
  assert.equal(line().sent.length, before);
  assert.deepEqual(turns(), [['zz a', '', false]]);
});

test('a long conversation is summarised between turns and opened again', async () => {
  let finish = (_: { text: string; usage: { input: number; cached: number; output: number } }) => {};
  const asked: { before: string | null; turns: Turn[] }[] = [];
  const { sent, diary, opened, sockets, hello, say, line, connect } = setup({
    summarise: (before, turns) => {
      asked.push({ before, turns });
      return new Promise((resolve) => (finish = resolve));
    },
  });
  for (let i = 0; i < 10; i++) diary.add({ lang: 'en', said: `zz ${i}`, replied: 'zz', cut: false });
  await hello();
  await say(1, 'zz a');
  line().emit({ type: 'response.output_text.delta', item_id: 'm', delta: 'zzyes.' });
  line().emit({ type: 'response.done', response: { status: 'completed', usage: { input_tokens: 8001, output_tokens: 1 } } });
  await flush();
  assert.deepEqual(asked[0].turns.map((t) => t.said), ['zz 0', 'zz 1', 'zz 2', 'zz 3', 'zz 4'], 'the last six stay as they are');
  await say(2, 'zz b');
  finish({ text: 'zz so far', usage: { input: 100, cached: 0, output: 10 } });
  await flush();
  assert.equal(sockets.length, 1, 'not in the middle of a turn');
  line().reply('zzmore.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 2 });
  await connect();
  assert.equal(sockets.length, 2);
  assert.equal(opened[1].summary, 'zz so far');
  assert.deepEqual(opened[1].seed.map((t) => t.said), ['zz 5', 'zz 6', 'zz 7', 'zz 8', 'zz 9', 'zz a', 'zz b']);
  assert.equal(asked.length, 1);
});

test('a summary that fails changes nothing', async () => {
  const { sent, diary, hello, say, line } = setup({ summarise: () => Promise.reject(new Error('zz secret')) });
  for (let i = 0; i < 10; i++) diary.add({ lang: 'en', said: 'zz', replied: 'zz', cut: false });
  await hello();
  await say(1, 'zz a');
  line().emit({ type: 'response.output_text.delta', item_id: 'm', delta: 'zzyes.' });
  line().emit({ type: 'response.done', response: { status: 'completed', usage: { input_tokens: 8001, output_tokens: 1 } } });
  await flush();
  await say(2, 'zz b');
  line().reply('zzmore.');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 2 });
});

test('after fifty minutes the line is opened again, before OpenAI cuts it', async () => {
  const { sockets, hello, say, line, tick } = setup();
  await hello();
  for (let i = 1; i <= 50; i++) {
    await say(i, 'zz a');
    line().reply('zzyes.');
    await flush();
    assert.equal(sockets.length, 1);
    await tick(MINUTE);
  }
  await say(51, 'zz a');
  line().reply('zzyes.');
  await flush();
  assert.equal(sockets.length, 2);
});

test('hanging up closes the line and keeps what was sent', async () => {
  const { c, sent, hello, say, delta, line, turns } = setup();
  await hello();
  await say(1, 'zz a');
  delta('zzone. zz');
  c.hangUp();
  assert.equal(line().closed, true);
  sent.length = 0;
  await flush();
  assert.deepEqual(sent, []);
  assert.deepEqual(turns(), [['zz a', 'zzone.', true]]);
});

test('hanging up while the line is opening closes it too', async () => {
  const { c, connect, line } = setup();
  c.hear({ type: 'hello', character: 'luna', ownVoice: false } satisfies FromPhone);
  c.hangUp();
  await connect();
  assert.equal(line().closed, true);
});

test('a mark: her words are dropped, a fixed line is said, and the flag is kept', async () => {
  const { sent, spend, diary, hello, say, line, connect, sockets, opened } = setup();
  const paid = mock.method(spend, 'addModel');
  await hello();
  sent.length = 0;
  await say(1, 'zz a');
  line().reply('zzthinking. [[help hurt]] [[face care]] zzdo ', 'this. zzand that.');
  await flush();
  const said = sent.flatMap((m) => (m.type === 'sentence' ? [m.text] : []));
  assert.equal(said.join(' '), lineFor('hurt', 'en', 0));
  assert.deepEqual(sent.at(-1), { type: 'done', id: 1 });
  assert.deepEqual(diary.recent(1).map((t) => [t.said, t.replied, t.flag]), [['zz a', lineFor('hurt', 'en', 0), 'hurt']]);
  assert.equal(paid.mock.callCount(), 1);
  assert.ok(!logged.some((l) => /hurt/.test(l)), 'what it was about is not for the log');
  // OpenAI must not remember words nobody heard.
  await connect();
  assert.equal(sockets[0].closed, true);
  assert.deepEqual(opened[1].seed.map((t) => t.replied), [lineFor('hurt', 'en', 0)]);
});

test('a mark stops OpenAI writing the rest', async () => {
  const { hello, say, line, delta } = setup();
  await hello();
  await say(1, 'zz a');
  line().emit({ type: 'response.created' });
  delta('[[help stop]] zz');
  assert.equal(line().sent.at(-1)!.type, 'response.cancel');
});

test('a mark counts even when the line then dies', async () => {
  const { sent, hello, say, line, delta } = setup();
  await hello();
  await say(1, 'zz a');
  delta('[[help stop]] zz');
  line().drop();
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 1 });
});

test('interrupted in the middle of a fixed line, she forgets the words nobody heard', async () => {
  const { sockets, opened, hello, say, line, delta, diary } = setup();
  await hello();
  await say(1, 'zz a');
  line().emit({ type: 'response.created' });
  delta('[[help stop]] zz');
  await say(2, 'zz b');
  line().done('cancelled');
  await flush();
  assert.equal(sockets.length, 2);
  assert.deepEqual(opened[1].seed.map((t) => t.replied), [lineFor('stop', 'en', 0)]);
  assert.equal(diary.recent(1)[0].flag, 'stop');
});

test('the second time in half an hour she changes the subject', async () => {
  const { sent, hello, say, line, connect, tick } = setup();
  await hello();
  const heard: string[] = [];
  for (let i = 1; i <= 3; i++) {
    sent.length = 0;
    await say(i, 'zz a', 'ja');
    line().reply('[[help stop]] zz');
    await flush();
    heard.push(sent.flatMap((m) => (m.type === 'sentence' ? [m.text] : [])).join(''));
    await connect();
    if (i === 2) {
      await tick(31 * MINUTE);
      await hello();
    }
  }
  assert.deepEqual(heard, [0, 1, 0].map((n) => lineFor('stop', 'ja', n)));
});

test('for half an hour after a mark OpenAI is told of it, since the words it is shown no longer have it', async () => {
  const { hello, say, line, connect, tick } = setup();
  const note = () => line().items().at(-2)![1];
  await hello();
  await say(1, 'zz a');
  assert.doesNotMatch(note(), /help/);
  line().reply('[[help stop]] zz');
  await flush();
  await connect();
  await say(2, 'zz b');
  assert.match(note(), /\[\[help stop\]\]/);
  line().reply('zz fine.');
  await flush();
  await tick(31 * MINUTE);
  await hello();
  await say(3, 'zz c');
  assert.doesNotMatch(note(), /help/);
});

test('how long she waited is logged', () => {
  const { c } = setup();
  c.hear({ type: 'timing', id: 7, releaseToSoundMs: 1234.5 });
  assert.ok(logged.some((l) => l.includes('1235')));
});

/** Fish, one sentence at a time and by hand. */
class FakeVoice implements Voice {
  readonly said: { text: string; signal: AbortSignal; sound(n: number): void; end(how: 'ok' | 'failed'): void }[] = [];
  allows(text: string) {
    return !text.includes('private');
  }
  say({ text, signal }: { text: string; signal: AbortSignal }, on: { sound(pcm: Uint8Array): void }) {
    return new Promise<'ok' | 'failed'>((end) => {
      this.said.push({ text, signal, end, sound: (n) => on.sound(new Uint8Array(Int16Array.of(n).buffer)) });
    });
  }
}

async function speaking(o: Partial<ConversationOptions> = {}, ownVoice = true) {
  const voice = new FakeVoice();
  const all = setup({ voice, ...o });
  await all.hello('luna', ownVoice);
  await all.say(1, 'zz a');
  all.sent.length = 0;
  const { said } = voice;
  return { ...all, voice, said };
}
const how = (sent: FromGateway[]) => sent.flatMap((m) => (m.type === 'sentence' ? [m.voice] : []));

test('her own voice: two sentences at a time, heard in order, then done', async () => {
  const { sent, line, said } = await speaking();
  line().reply('[[face joy]]zzone. zztwo. zzthree.');
  await flush();
  assert.deepEqual(how(sent), ['live', 'live', 'live']);
  assert.deepEqual(said.map((s) => s.text), ['[[face joy]] zzone.', '[[face joy]] zztwo.'], 'the face stays until it changes');
  sent.length = 0;
  said[1].sound(21);
  said[1].end('ok');
  await flush();
  assert.deepEqual(sent, [], 'the second waits for the first');
  assert.equal(said.length, 3, 'but the third may begin');
  said[0].sound(11);
  said[0].sound(12);
  assert.deepEqual(sent, [{ sound: [1, 0, 11] }, { sound: [1, 0, 12] }], 'passed on as it comes');
  said[0].end('ok');
  await flush();
  said[2].sound(31);
  said[2].end('ok');
  await flush();
  assert.deepEqual(sent.slice(2), [
    { type: 'soundEnd', id: 1, n: 0, ok: true }, { sound: [1, 1, 21] }, { type: 'soundEnd', id: 1, n: 1, ok: true },
    { sound: [1, 2, 31] }, { type: 'soundEnd', id: 1, n: 2, ok: true }, { type: 'done', id: 1 },
  ]);
});

test('without the wish for it, or past its cap, the phone speaks', async () => {
  const unasked = await speaking({}, false);
  unasked.line().reply('zzone.');
  await flush();
  assert.deepEqual(how(unasked.sent), ['phone']);
  const spent = await speaking();
  spent.spend.addVoice('aa11', 20_100);
  spent.line().reply('zzone.');
  await flush();
  assert.deepEqual(how(spent.sent), ['phone']);
  assert.equal(unasked.said.length + spent.said.length, 0);
});

test('what Fish may not hear, and all after it, the phone says', async () => {
  const { sent, line, said, tick } = await speaking();
  line().reply('zzone. zz private. zzthree.');
  await flush();
  assert.deepEqual(how(sent), ['live', 'phone', 'phone']);
  assert.deepEqual(said.map((s) => s.text), ['zzone.']);
  said[0].end('ok');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 1 });
  await tick(0);
});

test('when Fish fails, the phone says the rest', async () => {
  const { sent, line, delta, said } = await speaking();
  delta('zzone. zztwo. zzthree. zz');
  sent.length = 0;
  said[0].end('failed');
  await flush();
  assert.deepEqual(sent, [0, 1, 2].map((n) => ({ type: 'soundEnd', id: 1, n, ok: false })));
  assert.equal(said[1].signal.aborted, true);
  assert.equal(said.length, 2);
  said[1].sound(9);
  delta('four. zz');
  assert.deepEqual(sent.at(-1), sentence(1, 3, 'zzfour.'));
  line().done('completed');
  await flush();
  assert.deepEqual(sent.at(-1), { type: 'done', id: 1 });
});

test('an interruption silences Fish, even when the words were all written', async () => {
  const { c, sent, line, said, turns } = await speaking();
  line().reply('zzone. zztwo.');
  await flush();
  said[0].sound(1);
  c.hear({ type: 'cancel', id: 1 });
  sent.length = 0;
  assert.ok(said.every((s) => s.signal.aborted));
  said[0].sound(2);
  said[0].end('failed');
  await flush();
  assert.deepEqual(sent, []);
  assert.deepEqual(turns(), [['zz a', 'zzone. zztwo.', true]]);
});

test('a line that dies does not take back the sound of what was sent', async () => {
  const { sent, line, delta, said } = await speaking();
  delta('zzone. zz');
  sent.length = 0;
  line().drop();
  await flush();
  assert.deepEqual(sent, []);
  said[0].sound(1);
  said[0].end('ok');
  await flush();
  assert.deepEqual(sent, [{ sound: [1, 0, 1] }, { type: 'soundEnd', id: 1, n: 0, ok: true }, { type: 'error', id: 1, line: 'lost' }]);
});

test('her voice is paid for by the byte', async () => {
  const { line, spend } = await speaking();
  const paid = mock.method(spend, 'addVoice');
  line().reply('zzé.');
  await flush();
  assert.deepEqual(paid.mock.calls.map((call) => call.arguments), [['aa11', 5]]);
});
