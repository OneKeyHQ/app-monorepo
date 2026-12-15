import { wrap } from 'idb';

import type { IDBPDatabase } from 'idb';

// An enumeration alone cannot exclude deletion before open(). Abort the
// upgrade transaction if the database is absent at the time of the open.
export async function readExistingIndexedDb<T>(
  factory: IDBFactory,
  name: string,
  read: (db: IDBPDatabase) => Promise<T>,
  {
    checkListing = false,
    signal,
  }: { checkListing?: boolean; signal?: AbortSignal } = {},
): Promise<T | undefined> {
  if (signal?.aborted) return undefined;
  if (
    checkListing &&
    factory.databases &&
    !(await factory.databases()).some((db) => db.name === name)
  ) {
    return undefined;
  }
  if (signal?.aborted) return undefined;
  const database = await new Promise<IDBDatabase | undefined>(
    (resolve, reject) => {
      const request = factory.open(name);
      let missing = false;
      request.onupgradeneeded = () => {
        missing = true;
        request.transaction?.abort();
        request.result.close();
      };
      request.onerror = () => {
        if (missing && request.error?.name === 'AbortError') resolve(undefined);
        else reject(request.error);
      };
      request.onsuccess = () => resolve(request.result);
    },
  );
  if (!database) return undefined;
  try {
    return signal?.aborted ? undefined : await read(wrap(database));
  } finally {
    database.close();
  }
}
