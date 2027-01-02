'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlarm } = require('./alarm');

const stop = { name: 'AMAZON.StopIntent' };
const said = (name, value) => ({ name, slots: { query: { name: 'query', value } } });

test('any way of saying stop closes a ringing alarm, silently and with the microphone shut', () => {
  const a = createAlarm();
  a.message({ ms: 120000 });
  for (const it of [stop, { name: 'AMAZON.CancelIntent' }, { name: 'StopAlarmIntent' }, said('Capture_can', 'you stop the current alarm')]) {
    assert.deepEqual(a.intent(it), { directives: [{ type: 'Alexa.Presentation.HTML.HandleMessage', message: { type: 'alarm-stop' } }] });
  }
  assert.equal(a.intent(said('Capture_what', 'time is dinner')), null);
});

test('with no alarm up, "stop" is not ours', () => {
  assert.equal(createAlarm().intent(stop), null);
});

test('a "stop" just after the alarm closed is still harmless, a later one is not ours', () => {
  let t = 1000;
  const a = createAlarm({ now: () => t });
  a.message({ ms: 120000 });
  a.message({ ms: 0 });
  t += 14000;
  assert.ok(a.intent(stop));
  t += 2000;
  assert.equal(a.intent(stop), null);
});

test('a bad duration cannot hold "stop" for ever', () => {
  let t = 0;
  const a = createAlarm({ now: () => t });
  a.message({ ms: 1e12 });
  t = 6 * 60 * 1000;
  assert.equal(a.intent(stop), null);
});
