import { Mutex } from 'async-mutex';

import {
  isRecentFeatureId,
  sortRecentFeatures,
} from '@onekeyhq/shared/src/consts/recentFeatures';
import type {
  IRecentFeatureId,
  IRecentFeatureRecord,
} from '@onekeyhq/shared/src/consts/recentFeatures';

import { createMapStore } from '../../dbs/simple/mapStore/createMapStore';

// Keyed by feature id. Nothing about the account or what was done there is
// kept. Travel mode blocks the store, and App Reset clears it.
const store = createMapStore<{ updatedAt: number }>({
  namespace: 'recent-features',
});
const mutex = new Mutex();

// The newest record and what it replaced, so that leaving a settings category
// for one of its pages can take the category's record back.
let lastRecord: { id: IRecentFeatureId; previousAt?: number } | undefined;

async function readRecords(): Promise<IRecentFeatureRecord[]> {
  const entries = await store.entries();
  return entries.flatMap(([id, { updatedAt }]) =>
    isRecentFeatureId(id) ? [{ id, updatedAt }] : [],
  );
}

/** Every record, newest first. What to show is up to the page. */
export async function getRecentFeatures(): Promise<IRecentFeatureRecord[]> {
  return mutex.runExclusive(async () =>
    sortRecentFeatures(await readRecords()),
  );
}

export async function recordRecentFeature({
  id,
  supersedes,
}: {
  id: IRecentFeatureId;
  supersedes?: IRecentFeatureId;
}): Promise<void> {
  if (!isRecentFeatureId(id)) return;
  await mutex.runExclusive(async () => {
    if (supersedes && lastRecord?.id === supersedes) {
      if (lastRecord.previousAt === undefined) {
        await store.delete(supersedes);
      } else {
        await store.set(supersedes, { updatedAt: lastRecord.previousAt });
      }
    }
    const records = await readRecords();
    const newestAt = Math.max(0, ...records.map(({ updatedAt }) => updatedAt));
    // Stays the newest even if the device clock was set back.
    await store.set(id, { updatedAt: Math.max(Date.now(), newestAt + 1) });
    lastRecord = {
      id,
      previousAt: records.find((record) => record.id === id)?.updatedAt,
    };
  });
}

export async function clearRecentFeatures(): Promise<void> {
  await mutex.runExclusive(async () => {
    lastRecord = undefined;
    await store.clear();
  });
}
