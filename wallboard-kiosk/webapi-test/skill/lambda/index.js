/*
 * Eva board — Alexa Web API for Games probe (skill backend).
 *
 * Throwaway. Its only job is to launch the diagnostic web page full-screen on the
 * Echo Show and keep the session open, so we can see whether a skill's web app
 * gets touch and how long it stays up. Paste this into an Alexa-hosted (Node.js)
 * skill's lambda/index.js and Deploy. See ../../README.md for the console steps.
 *
 * The page is served static from the VM; nothing sensitive lives here.
 */
const Alexa = require('ask-sdk-core');

const WEB_APP_URI = 'https://eva-board.exe.xyz/echo-test/index.html';
const TIMEOUT_SECONDS = 300; // the max a device may honour is 1800; it may clamp lower.

function htmlSupported(handlerInput) {
  const si =
    handlerInput.requestEnvelope.context &&
    handlerInput.requestEnvelope.context.System &&
    handlerInput.requestEnvelope.context.System.device &&
    handlerInput.requestEnvelope.context.System.device.supportedInterfaces;
  return !!(si && si['Alexa.Presentation.HTML']);
}

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === 'LaunchRequest';
  },
  handle(handlerInput) {
    if (!htmlSupported(handlerInput)) {
      return handlerInput.responseBuilder
        .speak('This device cannot show the web test. Try it on the Echo Show.')
        .withShouldEndSession(true)
        .getResponse();
    }
    return handlerInput.responseBuilder
      .speak('Opening the Eva board web test.')
      .addDirective({
        type: 'Alexa.Presentation.HTML.Start',
        data: { timeoutInSeconds: TIMEOUT_SECONDS },
        request: { uri: WEB_APP_URI, method: 'GET' },
        configuration: { timeoutInSeconds: TIMEOUT_SECONDS },
      })
      .withShouldEndSession(false)
      .getResponse();
  },
};

// The web app's heartbeat/hello lands here. Ack it so the page proves the channel
// is live, and keep the session open.
const HandleMessageHandler = {
  canHandle(handlerInput) {
    // Web app -> skill is Alexa.Presentation.HTML.Message; the directive back is
    // Alexa.Presentation.HTML.HandleMessage (the names are counterintuitive).
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) ===
      'Alexa.Presentation.HTML.Message'
    );
  },
  handle(handlerInput) {
    const msg = handlerInput.requestEnvelope.request.message || {};
    return handlerInput.responseBuilder
      .addDirective({
        type: 'Alexa.Presentation.HTML.HandleMessage',
        message: { type: 'ack', n: msg.n || 0 },
      })
      .withShouldEndSession(false)
      .getResponse();
  },
};

// Keep the session alive on a bare "Alexa?" or an empty intent, rather than exiting.
const KeepAliveIntentHandler = {
  canHandle(handlerInput) {
    const t = Alexa.getRequestType(handlerInput.requestEnvelope);
    if (t !== 'IntentRequest') return false;
    const name = Alexa.getIntentName(handlerInput.requestEnvelope);
    return name === 'AMAZON.FallbackHelpIntent' || name === 'AMAZON.HelpIntent' || name === 'KeepAliveIntent';
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak('Still running.')
      .withShouldEndSession(false)
      .getResponse();
  },
};

const StopIntentHandler = {
  canHandle(handlerInput) {
    if (Alexa.getRequestType(handlerInput.requestEnvelope) !== 'IntentRequest') return false;
    const name = Alexa.getIntentName(handlerInput.requestEnvelope);
    return name === 'AMAZON.CancelIntent' || name === 'AMAZON.StopIntent';
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder.speak('Closing the test.').withShouldEndSession(true).getResponse();
  },
};

const SessionEndedRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === 'SessionEndedRequest';
  },
  handle(handlerInput) {
    const req = handlerInput.requestEnvelope.request;
    console.log('SessionEnded:', req.reason, JSON.stringify(req.error || {}));
    return handlerInput.responseBuilder.getResponse();
  },
};

const ErrorHandler = {
  canHandle() {
    return true;
  },
  handle(handlerInput, error) {
    console.error('Error handled:', error && error.message);
    return handlerInput.responseBuilder
      .speak('Something went wrong opening the test.')
      .withShouldEndSession(true)
      .getResponse();
  },
};

exports.handler = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    HandleMessageHandler,
    KeepAliveIntentHandler,
    StopIntentHandler,
    SessionEndedRequestHandler
  )
  .addErrorHandlers(ErrorHandler)
  .lambda();
