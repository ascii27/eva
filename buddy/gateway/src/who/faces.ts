/** The faces the app can draw (buddy/app/src/character/pose.ts). */
export const FACES = [
  'calm', 'happy', 'joy', 'excited', 'surprised', 'sad', 'care', 'curious', 'think', 'shy', 'proud', 'pout', 'sleepy', 'wink',
] as const;
export type Face = (typeof FACES)[number];

/** The face named by a token's inside, "face joy". */
export function faceIn(token: string): Face | null {
  const name = /^\s*face\s+(\w+)\s*$/.exec(token)?.[1];
  return FACES.find((f) => f === name) ?? null;
}
