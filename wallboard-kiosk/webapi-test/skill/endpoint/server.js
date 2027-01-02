/*
 * Eva board — Alexa Web API for Games probe: skill endpoint (self-hosted HTTPS).
 *
 * Amazon retired Alexa-hosted skills, so the skill uses "Provision your own" with
 * an HTTPS endpoint. This is that endpoint: a zero-dependency Node service (Node
 * built-ins only — nothing to npm install on the VM). nginx proxies /echo-skill/
 * here; TLS is the exe.dev edge's, which the Echo already trusts.
 *
 * Its whole job: on LaunchRequest, tell the Echo to open the diagnostic web page
 * full-screen and keep the session open; ack the page's heartbeat so the page can
 * show the channel is live. With EVA_LAUNCH=board it also hands the page the board's
 * URL, token included, so treat the skill id as a secret: it is the only check here.
 *
 * THROWAWAY. It does NOT do full Alexa request-signature verification (that is a
 * certification requirement, not needed for a private dev test). As a light guard
 * it pins the skill id once EVA_SKILL_ID is set; until then it logs the id it sees
 * and answers anyway, so the first launch works. Don't leave it running; the
 * project README has the revert.
 */
'use strict';
const http = require('http');

const PORT = process.env.PORT || 8090;
const WEB_APP_URI = process.env.EVA_WEB_URI || 'https://eva-board.exe.xyz/echo-test/index.html';
// Spike: load the real board through a wrapper that runs the heartbeat and shows
// the board in a full-screen iframe. EVA_LAUNCH=board points the skill at it.
const BOARD_APP_URI = process.env.EVA_BOARD_APP_URI || 'https://eva-board.exe.xyz/echo-test/board.html';
// The board's enrollment URL *with its token*. Set server-side (systemd env), never
// in any static file or the repo. Delivered only to our own Echo, via the skill.
const BOARD_URI = process.env.EVA_BOARD_URI || '';
const LAUNCH = process.env.EVA_LAUNCH || 'board'; // 'board' (real board) | 'diag' (test page)
const TIMEOUT_SECONDS = 300; // a device may honour up to 1800, or clamp lower.
const PINNED_SKILL_ID = process.env.EVA_SKILL_ID || null;

const log = (...a) => console.log(new Date().toISOString(), ...a);

function appIdOf(env) {
  try {
    return (
      (env.context && env.context.System && env.context.System.application && env.context.System.application.applicationId) ||
      (env.session && env.session.application && env.session.application.applicationId) ||
      null
    );
  } catch (_) {
    return null;
  }
}

function htmlSupported(env) {
  try {
    return !!env.context.System.device.supportedInterfaces['Alexa.Presentation.HTML'];
  } catch (_) {
    return false;
  }
}

// Who is calling: tells the Echo Show apart from a screenless Echo, the Alexa app or
// the simulator. The device id is cut to its tail, enough to tell devices apart.
function callerOf(env) {
  const device = (env.context && env.context.System && env.context.System.device) || {};
  return JSON.stringify({
    locale: env.request && env.request.locale,
    device: String(device.deviceId || '').slice(-8) || null,
    interfaces: Object.keys(device.supportedInterfaces || {}),
    html: htmlSupported(env),
  });
}

const envelope = (response) => ({ version: '1.0', response });
const speak = (text, end) => envelope({ outputSpeech: { type: 'PlainText', text }, shouldEndSession: !!end });

