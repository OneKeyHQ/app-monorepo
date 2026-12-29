/* cspell:ignore HWAVE */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import type { IWsSpotStateWithAvailability } from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

import {
  type ISimpleDbPerpData,
  SimpleDbEntityPerp,
} from '../../dbs/simple/entity/SimpleDbEntityPerp';
import {
  perpsAbstractionModeAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsComputedAccountValueAtom,
  perpsSpotBalancesAtom,
  spotAssetCtxsMapAtom,
} from '../../states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import { hyperLiquidApiClients } from './hyperLiquidApiClients';
import ServiceHyperliquid from './ServiceHyperliquid';
import ServiceHyperliquidSubscription from './ServiceHyperliquidSubscription';
import { generateSubscriptionKey } from './utils/SubscriptionConfig';

jest.mock('p-timeout', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock('./hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: {
    infoClient: {
      spotMetaAndAssetCtxs: jest.fn(),
      outcomeMeta: jest.fn(),
      clearinghouseState: jest.fn(),
      spotClearinghouseState: jest.fn(),
    },
  },
}));
jest.mock('../../states/jotai/atoms', () => {
  const actual = jest.requireActual<typeof import('../../states/jotai/atoms')>(
    '../../states/jotai/atoms',
  );
  return {
    ...actual,
    spotAssetCtxsMapAtom: { set: jest.fn(async () => undefined) },
  };
});

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  toastIfError: () => (_target: unknown, _key: string, descriptor: unknown) =>
    descriptor,
}));

it('shares in-flight spot metadata requests and allows a fresh request after settlement', async () => {
  const request = jest.spyOn(
    hyperLiquidApiClients.infoClient,
    'spotMetaAndAssetCtxs',
  );
  const failure = new Error('Spot metadata unavailable');
  request
    .mockRejectedValueOnce(failure)
    .mockResolvedValue([{ tokens: [], universe: [] }, []]);
  const setSpotMeta = jest.fn();
  const service = new ServiceHyperliquid({
    backgroundApi: {
      simpleDb: { perp: { setSpotMeta, getPerpData: async () => ({}) } },
    },
  });
  jest.spyOn(service, 'refreshSpotExternalMarketCaps').mockResolvedValue({});

  const refreshTwice = () =>
    Promise.all([service.refreshSpotMeta(), service.refreshSpotMeta()]);
  await expect(refreshTwice()).rejects.toThrow(failure);
  expect(request).toHaveBeenCalledTimes(1);
  await refreshTwice();
  expect(request).toHaveBeenCalledTimes(2);
  expect(setSpotMeta).toHaveBeenCalledTimes(1);
  await service.refreshSpotMeta();
  expect(request).toHaveBeenCalledTimes(3);
});

it('reads the published spot directory even while persistence is pending', async () => {
  const writing = Promise.withResolvers<void>();
  const stored = Promise.withResolvers<void>();
  const service = new ServiceHyperliquid({
    backgroundApi: {
      simpleDb: {
        perp: {
          getPerpData: async () => ({}),
          getSpotMeta: async () => ({
            tokens: [],
            universes: [{ name: '@1' }],
          }),
          setSpotMeta: async () => {
            writing.resolve();
            await stored.promise;
          },
        },
      },
    },
  });
  jest.spyOn(service, 'refreshSpotExternalMarketCaps').mockResolvedValue({});
  jest
    .spyOn(hyperLiquidApiClients.infoClient, 'spotMetaAndAssetCtxs')
    .mockResolvedValueOnce([
      {
        tokens: [
          { index: 0, name: 'USDC' },
          { index: 2, name: 'KRAK', szDecimals: 2 },
        ],
        universe: [{ name: '@2', index: 2, tokens: [2, 0] }],
      },
      [],
    ] as never);
  const refreshing = service.refreshSpotMeta();
  await writing.promise;
  const visible = await service.getSpotMeta();
  stored.resolve();
  await refreshing;
  expect(visible.universes).toMatchObject([{ name: '@2', baseName: 'KRAK' }]);
});

