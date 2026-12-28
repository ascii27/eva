// One sentence to a stream of sound, by Fish Audio. They are sent the sentence and its feeling and nothing else: no id,
// no conversation.
import type { Voice } from '../conversation.ts';
import { nameOf } from '../names.ts';
import { faceIn } from '../who/faces.ts';
import { cueFor } from './cues.ts';
import { identifying } from './identifying.ts';

const FIRST_SOUND_MS = 2500;
/** Between one piece of sound and the next. */
const NEXT_SOUND_MS = 5000;
const FAILURES = 3;
const REST_MS = 5 * 60_000;

export class FishVoice implements Voice {
  private readonly o: { key: string; voice: string; privateWords: string[]; now?: () => number; fetch?: typeof fetch };
  private failures = 0;
  private restUntil = 0;

  constructor(o: FishVoice['o']) {
    this.o = o;
  }

  allows(text: string): boolean {
    return this.now() >= this.restUntil && !identifying(text, this.o.privateWords);
  }

  async say({ text, signal }: Parameters<Voice['say']>[0], on: { sound(pcm: Uint8Array): void }): Promise<'ok' | 'failed'> {
    const stop = new AbortController();
    const interrupted = () => stop.abort();
    signal.addEventListener('abort', interrupted);
    let timer: NodeJS.Timeout | undefined;
    // Not left to the request to notice: it may be waiting on something that cannot be stopped.
    const stopped = new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(new Error('stopped'))));
    stopped.catch(() => {});
    const within = <T>(ms: number, work: Promise<T>) => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), ms);
      return Promise.race([work, stopped]);
    };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const began = this.now();
      const res = await within(FIRST_SOUND_MS, this.ask(text, stop.signal));
      reader = res.body?.getReader();
      if (!res.ok || !reader) return this.failed(signal, String(res.status));
      let odd = new Uint8Array(0);
      let heard = false;
      for (;;) {
        const { done, value } = await within(heard ? NEXT_SOUND_MS : FIRST_SOUND_MS - (this.now() - began), reader.read());
        if (done) break;
        const pcm = new Uint8Array(odd.length + value.length);
        pcm.set(odd);
        pcm.set(value, odd.length);
        const whole = pcm.length - (pcm.length % 2);
        odd = pcm.slice(whole);
        if (!whole) continue;
        heard = true;
        on.sound(pcm.subarray(0, whole));
      }
      if (!heard) return this.failed(signal, 'no sound');
      this.failures = 0;
      return 'ok';
    } catch (e) {
      return this.failed(signal, stop.signal.aborted ? 'too slow' : nameOf(e));
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', interrupted);
      stop.abort();
      reader?.cancel().catch(() => {});
    }
  }

  private ask(text: string, signal: AbortSignal): Promise<Response> {
    return (this.o.fetch ?? fetch)('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.o.key}`, 'Content-Type': 'application/json', model: 's3-pro' },
      body: JSON.stringify({ text: directed(text), reference_id: this.o.voice, format: 'pcm', sample_rate: 24_000, latency: 'balanced' }),
      signal,
    });
  }

  private failed(signal: AbortSignal, why: string): 'failed' {
    if (signal.aborted) return 'failed';
    console.error(`[voice] failed: ${why}`);
    if (++this.failures >= FAILURES) {
      this.failures = 0;
      this.restUntil = this.now() + REST_MS;
      console.error('[voice] resting for five minutes');
    }
    return 'failed';
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }
}

/** Face tokens as feelings, any other gone. */
function directed(text: string): string {
  return text.replace(/\[\[(.*?)\]\]/gs, (_, inside) => cueFor(faceIn(inside))).replace(/\s+/g, ' ').trim();
}
