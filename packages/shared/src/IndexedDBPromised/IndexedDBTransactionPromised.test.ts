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
