// Every message between the phone and the gateway. The app has an identical copy (buddy/app/src/gateway/wire.ts), so
// this file imports nothing.

export type Lang = 'en' | 'ja';
export type CharacterId = 'luna' | 'mochi' | 'spark' | 'stella';
/** Lines the phone holds as recordings, so they can be said with no network. */
export type LineId = 'lost' | 'asleep' | 'limit' | 'muddled';

export type FromPhone =
  /** The first message, and again when either changes. */
  | { type: 'hello'; character: CharacterId; ownVoice: boolean }
  | { type: 'say'; id: number; text: string; lang: Lang }
  | { type: 'cancel'; id: number }
  | { type: 'timing'; id: number; releaseToSoundMs: number };

export type FromGateway =
  | { type: 'ready' }
  /** Face tokens are left in the text. */
  | { type: 'sentence'; id: number; n: number; text: string; voice: 'live' | 'phone' }
  | { type: 'soundEnd'; id: number; n: number; ok: boolean }
  | { type: 'done'; id: number }
  | { type: 'error'; id: number | null; line: LineId }
  | { type: 'limit'; line: LineId };

export const MAX_SAY_CHARS = 2000;

const LANGS: readonly unknown[] = ['en', 'ja'];
const CHARACTERS: readonly unknown[] = ['luna', 'mochi', 'spark', 'stella'];
const HEADER_BYTES = 8;

/** Sound frame: uint32 id, uint16 n, uint16 zero, big-endian; then 24 kHz mono PCM16 little-endian. */
export function packSound(id: number, n: number, pcm: Uint8Array): Uint8Array {
  const frame = new Uint8Array(HEADER_BYTES + pcm.length);
  const head = new DataView(frame.buffer);
  head.setUint32(0, id);
  head.setUint16(4, n);
  frame.set(pcm, HEADER_BYTES);
  return frame;
}

export function unpackSound(frame: ArrayBuffer): { id: number; n: number; pcm: Int16Array } | null {
  if (frame.byteLength < HEADER_BYTES || frame.byteLength % 2) return null;
  const head = new DataView(frame);
  return { id: head.getUint32(0), n: head.getUint16(4), pcm: new Int16Array(frame, HEADER_BYTES) };
}

export function readFromPhone(raw: string): FromPhone | null {
  let m: Record<string, unknown> | null;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'hello') {
    if (!CHARACTERS.includes(m.character) || typeof m.ownVoice !== 'boolean') return null;
    return { type: 'hello', character: m.character as CharacterId, ownVoice: m.ownVoice };
  }
  const { id } = m;
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 0xffffffff) return null;
  switch (m.type) {
    case 'say':
      if (typeof m.text !== 'string' || !m.text.trim() || m.text.length > MAX_SAY_CHARS || !LANGS.includes(m.lang)) return null;
      return { type: 'say', id, text: m.text, lang: m.lang as Lang };
    case 'cancel':
      return { type: 'cancel', id };
    case 'timing':
      if (typeof m.releaseToSoundMs !== 'number' || m.releaseToSoundMs < 0) return null;
      return { type: 'timing', id, releaseToSoundMs: m.releaseToSoundMs };
    default:
      return null;
  }
}
