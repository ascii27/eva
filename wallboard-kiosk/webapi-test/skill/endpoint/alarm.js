/*
 * "Alexa, stop" while one of the board's alarms is up: it closes the alarm, not the board.
 *
 * The microphone stays shut while it rings: opening it makes the Echo turn the alarm
 * down (tried 2027-01-02), and the wake word is heard over it at full volume.
 */
'use strict';
const { isAlarmStop } = require('./words');

const MAX_MS = 5 * 60 * 1000;
// A "stop" said just as the alarm ends by itself must not close the board.
const GRACE_MS = 15 * 1000;

function createAlarm({ now = Date.now } = {}) {
  let until = 0;

  /** The page's { type: 'alarm', ms }: up for that long, or 0 when it has closed. */
  function message(msg) {
    until = now() + Math.min(MAX_MS, Math.max(0, Number(msg.ms) || 0)) + GRACE_MS;
    return {};
  }

  /** An IntentRequest. Returns the `response` body, or null when it is not for an alarm. */
  function intent(it) {
    if (now() >= until || !isAlarmStop(it)) return null;
    return { directives: [{ type: 'Alexa.Presentation.HTML.HandleMessage', message: { type: 'alarm-stop' } }] };
  }

  return { message, intent };
}

module.exports = { createAlarm };
