// The question on its way and the answer coming back, one at a time: between the line to the gateway and her voice.
// What is no longer wanted is never heard, and a question is never asked twice.
import type { LinkState } from '../gateway/link';
import type { FromGateway, Lang, LineId } from '../gateway/wire';
import type { LiveSpeaking } from '../speech/live';
import type { RoundEvent } from './round';

/** A line that is just opening is waited for this long. */
const OPENING_MS = 3000;
const SLOW_MS = 10_000;

export interface Question {
  id: number;
  text: string;
  lang: Lang;
}

export interface AnswersOptions {
  /** The line there is now, if any. */
  line(): { say(id: number, text: string, lang: Lang): boolean; cancel(id: number): void } | null;
  /** Begins a voice for one answer. Whoever makes it calls spoken() when it has said everything. */
  speak(): LiveSpeaking;
  on(e: RoundEvent): void;
  /** Still nothing after ten seconds. */
  slow(): void;
}

interface Asked extends Question {
  sent: boolean;
  voice: LiveSpeaking | null;
  /** All of the answer is here; what happens to the line now does not matter. */
  whole: boolean;
  /** What went wrong while she was talking, told when she has said what she had. */
  trouble: LineId | null;
}

export class Answers {
  private readonly o: AnswersOptions;
  private link: LinkState = 'closed';
  private now: Asked | null = null;
  private opening: ReturnType<typeof setTimeout> | undefined;
  private slow: ReturnType<typeof setTimeout> | undefined;

  constructor(o: AnswersOptions) {
    this.o = o;
  }

  ask(q: Question): void {
    this.cancel();
    this.now = { ...q, sent: false, voice: null, whole: false, trouble: null };
    this.slow = setTimeout(() => this.o.slow(), SLOW_MS);
    if (this.send()) return;
    if (this.link === 'opening') this.opening = setTimeout(() => this.fail('asleep'), OPENING_MS);
    else this.fail('asleep');
  }

  /** She was interrupted, or the app was left. */
  cancel(): void {
    const { now } = this;
    if (!now) return;
    this.forget();
    if (now.sent) this.o.line()?.cancel(now.id);
    now.voice?.stop();
  }

  state(s: LinkState): void {
    this.link = s;
    if (!this.now || this.now.whole) return;
    if (s === 'ready' && !this.now.sent) this.send();
    else if (s === 'closed' || s === 'refused') this.fail(this.now.sent ? 'lost' : 'asleep');
  }

  message(m: FromGateway): void {
    const { now } = this;
    if (!now) return;
    if (m.type === 'limit') return this.fail('limit');
    if (m.type === 'ready' || (m.id !== null && m.id !== now.id)) return;
    switch (m.type) {
      case 'sentence':
        if (!now.voice) {
          clearTimeout(this.slow);
          this.o.on({ type: 'reply', id: now.id });
          now.voice = this.o.speak();
        }
        now.voice.sentence(m.n, m.text, m.voice);
        return;
      case 'soundEnd':
        now.voice?.soundEnd(m.n, m.ok);
        return;
      case 'done':
        if (now.voice) {
          now.whole = true;
          now.voice.end();
        } else this.fail('muddled');
        return;
      case 'error':
        this.fail(m.line);
    }
  }

  sound(id: number, n: number, pcm: Int16Array): void {
    if (this.now?.id === id) this.now.voice?.sound(n, pcm);
  }

  /** She has said everything there was. */
  spoken(): void {
    const { now } = this;
    if (!now) return;
    this.forget();
    this.o.on(now.trouble ? { type: 'failed', id: now.id, line: now.trouble } : { type: 'done' });
  }

  private send(): boolean {
    const { now } = this;
    if (!now || !this.o.line()?.say(now.id, now.text, now.lang)) return false;
    now.sent = true;
    clearTimeout(this.opening);
    return true;
  }

  private fail(line: LineId): void {
    const now = this.now!;
    if (now.voice) {
      now.trouble ??= line;
      now.voice.end();
      return;
    }
    this.forget();
    this.o.on({ type: 'failed', id: now.id, line });
  }

  private forget(): void {
    clearTimeout(this.opening);
    clearTimeout(this.slow);
    this.now = null;
  }
}
