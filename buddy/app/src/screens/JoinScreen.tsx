// Before anything else: the code from a grown-up that lets this phone in.
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Performer } from '../behaviour/performer';
import { CAST, WORLD } from '../character/cast';
import { Stage } from '../character/Stage';
import { account } from '../gateway/account';
import { BLACK, BOLD, INK, YELLOW } from './theme';

const CODE_LETTERS = 8;
const SAYS = {
  ask: 'Hi! I’m Luna. Ask a grown-up for the code, and then we can talk!',
  trying: 'Let me see…',
  wrong: 'That code didn’t work. A code works once, for ten minutes. Ask for a new one!',
  offline: 'I can’t get through right now. Is the phone online? Try again in a moment.',
} as const;

/** Development only, from a link: a code already typed, and sent. */
export interface JoinStart {
  typed?: string;
  send?: string;
}

export function JoinScreen({ onJoined, start = {} }: { onJoined: () => void; start?: JoinStart }) {
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState(start.typed ?? '');
  const [at, setAt] = useState<keyof typeof SAYS>('ask');
  const performer = useRef<Performer>(null!);
  performer.current ??= new Performer(CAST.luna);

  const whole = code.replace(/[\s-]/g, '').length === CODE_LETTERS;
  const ready = whole && at !== 'trying';
  const join = async () => {
    if (!ready) return;
    setAt('trying');
    performer.current.setMode('think');
    const answer = await account.join(code);
    performer.current.setMode('idle');
    if (answer === 'ok') return onJoined();
    setAt(answer);
  };

  useEffect(() => {
    if (start.send) void join();
    // oxlint-disable-next-line react/exhaustive-deps -- start is only the beginning
  }, []);

  const world = WORLD[CAST.luna.world];
  return (
    <LinearGradient colors={[world[0], world[1]]} style={styles.fill}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={[styles.fill, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 18) }]}>
          <Stage character="luna" onFrame={(dt) => performer.current.frame(dt)} onTouch={(e) => performer.current.touch(e)} style={styles.stage} />
          <View style={styles.box}>
            <Text style={styles.words} accessibilityLiveRegion="polite">{SAYS[at]}</Text>
          </View>
          <TextInput
            value={code}
            onChangeText={(text) => {
              setCode(text);
              if (at !== 'trying') setAt('ask');
            }}
            onSubmitEditing={() => void join()}
            editable={at !== 'trying'}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            returnKeyType="go"
            submitBehavior="submit"
            maxLength={CODE_LETTERS + 1}
            placeholder="CODE"
            placeholderTextColor="#7A6B99"
            accessibilityLabel="The code"
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Let’s go"
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            onPress={() => void join()}
            style={[styles.go, !ready && styles.notYet]}
          >
            <Text style={styles.goText}>Let’s go!</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const outline = { borderWidth: 3, borderColor: INK } as const;
const raised = { boxShadow: `0 4px 0 ${INK}` } as const;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stage: { flex: 1, minHeight: 110 },
  box: { marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 18, padding: 16, minHeight: 88, justifyContent: 'center', boxShadow: `0 5px 0 ${INK}`, ...outline },
  words: { fontFamily: BLACK, fontSize: 18, lineHeight: 25, color: INK },
  input: { height: 64, marginTop: 18, marginHorizontal: 16, borderRadius: 32, backgroundColor: '#fff', textAlign: 'center', letterSpacing: 4, fontFamily: BOLD, fontSize: 28, color: INK, ...outline, ...raised },
  go: { height: 58, marginTop: 16, marginHorizontal: 16, borderRadius: 29, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center', ...outline, ...raised },
  notYet: { opacity: 0.5 },
  goText: { fontFamily: BLACK, fontSize: 20, lineHeight: 28, color: INK },
});
