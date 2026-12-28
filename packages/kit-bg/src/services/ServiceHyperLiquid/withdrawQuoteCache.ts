import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

// A live submission replaces both the cached preview and any in-flight
// preview. Only the request currently owning the slot can confirm a quote.
export function createWithdrawQuoteCache<K, T>() {
  const entries = new Map<K, { request: Promise<T>; expiresAt: number }>();
  const ttl = 5 * 60_000;

  async function read(
    key: K,
    load: () => Promise<T>,
    live: boolean,
  ): Promise<T> {
    let entry = entries.get(key);
    if (live || !entry || entry.expiresAt <= Date.now()) {
      const next = { request: load(), expiresAt: Infinity };
      entries.set(key, next);
      entry = next;
    }
    try {
      const value = await entry.request;
      if (entry.expiresAt === Infinity) entry.expiresAt = Date.now() + ttl;
      if (live || entries.get(key) === entry) return value;
    } catch (error) {
      if (entries.get(key) === entry) {
        entries.delete(key);
        throw error;
      }
      if (live) throw error;
    }
    // A late preview must follow the newer result, even if that check failed.
    const latest = entries.get(key);
    if (!latest) throw new OneKeyLocalError('Withdrawal quote invalidated');
    return latest.request;
  }

  return { read, clear: () => entries.clear() };
}
