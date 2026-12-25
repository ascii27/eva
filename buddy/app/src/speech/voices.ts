// The voices she can have: the eight English ones Kokoro ships.
export type VoiceId = 'heart' | 'river' | 'sarah' | 'adam' | 'michael' | 'santa' | 'emma' | 'daniel';

export interface Voice {
  id: VoiceId;
  label: string;
  accent: 'American' | 'British';
  /** Passed a listening test in Japanese. Heart did in Eva; the others have not been heard yet. */
  japanese: boolean;
}

export const VOICES: readonly Voice[] = [
  { id: 'heart', label: 'Heart', accent: 'American', japanese: true },
  { id: 'river', label: 'River', accent: 'American', japanese: false },
  { id: 'sarah', label: 'Sarah', accent: 'American', japanese: false },
  { id: 'adam', label: 'Adam', accent: 'American', japanese: false },
  { id: 'michael', label: 'Michael', accent: 'American', japanese: false },
  { id: 'santa', label: 'Santa', accent: 'American', japanese: false },
  { id: 'emma', label: 'Emma', accent: 'British', japanese: false },
  { id: 'daniel', label: 'Daniel', accent: 'British', japanese: false },
];
