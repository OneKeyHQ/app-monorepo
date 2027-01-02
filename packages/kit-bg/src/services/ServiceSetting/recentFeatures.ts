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
const store = createMapStore<{ updatedAt: number } | null>({
  namespace: 'recent-features',
});
const mutex = new Mutex();

async function readRecords(): Promise<IRecentFeatureRecord[]> {
  const entries = await store.entries();
  return entries.flatMap(([id, value]) =>
    // A damaged value is left out, and replaced by the feature's next use.
    isRecentFeatureId(id) && value && Number.isFinite(value.updatedAt)
      ? [{ id, updatedAt: value.updatedAt }]
      : [],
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
}: {
  id: IRecentFeatureId;
}): Promise<void> {
  if (!isRecentFeatureId(id)) return;
  await mutex.runExclusive(async () => {
    const records = await readRecords();
    const newestAt = Math.max(0, ...records.map(({ updatedAt }) => updatedAt));
    // Stays the newest even if the device clock was set back.
    await store.set(id, { updatedAt: Math.max(Date.now(), newestAt + 1) });
  });
}

export async function clearRecentFeatures(): Promise<void> {
  await mutex.runExclusive(() => store.clear());
}
