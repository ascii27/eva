import { describe, expect, it } from '@jest/globals';
import { ago, ANNOUNCED_FRESH_MS, ANNOUNCED_MAX, announcedNote, remember, withAnnounced } from '../announced';

const Q = 'Michael, the desk test has a question: which colour should it pick? Red, green, blue, or nothing arrived?';

describe('remember', () => {
  it('appends, keeping the newest past the cap', () => {
    let list = remember([], 'one', 1);
    for (let i = 2; i <= ANNOUNCED_MAX + 2; i++) list = remember(list, `n${i}`, i);
    expect(list).toHaveLength(ANNOUNCED_MAX);
    expect(list[list.length - 1]).toEqual({ text: `n${ANNOUNCED_MAX + 2}`, at: ANNOUNCED_MAX + 2 });
  });

  it('ignores blank text (a [[look]] that was only the token)', () => {
    expect(remember([], '   ', 1)).toEqual([]);
  });
});

describe('ago', () => {
  it('reads like speech', () => {
    expect(ago(3_000)).toBe('just now');
    expect(ago(41_000)).toBe('about 40 seconds ago');
    expect(ago(170_000)).toBe('about 3 minutes ago');
  });
});

describe('announcedNote', () => {
  it('carries a question spoken moments ago into the next turn (ASC-97)', () => {
    const note = announcedNote(remember([], Q, 1_000), 41_000);
    expect(note).toContain(`"${Q}"`);
    expect(note).toContain('about 40 seconds ago');
    expect(note).toContain('his answer');
    expect(withAnnounced('Blue', note)).toMatch(/\]\n\nBlue$/);
  });

  it('is null once the announcement is stale', () => {
    expect(announcedNote(remember([], Q, 0), ANNOUNCED_FRESH_MS + 1)).toBeNull();
    expect(announcedNote(remember([], Q, 0), ANNOUNCED_FRESH_MS)).not.toBeNull();
  });

  it('keeps only the fresh ones, in the order spoken', () => {
    let list = remember([], 'old news', 0);
    list = remember(list, 'alpha', ANNOUNCED_FRESH_MS);
    list = remember(list, 'bravo', ANNOUNCED_FRESH_MS + 10_000);
    const note = announcedNote(list, ANNOUNCED_FRESH_MS + 20_000)!;
    expect(note).not.toContain('old news');
    expect(note.indexOf('alpha')).toBeLessThan(note.indexOf('bravo'));
  });

  it('is null with nothing announced, and leaves the text alone', () => {
    expect(announcedNote([], 5)).toBeNull();
    expect(withAnnounced('what time is it', null)).toBe('what time is it');
  });
});