it('shares order leverage reads per account and contract and bounds display traffic across accounts', async () => {
  jest.useFakeTimers();
  try {
    const service = new ServiceHyperliquid({
      backgroundApi: { simpleDb: { perp: { getPerpData: async () => ({}) } } },
    });
    const request = jest
      .spyOn(service, 'getActiveAssetDataByCoin')
      .mockImplementation(async ({ user, coin }) => ({
        user,
        coin,
        leverage: { type: 'cross', value: 12 },
        maxTradeSzs: ['0', '0'],
        availableToTrade: ['0', '0'],
        markPx: '1',
      }));
    const lookup = (coin: string, user: `0x${string}` = '0xabc') =>
      service.getOrderDisplayLeverage({ user, coin });
    expect(await Promise.all([lookup('ETH'), lookup('ETH', '0xABC')])).toEqual([
      12, 12,
    ]);
    expect(request).toHaveBeenCalledTimes(1);
    await lookup('ETH', '0xdef');
    for (const coin of ['BTC', 'SOL', 'HYPE', 'xyz:ETH']) await lookup(coin);
    expect(await lookup('ETH')).toBe(12);
    expect(await lookup('xyz:GOLD')).toBeNull();
    expect(request).toHaveBeenCalledTimes(6);
    await jest.advanceTimersByTimeAsync(60_001);
    expect(await lookup('xyz:GOLD')).toBe(12);
    expect(request).toHaveBeenCalledTimes(7);
  } finally {
    jest.useRealTimers();
  }
});

// HWAVE context from OK-63600: mark 0.001 vs mid 0.001239.
const spotCtx = {
  coin: '@241',
  prevDayPx: '0.001355',
  dayNtlVlm: '345.92922158',
  markPx: '0.001',
  midPx: '0.001595',
  circulatingSupply: '999062061.4525643587',
  totalSupply: '999062061.4525643587',
  dayBaseVlm: '246978.51',
};
const spotCtxKey = generateSubscriptionKey(
  ESubscriptionType.SPOT_ASSET_CTXS,
  {},
);

describe('ServiceHyperliquid spot price source', () => {
  let service: ServiceHyperliquid;
  let subscriptions: ServiceHyperliquidSubscription;

  const setContextWanted = (wanted: boolean) => {
    if (wanted) {
      subscriptions.pendingSubSpecsMap[spotCtxKey] = {
        type: ESubscriptionType.SPOT_ASSET_CTXS,
        key: spotCtxKey,
        params: {},
        priority: 2,
      };
    } else {
      delete subscriptions.pendingSubSpecsMap[spotCtxKey];
    }
  };
  const receive = async (type: ESubscriptionType, detail: unknown) => {
    await (
      subscriptions as unknown as {
        _handleSubscriptionData: (
          type: ESubscriptionType,
          event: CustomEvent,
        ) => Promise<void>;
      }
    )._handleSubscriptionData(type, { detail } as CustomEvent);
    jest.advanceTimersByTime(1000);
  };
  const receiveMid = (price: string) =>
    receive(ESubscriptionType.ALL_MIDS, { mids: { '@241': price } });
  const expectPrice = (markPx: string) =>
    expect(spotAssetCtxsMapAtom.set).toHaveBeenLastCalledWith({
      '@241': expect.objectContaining({ markPx }),
    });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    service = new ServiceHyperliquid({
      backgroundApi: { simpleDb: { perp: { getPerpData: async () => ({}) } } },
    });
    subscriptions = new ServiceHyperliquidSubscription({
      backgroundApi: service.backgroundApi,
    });
    service.backgroundApi.serviceHyperliquid = service;
    jest.spyOn(service, 'recalculateSpotTotalUsd').mockResolvedValue(undefined);
    const internals = subscriptions as unknown as Record<string, () => void>;
    jest
      .spyOn(internals, '_updateNetworkLiveness')
      .mockImplementation(() => {});
    jest
      .spyOn(internals, '_emitHyperliquidDataUpdate')
      .mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('uses mids as the cold-start price until a context arrives', async () => {
    setContextWanted(true);
    await receiveMid('0.001239');
    expectPrice('0.001239');
    await receiveMid('0.00124');
    expectPrice('0.00124');
  });

  it('keeps context marks while the context subscription is wanted', async () => {
    setContextWanted(true);
    // REST hydration can land before the subscribe ACK.
    await service.updateSpotAssetCtxsMap([spotCtx]);
    await receiveMid('0.001239');
    expectPrice('0.001');

    await receive(ESubscriptionType.SPOT_ASSET_CTXS, [
      { ...spotCtx, markPx: '0.0011' },
    ]);
    await receiveMid('0.001239');
    expectPrice('0.0011');
  });

  it('drops missing valuation marks even if the trading row still has a price', async () => {
    await receive(ESubscriptionType.SPOT_ASSET_CTXS, [spotCtx]);
    expect(spotAssetCtxsMapAtom.set).toHaveBeenLastCalledWith({
      '@241': expect.objectContaining({ valuationMarkPx: spotCtx.markPx }),
    });
    await receive(ESubscriptionType.SPOT_ASSET_CTXS, []);
    await receiveMid('0.002');
    expect(spotAssetCtxsMapAtom.set).toHaveBeenLastCalledWith({
      '@241': expect.objectContaining({
        markPx: '0.002',
        valuationMarkPx: undefined,
      }),
    });
  });

  it('falls back to mids once the context subscription is no longer wanted', async () => {
    setContextWanted(true);
    await service.updateSpotAssetCtxsMap([spotCtx]);
    setContextWanted(false);
    await receiveMid('0.001239');
    expectPrice('0.001239');
    await receiveMid('0.00124');
    expectPrice('0.00124');

    // Resubscribing protects the next context mark again.
    setContextWanted(true);
    await service.updateSpotAssetCtxsMap([{ ...spotCtx, markPx: '0.0012' }]);
    await receiveMid('0.00125');
    expectPrice('0.0012');
  });
});

