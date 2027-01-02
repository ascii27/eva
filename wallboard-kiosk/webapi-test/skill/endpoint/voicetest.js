/*
 * The board's voice test panel (web/voicetest.js), skill half. Throwaway.
 *
 * Since the capture intents went live, any open microphone can send us words, and the
 * heartbeat opens it every 2 minutes. So words count only while a test is waiting for
 * them: otherwise they are dropped, unanswered. They are never logged, test or not.
 */
'use strict';
const { isAlarmStop, isCapture, isStop, wordsOf } = require('./words');

const LISTEN_MS = 45 * 1000; // how long one test waits for words
const html = (message, extra) => ({ type: 'Alexa.Presentation.HTML.HandleMessage', message, ...extra });
const plain = (text) => ({ type: 'PlainText', text });

function createVoiceTest({ now = Date.now } = {}) {
  let waiting = null; // { mode: 'listen' | 'talk' | 'alarm', until }
  const isWaiting = () => !!waiting && now() < waiting.until;
  const wait = (mode) => { waiting = { mode, until: now() + LISTEN_MS }; };

  /** A { type: 'test' } message from the page. Returns the `response` body. */
  function message(msg) {
    switch (msg.test) {
      case 'alexa':
        return { outputSpeech: plain('Hello from the Eva board. This is Alexa speaking.') };
      case 'page':
        return {
          directives: [html({ type: 'clip', clip: 'Hello from the Eva board. The page is playing this itself.' },
            { transformers: [{ inputPath: 'clip', transformer: 'textToSpeech', outputName: 'url' }] })],
        };
      case 'listen': // the page opens the microphone itself once it hears 'ready'
        wait('listen');
        return { directives: [html({ type: 'ready' })] };
      case 'listen-open': // the page could not, so the skill does
        wait('listen');
        return { shouldEndSession: false };
      case 'alarm': // an alarm is ringing: open the microphone, say nothing over it
        wait('alarm');
        return { shouldEndSession: false };
      case 'alarm-wake': // the same, but only "Alexa, stop" can reach us
        wait('alarm');
        return {};
      case 'talk':
        wait('talk');
        return {
          outputSpeech: plain("I'm listening. Start with a word like what, can, or say."),
          reprompt: { outputSpeech: plain('Still listening.') },
          shouldEndSession: false,
        };
      default: // 'end'
        waiting = null;
        return {};
    }
  }

  /** An IntentRequest. Returns the `response` body, or null when it is not ours. */
  function intent(it) {
    const capture = isCapture(it);
    if (!isWaiting()) return capture || it.name === 'StopAlarmIntent' ? {} : null;
    const { mode } = waiting;
    const talk = mode === 'talk';
    if (mode === 'alarm' ? isAlarmStop(it) : isStop(it)) {
      waiting = null; // "stop" ends the test, not the board
      return { directives: [html({ type: 'ended' })] };
    }
    if (mode === 'alarm' && (capture || it.name === 'AMAZON.FallbackIntent')) {
      wait('alarm'); // something else was said: keep ringing, keep listening
      return { directives: [html({ type: 'unmatched' })], shouldEndSession: false };
    }
    if (!capture) {
      if (it.name !== 'AMAZON.FallbackIntent') return null;
      if (!talk) waiting = null;
      return reply(talk, html({ type: 'unmatched' }), "I heard you, but Alexa didn't pass on the words.");
    }
    const text = wordsOf(it);
    if (!talk) waiting = null;
    return reply(talk, html({ type: 'heard', text }), 'You said: ' + text);
  }

  function reply(talk, directive, speech) {
    if (!talk) return { directives: [directive] };
    wait('talk');
    return {
      outputSpeech: plain(speech),
      reprompt: { outputSpeech: plain('Say something else, or say stop.') },
      directives: [directive],
      shouldEndSession: false,
    };
  }

  return { message, intent };
}

module.exports = { createVoiceTest };
