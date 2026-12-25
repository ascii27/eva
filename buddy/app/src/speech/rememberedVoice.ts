import AsyncStorage from '@react-native-async-storage/async-storage';
import { VOICES, type VoiceId } from './voices';

const KEY = 'buddy.voice.v1';

export async function rememberedVoice(): Promise<VoiceId> {
  const saved = await AsyncStorage.getItem(KEY).catch(() => null);
  return VOICES.find((v) => v.id === saved)?.id ?? 'heart';
}

export async function rememberVoice(v: VoiceId): Promise<void> {
  await AsyncStorage.setItem(KEY, v);
}
