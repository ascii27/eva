// The phone's one line to the gateway. It comes back by itself, but it never says anything twice: a question that was
// asked when the line dropped is lost, and she says so.
import { AppState } from 'react-native';
import { GATEWAY, isBuddy } from './account';
import { unpackSound, type FromGateway, type FromPhone, type Lang } from './wire';

export type LinkState = 'closed' | 'opening' | 'ready' | 'refused';

/** As much of a WebSocket as is used here. */
export interface PhoneSocket {
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code?: number; reason?: string }) => void) | null;
  send(text: string): void;
  close(): void;
}
export type SocketFactory = (url: string, headers: Record<string, string>) => PhoneSocket;

export interface LinkOptions {
  token: string;
  hello: () => FromPhone;
  on: { state(s: LinkState): void; message(m: FromGateway): void; sound(id: number, n: number, pcm: Int16Array): void };
  socket?: SocketFactory;
  isBuddy?: () => Promise<boolean>;
}

const WAITS_S = [1, 2, 4, 15];
/** From opening to ready. The gateway gives OpenAI ten seconds of it. */
const OPENING_MS = 12_000;
/** The gateway gives up on a silent reply after 15 seconds and says so. Silence for longer is the line's. */
const SILENCE_MS = 20_000;
/** In the background for longer than this, and the line may be dead without anyone having been told. */
const AWAY_MS = 5000;
/** How long a line that was asked whether it is alive may take to answer. */
const AWAKE_MS = 4000;

/** React Native's WebSocket takes headers as a third argument, which its types leave out. */
const realSocket: SocketFactory = (url, headers) =>
  new (WebSocket as unknown as new (url: string, protocols: undefined, o: { headers: Record<string, string> }) => PhoneSocket)(url, undefined, { headers });

export class Link {
  private readonly o: LinkOptions;
  private socket: PhoneSocket | null = null;
  private state: LinkState = 'closed';
  private tries = 0;
  /** The next try, the wait for ready, and the wait for an answer. */
  private retry: ReturnType<typeof setTimeout> | undefined;
  private opening: ReturnType<typeof setTimeout> | undefined;
  private silence: ReturnType<typeof setTimeout> | undefined;
  private awake: ReturnType<typeof setTimeout> | undefined;
  /** The hello the gateway has. */
  private told = '';
  private awaySince: number | null = null;
  private app: { remove(): void } | null = null;

  constructor(o: LinkOptions) {
    this.o = o;
  }

  open(): void {
    this.app ??= AppState.addEventListener('change', (s) => {
      if (s === 'background') this.leave();
      else if (s === 'active') this.comeBack();
    });
    if (!this.socket) this.connect();
  }

  close(): void {
    this.app?.remove();
    this.app = null;
    this.hangUp();
    this.become('closed');
  }

  /** False when there is no live connection: the caller says so, and nothing is queued. */
  say(id: number, text: string, lang: Lang): boolean {
    if (this.state !== 'ready') return false;
    this.send({ type: 'say', id, text, lang });
    this.listen();
    return true;
  }

  cancel(id: number): void {
    this.heard();
    this.send({ type: 'cancel', id });
  }

  /** Again, when the character or the voice has changed. Before the line is ready, it goes out then. */
  hello(): void {
    if (this.state === 'ready' && JSON.stringify(this.o.hello()) !== this.told) this.greet();
  }

  /** Someone is about to say something: is there a line? The gateway also gets its own line ready for it. */
  wake(): void {
    if (this.state === 'closed' && this.app) {
      this.tries = 0;
      this.connect();
    } else if (this.state === 'ready' && !this.silence && !this.awake) {
      this.awake = setTimeout(() => {
        this.dropped(false);
        this.connect();
      }, AWAKE_MS);
      this.greet();
    }
  }

  timing(id: number, ms: number): void {
    this.send({ type: 'timing', id, releaseToSoundMs: ms });
  }

  private send(m: FromPhone): void {
    if (this.state === 'ready') this.socket?.send(JSON.stringify(m));
  }

  private greet(): void {
    this.told = JSON.stringify(this.o.hello());
    this.socket?.send(this.told);
  }

  private connect(): void {
    this.hangUp();
    this.become('opening');
    const socket = (this.o.socket ?? realSocket)(`${GATEWAY.replace(/^http/, 'ws')}/talk`, { Authorization: `Bearer ${this.o.token}` });
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => this.greet();
    socket.onmessage = ({ data }) => this.hear(data);
    socket.onclose = ({ code, reason }) => {
      this.dropped(code === 4001);
      if (/\b401\b/.test(reason ?? '')) void this.askWhoRefused();
    };
    this.opening = setTimeout(() => this.dropped(false), OPENING_MS);
  }

  /** The board on the same machine refuses strangers in the same words. Only Buddy's own no counts. */
  private async askWhoRefused(): Promise<void> {
    const buddy = await (this.o.isBuddy ?? isBuddy)();
    if (buddy && this.app && this.state !== 'ready') this.dropped(true);
  }

  private hear(data: unknown): void {
    clearTimeout(this.awake);
    this.awake = undefined;
    if (data instanceof ArrayBuffer) {
      const s = unpackSound(data);
      if (!s) return;
      if (this.silence) this.listen();
      this.o.on.sound(s.id, s.n, s.pcm);
      return;
    }
    const m = messageIn(data);
    if (!m) return;
    if (m.type === 'ready') {
      clearTimeout(this.opening);
      this.tries = 0;
      this.become('ready');
      this.hello();
      return;
    }
    if (m.type === 'done' || m.type === 'error' || m.type === 'limit') this.heard();
    else if (this.silence) this.listen();
    this.o.on.message(m);
  }

  /** An answer is due. */
  private listen(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.dropped(false), SILENCE_MS);
  }

  private heard(): void {
    clearTimeout(this.silence);
    this.silence = undefined;
  }

  private dropped(refused: boolean): void {
    this.hangUp();
    if (!refused && this.awaySince === null) {
      this.retry = setTimeout(() => this.connect(), WAITS_S[Math.min(this.tries++, WAITS_S.length - 1)] * 1000);
    }
    this.become(refused ? 'refused' : 'closed');
  }

  private leave(): void {
    this.awaySince ??= Date.now();
    clearTimeout(this.retry);
  }

  private comeBack(): void {
    const away = this.awaySince === null ? 0 : Date.now() - this.awaySince;
    const left = this.awaySince !== null;
    this.awaySince = null;
    if (this.state === 'refused' || !left) return;
    if (this.socket && away < AWAY_MS) return;
    this.tries = 0;
    this.connect();
  }

  /** Nothing the old socket says is listened to any more. */
  private hangUp(): void {
    clearTimeout(this.retry);
    clearTimeout(this.opening);
    clearTimeout(this.awake);
    this.awake = undefined;
    this.heard();
    const { socket } = this;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
  }

  private become(s: LinkState): void {
    if (s === this.state) return;
    this.state = s;
    this.o.on.state(s);
  }
}

function messageIn(data: unknown): FromGateway | null {
  try {
    const m = JSON.parse(String(data));
    return m && typeof m.type === 'string' ? (m as FromGateway) : null;
  } catch {
    return null;
  }
}
