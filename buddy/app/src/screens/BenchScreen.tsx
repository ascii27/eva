// The workbench behind the "Test version" label: run the iPhone SE test, hear every voice, hold a character in any pose,
// and check the shader against warp.ts.
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { GESTURES, Performer, type Mode } from '../behaviour/performer';
import { AppState, Pressable, ScrollView, Share, StyleSheet, Text } from 'react-native';
import { CAST, WORLD } from '../character/cast';
import { FACES, NEUTRAL, type FaceName, type Pose } from '../character/pose';
import { Stage } from '../character/Stage';
import type { CharacterId, Scene } from '../character/types';
import { remember } from '../remembered';
import { lastTrouble, loadedVoice, loadVoice, tune, tuning, voiceState, type VoiceState } from '../speech/kokoro';
import { mouthNow, say } from '../speech/say';
import { recipeOf, VOICES, type Tuning } from '../speech/voices';
import { lastRun, runEndurance, type Endurance } from './endurance';
import { talkTimes } from './stats';
import { helloFrom, replyTo } from './lines';

/** The four poses the prototype's golden numbers were taken in, and every face. */
const POSES: Record<string, Partial<Pose>> = {
  rest: {},
  turned: { yaw: 0.7, pitch: -0.55, tilt: 0.12, lean: 0.05, hx: 3, hy: -4, by: -6, sq: 0.05, grow: 0.04, puff: 0.6 },
  ...FACES,
};
const ANGLES = [0, 0.1, 0.3, -0.3];
const TEST_MINUTES = 3;
/** Lines with the most feeling in them, and what a girl would say to hear each. */
const FEELING_LINES = [
  ['good news', 'I got 100 on my test!'],
  ['sad', 'My friend was mean to me'],
  ['story', 'Tell me a story'],
  ['bedtime', "I'm tired"],
] as const;
const MODES: Mode[] = ['idle', 'listen', 'think', 'talk'];

export interface BenchStart {
  character?: CharacterId;
  pose?: string;
  angle?: number;
  compare?: boolean;
  /** Let her move by herself, in this mode. */
  alive?: Mode;
  /** Run the test at once, for this many minutes. */
  minutes?: number;
}

