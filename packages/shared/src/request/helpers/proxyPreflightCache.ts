// Native proxy preflight queries the OS on every request. On some Android
// devices one query costs 150-500ms and runs on the shared native module
// thread, so bursts of requests queue behind each other. Proxy settings do not
// change between requests that start together, so share one answer per origin
// for a short window and merge concurrent lookups.
export const PROXY_PREFLIGHT_CACHE_TTL_MS = 3000;

type IProxyPreflightEntry = {
  expiresAt: number;
  promise: Promise<boolean | null>;
};

function getPreflightCacheKey(url: string): string | undefined {
  try {
    // Proxy routing can differ per host (PAC rules), never per path.
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

export function createProxyPreflightCache({
  ttlMs = PROXY_PREFLIGHT_CACHE_TTL_MS,
  now = Date.now,
}: {
  ttlMs?: number;
  now?: () => number;
} = {}) {
  const entries = new Map<string, IProxyPreflightEntry>();

  function get(
    url: string,
    query: (targetUrl: string) => Promise<boolean | null>,
  ): Promise<boolean | null> {
    const key = getPreflightCacheKey(url);
    // Let the native side validate and report malformed URLs.
    if (!key) {
      return query(url);
    }
    const cached = entries.get(key);
    if (cached && cached.expiresAt > now()) {
      return cached.promise;
    }
    const promise = query(url);
    // The window starts when the lookup starts, so an in-flight lookup is
    // shared, and a slow lookup cannot keep its answer alive longer.
    const entry: IProxyPreflightEntry = { expiresAt: now() + ttlMs, promise };
    entries.set(key, entry);
    promise.catch(() => {
      // Failures keep their fail-closed handling per request; never reuse them.
      if (entries.get(key) === entry) {
        entries.delete(key);
      }
    });
    return promise;
  }

  function clear() {
    entries.clear();
  }

  return { get, clear };
}
