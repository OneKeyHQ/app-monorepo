import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { withMemoryStorage as memoryEntity } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { SimpleDbEntityPrivacyChainCache } from '../../dbs/simple/entity/SimpleDbEntityPrivacyChainCache';
import { SimpleDbEntityPrivacyChainState } from '../../dbs/simple/entity/SimpleDbEntityPrivacyChainState';

import {
  clearLocalWalletBalances,
  forgetLocalWalletDisplayReads,
  invalidateLocalWalletDisplayBalance,
  notifyLocalWalletBalanceChanged,
  readLastLocalWalletPublicBalance,
  readLocalWalletBalanceStaleFirst,
  readLocalWalletCacheEpoch,
  readLocalWalletForDisplay,
  removeLastLocalWalletBalances,
  removeLastLocalWalletChainTips,
  removeNetworkLastLocalWalletBalances,
  saveLastLocalWalletBalance,
  saveLastLocalWalletChainTip,
  saveLastLocalWalletPublicBalance,
} from './privacyChainCacheStore';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

function createBackgroundApi() {
  return {
    simpleDb: {
      privacyChainCache: memoryEntity(new SimpleDbEntityPrivacyChainCache()),
      privacyChainState: memoryEntity(new SimpleDbEntityPrivacyChainState()),
    },
  } as unknown as IBackgroundApi;
}

const owner = { networkId: 'xmr--0', accountId: 'hd-1--0' };

describe('saved privacy chain tip', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('retries a failed write and deduplicates a persisted height', async () => {
    const backgroundApi = createBackgroundApi();
    const store = backgroundApi.simpleDb.privacyChainCache;
    const { networkId } = owner;
    const params = { backgroundApi, networkId, height: 123 };
    const setChainTip = jest
      .spyOn(store, 'setChainTip')
      .mockRejectedValueOnce(new OneKeyLocalError('write failed'));

    await expect(saveLastLocalWalletChainTip(params)).rejects.toThrow(
      'write failed',
    );
    await Promise.all([
      saveLastLocalWalletChainTip(params),
      saveLastLocalWalletChainTip(params),
    ]);
    expect(setChainTip).toHaveBeenCalledTimes(2);
    expect(await store.getChainTip({ networkId })).toBe(123);

    await removeLastLocalWalletChainTips({ backgroundApi, networkId });
    expect(await store.getChainTip({ networkId })).toBeUndefined();
    await saveLastLocalWalletChainTip(params);
    expect(setChainTip).toHaveBeenCalledTimes(3);
    expect(await store.getChainTip({ networkId })).toBe(123);
  });
});

async function seed(backgroundApi: IBackgroundApi, value: string) {
  await readLocalWalletBalanceStaleFirst({
    backgroundApi,
    ...owner,
    read: async () => value,
  });
}

describe('saved privacy chain balance', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('waits for the scanner when nothing was saved yet', async () => {
    const backgroundApi = createBackgroundApi();
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        liveWaitMs: 0,
        read: async () => 'live',
      }),
    ).resolves.toEqual({ value: 'live', stale: false });
  });

  it('shows the saved balance when the scanner fails', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        read: async () => {
          throw new OneKeyLocalError('runtime down');
        },
      }),
    ).resolves.toEqual({ value: 'saved', stale: true });
  });

  // "Not scanning" is an answer, not a failure; an old figure must not
  // pretend otherwise.
  it('passes an authoritative "nothing" through', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        read: async () => null,
      }),
    ).resolves.toBeNull();
  });

  it('answers from disk without touching a busy scanner', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    const read = jest.fn(async () => 'live');
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        skipLive: true,
        read,
      }),
    ).resolves.toEqual({ value: 'saved', stale: true });
    expect(read).not.toHaveBeenCalled();
  });

  it('shows the saved balance past the wait, then saves and announces the live one', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    const emit = jest.spyOn(appEventBus, 'emit');
    let finish: (value: string) => void = () => {};
    const slow = new Promise<string>((resolve) => {
      finish = resolve;
    });

    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        liveWaitMs: 0,
        read: () => slow,
      }),
    ).resolves.toEqual({ value: 'saved', stale: true });

    finish('live');
    await slow;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.RefreshTokenList, {
      accounts: [owner],
    });
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        skipLive: true,
        read: async () => 'unused',
      }),
    ).resolves.toEqual({ value: 'live', stale: true });
  });

  it('never answers with a balance saved for another network', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        networkId: 'zec--0',
        accountId: owner.accountId,
        skipLive: true,
        read: async () => 'unused',
      }),
    ).resolves.toBeNull();
  });

  it('drops one network without touching another', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'xmr');
    await readLocalWalletBalanceStaleFirst({
      backgroundApi,
      networkId: 'zec--0',
      accountId: 'hd-1--1',
      read: async () => 'zec',
    });

    await removeNetworkLastLocalWalletBalances({
      backgroundApi,
      networkId: 'xmr--0',
    });

    await expect(
      backgroundApi.simpleDb.privacyChainCache.listLastBalanceAccountIds(),
    ).resolves.toEqual(['hd-1--1']);
  });
});

