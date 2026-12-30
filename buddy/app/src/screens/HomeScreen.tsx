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
import { Link } from '../gateway/link';
import type { LineId } from '../gateway/wire';
import { remember, remembered } from '../remembered';
import { chosenVoice, loadVoice, voiceState, type VoiceState } from '../speech/kokoro';
import { listen, type Blocked, type Lang, type Listening } from '../speech/listen';
import { sayLive } from '../speech/live';
import { mouthNow, say, type SayHandlers, type Speaking } from '../speech/say';
import type { VoiceId } from '../speech/voices';
import { Answers } from './answers';
import { fixedLine, helloFrom } from './lines';
import { dialogue, next, type RoundEffect, type RoundEvent, type RoundState } from './round';
import { talkTimes } from './stats';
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

/** What is typed says for itself which language it is. */
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;
const LINES: Partial<Record<RoundEffect, LineId>> = { sayLost: 'lost', sayAsleep: 'asleep', sayLimit: 'limit', sayMuddled: 'muddled' };

/** One count for as long as the app runs, so that no late answer has the number of a newer question. */
let questions = 0;

interface HomeProps {
  /** Null only in development, from a link: nobody answers. */
  token: string | null;
  start?: HomeStart;
  onBench: () => void;
  /** The gateway does not know this phone any more. */
  onRefused: () => void;
}

export function HomeScreen({ token, start = {}, onBench, onRefused }: HomeProps) {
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
  const link = useRef<Link | null>(null);
  /** When she let go of the button, until her answer is heard. */
  const letGo = useRef<number | null>(null);
  /** The language spoken last: her own lines are in it. */
  const spokenIn = useRef<Lang>('en');
  const typedLast = useRef('');

  const acting = (onDone: (spoken: boolean) => void): SayHandlers => {
    const p = performer.current;
    setShown('');
    return {
      onStart: () => p.setMode('talk'),
      onCue: (cue) => p.act(cue),
      onWords: (words) => {
        setShown(words);
        p.saying(words);
      },
      onDone,
    };
  };
  const speak = (raw: string) => {
    const hadVoice = voiceState().state === 'ready';
    speaking.current = say(raw, acting((spoken) => {
      if (hadVoice && !spoken) setNote('I lost my voice.');
      dispatch({ type: 'done' });
    }));
  };
  const answers = useRef<Answers>(null!);
  answers.current ??= new Answers({
    line: () => link.current,
    on: (e) => send.current(e),
    slow: () => setShown('Hmm, let me think…'),
    speak: () => {
      const how = acting((spoken) => {
        if (!spoken) setNote('I lost my voice.');
        answers.current.spoken();
      });
      const { current: s } = state;
      const live = sayLive({
        ...how,
        onStart: () => {
          how.onStart();
          if (letGo.current === null || s.at !== 'talking' || !s.id) return;
          const ms = Date.now() - letGo.current;
          letGo.current = null;
          talkTimes.add(ms);
          link.current?.timing(s.id, ms);
        },
      });
      speaking.current = live;
      return live;
    },
  });

  const reaction = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ask = (q: Extract<RoundState, { at: 'waiting' }>) => {
    const { text } = q;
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
    if (reacts) reaction.current = setTimeout(() => state.current.at === 'waiting' && p.setMode('think'), 1300);
    spokenIn.current = q.lang;
    answers.current.ask(q);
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
          onEnd: (text) => dispatch({ type: 'final', id: ++questions, text }),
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
        if (now.at === 'waiting') ask(now);
        return;
      case 'cancel':
        answers.current.cancel();
        return;
      case 'sayAsleep':
        // What she typed was never sent: it is still hers.
        setTyped((now) => now || typedLast.current);
    }
    const line = LINES[effect];
    if (!line) return;
    dispatch({ type: 'greet' });
    speak(fixedLine(line, spokenIn.current));
  };

  const dispatch = (e: RoundEvent) => {
    const before = state.current;
    const step = next(before, e);
    if (step.state === before && !step.effects.length) return;
    state.current = step.state;
    setRound(step.state);
    if (step.state.at !== before.at || step.effects.includes('ask')) {
      clearTimeout(reaction.current);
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
    characterNow.current = id;
    link.current?.hello();
    greet(id);
  };

  /** The latest choice wins. True when it is the voice she now has. */
  const wanted = useRef<VoiceId | null>(null);
  const giveVoice = useCallback(async (v: VoiceId): Promise<boolean> => {
    wanted.current = v;
    setVoice(v);
    const loading = loadVoice(v, setVoiceNow);
    // The gateway need not make sound for a phone that has another voice.
    link.current?.hello();
    const got = await loading;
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

  const refused = useRef(onRefused);
  refused.current = onRefused;
  useEffect(() => {
    if (!token) return;
    const line = new Link({
      token,
      // Her own voice comes from the gateway, unless another was chosen for this phone.
      hello: () => ({ type: 'hello', character: characterNow.current, ownVoice: (chosenVoice() ?? 'buddy') === 'buddy' }),
      on: {
        state: (s) => {
          answers.current.state(s);
          if (s === 'refused') refused.current();
        },
        message: (m) => answers.current.message(m),
        sound: (id, n, pcm) => answers.current.sound(id, n, pcm),
      },
    });
    link.current = line;
    line.open();
    return () => {
      line.close();
      link.current = null;
    };
  }, [token]);

  useEffect(() => {
    const p = performer.current;
    p.onSay = (line) => {
      if (state.current.at === 'idle') setShown(line);
    };
    void remembered.lang().then((l) => {
      setLang(l);
      spokenIn.current = l;
    });
    void remembered.voice().then((v) => v && giveVoice(v));
    if (start.send) sendTyped.current(start.send);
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

  const sendTyped = useRef((text: string) => {
    typedLast.current = text;
    letGo.current = null;
    send.current({ type: 'send', id: ++questions, text, lang: JAPANESE.test(text) ? 'ja' : 'en' });
  });
  const type = (text: string) => {
    if (!typed && text) link.current?.wake();
    setTyped(text);
    performer.current.typing(text);
  };
  const submit = () => {
    if (!typed.trim()) return;
    type('');
    sendTyped.current(typed);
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
                onPress={() => {
                  typedLast.current = '';
                  letGo.current = null;
                  dispatch({ type: 'press', lang });
                  link.current?.wake();
                }}
                onRelease={() => {
                  letGo.current = Date.now();
                  dispatch({ type: 'release' });
                }}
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
    // The note under it takes a line away, so its own size counts too.
    <ScrollView
      ref={scroll}
      style={styles.fill}
      onLayout={() => scroll.current?.scrollToEnd({ animated: false })}
      onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
    >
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
