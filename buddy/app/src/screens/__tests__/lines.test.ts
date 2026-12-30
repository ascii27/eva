import { expect, test } from '@jest/globals';
import { parseScript } from '../../behaviour/script';
import { CAST } from '../../character/cast';
import type { CharacterId } from '../../character/types';
import { ALL_LINES, fixedLine, helloFrom, replyTo } from '../lines';

test('every token in every line is a face or a gesture she has', () => {
  expect(ALL_LINES.length).toBeGreaterThanOrEqual(19);
  for (const line of ALL_LINES) {
    const { cues, text } = parseScript(line);
    expect([line, cues.length]).toEqual([line, line.match(/\[/g)!.length / 2]);
    expect(cues.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/[[\]]/);
  }
});

test('she answers what was said, and has something for anything else', () => {
  expect(replyTo('I got 100 on my test!')).toContain('You did it!');
  expect(replyTo('My friend was mean to me')).toContain('Mom or Dad');
  expect(replyTo('明日の持ち物は？')).toContain('体育');
  expect(new Set([0, 0.5, 0.99].map((r) => replyTo('purple', () => r))).size).toBe(3);
});

test('each one introduces herself', () => {
  for (const id of Object.keys(CAST) as CharacterId[]) expect(helloFrom(id)).toContain(`I'm ${CAST[id].name}!`);
});

test('what she says when something is wrong, in both languages, is recorded too', () => {
  for (const id of ['lost', 'asleep', 'limit', 'muddled'] as const) {
    expect(ALL_LINES).toContain(fixedLine(id, 'en'));
    expect(ALL_LINES).toContain(fixedLine(id, 'ja'));
    expect(fixedLine(id, 'ja')).toMatch(/[ぁ-ん]/);
  }
  expect(parseScript(fixedLine('lost', 'en')).text).toBe('Hm, I lost you. Say it again?');
});
