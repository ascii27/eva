// Copied from Eva's src/realtime/protocol.ts at 8c1320a, text parts only. Changed: replies are named, tracing is off,
// errors keep their code only (their message can quote what someone said).
//
// These are the GA names. A wrong or older one (`response.text.delta`) does not error, it just never fires.
import type { Usage } from './prices.ts';

export type ClientEvent = { type: string } & Record<string, unknown>;

const TEXT_ONLY = ['text'];
/**
 * Her words are few, but her hidden thinking counts too, and it is longest on the gravest things: up to 1029 tokens seen.
 * At 600 it sometimes took them all, and she said nothing to a child who did not want to live.
 */
const MAX_REPLY_TOKENS = 1500;

/** Without turn detection, `response.create` is the only thing that starts a reply. */
export function sessionUpdate(instructions: string): ClientEvent {
  return {
    type: 'session.update',
    session: {
      type: 'realtime',
      output_modalities: TEXT_ONLY,
      instructions,
      max_output_tokens: MAX_REPLY_TOKENS,
      audio: { input: { turn_detection: null } },
      tracing: null,
    },
  };
}

const item = (role: string, type: string, text: string): ClientEvent => ({
  type: 'conversation.item.create',
  item: { type: 'message', role, content: [{ type, text }] },
});

export const userText = (text: string) => item('user', 'input_text', text);
export const systemText = (text: string) => item('system', 'input_text', text);
export const assistantText = (text: string) => item('assistant', 'output_text', text);

/** An error about this request comes back with its name. */
export function responseCreate(name: string): ClientEvent {
  return { type: 'response.create', event_id: name, response: { output_modalities: TEXT_ONLY, max_output_tokens: MAX_REPLY_TOKENS } };
}

export const responseCancel = (): ClientEvent => ({ type: 'response.cancel' });

export type ServerEvent =
  | { kind: 'configured' }
  | { kind: 'created' }
  | { kind: 'delta'; message: string; text: string }
  | { kind: 'done'; status: 'completed' | 'cancelled' | 'failed'; usage: Usage | null }
  | { kind: 'error'; code: string; about: string | null }
  | { kind: 'other' };

type Json = Record<string, unknown>;
const object = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const number = (v: unknown) => (typeof v === 'number' ? v : 0);

export function decode(raw: string): ServerEvent | null {
  let e: unknown;
  try {
    e = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!e || typeof e !== 'object') return null;
  const ev = e as Json;
  switch (ev.type) {
    case 'session.updated':
      return { kind: 'configured' };
    case 'response.created':
      return { kind: 'created' };
    case 'response.output_text.delta':
      return { kind: 'delta', message: String(ev.item_id), text: typeof ev.delta === 'string' ? ev.delta : '' };
    case 'response.done': {
      const r = object(ev.response);
      return { kind: 'done', status: statusOf(r), usage: usageOf(r.usage) };
    }
    case 'error': {
      const err = object(ev.error);
      return { kind: 'error', code: codeOf(err.code ?? err.type), about: typeof err.event_id === 'string' ? err.event_id : null };
    }
    default:
      return { kind: 'other' };
  }
}

function statusOf(r: Json): 'completed' | 'cancelled' | 'failed' {
  if (r.status === 'completed' || r.status === 'cancelled') return r.status;
  return object(r.status_details).reason === 'max_output_tokens' ? 'completed' : 'failed';
}

function usageOf(raw: unknown): Usage | null {
  if (!raw) return null;
  const u = object(raw);
  return { input: number(u.input_tokens), cached: number(object(u.input_token_details).cached_tokens), output: number(u.output_tokens) };
}

const codeOf = (code: unknown) => (typeof code === 'string' && /^[\w.-]{1,64}$/.test(code) ? code : 'unknown');
