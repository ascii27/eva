import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifying } from './identifying.ts';

// All invented.
const WORDS = ['Plumbo', 'ザブトン', '丸角町', 'Green Hill'];

const held: Record<string, string[]> = {
  'a private word in any letters': ['Hi Plumbo!', 'hi PLUMBO', "Is that plumbo's hat?", 'Ｐｌｕｍｂｏ、おはよう'],
  'one inside Japanese, which has no spaces': ['ねえPlumboちゃん', 'きょうはザブトンとあそぶ', 'ざぶとん、おはよう', 'ｻﾞﾌﾞﾄﾝだよ', 'ざぶ とん', '丸角町のおまつり'],
  'one of two words': ['near green  hill', 'the Green-Hill shop'],
  'an email address': ['Write to a.b@example.com', 'ａ＠ｅｘａｍｐｌｅ．ｃｏｍ'],
  'a web address': ['See https://example.org/x', 'www.example.org', 'go to example.com now'],
  'a long number': ['Call 09012345678', '090-1234-5678', '(03) 1234 5678', '０９０ー１２３４ー５６７８', '1 2 3 4 5 6 7'],
  'a postcode': ['〒100-0001', '1000001', '〒 100'],
  'a street address': ['3丁目に住んでる', '三丁目', '12番地', '２０３号室'],
  'a school': ['さくら小学校', '第三中学校だよ', 'at Maple Elementary School', 'Maple Junior High School'],
};
for (const [what, texts] of Object.entries(held)) {
  test(`holds back ${what}`, () => {
    for (const t of texts) assert.equal(identifying(t, WORDS), true, t);
  });
}

test('lets ordinary words go', () => {
  for (const t of [
    '7 times 8 is 56.', 'It is the year 2026.', '小学校は楽しい？', 'Is elementary school fun?', 'The elementary school play!', 'Plumbology is a word.', 'aplumbo',
    'It is 14:05 on 28 December 2026.', '7, 14, 21, 28, 35, 42', '一番すき！', 'What a green hat on the hill.', '3.14159', 'Wait...what?',
  ]) assert.equal(identifying(t, WORDS), false, t);
});

test('blank lines in the list hold nothing back', () => assert.equal(identifying('hello', ['', ' ']), false));
