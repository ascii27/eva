// The one screen a girl sees: her buddy, what she is saying, and the ways to talk to her. Laid out after
// buddy/design/Main.dc.html at 375 x 667. What happens when is round.ts; this only carries it out.
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { topicOf } from '../behaviour/mood';
import { Performer } from '../behaviour/performer';
import { CAST, WORLD } from '../character/cast';
import { Stage } from '../character/Stage';
import type { CharacterId } from '../character/types';
import { remember, remembered } from '../remembered';
import { loadVoice, voiceState, type VoiceState } from '../speech/kokoro';
import { listen, type Blocked, type Lang, type Listening } from '../speech/listen';
import { mouthNow, say, type Speaking } from '../speech/say';
import type { VoiceId } from '../speech/voices';
import { helloFrom, replyTo } from './lines';
import { dialogue, next, type RoundEffect, type RoundEvent, type RoundState } from './round';
import { BLACK, BOLD, INK, LILAC, YELLOW } from './theme';
import { VoicePicker } from './VoicePicker';

const EVERYONE = Object.keys(CAST) as CharacterId[];
/** How far a finger may stray from the talk button before letting go means "never mind". */
const SLIDE_AWAY = 70;
/** The idle movement left when the phone's Reduce Motion is on. */
const CALM = 0.3;

const BLOCKED: Record<Blocked, string> = {
  unavailable: "I can't hear on this phone. You can type to me!",
  denied: "I'm not allowed to use the microphone. A grown-up can change that in Settings. You can type to me!",
  off: 'Listening is switched off on this phone. A grown-up can turn on Dictation in Settings. You can type to me!',
  language: "I can't understand that language on this phone yet. You can type to me!",
};

/** Development only, from a link: who is there, and something already typed or sent. */
export interface HomeStart {
  character?: CharacterId;
  typed?: string;
  send?: string;
}