describe('ServiceHyperliquid recent spot contexts', () => {
  const maxAgeMs = 60_000;
  let service: ServiceHyperliquid;
  let setSpotMeta: jest.Mock;
  const request = () =>
    jest.spyOn(hyperLiquidApiClients.infoClient, 'spotMetaAndAssetCtxs');
  const volume = () =>
    service
      .getRecentSpotAssetCtxsMap({ maxAgeMs })
      .then((map) => map['@241']?.dayNtlVlm);
  const response = (dayNtlVlm: string) =>
    [{ tokens: [], universe: [] }, [{ ...spotCtx, dayNtlVlm }]] as never;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    setSpotMeta = jest.fn();
    service = new ServiceHyperliquid({
      backgroundApi: {
        simpleDb: {
          perp: { setSpotMeta, getPerpData: async () => ({}) },
        },
      },
    });
    jest.spyOn(service, 'refreshSpotExternalMarketCaps').mockResolvedValue({});
    jest.spyOn(service, 'recalculateSpotTotalUsd').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('fetches the contexts again once none came in within the max age', async () => {
    request().mockResolvedValue([
      { tokens: [], universe: [] },
      [{ ...spotCtx, dayNtlVlm: '1500' }],
    ] as never);
    // The snapshot the page opened with, then nothing streams them.
    await service.updateSpotAssetCtxsMap([spotCtx]);
    await expect(volume()).resolves.toBe(spotCtx.dayNtlVlm);
    expect(request()).not.toHaveBeenCalled();

    jest.advanceTimersByTime(maxAgeMs + 1);
    await expect(volume()).resolves.toBe('1500');
    expect(request()).toHaveBeenCalledTimes(1);
    // Fresh again, so no second fetch.
    await expect(volume()).resolves.toBe('1500');
    expect(request()).toHaveBeenCalledTimes(1);
  });

  it('keeps the cached contexts when the fetch fails or is slow', async () => {
    await service.updateSpotAssetCtxsMap([spotCtx]);
    jest.advanceTimersByTime(maxAgeMs + 1);

    request().mockRejectedValueOnce(new Error('Spot metadata unavailable'));
    await expect(volume()).resolves.toBe(spotCtx.dayNtlVlm);

    request().mockReturnValueOnce(new Promise(() => {}) as never);
    const slow = volume();
    await jest.advanceTimersByTimeAsync(3000);
    await expect(slow).resolves.toBe(spotCtx.dayNtlVlm);
  });

  it('logs once that the lists waiting on a slow refresh used the cache', async () => {
    const log = jest.spyOn(defaultLogger.app.error, 'log').mockImplementation();
    await service.updateSpotAssetCtxsMap([spotCtx]);
    await expect(volume()).resolves.toBe(spotCtx.dayNtlVlm);
    jest.advanceTimersByTime(maxAgeMs + 1);

    const answer = Promise.withResolvers<never>();
    request().mockReturnValueOnce(answer.promise);
    // Two lists wait on one refresh that answers after the wait.
    const lists = Promise.all([volume(), volume()]);
    await jest.advanceTimersByTimeAsync(3000);
    await expect(lists).resolves.toEqual([
      spotCtx.dayNtlVlm,
      spotCtx.dayNtlVlm,
    ]);
    answer.resolve(response('1500'));
    await jest.advanceTimersByTimeAsync(0);
    await expect(volume()).resolves.toBe('1500');
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      'Spot contexts refresh timed out after 3000 ms; using cached contexts (ageMs=63001, empty=false)',
    );
  });

  it.each([
    // As the transport's own timeout ends a request left unanswered.
    ['request', spotCtx.dayNtlVlm],
    // The answer's volumes are cached before the write.
    ['storage write', '1500'],
  ])(
    'fetches again once a refresh stuck in its %s ends',
    async (step, cachedVolume) => {
      const stuck = Promise.withResolvers<void>();
      if (step === 'request') {
        request().mockImplementationOnce(async () => {
          await stuck.promise;
          throw new OneKeyLocalError('Request timed out');
        });
      } else {
        request().mockResolvedValueOnce(response('1500'));
        setSpotMeta.mockReturnValueOnce(stuck.promise);
      }
      await service.updateSpotAssetCtxsMap([spotCtx]);
      // Each opening meanwhile waits on that refresh, then lists the cache.
      for (let opening = 0; opening < 2; opening += 1) {
        jest.advanceTimersByTime(maxAgeMs + 1);
        const listed = volume();
        await jest.advanceTimersByTimeAsync(3000);
        await expect(listed).resolves.toBe(cachedVolume);
      }
      expect(request()).toHaveBeenCalledTimes(1);

      stuck.resolve();
      await jest.advanceTimersByTimeAsync(0);
      request().mockResolvedValueOnce(response('2000'));
      await expect(volume()).resolves.toBe('2000');
      expect(request()).toHaveBeenCalledTimes(2);
    },
  );
});

