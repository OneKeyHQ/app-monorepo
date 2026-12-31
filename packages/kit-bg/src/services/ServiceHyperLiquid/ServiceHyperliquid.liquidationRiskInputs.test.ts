import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import type {
  IHex,
  IPerpsActiveAssetDataRaw,
  IWsAllDexsClearinghouseState,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

import {
  perpsAbstractionModeAtom,
  perpsAccountLoadingInfoAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountRefreshHookAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetAvailableToTradeAtom,
  perpsActiveAssetDataAtom,
  perpsComputedAccountValueAtom,
  perpsLiquidationRiskInputsAtom,
  perpsUnifoldActiveRecipientAtom,
} from '../../states/jotai/atoms/perps';
import {
  spotActiveOpenOrdersAtom,
  spotBalancesAtom,
} from '../../states/jotai/atoms/spot';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import { invalidatePerpsLiquidationRiskInputs } from './liquidationRiskInputs';
import ServiceHyperliquid from './ServiceHyperliquid';
import ServiceHyperliquidCache from './ServiceHyperliquidCache';
import ServiceHyperliquidSubscription from './ServiceHyperliquidSubscription';

import type { ISubscriptionSpec } from './utils/SubscriptionConfig';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';

jest.mock('@nktkas/hyperliquid', () => ({
  HttpRequestError: class extends Error {},
  SubscriptionClient: jest.fn(),
  WebSocketTransport: jest.fn(),
}));
jest.mock('p-timeout', () => ({
  __esModule: true,
  default: (promise: Promise<unknown>) => promise,
}));

const USER = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as IHex;
const UNIFIED = EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT;
const PORTFOLIO = EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function spotState(available: string) {
  return {
    user: USER,
    spotState: {
      balances: [],
      tokenToAvailableAfterMaintenance: [[0, available]] as [number, string][],
    },
  };
}

const clearinghouseState = {
  user: USER,
  clearinghouseStates: [
    [
      '',
      {
        crossMarginSummary: { accountValue: '100' },
        crossMaintenanceMarginUsed: '10',
      },
    ],
  ],
} as IWsAllDexsClearinghouseState;

describe('Perps account selection and liquidation risk snapshots', () => {
  const previousScope = globalThis.$onekeyIsInBackground;
  let service: ServiceHyperliquid;
  let subscription: ServiceHyperliquidSubscription;
  let backgroundApi: IBackgroundApi;
  const disposeExchange = jest.fn();

  beforeAll(() => {
    globalJotaiStorageReadyHandler.resolveReady(true);
    const g = globalThis as { WebSocket?: unknown };
    if (typeof g.WebSocket === 'undefined') {
      g.WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };
    }
  });

  beforeEach(async () => {
    globalThis.$onekeyIsInBackground = true;
    backgroundApi = {
      serviceHyperliquidExchange: { dispose: disposeExchange.mockClear() },
      simpleDb: {
        perp: {
          getPerpData: jest.fn().mockResolvedValue({}),
          setUserAbstractionMode: jest.fn().mockResolvedValue(undefined),
          clearUserAbstractionMode: jest.fn().mockResolvedValue(undefined),
          getUserAbstractionMode: jest.fn().mockResolvedValue(PORTFOLIO),
        },
      },
      serviceHyperliquidCache: {
        writePerpsAccountDisplaySnapshot: jest
          .fn()
          .mockResolvedValue(undefined),
        writePerpsAccountDisplaySummary: jest.fn().mockResolvedValue(undefined),
        writePerpsAccountDisplaySpotBalances: jest
          .fn()
          .mockResolvedValue(undefined),
      },
    } as unknown as IBackgroundApi;
    service = new ServiceHyperliquid({ backgroundApi });
    backgroundApi.serviceHyperliquid = service;
    subscription = new ServiceHyperliquidSubscription({ backgroundApi });
    // Pricing and persistence are unrelated to the eligibility of live risk inputs.
    jest
      .spyOn(
        service as unknown as { _ensureSpotMappings: () => Promise<void> },
        '_ensureSpotMappings',
      )
      .mockResolvedValue(undefined);
    await perpsActiveAccountAtom.set({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      indexedAccountId: 'hd-1--0',
      deriveType: 'default',
      accountAddress: USER,
    });
    await perpsAbstractionModeAtom.set({
      accountAddress: USER,
      mode: UNIFIED,
      source: 'live',
    });
    await invalidatePerpsLiquidationRiskInputs();
    await service.updateSpotBalances(spotState('100'));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    globalThis.$onekeyIsInBackground = previousScope;
    const internals = subscription as unknown as {
      _clearOfflineGrace: () => void;
    };
    internals._clearOfflineGrace();
  });

  function closeSocket() {
    subscription.socketCloseHandler({
      target: { readyState: 3 },
    } as unknown as WebSocketEventMap['close']);
  }

  const markets: [string, string][] = [
    ['', '100'],
    ['xyz', '20'],
  ];

  async function receiveMarkets(entries: [string, string][] = markets) {
    await service.updateActiveAccountSummaryFromClearinghouseState({
      user: USER,
      clearinghouseStates: entries.map(([dex, withdrawable]) => [
        dex,
        { withdrawable, marginSummary: { accountValue: withdrawable } },
      ]),
    } as IWsAllDexsClearinghouseState);
    return perpsComputedAccountValueAtom.get();
  }

  it('keeps known USDC available for withdrawal while another DEX is unidentified', async () => {
    await perpsAbstractionModeAtom.set({
      accountAddress: USER,
      mode: EHyperLiquidAbstractionMode.DISABLED,
      source: 'live',
    });
    await expect(receiveMarkets()).resolves.toMatchObject({
      withdrawable: '120',
      availableUsdc: undefined,
      partialUsdcWithdrawable: '100',
    });
    const metadata = (
      service as unknown as { collateralTokensByDex: Map<string, number> }
    ).collateralTokensByDex;
    metadata.set('xyz', 1);
    expect((await receiveMarkets()).availableUsdc).toBe('100');
    metadata.set('xyz', 0);
    expect((await receiveMarkets()).availableUsdc).toBe('120');
    const partial = await receiveMarkets([
      ...markets,
      ['xyz', '20'],
      ['other', '35'],
    ]);
    expect(partial.partialUsdcWithdrawable).toBe('100');
    await perpsAbstractionModeAtom.set({
      accountAddress: USER,
      mode: EHyperLiquidAbstractionMode.DISABLED,
      source: 'cache',
    });
    expect(
      (await perpsComputedAccountValueAtom.get()).mainDexWithdrawable,
    ).toBe('100');
    expect(
      (await perpsComputedAccountValueAtom.get()).partialUsdcWithdrawable,
    ).toBeUndefined();
    await perpsAbstractionModeAtom.set({
      accountAddress: USER,
      mode: EHyperLiquidAbstractionMode.DEX_ABSTRACTION,
      source: 'live',
    });
    expect(
      (await perpsComputedAccountValueAtom.get()).partialUsdcWithdrawable,
    ).toBe('120');
    const missingMain = await receiveMarkets([
      ['xyz', '20'],
      ['other', '35'],
    ]);
    expect(missingMain.partialUsdcWithdrawable).toBeUndefined();
    expect(missingMain.availableUsdc).toBeUndefined();
  });

  it('keeps the main DEX separate from the account total as collateral metadata arrives', async () => {
    await perpsAbstractionModeAtom.set({
      accountAddress: USER,
      mode: EHyperLiquidAbstractionMode.DISABLED,
      source: 'live',
    });
    const metadata = (
      service as unknown as { collateralTokensByDex: Map<string, number> }
    ).collateralTokensByDex;
    expect((await receiveMarkets()).mainDexWithdrawable).toBe('100');
    metadata.set('xyz', 0);
    const partial = await receiveMarkets([
      ['', '0'],
      ['xyz', '20'],
      ['other', '3'],
    ]);
    expect(partial.availableUsdc).toBeUndefined();
    expect(partial.partialUsdcWithdrawable).toBe('0');
    const complete = await receiveMarkets([
      ['', '0'],
      ['xyz', '20'],
    ]);
    expect(complete.availableUsdc).toBe('20');
    expect(complete.mainDexWithdrawable).toBe('0');
    expect(complete.partialUsdcWithdrawable).toBeUndefined();
    const missingMain = await receiveMarkets([['xyz', '20']]);
    expect(missingMain.mainDexWithdrawable).toBeUndefined();
  });

  it.each([UNIFIED, PORTFOLIO])(
    'uses only spot USDC in %s with an unidentified DEX',
    async (mode) => {
      await perpsAbstractionModeAtom.set({
        accountAddress: USER,
        mode,
        source: 'live',
      });
      await service.updateSpotBalances({
        user: USER,
        spotState: {
          balances: [
            { coin: 'USDC', token: 0, total: '7', hold: '1', entryNtl: '0' },
          ],
        },
      });
      const value = await receiveMarkets();
      expect(value.availableUsdc).toBe('6');
      expect(value.partialUsdcWithdrawable).toBeUndefined();
    },
  );

  it('drops pre-disconnect collateral and does not recover it from a clearinghouse-only frame', async () => {
    closeSocket();
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    await service.updateActiveAccountSummaryFromClearinghouseState(
      clearinghouseState,
    );
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toBeUndefined();
    await service.updateSpotBalances(spotState('20'));
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toEqual({ 0: '20' });
  });

  it('invalidates on explicit transport teardown even without a close event', async () => {
    await (
      subscription as unknown as { _closeClient: () => Promise<void> }
    )._closeClient();
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
  });

  it.each(['spot', 'clearinghouse'] as const)(
    'rejects an in-flight %s frame after reconnect invalidation',
    async (kind) => {
      const account = await perpsActiveAccountAtom.get();
      const pending = deferred<typeof account>();
      jest
        .spyOn(perpsActiveAccountAtom, 'get')
        .mockReturnValueOnce(pending.promise);
      const oldUpdate =
        kind === 'spot'
          ? service.updateSpotBalances(spotState('999'))
          : service.updateActiveAccountSummaryFromClearinghouseState(
              clearinghouseState,
            );
      closeSocket();
      await service.updateSpotBalances(spotState('20'));
      pending.resolve(account);
      await oldUpdate;
      const risk = await perpsLiquidationRiskInputsAtom.get();
      expect(risk?.tokenToAvailableAfterMaintenance).toEqual({ 0: '20' });
      expect(risk?.crossMarginByDex).toBeUndefined();
    },
  );

  const hd = {
    accountId: null,
    walletId: 'hd-1',
    indexedAccountId: 'hd-1--0',
    deriveType: 'default',
  } as const;

  function mockSelection() {
    const lookup = jest
      .fn()
      .mockResolvedValue({ id: 'hd-1--eth', address: USER });
    Object.assign(backgroundApi, {
      serviceAccountProfile: { _getRequestWalletType: async () => 'software' },
      serviceAccount: {
        isBtcOnlyFirmwareByWalletId: async () => false,
        getNetworkAccount: lookup,
        saveAccountAddresses: jest.fn(),
      },
    });
    Object.assign(backgroundApi.serviceHyperliquidCache, {
      hydratePerpsAccountDisplayCache: jest.fn(),
    });
    return lookup;
  }

  it('shares Home and Perps HD lookups until an explicit refresh, without another loading frame', async () => {
    const lookup = mockSelection();
    const select = () => service.changeActivePerpsAccount(hd);
    const [home, perps] = await Promise.all([select(), select()]);
    expect(home?.accountAddress).toBe(USER);
    expect(perps).toEqual(home);
    expect((await perpsAccountLoadingInfoAtom.get()).selectAccountLoading).toBe(
      false,
    );
    const changes = jest.fn();
    const unsubscribe = perpsAccountLoadingInfoAtom.sub(changes);
    const stopRecipient = perpsUnifoldActiveRecipientAtom.sub(changes);
    try {
      await service.changeActivePerpsAccount({
        ...hd,
        accountId: 'hd-1--other-chain',
      });
      expect(lookup).toHaveBeenCalledTimes(1);
      await perpsActiveAccountRefreshHookAtom.set(({ refreshHook }) => ({
        refreshHook: refreshHook + 1,
      }));
      await select();
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(changes).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      stopRecipient();
    }
  });

  it('only reuses the currently published HD binding', async () => {
    const lookup = mockSelection();
    await service.changeActivePerpsAccount(hd);
    await perpsActiveAccountAtom.set((prev) => ({
      ...prev,
      accountAddress: null,
      accountId: null,
    }));
    await service.changeActivePerpsAccount(hd);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect((await perpsActiveAccountAtom.get()).accountAddress).toBe(USER);
  });

  it('shares concurrent hardware lookups but checks firmware again on the next selection', async () => {
    const lookup = mockSelection().mockResolvedValue({
      id: 'hw-1--eth',
      address: USER,
    });
    const select = () =>
      service.changeActivePerpsAccount({
        ...hd,
        walletId: 'hw-1',
        indexedAccountId: 'hw-1--0',
      });
    const [home, perps] = await Promise.all([select(), select()]);
    expect(home?.accountAddress).toBe(USER);
    expect(perps).toEqual(home);
    expect(lookup).toHaveBeenCalledTimes(1);
    jest
      .spyOn(backgroundApi.serviceAccount, 'isBtcOnlyFirmwareByWalletId')
      .mockResolvedValue(true);
    expect((await select())?.accountAddress).toBeNull();
  });

  it('resumes live data for the old account if saving the recipient fails and allows a retry', async () => {
    const next = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    mockSelection().mockResolvedValue({ id: 'hd-1--eth-1', address: next });
    const cache = new ServiceHyperliquidCache({ backgroundApi });
    backgroundApi.serviceHyperliquidCache.hydratePerpsAccountDisplayCache =
      cache.hydratePerpsAccountDisplayCache.bind(cache);
    backgroundApi.simpleDb.perp.getPerpsAccountDisplayCache = jest
      .fn()
      .mockResolvedValue({
        spotBalances: {
          updatedAt: Date.now(),
          data: {
            accountAddress: next,
            usesSpotMarks: true,
            balances: [],
            spotTotalUsd: '99',
          },
        },
      });
    const select = () =>
      service.changeActivePerpsAccount({ ...hd, indexedAccountId: 'hd-1--1' });
    jest
      .spyOn(perpsUnifoldActiveRecipientAtom, 'set')
      .mockRejectedValueOnce(new Error('write failed'));
    await expect(select()).rejects.toThrow('write failed');
    expect((await perpsActiveAccountAtom.get()).accountAddress).toBe(USER);
    expect((await perpsAccountLoadingInfoAtom.get()).selectAccountLoading).toBe(
      false,
    );
    await receiveModeChange();
    await service.updateSpotBalances({
      user: USER,
      spotState: {
        balances: [
          { coin: 'USDC', token: 0, total: '42', hold: '2', entryNtl: '0' },
        ],
      },
    });
    await service.updateActiveAssetData({
      user: USER,
      coin: (await perpsActiveAssetAtom.get()).coin,
      availableToTrade: ['12', '15'],
    } as IPerpsActiveAssetDataRaw);
    expect({
      ...(await perpsComputedAccountValueAtom.get()),
      availableToTrade: await perpsActiveAssetAvailableToTradeAtom.get(),
    }).toMatchObject({
      accountValue: '42',
      availableUsdc: '40',
      availableToTrade: ['12', '15'],
    });
    expect((await select())?.accountAddress).toBe(next);
  });

  it('retries unavailable accounts and ignores late results after switching back', async () => {
    const lookup = mockSelection().mockResolvedValueOnce({});
    const select = () => service.changeActivePerpsAccount(hd);
    expect((await select())?.accountAddress).toBeNull();
    expect((await select())?.accountAddress).toBe(USER);
    const started = deferred<void>();
    const late = deferred<void>();
    lookup.mockImplementationOnce(() => {
      started.resolve();
      return late.promise;
    });
    const other = service.changeActivePerpsAccount({
      ...hd,
      indexedAccountId: 'hd-1--1',
    });
    await started.promise;
    expect((await perpsAccountLoadingInfoAtom.get()).selectAccountLoading).toBe(
      true,
    );
    expect((await select())?.accountAddress).toBe(USER);
    late.resolve();
    expect(await other).toBeUndefined();
    expect((await perpsAccountLoadingInfoAtom.get()).selectAccountLoading).toBe(
      false,
    );
    expect((await perpsActiveAccountAtom.get()).accountAddress).toBe(USER);
  });

  it.each(['hydration', 'recipient write'])(
    'restores A when switching back before B is published, after %s',
    async (stage) => {
      const next = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
      mockSelection().mockResolvedValueOnce({
        id: 'hd-1--eth-1',
        address: next,
      });
      const cache = new ServiceHyperliquidCache({ backgroundApi });
      backgroundApi.serviceHyperliquidCache.hydratePerpsAccountDisplayCache =
        cache.hydratePerpsAccountDisplayCache.bind(cache);
      const entered = deferred<void>();
      const resume = deferred<void>();
      const pause = () => {
        entered.resolve();
        return resume.promise;
      };
      const getCache = jest.fn();
      backgroundApi.simpleDb.perp.getPerpsAccountDisplayCache = getCache;
      if (stage === 'hydration') getCache.mockImplementationOnce(pause);
      else disposeExchange.mockImplementationOnce(pause);

      const selectingB = service.changeActivePerpsAccount({
        ...hd,
        indexedAccountId: 'hd-1--1',
      });
      await entered.promise;
      // A is still published, but its websocket must not overwrite B's cache.
      jest
        .spyOn(service, 'updateSpotDustingOptOutStatus')
        .mockResolvedValue(undefined);
      await receiveModeChange();
      expect((await perpsAbstractionModeAtom.get())?.accountAddress).toBe(next);
      await service.changeActivePerpsAccount(hd);
      resume.resolve();
      expect(await selectingB).toBeUndefined();
      expect((await perpsUnifoldActiveRecipientAtom.get()).accountAddress).toBe(
        USER,
      );
      expect((await perpsAbstractionModeAtom.get())?.accountAddress).toBe(USER);
    },
  );

  function mockExternalSelection() {
    const id = 'external--60--injected--wallet';
    const lookup = mockSelection().mockResolvedValueOnce({ id, address: USER });
    const select = () =>
      service.changeActivePerpsAccount({
        ...hd,
        walletId: 'external',
        accountId: id,
        indexedAccountId: null,
      });
    return { id, lookup, select };
  }

  it('applies a WEB_DATA3 mode change during an external wallet lookup that keeps the same address', async () => {
    const { id, lookup, select } = mockExternalSelection();
    await select();
    lookup.mockImplementationOnce(async () => {
      await receiveModeChange();
      return { id, address: USER };
    });
    await select();
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    await service.updateSpotBalances(spotState('20'));
    expect(await perpsLiquidationRiskInputsAtom.get()).toMatchObject({
      abstractionMode: PORTFOLIO,
      tokenToAvailableAfterMaintenance: { 0: '20' },
    });
  });

  it('re-resolves an external wallet with the same ID and retires old asset and spot data', async () => {
    const { id, lookup, select } = mockExternalSelection();
    await select();
    await spotActiveOpenOrdersAtom.set({
      accountAddress: USER,
      openOrders: [],
    });
    const { coin } = await perpsActiveAssetAtom.get();
    const frame = { coin, user: USER } as IPerpsActiveAssetDataRaw;
    await service.updateActiveAssetData(frame);
    expect((await perpsActiveAssetDataAtom.get())?.accountAddress).toBe(USER);
    const next = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    lookup.mockImplementationOnce(async () => {
      expect(
        (await perpsAccountLoadingInfoAtom.get()).selectAccountLoading,
      ).toBe(true);
      return { id, address: next };
    });
    disposeExchange.mockImplementationOnce(() =>
      service.updateSpotBalances(spotState('999')),
    );
    const [superseded, current] = await Promise.all([select(), select()]);
    expect(superseded).toBeUndefined();
    expect(current?.accountAddress).toBe(next);
    expect((await spotBalancesAtom.get()).isLoaded).toBe(false);
    await service.updateActiveAssetData(frame);
    expect(await perpsActiveAssetDataAtom.get()).toBeUndefined();
    expect(
      (await spotActiveOpenOrdersAtom.get()).accountAddress,
    ).toBeUndefined();
  });

  it('keeps a same-account refresh but ends signing on a watch copy or an unavailable account', async () => {
    const { accountId } = await perpsActiveAccountAtom.get();
    mockSelection().mockImplementation(
      ({ accountId: id }: { accountId: string }) => ({ id, address: USER }),
    );
    const select = (id: string | null) =>
      service.changeActivePerpsAccount({
        accountId: id,
        walletId: null,
        indexedAccountId: null,
        deriveType: 'default',
      });
    await select(accountId);
    expect(disposeExchange).not.toHaveBeenCalled();
    await perpsAccountLoadingInfoAtom.set((prev) => ({
      ...prev,
      enableTradingLoading: true,
      enableTradingStatusPending: true,
    }));
    await select(`watching--60--${USER}`);
    expect(disposeExchange).toHaveBeenCalledTimes(1);
    expect(await perpsAccountLoadingInfoAtom.get()).toMatchObject({
      enableTradingLoading: false,
      enableTradingStatusPending: false,
    });
    await select(accountId);
    await select(null);
    expect(disposeExchange).toHaveBeenCalledTimes(3);
    await select(accountId);
    expect(disposeExchange).toHaveBeenCalledTimes(4);
  });

  it.each([false, true])(
    'retains the newly selected balance when older frames finish (return to A: %s)',
    async (returnToA) => {
      const oldAccount = await perpsActiveAccountAtom.get();
      const oldRead = deferred<typeof oldAccount>();
      jest
        .spyOn(perpsActiveAccountAtom, 'get')
        .mockReturnValueOnce(oldRead.promise)
        .mockReturnValueOnce(oldRead.promise);
      const receive = (address: IHex, spot: string, perp: string) =>
        Promise.all([
          service.updateSpotBalances({
            user: address,
            spotState: {
              balances: [
                {
                  coin: 'USDC',
                  token: 0,
                  total: spot,
                  hold: '0',
                  entryNtl: '0',
                },
              ],
            },
          }),
          service.updateActiveAccountSummaryFromClearinghouseState({
            user: address,
            clearinghouseStates: [
              [
                '',
                { marginSummary: { accountValue: perp }, withdrawable: '88' },
              ],
            ],
          } as IWsAllDexsClearinghouseState),
        ]);
      const old = receive(USER, '1', '2');
      Object.assign(backgroundApi, {
        serviceAccountProfile: {
          _getRequestWalletType: async () => 'software',
        },
        serviceAccount: {
          isBtcOnlyFirmwareByWalletId: async () => false,
          getNetworkAccount: async ({ accountId }: { accountId: string }) => ({
            id: accountId,
            address: accountId,
          }),
          saveAccountAddresses: jest.fn(),
        },
      });
      Object.assign(backgroundApi.serviceHyperliquidCache, {
        hydratePerpsAccountDisplayCache: jest.fn(),
      });
      const other: IHex = '0xbbb';
      for (const address of returnToA ? [other, USER] : [other]) {
        await service.changeActivePerpsAccount({
          accountId: address,
          walletId: null,
          indexedAccountId: null,
          deriveType: 'default',
        });
      }
      expect(disposeExchange).toHaveBeenCalledTimes(returnToA ? 2 : 1);
      const finalAddress = returnToA ? USER : other;
      await perpsAbstractionModeAtom.set({
        accountAddress: finalAddress,
        mode: EHyperLiquidAbstractionMode.DISABLED,
        source: 'live',
      });
      await receive(finalAddress, '12', '100');
      const ready = { accountValue: '112', availableUsdc: '88' };
      await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject(
        ready,
      );
      oldRead.resolve(oldAccount);
      await old;
      await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject(
        ready,
      );
    },
  );

  it('clears on a confirmed mode switch before publishing that mode and rejects a pending old-mode frame', async () => {
    const account = await perpsActiveAccountAtom.get();
    const pending = deferred<typeof account>();
    jest
      .spyOn(perpsActiveAccountAtom, 'get')
      .mockReturnValueOnce(pending.promise);
    const oldUpdate = service.updateSpotBalances(spotState('999'));
    jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockResolvedValue(PORTFOLIO);
    Object.assign(service.fetchUserAbstractionRawWithCache, {
      delete: jest.fn(),
    });
    await service.refreshUserAbstractionMode(USER, 'portfolioMargin');
    expect((await perpsAbstractionModeAtom.get())?.mode).toBe(PORTFOLIO);
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    pending.resolve(account);
    await oldUpdate;
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    await service.updateSpotBalances(spotState('20'));
    expect(await perpsLiquidationRiskInputsAtom.get()).toMatchObject({
      abstractionMode: PORTFOLIO,
      tokenToAvailableAfterMaintenance: { 0: '20' },
    });
  });

  it('invalidates a mode change discovered by live fetch', async () => {
    jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockResolvedValue(PORTFOLIO);
    await service.fetchUserAbstraction(USER);
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
  });

  it.each([UNIFIED, PORTFOLIO])(
    'invalidates cached mode %s, including same-mode downgrade, until a new live frame arrives',
    async (cachedMode) => {
      jest
        .spyOn(backgroundApi.simpleDb.perp, 'getUserAbstractionMode')
        .mockResolvedValue(cachedMode);
      const fetchMode = jest
        .spyOn(service, 'fetchUserAbstractionRawWithCache')
        .mockRejectedValue(new Error('offline'));
      await service.fetchUserAbstraction(USER);
      await service.updateSpotBalances(spotState('999'));
      expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
      fetchMode.mockResolvedValue(cachedMode);
      await service.fetchUserAbstraction(USER);
      expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
      await service.updateSpotBalances(spotState('20'));
      expect(
        (await perpsLiquidationRiskInputsAtom.get())
          ?.tokenToAvailableAfterMaintenance,
      ).toEqual({ 0: '20' });
    },
  );

  it('logs only the fallback and error class when a mode lookup fails', async () => {
    const log = jest.spyOn(defaultLogger.app.error, 'log').mockImplementation();
    const lookup = jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockRejectedValueOnce(new TypeError(`offline for ${USER}`))
      .mockResolvedValueOnce(UNIFIED);
    await expect(service.fetchUserAbstraction(USER)).resolves.toBeUndefined();
    expect(log.mock.calls).toEqual([
      ['Perps account mode lookup failed (TypeError), fallback=cache'],
    ]);
    await expect(service.fetchUserAbstraction(USER)).resolves.toBe(UNIFIED);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('retains risk on same-mode refreshes, including cache to live source changes', async () => {
    await perpsAbstractionModeAtom.set({
      accountAddress: USER,
      mode: UNIFIED,
      source: 'cache',
    });
    jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockResolvedValue(UNIFIED);
    await service.fetchUserAbstraction(USER);
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toEqual({ 0: '100' });
  });

  it('clears risk when the live mode becomes unknown', async () => {
    jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockResolvedValue(undefined);
    await service.fetchUserAbstraction(USER);
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
  });

  function receiveModeChange() {
    const internals = subscription as unknown as {
      _handleSubscriptionData: (
        type: ESubscriptionType,
        event: CustomEvent,
      ) => Promise<void>;
    };
    return internals._handleSubscriptionData(ESubscriptionType.WEB_DATA3, {
      detail: { userState: { user: USER, abstraction: PORTFOLIO } },
    } as CustomEvent);
  }

  it.each(['fetch', 'WEB_DATA3'])(
    'ignores a late %s mode update after switching accounts',
    async (source) => {
      const entered = deferred<void>();
      const resume = deferred<void>();
      const pause = () => {
        entered.resolve();
        return resume.promise;
      };
      const next = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
      mockSelection().mockResolvedValue({ id: 'hd-1--eth-1', address: next });
      if (source === 'fetch') {
        jest
          .spyOn(service, 'fetchUserAbstractionRawWithCache')
          .mockResolvedValue(PORTFOLIO);
        Object.assign(service.fetchUserAbstractionRawWithCache, {
          clear: jest.fn(),
        });
        jest
          .spyOn(backgroundApi.simpleDb.perp, 'setUserAbstractionMode')
          .mockImplementationOnce(pause);
      } else {
        jest
          .spyOn(service, 'updateSpotDustingOptOutStatus')
          .mockImplementationOnce(pause);
      }
      const old =
        source === 'fetch'
          ? service.fetchUserAbstraction(USER)
          : receiveModeChange();
      await entered.promise;
      await service.changeActivePerpsAccount({
        ...hd,
        indexedAccountId: 'hd-1--1',
      });
      await perpsAbstractionModeAtom.set({
        accountAddress: next,
        mode: UNIFIED,
        source: 'live',
      });
      await service.updateSpotBalances({ ...spotState('20'), user: next });
      resume.resolve();
      await old;
      expect([
        (await perpsAbstractionModeAtom.get())?.accountAddress,
        (await perpsLiquidationRiskInputsAtom.get())?.accountAddress,
      ]).toEqual([next, next]);
    },
  );

  it('invalidates a mode change received through WEB_DATA3', async () => {
    jest
      .spyOn(service, 'updateSpotDustingOptOutStatus')
      .mockResolvedValue(undefined);
    await receiveModeChange();
    expect((await perpsAbstractionModeAtom.get())?.mode).toBe(PORTFOLIO);
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
  });

  it('recovers from account frames arriving before the live mode on the next periodic frame', async () => {
    await invalidatePerpsLiquidationRiskInputs();
    await perpsAbstractionModeAtom.set(undefined);
    await service.updateSpotBalances(spotState('100'));
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockResolvedValue(UNIFIED);
    await service.fetchUserAbstraction(USER);
    await service.updateSpotBalances(spotState('100'));
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toEqual({ 0: '100' });
  });

  it.each(['mode change', 'cache fallback'] as const)(
    'rejects frames arriving while publishing a %s',
    async (transition) => {
      const publishMode = deferred<void>();
      const writeStarted = deferred<void>();
      const originalSet = perpsAbstractionModeAtom.set.bind(
        perpsAbstractionModeAtom,
      );
      jest
        .spyOn(perpsAbstractionModeAtom, 'set')
        .mockImplementationOnce(async (value) => {
          writeStarted.resolve();
          await publishMode.promise;
          return originalSet(value);
        });
      const fetchMode = jest.spyOn(service, 'fetchUserAbstractionRawWithCache');
      if (transition === 'cache fallback') {
        jest
          .spyOn(backgroundApi.simpleDb.perp, 'getUserAbstractionMode')
          .mockResolvedValue(UNIFIED);
        fetchMode.mockRejectedValue(new Error('offline'));
      } else {
        fetchMode.mockResolvedValue(PORTFOLIO);
      }
      const refresh = service.fetchUserAbstraction(USER);
      await writeStarted.promise;
      await service.updateSpotBalances(spotState('999'));
      expect(
        (await perpsLiquidationRiskInputsAtom.get())?.abstractionMode,
      ).toBe(UNIFIED);
      publishMode.resolve();
      await refresh;
      if (transition === 'cache fallback') {
        expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
        fetchMode.mockResolvedValue(UNIFIED);
        await service.fetchUserAbstraction(USER);
      }
      await service.updateActiveAccountSummaryFromClearinghouseState(
        clearinghouseState,
      );
      const risk = await perpsLiquidationRiskInputsAtom.get();
      expect(risk?.abstractionMode).toBe(
        transition === 'mode change' ? PORTFOLIO : UNIFIED,
      );
      expect(risk?.tokenToAvailableAfterMaintenance).toBeUndefined();
    },
  );

  it('drops collateral when a silent open socket is declared offline', async () => {
    (
      subscription as unknown as { _markNetworkStatusOffline: () => void }
    )._markNetworkStatusOffline();
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    await service.updateSpotBalances(spotState('20'));
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toEqual({ 0: '20' });
  });

  it('invalidates risk when pausing subscriptions without closing the socket', async () => {
    await subscription.pauseSubscriptions();
    expect(subscription.subscriptionsHandlerDisabled).toBe(true);
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
  });

  function prepareOpenSocketRefresh(healthy: boolean) {
    const internals = subscription as unknown as {
      getWebSocketClient: () => Promise<unknown>;
      buildRequiredSubscriptionsMap: () => Promise<undefined>;
      _hasHealthyOpenSocketDataFlow: () => boolean;
      _destroySubscription: () => Promise<boolean>;
      allSubSpecsMap: Record<string, ISubscriptionSpec<ESubscriptionType>>;
    };
    jest
      .spyOn(internals, 'getWebSocketClient')
      .mockResolvedValue({ transport: { socket: { readyState: 1 } } });
    jest
      .spyOn(internals, 'buildRequiredSubscriptionsMap')
      .mockResolvedValue(undefined);
    jest
      .spyOn(internals, '_hasHealthyOpenSocketDataFlow')
      .mockReturnValue(healthy);
    const updateSubscriptions = jest
      .spyOn(subscription, 'updateSubscriptions')
      .mockResolvedValue(undefined);
    jest
      .spyOn(service, 'updatePerpsConfigByServerSilently')
      .mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    return { internals, updateSubscriptions };
  }

  it('invalidates frames received during an open-socket refresh before rebuilding the feed', async () => {
    const unsubscribing = deferred<void>();
    const unsubscribed = deferred<boolean>();
    const { internals } = prepareOpenSocketRefresh(false);
    internals.allSubSpecsMap = {
      spot: {
        type: ESubscriptionType.SPOT_STATE,
        key: 'spot',
        priority: 1,
        params: { user: USER },
      },
    };
    jest
      .spyOn(internals, '_destroySubscription')
      .mockImplementation(async () => {
        unsubscribing.resolve();
        return unsubscribed.promise;
      });
    const refresh = subscription.refreshAllPerpsData();
    await unsubscribing.promise;
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    await service.updateSpotBalances(spotState('999'));
    const account = await perpsActiveAccountAtom.get();
    const pending = deferred<typeof account>();
    jest
      .spyOn(perpsActiveAccountAtom, 'get')
      .mockReturnValueOnce(pending.promise);
    const oldUpdate = service.updateSpotBalances(spotState('888'));
    unsubscribed.resolve(true);
    await refresh;
    pending.resolve(account);
    await oldUpdate;
    expect(await perpsLiquidationRiskInputsAtom.get()).toBeUndefined();
    await service.updateSpotBalances(spotState('20'));
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toEqual({ 0: '20' });
  });

  it('keeps valid collateral when a healthy open socket refresh does not rebuild', async () => {
    const { updateSubscriptions } = prepareOpenSocketRefresh(true);
    expect(await subscription.refreshAllPerpsData()).toBe(false);
    expect(updateSubscriptions).not.toHaveBeenCalled();
    expect(
      (await perpsLiquidationRiskInputsAtom.get())
        ?.tokenToAvailableAfterMaintenance,
    ).toEqual({ 0: '100' });
  });

  it('does not publish an older spot frame that was superseded while it read the previous balances', async () => {
    const withBalance = (total: string) => ({
      user: USER,
      spotState: {
        balances: [{ coin: 'USDC', token: 0, total, hold: '0', entryNtl: '0' }],
        tokenToAvailableAfterMaintenance: [[0, total]] as [number, string][],
      },
    });
    const read = deferred<void>();
    const realGet = spotBalancesAtom.get.bind(spotBalancesAtom);
    jest.spyOn(spotBalancesAtom, 'get').mockImplementationOnce(async () => {
      await read.promise;
      return realGet();
    });

    const older = service.updateSpotBalances(withBalance('1'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await service.updateSpotBalances(withBalance('2'));
    read.resolve();
    await older;

    expect(
      (await spotBalancesAtom.get()).balances.map((balance) => balance.total),
    ).toEqual(['2']);
  });
});
