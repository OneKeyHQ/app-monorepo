import { createProxyPreflightCache } from './proxyPreflightCache';

function createClock(start = 1000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('createProxyPreflightCache', () => {
  it('merges concurrent lookups for one origin', async () => {
    const clock = createClock();
    const cache = createProxyPreflightCache({ ttlMs: 3000, now: clock.now });
    let resolveQuery: (value: boolean) => void = () => {};
    const query = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveQuery = resolve;
        }),
    );

    const first = cache.get('https://utility.example.com/a?x=1', query);
    const second = cache.get('https://utility.example.com/b', query);
    resolveQuery(false);

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('keeps origins separate', async () => {
    const cache = createProxyPreflightCache();
    const query = jest.fn(async (url: string) => url.includes('proxied'));

    await expect(
      cache.get('https://proxied.example.com/x', query),
    ).resolves.toBe(true);
    await expect(
      cache.get('https://direct.example.com/x', query),
    ).resolves.toBe(false);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('asks again after the window expires', async () => {
    const clock = createClock();
    const cache = createProxyPreflightCache({ ttlMs: 3000, now: clock.now });
    const query = jest
      .fn<Promise<boolean | null>, [string]>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await expect(cache.get('https://a.example.com', query)).resolves.toBe(
      false,
    );
    clock.advance(2999);
    await expect(cache.get('https://a.example.com', query)).resolves.toBe(
      false,
    );
    clock.advance(1);
    await expect(cache.get('https://a.example.com', query)).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('never reuses a failed lookup', async () => {
    const cache = createProxyPreflightCache();
    const query = jest
      .fn<Promise<boolean | null>, [string]>()
      .mockRejectedValueOnce(new Error('preflight failed'))
      .mockResolvedValueOnce(false);

    await expect(cache.get('https://a.example.com', query)).rejects.toThrow(
      'preflight failed',
    );
    await expect(cache.get('https://a.example.com', query)).resolves.toBe(
      false,
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('passes malformed URLs through without caching', async () => {
    const cache = createProxyPreflightCache();
    const query = jest.fn(async () => null);

    await cache.get('not a url', query);
    await cache.get('not a url', query);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('clears cached answers', async () => {
    const cache = createProxyPreflightCache();
    const query = jest.fn(async () => false);

    await cache.get('https://a.example.com', query);
    cache.clear();
    await cache.get('https://a.example.com', query);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('evicts the oldest origin when exceeding maxEntries', async () => {
    const clock = createClock();
    const cache = createProxyPreflightCache({
      ttlMs: 3000,
      maxEntries: 2,
      now: clock.now,
    });
    const query = jest.fn(async () => false);

    await cache.get('https://a.example.com', query);
    await cache.get('https://b.example.com', query);
    await cache.get('https://c.example.com', query);
    // a.example.com was evicted, b.example.com is still cached.
    await cache.get('https://b.example.com', query);
    await cache.get('https://a.example.com', query);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('prunes expired origins before applying maxEntries', async () => {
    const clock = createClock();
    const cache = createProxyPreflightCache({
      ttlMs: 3000,
      maxEntries: 2,
      now: clock.now,
    });
    const query = jest.fn(async () => false);

    await cache.get('https://a.example.com', query);
    clock.advance(2000);
    await cache.get('https://b.example.com', query);
    clock.advance(1000);
    // a.example.com expired, so adding c.example.com must keep b.example.com.
    await cache.get('https://c.example.com', query);
    await cache.get('https://b.example.com', query);
    expect(query).toHaveBeenCalledTimes(3);
  });
});
