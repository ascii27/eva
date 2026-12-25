import { MPLUSRounded1c_700Bold } from '@expo-google-fonts/m-plus-rounded-1c/700Bold';
import { MPLUSRounded1c_900Black } from '@expo-google-fonts/m-plus-rounded-1c/900Black';
import { useFonts } from 'expo-font';
import { useKeepAwake } from 'expo-keep-awake';
import { useURL } from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Mode } from './src/behaviour/performer';
import type { CharacterId } from './src/character/types';
import { BenchScreen, type BenchStart } from './src/screens/BenchScreen';
import { HomeScreen, type HomeStart } from './src/screens/HomeScreen';

export default function App() {
  useKeepAwake();
  const [fonts, fontError] = useFonts({ MPLUSRounded1c_700Bold, MPLUSRounded1c_900Black });
  const [bench, setBench] = useState(false);
  const url = useURL();
  const link = __DEV__ && url ? benchStart(url) : undefined;
  const home = __DEV__ && url ? (query(url, 'home') as HomeStart | undefined) : undefined;
  if (!fonts && !fontError) return null;
  return (
    <SafeAreaProvider>
      <StatusBar hidden />
      {bench || link ? (
        <BenchScreen key={url} start={link} onClose={() => setBench(false)} />
      ) : (
        <HomeScreen key={url} start={home} onBench={() => setBench(true)} />
      )}
    </SafeAreaProvider>
  );
}

/** Development only: links that open a screen in a given state, so a simulator can be driven without touching it. */
function query(url: string, screen: string): Record<string, string> | undefined {
  const q = url.split(`/--/${screen}?`)[1];
  return q === undefined ? undefined : Object.fromEntries(q.split('&').map((p) => p.split('=').map(decodeURIComponent)));
}

function benchStart(url: string): BenchStart | undefined {
  const q = query(url, 'bench');
  return q && { character: q.character as CharacterId, pose: q.pose, angle: Number(q.angle ?? 0.1), compare: q.compare === '1', alive: q.alive as Mode, minutes: Number(q.minutes ?? 0) };
}
