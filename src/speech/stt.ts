// On-device speech-to-text via expo-speech-recognition (SFSpeechRecognizer).
//
// The native module only exists in the EAS dev build — Expo Go lacks it — so
// it is required lazily and every entry point degrades to a readable error
// instead of crashing the face.
//
// Privacy invariant from the PRD: recognition must run on-device. We set
// requiresOnDeviceRecognition and refuse to start when the device doesn't
// support it — never silently fall back to Apple's servers.

import { LOCALE, type ListenLang } from '../language/listen';

export interface SttResult {
  transcript: string;
  /** 0..1, or -1 when the platform doesn't report confidence. */
  confidence: number;
  isFinal: boolean;
  /**
   * Every guess the recognizer offered, best first (`transcript` is [0]).
   * In a noisy room the right words are often a runner-up, so the wake
   * watcher scans all of them.
   */
  alternatives: string[];
}

export interface SttEvents {
  onResult: (r: SttResult) => void;
  onError: (code: string, message: string) => void;
  onEnd: () => void;
}

type SttModule = typeof import('expo-speech-recognition');

let mod: SttModule | null | undefined;

/**
 * Whether a recognizer session is running, as far as JS knows: set on start,
 * cleared on end or abort. Read by the speech trace (ASC-67) — the mic should
 * never be open while she speaks, and a trace that says it was is a lead.
 */
let micOpen = false;
export const isMicOpen = (): boolean => micOpen;

function getStt(): SttModule | null {
  if (mod === undefined) {
    // Probe with the non-throwing API first: expo-speech-recognition calls
    // requireNativeModule() at module scope, which redboxes Expo Go even
    // inside try/catch when the native side is absent.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireOptionalNativeModule } = require('expo');
    if (!requireOptionalNativeModule('ExpoSpeechRecognition')) {
      mod = null;
      return mod;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require('expo-speech-recognition') as SttModule;
    } catch {
      mod = null;
    }
  }
  return mod;
}

interface ListeningModule {
  supportsOnDevice(locale: string): boolean;
}
let listening: ListeningModule | null | undefined;

/**
 * Whether Japanese can be recognized without the network (ASC-204). The
 * library must not be trusted with this: its own check only covers the phone's
 * language, and it silently drops requiresOnDeviceRecognition for a language
 * with no on-device model. A build without modules/eva-listening can't tell,
 * which is a no.
 */
export function canListenJapanese(): boolean {
  if (listening === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { requireOptionalNativeModule } = require('expo');
      listening = requireOptionalNativeModule('EvaListening') as ListeningModule | null;
    } catch {
      listening = null;
    }
  }
  try {
    return listening?.supportsOnDevice(LOCALE.ja) === true;
  } catch {
    return false;
  }
}

/** Returns null when ready to listen, otherwise a human-readable blocker. */
export async function ensureReady(lang: ListenLang = 'en'): Promise<string | null> {
  const stt = getStt();
  if (!stt) return 'Speech recognition needs the dev build (not available in Expo Go).';
  const m = stt.ExpoSpeechRecognitionModule;
  if (!m.isRecognitionAvailable()) return 'Speech recognition is not available on this device.';
  if (!m.supportsOnDeviceRecognition()) {
    return 'On-device recognition is not supported here — refusing to send audio to the network.';
  }
  if (lang === 'ja' && !canListenJapanese()) {
    return 'On-device Japanese recognition is not available — refusing to send audio to the network.';
  }
  const perm = await m.requestPermissionsAsync();
  if (!perm.granted) return 'Microphone / speech recognition permission was denied.';
  return null;
}

/** Subscribe to recognition events. Returns an unsubscribe function. */
export function addListeners(ev: SttEvents): () => void {
  const stt = getStt();
  if (!stt) return () => {};
  const m = stt.ExpoSpeechRecognitionModule;
  const subs = [
    m.addListener('result', (e) => {
      const best = e.results[0];
      if (best) {
        ev.onResult({
          transcript: best.transcript,
          confidence: best.confidence,
          isFinal: e.isFinal,
          alternatives: e.results.map((r) => r.transcript),
        });
      }
    }),
    m.addListener('error', (e) => {
      if (__DEV__) console.log(`[stt] error ${e.error} (native ${e.code ?? '?'}): ${e.message}`);
      ev.onError(e.error, e.message);
    }),
    m.addListener('end', () => {
      micOpen = false;
      if (__DEV__) console.log('[stt] end');
      ev.onEnd();
    }),
  ];
  return () => subs.forEach((s) => s.remove());
}

/**
 * 'command' captures one utterance (the echo/Eva round); 'wake' is the
 * always-on watcher: continuous session, no punctuation (the matcher strips
 * it anyway), biased toward hearing "Eva". Both are strictly on-device.
 */
export type ListenProfile = 'command' | 'wake';

export interface ListenOptions {
  /**
   * Apple's voice processing (echo cancellation + noise suppression) on the
   * recognizer's audio. Already compiled into the installed library, so it is
   * a JS switch. Off by default: it may move the session to voiceChat and
   * lower speaker volume, which is only known by trying it at the desk.
   */
  noiseFilter?: boolean;
  /** Command listens only; the wake phrase is always English. */
  lang?: ListenLang;
}

export function startListening(profile: ListenProfile = 'command', opts: ListenOptions = {}): void {
  if (__DEV__) console.log(`[stt] start (${profile}${opts.noiseFilter ? ', noise filter' : ''})`);
  const wake = profile === 'wake';
  const stt = getStt();
  if (stt) micOpen = true;
  stt?.ExpoSpeechRecognitionModule.start({
    lang: LOCALE[wake ? 'en' : (opts.lang ?? 'en')],
    interimResults: true,
    requiresOnDeviceRecognition: true,
    addsPunctuation: !wake,
    continuous: wake,
    // Explicit rather than trusting the native default of 5 — the wake
    // watcher depends on getting runner-up guesses.
    maxAlternatives: 5,
    contextualStrings: wake ? ['Eva', 'Hey Eva', 'Hi Eva', 'Hello Eva'] : undefined,
    iosVoiceProcessingEnabled: !!opts.noiseFilter,
    // If short-phrase pickup proves weak in the wake profile, try
    // iosTaskHint: 'confirmation' (recommended upstream for short prompts).
    iosTaskHint: 'dictation',
    // The library's default session mode is 'measurement', which disables
    // system audio processing and is prone to activation interruptions right
    // after an AVSpeechSynthesizer (TTS) session winds down. 'default' is the
    // forgiving choice for a device that alternates speaking and listening.
    iosCategory: {
      category: 'playAndRecord',
      categoryOptions: ['defaultToSpeaker', 'allowBluetooth'],
      mode: 'default',
    },
  });
}

export function abortListening(): void {
  micOpen = false;
  getStt()?.ExpoSpeechRecognitionModule.abort();
}
