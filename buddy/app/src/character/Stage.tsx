// The stage as a React component: a graphics view, one frame loop, and touches in stage units.
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { useEffect, useRef } from 'react';
import { AppState, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import { stagePlacement } from './placement';
import { createRenderer, type Renderer } from './renderer';
import type { CharacterId, Scene, TouchEvent2 } from './types';

interface Props {
  character: CharacterId;
  /** Called once a frame with the seconds since the last one; returns what to draw. */
  onFrame: (dt: number) => Scene;
  onTouch: (e: TouchEvent2) => void;
  /** For the bench: told once a second how many ms the graphics queue is behind. Asking costs that wait. */
  onLag?: (ms: number) => void;
  /** For the bench: draw every nth frame of the screen's 60; 0 draws none. */
  every?: number;
  style?: StyleProp<ViewStyle>;
}

const EVERYONE: CharacterId[] = ['luna', 'mochi', 'spark', 'stella'];

export function Stage({ character, onFrame, onTouch, onLag, every = 1, style }: Props) {
  const renderer = useRef<Renderer | null>(null);
  const size = useRef({ w: 1, h: 1 });
  const frame = useRef(0);
  const last = useRef(0);
  const asked = useRef(0);
  const finger = useRef({ x: 0, y: 0 });
  // The loop outlives any one render, so it reads the latest props from here.
  const live = useRef({ character, onFrame, onTouch, onLag, every });
  live.current = { character, onFrame, onTouch, onLag, every };

  const stop = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  };
  const start = () => {
    if (frame.current || !renderer.current || AppState.currentState !== 'active') return;
    last.current = 0;
    let n = 0;
    const tick = (now: number) => {
      frame.current = requestAnimationFrame(tick);
      if (live.current.every === 0 || n++ % live.current.every) return;
      const dt = last.current ? (now - last.current) / 1000 : 1 / 60;
      last.current = now;
      renderer.current?.draw(live.current.onFrame(dt));
      if (live.current.onLag && now - asked.current > 1000 && AppState.currentState === 'active') {
        asked.current = now;
        live.current.onLag(renderer.current?.lag() ?? 0);
      }
      // The simulator draws in software, slower than JavaScript asks it to, and expo-gl queues every frame: without this
      // wait the picture falls further behind each second. Never on a phone; see Renderer.lag.
      if (__DEV__) renderer.current?.lag();
    };
    frame.current = requestAnimationFrame(tick);
  };

  const created = (gl: ExpoWebGLRenderingContext) => {
    const r = createRenderer(gl);
    renderer.current = r;
    r.resize(size.current.w, size.current.h);
    // Hers first, then the others, so that changing character is instant.
    const first = live.current.character;
    void (async () => {
      for (const id of [first, ...EVERYONE.filter((c) => c !== first)]) {
        try {
          await r.setCharacter(id);
        } catch (e) {
          console.warn(`[stage] could not load ${id}: ${String(e)}`);
        }
      }
    })();
    start();
  };

  useEffect(() => {
    renderer.current?.setCharacter(character).catch(() => {}); // already reported when it first loaded
  }, [character]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => {
      sub.remove();
      stop();
      renderer.current?.dispose();
      renderer.current = null;
    };
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  const touch = (kind: TouchEvent2['kind']) => (e: GestureResponderEvent) => {
    const p = stagePlacement(size.current.w, size.current.h);
    const x = (e.nativeEvent.locationX - p.x) / p.scale;
    const y = (e.nativeEvent.locationY - p.y) / p.scale;
    const from = kind === 'down' ? { x, y } : finger.current;
    finger.current = { x, y };
    live.current.onTouch({ kind, x, y, dx: x - from.x, dy: y - from.y });
  };

  return (
    <View
      style={style}
      onLayout={({ nativeEvent: { layout } }) => {
        size.current = { w: layout.width, h: layout.height };
        renderer.current?.resize(layout.width, layout.height);
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={touch('down')}
      onResponderMove={touch('move')}
      onResponderRelease={touch('up')}
      onResponderTerminate={touch('up')}
    >
      <GLView style={{ flex: 1 }} msaaSamples={4} onContextCreate={created} pointerEvents="none" />
    </View>
  );
}
