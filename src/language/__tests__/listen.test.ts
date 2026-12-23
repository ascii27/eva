import { describe, expect, it } from '@jest/globals';
import { JAPANESE_NOTE, languageReply, readLanguageCommand, withLanguage } from '../listen';
import { normalizeJa, segment } from '../phrases';

describe('readLanguageCommand', () => {
  it.each([
    "Let's speak Japanese.",
    'let’s talk in Japanese',
    'Hey Eva, can we speak Japanese?',
    'can you talk to me in Japanese please',
    'switch to Japanese',
    "I'd like to speak Japanese now",
    'Please switch to Japanese mode',
    '日本語で話そう',
    'じゃあ、日本語で話しましょう。',
  ])('"%s" switches to Japanese', (t) => expect(readLanguageCommand(t)).toBe('ja'));

  it.each([
    "Let's speak English",
    'switch back to English please',
    'go back to English',
    "Let's speak English。",
    '英語で話そう',
    '英語で話してください。',
    '英語に戻して',
    '英語に切り替えて',
    'そろそろ英語に戻りましょう',
    '英語でお願いします',
    'レッツスピークイングリッシュ',
  ])('"%s" switches to English', (t) => expect(readLanguageCommand(t)).toBe('en'));

  it.each([
    'how do you say cat in Japanese?',
    'I speak Japanese at work',
    'do you speak Japanese?',
    "let's speak Japanese to my mother tomorrow",
    'talk about Japanese food',
    'when is my Japanese lesson',
    '日本語で何と言いますか？',
    '英語の宿題は終わった？',
    '猫は英語で何？',
    '英語で話す会議は何時？',
    '',
  ])('"%s" is not a switch', (t) => expect(readLanguageCommand(t)).toBeNull());

  it('confirms in the language it switched to', () => {
    expect(languageReply('ja')).toMatch(/日本語/);
    expect(languageReply('en')).toMatch(/English/);
  });
});

it('tells the brain only when he is speaking Japanese', () => {
  expect(withLanguage('hello', 'en')).toBe('hello');
  expect(withLanguage('こんにちは', 'ja')).toBe(`${JAPANESE_NOTE}\n\nこんにちは`);
});

describe('segment', () => {
  it('needs the whole text to be known phrases', () => {
    expect(segment('はいどうぞ', ['はい', 'どうぞ'])).toEqual(['はい', 'どうぞ']);
    expect(segment('はい明日', ['はい'])).toBeNull();
    expect(segment('', ['はい'])).toBeNull();
  });
  it('backs out of a longest match that dead-ends', () => {
    expect(segment('abcd', ['abc', 'ab', 'cd'])).toEqual(['ab', 'cd']);
  });
  it('normalizes width, spaces and punctuation', () => {
    expect(normalizeJa(' ＯＫ、 どうぞ！ ')).toBe('okどうぞ');
  });
});
