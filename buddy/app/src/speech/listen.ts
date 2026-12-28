// Copied from Eva's src/speech/stt.ts at 9e6a14f, then cut down and changed: only holding a button to talk is left.
//
// Privacy: the sound never leaves the phone. Every start asks for on-device recognition, but the library quietly drops
// that for a language with no model on the phone, and its own check covers only the phone's own language. So our native
// module (modules/eva-listening) is asked about the exact language first, and anything but a yes is a refusal.

export type Lang = 'en' | 'ja';

const LOCALE: Record<Lang, string> = { en: 'en-US', ja: 'ja-JP' };

/** Why she cannot listen: no recogniser here, no permission, Dictation is off, or this language needs the network. */
export type Blocked = 'unavailable' | 'denied' | 'off' | 'language';

const REFUSALS: Record<string, Blocked> = {
  'not-allowed': 'denied',
  'service-not-allowed': 'off',
  'language-not-supported': 'language',
};

export interface ListenHandlers {
  /** All the words so far. */
  onWords(text: string): void;
  /** The microphone is closed; all the words, '' for none. */
  onEnd(text: string): void;
  onBlocked(why: Blocked): void;
}

export interface Listening {
  /** She let go: finish the last words, then onEnd. */
  stop(): void;
  /** Close the microphone and report nothing more. */
  abort(): void;
}

type Recogniser = (typeof import('expo-speech-recognition'))['ExpoSpeechRecognitionModule'];

/** How long to wait for the recogniser to finish after stop, and to be over after abort. */
const FINISH_MS = 3000;
const OVER_MS = 1000;

/** Resolves once no earlier session is running: its late events must not reach the next one. */
let free: Promise<void> = Promise.resolve();

export function listen(lang: Lang, on: ListenHandlers): Listening {
  const before = free;
  let release = () => {};
  free = new Promise((r) => (release = r));

  let recogniser: Recogniser | null = null;
  let done = false;
  let letGo = false;
  /** The microphone is really open. A stop or abort sent sooner is answered with 'end', and then it opens anyway. */
  let open = false;
  let committed = '';
  let latest = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let subs: { remove(): void }[] = [];

  const heard = () => (committed + latest).trim();
  /** Nothing more is reported. The microphone may still be closing. */
  const finish = (report?: () => void) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    report?.();
  };
  /** The native session has ended. */
  const over = () => {
    for (const s of subs) s.remove();
    subs = [];
    release();
  };
  const close = () => {
    if (!recogniser) return;
    if (open) recogniser.abort();
    setTimeout(over, open ? OVER_MS : FINISH_MS);
  };

  void (async () => {
    await before;
    if (done) return over();
    const { recogniser: r, blocked } = await ready(lang).catch(() => ({ recogniser: null, blocked: 'unavailable' as const }));
    if (!r) {
      finish(() => on.onBlocked(blocked ?? 'unavailable'));
      return over();
    }
    // The permission question can outlast the press that raised it.
    if (letGo) finish(() => on.onEnd(''));
    if (done) return over();
    recogniser = r;
    subs = [
      r.addListener('start', () => {
        open = true;
        if (done) r.abort();
        else if (letGo) r.stop();
      }),
      r.addListener('result', (e) => {
        if (done) return;
        latest = e.results[0]?.transcript ?? '';
        const words = heard();
        if (e.isFinal) {
          // iOS closes a segment at a pause and starts the next from nothing.
          committed += latest;
          latest = '';
        }
        on.onWords(words);
      }),
      // An 'end' always follows; what was heard before the trouble still counts.
      r.addListener('error', (e) => {
        if (__DEV__) console.log(`[listen] ${e.error}: ${e.message}`);
        const why = REFUSALS[e.error];
        if (why && !heard()) finish(() => on.onBlocked(why));
      }),
      r.addListener('end', () => {
        finish(() => on.onEnd(heard()));
        over();
      }),
    ];
    try {
      r.start({
        lang: LOCALE[lang],
        interimResults: true,
        requiresOnDeviceRecognition: true,
        addsPunctuation: true,
        // Otherwise the first pause for breath ends it, with the button still held.
        continuous: true,
        iosTaskHint: 'dictation',
        // The same session audioOut.ts asks for, so that turn-taking does not rebuild it.
        iosCategory: { category: 'playAndRecord', categoryOptions: ['defaultToSpeaker', 'allowBluetooth'], mode: 'default' },
      });
    } catch {
      finish(() => on.onBlocked('unavailable'));
      over();
    }
  })();

  return {
    stop: () => {
      if (done || letGo) return;
      letGo = true;
      if (!recogniser) return;
      if (open) recogniser.stop();
      timer = setTimeout(() => {
        finish(() => on.onEnd(heard()));
        close();
      }, FINISH_MS);
    },
    abort: () => {
      if (done) return;
      finish();
      close();
    },
  };
}

async function ready(lang: Lang): Promise<{ recogniser: Recogniser | null; blocked?: Blocked }> {
  // Ask without throwing first: importing the library where its native half is missing (Expo Go) shows a red screen.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { requireOptionalNativeModule } = require('expo') as typeof import('expo');
  const onPhone = requireOptionalNativeModule<{ supportsOnDevice(locale: string): boolean }>('EvaListening');
  if (!onPhone || !requireOptionalNativeModule('ExpoSpeechRecognition')) return { recogniser: null, blocked: 'unavailable' };
  const { ExpoSpeechRecognitionModule: r } = require('expo-speech-recognition') as typeof import('expo-speech-recognition');
  /* eslint-enable @typescript-eslint/no-require-imports */
  if (!r.isRecognitionAvailable()) return { recogniser: null, blocked: 'unavailable' };
  if (onPhone.supportsOnDevice(LOCALE[lang]) !== true) return { recogniser: null, blocked: 'language' };
  if (!(await r.requestPermissionsAsync()).granted) return { recogniser: null, blocked: 'denied' };
  return { recogniser: r };
}
