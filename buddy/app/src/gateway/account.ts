// This phone's place at the gateway: a code from a grown-up is changed, once, for a token that stays in the keychain.
import * as SecureStore from 'expo-secure-store';

export const GATEWAY = 'https://eva-board.exe.xyz/buddy';
const TOKEN = 'buddy.token.v1';
const PATIENCE_MS = 10_000;

export const account = {
  token: (): Promise<string | null> => SecureStore.getItemAsync(TOKEN).catch(() => null),

  async join(code: string): Promise<'ok' | 'wrong' | 'offline'> {
    const patience = new AbortController();
    const timer = setTimeout(() => patience.abort(), PATIENCE_MS);
    try {
      const res = await fetch(`${GATEWAY}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
        signal: patience.signal,
      });
      if (res.status === 403 || res.status === 429) return 'wrong';
      const token: unknown = res.ok ? (await res.json())?.token : null;
      if (typeof token !== 'string' || !token) return 'offline';
      await SecureStore.setItemAsync(TOKEN, token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
      return 'ok';
    } catch {
      return 'offline';
    } finally {
      clearTimeout(timer);
    }
  },

  leave: (): Promise<void> => SecureStore.deleteItemAsync(TOKEN).catch(() => {}),
};

/** Is it Buddy who answers at her address, and not something else on the same machine? */
export async function isBuddy(): Promise<boolean> {
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), PATIENCE_MS);
  try {
    const res = await fetch(`${GATEWAY}/healthz`, { signal: patience.signal });
    return res.ok && (await res.json())?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
