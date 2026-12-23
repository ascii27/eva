// Matching short Japanese phrases (ASC-204) — no React, unit-tested.
//
// Japanese has no spaces, so the whole-word matching the English readers rely
// on can't work, and plain substring matching is unsafe: ううん (no) contains
// うん (yes). So an utterance counts only when it is made up *entirely* of
// known phrases, which is also what "whole utterances only" already means.

/** Drops spaces and punctuation, and folds full-width and half-width forms. */
export function normalizeJa(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s、。，．,.!?！？・…「」『』~〜]+/g, '');
}

/**
 * `text` cut into phrases from `pieces`, longest first, or null when any part
 * of it is something else. `text` must be normalized already.
 */
export function segment(text: string, pieces: readonly string[]): string[] | null {
  const sorted = [...pieces].sort((a, b) => b.length - a.length);
  // Positions already known to lead nowhere, so a long ramble stays cheap.
  const dead = new Set<number>();
  const from = (i: number): string[] | null => {
    if (i === text.length) return [];
    if (dead.has(i)) return null;
    for (const p of sorted) {
      if (!text.startsWith(p, i)) continue;
      const rest = from(i + p.length);
      if (rest) return [p, ...rest];
    }
    dead.add(i);
    return null;
  };
  return text ? from(0) : null;
}
