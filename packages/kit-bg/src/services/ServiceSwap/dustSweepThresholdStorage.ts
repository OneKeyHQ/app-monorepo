import { openDB } from 'idb';

import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import { DUST_SWEEP_THRESHOLDS } from '@onekeyhq/shared/types/swap/dustSweep';
import type { IDustSweepThreshold } from '@onekeyhq/shared/types/swap/dustSweep';

import type { DBSchema } from 'idb';

interface IDustSweepThresholdDatabase extends DBSchema {
  preferences: { key: 'threshold'; value: IDustSweepThreshold };
}

function openThresholdStorage() {
  return openDB<IDustSweepThresholdDatabase>('onekey-dust-sweep', 1, {
    upgrade(db) {
      db.createObjectStore('preferences');
    },
  });
}

function parseThreshold(value: unknown) {
  return DUST_SWEEP_THRESHOLDS.find((threshold) => threshold === value);
}

export async function readDustSweepThreshold(
  migrateThreshold?: IDustSweepThreshold,
) {
  const db = await openThresholdStorage();
  try {
    if (migrateThreshold === undefined) {
      return parseThreshold(await db.get('preferences', 'threshold'));
    }
    const tx = db.transaction('preferences', 'readwrite');
    void tx.done.catch(() => undefined);
    const threshold = parseThreshold(await tx.store.get('threshold'));
    if (threshold === undefined) {
      resetUtils.checkNotInResetting();
      await tx.store.put(migrateThreshold, 'threshold');
    }
    await tx.done;
    return threshold ?? migrateThreshold;
  } finally {
    db.close();
  }
}

export async function writeDustSweepThreshold(threshold: IDustSweepThreshold) {
  const db = await openThresholdStorage();
  try {
    resetUtils.checkNotInResetting();
    await db.put('preferences', threshold, 'threshold');
  } finally {
    db.close();
  }
}

export async function clearDustSweepThreshold() {
  if (!globalThis.indexedDB) return;
  const db = await openThresholdStorage();
  try {
    await db.clear('preferences');
  } finally {
    db.close();
  }
}