describe('late display balance handoff', () => {
  function pendingRead() {
    let finish: (value: string | null) => void = () => {};
    let fail: (error: unknown) => void = () => {};
    const promise = new Promise<string | null>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
    return { promise, finish, fail };
  }

  function display(
    backgroundApi: IBackgroundApi,
    read: () => Promise<string | null>,
  ) {
    return readLocalWalletBalanceStaleFirst({
      backgroundApi,
      ...owner,
      liveWaitMs: 100,
      read,
    });
  }

  async function tick(ms = 0) {
    await jest.advanceTimersByTimeAsync(ms);
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('coalesces a delayed read and hands an unchanged live value to all readers without a notification loop', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'same');
    const emit = jest.spyOn(appEventBus, 'emit');
    const first = pendingRead();
    const read = jest.fn(() => first.promise);
    const reads = [display(backgroundApi, read), display(backgroundApi, read)];
    await tick(100);
    await expect(Promise.all(reads)).resolves.toEqual([
      { value: 'same', stale: true },
      { value: 'same', stale: true },
    ]);
    expect(read).toHaveBeenCalledTimes(1);
    first.finish('same');
    await tick();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.LocalWalletBalanceLanded,
      owner,
    );
    const recheck = pendingRead();
    read.mockImplementation(() => recheck.promise);
    await expect(
      Promise.all([display(backgroundApi, read), display(backgroundApi, read)]),
    ).resolves.toEqual([
      { value: 'same', stale: false },
      { value: 'same', stale: false },
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    recheck.finish('same');
    await tick();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('rechecks a handoff so a new scan result is announced even while the handoff is reusable', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'same');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await reading;
    first.finish('same');
    await tick();
    const emit = jest.spyOn(appEventBus, 'emit');
    const recheck = pendingRead();
    await expect(
      display(backgroundApi, () => recheck.promise),
    ).resolves.toEqual({
      value: 'same',
      stale: false,
    });
    recheck.finish('new');
    await tick();
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.LocalWalletBalanceLanded,
      owner,
    );
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.RefreshTokenList, {
      accounts: [owner],
    });
    await expect(display(backgroundApi, async () => 'new')).resolves.toEqual({
      value: 'new',
      stale: false,
    });
  });

  it('hands off authoritative null rather than a saved balance', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'old');
    const emit = jest.spyOn(appEventBus, 'emit');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await reading;
    first.finish(null);
    await tick();
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.LocalWalletBalanceLanded,
      owner,
    );
    await expect(display(backgroundApi, async () => null)).resolves.toBeNull();
  });

  it('keeps a failed late read stale and permits a later retry', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    const emit = jest.spyOn(appEventBus, 'emit');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await expect(reading).resolves.toEqual({ value: 'saved', stale: true });
    first.fail(new OneKeyLocalError('unavailable'));
    await tick();
    expect(emit).not.toHaveBeenCalled();
    await expect(display(backgroundApi, async () => 'retry')).resolves.toEqual({
      value: 'retry',
      stale: false,
    });
  });

  it('does not renew the handoff lifetime when readers reuse it', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'same');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await reading;
    first.finish('same');
    await tick();
    const recheck = pendingRead();
    await tick(3000);
    await expect(
      display(backgroundApi, () => recheck.promise),
    ).resolves.toEqual({
      value: 'same',
      stale: false,
    });
    await tick(2001);
    const expired = display(backgroundApi, () => recheck.promise);
    await tick(100);
    await expect(expired).resolves.toEqual({ value: 'same', stale: true });
    recheck.finish('same');
    await tick();
  });

  it('never shares a display flight with an unrestricted live read or skipLive', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await reading;
    const live = jest.fn(async () => 'live');
    await expect(
      readLocalWalletBalanceStaleFirst({ backgroundApi, ...owner, read: live }),
    ).resolves.toEqual({ value: 'live', stale: false });
    const unused = jest.fn(async () => 'unused');
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        read: unused,
        liveWaitMs: 100,
        skipLive: true,
      }),
    ).resolves.toEqual({ value: 'live', stale: true });
    expect(live).toHaveBeenCalledTimes(1);
    expect(unused).not.toHaveBeenCalled();
    first.finish('saved');
    await tick();
  });

  it.each(['account', 'network', 'backgroundApi'] as const)(
    'does not share flights across %s',
    async (scope) => {
      const backgroundApi = createBackgroundApi();
      const first = pendingRead();
      const second = pendingRead();
      const a = display(backgroundApi, () => first.promise);
      const b = readLocalWalletBalanceStaleFirst({
        backgroundApi:
          scope === 'backgroundApi' ? createBackgroundApi() : backgroundApi,
        networkId: scope === 'network' ? 'zec--0' : owner.networkId,
        accountId: scope === 'account' ? 'other-account' : owner.accountId,
        liveWaitMs: 100,
        read: () => second.promise,
      });
      await tick();
      first.finish('a');
      second.finish('b');
      await expect(a).resolves.toEqual({ value: 'a', stale: false });
      await expect(b).resolves.toEqual({ value: 'b', stale: false });
    },
  );

  it.each(['account', 'network', 'all'] as const)(
    'does not resurrect a delayed display read after %s cache clearing without an epoch',
    async (scope) => {
      const backgroundApi = createBackgroundApi();
      await seed(backgroundApi, 'saved');
      const emit = jest.spyOn(appEventBus, 'emit');
      const first = pendingRead();
      const reading = display(backgroundApi, () => first.promise);
      await tick(100);
      await reading;
      let clearing: Promise<void>;
      if (scope === 'account') {
        clearing = removeLastLocalWalletBalances({
          backgroundApi,
          accountIds: [owner.accountId],
        });
      } else if (scope === 'network') {
        clearing = removeNetworkLastLocalWalletBalances({
          backgroundApi,
          networkId: owner.networkId,
        });
      } else {
        clearing = clearLocalWalletBalances({ backgroundApi });
      }
      first.finish('destroyed');
      await clearing;
      await tick();
      expect(emit).not.toHaveBeenCalled();
      await expect(
        backgroundApi.simpleDb.privacyChainCache.getLastBalance({
          accountId: owner.accountId,
        }),
      ).resolves.toBeUndefined();
      await expect(display(backgroundApi, async () => 'new')).resolves.toEqual({
        value: 'new',
        stale: false,
      });
    },
  );

  it('does not write back a display result cleared while its save is awaiting the store', async () => {
    const backgroundApi = createBackgroundApi();
    await seed(backgroundApi, 'saved');
    const emit = jest.spyOn(appEventBus, 'emit');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await reading;
    let releaseSave = () => {};
    const saving = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    const cache = backgroundApi.simpleDb.privacyChainCache;
    const getLastBalance = cache.getLastBalance.bind(cache);
    jest
      .spyOn(cache, 'getLastBalance')
      .mockImplementationOnce(async (params) => {
        const value = await getLastBalance(params);
        await saving;
        return value;
      });
    first.finish('destroyed');
    await tick();
    await clearLocalWalletBalances({ backgroundApi });
    releaseSave();
    await tick();
    await expect(
      cache.getLastBalance({ accountId: owner.accountId }),
    ).resolves.toBeUndefined();
    expect(emit).not.toHaveBeenCalled();
  });

  it('does not publish a delayed result after the account epoch changes', async () => {
    const backgroundApi = createBackgroundApi();
    await backgroundApi.simpleDb.privacyChainState.saveXmrEnabledAccount({
      ...owner,
      vkFp: '9'.repeat(32),
      birthdayHeight: 1,
    });
    await seed(backgroundApi, 'saved');
    const emit = jest.spyOn(appEventBus, 'emit');
    const first = pendingRead();
    const reading = display(backgroundApi, () => first.promise);
    await tick(100);
    await reading;
    await backgroundApi.simpleDb.privacyChainState.rotateAccountEpochs({
      accountIds: [owner.accountId],
    });
    first.finish('destroyed');
    await tick();
    expect(emit).not.toHaveBeenCalled();
    await expect(display(backgroundApi, async () => 'new')).resolves.toEqual({
      value: 'new',
      stale: false,
    });
  });
});

