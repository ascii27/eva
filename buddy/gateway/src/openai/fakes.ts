// For tests: OpenAI's end of the line.
import type { WebSocketLike } from './session.ts';

type Sent = { type: string; event_id?: string; item?: { role: string; content: { text: string }[] } };

export class FakeSocket implements WebSocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: Sent[] = [];
  closed = false;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.();
  }
  drop() {
    this.onclose?.();
  }
  emit(event: object) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
  items(): [role: string, text: string][] {
    return this.sent.flatMap((e) => (e.item ? [[e.item.role, e.item.content[0].text] as [string, string]] : []));
  }
  done(status: string) {
    this.emit({ type: 'response.done', response: { status, usage: { input_tokens: 10, output_tokens: 2, input_token_details: { cached_tokens: 5 } } } });
  }
  reply(...deltas: string[]) {
    this.emit({ type: 'response.created', response: {} });
    for (const delta of deltas) this.emit({ type: 'response.output_text.delta', delta });
    this.done('completed');
  }
}

/** Lets everything waiting on a promise run. */
export const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
