import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { AppState } from 'react-native';
import { Link, type LinkState, type PhoneSocket } from '../link';
import { packSound, type FromGateway } from '../wire';

class Fake implements PhoneSocket {
  static all: Fake[] = [];
  sent: string[] = [];
  closed = false;
  binaryType = '';
  onopen: PhoneSocket['onopen'] = null;
  onmessage: PhoneSocket['onmessage'] = null;
  onclose: PhoneSocket['onclose'] = null;
  constructor(readonly url: string, readonly headers: Record<string, string>) {
    Fake.all.push(this);
  }
  send(m: string) {
    this.sent.push(m);
  }
  close() {
    this.closed = true;
  }
  says(m: FromGateway) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  ready() {
    this.onopen?.();
    this.says({ type: 'ready' });
  }
  drops(code = 1006, reason = 'gone') {
    this.onclose?.({ code, reason });
  }
}
const newest = () => Fake.all.at(-1)!;

let app: (s: string) => void;
let states: LinkState[];
let messages: FromGateway[];
let sounds: [number, number, number][];
let link: Link;
let character: 'mochi' | 'spark';
let buddyIsThere: boolean;

beforeEach(() => {
  jest.useFakeTimers();
  Fake.all = [];
  character = 'mochi';
  buddyIsThere = true;
  states = [];
  messages = [];
  sounds = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, f) => {
    app = f as never;
    return { remove: () => {} } as never;
  });
  link = new Link({
    token: 'secret',
    hello: () => ({ type: 'hello', character, ownVoice: true }),
    isBuddy: async () => buddyIsThere,
    on: { state: (s) => states.push(s), message: (m) => messages.push(m), sound: (id, n, pcm) => sounds.push([id, n, pcm.length]) },
    socket: (url, headers) => new Fake(url, headers),
  });
  link.open();
});
afterEach(() => {
  link.close();
  jest.useRealTimers();
});

test('says hello, and is ready when the gateway is', () => {
  const s = newest();
  expect([s.url, s.headers]).toEqual(['wss://eva-board.exe.xyz/buddy/talk', { Authorization: 'Bearer secret' }]);
  expect(states).toEqual(['opening']);
  expect(link.say(1, 'hi', 'en')).toBe(false);
  s.ready();
  expect(states).toEqual(['opening', 'ready']);
  expect(JSON.parse(s.sent[0])).toEqual({ type: 'hello', character: 'mochi', ownVoice: true });
  expect(link.say(1, 'hi', 'en')).toBe(true);
  expect(JSON.parse(s.sent[1])).toEqual({ type: 'say', id: 1, text: 'hi', lang: 'en' });
  link.timing(1, 900.4);
  link.cancel(1);
  expect(s.sent.slice(2).map((m) => JSON.parse(m))).toEqual([{ type: 'timing', id: 1, releaseToSoundMs: 900.4 }, { type: 'cancel', id: 1 }]);
});

test('passes messages and sound on, and nothing that makes no sense', () => {
  const s = newest();
  s.ready();
  s.says({ type: 'sentence', id: 1, n: 0, text: 'Hi!', voice: 'live' });
  s.onmessage?.({ data: packSound(1, 0, new Uint8Array(8)).buffer });
  s.onmessage?.({ data: new ArrayBuffer(3) });
  s.onmessage?.({ data: 'not json' });
  s.onmessage?.({ data: 'null' });
  expect(messages.map((m) => m.type)).toEqual(['sentence']);
  expect(sounds).toEqual([[1, 0, 4]]);
});

test('comes back by itself after 1, 2, 4, then every 15 seconds', () => {
  for (const wait of [1, 2, 4, 15, 15]) {
    newest().drops();
    const n = Fake.all.length;
    jest.advanceTimersByTime(wait * 1000 - 1);
    expect(Fake.all).toHaveLength(n);
    jest.advanceTimersByTime(1);
    expect(Fake.all).toHaveLength(n + 1);
  }
  newest().ready();
  newest().drops();
  jest.advanceTimersByTime(1000);
  expect(Fake.all).toHaveLength(7);
});

test('a drop during a reply is told, and the question is not sent again', () => {
  newest().ready();
  link.say(1, 'hi', 'en');
  newest().drops();
  expect(states.at(-1)).toBe('closed');
  jest.advanceTimersByTime(1000);
  newest().ready();
  expect(newest().sent.map((m) => JSON.parse(m).type)).toEqual(['hello']);
});

test.each([[1006, 'Received bad response code from server: 401.'], [4001, 'revoked']])('%s %s: refused, and it stops trying', async (code, reason) => {
  newest().drops(code, reason);
  await Promise.resolve();
  await Promise.resolve();
  expect(states.at(-1)).toBe('refused');
  jest.advanceTimersByTime(60_000);
  app('active');
  expect(Fake.all).toHaveLength(1);
});

test('a server error is not a refusal', () => {
  newest().drops(1006, 'Received bad response code from server: 502.');
  expect(states.at(-1)).toBe('closed');
});