export function HomeScreen({ start = {}, onBench }: { start?: HomeStart; onBench: () => void }) {
  const insets = useSafeAreaInsets();
  const [character, setCharacter] = useState<CharacterId>(start.character ?? 'luna');
  const [round, setRound] = useState<RoundState>({ at: 'idle' });
  const [shown, setShown] = useState('');
  const [note, setNote] = useState('');
  const [typed, setTyped] = useState(start.typed ?? '');
  const [typing, setTyping] = useState(false);
  const [lang, setLang] = useState<Lang>('en');
  const [voice, setVoice] = useState<VoiceId | null>(null);
  const [voiceNow, setVoiceNow] = useState<VoiceState>(voiceState);
  const [picking, setPicking] = useState(false);

  const performer = useRef<Performer>(null!);
  if (!performer.current) {
    performer.current = new Performer(CAST[character]);
    performer.current.mouth = mouthNow;
  }
  const state = useRef<RoundState>(round);
  const mic = useRef<Listening | null>(null);
  const speaking = useRef<Speaking | null>(null);
  /** The answer on its way; one at a time. */
  const answer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const speak = (raw: string) => {
    const p = performer.current;
    const hadVoice = voiceState().state === 'ready';
    setShown('');
    speaking.current = say(raw, {
      onStart: () => p.setMode('talk'),
      onCue: (cue) => p.act(cue),
      onWords: (words) => {
        setShown(words);
        p.saying(words);
      },
      onDone: (spoken) => {
        if (hadVoice && !spoken) setNote('I lost my voice.');
        dispatch({ type: 'done' });
      },
    });
  };

  const ask = (text: string) => {
    const p = performer.current;
    const topic = topicOf(text);
    setShown('');
    // Strong news shows on her face at once; anything else she thinks over first. The prototype's timings.
    const reacts = topic && ['excited', 'care', 'shy'].includes(topic.face);
    if (reacts) {
      p.setMode('idle');
      p.wear(topic.face, 1.3);
      if (topic.face === 'excited') p.hop();
    } else p.setMode('think');
    answer.current = setTimeout(
      () => {
        dispatch({ type: 'reply' });
        speak(replyTo(text));
      },
      reacts ? 750 : 800 + Math.random() * 500,
    );
  };

  const run = (effect: RoundEffect, now: RoundState) => {
    switch (effect) {
      case 'startMic':
        if (now.at !== 'listening') return;
        mic.current = listen(now.lang, {
          onWords: (text) => {
            performer.current.hearing(text);
            dispatch({ type: 'partial', text });
          },
          onEnd: (text) => dispatch({ type: 'final', text }),
          onBlocked: (why) => {
            dispatch({ type: 'fail' });
            setNote(BLOCKED[why]);
          },
        });
        return;
      case 'stopMic':
        mic.current?.stop();
        return;
      case 'abortMic':
        mic.current?.abort();
        return;
      case 'stopSpeech':
        speaking.current?.stop();
        return;
      case 'didNotCatch':
        setShown("I didn't catch that. Hold the button while you talk!");
        return;
      case 'ask':
        if (now.at === 'waiting') ask(now.text);
    }
  };

  const dispatch = (e: RoundEvent) => {
    const before = state.current;
    const step = next(before, e);
    if (step.state === before && !step.effects.length) return;
    state.current = step.state;
    setRound(step.state);
    if (before.at === 'waiting' && step.state.at !== 'waiting') clearTimeout(answer.current);
    if (step.state.at !== before.at || step.effects.includes('ask')) {
      clearTimeout(answer.current);
      if (step.state.at !== 'idle') setNote('');
      // Talking begins with the first sound (speak), and thinking with the question (ask).
      if (step.state.at === 'idle') performer.current.setMode('idle');
      if (step.state.at === 'listening') performer.current.setMode('listen');
    }
    for (const effect of step.effects) run(effect, step.state);
  };
  // Callbacks from timers, the voice and the microphone outlive the render that made them.
  const send = useRef(dispatch);
  send.current = dispatch;

  const greet = (id: CharacterId) => {
    if (state.current.at !== 'idle') return;
    dispatch({ type: 'greet' });
    speak(helloFrom(id));
  };

  const pickCharacter = (id: CharacterId) => {
    dispatch({ type: 'switch' });
    setCharacter(id);
    const p = performer.current;
    p.setCharacter(CAST[id]);
    p.hop(1.1);
    p.puff('star', 4);
    greet(id);
  };

  /** The latest choice wins. True when it is the voice she now has. */
  const wanted = useRef<VoiceId | null>(null);
  const giveVoice = useCallback(async (v: VoiceId): Promise<boolean> => {
    wanted.current = v;
    setVoice(v);
    const got = await loadVoice(v, setVoiceNow);
    if (wanted.current !== v || !got) return false;
    setVoice(got);
    if (got === v) await remember.voice(v);
    else setNote('That voice did not arrive. Try again on Wi-Fi.');
    return got === v;
  }, []);
  const pickVoice = async (v: VoiceId) => {
    dispatch({ type: 'switch' });
    // A sample, unless she has moved on.
    if (await giveVoice(v)) greet(characterNow.current);
  };
  const characterNow = useRef(character);
  characterNow.current = character;

  useEffect(() => {
    const p = performer.current;
    p.onSay = (line) => {
      if (state.current.at === 'idle') setShown(line);
    };
    void remembered.lang().then(setLang);
    void remembered.voice().then((v) => v && giveVoice(v));
    if (start.send) send.current({ type: 'send', text: start.send });
    const calm = (on: boolean) => p.setCalm(on ? CALM : 1);
    void AccessibilityInfo.isReduceMotionEnabled().then(calm);
    const subs = [
      AccessibilityInfo.addEventListener('reduceMotionChanged', calm),
      AppState.addEventListener('change', (s) => {
        if (s === 'background') send.current({ type: 'background' });
      }),
      Keyboard.addListener('keyboardWillShow', () => {
        // The talk button goes away under a finger still holding it.
        send.current({ type: 'slideAway' });
        setTyping(true);
      }),
      Keyboard.addListener('keyboardWillHide', () => setTyping(false)),
    ];
    return () => {
      for (const s of subs) s.remove();
      send.current({ type: 'background' });
    };
    // oxlint-disable-next-line react/exhaustive-deps -- start is only the beginning
  }, [giveVoice]);

  const type = (text: string) => {
    setTyped(text);
    performer.current.typing(text);
  };
  const submit = () => {
    if (!typed.trim()) return;
    const text = typed;
    type('');
    dispatch({ type: 'send', text });
  };
  const chooseLang = (l: Lang) => {
    setLang(l);
    void remember.lang(l);
  };

  const c = CAST[character];
  const world = WORLD[c.world];
  const words = dialogue(round, shown, c.name);

  return (
    <LinearGradient colors={[world[0], world[1]]} style={styles.fill}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        {/* Its own view: KeyboardAvoidingView replaces the bottom padding of whatever it is given. */}
        <View style={[styles.fill, { paddingTop: Math.max(insets.top, 12), paddingBottom: typing ? 12 : Math.max(insets.bottom, 18) }]}>
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Test version. Hold for the workbench"
            onLongPress={() => {
              dispatch({ type: 'switch' });
              onBench();
            }}
            style={styles.pill}
          >
            <Text style={styles.pillText}>Test version</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Pick a voice" onPress={() => setPicking(true)} style={[styles.pill, styles.voice]}>
            <Text style={styles.pillText}>{voiceLabel(voice, voiceNow)}</Text>
          </Pressable>
        </View>

        <Stage character={character} onFrame={(dt) => performer.current.frame(dt)} onTouch={(e) => performer.current.touch(e)} style={styles.stage} />

        <View style={[styles.box, typing && styles.boxSmall]}>
          <View style={[styles.tag, { backgroundColor: world[3] }]}>
            <Text style={styles.tagText}>{c.name}</Text>
          </View>
          <Words text={words} />
          {!!note && <Text style={styles.note}>{note}</Text>}
        </View>

        {!typing && (
          <View style={styles.cast}>
            {EVERYONE.map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`Talk to ${CAST[id].name}`}
                accessibilityState={{ selected: id === character }}
                onPress={() => pickCharacter(id)}
                style={[styles.friend, { backgroundColor: CAST[id].chip }, id === character && styles.friendOn]}
              >
                <Text style={styles.friendText}>{CAST[id].name}</Text>
              </Pressable>
            ))}
          </View>
        )}

        <View style={styles.bottom}>
          <TextInput
            value={typed}
            autoFocus={start.typed !== undefined}
            onChangeText={type}
            onSubmitEditing={submit}
            placeholder={`Type to ${c.name}`}
            placeholderTextColor="#7A6B99"
            returnKeyType="send"
            submitBehavior="submit"
            maxLength={300}
            accessibilityLabel={`Type to ${c.name}`}
            style={styles.input}
          />
          {typing ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={submit} style={[styles.pill, styles.send]}>
              <Text style={styles.pillText}>Send</Text>
            </Pressable>
          ) : (
            <View style={styles.talkBlock}>
              <View style={styles.langs}>
                {(['en', 'ja'] as const).map((l) => (
                  <Pressable
                    key={l}
                    accessibilityRole="button"
                    accessibilityLabel={l === 'en' ? 'Listen for English' : 'Listen for Japanese'}
                    accessibilityState={{ selected: l === lang }}
                    hitSlop={{ top: 8, bottom: 4, left: 4, right: 4 }}
                    onPress={() => chooseLang(l)}
                    style={[styles.lang, l === lang && styles.langOn]}
                  >
                    <Text style={styles.langText}>{l === 'en' ? 'EN' : '日本'}</Text>
                  </Pressable>
                ))}
              </View>
              <TalkButton
                name={c.name}
                listening={round.at === 'listening'}
                onPress={() => dispatch({ type: 'press', lang })}
                onRelease={() => dispatch({ type: 'release' })}
                onSlideAway={() => dispatch({ type: 'slideAway' })}
              />
            </View>
          )}
        </View>
        </View>
      </KeyboardAvoidingView>
      <VoicePicker open={picking} voice={voice} state={voiceNow} lang={lang} onPick={(v) => void pickVoice(v)} onClose={() => setPicking(false)} />
    </LinearGradient>
  );
}