describe('saved public-side balance', () => {
  const pair = { total: '80', spendable: '50' };

  it('is read back only for the network it was saved under', async () => {
    const backgroundApi = createBackgroundApi();
    await saveLastLocalWalletPublicBalance({
      backgroundApi,
      ...owner,
      epoch: undefined,
      value: pair,
    });
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi,
        ...owner,
        epoch: undefined,
      }),
    ).resolves.toEqual(pair);
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi,
        networkId: 'zec--0',
        accountId: owner.accountId,
        epoch: undefined,
      }),
    ).resolves.toBeUndefined();
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi,
        networkId: owner.networkId,
        accountId: 'hd-1--1',
        epoch: undefined,
      }),
    ).resolves.toBeUndefined();
  });

  it('is cleared with the private balance', async () => {
    const backgroundApi = createBackgroundApi();
    await saveLastLocalWalletPublicBalance({
      backgroundApi,
      ...owner,
      epoch: undefined,
      value: pair,
    });
    await expect(
      backgroundApi.simpleDb.privacyChainCache.listLastBalanceAccountIds(),
    ).resolves.toEqual([owner.accountId]);

    await removeLastLocalWalletBalances({
      backgroundApi,
      accountIds: [owner.accountId],
    });
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi,
        ...owner,
        epoch: undefined,
      }),
    ).resolves.toBeUndefined();

    await saveLastLocalWalletPublicBalance({
      backgroundApi,
      ...owner,
      epoch: undefined,
      value: pair,
    });
    await removeNetworkLastLocalWalletBalances({
      backgroundApi,
      networkId: owner.networkId,
    });
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi,
        ...owner,
        epoch: undefined,
      }),
    ).resolves.toBeUndefined();
  });

  it('reads as nothing saved when the store is unavailable', async () => {
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi: {} as IBackgroundApi,
        ...owner,
        epoch: undefined,
      }),
    ).resolves.toBeUndefined();
  });
});