test('after a while in the background the old line is not trusted: a new one, at once', () => {
  const old = newest();
  old.ready();
  app('background');
  jest.setSystemTime(Date.now() + 30 * 60_000);
  app('active');
  expect(old.closed).toBe(true);
  expect(Fake.all).toHaveLength(2);
  expect(link.say(1, 'hi', 'en')).toBe(false);
  newest().ready();
  expect(link.say(1, 'hi', 'en')).toBe(true);
  // The old one's last words mean nothing now.
  old.drops();
  expect(states.at(-1)).toBe('ready');
});

test('a glance at another app keeps the line', () => {
  newest().ready();
  app('inactive');
  app('active');
  app('background');
  jest.setSystemTime(Date.now() + 2000);
  app('active');
  expect(Fake.all).toHaveLength(1);
});

test('coming to the front does not wait for the next try', () => {
  newest().drops();
  jest.advanceTimersByTime(1000);
  newest().drops();
  app('background');
  app('active');
  expect(Fake.all).toHaveLength(3);
});

test('in the background it does not keep trying', () => {
  newest().ready();
  app('background');
  newest().drops();
  jest.advanceTimersByTime(60_000);
  expect(Fake.all).toHaveLength(1);
});

test('a line that never gets ready is given up after 12 seconds', () => {
  newest().onopen?.();
  jest.advanceTimersByTime(12_000);
  expect(newest().closed).toBe(true);
  expect(states.at(-1)).toBe('closed');
  jest.advanceTimersByTime(1000);
  expect(Fake.all).toHaveLength(2);
});

test('a question that is met with silence means the line is dead', () => {
  newest().ready();
  link.say(1, 'hi', 'en');
  jest.advanceTimersByTime(15_000);
  newest().says({ type: 'sentence', id: 1, n: 0, text: 'Hi!', voice: 'phone' });
  jest.advanceTimersByTime(19_000);
  expect(states.at(-1)).toBe('ready');
  jest.advanceTimersByTime(1000);
  expect(states.at(-1)).toBe('closed');
});

test.each<FromGateway>([{ type: 'done', id: 1 }, { type: 'error', id: 1, line: 'lost' }, { type: 'limit', line: 'limit' }])('after $type silence is only silence', (last) => {
  newest().ready();
  link.say(1, 'hi', 'en');
  newest().says(last);
  jest.advanceTimersByTime(600_000);
  expect(states.at(-1)).toBe('ready');
});

test('closed is closed', () => {
  newest().ready();
  link.close();
  expect(newest().closed).toBe(true);
  newest().drops();
  jest.advanceTimersByTime(60_000);
  app('active');
  expect(Fake.all).toHaveLength(1);
  expect(link.say(1, 'hi', 'en')).toBe(false);
});

test('talk pressed on a line that was given up: it is tried at once', () => {
  newest().drops();
  for (const s of [1, 2, 4]) {
    jest.advanceTimersByTime(s * 1000);
    newest().drops();
  }
  const before = Fake.all.length;
  link.wake();
  expect(Fake.all).toHaveLength(before + 1);
  expect(states.at(-1)).toBe('opening');
});

test('talk pressed on a line that died without a word: she notices while she listens', () => {
  const s = newest();
  s.ready();
  link.wake();
  expect(JSON.parse(s.sent.at(-1)!).type).toBe('hello');
  jest.advanceTimersByTime(4000);
  expect(s.closed).toBe(true);
  // Told as closed, for a question that was asked meanwhile, and then a new one at once.
  expect(states).toEqual(['opening', 'ready', 'closed', 'opening']);
  newest().ready();
  expect(link.say(1, 'hi', 'en')).toBe(true);
});

test('talk pressed on a line that is well changes nothing', () => {
  const s = newest();
  s.ready();
  link.wake();
  s.says({ type: 'ready' });
  jest.advanceTimersByTime(60_000);
  expect(Fake.all).toEqual([s]);
  // While an answer is due, the wait for it is watch enough.
  link.say(1, 'hi', 'en');
  const sent = s.sent.length;
  link.wake();
  expect(s.sent).toHaveLength(sent);
});

test('a character picked while the line was opening is told', () => {
  const s = newest();
  s.onopen?.();
  character = 'spark';
  link.hello();
  expect(s.sent).toHaveLength(1);
  s.says({ type: 'ready' });
  expect(s.sent.map((m) => JSON.parse(m).character)).toEqual(['mochi', 'spark']);
  s.says({ type: 'ready' });
  expect(s.sent).toHaveLength(2);
});

test('refused by something that is not Buddy: the phone keeps its place', async () => {
  buddyIsThere = false;
  newest().drops(1006, 'Received bad response code from server: 401.');
  await Promise.resolve();
  await Promise.resolve();
  expect(states).toEqual(['opening', 'closed']);
  jest.advanceTimersByTime(1000);
  expect(Fake.all).toHaveLength(2);
});
