import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_SAY_CHARS, packSound, readFromPhone, unpackSound, type FromPhone } from './wire.ts';

const good: FromPhone[] = [
  { type: 'hello', character: 'mochi', ownVoice: true },
  { type: 'say', id: 1, text: 'hello', lang: 'en' },
  { type: 'say', id: 2, text: 'あ'.repeat(MAX_SAY_CHARS), lang: 'ja' },
  { type: 'cancel', id: 3 },
  { type: 'timing', id: 4, releaseToSoundMs: 1234 },
];

test('every message the phone sends is read', () => {
  for (const m of good) assert.deepEqual(readFromPhone(JSON.stringify(m)), m);
});

test('fields nobody asked for are dropped', () => {
  assert.deepEqual(readFromPhone('{"type":"cancel","id":3,"extra":"x"}'), { type: 'cancel', id: 3 });
});

const bad: [string, unknown][] = [
  ['an unknown type', { type: 'shout', id: 1 }],
  ['no type', { id: 1 }],
  ['null', null],
  ['a list', []],
  ['an unknown language', { type: 'say', id: 1, text: 'salut', lang: 'fr' }],
  ['an id of zero', { type: 'say', id: 0, text: 'a', lang: 'en' }],
  ['an id below zero', { type: 'cancel', id: -1 }],
  ['an id that is not whole', { type: 'cancel', id: 1.5 }],
  ['an id in quotes', { type: 'cancel', id: '1' }],
  ['an id too big for a sound frame', { type: 'cancel', id: 2 ** 32 }],
  ['blank text', { type: 'say', id: 1, text: ' \n　', lang: 'en' }],
  ['no text', { type: 'say', id: 1, lang: 'en' }],
  ['text too long', { type: 'say', id: 1, text: 'a'.repeat(MAX_SAY_CHARS + 1), lang: 'en' }],
  ['an unknown character', { type: 'hello', character: 'eva', ownVoice: true }],
  ['a hello without a voice', { type: 'hello', character: 'luna' }],
  ['a timing that is not a number', { type: 'timing', id: 1, releaseToSoundMs: 'soon' }],
  ['a timing below zero', { type: 'timing', id: 1, releaseToSoundMs: -5 }],
];
for (const [what, m] of bad) {
  test(`refuses ${what}`, () => assert.equal(readFromPhone(JSON.stringify(m)), null));
}

test('refuses what is not JSON', () => assert.equal(readFromPhone('{"type":'), null));

const frameOf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

test('a sound frame comes back as it went', () => {
  const pcm = Int16Array.from([0, 1, -1, 32767, -32768]);
  const got = unpackSound(frameOf(packSound(70000, 3, new Uint8Array(pcm.buffer))));
  assert.deepEqual(got, { id: 70000, n: 3, pcm });
});

test('the frame is laid out as agreed: big-endian numbers, then the sound', () => {
  assert.deepEqual([...packSound(70000, 3, Uint8Array.of(9, 8))], [0, 1, 0x11, 0x70, 0, 3, 0, 0, 9, 8]);
});

test('refuses a sound frame that is cut short', () => {
  assert.equal(unpackSound(new ArrayBuffer(7)), null);
  assert.equal(unpackSound(new ArrayBuffer(11)), null);
});