// The account's scanned data is destroyed (its epoch rotated) while a live
// read is in flight; the value that read returns describes destroyed data.
describe('saved balance epochs', () => {
  async function enable(backgroundApi: IBackgroundApi) {
    await backgroundApi.simpleDb.privacyChainState.saveXmrEnabledAccount({
      ...owner,
      vkFp: '9'.repeat(32),
      birthdayHeight: 1,
    });
  }

  function savedRecord(backgroundApi: IBackgroundApi) {
    return backgroundApi.simpleDb.privacyChainCache.getLastBalance({
      accountId: owner.accountId,
    });
  }

  it('refuses a write-back whose read started before the epoch rotated', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    let finish: (value: string) => void = () => {};
    const slow = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const reading = readLocalWalletBalanceStaleFirst({
      backgroundApi,
      ...owner,
      read: () => slow,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Only the epoch moves: the cache's own gate must refuse the write.
    await backgroundApi.simpleDb.privacyChainState.rotateAccountEpochs({
      accountIds: [owner.accountId],
    });
    finish('destroyed');
    await expect(reading).resolves.toEqual({
      value: 'destroyed',
      stale: false,
    });
    await expect(savedRecord(backgroundApi)).resolves.toBeUndefined();
  });

  it('a value saved under the current epoch is kept', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    const epoch = await readLocalWalletCacheEpoch({
      backgroundApi,
      accountId: owner.accountId,
    });
    expect(epoch).toMatch(/^[0-9a-f]{16}$/);
    await saveLastLocalWalletBalance({
      backgroundApi,
      ...owner,
      epoch,
      value: 'current',
    });
    await expect(savedRecord(backgroundApi)).resolves.toMatchObject({
      epoch,
      value: JSON.stringify('current'),
    });
  });

  // A page answered from disk while the scanner held the runtime (Monero, e.g.
  // right after its funds were verified) would otherwise keep the old figure.
  it('tells pages when the scanner saves a changed balance, and only then', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    const epoch = await readLocalWalletCacheEpoch({
      backgroundApi,
      accountId: owner.accountId,
    });
    await saveLastLocalWalletBalance({
      backgroundApi,
      ...owner,
      epoch,
      value: 'needs verifying',
    });
    const emit = jest.spyOn(appEventBus, 'emit');

    await saveLastLocalWalletBalance({
      backgroundApi,
      ...owner,
      epoch,
      value: 'verified',
    });
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.RefreshTokenList, {
      accounts: [owner],
    });
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.LocalWalletBalanceLanded,
      owner,
    );

    // The same figure on the next turn: a page re-reading starts no loop.
    emit.mockClear();
    await saveLastLocalWalletBalance({
      backgroundApi,
      ...owner,
      epoch,
      value: 'verified',
    });
    expect(emit).not.toHaveBeenCalled();
    emit.mockRestore();
  });

  it('invalidates the short display handoff cache and broadcasts both events via notifyLocalWalletBalanceChanged', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    let state = 'needsPassword';
    const first = await readLocalWalletBalanceStaleFirst({
      backgroundApi,
      ...owner,
      liveWaitMs: 1000,
      read: async () => state,
    });
    expect(first).toEqual({ value: 'needsPassword', stale: false });

    const emit = jest.spyOn(appEventBus, 'emit');
    state = 'verified';
    notifyLocalWalletBalanceChanged({ backgroundApi, ...owner });

    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.RefreshTokenList, {
      accounts: [owner],
    });
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.LocalWalletBalanceLanded,
      owner,
    );
    emit.mockRestore();

    const second = await readLocalWalletBalanceStaleFirst({
      backgroundApi,
      ...owner,
      liveWaitMs: 1000,
      read: async () => state,
    });
    expect(second).toEqual({ value: 'verified', stale: false });
  });

  it('bypasses the short display handoff cache after invalidateLocalWalletDisplayBalance', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    let state = 'needsPassword';
    const first = await readLocalWalletBalanceStaleFirst({
      backgroundApi,
      ...owner,
      liveWaitMs: 1000,
      read: async () => state,
    });
    expect(first).toEqual({ value: 'needsPassword', stale: false });

    state = 'verified';
    invalidateLocalWalletDisplayBalance({ backgroundApi, ...owner });

    const second = await readLocalWalletBalanceStaleFirst({
      backgroundApi,
      ...owner,
      liveWaitMs: 1000,
      read: async () => state,
    });
    expect(second).toEqual({ value: 'verified', stale: false });
  });

  it('tells no page about a balance dropped as its data was destroyed', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    const epoch = await readLocalWalletCacheEpoch({
      backgroundApi,
      accountId: owner.accountId,
    });
    await backgroundApi.simpleDb.privacyChainState.rotateAccountEpochs({
      accountIds: [owner.accountId],
    });
    const emit = jest.spyOn(appEventBus, 'emit');

    await saveLastLocalWalletBalance({
      backgroundApi,
      ...owner,
      epoch,
      value: 'destroyed',
    });
    expect(emit).not.toHaveBeenCalled();
    await expect(savedRecord(backgroundApi)).resolves.toBeUndefined();
    emit.mockRestore();
  });

  it('misses and deletes an entry saved under an older epoch', async () => {
    const backgroundApi = createBackgroundApi();
    await enable(backgroundApi);
    await seed(backgroundApi, 'old');
    await backgroundApi.simpleDb.privacyChainState.rotateAccountEpochs({
      accountIds: [owner.accountId],
    });
    await expect(
      readLocalWalletBalanceStaleFirst({
        backgroundApi,
        ...owner,
        skipLive: true,
        read: async () => 'unused',
      }),
    ).resolves.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(savedRecord(backgroundApi)).resolves.toBeUndefined();
  });

  it('reads a public pair saved before the account had an epoch', async () => {
    const backgroundApi = createBackgroundApi();
    const pair = { total: '80', spendable: '50' };
    await saveLastLocalWalletPublicBalance({
      backgroundApi,
      ...owner,
      epoch: undefined,
      value: pair,
    });
    await enable(backgroundApi);
    const epoch = await readLocalWalletCacheEpoch({
      backgroundApi,
      accountId: owner.accountId,
    });
    await expect(
      readLastLocalWalletPublicBalance({ backgroundApi, ...owner, epoch }),
    ).resolves.toEqual(pair);
  });

  it('misses a public pair saved under an older epoch', async () => {
    const backgroundApi = createBackgroundApi();
    const pair = { total: '80', spendable: '50' };
    await enable(backgroundApi);
    const before = await readLocalWalletCacheEpoch({
      backgroundApi,
      accountId: owner.accountId,
    });
    await saveLastLocalWalletPublicBalance({
      backgroundApi,
      ...owner,
      epoch: before,
      value: pair,
    });
    await backgroundApi.simpleDb.privacyChainState.rotateAccountEpochs({
      accountIds: [owner.accountId],
    });
    const after = await readLocalWalletCacheEpoch({
      backgroundApi,
      accountId: owner.accountId,
    });
    await expect(
      readLastLocalWalletPublicBalance({
        backgroundApi,
        ...owner,
        epoch: after,
      }),
    ).resolves.toBeUndefined();
  });
});

