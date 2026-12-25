import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
} from '@expo-google-fonts/jetbrains-mono';
import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
} from '@expo-google-fonts/space-grotesk';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFonts } from 'expo-font';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useAgent } from '../agent/useAgent';
import { useRealtime } from '../realtime/useRealtime';
import { playEarcon } from '../speech/tts';
import { HEARD } from '../speech/earcon';
import { useHermes } from '../hermes/useHermes';
import { useErrands } from '../hermes/useErrands';
import { DevControls } from '../controls/DevControls';
import { SlackPairing } from '../controls/SlackPairing';
import { speakableFromMrkdwn } from '../round/speakable';
import type { AskOptions, AskResult } from '../round/ask';
import { readBrightness, readDirective, wantsLook, type DeskDirective } from '../round/directives';
import { useSlack, type SlackStatus } from '../slack/useSlack';
import { initKokoro, type TtsEngineState } from '../speech/kokoro';
import { FOLLOWUP_WINDOW_MS } from '../speech/conversation';
import {
  dequeue,
  dropTs,
  enqueue,
  receive,
  threadRoot,
  type Adoptions,
  type LiveExchange,
  type ProactiveItem,
} from '../speech/proactive';
import { useEcho } from '../speech/useEcho';
import { useWakeWord } from '../speech/useWakeWord';
import { appendSpeechLog, clearSpeechLog, getSpeechLog, onSpeechEvent, readEvent } from '../speech/cuts';
import {
  clearNearMisses,
  clearWakeEvents,
  getNearMisses,
  getWakeEvents,
  WakeEvent,
} from '../speech/wakeLog';
import { useOtaUpdates } from '../updates/useOtaUpdates';
import { useVision } from '../vision/useVision';
import { CameraBadge } from '../vision/CameraBadge';
import { useResumeKey } from './useResumeKey';
import { usePresence } from '../presence/usePresence';
import { PresenceBadge } from '../presence/PresenceBadge';
import { greetingFor } from '../presence/presence';
import { readWatchCommand, watchReply } from '../presence/command';
import { isPresenceAvailable } from '../presence/native';
import { usePersonality } from '../personality/usePersonality';
import { fromPreset, nextPreset, nudge, personalityLabel, type Personality } from '../personality/traits';
import { personalityReply, readPersonalityCommand } from '../personality/command';
import { DESK_RULES, personaWith, personalityPrompt } from '../personality/prompt';
import { PERSONA } from '../agent/persona';
import { EXPRESSIONS } from './expression';
import { useExpression } from './useExpression';
import { QuestionMark } from './QuestionMark';
import { endsWithQuestion } from './question';
import { DEFAULT_EYE_COLOR, DESIGN_H, DESIGN_W, SIDE_COLUMN_W } from './constants';
import { Face } from './Face';
import { SideColumn, TranscriptEntry } from './SideColumn';
import type { FaceMode, MouthOutput } from './types';
import type { VisemeKey } from './visemes';
import type { DeskHandles } from '../agent/tools';
import { useSleep, SleepOverride } from './useSleep';
import { useBattery } from '../device/useBattery';
import { batteryReport } from '../device/battery';
import { useLocation } from '../location/useLocation';
import { locationReply } from '../location/place';
import { canDim, readScreenBrightness } from './brightness';
import { useLightMeter } from '../device/useLightMeter';
import { LightMeter } from '../device/LightMeter';
import { brightnessReport, changeLog, levelFromPercent, lightReport, percent, screenStatusLine, type BrightnessChange } from '../device/screen';
import type { BrightnessToken } from '../round/directives';
import { type Announced, announcedNote, remember, withAnnounced } from '../round/announced';
import { canListenJapanese } from '../speech/stt';
import { JAPANESE_UNAVAILABLE, LANGUAGE_LABEL, languageReply, readLanguageCommand, withLanguage, type ListenLang } from '../language/listen';
import { hhmm } from '../util/time';

const TRIPLE_TAP_WINDOW_MS = 800;
const SPEAK_TEST_LINE = 'The Q3 doc is filed under Platform Planning.';
const PROACTIVE_TEST_LINE = 'The two o’clock moved to one thirty.';
const WAKE_ENABLED_KEY = 'eva.wakeEnabled.v1';
const NOISE_FILTER_KEY = 'eva.noiseFilter.v1';
const CONV_ENABLED_KEY = 'eva.convEnabled.v1';
const ASIDES_ENABLED_KEY = 'eva.asidesEnabled.v1';
const PROACTIVE_ENABLED_KEY = 'eva.proactiveEnabled.v1';
const PRESENCE_ENABLED_KEY = 'eva.presenceEnabled.v1';
const BRAIN_LOCAL_KEY = 'eva.brainLocal.v1';
/** More than two brains, so the old boolean key is migrated once. */
const BRAIN_KEY = 'eva.brain.v2';

/**
 * How long a lapsed conversation keeps its realtime socket.
 *
 * The face reaches 'idle' only once the follow-up window has actually closed —
 * during a follow-up it cycles resting → listening → thinking → speaking and
 * never touches idle — so this is a grace period on top of a conversation that
 * is already over, not a second copy of the follow-up policy. It buys the
 * common case where someone thinks of one more thing: a re-wake inside it
 * reuses the live session and pays no handshake at all.
 */
const SOCKET_GRACE_MS = 45_000;

/** Which brain answers a round. */
type Brain = 'local' | 'realtime' | 'hermes' | 'slack';

/**
 * Single source for the Kokoro engine's user-facing wording: the transcript
 * line (null = stay silent) and the dev-overlay engine label. Download
 * progress is coarsened to 10% steps so the ~330MB fetch doesn't flood the
 * transcript; the caller dedupes repeats.
 */
function describeTtsState(s: TtsEngineState): { line: string | null; label: string } {
  switch (s.state) {
    case 'downloading': {
      const pct = Math.floor(s.progress * 10) * 10;
      return { line: `tts · kokoro downloading ${pct}%`, label: `kokoro ${pct}%` };
    }
    case 'loading':
      return { line: 'tts · kokoro loading', label: 'kokoro loading' };
    case 'ready':
      return { line: 'tts · kokoro ready', label: 'kokoro ready' };
    case 'error':
      return { line: 'tts · kokoro failed — using system voice', label: 'system voice' };
    case 'unavailable':
      // Expo Go / simulator without the dev build: silence, system voice covers it.
      return { line: null, label: 'system voice' };
  }
}