describe('ServiceHyperliquid outcome balance completeness', () => {
  let service: ServiceHyperliquid;
  const writeSpotCache = jest.fn(async () => undefined);
  const usdc = {
    coin: 'USDC',
    token: 0,
    total: '100',
    hold: '25',
    entryNtl: '0',
  };
  const outcome = {
    coin: '+1' as const,
    total: '10',
    hold: '0',
    entryNtl: '5',
  };
  const receive = (
    balances: IWsSpotStateWithAvailability['spotState']['balances'],
  ) => service.updateSpotBalances({ user: '0xabc', spotState: { balances } });

  function mockPortfolio(
    balances: IWsSpotStateWithAvailability['spotState']['balances'],
  ) {
    const summary = {
      accountValue: '0',
      totalNtlPos: '0',
      totalRawUsd: '0',
      totalMarginUsed: '0',
    };
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'clearinghouseState')
      .mockResolvedValue({
        assetPositions: [],
        marginSummary: summary,
        crossMarginSummary: summary,
        crossMaintenanceMarginUsed: '0',
        withdrawable: '0',
        time: 1,
      });
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'spotClearinghouseState')
      .mockResolvedValue({ balances });
    jest
      .spyOn(service, 'fetchUserAbstractionRawWithCache')
      .mockResolvedValue(EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT);
  }

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.useFakeTimers();
    writeSpotCache.mockClear();
    globalJotaiStorageReadyHandler.resolveReady(true);
    (
      globalThis as typeof globalThis & { $onekeyIsInBackground?: boolean }
    ).$onekeyIsInBackground = true;
    service = new ServiceHyperliquid({
      backgroundApi: {
        simpleDb: {
          perp: {
            getPerpData: async () => ({}),
            setSpotMeta: jest.fn(),
            setUserAbstractionMode: jest.fn(),
          },
        },
        serviceHyperliquidCache: {
          writePerpsAccountDisplaySpotBalances: writeSpotCache,
          writePerpsAccountDisplaySnapshot: jest.fn(async () => undefined),
        },
      },
    });
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'spotMetaAndAssetCtxs')
      .mockResolvedValue([
        { tokens: [], universe: [] },
        [{ ...spotCtx, coin: '#1', markPx: '0.25' }],
      ]);
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'outcomeMeta')
      .mockResolvedValue({
        questions: [
          {
            question: 1,
            name: '',
            description: '',
            fallbackOutcome: 14,
            namedOutcomes: [],
            settledNamedOutcomes: [],
          },
        ],
        outcomes: [],
      });
    await perpsActiveAccountAtom.set({
      accountAddress: '0xabc',
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
    });
    await perpsActiveAccountStatusInfoAtom.set(undefined);
    await perpsSpotBalancesAtom.set(undefined);
    await perpsAbstractionModeAtom.set({
      accountAddress: '0xabc',
      mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
      source: 'live',
    });
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    delete (
      globalThis as typeof globalThis & { $onekeyIsInBackground?: boolean }
    ).$onekeyIsInBackground;
  });

  it('keeps withdrawal available before the first WS mark and values duplicate frames once', async () => {
    const requestSpotPrices = jest.spyOn(
      hyperLiquidApiClients.infoClient,
      'spotMetaAndAssetCtxs',
    );
    await receive([usdc, outcome, { ...outcome, coin: '+141', total: '200' }]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: undefined,
      accountHealthEquityUsd: '100',
      withdrawable: '75',
      availableUsdc: '75',
      isLoading: true,
    });
    const frame = [
      { ...spotCtx, coin: '#1', markPx: '0.4' },
      { ...spotCtx, coin: '#141', markPx: '0.7' },
    ];
    await service.updateSpotAssetCtxsMap(frame);
    expect(writeSpotCache).toHaveBeenLastCalledWith(
      expect.objectContaining({
        balances: expect.arrayContaining([outcome]),
        spotTotalUsd: '104',
        spotTokenTotalUsd: '100',
      }),
    );
    writeSpotCache.mockClear();
    await service.updateSpotAssetCtxsMap(frame);
    expect(writeSpotCache).not.toHaveBeenCalled();
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '104',
      accountHealthEquityUsd: '100',
      withdrawable: '75',
      isLoading: false,
    });
    expect(requestSpotPrices).not.toHaveBeenCalled();
    await service.updateSpotAssetCtxsMap([{ ...spotCtx, coin: '#141' }]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '104',
      accountHealthEquityUsd: '100',
    });
    expect(writeSpotCache).not.toHaveBeenCalled();
  });

  it('keeps the last complete account value on a balance frame with a missing outcome mark', async () => {
    await service.updateSpotAssetCtxsMap([
      spotCtx,
      { ...spotCtx, coin: '#1', markPx: '0.4' },
    ]);
    await receive([usdc, outcome]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '104',
      accountHealthEquityUsd: '100',
    });
    expect(writeSpotCache).toHaveBeenCalledTimes(1);

    await service.updateSpotAssetCtxsMap([spotCtx]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '104',
    });
    expect(writeSpotCache).toHaveBeenCalledTimes(1);

    await receive([{ ...usdc, total: '120' }, outcome]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '104',
      accountHealthEquityUsd: '120',
      withdrawable: '95',
    });
    expect(writeSpotCache).toHaveBeenCalledTimes(1);
  });

  it('keeps a newer WS frame when startup REST completes later', async () => {
    const request = jest.spyOn(
      hyperLiquidApiClients.infoClient,
      'spotMetaAndAssetCtxs',
    );
    const pending =
      Promise.withResolvers<
        Awaited<
          ReturnType<
            typeof hyperLiquidApiClients.infoClient.spotMetaAndAssetCtxs
          >
        >
      >();
    request.mockReturnValueOnce(pending.promise);
    mockPortfolio([outcome]);
    const fetching = service.fetchHyperliquidPortfolioByAddress('0xabc');
    await jest.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalled();
    await service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '#1', markPx: '0.55' },
    ]);
    pending.resolve([
      { tokens: [], universe: [] },
      [{ ...spotCtx, coin: '#1', markPx: '0.1' }],
    ]);
    await expect(fetching).resolves.toMatchObject({ netWorthUsd: '5.5' });
    await receive([outcome]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '5.5',
    });
  });

  it('uses persisted pairs with the latest WS frame while REST is offline', async () => {
    const request = jest
      .spyOn(hyperLiquidApiClients.infoClient, 'spotMetaAndAssetCtxs')
      .mockRejectedValue(new Error('offline'));
    const pairMeta =
      Promise.withResolvers<Awaited<ReturnType<typeof service.getSpotMeta>>>();
    jest.spyOn(service, 'getSpotMeta').mockReturnValue(pairMeta.promise);
    await service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '@5', markPx: '20' },
    ]);
    const balances = [
      usdc,
      { ...usdc, coin: 'HYPE', token: 2, total: '2', hold: '0' },
    ];
    const receiving = receive(balances);
    await jest.advanceTimersByTimeAsync(1);
    const updating = service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '@5', markPx: '25' },
    ]);
    const token = {
      name: 'USDC',
      index: 0,
      szDecimals: 2,
      weiDecimals: 8,
      tokenId: '0x0' as const,
      isCanonical: true,
      evmContract: null,
      fullName: null,
      deployerTradingFeeShare: '0',
    };
    pairMeta.resolve({
      tokens: [token, { ...token, name: 'HYPE', index: 2 }],
      universes: [
        {
          name: '@5',
          index: 5,
          tokens: [2, 0],
          isCanonical: false,
          assetId: 10_005,
          baseName: 'HYPE',
          quoteName: 'USDC',
          displayName: 'HYPE',
          baseSzDecimals: 2,
        },
      ],
    });
    await Promise.all([receiving, updating]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '150',
      withdrawable: '75',
    });
    mockPortfolio(balances);
    await expect(
      service.fetchHyperliquidPortfolioByAddress('0xabc'),
    ).resolves.toMatchObject({ netWorthUsd: '150' });
    const outcomeMeta =
      Promise.withResolvers<
        Awaited<ReturnType<typeof hyperLiquidApiClients.infoClient.outcomeMeta>>
      >();
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'outcomeMeta')
      .mockReturnValue(outcomeMeta.promise);
    const mixed = receive([...balances, outcome]);
    await jest.advanceTimersByTimeAsync(1);
    const nextFrame = service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '@5', markPx: '27' },
      { ...spotCtx, coin: '#1', markPx: '0.4' },
    ]);
    await jest.advanceTimersByTimeAsync(1);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '150',
      accountHealthEquityUsd: '154',
      withdrawable: '75',
    });
    outcomeMeta.resolve({ questions: [], outcomes: [] });
    await Promise.all([mixed, nextFrame]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '158',
      accountHealthEquityUsd: '154',
      withdrawable: '75',
    });
    // Opposing moves leave the account total unchanged but still update ordinary equity.
    await service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '@5', markPx: '28' },
      { ...spotCtx, coin: '#1', markPx: '0.2' },
    ]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '158',
      accountHealthEquityUsd: '156',
      withdrawable: '75',
    });
    // A missing outcome mark preserves the last complete total while ordinary equity updates.
    await service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '@5', markPx: '30' },
    ]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '158',
      accountHealthEquityUsd: '160',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('uses fresh outcome marks for snapshots and retries REST after marks expire', async () => {
    mockPortfolio([outcome]);
    const request = jest
      .spyOn(hyperLiquidApiClients.infoClient, 'spotMetaAndAssetCtxs')
      .mockRejectedValue(new Error('offline'));
    await service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '#1', markPx: '0.55' },
    ]);
    await expect(
      service.fetchHyperliquidPortfolioByAddress('0xabc'),
    ).resolves.toMatchObject({ netWorthUsd: '5.5' });
    expect(request).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(30_000);
    await expect(
      service.fetchHyperliquidPortfolioByAddress('0xabc'),
    ).rejects.toThrow('offline');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps the newer balance when an earlier snapshot finishes pricing last', async () => {
    let data: ISimpleDbPerpData = {};
    const perp = new SimpleDbEntityPerp();
    jest.spyOn(perp, 'getPerpData').mockImplementation(async () => data);
    jest.spyOn(perp, 'setPerpData').mockImplementation(async (update) => {
      data = update(data) ?? data;
    });
    service = new ServiceHyperliquid({ backgroundApi: { simpleDb: { perp } } });
    mockPortfolio([usdc, outcome]);
    const meta =
      Promise.withResolvers<
        Awaited<ReturnType<typeof hyperLiquidApiClients.infoClient.outcomeMeta>>
      >();
    const waitingForMeta = Promise.withResolvers<void>();
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'outcomeMeta')
      .mockImplementationOnce(() => {
        waitingForMeta.resolve();
        return meta.promise;
      });
    const earlier = service.getHyperliquidPortfolioSnapshot({
      address: '0xabc',
      allowStale: false,
    });
    await waitingForMeta.promise;
    mockPortfolio([{ ...usdc, total: '132' }]);
    const newer = await service.getHyperliquidPortfolioSnapshot({
      address: '0xAbC',
      force: true,
    });
    meta.resolve({ questions: [], outcomes: [] });
    const older = await earlier;
    expect(newer?.netWorthUsd).toBe('132');
    expect(older?.netWorthUsd).toBe('102.5');
    expect(older?.fetchedAt).toBeLessThan(newer?.fetchedAt ?? 0);
    await expect(
      perp.getHyperliquidPortfolioSnapshot('0xabc'),
    ).resolves.toEqual(newer);
  });

  it('shares the REST price request between spot startup and a portfolio snapshot', async () => {
    mockPortfolio([outcome]);
    jest.spyOn(service, 'refreshSpotExternalMarketCaps').mockResolvedValue({});
    const pending =
      Promise.withResolvers<
        Awaited<
          ReturnType<
            typeof hyperLiquidApiClients.infoClient.spotMetaAndAssetCtxs
          >
        >
      >();
    const request = jest
      .spyOn(hyperLiquidApiClients.infoClient, 'spotMetaAndAssetCtxs')
      .mockReturnValue(pending.promise);
    const startup = service.refreshSpotMeta();
    const snapshot = service.fetchHyperliquidPortfolioByAddress('0xabc');
    await jest.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(1);
    pending.resolve([
      { tokens: [], universe: [] },
      [{ ...spotCtx, coin: '#1', markPx: '0.55' }],
    ]);
    await startup;
    await expect(snapshot).resolves.toMatchObject({ netWorthUsd: '5.5' });
  });

  it('discards a valuation when the active address changes while fetching metadata', async () => {
    const request = jest.spyOn(hyperLiquidApiClients.infoClient, 'outcomeMeta');
    const pending =
      Promise.withResolvers<
        Awaited<ReturnType<typeof hyperLiquidApiClients.infoClient.outcomeMeta>>
      >();
    request.mockReturnValueOnce(pending.promise);
    const update = receive([outcome]);
    await jest.advanceTimersByTimeAsync(1);
    await perpsActiveAccountAtom.set({
      ...(await perpsActiveAccountAtom.get()),
      accountAddress: '0xdef',
    });
    pending.resolve({ questions: [], outcomes: [] });
    await update;
    expect(writeSpotCache).not.toHaveBeenCalled();
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: undefined,
    });
  });

  it('waits for outcome metadata and retries without using cost or mids', async () => {
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'outcomeMeta')
      .mockRejectedValue(new Error('offline'));
    await service.updateSpotAssetCtxsMap([
      { ...spotCtx, coin: '#1', markPx: '0.25' },
    ]);
    await receive([usdc, outcome]);
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: undefined,
      accountHealthEquityUsd: '100',
      withdrawable: '75',
      availableUsdc: '75',
    });
    await expect(perpsSpotBalancesAtom.get()).resolves.toMatchObject({
      spotTotalUsd: undefined,
    });
    expect(writeSpotCache).not.toHaveBeenCalled();
    jest
      .spyOn(hyperLiquidApiClients.infoClient, 'outcomeMeta')
      .mockResolvedValue({ outcomes: [], questions: [] });
    await jest.advanceTimersByTimeAsync(1);
    await service.recalculateSpotTotalUsd({ force: true });
    await expect(perpsComputedAccountValueAtom.get()).resolves.toMatchObject({
      accountValue: '102.5',
      accountHealthEquityUsd: '100',
      withdrawable: '75',
    });
  });
});
