import {
  registerPrivacyChainNativeBridge,
  resetPrivacyChainNativeBridge,
} from '@onekeyhq/core/src/utils/privacyChainNativeBridge';
import { withMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { SimpleDbEntityPrivacyChainCache } from '../dbs/simple/entity/SimpleDbEntityPrivacyChainCache';
import { SimpleDbEntityPrivacyChainState } from '../dbs/simple/entity/SimpleDbEntityPrivacyChainState';

import type { IBackgroundApi } from '../apis/IBackgroundApi';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ServicePrivacyChain = require('./ServicePrivacyChain')
  .default as typeof import('./ServicePrivacyChain').default;

const ZEC = 'zec--0';
const XMR = 'xmr--0';
const SEED_FP = 'ab'.repeat(32);

function createStateEntity() {
  return withMemoryStorage(new SimpleDbEntityPrivacyChainState(), null);
}

function createCacheEntity() {
  return withMemoryStorage(new SimpleDbEntityPrivacyChainCache(), null);
}

async function seedLegacyAccounts(
  stateDb: SimpleDbEntityPrivacyChainState,
  cacheDb: SimpleDbEntityPrivacyChainCache,
) {
  await stateDb.beginZcashPrivacyModeEnable({
    networkId: ZEC,
    accountId: 'hd-1--zec',
    birthdayHeight: 2_800_000,
  });
  await stateDb.saveZcashAccountMeta({
    accountId: 'hd-1--zec',
    meta: {
      vkFp: 'b'.repeat(32),
      unifiedAddress: 'u1',
      transparentAddress: 't1',
      seedFingerprintHex: SEED_FP,
      hdIndex: 0,
      birthdayHeight: 2_800_000,
      birthdaySource: 'manual-height',
      createdAt: 1,
    },
  });
  await stateDb.completeZcashPrivacyModeEnable({ accountId: 'hd-1--zec' });
  await stateDb.markZcashScanExcluded({
    accountId: 'hd-1--zec',
    fromHeight: 3_400_000,
  });

  await stateDb.saveXmrEnabledAccount({
    networkId: XMR,
    accountId: 'hd-1--xmr',
    vkFp: 'a'.repeat(32),
    birthdayHeight: 3_000_000,
  });
  const xmrEpoch = await stateDb.getAccountEpoch({ accountId: 'hd-1--xmr' });
  await stateDb.completeXmrPreparation({
    accountId: 'hd-1--xmr',
    epoch: xmrEpoch!,
  });

  const zecEpoch = await stateDb.getAccountEpoch({ accountId: 'hd-1--zec' });
  await cacheDb.setLastBalance({
    accountId: 'hd-1--zec',
    record: {
      networkId: ZEC,
      epoch: zecEpoch,
      value: '{"ironwoodBalance":"100000000"}',
      savedAt: Date.now(),
    },
    isCurrent: async () => true,
  });
  await cacheDb.setLastBalance({
    accountId: 'hd-1--xmr',
    record: {
      networkId: XMR,
      epoch: xmrEpoch,
      value: '{"total":"5000000000000"}',
      savedAt: Date.now(),
    },
    isCurrent: async () => true,
  });
}

function createService({
  stateDb,
  cacheDb,
  forgetMemoryCaches,
}: {
  stateDb: SimpleDbEntityPrivacyChainState;
  cacheDb: SimpleDbEntityPrivacyChainCache;
  forgetMemoryCaches: jest.Mock;
}) {
  const backgroundApi = {
    simpleDb: {
      privacyChainState: stateDb,
      privacyChainCache: cacheDb,
    },
  } as unknown as IBackgroundApi;

  const service = Object.assign(
    Object.create(ServicePrivacyChain.prototype) as InstanceType<
      typeof ServicePrivacyChain
    >,
    {
      backgroundApi,
      boostPausedByNetwork: {},
    },
  );
  jest.spyOn(service, 'gcRemovedAccounts').mockResolvedValue(undefined);
  jest
    .spyOn(service, 'scheduleBackgroundSync')
    .mockImplementation(() => undefined);
  jest
    .spyOn(service, 'resumePendingLocalWalletOperations')
    .mockResolvedValue(undefined);
  jest
    .spyOn(service, 'isPrivacySyncOnCellularAllowed')
    .mockResolvedValue(false);
  jest
    .spyOn(
      service as unknown as { retryPendingLocalDataDrop: () => Promise<void> },
      'retryPendingLocalDataDrop',
    )
    .mockResolvedValue(undefined);
  jest
    .spyOn(
      service as unknown as {
        getKnownLocalWalletNetworkIds: () => Promise<string[]>;
      },
      'getKnownLocalWalletNetworkIds',
    )
    .mockResolvedValue([ZEC, XMR]);
  jest
    .spyOn(
      service as unknown as {
        requireAccountCapability: (networkId: string) => Promise<{
          forgetMemoryCaches: jest.Mock;
        }>;
      },
      'requireAccountCapability',
    )
    .mockResolvedValue({ forgetMemoryCaches });

  return service;
}

describe('ServicePrivacyChain native storage migration', () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    resetPrivacyChainNativeBridge();
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
    jest.restoreAllMocks();
  });

  it('preserves nativeStorageMigrated when toggling allowCellularSync', async () => {
    const stateDb = createStateEntity();
    await stateDb.markNativeStorageMigrated();
    await stateDb.setAllowCellularSync({ allow: true });

    expect(await stateDb.getNativeStorageMigrated()).toBe(true);
    expect(await stateDb.getAllowCellularSync()).toBe(true);
  });

  it('migrates legacy OPFS state once on native bridge and cleans up OPFS dirs', async () => {
    const stateDb = createStateEntity();
    const cacheDb = createCacheEntity();
    await seedLegacyAccounts(stateDb, cacheDb);

    const oldZecEpoch = await stateDb.getAccountEpoch({
      accountId: 'hd-1--zec',
    });
    const oldXmrEpoch = await stateDb.getAccountEpoch({
      accountId: 'hd-1--xmr',
    });

    const removeEntry = jest.fn(async () => undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        storage: {
          getDirectory: async () => ({ removeEntry }),
        },
      },
      configurable: true,
      writable: true,
    });

    registerPrivacyChainNativeBridge({
      kind: 'desktop-utility',
      configure: async () => ({ ok: true }),
      invokeAsync: async () => ({ ok: true }),
      cancelAll: async () => undefined,
      resetRuntime: async () => undefined,
      setPowerPolicy: async () => ({ ok: true }),
    });

    const forgetMemoryCaches = jest.fn(async () => undefined);
    const service = createService({ stateDb, cacheDb, forgetMemoryCaches });

    await service.init();
    // Flush fire-and-forget OPFS cleanup microtasks.
    await Promise.resolve();
    await Promise.resolve();

    expect(await stateDb.getNativeStorageMigrated()).toBe(true);
    const newZecEpoch = await stateDb.getAccountEpoch({
      accountId: 'hd-1--zec',
    });
    const newXmrEpoch = await stateDb.getAccountEpoch({
      accountId: 'hd-1--xmr',
    });
    expect(newZecEpoch).not.toBe(oldZecEpoch);
    expect(newXmrEpoch).not.toBe(oldXmrEpoch);

    // XMR appliedEpoch now lags epoch until ensureRegistered registers in empty native DB.
    const xmrState = await stateDb.getXmrAccountState({
      accountId: 'hd-1--xmr',
    });
    expect(xmrState.appliedEpoch).toBe(oldXmrEpoch);
    expect(xmrState.epoch).toBe(newXmrEpoch);
    expect(xmrState.birthdayHeight).toBe(3_000_000);

    // Zcash stale OPFS exclusion cursor is cleared while birthday/intent remain intact.
    const zecState = await stateDb.getZcashPrivacyModeState({
      accountId: 'hd-1--zec',
    });
    expect(zecState.scanExcludedFromHeight).toBeUndefined();
    expect(zecState.intent).toBe('on');
    expect(zecState.birthdayHeight).toBe(2_800_000);

    // Stale OPFS balance caches were cleared.
    expect(
      await cacheDb.getLastBalance({ accountId: 'hd-1--zec' }),
    ).toBeUndefined();
    expect(
      await cacheDb.getLastBalance({ accountId: 'hd-1--xmr' }),
    ).toBeUndefined();

    expect(forgetMemoryCaches).toHaveBeenCalledTimes(2);
    expect(removeEntry).toHaveBeenCalledWith('.onekey-zcash-opfs', {
      recursive: true,
    });
    expect(removeEntry).toHaveBeenCalledWith('.onekey-xmr-opfs', {
      recursive: true,
    });

    // Clear interval created by init().
    if (service.periodicSyncTimer) {
      clearInterval(service.periodicSyncTimer);
    }

    // Second launch must be a strict no-op (idempotent).
    const secondService = createService({
      stateDb,
      cacheDb,
      forgetMemoryCaches: jest.fn(async () => undefined),
    });
    removeEntry.mockClear();
    await secondService.init();
    if (secondService.periodicSyncTimer) {
      clearInterval(secondService.periodicSyncTimer);
    }

    expect(await stateDb.getAccountEpoch({ accountId: 'hd-1--zec' })).toBe(
      newZecEpoch,
    );
    expect(await stateDb.getAccountEpoch({ accountId: 'hd-1--xmr' })).toBe(
      newXmrEpoch,
    );
    expect(removeEntry).not.toHaveBeenCalled();
  });

  it('does not migrate or touch OPFS when no native bridge is registered (Web / Extension)', async () => {
    const stateDb = createStateEntity();
    const cacheDb = createCacheEntity();
    await seedLegacyAccounts(stateDb, cacheDb);

    const oldZecEpoch = await stateDb.getAccountEpoch({
      accountId: 'hd-1--zec',
    });
    const removeEntry = jest.fn(async () => undefined);
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        storage: {
          getDirectory: async () => ({ removeEntry }),
        },
      },
      configurable: true,
      writable: true,
    });

    const service = createService({
      stateDb,
      cacheDb,
      forgetMemoryCaches: jest.fn(async () => undefined),
    });
    await service.init();
    if (service.periodicSyncTimer) {
      clearInterval(service.periodicSyncTimer);
    }

    expect(await stateDb.getNativeStorageMigrated()).toBe(false);
    expect(await stateDb.getAccountEpoch({ accountId: 'hd-1--zec' })).toBe(
      oldZecEpoch,
    );
    expect(
      await cacheDb.getLastBalance({ accountId: 'hd-1--zec' }),
    ).toBeDefined();
    expect(removeEntry).not.toHaveBeenCalled();
  });
});
