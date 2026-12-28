// Buddy's fixed lines in her own voice, recorded beforehand: played whole, with the feeling they were recorded with.
import type { KokoroSpeakHandlers } from './kokoro';

export interface Recording {
  /** The words exactly as they are shown. */
  text: string;
  file: string;
  /** [letter, second]: from this moment the words from this letter on are heard. */
  marks: [number, number][];
}

const RATE = 24_000;
/** scripts/record.mjs writes nothing else before the sound. */
const HEADER_BYTES = 44;

type Files = (typeof import('./spoken'))['spoken'];
let files: Files | null | undefined;

function load(): Files | null {
  if (files !== undefined) return files;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    files = (require('./spoken') as typeof import('./spoken')).spoken;
  } catch {
    files = null;
  }
  return files;
}

export function recordingOf(text: string): Recording | null {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { TurboModuleRegistry } = require('react-native');
  const all = load();
  if (!all?.keys().includes('./index.json') || TurboModuleRegistry.get('AudioAPIModule') == null) return null;
  const found = (all('./index.json') as Recording[]).find((r) => r.text === text);
  return found && all.keys().includes(`./${found.file}`) ? found : null;
}

export function playRecording(r: Recording, on: KokoroSpeakHandlers): { stop(): void } {
  let over = false;
  let started = false;
  let sink: import('./audioOut').UtteranceSink | null = null;
  void (async () => {
    try {
      /* eslint-disable @typescript-eslint/no-require-imports */
      const { Asset } = require('expo-asset') as typeof import('expo-asset');
      const { File } = require('expo-file-system') as typeof import('expo-file-system');
      const audioOut = require('./audioOut') as typeof import('./audioOut');
      /* eslint-enable @typescript-eslint/no-require-imports */
      const asset = await Asset.fromModule(load()!(`./${r.file}`) as number).downloadAsync();
      if (!asset.localUri) throw new Error(`no file for ${r.file}`);
      const bytes = await new File(asset.localUri).bytes();
      if (over) return;
      const pcm = new Int16Array(bytes.slice(HEADER_BYTES).buffer);
      audioOut.configureAudioSession();
      sink = audioOut.beginUtterance({
        onFirstAudio: () => {
          started = true;
          if (!over) on.onStart();
        },
        onDrained: () => {
          if (over) return;
          over = true;
          on.onDone();
        },
        onFlowing: (flowing) => void (over || on.onFlowing?.(flowing)),
        onStalled: () => void (over || on.onStalled?.(started)),
        onEnded: (stats) => on.onEnded?.(stats),
      });
      const letters = [...r.text].length;
      for (let i = 0; i < r.marks.length; i++) {
        const [from, at] = r.marks[i];
        const [to, until] = r.marks[i + 1] ?? [letters, Infinity];
        const cut = pcm.subarray(Math.round(at * RATE), until === Infinity ? undefined : Math.round(until * RATE));
        const part = new Float32Array(cut.length);
        for (let k = 0; k < cut.length; k++) part[k] = cut[k] / 32768;
        const seconds = part.length / RATE;
        sink.enqueue(part, { cents: 0, loud: 1, pauseS: 0, onStart: () => void (over || on.onPiece?.({ from, to, seconds })) }, 0);
        // Her mouth's shapes are worked out for each part as it goes in; a breath between them keeps her moving.
        await new Promise((next) => setTimeout(next, 16));
        if (over) return;
      }
      sink.finishInput();
    } catch (error) {
      if (over) return;
      over = true;
      sink?.stop();
      on.onError(error, started);
    }
  })();
  return {
    stop: () => {
      over = true;
      sink?.stop();
    },
  };
}