function voiceLabel(voice: VoiceId | null, s: VoiceState): string {
  if (s.state === 'downloading') return `Voice ${Math.round(s.progress * 100)}%`;
  if (s.state === 'loading') return 'Voice…';
  if (s.state === 'error') return 'Voice: retry';
  return voice ? 'Voice' : 'Get my voice';
}

/** What she is saying; the newest words stay in view. */
function Words({ text }: { text: string }) {
  const scroll = useRef<ScrollView>(null);
  return (
    <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
      <Text style={styles.words}>{text}</Text>
    </ScrollView>
  );
}

interface TalkProps {
  name: string;
  listening: boolean;
  onPress: () => void;
  onRelease: () => void;
  onSlideAway: () => void;
}

function TalkButton({ name, listening, onPress, onRelease, onSlideAway }: TalkProps) {
  const from = useRef({ x: 0, y: 0 });
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Hold to talk to ${name}`}
      accessibilityHint="Slide away to cancel"
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent: e }: GestureResponderEvent) => {
        from.current = { x: e.pageX, y: e.pageY };
        onPress();
      }}
      onResponderMove={({ nativeEvent: e }: GestureResponderEvent) => {
        if (Math.hypot(e.pageX - from.current.x, e.pageY - from.current.y) > SLIDE_AWAY) onSlideAway();
      }}
      onResponderRelease={onRelease}
      onResponderTerminate={onSlideAway}
      style={[styles.talk, listening && styles.talkOn]}
    >
      <View style={styles.micHead} />
      <View style={styles.micCup} />
      <View style={styles.micStem} />
    </View>
  );
}

const raised = { boxShadow: `0 4px 0 ${INK}` } as const;
const outline = { borderWidth: 3, borderColor: INK } as const;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, zIndex: 1 },
  pill: { height: 44, borderRadius: 22, paddingHorizontal: 14, backgroundColor: '#fff', justifyContent: 'center', ...outline },
  voice: { ...raised },
  pillText: { fontFamily: BLACK, fontSize: 13, color: INK },
  stage: { flex: 1, minHeight: 110 },
  box: { height: 124, marginHorizontal: 16, backgroundColor: '#fff', borderRadius: 18, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 10, boxShadow: `0 5px 0 ${INK}`, ...outline },
  boxSmall: { height: 84 },
  tag: { position: 'absolute', left: 14, top: -17, height: 30, paddingHorizontal: 16, borderRadius: 15, justifyContent: 'center', ...outline },
  tagText: { fontFamily: BLACK, fontSize: 14, lineHeight: 20, color: INK },
  words: { fontFamily: BLACK, fontSize: 18, lineHeight: 25, color: INK },
  note: { fontFamily: BOLD, fontSize: 13, lineHeight: 18, color: INK },
  cast: { flexDirection: 'row', gap: 8, marginTop: 18, marginHorizontal: 16 },
  friend: { flex: 1, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...outline, ...raised },
  friendOn: { backgroundColor: YELLOW },
  friendText: { fontFamily: BLACK, fontSize: 14, color: INK },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, marginTop: 16, marginHorizontal: 16 },
  input: { flex: 1, height: 54, borderRadius: 27, backgroundColor: '#fff', paddingHorizontal: 18, fontFamily: BOLD, fontSize: 16, color: INK, ...outline, ...raised },
  send: { height: 54, borderRadius: 27, backgroundColor: YELLOW, ...raised },
  talkBlock: { alignItems: 'center', gap: 6 },
  langs: { flexDirection: 'row', borderRadius: 16, backgroundColor: '#fff', overflow: 'hidden', ...outline },
  lang: { height: 28, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  langOn: { backgroundColor: YELLOW },
  langText: { fontFamily: BLACK, fontSize: 13, lineHeight: 18, color: INK },
  talk: { width: 84, height: 84, borderRadius: 42, borderWidth: 4, borderColor: INK, backgroundColor: LILAC, alignItems: 'center', justifyContent: 'center', boxShadow: `0 6px 0 ${INK}` },
  talkOn: { backgroundColor: '#FF9CC4', transform: [{ translateY: 4 }] },
  micHead: { width: 14, height: 24, borderRadius: 7, borderWidth: 3, borderColor: INK },
  micCup: { position: 'absolute', top: 32, width: 26, height: 20, borderWidth: 3, borderTopWidth: 0, borderColor: INK, borderBottomLeftRadius: 13, borderBottomRightRadius: 13 },
  micStem: { width: 3, height: 7, marginTop: 5, backgroundColor: INK },
});
