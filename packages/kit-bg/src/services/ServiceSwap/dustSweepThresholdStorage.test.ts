import 'fake-indexeddb/auto';

import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  clearDustSweepThreshold,
  readDustSweepThreshold,
  writeDustSweepThreshold,
} from './dustSweepThresholdStorage';

describe('Dust Sweep threshold storage', () => {
  beforeEach(clearDustSweepThreshold);

  it('persists a migrated value and preserves a newer choice on retry', async () => {
    await expect(readDustSweepThreshold()).resolves.toBeUndefined();
    await expect(readDustSweepThreshold(500)).resolves.toBe(500);
    await expect(readDustSweepThreshold()).resolves.toBe(500);

    await writeDustSweepThreshold(100);
    await expect(readDustSweepThreshold(500)).resolves.toBe(100);
    await expect(readDustSweepThreshold()).resolves.toBe(100);

    await clearDustSweepThreshold();
    await expect(readDustSweepThreshold()).resolves.toBeUndefined();
  });

  it('leaves the store unchanged when reset blocks migration and writes', async () => {
    resetUtils.startResetting();
    try {
      await expect(readDustSweepThreshold(500)).rejects.toThrow('resetting');
      await expect(writeDustSweepThreshold(100)).rejects.toThrow('resetting');
    } finally {
      resetUtils.endResetting();
    }
    await expect(readDustSweepThreshold()).resolves.toBeUndefined();
    await expect(readDustSweepThreshold(500)).resolves.toBe(500);
  });
});