function buildResponse(env) {
  const type = env.request && env.request.type;

  if (type === 'LaunchRequest') {
    if (!htmlSupported(env)) {
      return speak('This device cannot show the web test. Try it on the Echo Show.', true);
    }
    const board = LAUNCH === 'board';
    // Cache-buster so the HTML runtime / edge can't resume a stale or empty entry.
    const uri = (board ? BOARD_APP_URI : WEB_APP_URI) + '?v=' + Date.now();
    return envelope({
      outputSpeech: { type: 'PlainText', text: board ? 'Opening the Eva board.' : 'Opening the Eva board test. Say something and I will show it on screen.' },
      reprompt: board ? undefined : { outputSpeech: { type: 'PlainText', text: 'Say a phrase and I will show what I heard.' } },
      directives: [
        {
          type: 'Alexa.Presentation.HTML.Start',
          // Identical to the known-working launch; the board URL (with token) is
          // delivered only via the 'hello' reply, not in this directive's data.
          data: { timeoutInSeconds: TIMEOUT_SECONDS },
          request: { uri: uri, method: 'GET' },
          configuration: { timeoutInSeconds: TIMEOUT_SECONDS },
        },
      ],
      shouldEndSession: false,
    });
  }

  // Web app -> skill is Alexa.Presentation.HTML.Message; the directive back to the
  // web app is Alexa.Presentation.HTML.HandleMessage (the names are counterintuitive).
  // `shouldEndSession: false` opens the microphone (the screen dims, the Alexa bar
  // pulses), but it is also what resets the session timeout. Tried without it on
  // 2027-01-02: the board closed at 5 minutes with every heartbeat delivered. So
  // heartbeats send it, and the page sends them only as often as it must.
  if (type === 'Alexa.Presentation.HTML.Message') {
    const msg = env.request.message || {};
    log('web->skill message:', JSON.stringify(msg));
    // The wrapper asks for the board URL on load; reply with the token-bearing URI.
    if (msg.type === 'hello') {
      if (!BOARD_URI) log('WARN: hello received but EVA_BOARD_URI is unset');
      return envelope({
        directives: [{ type: 'Alexa.Presentation.HTML.HandleMessage', message: { type: 'config', boardUri: BOARD_URI } }],
      });
    }
    return envelope({
      directives: [{ type: 'Alexa.Presentation.HTML.HandleMessage', message: { type: 'ack', n: msg.n || 0 } }],
      shouldEndSession: false,
    });
  }

  if (type === 'IntentRequest') {
    const intent = env.request.intent || {};
    const name = intent.name;
    if (name === 'AMAZON.StopIntent' || name === 'AMAZON.CancelIntent') return speak('Closing the test.', true);
    // STT check: Alexa transcribed free speech into the query slot. Echo it back and
    // push it to the web page, keeping the mic open (reprompt) for the next phrase.
    if (name === 'CaptureIntent') {
      const text = (intent.slots && intent.slots.query && intent.slots.query.value) || '';
      log('STT heard:', JSON.stringify(text));
      return envelope({
        outputSpeech: { type: 'PlainText', text: text ? 'You said: ' + text : 'I did not catch that.' },
        reprompt: { outputSpeech: { type: 'PlainText', text: 'Say another phrase, or say stop.' } },
        directives: [{ type: 'Alexa.Presentation.HTML.HandleMessage', message: { type: 'heard', text: text } }],
        shouldEndSession: false,
      });
    }
    return speak('Still running.', false); // Help / Fallback / KeepAlive keep it open
  }

  if (type === 'SessionEndedRequest') {
    log('SessionEnded:', env.request.reason, JSON.stringify(env.request.error || {}));
    return envelope({});
  }

  // Anything else (e.g. Alexa.Presentation.HTML.RuntimeError): keep the session open,
  // say nothing. A spoken line here would be read aloud in the room.
  log('unhandled request type:', type);
  return envelope({}); // no shouldEndSession: it would open the microphone
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('eva board test skill endpoint — POST Alexa requests here\n');
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405).end();
    return;
  }

  let body = '';
  req.on('data', (d) => {
    body += d;
    if (body.length > 256 * 1024) req.destroy();
  });
  req.on('end', () => {
    let env;
    try {
      env = JSON.parse(body);
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('bad json');
      return;
    }

    const appId = appIdOf(env);
    if (PINNED_SKILL_ID && appId !== PINNED_SKILL_ID) {
      log('REJECT skill id mismatch:', appId);
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('forbidden');
      return;
    }
    if (!PINNED_SKILL_ID) log('skill id seen (set EVA_SKILL_ID to pin):', appId);

    log('request:', env.request && env.request.type);
    if (env.request && env.request.type === 'LaunchRequest') log('caller:', callerOf(env));
    const out = JSON.stringify(buildResponse(env));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(out);
  });
});

server.listen(PORT, '127.0.0.1', () => log('eva skill endpoint on 127.0.0.1:' + PORT + ' -> ' + WEB_APP_URI));
