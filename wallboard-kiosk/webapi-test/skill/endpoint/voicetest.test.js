'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoiceTest } = require('./voicetest');
const { wordsOf } = require('./words');
const model = require('../interactionModels/custom/en-US.json').interactionModel.languageModel;

const said = (name, value) => ({ name, slots: { query: { name: 'query', value } } });

test('the lead-in word is put back, except "say"', () => {
  assert.equal(wordsOf(said('Capture_what', 'time is dinner')), 'what time is dinner');
  assert.equal(wordsOf(said('Capture_whats', 'for dinner')), "what's for dinner");
  assert.equal(wordsOf(said('Capture_say', 'hello eva')), 'hello eva');
});

test('words outside a test are dropped without a sound', () => {
  let t = 0;
  const v = createVoiceTest({ now: () => t });
  assert.deepEqual(v.intent(said('Capture_what', 'secret')), {});
  v.message({ test: 'listen' });
  t = 46000;
  assert.deepEqual(v.intent(said('Capture_what', 'secret')), {});
  assert.equal(v.intent({ name: 'AMAZON.StopIntent' }), null);
});

test('listen takes one phrase, silently, and leaves the microphone shut', () => {
  const v = createVoiceTest();
  v.message({ test: 'listen' });
  const r = v.intent(said('Capture_can', 'you hear me'));
  assert.deepEqual(r.directives[0].message, { type: 'heard', text: 'can you hear me' });
  assert.equal(r.outputSpeech, undefined);
  assert.equal(r.shouldEndSession, undefined);
  assert.deepEqual(v.intent(said('Capture_can', 'you still')), {});
});

test('a conversation repeats each phrase and keeps listening until "stop"', () => {
  const v = createVoiceTest();
  v.message({ test: 'talk' });
  for (const words of ['one', 'two']) {
    const r = v.intent(said('Capture_say', words));
    assert.equal(r.outputSpeech.text, 'You said: ' + words);
    assert.equal(r.shouldEndSession, false);
  }
  assert.equal(v.intent({ name: 'AMAZON.StopIntent' }).directives[0].message.type, 'ended');
  assert.deepEqual(v.intent(said('Capture_say', 'three')), {});
});

test('speech that matches nothing is reported, not lost', () => {
  const v = createVoiceTest();
  v.message({ test: 'listen' });
  assert.equal(v.intent({ name: 'AMAZON.FallbackIntent' }).directives[0].message.type, 'unmatched');
});

test('every capture intent in the model has a query slot and a lead-in', () => {
  const captures = model.intents.filter((i) => i.name.startsWith('Capture_'));
  assert.ok(captures.length > 10);
  for (const i of captures) {
    assert.deepEqual(i.slots, [{ name: 'query', type: 'AMAZON.SearchQuery' }]);
    for (const s of i.samples) assert.match(s, /^[a-z' ]+ \{query\}$/);
  }
});

test('a ringing alarm stops for any way of saying stop, and for nothing else', () => {
  const stops = [{ name: 'AMAZON.StopIntent' }, { name: 'StopAlarmIntent' }, said('Capture_can', 'you stop the current alarm')];
  for (const it of stops) {
    const v = createVoiceTest();
    assert.deepEqual(v.message({ test: 'alarm' }), { shouldEndSession: false });
    for (const other of [said('Capture_what', 'is that noise'), { name: 'AMAZON.FallbackIntent' }]) {
      const r = v.intent(other);
      assert.equal(r.directives[0].message.type, 'unmatched');
      assert.equal(r.shouldEndSession, false);
    }
    assert.equal(v.intent(it).directives[0].message.type, 'ended');
  }
});

test('"stop the alarm" with nothing ringing does nothing', () => {
  assert.deepEqual(createVoiceTest().intent({ name: 'StopAlarmIntent' }), {});
});
