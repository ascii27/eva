import { describe, expect, it } from '@jest/globals';
import { decideAside, beginAside } from '../../speech/asides';
import { readClosing, readCorrection } from '../../speech/closing';
import { readConsent } from '../../vision/consent';
import { readWatchCommand, watchReply } from '../../presence/command';
import { endsWithQuestion } from '../../face/question';

describe('consent in Japanese', () => {
  it.each(['はい', 'うん、いいよ。', 'はい、どうぞ', 'もちろん！', 'お願いします', 'OKです', 'ええ、見ていいですよ'])(
    '"%s" is a yes',
    (t) => expect(readConsent(t)).toBe('yes'),
  );
  it.each([
    'いいえ', 'ううん', 'だめ', 'やめて', '見ないで', 'はい、でもまだ待って', 'いいよ、いや、やめて', '結構です',
    'よくない', 'いやだ', 'ちょっと…', '後でお願いします', '撮らないでください',
  ])('"%s" is a no', (t) => expect(readConsent(t)).toBe('no'));
  // Said by themselves these mean yes and no about equally, or nothing at all.
  it.each(['いいです', '大丈夫です', 'うーん', '今日は天気がいいね', 'はい、もしもし田中です', 'ね'])(
    '"%s" is unclear',
    (t) => expect(readConsent(t)).toBe('unclear'),
  );
  it('still reads English heard by the Japanese recognizer', () => {
    expect(readConsent('Yes。')).toBe('yes');
    expect(readConsent('No。')).toBe('no');
  });
});

describe('closing in Japanese', () => {
  it.each(['ありがとう', 'うん、ありがとうございます。', 'おやすみなさい', 'じゃあね', 'もういいよ、ありがとう'])(
    '"%s" is a farewell',
    (t) => expect(readClosing(t)?.kind).toBe('farewell'),
  );
  it.each(['もういいよ', 'なんでもない', '以上です。', 'はい、それだけです'])('"%s" dismisses', (t) =>
    expect(readClosing(t)?.kind).toBe('dismiss'),
  );
  it.each(['ありがとう、明日の予定は？', 'thanksの意味は？', '大丈夫です', 'はい', 'ありがとうは英語で何？'])(
    '"%s" is not a closer',
    (t) => expect(readClosing(t)).toBeNull(),
  );
  it('respects a demoted phrase', () => expect(readClosing('もういいよ', ['もういいよ'])).toBeNull());
  it('reads "I wasn\'t done"', () => {
    expect(readCorrection('まだ終わってないよ')).toEqual({ rest: '' });
    expect(readCorrection('待って、まだ話してる。金曜日は？')).toEqual({ rest: '金曜日は？' });
    expect(readCorrection('まだ終わってない宿題がある')).toBeNull();
  });
});

describe('watching in Japanese', () => {
  it.each(['見ないで', 'もう見ないでください', '見るのをやめて', 'カメラを切って'])('"%s" stops', (t) =>
    expect(readWatchCommand(t)).toBe('stop'),
  );
  it.each(['また見ててね', 'カメラをつけて'])('"%s" starts', (t) => expect(readWatchCommand(t)).toBe('start'));
  it.each(['テレビを見ないでって言われた', 'カメラを切っての意味は？', '写真を見て'])('"%s" is neither', (t) =>
    expect(readWatchCommand(t)).toBeNull(),
  );
  it('answers in Japanese', () => expect(watchReply('stop', true, 'ja')).toMatch(/見る/));
});

it('fills a wait in Japanese', () => {
  expect(decideAside(2_000, beginAside(0), 0, 'ja').say).toMatch(/[ぁ-ん]/);
});

it('sees a full-width question mark', () => {
  expect(endsWithQuestion('他に何かありますか？')).toBe(true);
  expect(endsWithQuestion('はい。')).toBe(false);
});
