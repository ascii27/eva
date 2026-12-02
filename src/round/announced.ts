// What Eva said unprompted, carried into the next turn — no React, unit-tested.
//
// ASC-97. A proactive message is spoken by the device, not by a brain: hermes
// posts in #eva-direct, the desk announces it, and the follow-up mic opens. But
// the brain that answers the next turn never saw it. The hermes brain's
// transcript is a different server-side session from the Slack one that wrote
// the message, and the local and realtime brains only know the turns they
// answered. So Agent Works' "which colour, red, green or blue?" was read
// aloud, Michael said "Blue", and Eva asked whether blue was for her face.
//
// So the device remembers what it announced and hands it to the next turn as a
// note in front of what he said. Once only: the local and realtime brains keep
// the note in their history and hermes in its transcript, so a second copy
// would read as a second announcement. And only for a few minutes: an answer
// comes straight after the question, and a question from an hour ago glued to
// an unrelated turn would make her see answers everywhere.
//
// The Slack brain is left out on purpose: there a follow-up is posted in the
// announced message's own thread, which is already all the context it needs.

/** How long an announcement stays the context for the next turn. */
export const ANNOUNCED_FRESH_MS = 5 * 60_000;

/** Most announcements carried at once; a drained backlog can be several. */
export const ANNOUNCED_MAX = 3;

export interface Announced {
  /** What was spoken, already flattened for speech. */
  text: string;
  at: number;
}

/** Add an announcement, oldest dropped past the cap. Blank text is not one. */
export function remember(list: readonly Announced[], text: string, at: number): Announced[] {
  const t = text.trim();
  if (!t) return [...list];
  return [...list, { text: t, at }].slice(-ANNOUNCED_MAX);
}

/** "just now", "about 40 seconds ago", "about 3 minutes ago". */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 15) return 'just now';
  if (s < 90) return `about ${Math.round(s / 5) * 5} seconds ago`;
  return `about ${Math.round(s / 60)} minutes ago`;
}

/**
 * The note for the next turn, from the announcements still fresh at `now`, or
 * null when there are none. The caller clears its list after taking it, fresh
 * or not: a stale one is never going to be relevant again.
 */
export function announcedNote(list: readonly Announced[], now: number): string | null {
  const fresh = list.filter((a) => now - a.at >= 0 && now - a.at <= ANNOUNCED_FRESH_MS);
  if (!fresh.length) return null;
  const said = fresh.map((a) => `${ago(now - a.at)}, you said: "${a.text}"`).join('\n');
  return (
    `[A note from the desk device, not from Michael. Without being asked, you said this aloud at the desk, from a message sent to it:\n${said}\n` +
    `If what he says next answers or replies to that, it is his answer to it: act on it as one, and don't ask him what he means.]`
  );
}

/** What he said, with the note in front of it when there is one. */
export function withAnnounced(text: string, note: string | null): string {
  return note ? `${note}\n\n${text}` : text;
}
