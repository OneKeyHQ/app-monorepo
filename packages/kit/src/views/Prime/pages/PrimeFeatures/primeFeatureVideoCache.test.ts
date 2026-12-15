const mockFiles = new Map<string, number>();
const mockCancelAsync = jest.fn(async () => undefined);
const mockDownloadAsync = jest.fn<
  Promise<{ status: number; headers: Record<string, string> }>,
  [string, string, { sessionType?: number } | undefined]
>();

jest.mock('expo-file-system/legacy', () => ({
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => undefined),
  readDirectoryAsync: jest.fn(async (directory: string) =>
    [...mockFiles.keys()]
      .filter((uri) => uri.startsWith(directory))
      .map((uri) => uri.slice(directory.length)),
  ),
  getInfoAsync: jest.fn(async (uri: string) =>
    mockFiles.has(uri)
      ? { exists: true, isDirectory: false, size: mockFiles.get(uri) }
      : { exists: false, isDirectory: false },
  ),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFiles.delete(uri);
  }),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    mockFiles.set(to, mockFiles.get(from) ?? 0);
    mockFiles.delete(from);
  }),
  createDownloadResumable: (
    url: string,
    fileUri: string,
    options?: { sessionType?: number },
  ) => ({
    downloadAsync: () => mockDownloadAsync(url, fileUri, options),
    cancelAsync: mockCancelAsync,
  }),
}));

jest.mock('./primeFeatureIntroUtils', () => ({
  PRIME_FEATURE_INTROS: [
    {
      media: {
        type: 'video',
        getSource: () => ({
          uri: 'https://cdn.example/media/prime-feature-a-20261214.mp4',
        }),
      },
    },
  ],
}));

const REMOTE_URI = 'https://cdn.example/media/prime-feature-a-20261214.mp4';
const CACHED_URI =
  'file:///cache/prime-feature-videos/prime-feature-a-20261214.mp4';

function loadCache() {
  let cache: typeof import('./primeFeatureVideoCache').primeFeatureVideoCache;
  jest.isolateModules(() => {
    ({ primeFeatureVideoCache: cache } = jest.requireActual<
      typeof import('./primeFeatureVideoCache')
    >('./primeFeatureVideoCache'));
  });
  return cache!;
}

describe('primeFeatureVideoCache', () => {
  beforeEach(() => {
    mockFiles.clear();
    mockDownloadAsync.mockReset();
    mockCancelAsync.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('only hands out a local file once the whole video is downloaded', async () => {
    mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
      mockFiles.set(fileUri, 100);
      return { status: 200, headers: { 'Content-Length': '100' } };
    });
    const cache = loadCache();

    expect(cache.getDownloadedUri(REMOTE_URI)).toBeUndefined();
    await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(cache.getDownloadedUri(REMOTE_URI)).toBe(CACHED_URI);
    expect([...mockFiles.keys()]).toEqual([CACHED_URI]);
    // A foreground session fails while offline instead of retrying forever.
    expect(mockDownloadAsync.mock.calls[0][2]).toEqual({ sessionType: 1 });
  });

  it('rejects and keeps nothing when the download is cut short', async () => {
    mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
      mockFiles.set(fileUri, 40);
      return { status: 200, headers: { 'content-length': '100' } };
    });
    const cache = loadCache();

    await expect(cache.download(REMOTE_URI)).rejects.toThrow();
    expect(cache.getDownloadedUri(REMOTE_URI)).toBeUndefined();
    expect(mockFiles.size).toBe(0);
  });

  it('rejects a download it cannot verify without Content-Length', async () => {
    mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
      mockFiles.set(fileUri, 100);
      return { status: 200, headers: {} };
    });
    const cache = loadCache();

    await expect(cache.download(REMOTE_URI)).rejects.toThrow('incomplete');
    expect(cache.getDownloadedUri(REMOTE_URI)).toBeUndefined();
    expect(mockFiles.size).toBe(0);
  });

  it('rejects when offline and retries on the next request', async () => {
    mockDownloadAsync.mockRejectedValueOnce(new Error('offline'));
    const cache = loadCache();

    await expect(cache.download(REMOTE_URI)).rejects.toThrow('offline');
    mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
      mockFiles.set(fileUri, 100);
      return { status: 200, headers: { 'Content-Length': '100' } };
    });
    await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(mockDownloadAsync).toHaveBeenCalledTimes(2);
  });

  it('cancels a download that stops receiving data, then retries', async () => {
    jest.useFakeTimers();
    // A connection that dropped without closing never settles.
    mockDownloadAsync.mockImplementationOnce(() => new Promise(() => {}));
    const cache = loadCache();

    const stalled = cache.download(REMOTE_URI).then(
      () => undefined,
      (error: Error) => error,
    );
    await jest.advanceTimersByTimeAsync(10_000);
    expect((await stalled)?.message).toContain('stalled');
    expect(mockCancelAsync).toHaveBeenCalledTimes(1);
    expect(mockFiles.size).toBe(0);

    jest.useRealTimers();
    mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
      mockFiles.set(fileUri, 100);
      return { status: 200, headers: { 'Content-Length': '100' } };
    });
    await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(mockDownloadAsync).toHaveBeenCalledTimes(2);
  });

  it('reuses a complete file from an earlier session and drops stale ones', async () => {
    mockFiles.set(CACHED_URI, 100);
    mockFiles.set(
      'file:///cache/prime-feature-videos/prime-feature-a-20260101.mp4',
      100,
    );
    mockFiles.set(`${CACHED_URI}.abc.part`, 10);
    const cache = loadCache();

    await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(mockDownloadAsync).not.toHaveBeenCalled();
    expect([...mockFiles.keys()]).toEqual([CACHED_URI]);
  });

  it('downloads again after a local copy is forgotten', async () => {
    mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
      mockFiles.set(fileUri, 100);
      return { status: 200, headers: { 'Content-Length': '100' } };
    });
    const cache = loadCache();

    await cache.download(REMOTE_URI);
    cache.forget(REMOTE_URI);
    expect(cache.getDownloadedUri(REMOTE_URI)).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockFiles.has(CACHED_URI)).toBe(false);

    await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(mockDownloadAsync).toHaveBeenCalledTimes(2);
  });
});
