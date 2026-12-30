// One reply said aloud: which voice says each sentence, and the sound of them in order.
import type { Voice } from '../conversation.ts';
import type { CharacterId, FromGateway } from '../wire.ts';
import { packSound } from '../wire.ts';

const AT_ONCE = 2;

export interface AloudOptions {
  id: number;
  character: CharacterId;
  /** Null when the phone is to say all of it. */
  voice: Voice | null;
  /** Asked before each sentence. */
  affordable(): boolean;
  spent(bytes: number): void;
  send(m: FromGateway): void;
  sendSound(frame: Uint8Array): void;
}

interface Waiting {
  n: number;
  text: string;
  begun: boolean;
  /** Come before its turn. */
  early: Uint8Array[];
  over: boolean;
}

export class Aloud {
  private readonly o: AloudOptions;
  private readonly stop = new AbortController();
  private waiting: Waiting[] = [];
  private count = 0;
  private live = 0;
  private face = '';
  /** Once she has changed voice she keeps it to the end of the reply. */
  private phoneBecause: string | null;
  private idle: (() => void)[] = [];

  constructor(o: AloudOptions) {
    this.o = o;
    this.phoneBecause = o.voice ? null : 'not wanted';
  }

  sentence(text: string): void {
    const n = this.count++;
    this.face = text.match(/\[\[face \w+\]\]/g)?.at(-1) ?? this.face;
    if (!this.phoneBecause && !this.o.affordable()) this.phoneBecause = 'over its cap';
    if (!this.phoneBecause && !this.o.voice!.allows(text)) this.phoneBecause = 'held back or resting';
    const live = !this.phoneBecause;
    this.o.send({ type: 'sentence', id: this.o.id, n, text, voice: live ? 'live' : 'phone' });
    if (!live) return;
    this.live++;
    this.waiting.push({ n, text: text.startsWith('[[') ? text : `${this.face} ${text}`.trim(), begun: false, early: [], over: false });
    this.next();
  }

  /** When all the sound there will be has been sent. */
  async finished(): Promise<void> {
    if (this.waiting.length) await new Promise<void>((resolve) => this.idle.push(resolve));
  }

  /** Nothing more is sent. */
  silence(): void {
    this.waiting = [];
    this.stop.abort();
    this.rest();
  }

  /** For the log. */
  get how(): string {
    return `${this.live} of ${this.count} in her own voice${this.phoneBecause ? ` (${this.phoneBecause})` : ''}`;
  }

  private next(): void {
    for (const w of this.waiting) {
      if (this.waiting.filter((other) => other.begun && !other.over).length >= AT_ONCE) break;
      if (!w.begun) void this.say(w);
    }
  }

  private async say(w: Waiting): Promise<void> {
    w.begun = true;
    this.o.spent(Buffer.byteLength(w.text));
    const how = await this.o.voice!.say({ text: w.text, character: this.o.character, signal: this.stop.signal }, {
      sound: (pcm) => {
        if (this.waiting[0] === w) this.sound(w, pcm);
        else w.early.push(pcm);
      },
    });
    if (!this.waiting.includes(w)) return;
    if (how === 'failed') return this.fail();
    w.over = true;
    this.next();
    while (this.waiting[0]?.over) {
      this.o.send({ type: 'soundEnd', id: this.o.id, n: this.waiting.shift()!.n, ok: true });
      const head = this.waiting[0];
      if (head) for (const pcm of head.early.splice(0)) this.sound(head, pcm);
    }
    if (!this.waiting.length) this.rest();
  }

  private sound(w: Waiting, pcm: Uint8Array): void {
    this.o.sendSound(packSound(this.o.id, w.n, pcm));
  }

  /** The phone says this sentence, if none of it was heard, and all after it. */
  private fail(): void {
    this.phoneBecause = 'Fish failed';
    const { waiting } = this;
    this.waiting = [];
    this.stop.abort();
    this.live -= waiting.length;
    for (const { n } of waiting) this.o.send({ type: 'soundEnd', id: this.o.id, n, ok: false });
    this.rest();
  }

  private rest(): void {
    for (const resolve of this.idle.splice(0)) resolve();
  }
}
