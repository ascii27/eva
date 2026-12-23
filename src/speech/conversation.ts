// Pure follow-up window policy for continuous conversation mode — no React.
// useEcho consults decideNext at each round boundary; the window deadline is
// enforced lazily there (the command STT profile self-terminates after ~3s of
// silence, so every empty session end is a natural clock-check point).

export const FOLLOWUP_WINDOW_MS = 10_000;

/** Epoch-ms deadline for the follow-up window; null = no window open. */
export type ConvWindow = number | null;

export type RoundOutcome = 'reply-delivered' | 'empty-listen' | 'ask-failed';

/**
 * What Eva is saying when she speaks first. A `message` (a Slack push, an
 * errand answer) opens the follow-up mic so it can be answered without "Hey
 * Eva"; a `greeting` ("Good morning.", "Welcome back.") asks nothing, so the mic
 * stays shut and the room isn't transcribed after it (ASC-221).
 */
export type AnnounceKind = 'message' | 'greeting';

export function listensAfterAnnounce(kind: AnnounceKind): boolean {
  return kind !== 'greeting';
}

export interface ConvDecision {
  next: 'listen-again' | 'end';
  window: ConvWindow;
}

/**
 * `windowMs` is the follow-up window's length, learned from corrections
 * (closing.ts); it only matters when a reply opens or refreshes the window.
 */
export function decideNext(
  outcome: RoundOutcome,
  now: number,
  window: ConvWindow,
  windowMs: number = FOLLOWUP_WINDOW_MS,
): ConvDecision {
  switch (outcome) {
    case 'reply-delivered':
      // Always open/refresh — a window that lapsed during a long think is
      // revived by the reply; mid-exchange the deadline is dormant.
      return { next: 'listen-again', window: now + windowMs };
    case 'empty-listen':
      // Silence re-listens but never extends the deadline.
      if (window !== null && now < window) return { next: 'listen-again', window };
      return { next: 'end', window: null };
    case 'ask-failed':
      // The error line already speaks; re-opening the mic would loop failures.
      return { next: 'end', window: null };
  }
}
