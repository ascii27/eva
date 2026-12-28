import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { careful } from '../fetcher';

/** A download that only ends when it is finished or cancelled. */
function download() {
  const d = {
    progress: (_: number) => {},
    finish: () => {},
    cancels: 0,
    active: true,
    fetch: (cb: (p: number) => void) =>
      new Promise<{ paths: string[]; wasDownloaded: boolean[] }>((resolve, reject) => {
        d.progress = cb;
        d.finish = () => resolve({ paths: ['/a'], wasDownloaded: [true] });
        d.cancelFetching = async () => {
          d.cancels++;
          if (!d.active) throw new Error('nothing is downloading');
          reject(new Error('cancelled'));
        };
      }),
    cancelFetching: async () => {},
    readAsString: async (p: string) => p,
  };
  return d;
}

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

test('a download with no progress is given up on, so that Retry can appear', async () => {
  const d = download();
  const got = careful(d).fetch(() => {}, 'https://x/a').catch((e: Error) => e.message);
  await jest.advanceTimersByTimeAsync(31_000);
  expect(await got).toMatch(/stalled/);
});

test('slow is not stalled', async () => {
  const d = download();
  const seen: number[] = [];
  const got = careful(d).fetch((p) => void seen.push(p), 'https://x/a');
  for (let i = 1; i <= 4; i++) {
    await jest.advanceTimersByTimeAsync(20_000);
    d.progress(i / 10);
  }
  d.finish();
  expect((await got).paths).toEqual(['/a']);
  expect(d.cancels).toBe(0);
  expect(seen).toEqual([0.1, 0.2, 0.3, 0.4]);
});

test('it keeps cancelling until there is something to cancel', async () => {
  const d = download();
  d.active = false;
  const got = careful(d).fetch(() => {}, 'https://x/a').catch((e: Error) => e.message);
  await jest.advanceTimersByTimeAsync(33_000);
  d.active = true;
  await jest.advanceTimersByTimeAsync(2_000);
  expect(await got).toMatch(/stalled/);
});

test('the library is told nothing was downloaded, so it reports nothing about us', async () => {
  const d = download();
  const got = careful(d).fetch(() => {}, 'https://x/a');
  d.finish();
  expect((await got).wasDownloaded).toEqual([false]);
});
