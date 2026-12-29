import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

const mockKept = new Map<string, string>();
const mockHow: unknown[] = [];
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (k: string) => mockKept.get(k) ?? null,
  setItemAsync: async (k: string, v: string, o: unknown) => {
    mockHow.push(o);
    mockKept.set(k, v);
  },
  deleteItemAsync: async (k: string) => void mockKept.delete(k),
}));

import { account, GATEWAY } from '../account';

const TOKEN = 'a-token-nobody-may-see';
const answer = jest.fn<(url: string, init: RequestInit) => Promise<unknown>>();
const logs = (['log', 'warn', 'error', 'info'] as const).map((l) => jest.spyOn(console, l));

beforeEach(() => {
  mockKept.clear();
  mockHow.length = 0;
  answer.mockReset();
  global.fetch = answer as unknown as typeof fetch;
});
afterEach(() => {
  jest.useRealTimers();
  for (const l of logs) expect(JSON.stringify(l.mock.calls)).not.toContain(TOKEN);
});

const replies = (status: number, body: unknown = {}) => answer.mockResolvedValue({ status, ok: status === 200, json: async () => body });

test('a good code gives a token, mockKept only on this phone and only while it is unlocked', async () => {
  replies(200, { token: TOKEN });
  expect(await account.join(' abcd efgh ')).toBe('ok');
  expect(answer.mock.calls[0][0]).toBe(`${GATEWAY}/join`);
  expect(JSON.parse(String(answer.mock.calls[0][1].body))).toEqual({ code: 'abcd efgh' });
  expect(mockHow).toEqual([{ keychainAccessible: 6 }]);
  expect(await account.token()).toBe(TOKEN);
});

test('a wrong code, or too many of them, is wrong', async () => {
  for (const status of [403, 429]) {
    replies(status);
    expect(await account.join('x')).toBe('wrong');
  }
  expect(await account.token()).toBeNull();
});

test('no network, a broken server or a strange answer is offline', async () => {
  answer.mockRejectedValue(new TypeError('Network request failed'));
  expect(await account.join('x')).toBe('offline');
  replies(502);
  expect(await account.join('x')).toBe('offline');
  replies(200, { hello: 1 });
  expect(await account.join('x')).toBe('offline');
});

test('a server that never answers is offline after ten seconds', async () => {
  jest.useFakeTimers();
  answer.mockImplementation((_, init) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(new Error('aborted')))));
  const joining = account.join('x');
  await jest.advanceTimersByTimeAsync(10_000);
  expect(await joining).toBe('offline');
});

test('leaving forgets the token', async () => {
  replies(200, { token: TOKEN });
  await account.join('x');
  await account.leave();
  expect(await account.token()).toBeNull();
});
