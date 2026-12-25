import { useURL } from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import type { Mode } from './src/behaviour/performer';
import type { CharacterId } from './src/character/types';
import { BenchScreen, type BenchStart } from './src/screens/BenchScreen';

export default function App() {
  const url = useURL();
  const start = __DEV__ && url ? benchStart(url) : undefined;
  return (
    <>
      <StatusBar hidden />
      <BenchScreen key={url} start={start} />
    </>
  );
}

/** Development only: opens the bench in a given state, so a simulator can be driven without touching it. */
function benchStart(url: string): BenchStart | undefined {
  const query = url.split('/--/bench?')[1];
  if (!query) return undefined;
  const q = Object.fromEntries(query.split('&').map((p) => p.split('=')));
  return { character: q.character as CharacterId, pose: q.pose, angle: Number(q.angle ?? 0.1), compare: q.compare === '1', alive: q.alive as Mode };
}
