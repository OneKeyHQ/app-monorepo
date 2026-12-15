import { IndexedDBPromised } from './IndexedDBPromised';

function createFakeDB() {
  const listeners = new Map<string, (() => void)[]>();
  const fakeDB = {
    close: jest.fn(),
    addEventListener: jest.fn((type: string, listener: () => void) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    }),
    emit(type: string) {
      for (const listener of listeners.get(type) ?? []) {
        listener();
      }
    },
  };
  return fakeDB;
}

function createFakeFactory(db: ReturnType<typeof createFakeDB>) {
  const open = jest.fn(() => {
    const req: {
      result: unknown;
      onsuccess: ((ev: { target: unknown }) => void) | null;
      onerror: ((ev: { target: unknown }) => void) | null;
      onupgradeneeded: ((ev: unknown) => void) | null;
    } = {
      result: db,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => {
      req.onsuccess?.({ target: req });
    });
    return req;
  });
  return {
    factory: { open } as unknown as IDBFactory,
    open,
  };
}

describe('IndexedDBPromised bucket invalidation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('drops nativeDBFactory when a connection closes so reopen fetches a fresh bucket', async () => {
    const firstDB = createFakeDB();
    const secondDB = createFakeDB();
    const first = createFakeFactory(firstDB);
    const second = createFakeFactory(secondDB);

    const getFactorySpy = jest
      .spyOn(IndexedDBPromised, 'getBucketIndexedDBFactory')
      .mockResolvedValueOnce(first.factory)
      .mockResolvedValueOnce(second.factory);

    const db = new IndexedDBPromised({
      name: 'onekey-ui-snapshot',
      bucketName: 'onekey-ui-snapshot',
      version: 1,
    });

    await expect(db.open()).resolves.toBe(firstDB);
    expect(getFactorySpy).toHaveBeenCalledTimes(1);

    // Simulate browser closing the connection after Storage Bucket deletion.
    firstDB.emit('close');

    await expect(db.open()).resolves.toBe(secondDB);
    expect(getFactorySpy).toHaveBeenCalledTimes(2);
    expect(second.open).toHaveBeenCalledTimes(1);
  });

  it('retries a stalled reopen and closes only the obsolete connection on late success', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    const initial = createFakeDB();
    const obsolete = createFakeDB();
    const current = createFakeDB();
    const request = {
      result: obsolete,
      onsuccess: undefined as
        | ((event: { target: unknown }) => void)
        | undefined,
    };
    const open = jest.fn(() => request);
    jest
      .spyOn(IndexedDBPromised, 'getBucketIndexedDBFactory')
      .mockResolvedValueOnce(createFakeFactory(initial).factory)
      .mockResolvedValueOnce({ open } as unknown as IDBFactory)
      .mockResolvedValueOnce(createFakeFactory(current).factory);

    const db = new IndexedDBPromised({
      name: 'onekey-ui-snapshot',
      bucketName: 'onekey-ui-snapshot',
      version: 1,
      openTimeoutMs: 100,
    });
    await expect(db.open()).resolves.toBe(initial);
    initial.emit('close');
    const waiting = Promise.allSettled([db.open(), db.open()]);
    await jest.advanceTimersByTimeAsync(100);
    expect(await waiting).toEqual([
      {
        status: 'rejected',
        reason: expect.objectContaining({
          message: 'IndexedDB open timed out',
        }),
      },
      {
        status: 'rejected',
        reason: expect.objectContaining({
          message: 'IndexedDB open timed out',
        }),
      },
    ]);
    expect(open).toHaveBeenCalledTimes(1);
    await expect(db.open()).resolves.toBe(current);
    request.onsuccess?.({ target: request });
    expect(obsolete.close).toHaveBeenCalledTimes(1);
    expect(current.close).not.toHaveBeenCalled();
    await expect(db.open()).resolves.toBe(current);
  });
});
