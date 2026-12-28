// What this phone remembers between launches: her voice, and the language on the talk button.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Lang } from './speech/listen';
import { VOICES, type VoiceId } from './speech/voices';

const VOICE = 'buddy.voice.v1';
const LANG = 'buddy.lang.v1';

const read = (key: string) => AsyncStorage.getItem(key).catch(() => null);
/** Not remembering is a nuisance, never a failure. */
const write = (key: string, value: string) => AsyncStorage.setItem(key, value).catch(() => {});

export const remembered = {
  /** Null until a voice has been downloaded and chosen. */
  voice: async (): Promise<VoiceId | null> => {
    const saved = await read(VOICE);
    return VOICES.find((v) => v.id === saved)?.id ?? null;
  },
  lang: async (): Promise<Lang> => ((await read(LANG)) === 'ja' ? 'ja' : 'en'),
};

export const remember = {
  voice: (v: VoiceId) => write(VOICE, v),
  lang: (l: Lang) => write(LANG, l),
};
