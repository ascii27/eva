// The workbench behind the "Test version" label: hold a character in any pose, and check the shader against warp.ts.
import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useState } from 'react';
import { Performer, type Gesture, type Mode } from '../behaviour/performer';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { CAST, WORLD } from '../character/cast';
import { FACES, NEUTRAL, type FaceName, type Pose } from '../character/pose';
import { Stage } from '../character/Stage';
import type { CharacterId, Scene } from '../character/types';

/** The four poses the prototype's golden numbers were taken in, and every face. */
const POSES: Record<string, Partial<Pose>> = {
  rest: {},
  turned: { yaw: 0.7, pitch: -0.55, tilt: 0.12, lean: 0.05, hx: 3, hy: -4, by: -6, sq: 0.05, grow: 0.04, puff: 0.6 },
  ...FACES,
};
const ANGLES = [0, 0.1, 0.3, -0.3];
const MODES: Mode[] = ['idle', 'listen', 'think', 'talk'];
const GESTURES: Gesture[] = ['wave', 'clap', 'palm', 'palm2', 'both', 'stretch', 'hum', 'peek', 'hair'];

export interface BenchStart {
  character?: CharacterId;
  pose?: string;
  angle?: number;
  compare?: boolean;
  /** Let her move by herself, in this mode. */
  alive?: Mode;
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

  const world = WORLD[c.world];
  return (
    <LinearGradient colors={[world[0], world[1]]} style={styles.screen}>
      <Stage
        character={character}
        onFrame={(dt) => (alive ? performer.current.frame(dt) : scene.current)}
        onTouch={(e) => performer.current.touch(e)}
        style={styles.stage}
      />
      <ScrollView style={styles.controls} contentContainerStyle={styles.wrap}>
        {onClose && <Chip label="Close" on={false} press={onClose} />}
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
  text: { color: '#2B1B4D', fontWeight: '700' },
});
