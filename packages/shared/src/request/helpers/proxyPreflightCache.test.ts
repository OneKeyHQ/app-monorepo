import { createProxyPreflightCache } from './proxyPreflightCache';

describe('createProxyPreflightCache', () => {
  it('merges concurrent lookups per origin, isolates origins, and expires by TTL', async () => {
    let now = 1000;
    const cache = createProxyPreflightCache({ ttlMs: 3000, now: () => now });
    let resolvePending: (v: boolean) => void = () => {};
    const query = jest
      .fn<Promise<boolean | null>, [string]>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      )
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true);

    const first = cache.get('https://a.example.com/1?x=1', query);
    const second = cache.get('https://a.example.com/2', query);
    resolvePending(false);
    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);

    await expect(cache.get('https://b.example.com/1', query)).resolves.toBe(
      true,
    );
    now += 2999;
    await expect(cache.get('https://a.example.com/3', query)).resolves.toBe(
      false,
    );
    now += 1;
    await expect(cache.get('https://a.example.com/3', query)).resolves.toBe(
      true,
    );
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('skips caching failures and malformed URLs', async () => {
    const cache = createProxyPreflightCache();
    const query = jest
      .fn<Promise<boolean | null>, [string]>()
      .mockRejectedValueOnce(new Error('preflight failed'))
      .mockResolvedValue(false);

    await expect(cache.get('https://a.example.com', query)).rejects.toThrow(
      'preflight failed',
    );
    await expect(cache.get('https://a.example.com', query)).resolves.toBe(
      false,
    );
    await cache.get('not a url', query);
    await cache.get('not a url', query);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('prunes expired origins and evicts oldest beyond maxEntries', async () => {
    let now = 1000;
    const cache = createProxyPreflightCache({
      ttlMs: 3000,
      maxEntries: 2,
      now: () => now,
    });
    const query = jest.fn(async () => false);

    await cache.get('https://a.example.com', query);
    now += 2000;
    await cache.get('https://b.example.com', query);
    now += 1000;
    // a.example.com expired, so adding c keeps b; adding d evicts b.
    await cache.get('https://c.example.com', query);
    await cache.get('https://b.example.com', query);
    await cache.get('https://d.example.com', query);
    await cache.get('https://b.example.com', query);
    expect(query).toHaveBeenCalledTimes(5);
  });
});
