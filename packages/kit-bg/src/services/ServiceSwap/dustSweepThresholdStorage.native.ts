import { createMMKV, existsMMKV } from 'react-native-mmkv';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import { DUST_SWEEP_THRESHOLDS } from '@onekeyhq/shared/types/swap/dustSweep';
import type { IDustSweepThreshold } from '@onekeyhq/shared/types/swap/dustSweep';

const STORAGE_ID = 'onekey-dust-sweep';
const KEY = 'threshold';
let storage: ReturnType<typeof createMMKV> | undefined;

function getStorage() {
  storage ??= createMMKV({ id: STORAGE_ID });
  return storage;
}

export async function readDustSweepThreshold(
  migrateThreshold?: IDustSweepThreshold,
) {
  const stored = storage ?? (existsMMKV(STORAGE_ID) ? getStorage() : undefined);
  const value = stored?.getNumber(KEY);
  const threshold = DUST_SWEEP_THRESHOLDS.find((preset) => preset === value);
  if (threshold === undefined && migrateThreshold !== undefined) {
    await writeDustSweepThreshold(migrateThreshold);
    return migrateThreshold;
  }
  return threshold;
}

export async function writeDustSweepThreshold(threshold: IDustSweepThreshold) {
  resetUtils.checkNotInResetting();
  const instance = getStorage();
  instance.set(KEY, threshold);
  if (instance.getNumber(KEY) !== threshold) {
    throw new OneKeyLocalError('Failed to save the Dust Sweep threshold');
  }
}

export async function clearDustSweepThreshold() {
  if (storage || existsMMKV(STORAGE_ID)) {
    const instance = getStorage();
    instance.remove(KEY);
    if (instance.getNumber(KEY) !== undefined) {
      throw new OneKeyLocalError('Failed to clear the Dust Sweep threshold');
    }
  }
}
