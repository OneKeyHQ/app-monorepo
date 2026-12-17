import 'fake-indexeddb/auto';

import { IndexedDBPromised } from './IndexedDBPromised';

describe('IndexedDBTransactionPromised final state after request errors', () => {
  const storeName = 'records';
  let db: IndexedDBPromised;

  beforeEach(async () => {
    db = new IndexedDBPromised({
      bucketName: 'transaction-final-state-test',
      name: 'transaction-final-state-test',
      version: 1,
      upgrade: ({ nativeDB }) => {
        nativeDB.createObjectStore(storeName);
      },
    });
    await db.put(storeName, 'original', 'duplicate');
  });

  afterEach(async () => {
    db.close();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(db.name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  });

  function openTransaction() {
    return db.createBucketTransaction([storeName], 'readwrite', {
      onNativeTransaction: () => undefined,
    });
  }

  it('returns a bulk snapshot only after its readonly transaction completes', async () => {
    const native = db.createBucketTransaction.bind(db);
    const done = Promise.withResolvers<void>();
    const requestsFinished = Promise.withResolvers<void>();
    jest
      .spyOn(db, 'createBucketTransaction')
      .mockImplementationOnce(async (...args) => {
        const tx = await native(...args);
        void tx.done.then(requestsFinished.resolve, requestsFinished.reject);
        Object.defineProperty(tx, 'done', { value: done.promise });
        return tx;
      });
    const settled = jest.fn();
    const entries = db.getAllEntries(storeName);
    void entries.then(settled);
    await requestsFinished.promise;
    expect(settled).not.toHaveBeenCalled();
    done.resolve();
    await expect(entries).resolves.toEqual(
      new Map([['duplicate', 'original']]),
    );
  });

  it('rejects a bulk snapshot when both requests succeed before transaction abort', async () => {
    const native = db.createBucketTransaction.bind(db);
    const readSucceeded = jest.fn();
    jest
      .spyOn(db, 'createBucketTransaction')
      .mockImplementationOnce((names, mode) =>
        native(names, mode, {
          onNativeTransaction: (tx) => {
            tx.addEventListener(
              'success',
              (event) => {
                if (!(event.target instanceof IDBRequest)) return;
                readSucceeded();
                if (readSucceeded.mock.calls.length === 2) tx.abort();
              },
              true,
            );
          },
        }),
      );
    await expect(db.getAllEntries(storeName)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(readSucceeded).toHaveBeenCalledTimes(2);
  });

  it('preserves an original bulk request error instead of returning a partial map', async () => {
    const native = db.createBucketTransaction.bind(db);
    const unreadable = new DOMException('fixture', 'NotReadableError');
    jest
      .spyOn(db, 'createBucketTransaction')
      .mockImplementationOnce(async (...args) => {
        const tx = await native(...args);
        const store = tx.objectStore<string>(storeName);
        jest.spyOn(store, 'getAll').mockRejectedValueOnce(unreadable);
        jest.spyOn(tx, 'objectStore').mockReturnValue(store);
        return tx;
      });
    await expect(db.getAllEntries(storeName)).rejects.toBe(unreadable);
  });

  it('resolves done and finished on a normal commit', async () => {
    const tx = await openTransaction();
    await tx.objectStore(storeName).add('new', 'inserted');
    await expect(tx.done).resolves.toBeUndefined();
    await expect(tx.finished).resolves.toBe('complete');
    await expect(db.get(storeName, 'inserted')).resolves.toBe('new');
  });

  it.each(['commit', 'uncanceled', 'abort'] as const)(
    'settles done and finished after a duplicate key followed by %s',
    async (outcome) => {
      const tx = await openTransaction();
      const store = tx.nativeTx.objectStore(storeName);
      store.add('before error', 'before');
      const duplicate = store.add('replacement', 'duplicate');
      const requestError = Promise.withResolvers<string | undefined>();
      duplicate.addEventListener('error', (event) => {
        requestError.resolve(duplicate.error?.name);
        if (outcome === 'uncanceled') return;
        event.preventDefault();
        // fake-indexeddb 5 uses an internal cancel flag to control abort, but
        // does not expose it through the standard defaultPrevented property.
        const canceled = Reflect.get(event, 'canceled') === true;
        if (canceled && !event.defaultPrevented) {
          Object.defineProperty(event, 'defaultPrevented', { value: canceled });
        }
        store.add('after error', 'after');
        if (outcome === 'abort') tx.abort();
      });

      await expect(requestError.promise).resolves.toBe('ConstraintError');
      if (outcome === 'commit') {
        await expect(tx.done).resolves.toBeUndefined();
        await expect(tx.finished).resolves.toBe('complete');
        await expect(db.get(storeName, 'before')).resolves.toBe('before error');
        await expect(db.get(storeName, 'after')).resolves.toBe('after error');
      } else {
        await expect(tx.done).rejects.toMatchObject({ name: 'AbortError' });
        await expect(tx.finished).resolves.toBe('abort');
        await expect(db.get(storeName, 'before')).resolves.toBeUndefined();
        await expect(db.get(storeName, 'after')).resolves.toBeUndefined();
      }
      await expect(db.get(storeName, 'duplicate')).resolves.toBe('original');
    },
  );
});