export function BenchScreen({ start = {}, onClose }: { start?: BenchStart; onClose?: () => void }) {
  const [character, setCharacter] = useState<CharacterId>(start.character ?? 'luna');
  const [pose, setPose] = useState(start.pose ?? 'rest');
  const [angle, setAngle] = useState(start.angle ?? 0.1);
  const [compare, setCompare] = useState(start.compare ?? false);
  const [alive, setAlive] = useState<Mode | null>(start.alive ?? null);
  const c = CAST[character];
  const performer = useRef<Performer>(null!);
  if (!performer.current) {
    performer.current = new Performer(c);
    performer.current.mouth = mouthNow;
    if (start.alive) performer.current.setMode(start.alive);
    if (start.alive && start.pose) performer.current.wear(start.pose as FaceName, 600);
  }

  const scene = useRef<Scene>(null!);
  scene.current = {
    character: c,
    bend: {
      pose: { ...NEUTRAL, ...POSES[pose] },
      angles: c.parts.map((_, i) => (i % 2 ? -angle : angle)),
      breath: 0.5,
      t: 0,
      calm: 1,
    },
    blink: 1,
    bits: [],
    thinking: false,
    compare,
  };

  const [voice, setVoice] = useState<VoiceState>(voiceState);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [chosen, setChosen] = useState(loadedVoice);
  const [talked] = useState(talkTimes.report);
  const [tuned, setTuned] = useState(tuning);
  const test = useRef<(Pick<Endurance, 'stop'> & Partial<Endurance>) | null>(null);
  const speech = useRef<{ stop(): void } | null>(null);

  const runTest = (minutes: number) => {
    speech.current?.stop();
    setResult(null);
    setAlive('idle');
    test.current = runEndurance(minutes, performer.current, {
      onCharacter: pick,
      onProgress: setProgress,
      onDone: (text) => {
        test.current = null;
        setProgress(null);
        setResult(text);
      },
    });
  };
  const speakLine = (raw: string) => {
    const p = performer.current;
    setAlive('talk');
    speech.current = say(raw, {
      onStart: () => p.setMode('talk'),
      onCue: (cue) => p.act(cue),
      onWords: (words) => p.saying(words),
      onDone: () => p.setMode('idle'),
    });
  };
  const tryVoice = async (id: (typeof VOICES)[number]['id']) => {
    speech.current?.stop();
    const got = await loadVoice(id, setVoice);
    setChosen(got);
    setTuned(tuning());
    if (got === id) await remember.voice(id);
  };

  const nudge = (what: keyof Tuning, by: number, min: number, max: number) => {
    tune({ [what]: Math.min(max, Math.max(min, Number((tuning()[what] + by).toFixed(2)))) });
    setTuned(tuning());
    // A new mix is a new voice to Kokoro.
    if (what === 'share' && chosen) void tryVoice(chosen);
  };

  useEffect(() => {
    if (start.minutes) runTest(start.minutes);
    else void lastRun().then(setResult);
    // The home screen may have begun loading a voice, and is the one told how it goes.
    const poll = setInterval(() => {
      setVoice(voiceState());
      if (voiceState().state !== 'ready') return;
      setChosen(loadedVoice());
      setTuned(tuning());
    }, 1000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'background') return;
      test.current?.stop();
      speech.current?.stop();
    });
    return () => {
      clearInterval(poll);
      sub.remove();
      test.current?.stop();
      speech.current?.stop();
    };
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  const pick = (id: CharacterId) => {
    setCharacter(id);
    performer.current.setCharacter(CAST[id]);
  };
  const live = (m: Mode) => {
    setAlive(m === alive ? null : m);
    performer.current.setMode(m);
  };
  /** Alive, a pose is an expression she wears for a while. */
  const hold = (p: string) => {
    setPose(p);
    if (p in FACES) performer.current.wear(p as FaceName, 4);
  };

  const recipe = chosen && recipeOf(chosen);
  const mix = recipe && recipe.b ? recipe : null;
  const world = WORLD[c.world];
  return (
    <LinearGradient colors={[world[0], world[1]]} style={styles.screen}>
      <Stage
        character={character}
        onFrame={(dt) => {
          test.current?.onFrame?.(dt);
          return alive ? performer.current.frame(dt) : scene.current;
        }}
        onLag={test.current?.onLag}
        onTouch={(e) => performer.current.touch(e)}
        style={styles.stage}
      />
      <ScrollView style={styles.controls} contentContainerStyle={styles.wrap}>
        {onClose && <Chip label="Close" on={false} press={onClose} />}
        {progress ? (
          <Chip label={`Stop the test (${progress})`} on press={() => test.current?.stop()} />
        ) : (
          <Chip label={`Run the test (${TEST_MINUTES} min)`} on={false} press={() => voiceState().state === 'ready' && runTest(TEST_MINUTES)} />
        )}
        {!progress && voice.state !== 'ready' && (
          <Text style={styles.result}>
            {`She has no voice yet, so the test cannot start. Pick one below and wait for "ready".${lastTrouble() ? `\n${lastTrouble()}` : ''}`}
          </Text>
        )}
        {talked && <Text style={styles.result}>{talked}</Text>}
        {talked && <Chip label="Send the times" on={false} press={() => void Share.share({ message: talked }).catch(() => {})} />}
        {result && <Text style={styles.result}>{result}</Text>}
        {result && <Chip label="Send the numbers" on={false} press={() => void Share.share({ message: result }).catch(() => {})} />}
        {!progress && (
          <>
            <Text style={styles.heading}>{`Voice: ${voice.state}${voice.state === 'downloading' ? ` ${Math.round(voice.progress * 100)}%` : ''}`}</Text>
            {VOICES.map((v) => (
              <Chip key={v.id} label={v.label} on={v.id === chosen} press={() => void tryVoice(v.id)} />
            ))}
            <Text style={styles.heading}>{`Speed ${tuned.speed.toFixed(2)}, pitch +${tuned.cents}, feeling ${Math.round(tuned.feeling * 100)}%${mix ? `, ${Math.round(tuned.share * 100)}% ${mix.a} + ${mix.b}` : ''}`}</Text>
            <Chip label="Slower" on={false} press={() => nudge('speed', -0.04, 0.8, 1.4)} />
            <Chip label="Faster" on={false} press={() => nudge('speed', 0.04, 0.8, 1.4)} />
            <Chip label="Lower" on={false} press={() => nudge('cents', -50, 0, 600)} />
            <Chip label="Higher" on={false} press={() => nudge('cents', 50, 0, 600)} />
            <Chip label="Less feeling" on={false} press={() => nudge('feeling', -0.25, 0, 1.5)} />
            <Chip label="More feeling" on={false} press={() => nudge('feeling', 0.25, 0, 1.5)} />
            {mix && <Chip label={`More ${mix.a}`} on={false} press={() => nudge('share', 0.1, 0, 1)} />}
            {mix && <Chip label={`More ${mix.b}`} on={false} press={() => nudge('share', -0.1, 0, 1)} />}
            <Chip label="Say English" on={false} press={() => speakLine(helloFrom(character))} />
            {FEELING_LINES.map(([label, asked]) => (
              <Chip key={label} label={`Say ${label}`} on={false} press={() => speakLine(replyTo(asked))} />
            ))}
            <Chip label="Say Japanese" on={false} press={() => speakLine(replyTo('明日'))} />
          </>
        )}
        <Text style={styles.heading}>Poses</Text>
        <Chip label="Compare" on={compare} press={() => setCompare(!compare)} />
        {(Object.keys(CAST) as CharacterId[]).map((id) => (
          <Chip key={id} label={CAST[id].name} on={id === character} press={() => pick(id)} />
        ))}
        {MODES.map((m) => (
          <Chip key={m} label={`alive: ${m}`} on={m === alive} press={() => live(m)} />
        ))}
        {alive && GESTURES.map((g) => <Chip key={g} label={g} on={false} press={() => performer.current.gesture(g)} />)}
        {ANGLES.map((a) => (
          <Chip key={a} label={`parts ${a}`} on={a === angle} press={() => setAngle(a)} />
        ))}
        {Object.keys(POSES).map((p) => (
          <Chip key={p} label={p} on={p === pose} press={() => hold(p)} />
        ))}
      </ScrollView>
    </LinearGradient>
  );
}

function Chip({ label, on, press }: { label: string; on: boolean; press: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} style={[styles.chip, on && styles.on]}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: 24 },
  stage: { height: 330 },
  controls: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  chip: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 2, borderColor: '#2B1B4D', paddingHorizontal: 12, paddingVertical: 8 },
  on: { backgroundColor: '#FFD86B' },
  heading: { width: '100%', fontSize: 16, fontWeight: '800', color: '#2B1B4D', backgroundColor: '#fff', padding: 6 },
  result: { width: '100%', fontSize: 17, lineHeight: 24, fontWeight: '700', color: '#2B1B4D', backgroundColor: '#fff', padding: 10 },
  text: { color: '#2B1B4D', fontWeight: '700' },
});
