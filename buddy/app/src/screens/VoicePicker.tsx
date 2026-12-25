// Choosing her voice: the first download, how it is going, and the eight to try.
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { VoiceState } from '../speech/kokoro';
import type { Lang } from '../speech/listen';
import { VOICES, type VoiceId } from '../speech/voices';
import { BLACK, BOLD, INK, LILAC, YELLOW } from './theme';

interface Props {
  open: boolean;
  voice: VoiceId | null;
  state: VoiceState;
  lang: Lang;
  onPick: (v: VoiceId) => void;
  onClose: () => void;
}

export function VoicePicker({ open, voice, state, lang, onPick, onClose }: Props) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.shade} onPress={onClose} accessibilityLabel="Close" />
      <View style={styles.sheet}>
        <Text style={styles.title}>Pick a voice</Text>
        <Text style={styles.note}>{voiceNote(voice, state)}</Text>
        {!voice || state.state === 'error' ? (
          <Button label={state.state === 'error' ? 'Retry' : 'Get my voice'} onPress={() => onPick(voice ?? 'heart')} />
        ) : (
          <ScrollView contentContainerStyle={styles.voices}>
            {VOICES.map((v) => (
              <Pressable
                key={v.id}
                accessibilityRole="button"
                accessibilityLabel={`${v.label}, ${v.accent}. Hear it`}
                accessibilityState={{ selected: v.id === voice }}
                onPress={() => onPick(v.id)}
                style={[styles.voice, v.id === voice && styles.chosen]}
              >
                <Text style={styles.name}>{v.label}</Text>
                <Text style={styles.small}>{lang === 'ja' && !v.japanese ? 'Japanese not checked' : v.accent}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        <Button label="Done" plain onPress={onClose} />
      </View>
    </Modal>
  );
}

export function voiceNote(voice: VoiceId | null, state: VoiceState): string {
  if (state.state === 'downloading') return `Getting the voice… ${Math.round(state.progress * 100)}%`;
  if (state.state === 'loading') return 'Nearly there…';
  if (state.state === 'error') return 'The voice did not arrive. Check the Wi-Fi and the space on this phone. You can still type to me!';
  if (!voice) return 'Get my voice (350 MB)? Best on Wi-Fi.';
  if (state.state === 'unavailable') return 'This phone has no voice for me. You can still type to me!';
  return 'Tap one to hear it.';
}

function Button({ label, plain, onPress }: { label: string; plain?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.button, plain && styles.plain]}>
      <Text style={styles.name}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1 },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 3, borderColor: INK, padding: 16, gap: 12, maxHeight: '70%' },
  title: { fontFamily: BLACK, fontSize: 19, color: INK },
  note: { fontFamily: BOLD, fontSize: 15, color: INK },
  voices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  voice: { width: '47%', minHeight: 56, borderRadius: 16, borderWidth: 3, borderColor: INK, paddingHorizontal: 12, justifyContent: 'center' },
  chosen: { backgroundColor: LILAC },
  name: { fontFamily: BLACK, fontSize: 16, color: INK },
  small: { fontFamily: BOLD, fontSize: 12, color: INK },
  button: { minHeight: 52, borderRadius: 16, borderWidth: 3, borderColor: INK, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center' },
  plain: { backgroundColor: '#fff' },
});
