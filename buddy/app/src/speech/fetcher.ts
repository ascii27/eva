// The voice library's downloader, with two things put right.
//
// With no Wi-Fi it waits for ever, because iOS holds a background download until there is a connection. A girl would
// look at 0% with no way to try again, so a download that stops moving is cancelled and fails.
//
// And after a download the library sends this app's id and the phone's country to its maker, but only for files that
// it is told were downloaded. It is told none were: nothing about a girl's phone goes to anyone.
import type { ResourceFetcherAdapter } from 'react-native-executorch';

type Sources = Parameters<ResourceFetcherAdapter['fetch']> extends [unknown, ...infer S] ? S : never;

interface Downloader extends ResourceFetcherAdapter {
  cancelFetching(...sources: Sources): Promise<void>;
}

const STALLED_MS = 30_000;
const CHECK_MS = 1000;

export function careful(inner: Downloader): ResourceFetcherAdapter {
  return {
    readAsString: (path) => inner.readAsString(path),
    fetch: async (onProgress, ...sources) => {
      let last = -1;
      let movedAt = Date.now();
      let stalled = false;
      const timer = setInterval(() => {
        if (Date.now() - movedAt < STALLED_MS) return;
        stalled = true;
        // Every second until it ends: before a file's download begins there is nothing to cancel, and failing while it
        // may still begin would leave it running under the retry.
        inner.cancelFetching(...sources).catch(() => {});
      }, CHECK_MS);
      try {
        const { paths, wasDownloaded } = await inner.fetch((progress) => {
          if (progress !== last) movedAt = Date.now();
          last = progress;
          onProgress(progress);
        }, ...sources);
        return { paths, wasDownloaded: wasDownloaded.map(() => false) };
      } catch (error) {
        throw stalled ? new Error('the download stalled') : error;
      } finally {
        clearInterval(timer);
      }
    },
  };
}
