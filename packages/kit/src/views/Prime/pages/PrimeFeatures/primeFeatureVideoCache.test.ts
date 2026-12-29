const mockFiles = new Map<string, number>();
const mockCancelAsync = jest.fn(async () => undefined);
const mockDownloadAsync = jest.fn<
  Promise<{ status: number; headers: Record<string, string> } | undefined>,
  [string, string, { sessionType?: number } | undefined]
>();

jest.mock('expo-file-system/legacy', () => ({
  FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => undefined),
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

const REMOTE_URI = 'https://cdn.example/media/prime-feature-a-20261214.mp4';
const CACHED_URI =
  'file:///cache/prime-feature-videos/prime-feature-a-20261214.mp4';

function serve(size: number, headers: Record<string, string>) {
  mockDownloadAsync.mockImplementation(async (_url, fileUri) => {
    mockFiles.set(fileUri, size);
    return { status: 200, headers };
  });
}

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

  it('hands out a local file only once the whole video is downloaded', async () => {
    serve(100, { 'Content-Length': '100' });
    const cache = loadCache();
    expect(cache.getDownloadedUri(REMOTE_URI)).toBeUndefined();
    await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(cache.getDownloadedUri(REMOTE_URI)).toBe(CACHED_URI);
    expect([...mockFiles.keys()]).toEqual([CACHED_URI]);
    // A foreground session fails while offline instead of retrying forever.
    expect(mockDownloadAsync.mock.calls[0][2]).toEqual({ sessionType: 1 });
  });

  it.each([
    ['cut short', { 'content-length': '100' }],
    ['without Content-Length', {}],
  ])('rejects a download %s and keeps nothing', async (_name, headers) => {
    serve(40, headers);
    const cache = loadCache();
    await expect(cache.download(REMOTE_URI)).rejects.toThrow('incomplete');
    expect(cache.getDownloadedUri(REMOTE_URI)).toBeUndefined();
    expect(mockFiles.size).toBe(0);
  });

  it('cancels a download that receives nothing for 10 s, then retries', async () => {
    jest.useFakeTimers();
    try {
      mockDownloadAsync.mockImplementationOnce(() => new Promise(() => {}));
      const cache = loadCache();
      const stalled = cache.download(REMOTE_URI);
      stalled.catch(() => undefined);
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(stalled).rejects.toThrow('stalled');
      expect(mockCancelAsync).toHaveBeenCalledTimes(1);
      serve(100, { 'Content-Length': '100' });
      jest.useRealTimers();
      await expect(cache.download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    } finally {
      jest.useRealTimers();
    }
  });

  it('reuses a complete file from an earlier session', async () => {
    mockFiles.set(CACHED_URI, 100);
    await expect(loadCache().download(REMOTE_URI)).resolves.toBe(CACHED_URI);
    expect(mockDownloadAsync).not.toHaveBeenCalled();
  });

  it('deletes a forgotten file and downloads it again', async () => {
    serve(100, { 'Content-Length': '100' });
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
