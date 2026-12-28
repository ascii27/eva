// How Fish is asked for each face. Also used by the app's scripts/record.mjs, so her recorded lines and her live ones
// sound alike.
import { FACES, type Face } from '../who/faces.ts';

export const CUES: Record<Face, string> = {
  calm: '[calm]', happy: '[happy]', joy: '[delighted]', excited: '[very excited]', surprised: '[surprised]',
  sad: '[sad][soft tone]', care: '[empathetic][soft tone]', curious: '[curious]', think: '[uncertain]',
  shy: '[embarrassed][soft tone]', proud: '[proud]', pout: '[disappointed]', sleepy: '[yawning]', wink: '[playful]',
};

export function cueFor(face: string | null): string {
  const known = FACES.find((f) => f === face);
  return known ? CUES[known] : '';
}
