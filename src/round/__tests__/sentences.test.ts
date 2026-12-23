import { describe, expect, it } from '@jest/globals';
import { emptySentences, flushPending, MAX_PENDING_CHARS, pushText, SENTENCE_END, settled } from '../sentences';
import { emptyCues, flushCues, pushCues, type CueItem } from '../cues';

/** Feed deltas in order, collecting every sentence emitted along the way. */
function feed(...deltas: string[]): { sentences: string[]; tail: string } {
  let state = emptySentences();
  const sentences: string[] = [];
  for (const d of deltas) {
    const r = pushText(state, d);
    state = r.state;
    sentences.push(...r.sentences);
  }
  return { sentences, tail: flushPending(state) };
}

describe('SENTENCE_END', () => {
  // Must equal Kokoro's kEndOfSentenceCharacters (Constants.h) so every push
  // lands on a boundary its native partitioner accepts immediately.
  it("matches Kokoro's end-of-sentence set", () => {
    for (const ch of ['.', '?', '!', ';', '…']) expect(SENTENCE_END).toContain(ch);
  });
});

describe('pushText', () => {
  it('emits a sentence once its terminator is followed by more text', () => {
    expect(feed('Hello there. How are you?', ' Fine.').sentences).toEqual([
      'Hello there.',
      'How are you?',
    ]);
  });

  it('holds a terminator that is still the last character', () => {
    // More could follow ("Hello." vs "Hello..."), so it waits.
    const { sentences, tail } = feed('Hello.');
    expect(sentences).toEqual([]);
    expect(tail).toBe('Hello.');
  });

  it('reassembles a sentence split across deltas', () => {
    expect(feed('Hello ther', 'e. Next').sentences).toEqual(['Hello there.']);
  });

  it('flattens markdown that spans two deltas', () => {
    // The whole point of buffering: speakableFromMrkdwn cannot unwrap half a
    // bold span, so flattening happens only once a sentence is complete.
    expect(feed('This is **rea', 'lly** important. Next').sentences).toEqual([
      'This is really important.',
    ]);
  });

  it('speaks a markdown link label and drops its url', () => {
    expect(feed('See [the doc](https://example.com/x). Next').sentences).toEqual(['See the doc.']);
  });

  it('does not split a decimal number', () => {
    expect(feed('It costs 3.50 dollars. Okay').sentences).toEqual(['It costs 3.50 dollars.']);
  });

  it('splits on every terminator in the set', () => {
    expect(feed('One. Two? Three! Four; End').sentences).toEqual(['One.', 'Two?', 'Three!', 'Four;']);
  });

  it('force-flushes at a word boundary once pending grows too long', () => {
    const long = 'word '.repeat(60); // 300 chars, no terminator
    const { sentences, tail } = feed(long);
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences[0].length).toBeLessThanOrEqual(MAX_PENDING_CHARS);
    expect(sentences[0].endsWith('word')).toBe(true);
    // Nothing duplicated or dropped: every word survives exactly once.
    const words = [...sentences, tail].join(' ').split(/\s+/).filter(Boolean);
    expect(words).toHaveLength(60);
    expect(new Set(words)).toEqual(new Set(['word']));
  });

  it('does not cut at a terminator inside an open bold span', () => {
    // The reported Critical, with the string that actually reproduces it: the
    // '.' after "important" is followed by a space while the span is still open,
    // so the old code cut there and flattened '**this is important.' — which the
    // flattener cannot unwrap, leaking the asterisks into speech.
    const { sentences } = feed('**this is important. keep reading** okay. ');
    expect(sentences).toEqual(['this is important. keep reading okay.']);
    for (const s of sentences) expect(s).not.toContain('*');
  });

  it('does not cut inside an open italic or code span', () => {
    expect(feed('_wait. for it_ done. ').sentences).toEqual(['wait. for it done.']);
    expect(feed('run `npm test. now` then. ').sentences).toEqual(['run npm test. now then.']);
  });

  it('does not cut inside a link whose label contains a terminator', () => {
    const { sentences } = feed('See [the doc. part two](https://example.com/x) now. ');
    expect(sentences).toEqual(['See the doc. part two now.']);
    expect(sentences[0]).not.toContain('[');
  });

  it('merges rather than leaking when a span holds a terminator open', () => {
    // Emitting one clean chunk is the intended outcome. A candidate rejected for
    // sitting inside an open span is never revisited, so the next usable
    // boundary is the one after the span closes — the clauses merge, and nothing
    // stray reaches the audio. Later first-audio on a bolded passage is the
    // deliberate trade.
    const { sentences } = feed('**wait. for it** now. ');
    expect(sentences).toEqual(['wait. for it now.']);
  });

  it('resumes normal sentence cutting after a span closes', () => {
    // Here the in-span terminator is followed by '*' rather than whitespace, so
    // it was never a candidate; cutting proceeds normally from the first
    // boundary that follows the closed span.
    const { sentences } = feed('**Bold.** Next thing. And more. ');
    expect(sentences).toEqual(['Bold. Next thing.', 'And more.']);
  });

  it('force-flushes even while a span is open, rather than stalling audio', () => {
    // An unmatched delimiter must not be able to hold the buffer hostage.
    const long = '*' + 'word '.repeat(60);
    expect(feed(long).sentences.length).toBeGreaterThan(0);
  });

  it('keeps holding a single enormous unbroken token', () => {
    // No space to cut at; emitting a fragment mid-word would be worse.
    expect(feed('x'.repeat(MAX_PENDING_CHARS + 50)).sentences).toEqual([]);
  });

  it('emits nothing for whitespace-only input', () => {
    expect(feed('   ', '\n\n').sentences).toEqual([]);
  });

  it('does not mutate the state passed to it', () => {
    const before = emptySentences();
    pushText(before, 'Hello. ');
    expect(before.pending).toBe('');
  });
});

