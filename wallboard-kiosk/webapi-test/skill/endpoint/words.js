/* What was said, from the intents in interactionModels/custom/en-US.json. Pure. */
'use strict';

// Alexa hands over only what follows the lead-in word, so each lead-in has its own
// intent, and its name puts the word back. "say" is only a way in, so it is dropped.
const SPOKEN = { say: '', whats: "what's", hows: "how's" };
const isCapture = (intent) => intent.name.startsWith('Capture_');
function wordsOf(intent) {
  const rest = (intent.slots && intent.slots.query && intent.slots.query.value) || '';
  const lead = intent.name.replace(/^Capture_/, '');
  return [lead in SPOKEN ? SPOKEN[lead] : lead, rest].filter(Boolean).join(' ');
}

const isStop = (intent) => intent.name === 'AMAZON.StopIntent' || intent.name === 'AMAZON.CancelIntent';

// "stop" and "turn it off" have intents of their own. While an alarm rings, a longer
// request that holds a stopping word counts too: "can you stop the current alarm".
const STOPPING = /\b(stop|off|quiet|silence|enough|cancel)\b/i;
const isAlarmStop = (intent) =>
  isStop(intent) || intent.name === 'StopAlarmIntent' || (isCapture(intent) && STOPPING.test(wordsOf(intent)));

module.exports = { isAlarmStop, isCapture, isStop, wordsOf };
