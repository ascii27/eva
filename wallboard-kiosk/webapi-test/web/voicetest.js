// The board's voice tests (throwaway): a faint corner button that opens a panel.
// It lives in the wrapper, not the board, because only this page can talk to Alexa.
// What was heard is shown here and never sent or logged; results and timings are.
window.EvaVoiceTest = function (root) {
  'use strict';

  const TESTS = [
    ['beep', 'Beep', 'The page plays its own sound'],
    ['alexa', 'Alexa speaks', 'Text to speech, by Alexa'],
    ['page', 'Page speaks', 'Alexa’s voice, played by the page'],
    ['listen', 'Listen', 'Say one phrase; the words appear below'],
    ['talk', 'Conversation', 'Repeats you, then listens again'],
    ['alarm', 'Alarm, full volume', 'Just say “stop” while it rings'],
    ['alarmduck', 'Alarm, quieter', 'Same, but it drops while listening'],
    ['alarmwake', 'Alarm, “Alexa, stop”', 'Try last: it may close the board'],
  ];

  root.innerHTML = `
    <style>
      #voicetest { font: 500 min(1.5vw, 24px)/1.35 system-ui, sans-serif; color: #e9f0f5; }
      #voicetest [hidden] { display: none !important; }
      #voicetest button { font: inherit; color: inherit; border: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
      #vt-open { position: fixed; right: 10px; bottom: 10px; z-index: 3; padding: .7em 1.3em; border-radius: 2em; background: #16222c; opacity: .45; }
      #vt-panel { position: fixed; inset: 0; z-index: 4; padding: 2vw 3vw; background: #0e161d; display: flex; flex-direction: column; gap: 1.2vw; }
      #vt-head { display: flex; align-items: center; justify-content: space-between; }
      #vt-head strong { font-size: 1.5em; }
      #vt-head button { padding: .7em 1.5em; border-radius: 2em; background: #2a3b48; }
      #vt-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1vw; }
      #vt-grid button { min-height: 7em; padding: 1em; border-radius: .8em; background: #1b2a35; text-align: left; display: flex; flex-direction: column; gap: .3em; }
      #vt-grid b { font-size: 1.15em; }
      #vt-grid span { color: #a9bac6; }
      #vt-grid i { margin-top: auto; font-style: normal; font-weight: 600; }
      #vt-grid .ok i { color: #6fdc9a; } #vt-grid .bad i { color: #ffb367; } #vt-grid .run { outline: 3px solid #59b7e8; }
      #vt-say { font-size: 1.3em; color: #a9d9f2; min-height: 1.4em; }
      #vt-heard { flex: 1; font-size: 2.4em; font-weight: 600; overflow: hidden; }
    </style>
    <button id="vt-open" type="button">Test</button>
    <div id="vt-panel" hidden>
      <div id="vt-head"><strong>Voice tests</strong><button id="vt-close" type="button">Back to the board</button></div>
      <div id="vt-grid"></div>
      <div id="vt-say"></div>
      <div id="vt-heard"></div>
    </div>`;

  const $ = (id) => root.querySelector('#' + id);
  const now = () => performance.now();
  let alexa = null;
  let audio = null;
  let current = null; // { id, at, timer, ... } — one test at a time

  for (const [id, name, what] of TESTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'vt-' + id;
    b.innerHTML = `<b>${name}</b><span>${what}</span><i></i>`;
    b.onclick = () => start(id);
    $('vt-grid').append(b);
  }

  const say = (text) => { $('vt-say').textContent = text; };
  const heard = (text) => { $('vt-heard').textContent = text; };

  function send(message) {
    if (!alexa) return;
    alexa.skill.sendMessage(message, (r) => {
      if (r.statusCode !== 200 && message.type === 'test') finish(false, 'message not sent (' + r.statusCode + ')');
    });
  }

  function mark(run, ok, note) {
    const b = $('vt-' + run.id);
    b.className = ok ? 'ok' : 'bad';
    b.querySelector('i').textContent = (ok ? '✓ ' : '✗ ') + note;
    send({ type: 'result', test: run.id, ok, note });
  }

  /** Ends the current test. Late callbacks find `current` changed and do nothing. */
  function finish(ok, note) {
    const run = current;
    if (!run) return;
    current = null;
    clearTimeout(run.timer);
    if (run.stop) run.stop();
    $('vt-' + run.id).classList.remove('run');
    say('');
    mark(run, ok, note);
  }

  function limit(ms, note) {
    clearTimeout(current.timer);
    current.timer = setTimeout(() => finish(false, note), ms);
  }

  const secs = (from) => ((now() - from) / 1000).toFixed(1) + ' s';

  function start(id) {
    if (current && current.id === 'talk') { stopTalk(); if (id === 'talk') return; }
    if (current && current.alarm) return finish(false, 'stopped by a tap');
    if (current) return;
    const needsAlexa = id !== 'beep';
    current = { id, at: now() };
    const run = current;
    const b = $('vt-' + id);
    b.className = 'run';
    b.querySelector('i').textContent = '…';
    heard('');
    say('');
    if (needsAlexa && !alexa) return finish(false, 'not connected to Alexa');
    limit(20000, 'nothing happened in 20 s');
    Promise.resolve()
      .then(() => RUN[id](run))
      .catch((e) => { if (current === run) finish(false, (e && (e.name || e.message)) || 'error'); });
  }

  function stopTalk() {
    send({ type: 'test', test: 'end' });
    const { turns } = current;
    finish(turns > 0, turns + (turns === 1 ? ' phrase heard' : ' phrases heard'));
  }

  async function context() {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') await audio.resume();
    return audio;
  }

  const RUN = {
    async beep(run) {
      const ctx = await context();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.4, t + 0.02);
      gain.gain.linearRampToValueAtTime(0, t + 0.5);
      osc.frequency.value = 660;
      osc.connect(gain).connect(ctx.destination);
      osc.onended = () => { if (current === run) finish(true, 'played; did you hear it?'); };
      osc.start(t);
      osc.stop(t + 0.5);
    },

    alexa() { send({ type: 'test', test: 'alexa' }); }, // speech events finish it

    async page() {
      await context(); // unlocked by this tap, ready for the clip
      send({ type: 'test', test: 'page' });
    },

    listen() { send({ type: 'test', test: 'listen' }); }, // 'ready' opens the microphone

    talk(run) {
      run.turns = 0;
      say('Tap Conversation again, or say “stop”, to end.');
      send({ type: 'test', test: 'talk' });
      limit(45000, 'no words arrived');
    },

    alarm: (run) => ring(run, { listen: true, quiet: 1 }),
    alarmduck: (run) => ring(run, { listen: true, quiet: 0.15 }),
    alarmwake: (run) => ring(run, { listen: false, quiet: 1 }),
  };

  /** Rings the board's own alarm sound, on a loop, until "stop" or a tap. */
  async function ring(run, { listen, quiet }) {
    const ctx = await context();
    const { renderAlarm, DEFAULTS } = await import('/sounds.js'); // the board's files, same site
    const { RATE } = await import('/chime.js');
    const { sound, level } = DEFAULTS.final;
    const pcm = renderAlarm(sound, level);
    if (current !== run) return;
    const buffer = ctx.createBuffer(1, pcm.length + Math.round(RATE * 0.6), RATE); // a breath between rounds
    buffer.copyToChannel(pcm, 0);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain).connect(ctx.destination);
    src.start();
    run.at = now();
    run.alarm = { listen, opens: 0, reopen: null, loud: (on) => gain.gain.setTargetAtTime(on ? 1 : quiet, ctx.currentTime, 0.05) };
    run.stop = () => { clearTimeout(run.alarm.reopen); src.stop(); send({ type: 'test', test: 'end' }); };
    say(listen ? 'Say “stop”, “turn it off” or “can you stop the alarm”. Or tap the button again.' : 'Say “Alexa, stop”. Or tap the button again.');
    limit(listen ? 60000 : 40000, 'never heard “stop”');
    send({ type: 'test', test: listen ? 'alarm' : 'alarm-wake' });
  }

  // The microphone shuts after a few quiet seconds, so it is opened again for as long
  // as the alarm rings. The wait leaves room for an answer that is on its way.
  function alarmMic(run, open) {
    clearTimeout(run.alarm.reopen);
    run.alarm.loud(!open);
    if (open) run.alarm.opens++;
    else if (run.alarm.listen) run.alarm.reopen = setTimeout(() => { if (current === run) send({ type: 'test', test: 'alarm' }); }, 1500);
  }

  function openMic(run) {
    let fellBack = false;
    const viaSkill = (why) => {
      if (fellBack || current !== run) return;
      fellBack = true;
      run.how = 'opened by the skill (' + why + ')';
      send({ type: 'test', test: 'listen-open' });
    };
    if (typeof alexa.voice.requestMicrophoneOpen !== 'function') return viaSkill('no page control');
    run.how = 'opened by the page';
    alexa.voice.requestMicrophoneOpen({
      onOpened: () => micOpened(run),
      onClosed: () => micClosed(run),
      onError: (reason) => viaSkill(String(reason)),
    });
  }

  function micOpened(run) {
    if (!run || current !== run) return;
    run.opened = true;
    if (run.alarm) return alarmMic(run, true);
    if (run.id === 'listen') {
      say('Listening. Try “what time is dinner” or “can you hear me”.');
      limit(20000, 'microphone opened, no words arrived');
    }
  }

  function micClosed(run) {
    if (!run || current !== run || !run.opened) return;
    run.closedAt = now();
    if (run.alarm) return alarmMic(run, false);
    if (run.id === 'listen') {
      say('Waiting for the words…');
      limit(8000, 'microphone opened, no words arrived');
    }
  }

  async function playClip(url) {
    const run = current;
    // Losing only the lip-sync marks still leaves playable audio.
    const clip = await Alexa.utils.speech.fetchAndDemuxMP3(url).catch((e) => {
      if (e && e.data && e.data.audioBuffer) return e.data;
      throw e;
    });
    const ctx = await context();
    const buffer = await ctx.decodeAudioData(clip.audioBuffer);
    if (current !== run) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const began = secs(run.at);
    src.onended = () => { if (current === run) finish(true, 'started in ' + began); };
    src.start();
  }

  function message(m) {
    const run = current;
    if (!run || !m) return;
    if (m.type === 'clip' && run.id === 'page') {
      if (!m.url) return finish(false, 'no audio came back');
      playClip(m.url).catch((e) => { if (current === run) finish(false, 'could not play it: ' + ((e && e.message) || 'error')); });
    } else if (m.type === 'ready' && run.id === 'listen') {
      openMic(run);
    } else if (m.type === 'ended' && run.alarm) {
      heard('Stopped');
      finish(true, 'stopped after ' + secs(run.at) + ', mic opened ' + run.alarm.opens + '×');
    } else if (m.type === 'unmatched' && run.alarm) {
      heard('Heard something, but not “stop”. Still ringing.');
    } else if (m.type === 'heard' || m.type === 'unmatched') {
      const got = m.type === 'heard';
      heard(got ? '“' + m.text + '”' : 'Alexa heard something but did not pass on the words.');
      if (run.id === 'talk') {
        if (got) run.turns++;
        limit(45000, 'stopped hearing after ' + run.turns);
      } else if (run.id === 'listen') {
        finish(got, (got ? 'heard' + (run.closedAt ? ' in ' + secs(run.closedAt) : '') : 'no match') + ', ' + (run.how || ''));
      }
    } else if (m.type === 'ended' && run.id === 'talk') {
      finish(run.turns > 0, run.turns + ' heard, then “stop”');
    } else if (m.type === 'ended' && run.id === 'listen') {
      heard('“stop”');
      finish(true, 'heard “stop”');
    }
  }

  function connect(a) {
    alexa = a;
    alexa.speech.onStarted(() => { if (current && current.id === 'alexa') current.began = secs(current.at); });
    alexa.speech.onStopped(() => { if (current && current.began) finish(true, 'started in ' + current.began); });
    alexa.voice.onMicrophoneOpened(() => micOpened(current));
    alexa.voice.onMicrophoneClosed(() => micClosed(current));
  }

  $('vt-open').onclick = () => { $('vt-panel').hidden = false; };
  $('vt-close').onclick = () => {
    if (current) {
      if (current.id === 'talk') stopTalk();
      else finish(false, 'stopped');
      send({ type: 'test', test: 'end' });
    }
    heard('');
    $('vt-panel').hidden = true;
  };

  return { connect, message, busy: () => !!current };
};