describe('flushPending', () => {
  it('returns the flattened remainder', () => {
    let state = emptySentences();
    state = pushText(state, 'Done. And **one** more thing').state;
    expect(flushPending(state)).toBe('And one more thing');
  });

  it('is empty when nothing is pending', () => {
    expect(flushPending(emptySentences())).toBe('');
  });
});

describe('settled (ASC-91)', () => {
  const pending = (text: string) => pushText(emptySentences(), text).state;

  it('is a whole sentence waiting only for what follows it', () => {
    expect(settled(pending('Who has been saying nice things?'))).toBe(true);
    expect(settled(pending('Done. '))).toBe(false); // already emitted, nothing pending
    expect(settled(pending('Done.'))).toBe(true);
    expect(settled(pending('Fine!  '))).toBe(false); // whitespace follows: the splitter emits it
  });

  it('is not a sentence still being written', () => {
    expect(settled(pending('Who has been saying'))).toBe(false);
    expect(settled(emptySentences())).toBe(false);
  });

  it('is not a terminator inside an open span', () => {
    expect(settled(pending('This is **really.'))).toBe(false);
    expect(settled(pending('See [the doc.'))).toBe(false);
  });

  it('is not text with nothing to say', () => {
    expect(settled(pending('**.**'))).toBe(false);
  });

  // The Dec 1 reply. Whatever follows the last cue is spoken in a stream of its
  // own, and none of it is released by the splitter: the question waits for the
  // ask to resolve and flush it. settled() is what lets it go sooner.
  it('releases the words after the last cue, which the splitter alone holds back', () => {
    const reply =
      "I'll try not to let it go to my circuits. [[pause 1s]] [[face happy]] Who's been saying nice things, and what did they see me do?";
    let cues = emptyCues();
    const items: CueItem[] = [];
    for (const chunk of reply.match(/.{1,7}/gs) ?? []) {
      const r = pushCues(cues, chunk);
      cues = r.state;
      items.push(...r.items);
    }
    items.push(...flushCues(cues));
    const kinds = items.map((i) => i.kind).filter((k, n, all) => k !== 'text' || all[n - 1] !== 'text');
    expect(kinds).toEqual(['text', 'pause', 'text', 'face', 'text']);

    // The segment after the face, as sayText feeds it.
    let state = emptySentences();
    const out: string[] = [];
    const face = items.findIndex((i) => i.kind === 'face');
    for (const item of items.slice(face + 1)) {
      if (item.kind !== 'text') continue;
      const r = pushText(state, item.text);
      state = r.state;
      out.push(...r.sentences);
    }
    expect(out).toEqual([]);
    expect(settled(state)).toBe(true);
    expect(flushPending(state)).toBe("Who's been saying nice things, and what did they see me do?");
  });
});

describe('Japanese sentences (ASC-199)', () => {
  it('ends a sentence at 。！？ with no space after it', () => {
    expect(feed('東京は晴れです。明日は雨', 'です！それでは。').sentences).toEqual(['東京は晴れです。', '明日は雨です！']);
  });

  it('holds a full stop at the very end of the buffer, as for English', () => {
    const { sentences, tail } = feed('はい。');
    expect(sentences).toEqual([]);
    expect(tail).toBe('はい。');
  });

  it('keeps a closing bracket with the sentence it closes', () => {
    expect(feed('「はい。」と言いました。次').sentences).toEqual(['「はい。」', 'と言いました。']);
  });

  it('switches between English and Japanese sentences', () => {
    expect(feed('Sure. こんにちは。 And', ' more.').sentences).toEqual(['Sure.', 'こんにちは。']);
  });

  it('breaks an over-long unpunctuated Japanese run at a 、', () => {
    const long = `${'あ'.repeat(150)}、${'い'.repeat(100)}`;
    const { sentences } = feed(long);
    expect(sentences).toEqual([`${'あ'.repeat(150)}、`]);
  });

  it('counts a Japanese full stop as settled', () => {
    expect(settled({ pending: 'ありがとう。' })).toBe(true);
    expect(settled({ pending: '「はい。」' })).toBe(true);
    expect(settled({ pending: 'ありがとう' })).toBe(false);
  });
});