export function FaceScreen() {
  const [fontsLoaded] = useFonts({
    SpaceGrotesk_400Regular,
    SpaceGrotesk_500Medium,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  const { width, height } = useWindowDimensions();
  const k = Math.min(width / DESIGN_W, height / DESIGN_H);

  const [mode, setMode] = useState<FaceMode>('idle');
  const [output, setOutput] = useState<MouthOutput>('mouth');
  // Whether sound is actually coming out. The mode says 'speaking' across the
  // gaps inside a reply too, so this is what keeps the mouth from miming
  // through a synthesis pause or a tool call.
  const [voicing, setVoicing] = useState(true);
  const [colOn, setColOn] = useState(true);
  const [eyeColor, setEyeColor] = useState<string>(DEFAULT_EYE_COLOR);
  const [frozen, setFrozen] = useState<VisemeKey | null>(null);
  const [lastSaid, setLastSaid] = useState<string | null>(null);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [blinkNonce, setBlinkNonce] = useState(0);
  const [yawnNonce, setYawnNonce] = useState(0);
  const [devVisible, setDevVisible] = useState(false);
  const [pairingVisible, setPairingVisible] = useState(false);

  // Who she is (ASC-59): six sliders, persisted, read by every brain at
  // request time. And what the face is wearing over its mode — picked by Eva
  // in her replies with `[[face …]]`, otherwise the personality's resting face.
  const personality = usePersonality();

  // A "?" floats up when she finishes speaking on a question (ASC-59): the
  // moment she stops talking is when it becomes his turn.
  const [questionNonce, setQuestionNonce] = useState(0);
  const lastSaidRef = useRef<string | null>(null);
  lastSaidRef.current = lastSaid;
  const prevMode = useRef<FaceMode>(mode);
  useEffect(() => {
    if (prevMode.current === 'speaking' && mode !== 'speaking' && endsWithQuestion(lastSaidRef.current)) {
      setQuestionNonce((n) => n + 1);
    }
    prevMode.current = mode;
  }, [mode]);
  const face = useExpression(mode, personality.personality.traits, (e) =>
    log(`face · ${e.name}${e.intensity ? ` ${Math.round(e.intensity * 100)}%` : ''}`),
  );

  const log = useCallback((text: string) => {
    setEntries((prev) => [...prev.slice(-19), { time: hhmm(), text }]);
  }, []);

  // useSleep mounts last — it needs the round's state — but the tools, the
  // Slack listener and the ask wrapper all need to reach it, and the tool kit
  // captures its handles once at bring-up. So everything goes through a ref,
  // and the handles below never change identity.
  const sleepRef = useRef<DeskHandles & { setBrightness(level: number): Promise<BrightnessChange> }>({
    sleep: () => {},
    wake: () => {},
    setBrightness: async () => ({ before: null, after: null, until: 0 }),
  });
  const desk = useRef<DeskHandles>({
    sleep: () => sleepRef.current.sleep(),
    wake: () => sleepRef.current.wake(),
  }).current;
  const applyDirective = useCallback(
    (d: DeskDirective, from: string) => {
      log(`desk · ${d === 'sleep' ? 'going to sleep' : 'waking up'} (${from})`);
      if (d === 'sleep') desk.sleep();
      else desk.wake();
    },
    [desk, log],
  );

  // Screen brightness (ASC-46): Eva and hermes set it freely, and every change
  // is logged as before → after. Through sleepRef for the same reason as
  // `desk` — useSleep owns the level it holds.
  const setBrightness = useCallback(
    async (level: number, from: string): Promise<BrightnessChange> => {
      const change = await sleepRef.current.setBrightness(level);
      log(`desk · screen ${changeLog(change)} (${from})`);
      return change;
    },
    [log],
  );
  const screenHandles = useMemo(
    () => (canDim() ? { read: readScreenBrightness, set: (level: number) => setBrightness(level, 'eva') } : null),
    [setBrightness],
  );

  /** A `[[brightness …]]` from hermes: act on it, and say what happened back in Slack. */
  const applyBrightnessToken = useCallback(
    async (t: BrightnessToken, from: string): Promise<string> => {
      if (t.kind === 'invalid') return brightnessReport(t);
      if (t.kind === 'read') return brightnessReport({ kind: 'read', level: await readScreenBrightness() });
      const level = levelFromPercent(t.percent) as number;
      return brightnessReport({ kind: 'set', change: await setBrightness(level, from) });
    },
    [setBrightness],
  );

  // useSlack mounts before useEcho; the ref bridges tool activity to it.
  const noteToolRef = useRef<(label: string) => void>(() => {});

  // Proactive push. Eva @-mentions us to adopt a thread; her posts in it are
  // then spoken once the face is quiet. All refs — the drain is driven by
  // proactiveNonce instead, so a message arriving while Eva is *already* idle
  // still wakes the effect (nothing else about the render would change).
  const botUserIdRef = useRef<string | null>(null);
  const adoptions = useRef<Adoptions>({});
  const backlog = useRef<ProactiveItem[]>([]);
  const activeThread = useRef<string | null>(null);
  // The thread being talked through right now. Held open (until: null) for as
  // long as the face is busy, then given a grace period once it settles.
  const exchange = useRef<LiveExchange | null>(null);
  const [proactiveNonce, setProactiveNonce] = useState(0);

  const holdExchange = useCallback((threadTs: string) => {
    exchange.current = { threadTs, until: null };
  }, []);

  const pushProactive = useCallback(
    (item: ProactiveItem) => {
      const q = enqueue(backlog.current, item);
      backlog.current = q.queue;
      if (q.dropped) log('eva · dropped an older update (backlog full)');
      setProactiveNonce((n) => n + 1);
    },
    [log],
  );

  // Battery and charging state (ASC-45). Read freely — no consent gate, by
  // Michael's decision — and spoken up about unprompted when the cable comes
  // out or the level runs low, through the same quiet-face queue as hermes'
  // pushes. A build without expo-battery has none of this.
  const battery = useBattery({
    onAlert: (line) => {
      const at = Date.now();
      log(`eva · ${line}`);
      pushProactive({ ts: `battery.${at}`, threadTs: null, text: line, at });
    },
    onIssue: log,
  });
  const batteryHandles = useMemo(() => (battery.available ? { read: battery.read } : null), [battery.available, battery.read]);

  // Which town the desk is in (ASC-44). Read freely, like the battery — no
  // spoken ask, by Michael's decision — and only the town is ever kept.
  const location = useLocation({ onIssue: log });
  const locationHandles = useMemo(
    () =>
      location.available
        ? { stored: location.stored, ensurePermission: location.ensurePermission, refresh: location.refresh }
        : null,
    [location.available, location.stored, location.ensurePermission, location.refresh],
  );

  const slack = useSlack({
    onEvaMessage: (ev, settledAnAsk) => {
      // An answer already reaches the transcript as `said ·` when it's spoken.
      if (!settledAnAsk) log(`eva · ${speakableFromMrkdwn(ev.text ?? '')}`);
      const bot = botUserIdRef.current;
      if (!bot) return;
      // Fold every message, settled or not: an adopted thread's clock has to
      // stay fresh through ask replies and tool noise we'll never speak.
      const r = receive(ev, Date.now(), bot, adoptions.current, exchange.current);
      adoptions.current = r.adoptions;
      // A reply can reach us before its own ask registers, so this message may
      // already be queued as proactive — useEcho is about to speak it as the
      // round's answer, and it must not be spoken again.
      if (settledAnAsk) {
        backlog.current = dropTs(backlog.current, ev.ts);
        // Her answer is about to be spoken, so the thread is live from here.
        holdExchange(threadRoot(ev));
        return;
      }
      // A settled ask's directive is acted on by withDirectives, below. Here: a
      // goodnight that will be spoken sleeps after it is spoken; anything else
      // acts now. Waking never waits — the message itself would wake her.
      const carried = r.directive === 'sleep' && r.item !== null && proactiveRef.current;
      if (r.directive && !carried) applyDirective(r.directive, 'hermes');
      if (r.item) pushProactive(carried ? { ...r.item, after: 'sleep' } : r.item);
      // hermes reading the battery: answered in Slack, never spoken, and the
      // face is not woken for it.
      if (r.batteryRequest) {
        log('desk · battery requested (hermes)');
        void battery.read().then((reading) => slackRef.current.tell(batteryReport(reading)));
      }
      // The screen and the room (ASC-46), answered the same way. A light
      // reading turns the camera on for a second but never asks permission:
      // nobody may be in the room to answer a dialog.
      if (r.brightness) {
        void applyBrightnessToken(r.brightness, 'hermes').then((line) => slackRef.current.tell(line));
      }
      // Which town: a stored one goes straight back; with none stored the
      // sensor is read once — but only if iOS already allows it, since a
      // permission dialog could land on an empty room.
      if (r.locationRequest) {
        log('desk · location requested (hermes)');
        void (async () => {
          if (!location.available) return slackRef.current.tell(locationReply({ error: 'there is no location on this build.' }));
          const known = location.stored();
          if (known) return slackRef.current.tell(locationReply({ place: known }));
          if (!(await location.hasPermission())) {
            return slackRef.current.tell(locationReply({ error: "location access hasn't been granted on the desk yet." }));
          }
          slackRef.current.tell(locationReply(await location.refresh()));
        })();
      }
      if (r.lightRequest) {
        log('desk · light requested (hermes)');
        void (async () => {
          const result = await lightRef.current.measure(false);
          slackRef.current.tell(lightReport(result, await readScreenBrightness(), Date.now()));
        })();
      }
    },
    onIssue: log,
    onToolActivity: (label) => noteToolRef.current(label),
  });
  botUserIdRef.current = slack.botUserId;
  const slackRef = useRef(slack);
  slackRef.current = slack;

  // Continuous conversation: after a reply, keep listening for follow-ups
  // until the window lapses silently. Persisted, default on.
  const [convEnabled, setConvEnabled] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(CONV_ENABLED_KEY).then((v) => {
      if (v === '0') setConvEnabled(false);
    });
  }, []);

  const toggleConv = useCallback(() => {
    setConvEnabled((v) => {
      void AsyncStorage.setItem(CONV_ENABLED_KEY, v ? '0' : '1');
      return !v;
    });
  }, []);

  // The language she listens for (ASC-204): asked for out loud, and it lasts
  // for the conversation. The ref is what the next mic reads, because the
  // switch and the mic opening can land in the same render.
  const [language, setLanguageState] = useState<ListenLang>('en');
  const languageRef = useRef<ListenLang>('en');
  /** What the last conversation was in, so "I wasn't done" resumes in it. */
  const endedIn = useRef<ListenLang>('en');
  const setLanguage = useCallback(
    (next: ListenLang) => {
      if (languageRef.current === next) return;
      languageRef.current = next;
      setLanguageState(next);
      log(`language · ${LANGUAGE_LABEL[next]}`);
    },
    [log],
  );
  // Idle is exactly "the conversation is over" — follow-ups never reach it.
  // With continuous conversation off every reply ends there, so reverting would
  // undo the switch before he could use it: then it holds until he switches back.
  useEffect(() => {
    if (mode !== 'idle') return;
    endedIn.current = languageRef.current;
    if (convEnabled) setLanguage('en');
  }, [mode, convEnabled, setLanguage]);

  // Apple's noise suppression on every listen, wake and command alike (ASC-37).
  // Persisted, default off until it has been tried in a noisy room — it may
  // lower speaker volume.
  const [noiseFilter, setNoiseFilter] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(NOISE_FILTER_KEY).then((v) => {
      if (v === '1') setNoiseFilter(true);
    });
  }, []);

  const toggleNoiseFilter = useCallback(() => {
    setNoiseFilter((v) => {
      void AsyncStorage.setItem(NOISE_FILTER_KEY, v ? '0' : '1');
      return !v;
    });
  }, []);

  // Thinking asides: spoken fillers + tool narration during Eva's wait.
  // Persisted, default on.
  const [asidesEnabled, setAsidesEnabled] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(ASIDES_ENABLED_KEY).then((v) => {
      if (v === '0') setAsidesEnabled(false);
    });
  }, []);

  const toggleAsides = useCallback(() => {
    setAsidesEnabled((v) => {
      void AsyncStorage.setItem(ASIDES_ENABLED_KEY, v ? '0' : '1');
      return !v;
    });
  }, []);

  // Proactive push: speak Eva's unprompted messages. Off leaves them in the
  // transcript, as before. Persisted, default on.
  const [proactiveEnabled, setProactiveEnabled] = useState(true);
  const proactiveRef = useRef(true);
  proactiveRef.current = proactiveEnabled;

  useEffect(() => {
    AsyncStorage.getItem(PROACTIVE_ENABLED_KEY).then((v) => {
      if (v === '0') setProactiveEnabled(false);
    });
  }, []);

  const toggleProactive = useCallback(() => {
    setProactiveEnabled((v) => {
      void AsyncStorage.setItem(PROACTIVE_ENABLED_KEY, v ? '0' : '1');
      return !v;
    });
  }, []);

  // Presence (ASC-47): the camera watches for whether anyone is at the desk.
  // A standing yes, so default on; "stop watching" turns it off and it stays
  // off, across launches, until he says otherwise. Starts false so nothing
  // runs before the stored choice is read — off must never flash on.
  const [presenceEnabled, setPresenceEnabledState] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(PRESENCE_ENABLED_KEY).then((v) => setPresenceEnabledState(v !== '0'));
  }, []);
  const setPresenceEnabled = useCallback((on: boolean) => {
    setPresenceEnabledState(on);
    void AsyncStorage.setItem(PRESENCE_ENABLED_KEY, on ? '1' : '0');
  }, []);

  // Which brain answers: the local chat loop (default), the realtime session,
  // or the remote Eva over Slack. Kept switchable so they can be compared on
  // the same device — and because Slack is still the only route to Eva's real
  // tools. Persisted.
  const [brain, setBrain] = useState<Brain>('local');

  useEffect(() => {
    void (async () => {
      const stored = await AsyncStorage.getItem(BRAIN_KEY);
      if (stored === 'local' || stored === 'realtime' || stored === 'hermes' || stored === 'slack') {
        setBrain(stored);
        return;
      }
      // Migrate the two-brain boolean once. Nothing writes it any more, so a
      // device that has never seen the realtime brain still comes up where it
      // was left rather than reset to the default.
      const legacy = await AsyncStorage.getItem(BRAIN_LOCAL_KEY);
      if (legacy === '0') setBrain('slack');
    })();
  }, []);

  const toggleBrain = useCallback(() => {
    setBrain((b) => {
      const next: Brain =
        b === 'local' ? 'realtime' : b === 'realtime' ? 'hermes' : b === 'hermes' ? 'slack' : 'local';
      void AsyncStorage.setItem(BRAIN_KEY, next);
      return next;
    });
  }, []);

  // Mounted before useAgent: the tool spec list is built once at bring-up, so
  // whether there is a camera has to be known by then.
  const vision = useVision({ onIssue: log });

  // A captured photo comes off the side column shortly after the answer has
  // been spoken (ASC-50). Leaving `speaking` is that moment: the face stays in
  // speaking through every gap inside one reply, and the consent question's
  // own speech end predates the capture, which thumbnailDeadline ignores.
  const spokeRef = useRef(false);
  const { replyEnded } = vision;
  useEffect(() => {
    if (mode === 'speaking') spokeRef.current = true;
    else if (spokeRef.current) {
      spokeRef.current = false;
      replyEnded();
    }
  }, [mode, replyEnded]);

  // The front camera as a light meter (ASC-46): no photo kept, no consent ask.
  // It stands down while camera_look's viewfinder holds the camera.
  const previewingRef = useRef(false);
  previewingRef.current = vision.state.previewing;
  const lightMeter = useLightMeter({ cameraBusy: () => previewingRef.current, onIssue: log });
  const lightRef = useRef(lightMeter);
  lightRef.current = lightMeter;
  const lightHandles = useMemo(
    () => (lightMeter.available ? { measure: (mayAsk: boolean) => lightRef.current.measure(mayAsk) } : null),
    [lightMeter.available],
  );

  // Questions Eva handed to hermes and walked away from. An answer arrives
  // minutes later and is spoken through the proactive queue — the same path
  // her unprompted Slack messages take, with the same wait-for-a-quiet-face
  // drain — so there is no second delivery mechanism here.
  //
  // Mounted before useAgent because `ask_other_half` is only offered when a
  // hermes is configured, and that list is fixed at bring-up.
  const errands = useErrands({
    onIssue: log,
    onResult: (line) => {
      const at = Date.now();
      log(`eva · ${line}`);
      pushProactive({ ts: `errand.${at}`, threadTs: null, text: line, at });
      // Record it as something Eva said, so the conversation does not have a
      // hole where she answered a question she then has no memory of asking.
      // Only the brain that owns the session writes to it: both local brains
      // hold a copy of the same file, and two writers would diverge.
      if (brainRef.current === 'realtime') void realtimeRef.current.note(line);
    },
  });

  // Both local brains are offered the same tools and the same memory; they
  // differ only in how they talk to OpenAI. Sharing the handles keeps that
  // true by construction rather than by two lists staying in step.
  const brainOptions = {
    onIssue: log,
    onUsage: log,
    vision: vision.available
      ? {
          ensurePermission: vision.ensurePermission,
          showPreview: vision.showPreview,
          hidePreview: vision.hidePreview,
          takePhoto: vision.takePhoto,
        }
      : null,
    resolvePhoto: vision.resolvePhoto,
    errands: errands.configured ? { start: errands.start, send: errands.send } : null,
    desk,
    battery: batteryHandles,
    location: locationHandles,
    batteryReading: battery.last,
    screen: screenHandles,
    light: lightHandles,
    screenStatus: async () => screenStatusLine(await readScreenBrightness(), lightRef.current.lastReading(), Date.now()),
    persona: () => personaWith(PERSONA, personality.ref.current),
    personalityLine: () => [DESK_RULES, personalityPrompt(personality.ref.current)].filter(Boolean).join('\n\n'),
  };

  const agent = useAgent(brainOptions);

  // The same round contract over a socket that only exists while someone is
  // talking. Mounted always, dialled only on a wake and only when selected.
  const realtime = useRealtime(brainOptions);

  // Eva's other half answering the spoken turn herself. Takes the same options
  // object and uses almost none of it: no client tools means no vision, no
  // errands and no photos. See useHermes for why each absence is measured.
  const hermesBrain = useHermes(brainOptions);
  const hermesRef = useRef(hermesBrain);
  hermesRef.current = hermesBrain;

  /**
   * Handles of whichever brain is selected. All of them return the same shape,
   * so the overlay's buttons read from one place instead of a ternary each —
   * which is also what keeps a fourth brain from needing a fifth edit.
   * Slack has no session or model of its own and shares the agent's.
   */
  const selected = brain === 'realtime' ? realtime : brain === 'hermes' ? hermesBrain : agent;

  /**
   * The hermes and Slack brains have no device tools, so a "go to sleep" they
   * answer comes back as a `[[sleep]]` in the reply text (directives.ts). It is
   * already stripped from what is spoken; this is where it is acted on. Applied
   * to every brain — a local reply carrying one is just as unambiguous.
   */
  const withDirectives =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      const result = await ask(text, opts);
      const d = result.kind === 'reply' ? readDirective(result.raw) : null;
      if (d) applyDirective(d, brainRef.current);
      // hermes answering the turn sets the screen with a token, not a tool.
      const b = result.kind === 'reply' ? readBrightness(result.raw) : null;
      if (b?.kind === 'set') void applyBrightnessToken(b, brainRef.current);
      return result;
    };

  /**
   * A Slack-brain answer carrying `[[look]]` is hermes asking to see (ASC-43).
   * It arrived whole over Slack, so nothing has been said yet: `see` speaks it
   * as the consent question, runs the gate, and takes the photo back to hermes
   * over the API server — Slack is not a channel a photo can ride. The hermes
   * brain handles its own `[[look]]` inside `ask`, so it is not wrapped.
   * Outside withDirectives, so a `[[sleep]]` in the same message still counts.
   */
  const withLook =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      const result = await ask(text, opts);
      if (result.kind !== 'reply' || !wantsLook(result.raw)) return result;
      if (hermesRef.current.status !== 'ready') {
        log('hermes · asked to look, but no API server is configured to send a photo to');
        return result;
      }
      return hermesRef.current.see(result.raw, opts, text);
    };

  /**
   * "Stop watching" is answered here, before any brain hears it: the promise
   * is that he can turn the camera off by voice at any time, on every brain,
   * without depending on a model choosing to call a tool (command.ts).
   */
  const withWatchCommand =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      const cmd = readWatchCommand(text);
      if (!cmd) return ask(text, opts);
      const available = isPresenceAvailable();
      if (available) setPresenceEnabled(cmd === 'start');
      log(`presence · ${cmd === 'stop' ? 'stopped watching' : 'watching again'} (asked)`);
      const line = watchReply(cmd, available, languageRef.current);
      const t = Date.now();
      return { kind: 'reply', raw: line, speakable: line, postedAt: t, replyAt: t };
    };

  /**
   * Each round starts from the resting face, so a reaction to the last answer
   * doesn't carry into the next one. The faces Eva picks in the reply are
   * played by useEcho's cue player, each when the speech reaches it (onFace).
   */
  const withFace =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      face.rest();
      return ask(text, opts);
    };

  /**
   * "Be more sassy" is answered here, before any brain hears it, for the same
   * reason "stop watching" is (personality/command.ts). The change reaches the
   * brains on their next request.
   */
  const withPersonalityCommand =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      const cmd = readPersonalityCommand(text);
      if (!cmd) return ask(text, opts);
      const before = personality.ref.current;
      let next: Personality = before;
      let atLimit = false;
      if (cmd.kind === 'preset') next = fromPreset(cmd.id);
      else if (cmd.kind === 'nudge') {
        next = nudge(before, cmd.trait, cmd.dir);
        atLimit = next.traits[cmd.trait] === before.traits[cmd.trait];
      }
      if (next !== before) {
        personality.set(next);
        log(`personality · ${personalityLabel(before)} → ${personalityLabel(next)}`);
      }
      const line = personalityReply(cmd, personalityLabel(next), atLimit);
      const t = Date.now();
      return { kind: 'reply', raw: line, speakable: line, postedAt: t, replyAt: t };
    };

  /**
   * What the desk just said unprompted, handed to the next turn (ASC-97). The
   * brain answering it never saw a proactive message — the device spoke it —
   * so without this a one-word answer to an Agent Works question arrives with
   * no question in front of it. Taken once, whatever its age; see announced.ts.
   * Inside the device commands, so "stop watching" is still read as said.
   */
  const announced = useRef<Announced[]>([]);
  const withAnnouncedNote =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      const note = announcedNote(announced.current, Date.now());
      announced.current = [];
      if (note) log('desk · told the brain what was just announced');
      return ask(withAnnounced(text, note), opts);
    };

  /**
   * "Let's speak Japanese" (ASC-204), answered here for the same reason. When
   * the phone can't recognize Japanese by itself she says so and stays in
   * English: the alternative is audio going to Apple.
   */
  const withLanguageCommand =
    (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    async (text: string, opts?: AskOptions): Promise<AskResult> => {
      const next = readLanguageCommand(text);
      // Every brain is told when he is speaking Japanese, turn by turn.
      if (!next) return ask(withLanguage(text, languageRef.current), opts);
      const able = next === 'en' || canListenJapanese();
      if (able) setLanguage(next);
      else log('language · no on-device Japanese recognition');
      const line = able ? languageReply(next) : JAPANESE_UNAVAILABLE;
      const t = Date.now();
      return { kind: 'reply', raw: line, speakable: line, postedAt: t, replyAt: t };
    };

  /** Everything the device answers or acts on around a brain, in one place. */
  const atDesk = (ask: (text: string, opts?: AskOptions) => Promise<AskResult>) =>
    withWatchCommand(withPersonalityCommand(withLanguageCommand(withFace(ask))));

  const echo = useEcho({
    setMode,
    onHeard: (text) => log(`heard · ${text}`),
    onSaid: (text) => {
      setLastSaid(text);
      log(`said · ${text}`);
    },
    onIssue: (message) => log(message),
    onVoicing: setVoicing,
    // Local brain answers directly. On the Slack brain, answers to a proactive
    // message go back into its thread; anything the user starts posts at
    // channel level, as before. Undefined (unpaired, no local key) is
    // load-bearing: it drops useEcho back to the Phase-1 echo.
    ask:
      brain === 'local'
        ? agent.status === 'unconfigured'
          ? undefined
          : atDesk(withDirectives(withAnnouncedNote(agent.ask)))
        : brain === 'realtime'
          ? realtime.status === 'unconfigured'
            ? undefined
            : atDesk(withDirectives(withAnnouncedNote(realtime.ask)))
          : brain === 'hermes'
            ? hermesBrain.status === 'unconfigured'
              ? undefined
              : atDesk(withDirectives(withAnnouncedNote(hermesBrain.ask)))
            : slack.status === 'unpaired'
              ? undefined
              : atDesk(withLook(withDirectives((text: string) => slack.ask(text, activeThread.current ?? undefined)))),
    onLatency: (line) => {
      log(line);
      console.log(`[latency] ${line}`);
    },
    conversation: convEnabled,
    asides: asidesEnabled,
    noiseFilter,
    onFace: face.express,
    onNote: log,
    listenLang: () => languageRef.current,
    onReopen: () => setLanguage(endedIn.current),
  });

  noteToolRef.current = echo.noteToolActivity;

  // Kokoro engine bring-up: one-time model download (first run) + load, with
  // transcript breadcrumbs.
  const [ttsState, setTtsState] = useState<TtsEngineState>({ state: 'unavailable' });
  const lastTtsLine = useRef<string | null>(null);
  useEffect(() => {
    void initKokoro((s) => {
      setTtsState(s);
      const { line } = describeTtsState(s);
      if (line && line !== lastTtsLine.current) {
        lastTtsLine.current = line;
        log(line);
      }
    });
  }, [log]);

  // Connection breadcrumbs: one line per up/down edge. Retry cycles bounce
  // between disconnected and connecting, so tracking the last *logged* edge —
  // not the last status — keeps an outage from flooding the transcript.
  const linkLogged = useRef<'up' | 'down' | null>(null);
  useEffect(() => {
    const s: SlackStatus = slack.status;
    if (s === 'connected' && linkLogged.current !== 'up') {
      linkLogged.current = 'up';
      log('slack · connected');
    } else if (s === 'disconnected' && linkLogged.current !== 'down') {
      linkLogged.current = 'down';
      log('slack · offline (retrying)');
    } else if (s === 'unpaired' && linkLogged.current !== null) {
      linkLogged.current = null;
      log('slack · unpaired');
    }
  }, [slack.status, log]);

  // Wake watching. `echoBusy` bridges the gap between claiming a round (the
  // recognizer isn't ours anymore) and the face actually leaving idle; it
  // clears when the round settles back to idle. Suspending on any non-idle
  // mode also keeps the watcher off while Eva speaks — she must never wake
  // on her own voice.
  const [wakeEnabled, setWakeEnabled] = useState(false);
  const [echoBusy, setEchoBusy] = useState(false);
  const [wakeEvents, setWakeEvents] = useState<WakeEvent[]>([]);
  const [nearMisses, setNearMisses] = useState<WakeEvent[]>([]);
  // Every reply traced end to end, and every early stop (ASC-67): what the
  // brain sent, what reached the speaker, what was synthesized and played, and
  // how it ended. All of it goes in the on-device log the overlay shows, so a
  // whole evening survives the transcript's 20 lines; only a suspect one is
  // also a transcript line.
  const [speechLog, setSpeechLog] = useState<WakeEvent[]>([]);
  useEffect(() => {
    onSpeechEvent((e) => {
      const { line, suspect } = readEvent(e);
      if (suspect) log(`speech · ${suspect} · ${line}`);
      void appendSpeechLog(`${brainRef.current} · ${suspect ? `⚠ ${suspect} · ` : ''}${line}`);
    });
    return () => onSpeechEvent(null);
  }, [log]);

  useEffect(() => {
    AsyncStorage.getItem(WAKE_ENABLED_KEY).then((v) => {
      if (v === '1') setWakeEnabled(true);
    });
  }, []);

  useEffect(() => {
    if (mode !== 'idle') return;
    setEchoBusy(false);
    // The exchange is off screen; give it a grace period covering the
    // follow-up window before its thread counts as quiet again.
    const live = exchange.current;
    if (live && live.until === null) exchange.current = { ...live, until: Date.now() + FOLLOWUP_WINDOW_MS };

    // The conversation has actually lapsed: during a follow-up the face cycles
    // resting → listening → thinking → speaking and never reaches idle, so
    // arriving here means the window closed. Let the socket go after a grace,
    // and cancel that on the way back out — a re-wake inside it keeps the
    // session, and with it everything already said.
    if (brain !== 'realtime') return;
    const timer = setTimeout(() => realtimeRef.current.disconnect(), SOCKET_GRACE_MS);
    return () => clearTimeout(timer);
  }, [mode, brain]);

  const echoRef = useRef(echo);
  echoRef.current = echo;
  // Read by callbacks that must not re-subscribe when the brain changes — the
  // wake handler above all, since re-creating it restarts the wake watcher.
  const realtimeRef = useRef(realtime);
  realtimeRef.current = realtime;
  const brainRef = useRef(brain);
  brainRef.current = brain;
  const devVisibleRef = useRef(false);

  // Every round starter — dev buttons, wake detections, and Phase 3's
  // Eva-initiated replies — must claim the round through here, so the wake
  // watcher stands down before useEcho's async ramp-up grabs the mic.
  const startRound = useCallback((begin: () => void) => {
    setEchoBusy(true);
    begin();
  }, []);

  /** Round starters the user drove: their questions belong at channel level. */
  const startUserRound = useCallback(
    (begin: () => void) => {
      activeThread.current = null;
      startRound(begin);
    },
    [startRound],
  );

  // Drain one backlogged message per genuinely quiet moment. Going through
  // startRound is what stands the wake watcher down before Eva speaks; the
  // face is still 'idle' at this point, so nothing else has claimed the mic.
  useEffect(() => {
    // Switched off, Eva's messages are transcript-only and nothing piles up —
    // switching it back on must not unleash everything said in the meantime.
    if (!proactiveEnabled) {
      backlog.current = [];
      return;
    }
    if (mode !== 'idle' || echoBusy) return;
    const d = dequeue(backlog.current);
    if (!d.item) return;
    backlog.current = d.queue;
    // Null for anything that did not come from Slack — an errand answer, or the
    // overlay's test line. Assigning it anyway would point a follow-up at a
    // thread that does not exist, and it would go nowhere without a word.
    activeThread.current = d.item.threadTs;
    if (d.item.threadTs) holdExchange(d.item.threadTs);
    const { text } = d.item;
    face.rest();
    // Pending until the round below has finished: she says it, then sleeps.
    if (d.item.after) applyDirective(d.item.after, 'hermes');
    if (d.item.look) {
      // hermes asking to see (ASC-43). The announcement *is* the consent
      // question; `see` gates, shoots and streams hermes' answer, all in the
      // one round. With nowhere to send a photo, the words are still said.
      if (hermesRef.current.status === 'ready') {
        startRound(() => echoRef.current.announce(text, (opts) => hermesRef.current.see(text, opts)));
        return;
      }
      log('hermes · asked to look, but no API server is configured to send a photo to');
      if (!text) return;
    }
    // The next turn's brain never saw this (ASC-97). Not for the `see` round
    // above, which hands the question to hermes itself.
    announced.current = remember(announced.current, text, Date.now());
    // A message with faces or pauses in it (ASC-59) is played through the
    // same cue player as a streamed reply, so each lands where it was written.
    const cued = d.item.cued;
    if (cued) {
      startRound(() =>
        echoRef.current.announce(text, async (opts) => {
          const t = Date.now();
          opts.onDelta?.(cued);
          return { kind: 'reply', raw: cued, speakable: text, postedAt: t, replyAt: t };
        }),
      );
      return;
    }
    startRound(() => echoRef.current.announce(text));
  }, [mode, echoBusy, proactiveEnabled, proactiveNonce, holdExchange, startRound, applyDirective, face.rest]);

  const onWake = useCallback(
    (snippet: string) => {
      log(`wake · ${snippet}`);
      // "I heard you", before anything else — the recognizer still has to tear
      // down and restart, and that ramp-up is otherwise a second of nothing.
      playEarcon(HEARD);
      // Dial before the mic opens. The handshake, the session config and the
      // seed all land while the question is still being spoken, so by the time
      // there is anything to ask the socket is already up — which is the whole
      // reason the realtime brain is faster to first word.
      if (brainRef.current === 'realtime') realtimeRef.current.connect();
      startUserRound(() => void echoRef.current.listen(Date.now()));
      // Count refresh is cosmetic; skip the storage read unless the overlay
      // is showing (it re-reads on every open anyway).
      if (devVisibleRef.current) void getWakeEvents().then(setWakeEvents);
    },
    [log, startUserRound],
  );

  const wake = useWakeWord({
    enabled: wakeEnabled,
    noiseFilter,
    suspended: echoBusy || mode !== 'idle',
    onWake,
    onIssue: log,
  });

  const toggleWake = useCallback(() => {
    setWakeEnabled((v) => {
      void AsyncStorage.setItem(WAKE_ENABLED_KEY, v ? '0' : '1');
      return !v;
    });
  }, []);

  // Over-the-air updates, applied without a relaunch. Everything that would be
  // lost to a reload is in memory here — the backlog, the errands, the round —
  // so this is the one place that can see all of it. The rule is reload.ts.
  const errandsInFlightRef = useRef(0);
  errandsInFlightRef.current = errands.inFlight;
  const updates = useOtaUpdates({
    idle: mode === 'idle' && !echoBusy,
    gate: () => ({
      backlog: backlog.current.length,
      errandsInFlight: errandsInFlightRef.current,
      overlayOpen: devVisibleRef.current,
    }),
    onIssue: log,
  });

  // Night (ASC-33): dimmed from 22:00 to 06:00, and asleep after ten quiet
  // minutes. Anything under way keeps her awake — a round, the overlay — and a
  // touch anywhere brightens her for a minute. The face stays 'idle' while she
  // sleeps, so the wake word still reaches her.
  // Presence (ASC-47). Someone sitting down wakes her, and after a real
  // absence she greets them — unless the room is busy, she is mid-round, or
  // proactive speech is off. It steps aside while camera_look's viewfinder
  // (or the light meter) needs the front camera.
  const pokeRef = useRef<() => void>(() => {});
  const stirRef = useRef<() => void>(() => {});
  const lastGreetAt = useRef<number | null>(null);
  const presence = usePresence({
    enabled: presenceEnabled,
    // Both camera_look's viewfinder and ASC-46's light meter need the front
    // camera to themselves; presence steps aside for either.
    paused: vision.state.previewing || lightMeter.metering,
    onIssue: log,
    // Motion or a face on a look wakes the screen (ASC-55); only a face greets.
    onStir: () => stirRef.current(),
    onArrive: (awayMs, busy) => {
      pokeRef.current();
      const now = new Date();
      const line = greetingFor({ awayMs, busy, now, lastGreetAt: lastGreetAt.current });
      log(`presence · someone sat down after ${Math.round(awayMs / 60_000)}m${busy ? ' (busy room)' : ''}`);
      if (!line || !proactiveRef.current || mode !== 'idle' || echoBusy) return;
      lastGreetAt.current = now.getTime();
      // Just the greeting: it asks nothing, so no follow-up mic after it (ASC-221).
      startRound(() => echoRef.current.announce(line, undefined, 'greeting'));
    },
  });

  const [sleepOverride, setSleepOverride] = useState<SleepOverride>('auto');
  const sleep = useSleep({
    busy: mode !== 'idle' || echoBusy || devVisible,
    override: sleepOverride,
    away: presence.away,
    dayDim: presence.watching,
  });
  pokeRef.current = sleep.poke;
  stirRef.current = sleep.stir;
  sleepRef.current = sleep;
  const cycleSleep = useCallback(() => {
    setSleepOverride((o) => (o === 'auto' ? 'dim' : o === 'dim' ? 'asleep' : 'auto'));
  }, []);
  const presenceLabel = !presence.available
    ? 'not in this build'
    : !presenceEnabled
      ? 'off'
      : presence.status !== 'running'
        ? presence.status
        : presence.away
          ? 'nobody — asleep'
          : presence.here
            ? `${presence.faces} face${presence.faces === 1 ? '' : 's'} · here${presence.busy ? ' · busy' : ''}`
            : `${presence.faces} face${presence.faces === 1 ? '' : 's'} · nobody`;
  const sleepLabel =
    `${sleepOverride === 'auto' ? 'auto' : `pinned ${sleepOverride}`} · ${sleep.phase}` +
    (sleep.told && sleepOverride === 'auto' ? ` · ${sleep.told}` : '') +
    (sleep.held ? ` · screen held at ${percent(sleep.held.level)}% till ${hhmm(sleep.held.until)}` : '') +
    (canDim() ? '' : ' · no dimming in this build');

  // Manual mode picks abandon any in-flight speech round, like the design's pick().
  const pickMode = useCallback(
    (m: FaceMode) => {
      echo.cancel();
      setFrozen(null);
      setMode(m);
    },
    [echo],
  );

  // Headless TTS check: EXPO_PUBLIC_TTS_AUTOTEST=1 speaks the test line once
  // shortly after launch, so the pipeline can be exercised without touching
  // the screen (used when driving the simulator from the CLI).
  const autoTested = useRef(false);
  React.useEffect(() => {
    if (!process.env.EXPO_PUBLIC_TTS_AUTOTEST || autoTested.current) return;
    autoTested.current = true;
    // "1" keeps the classic 4s; a larger value is a delay in ms (e.g. 12000 to
    // let the Kokoro engine finish loading first and exercise that path).
    const delay = Math.max(4000, Number(process.env.EXPO_PUBLIC_TTS_AUTOTEST) || 0);
    const id = setTimeout(() => echo.say(SPEAK_TEST_LINE), delay);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Headless Slack round trip: EXPO_PUBLIC_ASK_AUTOTEST="question" asks Eva
  // once after launch (waits out env pairing + socket connect first).
  const askTested = useRef(false);
  React.useEffect(() => {
    const question = process.env.EXPO_PUBLIC_ASK_AUTOTEST;
    if (!question || askTested.current) return;
    askTested.current = true;
    const id = setTimeout(() => {
      log(`asked · ${question}`);
      startUserRound(() => echoRef.current.ask(question));
    }, 8000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    devVisibleRef.current = devVisible;
    if (devVisible) {
      void getWakeEvents().then(setWakeEvents);
      void getNearMisses().then(setNearMisses);
      void getSpeechLog().then(setSpeechLog);
    }
  }, [devVisible]);

  const taps = useRef<number[]>([]);
  const onHotspotTap = useCallback(() => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < TRIPLE_TAP_WINDOW_MS), now];
    if (taps.current.length >= 3) {
      taps.current = [];
      setDevVisible((v) => !v);
    }
  }, []);

  // Rebuild the canvas after any trip out of the foreground; see useResumeKey.
  const faceKey = useResumeKey();

  const colW = colOn ? SIDE_COLUMN_W * k : 0;
  const faceW = width - colW;

  return (
    <View style={styles.root} onTouchStart={sleep.poke}>
      <Face
        key={faceKey}
        mode={mode}
        eyeColor={eyeColor}
        output={output}
        voicing={voicing}
        frozen={frozen}
        width={faceW}
        height={height}
        k={k}
        blinkNonce={blinkNonce}
        yawnNonce={yawnNonce}
        asleep={sleep.phase === 'asleep'}
        expression={face.expression}
      />
      <QuestionMark nonce={questionNonce} eyeColor={eyeColor} k={k} width={faceW} height={height} />
      {colOn && fontsLoaded && (
        <SideColumn
          mode={mode}
          eyeColor={eyeColor}
          k={k}
          width={colW}
          lastSaid={lastSaid}
          entries={entries}
          watching={wake.status === 'watching'}
          language={language}
          connection={slack.status}
          vision={
            vision.available
              ? { ...vision.state, onCameraReady: vision.onCameraReady }
              : undefined
          }
        />
      )}

      {/* On the face itself, not only in the side column, which can be off. */}
      {vision.state.previewing && fontsLoaded && <CameraBadge eyeColor={eyeColor} k={k} right={colW} />}
      {lightMeter.metering && <LightMeter onReady={lightMeter.onReady} />}

      {/* The camera is running, so the face says so (ASC-47) — a dot, not a label (ASC-53). */}
      {presence.watching && <PresenceBadge k={k} right={colW} />}

      <Pressable style={styles.hotspot} onPress={onHotspotTap} />

      {devVisible && fontsLoaded && (
        <DevControls
          mode={mode}
          output={output}
          colOn={colOn}
          eyeColor={eyeColor}
          frozen={frozen}
          onMode={pickMode}
          onBlink={() => {
            pickMode('idle');
            setBlinkNonce((n) => n + 1);
          }}
          onYawn={() => {
            pickMode('idle');
            setYawnNonce((n) => n + 1);
          }}
          onOutput={setOutput}
          onToggleCol={() => setColOn((v) => !v)}
          onColor={setEyeColor}
          onFreeze={(v) => {
            setFrozen(v);
            if (v) setOutput('mouth');
          }}
          ttsEngine={describeTtsState(ttsState).label}
          onSpeakTest={() => {
            echo.cancel();
            startUserRound(() => echo.say(SPEAK_TEST_LINE));
          }}
          onListen={() => {
            echo.cancel();
            startUserRound(() => void echo.listen());
          }}
          convEnabled={convEnabled}
          onToggleConv={toggleConv}
          asidesEnabled={asidesEnabled}
          onToggleAsides={toggleAsides}
          proactiveEnabled={proactiveEnabled}
          onToggleProactive={toggleProactive}
          onProactiveTest={() => {
            const at = Date.now();
            log(`eva · ${PROACTIVE_TEST_LINE}`);
            pushProactive({ ts: `test.${at}`, threadTs: null, text: PROACTIVE_TEST_LINE, at });
          }}
          onClose={() => setDevVisible(false)}
          wakeEnabled={wakeEnabled}
          wakeStatus={wake.status}
          wakeEvents={wakeEvents}
          onToggleWake={toggleWake}
          onClearWakeLog={() => {
            void clearWakeEvents().then(() => setWakeEvents([]));
          }}
          noiseFilter={noiseFilter}
          onToggleNoiseFilter={toggleNoiseFilter}
          nearMisses={nearMisses}
          onClearNearMisses={() => {
            void clearNearMisses().then(() => setNearMisses([]));
          }}
          speechLog={speechLog}
          onClearSpeechLog={() => {
            void clearSpeechLog().then(() => setSpeechLog([]));
          }}
          brain={brain}
          onToggleBrain={toggleBrain}
          realtimeConnection={brain === 'realtime' ? realtime.connection : null}
          agentModel={selected.model ?? 'no key'}
          onEndSession={() => void selected.endSession()}
          visionAvailable={vision.available}
          onLookTest={() => {
            echo.cancel();
            // Deliberately the same order as runCameraLook: permission before
            // anything is spoken, viewfinder before the question so the camera
            // warms up while it plays, shutter only after a yes.
            startUserRound(() => {
              void (async () => {
                if (!(await vision.ensurePermission())) {
                  log('vision · camera access denied');
                  return;
                }
                vision.showPreview();
                try {
                  await echoRef.current.look(async () => {
                    const shot = await vision.takePhoto();
                    log('error' in shot ? `vision · ${shot.error}` : `vision · captured ${shot.photo.id}`);
                  });
                } finally {
                  vision.hidePreview();
                }
              })();
            });
          }}
          locationAvailable={location.available}
          placeName={location.place?.name ?? null}
          onSetLocation={() => {
            void (async () => {
              if (!(await location.ensurePermission())) {
                log('location · access denied');
                return;
              }
              await location.refresh();
            })();
          }}
          onForgetAll={() => {
            // Photos are part of what she remembers, so they go too — and
            // their cache files with them.
            vision.forgetPhotos();
            void selected.forgetAll();
          }}
          onCycleModel={() => void selected.cycleModel()}
          errandsInFlight={errands.configured ? errands.inFlight : null}
          sleepLabel={sleepLabel}
          onCycleSleep={cycleSleep}
          presenceEnabled={presenceEnabled}
          presenceLabel={presenceLabel}
          onTogglePresence={() => setPresenceEnabled(!presenceEnabled)}
          personalityLabel={personalityLabel(personality.personality)}
          onCyclePersonality={() => {
            const next = nextPreset(personality.ref.current);
            personality.set(next);
            log(`personality · ${personalityLabel(next)} (overlay)`);
          }}
          expressionLabel={`${face.expression.name}${face.expression.intensity ? ` ${Math.round(face.expression.intensity * 100)}%` : ''}`}
          onCycleExpression={() => {
            const i = EXPRESSIONS.indexOf(face.expression.name);
            face.express({ name: EXPRESSIONS[(i + 1) % EXPRESSIONS.length], strength: 1 });
          }}
          updateLabel={updates.label}
          onCheckUpdate={() => void updates.checkNow()}
          slackStatus={slack.status}
          onSlackPair={() => setPairingVisible(true)}
          onSlackReconnect={slack.reconnect}
          onAsk={(text) => {
            echo.cancel();
            log(`asked · ${text}`);
            startUserRound(() => echo.ask(text));
          }}
        />
      )}

      {pairingVisible && fontsLoaded && (
        <SlackPairing onPair={slack.pair} onForget={slack.unpair} onClose={() => setPairingVisible(false)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#000',
  },
  hotspot: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 90,
    height: 90,
  },
});