// A runtime that is starting or scanning answers late; a page never waits on it past the display wait.
describe('reads a page makes of a busy runtime', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function heldRead<T>() {
    let answer: (value: T) => void = () => {};
    const read = jest.fn(
      () =>
        new Promise<T>((resolve) => {
          answer = resolve;
        }),
    );
    return { read, answer: (value: T) => answer(value) };
  }

  it('answers nothing in time, then the late answer on the next read', async () => {
    const { read, answer } = heldRead<number>();
    const first = readLocalWalletForDisplay({ key: 'zec--0:size', read });
    await jest.advanceTimersByTimeAsync(1000);
    await expect(first).resolves.toBeUndefined();

    answer(42);
    await jest.advanceTimersByTimeAsync(0);
    const second = readLocalWalletForDisplay({
      key: 'zec--0:size',
      read: () => new Promise<number>(() => {}),
    });
    await jest.advanceTimersByTimeAsync(1000);
    await expect(second).resolves.toBe(42);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing for a read the scheduler publishes', async () => {
    const first = readLocalWalletForDisplay({
      key: 'zec--0:hd-1--0:progress',
      read: async () => 7,
      remember: false,
    });
    await jest.advanceTimersByTimeAsync(0);
    await expect(first).resolves.toBe(7);
    const second = readLocalWalletForDisplay({
      key: 'zec--0:hd-1--0:progress',
      read: () => new Promise<number>(() => {}),
      remember: false,
    });
    await jest.advanceTimersByTimeAsync(1000);
    await expect(second).resolves.toBeUndefined();
  });

  it("forgets a network's answers when its data goes", async () => {
    await readLocalWalletForDisplay({
      key: 'xmr--0:size',
      read: async () => 9,
    });
    await readLocalWalletForDisplay({
      key: 'zec--1:size',
      read: async () => 5,
    });
    forgetLocalWalletDisplayReads({ networkId: 'xmr--0' });

    const read = (key: string) =>
      readLocalWalletForDisplay({
        key,
        read: () => new Promise<number>(() => {}),
      });
    const gone = read('xmr--0:size');
    const kept = read('zec--1:size');
    await jest.advanceTimersByTimeAsync(1000);
    await expect(gone).resolves.toBeUndefined();
    await expect(kept).resolves.toBe(5);
  });

  it('keeps the last answer when a read fails', async () => {
    await readLocalWalletForDisplay({
      key: 'zec--2:size',
      read: async () => 3,
    });
    const failed = readLocalWalletForDisplay({
      key: 'zec--2:size',
      read: async () => {
        throw new OneKeyLocalError('runtime unavailable');
      },
    });
    await jest.advanceTimersByTimeAsync(0);
    await expect(failed).resolves.toBe(3);
  });
});
