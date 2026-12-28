// One realtime conversation with OpenAI. It never reconnects: the conversation at their end is gone when the line drops,
// so a new one is opened from the diary, by whoever holds this.
import { WebSocket } from 'ws';
import type { Turn } from '../diary.ts';
import type { Usage } from './prices.ts';
import { assistantText, decode, responseCancel, responseCreate, sessionUpdate, systemText, userText, type ClientEvent } from './protocol.ts';

const OPEN_MS = 10_000;
const CANCEL_MS = 2000;
const SILENT_MS = 90_000;

export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onclose: (() => void) | null;
}

export interface SessionOptions {
  key: string;
  model: string;
  /** Scrambled, so OpenAI can tell people apart without knowing who they are. */
  safetyId: string;
  instructions: string;
  seed: Turn[];
  connect?: (url: string, headers: Record<string, string>) => WebSocketLike;
  log?: (line: string) => void;
}

export interface Reply {
  status: 'completed' | 'cancelled' | 'failed';
  usage: Usage | null;
}

interface Running {
  name: string;
  text(delta: string): void;
  settle(r: Reply): void;
  /** Settled, and never a failure. */
  over: Promise<Reply>;
  /** The message being written. An answer can come as a remark and then the answer itself. */
  message: string | null;
  begun: boolean;
  cancelled: boolean;
}

const dial = (url: string, headers: Record<string, string>) => new WebSocket(url, { headers }) as unknown as WebSocketLike;

export class RealtimeSession {
  private readonly o: SessionOptions;
  private socket: WebSocketLike | null = null;
  private ready = false;
  private running: Running | null = null;
  private asked = 0;
  private silence: NodeJS.Timeout | undefined;

  constructor(o: SessionOptions) {
    this.o = o;
  }

  get alive(): boolean {
    return this.ready;
  }

  /** Resolves when she is ready to be asked. */
  open(): Promise<void> {
    const { key, model, safetyId, instructions, seed } = this.o;
    const socket = (this.o.connect ?? dial)(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`, {
      Authorization: `Bearer ${key}`,
      'OpenAI-Safety-Identifier': safetyId,
    });
    this.socket = socket;
    return new Promise((resolve, reject) => {
      const fail = (why: string) => {
        clearTimeout(timer);
        this.close();
        reject(new Error(`OpenAI: ${why}`));
      };
      const timer = setTimeout(() => fail('no answer'), OPEN_MS);
      socket.onopen = () => {
        this.send(sessionUpdate(instructions));
        for (const t of seed) {
          this.send(userText(t.said));
          if (t.replied) this.send(assistantText(t.replied));
        }
      };
      socket.onerror = () => {}; // the close that follows says it all
      socket.onclose = () => (this.ready ? this.close() : fail('closed while opening'));
      socket.onmessage = ({ data }) => {
        const e = decode(String(data));
        if (!e) return;
        if (e.kind === 'error') this.log(`[openai] error ${e.code}`);
        if (this.ready) return this.heard(e);
        if (e.kind === 'error') fail(e.code);
        if (e.kind === 'configured') {
          clearTimeout(timer);
          this.ready = true;
          resolve();
        }
      };
    });
  }

  /** Throws if a reply is still running. After a cancel it waits for the old reply to end. */
  async ask(text: string, note: string, on: { text(delta: string): void }): Promise<Reply> {
    if (this.running && !this.running.cancelled) throw new Error('a reply is still running');
    await this.running?.over;
    if (!this.ready) throw new Error('the line is closed');
    if (this.running) throw new Error('a reply is still running');
    const { promise, resolve } = Promise.withResolvers<Reply>();
    const running: Running = { name: `reply-${++this.asked}`, text: on.text, over: promise, settle: resolve, message: null, begun: false, cancelled: false };
    this.running = running;
    if (note) this.send(systemText(note));
    this.send(userText(text));
    this.send(responseCreate(running.name));
    this.listen();
    return promise;
  }

  /** Resolves when the reply has ended, or when the line was closed because it would not end. */
  async cancel(): Promise<void> {
    const r = this.running;
    if (!r) return;
    if (!r.cancelled) {
      r.cancelled = true;
      // One that has not begun is cancelled when it does.
      if (r.begun) this.send(responseCancel());
      const timer = setTimeout(() => this.close(), CANCEL_MS);
      void r.over.then(() => clearTimeout(timer));
    }
    await r.over;
  }

  close(): void {
    const { socket } = this;
    this.socket = null;
    this.ready = false;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
    }
    this.settle({ status: 'failed', usage: null });
  }

  private heard(e: NonNullable<ReturnType<typeof decode>>): void {
    const r = this.running;
    if (!r) return;
    this.listen();
    switch (e.kind) {
      case 'created':
        r.begun = true;
        if (r.cancelled) this.send(responseCancel());
        break;
      case 'delta':
        if (r.cancelled) break;
        r.text(r.message !== null && r.message !== e.message ? `\n${e.text}` : e.text);
        r.message = e.message;
        break;
      case 'done':
        this.settle(e);
        break;
      case 'error':
        if (e.about === r.name) this.settle({ status: 'failed', usage: null });
        break;
    }
  }

  private settle({ status, usage }: Reply): void {
    clearTimeout(this.silence);
    const r = this.running;
    this.running = null;
    r?.settle({ status: r.cancelled ? 'cancelled' : status, usage });
  }

  private listen(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(() => this.close(), SILENT_MS);
  }

  private send(e: ClientEvent): void {
    this.socket?.send(JSON.stringify(e));
  }

  private log(line: string): void {
    (this.o.log ?? console.error)(line);
  }
}
