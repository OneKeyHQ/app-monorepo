import { EventEmitter } from 'events';

import { ExchangeClient } from '@nktkas/hyperliquid';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { atom, createStore } from 'jotai';

import { EHyperLiquidAgentName } from '@onekeyhq/shared/src/consts/perp';
import {
  OneKeyLocalError,
  UserCancel,
  WatchedAccountTradeError,
} from '@onekeyhq/shared/src/errors';
import { ThirdPartyUserRejected } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EHyperLiquidAbstractionMode } from '@onekeyhq/shared/types/hyperliquid';
import type {
  IOrderRequest,
  IOrderResponse,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ETriggerOrderType } from '@onekeyhq/shared/types/hyperliquid/types';
import type { IBuilderFeeRequest } from '@onekeyhq/shared/types/hyperliquid/types';

import { externalWalletDisconnectedAccountIdsAtom } from '../../states/jotai/atoms/account';
import {
  perpsAbstractionModeAtom,
  perpsAccountLoadingInfoAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountStatusAtom,
  perpsActiveAccountStatusInfoAtom,
} from '../../states/jotai/atoms/perps';
import { jotaiDefaultStore } from '../../states/jotai/utils/jotaiDefaultStore';

import hyperLiquidCache from './hyperLiquidCache';
import ServiceHyperliquid from './ServiceHyperliquid';
import ServiceHyperliquidExchange from './ServiceHyperliquidExchange';
import ServiceHyperliquidWallet, {
  WalletHyperliquidOnekey,
} from './ServiceHyperliquidWallet';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type {
  IPerpsAccountLoadingInfo,
  IPerpsActiveAccountStatusInfoAtom,
  IPerpsUserConfigPersistAtom,
} from '../../states/jotai/atoms';

interface IMockExchangeClient {
  userAddress: string;
  order: jest.Mock<Promise<IOrderResponse>, [IOrderRequest]>;
  modify: jest.Mock;
  updateLeverage: jest.Mock;
  updateIsolatedMargin: jest.Mock;
  userSetAbstraction: jest.Mock<
    Promise<unknown>,
    [{ user: string; abstraction: string }]
  >;
  approveAgent: jest.Mock<
    Promise<{ status: string; response: { type: string } }>,
    [{ agentAddress: string; agentName?: string }]
  >;
  approveBuilderFee: jest.Mock<
    Promise<typeof approvalSuccess>,
    [IBuilderFeeRequest]
  >;
  twapOrder: jest.Mock;
  twapCancel: jest.Mock;
  cancel: jest.Mock;
}

const mockExchangeClients: IMockExchangeClient[] = [];
type IUserSettings = Pick<IPerpsUserConfigPersistAtom, 'signingModeByAddress'>;
let mockUserSettings: IUserSettings;
const mockPersistSettings = jest.fn<Promise<void>, []>();
const mockTrackReason = jest.fn<void, [unknown]>();
const mockUserRole = jest.fn<Promise<{ role: string }>, []>();
const mockChartMids = jest.fn<Promise<Record<string, string>>, []>();
const mockExtraAgents = jest.fn<Promise<unknown>, [{ user: string }]>();
const mockAgentApprovalResponse = jest.fn<
  Promise<{ status: string; response: { type: string } }>,
  [{ agentAddress: string }]
>();
const approvalSuccess = { status: 'ok', response: { type: 'default' } };
type IStatusUpdate =
  | IPerpsActiveAccountStatusInfoAtom
  | ((
      previous: IPerpsActiveAccountStatusInfoAtom,
    ) => IPerpsActiveAccountStatusInfoAtom);
const mockStatusWrite = jest.fn<Promise<void>, [IStatusUpdate]>();
const mockLoadingWrite = jest.fn<
  Promise<void>,
  [(prev: IPerpsAccountLoadingInfo) => IPerpsAccountLoadingInfo]
>();
const mockTradingStatus = jest.fn<
  Promise<{
    canTrade?: boolean | null;
    details?: { agentOk: boolean; signingMode?: string };
  }>,
  []
>();
const ADDRESS_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const ADDRESS_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const mockWithdrawalMode = atom({
  accountAddress: ADDRESS_A,
  mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
});
const mockWithdrawalBalance = atom({
  withdrawable: '100',
  availableUsdc: '100',
});
const mockTradingMode = atom<'perp' | 'spot'>('perp');
const mockAsset = atom({ coin: 'BTC', assetId: 0 });
const capacity = {
  accountAddress: ADDRESS_A.toUpperCase(),
  assetId: 0,
  coin: 'BTC',
  markPx: '100',
  leverage: { value: 10 },
  maxTradeSzs: ['1', '1'],
  availableToTrade: ['10', '10'],
};
const spotBalances = [
  { coin: 'BTC', token: 1, total: '0.00246', hold: '0' },
  { coin: 'USDC', token: 0, total: '73.80', hold: '0' },
];
const mockSpotFunds = atom({ isLoaded: true, balances: spotBalances });
const mockSpotAsset = atom({
  assetId: 10_001,
  universe: { baseName: 'BTC', quoteName: 'USDC' },
});
const mockSpotAccount = atom({
  accountAddress: String(ADDRESS_A),
  balances: spotBalances,
  isDisplayCache: false,
});
const mockCapacity = atom<typeof capacity | undefined>(undefined);
const mockAssetCtx = atom<
  { coin: string; assetId: number; ctx: { midPrice: string } } | undefined
>(undefined);
const mockActiveAccountAtom = atom<{
  accountAddress?: string;
  accountId?: string;
}>({});
const mockActiveAccountState = {
  get value() {
    return jotaiDefaultStore.get(mockActiveAccountAtom);
  },
  set value(value) {
    jotaiDefaultStore.set(mockActiveAccountAtom, value);
  },
};

jest.mock('@nktkas/hyperliquid', () => ({
  HttpTransport: jest.fn(),
  ExchangeClient: jest
    .fn()
    .mockImplementation(({ wallet }: { wallet: { userAddress: string } }) => {
      const client: IMockExchangeClient = {
        userAddress: wallet.userAddress,
        order: jest.fn().mockResolvedValue({
          status: 'ok',
          response: {
            type: 'order',
            data: { statuses: [{ resting: { oid: 1 } }] },
          },
        }),
        cancel: jest.fn().mockResolvedValue({
          status: 'ok',
          response: { type: 'cancel', data: { statuses: ['success'] } },
        }),
        twapOrder: jest.fn(),
        twapCancel: jest.fn().mockResolvedValue({
          status: 'ok',
          response: { type: 'twapCancel', data: { status: 'success' } },
        }),
        updateLeverage: jest
          .fn()
          .mockResolvedValue({ status: 'ok', response: { type: 'default' } }),
        updateIsolatedMargin: jest
          .fn()
          .mockResolvedValue({ status: 'ok', response: { type: 'default' } }),
        userSetAbstraction: jest.fn().mockResolvedValue({ status: 'ok' }),
        approveAgent: jest.fn((params: { agentAddress: string }) =>
          mockAgentApprovalResponse(params),
        ),
        approveBuilderFee: jest
          .fn()
          .mockResolvedValue({ status: 'ok', response: { type: 'default' } }),
        modify: jest.fn().mockResolvedValue({
          status: 'ok',
          response: { type: 'default' },
        }),
      };
      mockExchangeClients.push(client);
      return client;
    }),
}));
jest.mock('p-timeout', () => ({
  __esModule: true,
  default: (promise: Promise<unknown>) => promise,
}));
jest.mock('./hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: {
    infoClient: {
      allMids: () => mockChartMids(),
      userRole: () => mockUserRole(),
      extraAgents: (params: { user: string }) => mockExtraAgents(params),
    },
  },
}));
jest.mock('../../states/jotai/atoms', () => ({
  perpsCommonConfigPersistAtom: {
    get: async () => ({ perpConfigCommon: { withdrawChannel: 'legacy' } }),
  },
  perpsUserConfigPersistAtom: {
    get: async () => mockUserSettings,
    set: async (update: (prev: IUserSettings) => IUserSettings) => {
      mockUserSettings = update(mockUserSettings);
      await mockPersistSettings();
    },
  },
  spotBalancesAtom: { set: jest.fn(), atom: () => mockSpotFunds },
  spotActiveAssetAtom: { atom: () => mockSpotAsset },
  perpsSpotBalancesAtom: { set: jest.fn(), atom: () => mockSpotAccount },
  perpsActiveAccountAtom: {
    get: () => Promise.resolve(mockActiveAccountState.value),
    atom: () => mockActiveAccountAtom,
  },
  perpsActiveAccountStatusAtom: {
    get: () => mockTradingStatus(),
  },
  perpsAccountLoadingInfoAtom: {
    set: (
      update: (prev: IPerpsAccountLoadingInfo) => IPerpsAccountLoadingInfo,
    ) => mockLoadingWrite(update),
  },
  perpsActiveAccountStatusInfoAtom: {
    set: (update: IStatusUpdate) => mockStatusWrite(update),
  },
  perpsAbstractionModeAtom: {
    get: () => Promise.resolve(undefined),
    atom: () => mockWithdrawalMode,
  },
  perpsComputedAccountValueAtom: { atom: () => mockWithdrawalBalance },
  perpsActiveAccountSummaryAtom: { atom: () => mockWithdrawalBalance },
  perpsActiveAssetCtxAtom: { atom: () => mockAssetCtx },
  perpsActiveAssetAtom: { atom: () => mockAsset },
  perpsActiveAssetDataAtom: { atom: () => mockCapacity },
  tradingModeAtom: { atom: () => mockTradingMode },
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    getLocale: () => 'en-US',
    onLocaleChange: () => () => {},
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    perp: {
      agentLifeCycle: {
        trackReason: (params: unknown) => mockTrackReason(params),
      },
      hyperliquid: new Proxy({}, { get: () => () => undefined }),
    },
  },
}));

const symbolMeta = { assetId: 0, isSpot: false, universe: { szDecimals: 3 } };
const tradingUniverse = {
  universesByDex: [[{ assetId: 0, szDecimals: 3, name: 'BTC' }]],
};
const accountChangedMessage = ETranslations.active_trading_account_changed__msg;

const getSymbolMeta = jest.fn();
const getTradingUniverse = jest.fn();
const backgroundApi = {
  serviceHyperliquid: {
    getSymbolMeta,
    getMarketOrderReferencePrice: jest.fn<
      Promise<string | undefined>,
      [string]
    >(),
    isAccountStatusCheckCurrent: jest.fn((seq: number) => seq === 1),
    fetchExtraAgentsWithCache: { clear: jest.fn() },
    getUserApprovedMaxBuilderFeeWithCache: { clear: jest.fn() },
  },
  serviceHyperliquidWallet: {
    getOnekeyWallet: jest.fn(
      async ({ userAccountId }: { userAccountId: string }) => ({
        userAddress: userAccountId,
        getTempSignatureAndClear: jest.fn(),
      }),
    ),
    getProxyWallet: jest.fn(
      async ({
        agentCredential,
      }: {
        agentCredential: { agentAddress: string; userAddress: string };
      }) => ({
        address: agentCredential.agentAddress,
        wallet: { userAddress: agentCredential.userAddress },
      }),
    ),
  },
  serviceRookieGuide: { recordTaskCompleted: jest.fn() },
  simpleDb: {
    perp: {
      getPerpData: jest.fn().mockResolvedValue({}),
      getReferralBannerCache: jest
        .fn()
        .mockResolvedValue({ reason: 'already_has_referrer' }),
      getTradingUniverse,
      getSpotMeta: jest.fn().mockResolvedValue({ universes: [], tokens: [] }),
      isFirstPerpOrderOpen: jest.fn().mockResolvedValue(false),
      markPerpOrderOpen: jest.fn(),
    },
  },
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

const credentialFor = (userAddress: string) => ({
  agentAddress: `0x1234${userAddress.slice(6)}`,
  agentName: EHyperLiquidAgentName.OneKeyAgent1,
  userAddress,
  validUntil: 2_000_000_000_000,
});

const addPositionParams = {
  coin: 'BTC',
  expectedAccountAddress: ADDRESS_A,
  isBuy: true,
  size: '0.1',
  price: '100',
  orderType: 'limit' as const,
  tif: 'Gtc' as const,
};

const chaseParams = {
  coin: 'BTC',
  oid: 7,
  newPrice: '101',
  isBuy: true,
  size: '0.1',
  reduceOnly: false,
  amendKind: { kind: 'limit' as const, tif: 'Gtc' as const },
  alwaysPlace: true as const,
  expectedAccountAddress: ADDRESS_A,
};

describe('ServiceHyperliquidExchange account guard', () => {
  let service: ServiceHyperliquidExchange;
  const previousScope = globalThis.$onekeyIsInBackground;

  const switchTo = async (address: string) => {
    mockActiveAccountState.value = { accountAddress: address };
    await service.setup({
      userAddress: address as `0x${string}`,
      agentCredential: credentialFor(address),
    });
  };

  const orderCalls = () =>
    mockExchangeClients.reduce(
      (sum, client) => sum + client.order.mock.calls.length,
      0,
    );
  const modifyCalls = () =>
    mockExchangeClients.reduce(
      (sum, client) => sum + client.modify.mock.calls.length,
      0,
    );

  beforeEach(async () => {
    globalThis.$onekeyIsInBackground = true;
    jest.clearAllMocks();
    mockChartMids.mockReset();
    mockLoadingWrite.mockReset();
    mockStatusWrite.mockReset();
    mockUserSettings = {};
    mockPersistSettings.mockReset().mockResolvedValue(undefined);
    mockUserRole.mockReset().mockResolvedValue({ role: 'user' });
    mockExtraAgents.mockReset();
    mockTradingStatus.mockResolvedValue({
      canTrade: true,
      details: { agentOk: true },
    });
    mockAgentApprovalResponse.mockReset().mockResolvedValue(approvalSuccess);
    mockExchangeClients.length = 0;
    getSymbolMeta.mockResolvedValue(symbolMeta);
    getTradingUniverse.mockResolvedValue(tradingUniverse);
    jotaiDefaultStore.set(mockAssetCtx, undefined);
    backgroundApi.serviceHyperliquid.getMarketOrderReferencePrice
      .mockReset()
      .mockResolvedValue('100');
    service = new ServiceHyperliquidExchange({
      backgroundApi: {
        ...backgroundApi,
        serviceAccount: { getAccountDeviceSafe: async () => undefined },
      } as unknown as IBackgroundApi,
    });
    await switchTo(ADDRESS_A);
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = previousScope;
  });

  it('preserves the localized price error when setting position TP/SL', async () => {
    await expect(
      service.setPositionTpsl({
        assetId: 0,
        expectedAccountAddress: ADDRESS_A,
        positionSize: '0',
        isBuy: true,
        slTriggerPx: '0',
      }),
    ).rejects.toMatchObject({
      message: ETranslations.perp_order_price_too_small__msg,
    });
    expect(orderCalls()).toBe(0);
  });

  const confirmedOrder = {
    assetId: 0,
    isBuy: true,
    size: '0.1',
    price: '100',
    type: 'limit' as const,
    expectedAccountAddress: ADDRESS_A,
  };

  describe('reviewed spot limits', () => {
    const spot = {
      assetId: 10_001,
      isBuy: true,
      sz: '0.00246',
      limitPx: '30000',
      orderType: 'limit' as const,
      expectedAccountAddress: ADDRESS_A,
      fromSpotSlider: true,
    };
    const getMeta = backgroundApi.simpleDb.perp.getSpotMeta;
    const meta = { universes: [{ assetId: spot.assetId, baseSzDecimals: 5 }] };
    beforeEach(() => {
      jotaiDefaultStore.set(mockTradingMode, 'spot');
      jotaiDefaultStore.set(mockSpotFunds, {
        isLoaded: true,
        balances: spotBalances,
      });
      jotaiDefaultStore.set(mockSpotAccount, {
        accountAddress: ADDRESS_A,
        balances: spotBalances,
        isDisplayCache: false,
      });
      getMeta.mockResolvedValue(meta);
    });
    afterEach(() => {
      getMeta.mockResolvedValue({ universes: [], tokens: [] });
      jotaiDefaultStore.set(mockSpotAccount, {
        accountAddress: ADDRESS_A,
        balances: spotBalances,
        isDisplayCache: false,
      });
      jotaiDefaultStore.set(mockTradingMode, 'perp');
    });

    it.each([true, false])(
      'sends the reviewed spot limit once even when balance feeds disagree (buy=%s)',
      async (isBuy) => {
        getMeta.mockImplementationOnce(async () => {
          const balances = spotBalances.map((balance) => ({
            ...balance,
            hold: isBuy ? '0.01' : '0.00001',
          }));
          jotaiDefaultStore.set(mockSpotFunds, { isLoaded: true, balances });
          return meta;
        });
        await service.placeSpotOrder({ ...spot, isBuy });
        expect(orderCalls()).toBe(1);
        expect(
          mockExchangeClients[0].order.mock.calls[0][0].orders[0],
        ).toMatchObject({
          b: isBuy,
          s: spot.sz,
          p: spot.limitPx,
        });
      },
    );

    it.each([{ accountAddress: ADDRESS_B }, { isDisplayCache: true }])(
      'rejects an unrelated or cached spot snapshot %#',
      async (overrides) => {
        jotaiDefaultStore.set(mockSpotAccount, {
          accountAddress: ADDRESS_A,
          balances: spotBalances,
          isDisplayCache: false,
          ...overrides,
        });
        await expect(service.placeSpotOrder(spot)).rejects.toThrow(
          ETranslations.target_market_data_changed__msg,
        );
        expect(orderCalls()).toBe(0);
      },
    );
  });

  describe('reviewed perpetual slider orders', () => {
    const sliderOrder = {
      ...confirmedOrder,
      size: '1',
      fromPerpSlider: true,
    };
    const changed = ETranslations.target_market_data_changed__msg;

    beforeEach(() => {
      jotaiDefaultStore.set(mockTradingMode, 'perp');
      jotaiDefaultStore.set(mockAsset, { coin: 'BTC', assetId: 0 });
      jotaiDefaultStore.set(mockCapacity, capacity);
    });

    it.each([true, false])(
      'preserves a full-size market order when only the mid ticks higher (buy=%s)',
      async (isBuy) => {
        getTradingUniverse.mockImplementationOnce(async () => {
          jotaiDefaultStore.set(mockAssetCtx, {
            coin: 'BTC',
            assetId: 0,
            ctx: { midPrice: '100.01' },
          });
          return tradingUniverse;
        });
        await service.orderOpen({ ...sliderOrder, isBuy, type: 'market' });
        expect(orderCalls()).toBe(1);
        expect(
          mockExchangeClients[0].order.mock.calls[0][0].orders[0],
        ).toMatchObject({ b: isBuy, s: '1' });
      },
    );

    it.each(['market', 'limit', 'scale', 'twap'] as const)(
      'checks the %s payload and the existing TWAP capacity limit after a late drop',
      async (kind) => {
        const client = mockExchangeClients[0];
        client.twapOrder.mockResolvedValue({
          status: 'ok',
          response: {
            type: 'twapOrder',
            data: { status: { running: { twapId: 1 } } },
          },
        });
        const submit = () => {
          if (kind === 'scale') {
            return service.placeScaleOrder({
              ...sliderOrder,
              coin: 'BTC',
              lowerPrice: '90',
              upperPrice: '110',
              orderCount: 2,
              szDecimals: 3,
            });
          }
          if (kind === 'twap') {
            return service.placeTwapOrder({
              ...sliderOrder,
              reduceOnly: false,
              minutes: 5,
              randomize: false,
              referencePrice: '100',
              markPrice: '100',
              szDecimals: 3,
            });
          }
          return service.orderOpen({
            ...sliderOrder,
            type: kind,
            tpTriggerPx: '120',
            slTriggerPx: '80',
          });
        };
        getTradingUniverse.mockImplementationOnce(async () => {
          jotaiDefaultStore.set(mockCapacity, {
            ...capacity,
            maxTradeSzs: ['0.999', '4'],
          });
          return tradingUniverse;
        });
        if (kind === 'twap') {
          await expect(submit()).rejects.toThrow(changed);
          expect(client.order).not.toHaveBeenCalled();
          expect(client.twapOrder).not.toHaveBeenCalled();
          jotaiDefaultStore.set(mockCapacity, capacity);
          await submit();
          expect(client.twapOrder).toHaveBeenCalledTimes(1);
          expect(client.twapOrder).toHaveBeenCalledWith({
            twap: { a: 0, b: true, s: '1', r: false, m: 5, t: false },
          });
        } else {
          await submit();
          expect(client.order).toHaveBeenCalledTimes(1);
          const orders = client.order.mock.calls[0][0].orders;
          expect(orders.map((order) => order.s)).toEqual(
            kind === 'scale' ? ['0.5', '0.5'] : ['1', '1', '1'],
          );
        }
      },
    );

    it.each([
      undefined,
      { ...capacity, accountAddress: ADDRESS_B },
      { ...capacity, coin: 'xyz:BTC' },
      { ...capacity, assetId: 1 },
    ])(
      'rejects unavailable or unrelated account or market data %#',
      async (frame) => {
        jotaiDefaultStore.set(mockCapacity, frame);
        await expect(
          service.orderOpen({ ...sliderOrder, isBuy: false }),
        ).rejects.toThrow(changed);
        expect(orderCalls()).toBe(0);
      },
    );

    it('does not require a second numerical estimate for a reviewed limit', async () => {
      jotaiDefaultStore.set(mockCapacity, {
        ...capacity,
        markPx: '0',
        maxTradeSzs: ['1', 'NaN'],
      });
      await service.orderOpen({ ...sliderOrder, isBuy: false });
      expect(orderCalls()).toBe(1);
    });

    it('surfaces a venue rejection once and leaves retry to the user', async () => {
      const client = mockExchangeClients[0];
      const error = new OneKeyLocalError('Insufficient margin to place order.');
      client.order.mockRejectedValueOnce(error);
      jotaiDefaultStore.set(mockCapacity, {
        ...capacity,
        maxTradeSzs: ['0', '0'],
      });
      await expect(service.orderOpen(sliderOrder)).rejects.toBe(error);
      expect(orderCalls()).toBe(1);
      jotaiDefaultStore.set(mockCapacity, capacity);
      await service.orderOpen(sliderOrder);
      expect(orderCalls()).toBe(2);
      expect(
        client.order.mock.calls.map(([payload]) => payload.orders[0].s),
      ).toEqual(['1', '1']);
    });

    it('rejects a reviewed quantity that would change at venue precision', async () => {
      await expect(
        service.orderOpen({ ...sliderOrder, size: '0.123456789' }),
      ).rejects.toThrow(changed);
      expect(orderCalls()).toBe(0);
    });

    it('does not trade against a prior market after a background switch', async () => {
      jotaiDefaultStore.set(mockTradingMode, 'spot');
      await expect(service.orderOpen(sliderOrder)).rejects.toThrow(changed);
      jotaiDefaultStore.set(mockTradingMode, 'perp');
      jotaiDefaultStore.set(mockAsset, { coin: 'ETH', assetId: 1 });
      await expect(service.orderOpen(sliderOrder)).rejects.toThrow(changed);
      expect(orderCalls()).toBe(0);
    });

    it.each([
      [true, false],
      [false, false],
      [true, true],
      [false, true],
    ] as const)(
      'keeps the trigger direction and size when available margin changes (market=%s, reduceOnly=%s)',
      async (market, reduceOnly) => {
        const params = {
          ...sliderOrder,
          isBuy: false,
          triggerPx: '95',
          reduceOnly,
          fromPerpSlider: !reduceOnly,
          tpsl: 'sl' as const,
          triggerOrderType: market
            ? ETriggerOrderType.TRIGGER_MARKET
            : ETriggerOrderType.TRIGGER_LIMIT,
          executionPx: market ? undefined : '80',
        };
        const setBalance = (amount: string) =>
          jotaiDefaultStore.set(mockCapacity, {
            ...capacity,
            availableToTrade: ['100', amount],
            maxTradeSzs: ['1', '20'],
          });
        // The quote is read after the user confirms and can outlive the balance.
        backgroundApi.serviceHyperliquid.getMarketOrderReferencePrice.mockImplementationOnce(
          async () => {
            setBalance(market ? '9.99' : '7.99');
            return '100';
          },
        );
        await service.orderTrigger(params);
        expect(orderCalls()).toBe(1);
        expect(
          mockExchangeClients[0].order.mock.calls[0][0].orders[0],
        ).toMatchObject({
          s: '1',
          b: false,
          r: reduceOnly,
          t: { trigger: { triggerPx: '95', tpsl: 'sl', isMarket: market } },
        });
      },
    );

    it('leaves manual orders and reductions independent of opening capacity', async () => {
      jotaiDefaultStore.set(mockCapacity, undefined);
      await service.orderOpen(confirmedOrder);
      await service.orderOpen({ ...sliderOrder, reduceOnly: true });
      expect(orderCalls()).toBe(2);
    });
  });

  describe('trigger direction at submission', () => {
    const mid = backgroundApi.serviceHyperliquid.getMarketOrderReferencePrice;
    const position = {
      assetId: 0,
      expectedAccountAddress: ADDRESS_A,
      positionSize: '0',
      isBuy: true,
    };
    const amend = (isBuy: boolean, tpsl: 'tp' | 'sl', newPrice: string) =>
      service.amendOrderPriceByOid({
        ...chaseParams,
        isBuy,
        newPrice,
        size: '0',
        reduceOnly: true,
        amendKind: { kind: 'trigger', isMarket: true, tpsl },
      });

    it.each([
      [false, 'tp', '99', '101'],
      [false, 'sl', '101', '99'],
      [true, 'tp', '101', '99'],
      [true, 'sl', '99', '101'],
    ] as const)(
      'checks the submitted price when amending buy=%s %s',
      async (isBuy, tpsl, wrong, right) => {
        await expect(amend(isBuy, tpsl, wrong)).rejects.toThrow(
          ETranslations.target_market_data_changed__msg,
        );
        await expect(amend(isBuy, tpsl, '100')).rejects.toThrow(
          ETranslations.target_market_data_changed__msg,
        );
        expect(modifyCalls()).toBe(0);
        await amend(isBuy, tpsl, right);
        expect(mid).toHaveBeenCalledWith('BTC');
        expect(mockExchangeClients[0].modify).toHaveBeenCalledWith(
          expect.objectContaining({
            oid: 7,
            order: expect.objectContaining({
              b: isBuy,
              r: true,
              s: '0',
              t: { trigger: { triggerPx: right, tpsl, isMarket: true } },
            }),
          }),
        );
      },
    );

    it.each(['@1', 'PURR/USDC'])(
      'uses the spot pair %s for trigger amendments, never the base perp',
      async (coin) => {
        const pair = { assetId: 10_001, name: coin, baseSzDecimals: 3 };
        getSymbolMeta.mockResolvedValue({
          assetId: pair.assetId,
          isSpot: true,
          spotUniverse: pair,
        });
        const edit = () => {
          backgroundApi.simpleDb.perp.getSpotMeta.mockResolvedValueOnce({
            universes: [pair],
          });
          return service.amendOrderPriceByOid({
            ...chaseParams,
            coin,
            isBuy: false,
            amendKind: { kind: 'trigger', isMarket: true, tpsl: 'tp' },
          });
        };
        mid.mockResolvedValueOnce(undefined).mockResolvedValueOnce('102');
        await expect(edit()).rejects.toThrow(
          ETranslations.wallet_price_unavailable,
        );
        await expect(edit()).rejects.toThrow(
          ETranslations.target_market_data_changed__msg,
        );
        expect(modifyCalls()).toBe(0);
        await edit();
        expect(mid.mock.calls).toEqual([[coin], [coin], [coin]]);
        expect(modifyCalls()).toBe(1);
      },
    );

    it('does not borrow another market when creating or dragging a position trigger', async () => {
      jotaiDefaultStore.set(mockAssetCtx, {
        coin: 'xyz:BTC',
        assetId: 100_000,
        ctx: { midPrice: '95' },
      });
      mid.mockResolvedValue(undefined);
      await expect(amend(false, 'tp', '101')).rejects.toThrow(
        ETranslations.wallet_price_unavailable,
      );
      await expect(
        service.setPositionTpsl({ ...position, tpTriggerPx: '101' }),
      ).rejects.toThrow(ETranslations.wallet_price_unavailable);
      expect(orderCalls() + modifyCalls()).toBe(0);
      await service.amendOrderPriceByOid(chaseParams);
      expect(modifyCalls()).toBe(1);
    });

    it.each([
      ['1830', '1850'],
      ['1850', '1830'],
    ])(
      'does not promote a chart-only mid of %s over an order quote of %s',
      async (display, quote) => {
        const chart = new ServiceHyperliquid({
          backgroundApi: backgroundApi as unknown as IBackgroundApi,
        });
        const previous = hyperLiquidCache.allMids;
        try {
          hyperLiquidCache.allMids = undefined;
          mockChartMids
            .mockResolvedValueOnce({ BTC: display, ETH: '5000' })
            .mockResolvedValueOnce({ BTC: quote });
          const prices = await Promise.all(
            ['BTC', 'ETH'].map((symbol) =>
              chart.getTradingviewMidPrice(symbol),
            ),
          );
          expect(prices).toEqual([display, '5000']);
          mid.mockImplementationOnce((coin) =>
            chart.getMarketOrderReferencePrice(coin),
          );
          const edit = amend(false, 'tp', '1840');
          if (quote === '1850') {
            await expect(edit).rejects.toThrow(
              ETranslations.target_market_data_changed__msg,
            );
            expect(modifyCalls()).toBe(0);
          } else {
            await edit;
            expect(modifyCalls()).toBe(1);
          }
          expect(mockChartMids).toHaveBeenCalledTimes(2);
          expect(hyperLiquidCache.allMidsUpdatedAt).toBe(0);
        } finally {
          hyperLiquidCache.allMids = previous;
        }
      },
    );

    it.each(['create', 'amend'])(
      'keeps a newer quote for %s when a chart request finishes late',
      async (kind) => {
        const chart = new ServiceHyperliquid({
          backgroundApi: backgroundApi as unknown as IBackgroundApi,
        });
        const submit = () =>
          kind === 'create'
            ? service.setPositionTpsl({ ...position, tpTriggerPx: '1840' })
            : amend(false, 'tp', '1840');
        const previous = hyperLiquidCache.allMids;
        try {
          for (const [older, newer] of [
            ['1830', '1850'],
            ['1850', '1830'],
          ]) {
            hyperLiquidCache.allMids = undefined;
            mockChartMids.mockResolvedValueOnce({ BTC: older, ETH: '5000' });
            const btc = chart.getTradingviewMidPrice('BTC');
            const eth = chart.getTradingviewMidPrice('ETH');
            const current = { mids: { BTC: newer } };
            hyperLiquidCache.allMids = current;
            const prices = await Promise.all([btc, eth]);
            mid.mockResolvedValueOnce(older);
            if (newer === '1850') {
              await expect(submit()).rejects.toThrow(
                ETranslations.target_market_data_changed__msg,
              );
              expect(orderCalls() + modifyCalls()).toBe(0);
            } else {
              await submit();
              expect(orderCalls() + modifyCalls()).toBe(1);
            }
            expect(prices).toEqual([newer, '5000']);
            expect(hyperLiquidCache.allMids).toBe(current);
          }
          expect(mockChartMids).toHaveBeenCalledTimes(2);
        } finally {
          hyperLiquidCache.allMids = previous;
        }
      },
    );

    it.each(['create', 'amend'])(
      'checks a newer market quote while the reference request is pending (%s)',
      async (kind) => {
        const submit = () =>
          kind === 'create'
            ? service.setPositionTpsl({ ...position, tpTriggerPx: '1840' })
            : amend(false, 'tp', '1840');
        const previous = hyperLiquidCache.allMids;
        try {
          mid.mockImplementationOnce(async () => {
            hyperLiquidCache.allMids = { mids: { BTC: '1850' } };
            return '1830';
          });
          await expect(submit()).rejects.toThrow(
            ETranslations.target_market_data_changed__msg,
          );
          expect(orderCalls() + modifyCalls()).toBe(0);
          mid.mockImplementationOnce(async () => {
            hyperLiquidCache.allMids = { mids: { BTC: '1830' } };
            return '1850';
          });
          await submit();
          expect(orderCalls() + modifyCalls()).toBe(1);
        } finally {
          hyperLiquidCache.allMids = previous;
        }
      },
    );

    it('blocks the whole position pair when a rounded trigger touches the mid', async () => {
      await expect(
        service.setPositionTpsl({
          ...position,
          tpTriggerPx: '100.0001',
          slTriggerPx: '98',
        }),
      ).rejects.toThrow(ETranslations.target_market_data_changed__msg);
      expect(orderCalls()).toBe(0);
      await service.setPositionTpsl({
        ...position,
        tpTriggerPx: '102',
        slTriggerPx: '98',
      });
      expect(orderCalls()).toBe(1);
      expect(mockExchangeClients[0].order.mock.calls[0][0].orders).toHaveLength(
        2,
      );
    });

    it('rechecks a standalone trigger after the precision lookup without changing its direction', async () => {
      const params = {
        assetId: 0,
        expectedAccountAddress: ADDRESS_A,
        isBuy: true,
        size: '0.1',
        triggerPx: '101',
        reduceOnly: false,
        triggerOrderType: ETriggerOrderType.TRIGGER_MARKET,
        tpsl: 'sl' as const,
      };
      getTradingUniverse.mockImplementationOnce(async () => {
        jotaiDefaultStore.set(mockAssetCtx, {
          coin: 'BTC',
          assetId: 0,
          ctx: { midPrice: '102' },
        });
        return tradingUniverse;
      });
      await expect(service.orderTrigger(params)).rejects.toMatchObject({
        message: ETranslations.target_market_data_changed__msg,
      });
      expect(orderCalls()).toBe(0);
      jotaiDefaultStore.set(mockAssetCtx, {
        coin: 'BTC',
        assetId: 0,
        ctx: { midPrice: '0' },
      });
      await service.orderTrigger(params);
      expect(orderCalls()).toBe(1);
    });

    it.each(['position', 'amend'])(
      'rejects a client replacement during the %s price check',
      async (kind) => {
        mid.mockImplementationOnce(async () => {
          await service.setup({
            userAddress: ADDRESS_A,
            userAccountId: 'other-wallet',
          });
          return '100';
        });
        const pending =
          kind === 'position'
            ? service.setPositionTpsl({ ...position, tpTriggerPx: '101' })
            : amend(false, 'tp', '101');
        await expect(pending).rejects.toThrow(accountChangedMessage);
        expect(orderCalls() + modifyCalls()).toBe(0);
      },
    );
  });

  it.each([
    ['order', UserCancel],
    ['TP/SL', UserCancel],
    ['order', ThirdPartyUserRejected],
    ['TP/SL', ThirdPartyUserRejected],
  ] as const)(
    'preserves device cancellation through the SDK for %s (%p)',
    async (operation, Cancellation) => {
      const error = new Cancellation();
      mockExchangeClients[0].order.mockRejectedValueOnce(
        Object.assign(new Error('Signing failed'), {
          name: 'AbstractWalletError',
          cause: error,
        }),
      );
      const pending =
        operation === 'order'
          ? service.orderOpen(confirmedOrder)
          : service.setPositionTpsl({
              assetId: 0,
              expectedAccountAddress: ADDRESS_A,
              positionSize: '0',
              isBuy: true,
              tpTriggerPx: '120',
            });
      await expect(pending).rejects.toBe(error);
      expect(orderCalls()).toBe(1);
    },
  );

  it.each(['address', 'mode'])('blocks stale %s orders', async (change) => {
    if (change === 'address') {
      await switchTo(ADDRESS_B);
    } else {
      // The page reviewed Main, but the background now has an unlocked agent.
      mockActiveAccountState.value = {
        accountAddress: ADDRESS_A,
        accountId: ADDRESS_A,
      };
      await service.setup({
        userAddress: ADDRESS_A,
        userAccountId: ADDRESS_A,
        agentCredential: credentialFor(ADDRESS_A),
      });
      mockTradingStatus.mockResolvedValue({
        canTrade: true,
        details: { agentOk: true, signingMode: 'agent' },
      });
    }
    const expectedSigner =
      change === 'mode'
        ? { accountId: ADDRESS_A, mode: 'main' as const }
        : undefined;
    const order = {
      expectedSigner,
      expectedAccountAddress: ADDRESS_A,
      assetId: 0,
      isBuy: true,
      size: '1',
      reduceOnly: false,
    };
    await expect(
      service.orderOpen({ ...confirmedOrder, expectedSigner }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.placeSpotOrder({
        ...order,
        assetId: 10_001,
        sz: order.size,
        limitPx: '100',
        orderType: 'limit',
      }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.orderTrigger({
        ...order,
        triggerPx: '100',
        triggerOrderType: ETriggerOrderType.TRIGGER_MARKET,
        tpsl: 'tp',
      }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.placeScaleOrder({
        ...order,
        coin: 'BTC',
        lowerPrice: '100',
        upperPrice: '110',
        orderCount: 2,
      }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.placeTwapOrder({
        ...order,
        referencePrice: '100',
        markPrice: '100',
        minutes: 5,
        randomize: false,
      }),
    ).rejects.toThrow(accountChangedMessage);
    const guard = { expectedAccountAddress: ADDRESS_A, expectedSigner };
    await expect(
      service.placeOrderByCoin({ ...addPositionParams, expectedSigner }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.ordersClose(
        [{ assetId: 0, isBuy: true, size: '1', midPx: '100' }],
        guard,
      ),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.setPositionTpsl({
        ...order,
        positionSize: '0',
        tpTriggerPx: '120',
      }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.amendOrderPriceByOid({ ...chaseParams, expectedSigner }),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.cancelOrder([{ assetId: 0, oid: 7 }], guard),
    ).rejects.toThrow(accountChangedMessage);
    await expect(
      service.cancelTwapOrder({ assetId: 0, twapId: 7 }, guard),
    ).rejects.toThrow(accountChangedMessage);
    for (const client of mockExchangeClients) {
      expect(client.order).not.toHaveBeenCalled();
      expect(client.twapOrder).not.toHaveBeenCalled();
      expect(client.modify).not.toHaveBeenCalled();
      expect(client.cancel).not.toHaveBeenCalled();
      expect(client.twapCancel).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['order', 'signing mode'],
    ['twap', 'signing mode'],
    ['twap', 'account'],
  ] as const)(
    'rejects %s if the %s changes during precision lookup',
    async (kind, change) => {
      getTradingUniverse.mockImplementationOnce(async () => {
        if (change === 'account') {
          await switchTo(ADDRESS_B);
        } else {
          await service.setup({
            userAddress: ADDRESS_A,
            userAccountId: ADDRESS_A,
          });
          mockTradingStatus.mockResolvedValue({
            canTrade: true,
            details: { signingMode: 'main', agentOk: false },
          });
        }
        return tradingUniverse;
      });
      const pending =
        kind === 'order'
          ? service.orderOpen(confirmedOrder)
          : service.placeTwapOrder({
              assetId: 0,
              isBuy: true,
              size: '1',
              referencePrice: '100',
              markPrice: '100',
              minutes: 5,
              randomize: false,
              reduceOnly: false,
            });
      await expect(pending).rejects.toThrow(accountChangedMessage);
      for (const client of mockExchangeClients) {
        expect(client.order).not.toHaveBeenCalled();
        expect(client.twapOrder).not.toHaveBeenCalled();
      }
    },
  );

  it('dispatches the confirmed order once when setup rebuilds the same agent client', async () => {
    const reached = createDeferred<void>();
    const resume = createDeferred<boolean>();
    backgroundApi.simpleDb.perp.isFirstPerpOrderOpen.mockImplementationOnce(
      () => {
        reached.resolve();
        return resume.promise;
      },
    );
    const pending = service.orderOpen({ ...confirmedOrder, price: '100.1256' });
    await reached.promise;
    await service.setup({
      userAddress: ADDRESS_A,
      agentCredential: credentialFor(ADDRESS_A),
    });
    resume.resolve(false);
    await pending;
    expect(
      mockExchangeClients.flatMap((client) => client.order.mock.calls),
    ).toEqual([
      [
        expect.objectContaining({
          orders: [
            expect.objectContaining({ a: 0, b: true, p: '100.12', s: '0.1' }),
          ],
        }),
      ],
    ]);
  });

  it.each(['order', 'approveAgent'] as const)(
    'refuses to sign %s after the external wallet changes address under the same account ID',
    async (operation) => {
      const userAccountId = 'external-wallet';
      const getAccount = jest.fn().mockResolvedValue({ address: ADDRESS_A });
      const signMessage = jest.fn().mockResolvedValue('fixture-signature');
      const api = {
        ...backgroundApi,
        serviceAccount: {
          getAccount,
          getAccountDeviceSafe: async () => undefined,
        },
        serviceSend: { signMessage },
      };
      Object.assign(service, {
        backgroundApi: {
          ...api,
          serviceHyperliquidWallet: new ServiceHyperliquidWallet({
            backgroundApi: api as unknown as IBackgroundApi,
          }),
        },
      });
      await service.setup({ userAccountId, userAddress: ADDRESS_B });
      await service.setup({ userAccountId, userAddress: ADDRESS_A });
      mockActiveAccountState.value = {
        accountId: userAccountId,
        accountAddress: ADDRESS_A,
      };
      mockTradingStatus.mockResolvedValue({
        canTrade: true,
        details: { signingMode: 'main', agentOk: false },
      });
      const config = jest.mocked(ExchangeClient).mock.lastCall?.[0];
      if (
        !config ||
        !('wallet' in config) ||
        !(config.wallet instanceof WalletHyperliquidOnekey)
      ) {
        throw new OneKeyLocalError(
          'Expected the SDK to receive the direct signer',
        );
      }
      const { wallet } = config;
      const sign = () => {
        getAccount.mockResolvedValue({ address: ADDRESS_B });
        return wallet.signTypedData(
          {
            chainId: 1,
            name: 'Exchange',
            version: '1',
            verifyingContract: ADDRESS_A,
          },
          { Action: [{ name: 'nonce', type: 'uint256' }] },
          { nonce: 1 },
        );
      };
      const client = mockExchangeClients[mockExchangeClients.length - 1];
      client.order.mockImplementationOnce(async () => {
        await sign();
        return {
          status: 'ok',
          response: { type: 'order', data: { statuses: [] } },
        };
      });
      client.approveAgent.mockImplementationOnce(async () => {
        await sign();
        return approvalSuccess;
      });
      const pending =
        operation === 'order'
          ? service.orderOpen(confirmedOrder)
          : service.approveAgent(
              {
                agent: ADDRESS_B,
                agentName: EHyperLiquidAgentName.OneKeyAgent1,
                authorize: true,
              },
              { expectedAccountAddress: ADDRESS_A, checkSeq: 1 },
            );
      await expect(pending).rejects.toThrow(accountChangedMessage);
      expect(signMessage).not.toHaveBeenCalled();
    },
  );

  it.each(['order', 'TP/SL'])(
    'rejects %s confirmed for B while the installed signer serves A',
    async (operation) => {
      mockActiveAccountState.value = { accountAddress: ADDRESS_B };
      const pending =
        operation === 'order'
          ? service.orderOpen({
              ...confirmedOrder,
              expectedAccountAddress: ADDRESS_B,
            })
          : service.setPositionTpsl({
              assetId: 0,
              isBuy: true,
              positionSize: '0',
              tpTriggerPx: '120',
              expectedAccountAddress: ADDRESS_B,
            });
      await expect(pending).rejects.toThrow(accountChangedMessage);
      expect(orderCalls()).toBe(0);
    },
  );

  const selectAccount = (address: string) => {
    mockActiveAccountState.value = {
      accountAddress: address,
      accountId: address,
    };
  };

  function createAccountChecker(
    api = { ...backgroundApi, serviceHyperliquidExchange: service },
  ) {
    const checker = new ServiceHyperliquid({ backgroundApi: api });
    Object.assign(api, { serviceHyperliquid: checker });
    Object.assign(service, { backgroundApi: api });
    return checker;
  }

  async function startEnablement() {
    const reached = createDeferred<void>();
    const resume = createDeferred<void>();
    const pause = async () => {
      reached.resolve();
      await resume.promise;
    };
    const saveFor = jest.fn<
      void,
      [userAddress: string, agentAddress: string]
    >();
    let approvedAgent: string | undefined;
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      servicePassword: {
        ensureHyperLiquidAgentPasswordSessionReady: async () => {},
        encodeSensitiveText: async () => {
          return 'encoded-fixture';
        },
      },
      serviceAccount: {
        getAccountDeviceSafe: async () => undefined,
        getHyperLiquidAgentCredentialInfo: async () => {
          const agentAddress = saveFor.mock.lastCall?.[1];
          return agentAddress
            ? { ...credentialFor(ADDRESS_A), agentAddress }
            : undefined;
        },
        addOrUpdateHyperLiquidAgentCredential: async (params: {
          userAddress: string;
          agentAddress: string;
        }) => {
          saveFor(params.userAddress, params.agentAddress);
          return { credentialId: 'agent' };
        },
      },
    };
    const checker = createAccountChecker(api);
    Object.assign(checker, {
      fetchUserAbstraction: async () => 'unifiedAccount',
      getBuilderFeeConfig: async () => ({
        expectBuilderAddress: ADDRESS_B,
        expectMaxBuilderFee: 10,
      }),
      getUserApprovedMaxBuilderFeeWithCache: Object.assign(
        async ({ userAddress }: { userAddress: string }) => {
          if (userAddress !== ADDRESS_A) return 10;
          await pause();
          return 0;
        },
        { clear: jest.fn() },
      ),
      fetchExtraAgentsWithCache: Object.assign(
        async ({ user }: { user: string }) => {
          if (user !== ADDRESS_A) return [];
          return approvedAgent
            ? [
                {
                  name: EHyperLiquidAgentName.OneKeyAgent1,
                  address: approvedAgent,
                },
              ]
            : [];
        },
        { clear: jest.fn(), delete: jest.fn() },
      ),
    });
    mockAgentApprovalResponse.mockImplementationOnce(
      async ({ agentAddress }) => {
        approvedAgent = agentAddress;
        return approvalSuccess;
      },
    );
    selectAccount(ADDRESS_A);
    const old = checker.checkPerpsAccountStatus({
      isEnableTradingTrigger: true,
    });
    await reached.promise;
    return { checker, old, resume };
  }

  function createAccountStatusStore() {
    const store = createStore();
    store.set(perpsActiveAccountAtom.atom(), {
      accountAddress: ADDRESS_A,
      accountId: ADDRESS_A,
      deriveType: 'default',
      indexedAccountId: null,
    });
    return store;
  }

  it('rejects a temporary main client while the ready status still belongs to an agent', async () => {
    await service.setup({ userAccountId: ADDRESS_A, userAddress: ADDRESS_A });
    await expect(service.orderOpen(confirmedOrder)).rejects.toThrow(
      accountChangedMessage,
    );
    expect(orderCalls()).toBe(0);
  });

  it.each(['refresh', 'switch-mode', 'dispose-and-return'])(
    'validates the in-flight main-wallet signature after %s',
    async (action) => {
      selectAccount(ADDRESS_A);
      const signed = createDeferred<string>();
      const requested = createDeferred<void>();
      const api = {
        ...backgroundApi,
        serviceAccount: { getAccount: async () => ({ address: ADDRESS_A }) },
        serviceSend: {
          signMessage: async () => {
            requested.resolve();
            return signed.promise;
          },
        },
      };
      Object.assign(service, {
        backgroundApi: {
          ...api,
          serviceHyperliquidWallet: new ServiceHyperliquidWallet({
            backgroundApi: api as unknown as IBackgroundApi,
          }),
        },
      });
      await service.setup({ userAccountId: ADDRESS_A, userAddress: ADDRESS_A });
      const config = jest.mocked(ExchangeClient).mock.lastCall?.[0];
      if (
        !config ||
        !('wallet' in config) ||
        !(config.wallet instanceof WalletHyperliquidOnekey)
      ) {
        throw new OneKeyLocalError('Expected a main wallet signer');
      }
      const signing = config.wallet.signTypedData(
        {
          name: 'Exchange',
          chainId: 1337,
          version: '1',
          verifyingContract: ADDRESS_A,
        },
        { Agent: [{ name: 'source', type: 'string' }] },
        { source: 'a' },
      );
      await requested.promise;
      if (action === 'dispose-and-return') {
        await service.dispose();
      }
      await service.setup({
        userAddress: ADDRESS_A,
        userAccountId: ADDRESS_A,
        agentCredential:
          action === 'switch-mode' ? credentialFor(ADDRESS_A) : undefined,
      });
      signed.resolve('fixture-signature');
      if (action === 'refresh') {
        await expect(signing).resolves.toBe('fixture-signature');
      } else {
        await expect(signing).rejects.toThrow(accountChangedMessage);
      }
    },
  );

  it('does not load a signing credential or enable trading for a watched copy of an address', async () => {
    const account = {
      accountId: `watching--60--${ADDRESS_A}`,
      accountAddress: ADDRESS_A,
    };
    mockActiveAccountState.value = account;
    const checker = createAccountChecker();
    Object.assign(checker, {
      fetchUserAbstraction: async () => 'unifiedAccount',
    });
    await checker.checkPerpsAccountStatus();
    await expect(checker.enableTrading()).rejects.toThrow(
      WatchedAccountTradeError,
    );
    await expect(
      checker.enableTrading({ ...account, mode: 'main' }),
    ).rejects.toThrow(WatchedAccountTradeError);
    await expect(checker.getActiveAgentInfo(account)).rejects.toThrow(
      WatchedAccountTradeError,
    );
    expect(mockExtraAgents).not.toHaveBeenCalled();
    expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
  });

  it.each(['account', 'mode'])(
    'rejects an ordinary enable confirmation after the %s changes',
    async (change) => {
      selectAccount(change === 'account' ? ADDRESS_B : ADDRESS_A);
      const checker = createAccountChecker();
      mockUserRole.mockResolvedValue({ role: 'missing' });
      mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: 'main' } };
      await expect(
        checker.enableTrading({
          accountId: ADDRESS_A,
          accountAddress: ADDRESS_A,
          mode: change === 'mode' ? 'agent' : 'main',
          requireCurrentMode: true,
        }),
      ).rejects.toThrow(accountChangedMessage);
      expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
      expect(mockPersistSettings).not.toHaveBeenCalled();
    },
  );

  it('does not offer an expiring agent for reuse while main signing is active', async () => {
    selectAccount(ADDRESS_A);
    const account = { accountId: ADDRESS_A, accountAddress: ADDRESS_A };
    const credential = credentialFor(ADDRESS_A);
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceAccount: {
        getHyperLiquidAgentCredentialInfo: jest
          .fn()
          .mockResolvedValue(credential),
      },
    };
    const checker = createAccountChecker(api);
    mockExtraAgents.mockResolvedValue([
      {
        name: credential.agentName,
        address: credential.agentAddress,
        validUntil: Date.now() + 60_000,
      },
    ]);
    mockTradingStatus.mockResolvedValueOnce({
      canTrade: true,
      details: { agentOk: false, signingMode: 'main' },
    });
    await expect(checker.getActiveAgentInfo(account)).resolves.toBeNull();
    await expect(checker.getActiveAgentInfo(account)).resolves.toMatchObject({
      agentAddress: credential.agentAddress,
    });
    expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
  });

  it('rejects wrong-owner metadata even if it names the installed agent', async () => {
    await expect(
      service.setup({
        userAddress: ADDRESS_A,
        agentCredential: {
          ...credentialFor(ADDRESS_A),
          userAddress: ADDRESS_B,
        },
      }),
    ).rejects.toThrow(ETranslations.perp_agent_signer_mismatch__msg);
  });

  function mockTradingPrerequisites(
    checker: ServiceHyperliquid,
    approvedFee = 10,
  ) {
    Object.assign(checker, {
      fetchUserAbstraction: async () => 'unifiedAccount',
      getBuilderFeeConfig: async () => ({
        expectBuilderAddress: ADDRESS_B,
        expectMaxBuilderFee: 10,
      }),
      getUserApprovedMaxBuilderFeeWithCache: Object.assign(
        async () => approvedFee,
        { clear: jest.fn() },
      ),
    });
  }

  it('persists main signing for one account, survives refresh and reuses only a confirmed local agent', async () => {
    const store = createAccountStatusStore();
    selectAccount(ADDRESS_A);
    const account = { accountId: ADDRESS_A, accountAddress: ADDRESS_A };
    const credential = credentialFor(ADDRESS_A);
    const setReferrerCode = jest
      .spyOn(service, 'setReferrerCode')
      .mockResolvedValue({ status: 'ok', response: { type: 'default' } });
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceAccount: {
        getAccountDeviceSafe: async () => undefined,
        getHyperLiquidAgentCredentialInfo: jest
          .fn()
          .mockResolvedValue(credential),
      },
    };
    const checker = createAccountChecker(api);
    mockTradingPrerequisites(checker);
    mockTradingStatus.mockImplementation(async () =>
      store.get(perpsActiveAccountStatusAtom.atom()),
    );
    mockStatusWrite.mockImplementation(async (update) => {
      store.set(perpsActiveAccountStatusInfoAtom.atom(), update);
    });
    try {
      await checker.enableTrading({ ...account, mode: 'main' });
      backgroundApi.simpleDb.perp.getPerpData.mockResolvedValue({});
      await checker.checkPerpsAccountStatus({ refreshAgentOnly: true });
      expect(await service.getAccount()).toBe(ADDRESS_A);
      expect(mockUserSettings.signingModeByAddress).toEqual({
        [ADDRESS_A]: 'main',
      });
      expect(mockExtraAgents).not.toHaveBeenCalled();
      expect(
        api.serviceAccount.getHyperLiquidAgentCredentialInfo,
      ).not.toHaveBeenCalled();
      expect(store.get(perpsActiveAccountStatusAtom.atom())).toMatchObject({
        canTrade: true,
        details: { agentOk: false, signingMode: 'main' },
      });
      await service.orderOpen(confirmedOrder);
      expect(mockExchangeClients.at(-1)?.order).toHaveBeenCalledTimes(1);

      expect(setReferrerCode).not.toHaveBeenCalled();
      await checker.disposeExchangeClients();
      jest
        .spyOn(service, 'setup')
        .mockRejectedValueOnce(new OneKeyLocalError('setup failed'));
      await expect(checker.checkPerpsAccountStatus()).rejects.toThrow(
        'setup failed',
      );
      expect(
        store.get(perpsActiveAccountStatusAtom.atom()).canTrade,
      ).toBeFalsy();
      expect(
        store.get(perpsActiveAccountStatusAtom.atom()).details,
      ).toMatchObject({
        signingMode: 'main',
        activatedOk: undefined,
      });
      expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('main');
      await checker.checkPerpsAccountStatus();
      expect(store.get(perpsActiveAccountStatusAtom.atom()).canTrade).toBe(
        true,
      );
      expect(setReferrerCode).not.toHaveBeenCalled();
      expect(api.simpleDb.perp.getReferralBannerCache).not.toHaveBeenCalled();

      mockExtraAgents.mockRejectedValueOnce(new Error('offline'));
      await expect(
        checker.enableTrading({ ...account, mode: 'agent' }),
      ).rejects.toThrow('offline');
      expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('main');
      expect(await service.getAccount()).toBe(ADDRESS_A);

      mockExtraAgents.mockResolvedValue([
        { name: credential.agentName, address: credential.agentAddress },
        { name: 'second', address: ADDRESS_A },
        { name: 'third', address: ADDRESS_B },
      ]);
      mockTradingPrerequisites(checker, 0);
      await checker.enableTrading({ ...account, mode: 'agent' });
      expect(
        mockExchangeClients.flatMap((c) => c.approveBuilderFee.mock.calls),
      ).toHaveLength(1);
      expect(await service.getAccount()).toBe(credential.agentAddress);
      expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('agent');
      expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
      await service.orderOpen({
        ...confirmedOrder,
        expectedSigner: { accountId: ADDRESS_A, mode: 'agent' },
      });
      expect(mockExchangeClients.at(-1)?.order).toHaveBeenCalledTimes(1);
    } finally {
      mockStatusWrite.mockReset();
    }
  });

  function prepareModeSwitch() {
    selectAccount(ADDRESS_A);
    const store = createAccountStatusStore();
    const savedCredentials = new Map<
      string,
      {
        userAddress: string;
        agentAddress: string;
        agentName: EHyperLiquidAgentName;
        validUntil: number;
      }
    >();
    mockLoadingWrite.mockImplementation(async (update) => {
      store.set(perpsAccountLoadingInfoAtom.atom(), update);
    });
    mockStatusWrite.mockImplementation(async (update) => {
      store.set(perpsActiveAccountStatusInfoAtom.atom(), update);
    });
    mockTradingStatus.mockImplementation(async () =>
      store.get(perpsActiveAccountStatusAtom.atom()),
    );
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceAccount: {
        getAccountDeviceSafe: async () => undefined,
        getWallet: jest
          .fn()
          .mockResolvedValue({ id: 'w-1', firstEvmAddress: ADDRESS_A }),
        getDBAccount: jest.fn().mockResolvedValue(undefined),
        getHyperLiquidAgentCredentialInfo: jest.fn(
          async (query: { userAddress: string; agentName: string }) =>
            savedCredentials.get(
              `${query.userAddress.toLowerCase()}:${query.agentName}`,
            ),
        ),
        addOrUpdateHyperLiquidAgentCredential: jest.fn(
          async (input: {
            userAddress: string;
            agentAddress: string;
            agentName: EHyperLiquidAgentName;
            validUntil: number;
          }) => {
            savedCredentials.set(
              `${input.userAddress.toLowerCase()}:${input.agentName}`,
              input,
            );
            return { credentialId: 'cred-1' };
          },
        ),
      },
      servicePassword: {
        ensureHyperLiquidAgentPasswordSessionReady: jest.fn(),
        encodeSensitiveText: jest.fn().mockResolvedValue('encoded'),
      },
    };
    const checker = createAccountChecker(api);
    mockTradingPrerequisites(checker);
    const account = { accountId: ADDRESS_A, accountAddress: ADDRESS_A };
    return { checker, account, api, store, savedCredentials };
  }

  it('overwrites the earliest OneKey agent when all three slots are OneKey agents', async () => {
    const { checker, account, store } = prepareModeSwitch();
    mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: 'main' } };
    mockExtraAgents.mockResolvedValue([
      {
        name: EHyperLiquidAgentName.OneKeyAgent1,
        address: ADDRESS_B,
        validUntil: Date.now() + 30 * 86_400_000,
      },
      {
        name: EHyperLiquidAgentName.OneKeyAgent2,
        address: ADDRESS_B,
        validUntil: Date.now() + 5 * 86_400_000,
      },
      {
        name: EHyperLiquidAgentName.OneKeyAgent3,
        address: ADDRESS_B,
        validUntil: Date.now() + 20 * 86_400_000,
      },
    ]);
    await checker.checkPerpsAccountStatus();
    mockAgentApprovalResponse.mockResolvedValueOnce(approvalSuccess);
    await checker.enableTrading({ ...account, mode: 'agent' });
    const approvals = mockExchangeClients.flatMap(
      (c) => c.approveAgent.mock.calls,
    );
    expect(approvals).toHaveLength(1);
    expect(approvals[0][0].agentName).toMatch(/^OneKeyAgent2 valid_until /);
    expect(
      store.get(perpsActiveAccountStatusAtom.atom()).details?.signingMode,
    ).toBe('agent');
    expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('agent');
  });

  it('removes the earliest third-party agent during 3-slot recovery and keeps main intact on cancel', async () => {
    const { checker, account, store } = prepareModeSwitch();
    const wait = jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const fullAgents = [
      {
        name: EHyperLiquidAgentName.OneKeyAgent1,
        address: ADDRESS_B,
        validUntil: Date.now() + 10 * 86_400_000,
      },
      {
        name: 'other',
        address: ADDRESS_B,
        validUntil: Date.now() + 5 * 86_400_000,
      },
      {
        name: 'third',
        address: ADDRESS_B,
        validUntil: Date.now() + 20 * 86_400_000,
      },
    ];
    mockExtraAgents.mockResolvedValue(fullAgents);
    await checker.checkPerpsAccountStatus();
    expect(
      store.get(perpsActiveAccountStatusAtom.atom()).details
        ?.requiresAgentRemovalSignature,
    ).toBe(true);

    // Cancel during removal while switching from main keeps the main client active.
    mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: 'main' } };
    await checker.checkPerpsAccountStatus();
    mockAgentApprovalResponse.mockRejectedValueOnce(new Error('User rejected'));
    await expect(
      checker.enableTrading({ ...account, mode: 'agent' }),
    ).rejects.toThrow('User rejected');
    expect(await service.getAccount()).toBe(ADDRESS_A);
    expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('main');

    // Successful removal polls until gone, then approves an unused OneKey slot.
    mockExtraAgents
      .mockResolvedValueOnce(fullAgents)
      .mockResolvedValue([fullAgents[0], fullAgents[2]]);
    mockAgentApprovalResponse
      .mockResolvedValueOnce(approvalSuccess)
      .mockResolvedValueOnce(approvalSuccess);
    await checker.enableTrading({ ...account, mode: 'agent' });
    const approvals = mockExchangeClients.flatMap(
      (c) => c.approveAgent.mock.calls,
    );
    const recent = approvals.slice(-2);
    expect(recent[0][0]).toMatchObject({
      agentAddress: '0x0000000000000000000000000000000000000000',
      agentName: 'other',
    });
    expect(recent[1][0].agentName).toMatch(/^OneKeyAgent2 valid_until /);
    expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('agent');
    wait.mockRestore();
  });

  it('does not route a pending opening order to a new signer at the same address', async () => {
    prepareModeSwitch();
    jest
      .spyOn(service, 'checkAccountCanTrade')
      .mockImplementationOnce(async () => {
        await service.setup({
          userAddress: ADDRESS_A,
          userAccountId: ADDRESS_A,
        });
        mockTradingStatus.mockResolvedValue({
          canTrade: true,
          details: { agentOk: false, signingMode: 'main' },
        });
      });
    await expect(service.orderOpen(confirmedOrder)).rejects.toThrow(
      accountChangedMessage,
    );
    expect(orderCalls()).toBe(0);
  });

  function prepareSwitchWithAgent() {
    const { checker, account, store, savedCredentials } = prepareModeSwitch();
    const credential = credentialFor(ADDRESS_A);
    mockExtraAgents.mockResolvedValue([
      { name: credential.agentName, address: credential.agentAddress },
    ]);
    savedCredentials.set(
      `${credential.userAddress.toLowerCase()}:${credential.agentName}`,
      credential,
    );
    return { checker, account, store, credential };
  }

  it('moves an address saved as main to agent once an external wallet uses it', async () => {
    const {
      checker,
      account: mainAccount,
      store,
      credential,
    } = prepareSwitchWithAgent();
    mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: 'main' } };
    // The agent list is cached while main is active; the revoked agent must
    // not look valid after the forced switch to agent.
    await checker.listExtraAgents(mainAccount);
    await checker.disposeExchangeClients();
    const select = (accountId: string) => {
      const account = { accountId, accountAddress: ADDRESS_A };
      mockActiveAccountState.value = account;
      store.set(perpsActiveAccountAtom.atom(), (prev) => ({
        ...prev,
        accountId,
      }));
      return account;
    };
    const status = () => store.get(perpsActiveAccountStatusAtom.atom());
    const external = select(`external--60--${ADDRESS_A}`);
    mockExtraAgents.mockResolvedValueOnce([]);
    // A passive check can see agent before the preference write settles.
    mockPersistSettings.mockImplementationOnce(() =>
      checker.checkPerpsAccountStatus(),
    );
    await checker.checkPerpsAccountStatus();
    expect(status()).toMatchObject({
      canTrade: false,
      details: { signingMode: 'agent', agentOk: false },
    });
    expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('agent');
    expect(await service.isSetup()).toBe(false);
    await expect(
      checker.enableTrading({ ...external, mode: 'main' }),
    ).rejects.toThrow(ETranslations.perp_trade_button_account_unsupported);
    expect(status().details?.signingMode).toBe('agent');
    await expect(
      checker.enableTrading({
        ...external,
        mode: 'agent',
        requireCurrentMode: true,
      }),
    ).resolves.toMatchObject({
      canTrade: true,
      details: { signingMode: 'agent' },
    });
    expect(await service.getAccount()).toBe(credential.agentAddress);
    expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
    expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe('agent');

    select("hd-1--m/44'/60'/0'/0/0");
    await checker.checkPerpsAccountStatus();
    expect(status()).toMatchObject({
      canTrade: true,
      details: { signingMode: 'agent' },
    });
    expect(await service.getAccount()).toBe(credential.agentAddress);
  });

  it.each(['removed', 'replaced'])(
    'reads fresh agents after builder fee approval and creates a new agent if the old one was %s',
    async (change) => {
      const { checker, account, store, credential } = prepareSwitchWithAgent();
      mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: 'main' } };
      await checker.checkPerpsAccountStatus();
      mockTradingPrerequisites(checker, 0);
      const row = {
        name: credential.agentName,
        address: credential.agentAddress,
      };
      mockExtraAgents.mockResolvedValue(
        change === 'removed' ? [] : [{ ...row, address: ADDRESS_B }],
      );
      mockAgentApprovalResponse.mockResolvedValueOnce(approvalSuccess);
      await checker.enableTrading({ ...account, mode: 'agent' });
      expect(
        mockExchangeClients.flatMap((c) => c.approveBuilderFee.mock.calls),
      ).toHaveLength(1);
      expect(mockAgentApprovalResponse).toHaveBeenCalledTimes(1);
      expect(await service.getAccount()).not.toBe(credential.agentAddress);
      expect(
        store.get(perpsActiveAccountStatusAtom.atom()).details?.signingMode,
      ).toBe('agent');
    },
  );

  it.each(['main', 'agent'] as const)(
    'blocks new orders during a switch to %s, restores the prior signer on write failure and permits retry',
    async (mode) => {
      const { checker, account, store, credential } = prepareSwitchWithAgent();
      const previous = mode === 'agent' ? 'main' : undefined;
      mockUserSettings = previous
        ? { signingModeByAddress: { [ADDRESS_A]: previous } }
        : {};
      await checker.checkPerpsAccountStatus();
      mockPersistSettings.mockImplementationOnce(async () => {
        expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe(mode);
        expect(await service.getAccount()).toBe(
          previous ? credential.agentAddress : ADDRESS_A,
        );
        expect(store.get(perpsActiveAccountStatusAtom.atom())).toMatchObject({
          canTrade: true,
          details: { signingMode: previous ?? 'agent' },
        });
        await expect(service.orderOpen(confirmedOrder)).rejects.toThrow(
          accountChangedMessage,
        );
        expect(orderCalls()).toBe(0);
        mockUserSettings.signingModeByAddress = {
          ...mockUserSettings.signingModeByAddress,
          [ADDRESS_B]: 'main',
        };
        throw new OneKeyLocalError('write failed');
      });
      await expect(checker.enableTrading({ ...account, mode })).rejects.toThrow(
        'write failed',
      );
      expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe(previous);
      expect(mockUserSettings.signingModeByAddress?.[ADDRESS_B]).toBe('main');
      await flush();
      expect(store.get(perpsAccountLoadingInfoAtom.atom())).toMatchObject({
        enableTradingStatusPending: false,
        enableTradingLoading: false,
      });
      expect(store.get(perpsActiveAccountStatusAtom.atom())).toMatchObject({
        canTrade: true,
        details: { signingMode: previous ?? 'agent' },
      });
      expect(await service.getAccount()).toBe(
        previous ? ADDRESS_A : credential.agentAddress,
      );
      await expect(
        checker.enableTrading({ ...account, mode }),
      ).resolves.toMatchObject({
        canTrade: true,
        details: { signingMode: mode },
      });
      expect(mockUserSettings.signingModeByAddress?.[ADDRESS_A]).toBe(mode);
      expect(await service.getAccount()).toBe(
        previous ? credential.agentAddress : ADDRESS_A,
      );
    },
  );

  it.each(['signing_mode_rollback_failed', 'signing_client_restore_failed'])(
    'records %s without masking the original switch error',
    async (reason) => {
      const { checker, account, store } = prepareSwitchWithAgent();
      await checker.checkPerpsAccountStatus();
      const signing = { ...account, mode: 'main' as const };
      const original = new OneKeyLocalError('write failed');
      const secondary = new OneKeyLocalError('recovery failed');
      mockPersistSettings.mockImplementationOnce(async () => {
        if (reason === 'signing_mode_rollback_failed') {
          mockPersistSettings.mockRejectedValueOnce(secondary);
        } else {
          jest
            .spyOn(checker, 'getBuilderFeeConfig')
            .mockRejectedValueOnce(secondary);
        }
        throw original;
      });
      await expect(checker.enableTrading(signing)).rejects.toBe(original);
      expect(mockTrackReason.mock.calls).toEqual([[{ reason }]]);
      if (reason === 'signing_client_restore_failed') {
        expect(
          store.get(perpsActiveAccountStatusAtom.atom()).canTrade,
        ).toBeFalsy();
        await expect(service.orderOpen(confirmedOrder)).rejects.toThrow(
          ETranslations.perp_error_enable,
        );
        expect(orderCalls()).toBe(0);
      }
      await expect(checker.enableTrading(signing)).resolves.toMatchObject({
        canTrade: true,
        details: { signingMode: 'main' },
      });
    },
  );

  it.each(['agent', 'main'] as const)(
    'keeps %s trading disabled after a lost abstraction response until setup succeeds',
    async (mode) => {
      const { checker, store } = prepareSwitchWithAgent();
      if (mode === 'main') {
        mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: mode } };
      }
      await service.dispose();
      const abstraction = jest
        .spyOn(checker, 'fetchUserAbstraction')
        .mockResolvedValue('disabled');
      jest
        .spyOn(service, 'setAbstractionWithUserWallet')
        .mockRejectedValueOnce(new OneKeyLocalError('response lost'));
      await expect(checker.enableTrading()).rejects.toThrow('response lost');
      expect(await service.isSetup()).toBe(false);
      store.set(perpsAbstractionModeAtom.atom(), {
        accountAddress: ADDRESS_A,
        mode: EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT,
        source: 'live',
      });
      expect(
        store.get(perpsActiveAccountStatusAtom.atom()).canTrade,
      ).toBeFalsy();
      await expect(service.orderOpen(confirmedOrder)).rejects.toThrow(
        ETranslations.perp_error_enable,
      );
      expect(orderCalls()).toBe(0);
      abstraction.mockResolvedValue('unifiedAccount');
      await checker.checkPerpsAccountStatus();
      expect(store.get(perpsActiveAccountStatusAtom.atom()).canTrade).toBe(
        true,
      );
      await service.orderOpen(confirmedOrder);
      expect(orderCalls()).toBe(1);
    },
  );

  it('binds the referral code for the wallet of the checked account', async () => {
    // Addresses no other test uses: the check caches activation and binding
    // per address for the session.
    const hd1 = {
      accountId: "hd-1--m/44'/60'/0'/0/1",
      accountAddress: '0x5555555555555555555555555555555555555555',
    };
    const hd2 = {
      accountId: "hd-2--m/44'/60'/0'/0/1",
      accountAddress: '0x6666666666666666666666666666666666666666',
    };
    const noAccountId = {
      accountAddress: '0x7777777777777777777777777777777777777777',
    };
    // Each wallet's first EVM account, the one its invite is bound with.
    const inviteAddresses: Record<string, string> = {
      "hd-1--m/44'/60'/0'/0/0": '0x8888888888888888888888888888888888888888',
      "hd-2--m/44'/60'/0'/0/0": '0x9999999999999999999999999999999999999999',
    };
    const setReferrerCode = jest
      .spyOn(service, 'setReferrerCode')
      .mockResolvedValue({ status: 'ok', response: { type: 'default' } });
    const getAcceptedPerpsInviteCode = jest.fn(
      async ({ address }: { address: string }) =>
        address === inviteAddresses["hd-1--m/44'/60'/0'/0/0"]
          ? 'R7EKUT'
          : undefined,
    );
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceHyperliquidReferral: { invalidateBannerCache: jest.fn() },
      serviceAccount: {
        getAccountDeviceSafe: async () => undefined,
        getWalletSafe: async ({ walletId }: { walletId: string }) => ({
          id: walletId,
          firstEvmAddress: inviteAddresses[`${walletId}--m/44'/60'/0'/0/0`],
        }),
        getHyperLiquidAgentCredentialInfo: async ({
          userAddress,
        }: {
          userAddress: string;
        }) => credentialFor(userAddress),
      },
      simpleDb: {
        ...backgroundApi.simpleDb,
        perp: {
          ...backgroundApi.simpleDb.perp,
          // LEGACY stands for a link code an older build kept there.
          getPerpData: jest.fn().mockResolvedValue({
            referralCode: 'LEGACY',
            serverReferralCode: 'SERVER',
          }),
          getReferralBannerCache: jest.fn().mockResolvedValue(undefined),
        },
        referralCode: { getAcceptedPerpsInviteCode },
      },
    };
    const checker = createAccountChecker(api);
    mockTradingPrerequisites(checker);
    mockExtraAgents.mockImplementation(async ({ user }) => {
      const credential = credentialFor(user);
      return [{ name: credential.agentName, address: credential.agentAddress }];
    });
    const checkAndBind = async (account: {
      accountId?: string;
      accountAddress: string;
    }) => {
      const calls = setReferrerCode.mock.calls.length;
      mockActiveAccountState.value = account;
      await checker.checkPerpsAccountStatus();
      for (
        let i = 0;
        i < 10 && setReferrerCode.mock.calls.length === calls;
        i += 1
      ) {
        await flush();
      }
      expect(setReferrerCode).toHaveBeenCalledTimes(calls + 1);
      return setReferrerCode.mock.lastCall;
    };

    expect(await checkAndBind(hd1)).toEqual([
      { code: 'R7EKUT' },
      {
        expectedAccountAddress: hd1.accountAddress,
        expectedAgentAddress: credentialFor(hd1.accountAddress).agentAddress,
      },
    ]);
    expect(await checkAndBind(hd2)).toEqual([
      { code: 'SERVER' },
      {
        expectedAccountAddress: hd2.accountAddress,
        expectedAgentAddress: credentialFor(hd2.accountAddress).agentAddress,
      },
    ]);
    // The agent credential loads by address, so the binder also runs for an
    // account without an id. With no wallet it binds the server code.
    expect((await checkAndBind(noAccountId))?.[0]).toEqual({ code: 'SERVER' });
    expect(getAcceptedPerpsInviteCode.mock.calls).toEqual([
      [{ address: inviteAddresses["hd-1--m/44'/60'/0'/0/0"] }],
      [{ address: inviteAddresses["hd-2--m/44'/60'/0'/0/0"] }],
    ]);
  });

  it('saves either mode before the first deposit without signing or creating an agent', async () => {
    const address = '0xcccccccccccccccccccccccccccccccccccccccc';
    selectAccount(address);
    mockUserRole.mockResolvedValue({ role: 'missing' });
    const checker = createAccountChecker();
    for (const mode of ['main', 'agent'] as const) {
      await checker.checkPerpsAccountStatus({
        signing: { accountId: address, accountAddress: address, mode },
      });
      expect(mockUserSettings.signingModeByAddress?.[address]).toBe(mode);
      expect(await service.isSetup()).toBe(false);
    }
    expect(mockExtraAgents).not.toHaveBeenCalled();
    expect(
      backgroundApi.serviceHyperliquidWallet.getOnekeyWallet,
    ).not.toHaveBeenCalled();
    expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
  });

  it('keeps the trading agent available while refreshing and never authorizes on a stale order error', async () => {
    selectAccount(ADDRESS_B);
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceAccount: {
        getHyperLiquidAgentCredentialInfo: async () => undefined,
      },
    };
    const checker = createAccountChecker(api);
    const lookup = createDeferred<void>();
    const resume = createDeferred<number>();
    Object.assign(checker, {
      fetchUserAbstraction: async () => 'disabled',
      getBuilderFeeConfig: async () => ({
        expectBuilderAddress: ADDRESS_A,
        expectMaxBuilderFee: 10,
      }),
      getUserApprovedMaxBuilderFeeWithCache: async () => {
        lookup.resolve();
        return resume.promise;
      },
    });
    await service.setup({
      userAddress: ADDRESS_B,
      userAccountId: ADDRESS_B,
      agentCredential: credentialFor(ADDRESS_B),
    });
    const client = mockExchangeClients.at(-1);
    mockExtraAgents.mockResolvedValue(
      [1, 2, 3].map((n) => ({ name: `other-${n}`, address: `0x${n}` })),
    );
    const check = checker.checkPerpsAccountStatus({ refreshAgentOnly: true });
    await lookup.promise;
    expect(await service.getAccount()).toBe(
      credentialFor(ADDRESS_B).agentAddress,
    );
    expect(mockExchangeClients.at(-1)).toBe(client);
    resume.resolve(0);
    await check;
    expect(mockExtraAgents).toHaveBeenCalledWith({ user: ADDRESS_B });
    expect(await service.isSetup()).toBe(false);
    expect(
      backgroundApi.serviceHyperliquidWallet.getOnekeyWallet,
    ).not.toHaveBeenCalled();
    expect(mockAgentApprovalResponse).not.toHaveBeenCalled();
  });

  it('joins the pending enablement when the same account refreshes during the builder fee lookup', async () => {
    const { checker, old, resume } = await startEnablement();
    const store = createAccountStatusStore();
    mockStatusWrite.mockImplementationOnce(async (update) => {
      store.set(perpsActiveAccountStatusInfoAtom.atom(), update);
    });
    const refreshed = checker
      .checkPerpsAccountStatus()
      .then(() => store.get(perpsActiveAccountStatusAtom.atom()).canTrade);
    await flush();
    resume.resolve();
    await old;
    expect(
      mockExchangeClients.flatMap(
        (client) => client.approveBuilderFee.mock.calls,
      ),
    ).toEqual([[{ builder: ADDRESS_B, maxFeeRate: '0.01%' }]]);
    expect(mockAgentApprovalResponse).toHaveBeenCalledTimes(1);
    await expect(refreshed).resolves.toBe(true);
  });

  it('stops the old approval when another wallet record with the same address refreshes', async () => {
    const { checker, old, resume } = await startEnablement();
    mockActiveAccountState.value = {
      accountAddress: ADDRESS_A,
      accountId: 'other-wallet',
    };
    const refreshed = checker.checkPerpsAccountStatus();
    await flush();
    resume.resolve();
    await Promise.all([old, refreshed]);
    for (const client of mockExchangeClients) {
      expect(client.approveBuilderFee).not.toHaveBeenCalled();
      expect(client.approveAgent).not.toHaveBeenCalled();
    }
  });

  const margin = { asset: 0, isBuy: true, ntli: 100 };

  it.each([
    ['open', () => service.orderOpen(confirmedOrder)],
    [
      'close',
      () =>
        service.ordersClose(
          [{ assetId: 0, isBuy: true, size: '0.1', limitPx: '100' }],
          { expectedAccountAddress: ADDRESS_A },
        ),
    ],
    [
      'leverage',
      () => service.updateLeverage({ asset: 0, isCross: true, leverage: 5 }),
    ],
    [
      'margin',
      () =>
        service.updateIsolatedMargin(margin, {
          expectedAccountAddress: ADDRESS_A,
        }),
    ],
  ] as const)(
    'blocks %s dispatch when only the selection changes during preparation',
    async (operation, dispatch) => {
      jest
        .spyOn(
          service as unknown as { _buildLogContext: () => Promise<object> },
          '_buildLogContext',
        )
        .mockImplementationOnce(async () => {
          selectAccount(ADDRESS_B);
          return {};
        });
      const result = await dispatch().catch((error: unknown) => error);
      const [client] = mockExchangeClients;
      expect([
        orderCalls(),
        client.updateLeverage.mock.calls.length,
        client.updateIsolatedMargin.mock.calls.length,
      ]).toEqual([0, 0, 0]);
      expect(result).toMatchObject({
        message: expect.stringContaining(accountChangedMessage),
      });
      if (operation === 'leverage') {
        expect(result).toMatchObject({
          data: { leverageUpdateNotApplied: true },
        });
      }
    },
  );

  it('blocks isolated margin when the installed signer serves another user', async () => {
    await service.setup({
      userAddress: ADDRESS_B,
      agentCredential: credentialFor(ADDRESS_B),
    });
    await expect(
      service.updateIsolatedMargin(margin, {
        expectedAccountAddress: ADDRESS_A,
      }),
    ).rejects.toThrow(accountChangedMessage);
    for (const client of mockExchangeClients)
      expect(client.updateIsolatedMargin).not.toHaveBeenCalled();
  });

  it.each([
    ['only the selected account ID changes', ADDRESS_B, ADDRESS_A, false],
    ['only the selected address changes', ADDRESS_A, ADDRESS_B, false],
    [
      'only the address casing changes',
      ADDRESS_A,
      ADDRESS_A.toUpperCase(),
      true,
    ],
  ] as const)(
    'rechecks the enable-trading abstraction signer when %s before the next status check',
    async (_label, accountId, accountAddress, shouldSign) => {
      const reachedWallet = createDeferred<void>();
      const resumeWallet = createDeferred<void>();
      const userWallet = {
        userAddress: ADDRESS_A,
        getTempSignatureAndClear: jest.fn(),
      };
      backgroundApi.serviceHyperliquidWallet.getOnekeyWallet
        .mockResolvedValueOnce(userWallet)
        .mockImplementationOnce(async () => {
          reachedWallet.resolve();
          await resumeWallet.promise;
          return userWallet;
        });
      const checker = createAccountChecker();
      const fetchUserAbstraction = jest
        .fn()
        .mockResolvedValueOnce('disabled')
        .mockResolvedValueOnce('disabled')
        .mockResolvedValueOnce('unifiedAccount');
      Object.assign(checker, {
        checkBuilderFeeStatus: jest.fn(),
        checkAgentStatus: async () => credentialFor(ADDRESS_A),
        fetchUserAbstraction,
      });
      mockActiveAccountState.value = {
        accountId: ADDRESS_A,
        accountAddress: ADDRESS_A,
      };
      const pending = checker.checkPerpsAccountStatus({
        isEnableTradingTrigger: true,
      });
      await reachedWallet.promise;
      mockActiveAccountState.value = { accountId, accountAddress };
      resumeWallet.resolve();
      const error: unknown = await pending.catch((err: unknown) => err);
      const calls = mockExchangeClients.flatMap(
        (client) => client.userSetAbstraction.mock.calls,
      );
      if (shouldSign) {
        expect(error).toBeUndefined();
        expect(calls).toEqual([
          [{ user: ADDRESS_A, abstraction: 'unifiedAccount' }],
        ]);
      } else {
        expect(calls).toEqual([]);
        expect(error).toMatchObject({ message: accountChangedMessage });
      }
    },
  );

  function prepareSignerLookup(
    nextAddress: string,
    nextAccountId = nextAddress,
    signerAddress: string = ADDRESS_A,
  ) {
    selectAccount(ADDRESS_A);
    const signMessage = jest.fn().mockResolvedValue(`0x${'11'.repeat(64)}1b`);
    const request = jest.fn().mockResolvedValue(approvalSuccess);
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceSend: { signMessage, signMessageInternal: signMessage },
      serviceDappSide: {
        onAccountDisconnect: jest.fn<() => void, [string, () => void]>(() =>
          jest.fn(),
        ),
      },
      serviceAccount: {
        getAccount: jest
          .fn()
          .mockResolvedValueOnce({ address: ADDRESS_A })
          .mockImplementationOnce(async () => {
            mockActiveAccountState.value = {
              accountAddress: nextAddress,
              accountId: nextAccountId,
            };
            return { address: signerAddress };
          }),
      },
    };
    const wallet = new ServiceHyperliquidWallet({
      backgroundApi: api as unknown as IBackgroundApi,
    });
    const walletApi = Object.assign(api, { serviceHyperliquidWallet: wallet });
    Object.assign(service, { backgroundApi: walletApi });
    // Load the ESM SDK with Node so the test exercises its signing and transport sequence.
    const loadSdk = process
      .getBuiltinModule('module')
      .createRequire(__filename);
    const { ExchangeClient: SdkClient } = loadSdk(
      '@nktkas/hyperliquid',
    ) as typeof import('@nktkas/hyperliquid');
    jest.mocked(ExchangeClient).mockImplementationOnce(
      (config) =>
        new SdkClient({
          ...config,
          transport: { isTestnet: false, request },
        }),
    );
    return { api: walletApi, signMessage, request };
  }

  describe('external wallet signing', () => {
    const accountId = 'external--60--test';
    const owner = { userAccountId: accountId, userAddress: ADDRESS_A };
    function prepareExternalSigner() {
      const fixture = prepareSignerLookup(ADDRESS_A);
      mockActiveAccountState.value = { accountId, accountAddress: ADDRESS_A };
      fixture.api.serviceAccount.getAccount
        .mockReset()
        .mockResolvedValue({ address: ADDRESS_A });
      return fixture;
    }

    afterEach(() => {
      jest.useRealTimers();
    });

    it.each(['approveAgent', 'approveBuilderFee', 'withdraw', 'accountMode'])(
      'rejects an overdue %s signature before the SDK can submit it',
      async (operation) => {
        jest.useFakeTimers();
        const { api, request, signMessage } = prepareExternalSigner();
        signMessage.mockImplementationOnce(async () => {
          jest.setSystemTime(Date.now() + 121_000);
          return `0x${'11'.repeat(64)}1b`;
        });
        const run = async () => {
          if (operation === 'withdraw') {
            Object.assign(api, {
              serviceHyperliquid: {
                ...api.serviceHyperliquid,
                updatePerpsConfigByServerSilently: async () => ({}),
              },
            });
            return service.withdraw({
              ...owner,
              amount: '10',
              destinationId: 'arbitrum',
              expectedRoute: 'bridge',
            });
          }
          if (operation === 'accountMode') {
            return service.setAbstractionWithUserWallet({
              ...owner,
              abstraction: 'unifiedAccount',
            });
          }
          await service.setup(owner);
          if (operation === 'approveBuilderFee') {
            return service.approveBuilderFee({
              builder: ADDRESS_A,
              maxFeeRate: '0.01%',
            });
          }
          return service.approveAgent({
            agent: ADDRESS_B,
            agentName: EHyperLiquidAgentName.OneKeyAgent1,
            authorize: true,
          });
        };
        await expect(run()).rejects.toThrow(
          ETranslations.communication_timeout,
        );
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(request).not.toHaveBeenCalled();
      },
    );

    it.each(['approveAgent', 'approveBuilderFee'])(
      'preserves a plain external wallet error during %s without submitting',
      async (operation) => {
        const { request, signMessage } = prepareExternalSigner();
        const error = {
          code: 117,
          message: '请先断开 DApp，再重新连接',
          autoToast: true,
        };
        signMessage.mockRejectedValueOnce(error);
        await service.setup(owner);
        const result =
          operation === 'approveBuilderFee'
            ? service.approveBuilderFee({
                builder: ADDRESS_A,
                maxFeeRate: '0.01%',
              })
            : service.approveAgent({
                agent: ADDRESS_B,
                agentName: EHyperLiquidAgentName.OneKeyAgent1,
                authorize: true,
              });
        await expect(result).rejects.toBe(error);
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(request).not.toHaveBeenCalled();
      },
    );

    it('preserves the original provider Error for builder approval', async () => {
      const { request, signMessage } = prepareExternalSigner();
      const error = Object.assign(new Error('Wallet rejected request'), {
        code: 4001,
      });
      signMessage.mockRejectedValueOnce(error);
      await service.setup(owner);
      await expect(
        service.approveBuilderFee({ builder: ADDRESS_A, maxFeeRate: '0.01%' }),
      ).rejects.toBe(error);
      expect(request).not.toHaveBeenCalled();
    });

    it.each(['before preparation', 'before signing'])(
      'rejects a withdrawal if the same external account changes address %s',
      async (stage) => {
        const { api, request, signMessage } = prepareExternalSigner();
        Object.assign(api.serviceHyperliquid, {
          updatePerpsConfigByServerSilently: async () => ({}),
        });
        if (stage === 'before signing') {
          api.serviceAccount.getAccount
            .mockResolvedValueOnce({ address: ADDRESS_A })
            .mockResolvedValue({ address: ADDRESS_B });
        } else {
          // The default returns A again, so a transient A → B → A switch must also fail.
          api.serviceAccount.getAccount.mockResolvedValueOnce({
            address: ADDRESS_B,
          });
        }
        await expect(
          service.withdraw({
            ...owner,
            amount: '10',
            destinationId: 'arbitrum',
            expectedRoute: 'bridge',
          }),
        ).rejects.toThrow(ETranslations.active_trading_account_changed__msg);
        expect(signMessage).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
      },
    );

    it('discards an injected signature after disconnect starts, even before the account is removed', async () => {
      const { api, request, signMessage } = prepareExternalSigner();
      const signature = createDeferred<string>();
      signMessage.mockReturnValueOnce(signature.promise);
      const result = service.setAbstractionWithUserWallet({
        ...owner,
        abstraction: 'unifiedAccount',
      });
      await flush();
      const watch = api.serviceDappSide.onAccountDisconnect;
      expect(watch).toHaveBeenCalledWith(accountId, expect.any(Function));
      const [, disconnect] = watch.mock.calls[0];
      disconnect();
      await expect(result).rejects.toThrow(
        ETranslations.global_connet_error_try_again,
      );
      signature.resolve(`0x${'11'.repeat(64)}1b`);
      await flush();
      expect(watch.mock.results[0].value).toHaveBeenCalledTimes(1);
      expect(request).not.toHaveBeenCalled();
    });

    it('stops an injected wallet signature when the provider disconnects', async () => {
      const { request, signMessage } = prepareExternalSigner();
      signMessage.mockRejectedValueOnce({
        code: 4900,
        message: 'Disconnected',
      });
      await expect(
        service.setAbstractionWithUserWallet({
          ...owner,
          abstraction: 'unifiedAccount',
        }),
      ).rejects.toThrow(ETranslations.global_connet_error_try_again);
      expect(request).not.toHaveBeenCalled();
    });
  });

  it('stops enable-trading signing when the selection changes during signer address lookup', async () => {
    const { request, signMessage } = prepareSignerLookup(ADDRESS_B);
    const result = await service
      .setAbstractionWithUserWallet({
        userAccountId: ADDRESS_A,
        userAddress: ADDRESS_A,
        checkSeq: 1,
        abstraction: 'unifiedAccount',
      })
      .catch((error: unknown) => error);
    expect([signMessage.mock.calls.length, request.mock.calls.length]).toEqual([
      0, 0,
    ]);
    expect(result).toMatchObject({ message: accountChangedMessage });
  });

  it.each([
    ["hd-1--m/44'/60'/0'/0/0", true],
    ['imported--60--test', true],
    ['hw-1--0', false],
    ['external--60--test', false],
  ] as const)(
    'only auto-retries approveAgent pending removal for software wallets (%s -> retry=%s)',
    async (accountId, shouldRetry) => {
      const { api, request, signMessage } = prepareSignerLookup(ADDRESS_A);
      mockActiveAccountState.value = { accountId, accountAddress: ADDRESS_A };
      api.serviceAccount.getAccount
        .mockReset()
        .mockResolvedValue({ address: ADDRESS_A });
      let savedCredential:
        | {
            userAddress: string;
            agentAddress: string;
            agentName: EHyperLiquidAgentName;
            validUntil: number;
          }
        | undefined;
      const checker = createAccountChecker(
        Object.assign(api, {
          servicePassword: {
            ensureHyperLiquidAgentPasswordSessionReady: jest.fn(),
            encodeSensitiveText: jest.fn().mockResolvedValue('encoded'),
          },
          serviceAccount: Object.assign(api.serviceAccount, {
            getWallet: jest
              .fn()
              .mockResolvedValue({ id: 'w-1', firstEvmAddress: ADDRESS_A }),
            getDBAccount: jest.fn().mockResolvedValue(undefined),
            getHyperLiquidAgentCredentialInfo: jest.fn(
              async () => savedCredential,
            ),
            addOrUpdateHyperLiquidAgentCredential: jest.fn(
              async (input: {
                userAddress: string;
                agentAddress: string;
                agentName: EHyperLiquidAgentName;
                validUntil: number;
              }) => {
                savedCredential = input;
                return { credentialId: 'cred-1' };
              },
            ),
          }),
        }),
      );
      mockTradingPrerequisites(checker);
      mockUserSettings = { signingModeByAddress: { [ADDRESS_A]: 'main' } };
      mockExtraAgents.mockResolvedValue([]);
      const wait = jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      const pendingRemoval = {
        status: 'err',
        response: 'User has pending agent removal',
      };
      request.mockResolvedValueOnce(pendingRemoval).mockResolvedValueOnce({
        status: 'ok',
        response: { type: 'default' },
      });
      const action = checker.enableTrading({
        accountId,
        accountAddress: ADDRESS_A,
        mode: 'agent',
      });
      if (shouldRetry) {
        await expect(action).resolves.toBeDefined();
        expect(signMessage).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenCalledTimes(2);
        expect(wait.mock.calls).toEqual([[500]]);
      } else {
        await expect(action).rejects.toMatchObject({
          response: pendingRemoval,
        });
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledTimes(1);
        expect(wait).not.toHaveBeenCalled();
      }
      wait.mockRestore();
    },
  );

  it.each([
    [
      'the selected wallet ID changes',
      ADDRESS_B,
      ADDRESS_A,
      accountChangedMessage,
    ],
    [
      'the actual signer address differs',
      ADDRESS_A,
      ADDRESS_B,
      ETranslations.perp_agent_signer_mismatch__msg,
    ],
  ] as const)(
    'keeps the trading client when revocation is blocked because %s',
    async (_label, accountId, signerAddress, expectedMessage) => {
      const { api, request, signMessage } = prepareSignerLookup(
        ADDRESS_A,
        accountId,
        signerAddress,
      );
      const { agentName, agentAddress, validUntil } = credentialFor(ADDRESS_A);
      mockExtraAgents.mockResolvedValue([
        { name: agentName, address: agentAddress, validUntil },
      ]);
      const getOnekeyWallet = jest.spyOn(
        api.serviceHyperliquidWallet,
        'getOnekeyWallet',
      );
      const checker = createAccountChecker(api);
      jest
        .spyOn(checker, 'checkPerpsAccountStatus')
        .mockResolvedValue(undefined);
      const exchange = service as unknown as { exchangeClient: ExchangeClient };
      const tradingClient = exchange.exchangeClient;
      await expect(
        checker.revokeExtraAgent({
          accountId: ADDRESS_A,
          accountAddress: ADDRESS_A,
          agentName,
          agentAddress,
        }),
      ).rejects.toThrow(expectedMessage);
      expect(getOnekeyWallet).toHaveBeenCalledWith({
        userAccountId: ADDRESS_A,
        expectedUserAddress: ADDRESS_A,
        assertBeforeSign: expect.any(Function),
        verifyAgentApproval: expect.any(Function),
      });
      expect(api.serviceAccount.getAccount).toHaveBeenCalledTimes(2);
      expect(signMessage).not.toHaveBeenCalled();
      expect(request).not.toHaveBeenCalled();
      expect(exchange.exchangeClient).toBe(tradingClient);
    },
  );

  it('rejects pending agent revocation before signing when the app locks', async () => {
    const { api, request, signMessage } = prepareSignerLookup(ADDRESS_A);
    const checker = createAccountChecker(api);
    api.serviceAccount.getAccount
      .mockReset()
      .mockResolvedValueOnce({ address: ADDRESS_A })
      .mockImplementationOnce(async () => {
        await checker.disposeExchangeClients();
        return { address: ADDRESS_A };
      });
    const { agentName, agentAddress, validUntil } = credentialFor(ADDRESS_A);
    mockExtraAgents
      .mockResolvedValueOnce([
        { name: agentName, address: agentAddress, validUntil },
      ])
      .mockResolvedValue([]);

    const result = await checker
      .revokeExtraAgent({
        accountId: ADDRESS_A,
        accountAddress: ADDRESS_A,
        agentName,
        agentAddress,
      })
      .catch((error: unknown) => error);

    expect(api.serviceAccount.getAccount).toHaveBeenCalledTimes(2);
    expect([signMessage.mock.calls.length, request.mock.calls.length]).toEqual([
      0, 0,
    ]);
    expect(result).toMatchObject({ message: accountChangedMessage });
  });

  describe('pending agent removal', () => {
    const pendingRemoval = {
      status: 'err',
      response: 'User has pending agent removal',
    };
    const hd = "hd-1--m/44'/60'/0'/0/0";
    const { agentName, agentAddress, validUntil } = credentialFor(ADDRESS_A);
    const row = { name: agentName, address: agentAddress, validUntil };

    function prepareRemoval(accountId = hd) {
      const { api, request, signMessage } = prepareSignerLookup(ADDRESS_A);
      mockActiveAccountState.value = { accountId, accountAddress: ADDRESS_A };
      api.serviceAccount.getAccount
        .mockReset()
        .mockResolvedValue({ address: ADDRESS_A });
      const checker = createAccountChecker(api);
      jest
        .spyOn(checker, 'checkPerpsAccountStatus')
        .mockResolvedValue(undefined);
      const wait = jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      mockExtraAgents.mockResolvedValue([row]);
      request.mockResolvedValueOnce(pendingRemoval);
      const revoke = () =>
        checker.revokeExtraAgent({
          accountId,
          accountAddress: ADDRESS_A,
          agentName,
          agentAddress,
        });
      return { api, checker, revoke, request, signMessage, wait };
    }

    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    function prepareWalletConnectRemoval() {
      const removal = prepareRemoval('external--60--test');
      const topic = 'agent-session';
      const client = Object.assign(new EventEmitter(), {
        session: { keys: [topic] },
        core: { expirer: new EventEmitter() },
      });
      Object.assign(removal.api, {
        serviceWalletConnect: {
          dappSide: { getSharedClient: async () => client },
        },
      });
      removal.api.serviceAccount.getAccount.mockResolvedValue({
        address: ADDRESS_A,
        connectionInfo: { walletConnect: { topic } },
      });
      return { ...removal, client, topic };
    }

    it.each(['session_delete', 'expirer_deleted', 'account disconnected'])(
      'stops signing on %s for the matching WalletConnect session only',
      async (event) => {
        const { revoke, signMessage, request, client, topic } =
          prepareWalletConnectRemoval();
        const signature = createDeferred<string>();
        signMessage.mockReturnValueOnce(signature.promise);
        const result = revoke();
        await flush();
        expect(signMessage).toHaveBeenCalledTimes(1);
        client.emit('session_delete', { topic: 'other' });
        client.core.expirer.emit('expirer_deleted', { target: 'topic:other' });
        await flush();
        expect(client.listenerCount('session_delete')).toBe(1);
        if (event === 'session_delete') {
          client.emit(event, { topic });
        } else if (event === 'expirer_deleted') {
          client.session.keys = [];
          client.core.expirer.emit(event, { target: `topic:${topic}` });
        } else {
          jotaiDefaultStore.set(
            externalWalletDisconnectedAccountIdsAtom.atom(),
            {
              'external--60--test': true,
            },
          );
          jotaiDefaultStore.set(
            externalWalletDisconnectedAccountIdsAtom.atom(),
            {},
          );
        }
        await expect(result).rejects.toThrow(
          ETranslations.feedback_walletconnect_session_disconnected,
        );
        signature.resolve(`0x${'11'.repeat(64)}1b`);
        await flush();
        expect(request).not.toHaveBeenCalled();
        expect(client.listenerCount('session_delete')).toBe(0);
        expect(client.core.expirer.listenerCount('expirer_deleted')).toBe(0);
      },
    );

    it('stops monitoring the wallet once the revocation signature is accepted', async () => {
      const { revoke, request, client, topic } = prepareWalletConnectRemoval();
      request.mockReset().mockImplementation(async () => {
        expect(client.listenerCount('session_delete')).toBe(0);
        expect(client.core.expirer.listenerCount('expirer_deleted')).toBe(0);
        client.emit('session_delete', { topic });
        mockExtraAgents.mockResolvedValue([]);
        return approvalSuccess;
      });
      await expect(revoke()).resolves.toBeUndefined();
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('handles a disconnect rejection before the session deletion event', async () => {
      const { revoke, signMessage, request, client } =
        prepareWalletConnectRemoval();
      signMessage.mockRejectedValueOnce({
        code: 6000,
        message: 'User disconnected.',
      });
      await expect(revoke()).rejects.toThrow(
        ETranslations.feedback_walletconnect_session_disconnected,
      );
      expect(client.listenerCount('session_delete')).toBe(0);
      expect(request).not.toHaveBeenCalled();
    });

    it('keeps a wallet rejection distinct from a disconnect', async () => {
      const { revoke, signMessage, request, client } =
        prepareWalletConnectRemoval();
      const rejection = Object.assign(new Error('User rejected'), {
        code: 4001,
      });
      signMessage.mockRejectedValueOnce(rejection);
      await expect(revoke()).rejects.toBe(rejection);
      expect(client.listenerCount('session_delete')).toBe(0);
      expect(request).not.toHaveBeenCalled();
    });

    it('discards a signature that arrives past the deadline before timers resume', async () => {
      jest.useFakeTimers();
      const { revoke, signMessage, request, client } =
        prepareWalletConnectRemoval();
      signMessage.mockImplementationOnce(async () => {
        jest.setSystemTime(Date.now() + 121_000);
        return `0x${'11'.repeat(64)}1b`;
      });
      await expect(revoke()).rejects.toThrow(
        ETranslations.communication_timeout,
      );
      expect(client.listenerCount('session_delete')).toBe(0);
      expect(request).not.toHaveBeenCalled();
    });

    it('times out an external revocation, releases the lock and ignores a late signature', async () => {
      jest.useFakeTimers();
      const { revoke, signMessage, request } =
        prepareRemoval('external--60--test');
      const signature = createDeferred<string>();
      signMessage.mockReturnValueOnce(signature.promise);
      const result = revoke();
      await jest.advanceTimersByTimeAsync(119_999);
      expect(signMessage).toHaveBeenCalledTimes(1);
      await Promise.all([
        expect(result).rejects.toThrow(ETranslations.communication_timeout),
        jest.advanceTimersByTimeAsync(1),
      ]);
      signature.resolve(`0x${'11'.repeat(64)}1b`);
      await jest.advanceTimersByTimeAsync(0);
      expect(request).not.toHaveBeenCalled();
      mockExtraAgents.mockResolvedValue([]);
      await expect(revoke()).rejects.toThrow(
        ETranslations.perp_active_agent_changed__msg,
      );
      expect(signMessage).toHaveBeenCalledTimes(1);
      expect(request).not.toHaveBeenCalled();
    });

    it.each([hd, 'imported--60--test'])(
      'rechecks the target and confirms removal after a transient rejection for %s',
      async (accountId) => {
        const { revoke, request, signMessage, wait } =
          prepareRemoval(accountId);
        mockExtraAgents
          .mockResolvedValueOnce([row])
          .mockResolvedValueOnce([row])
          .mockResolvedValueOnce([row])
          .mockResolvedValueOnce([row])
          .mockResolvedValue([]);
        await expect(revoke()).resolves.toBeUndefined();
        expect(wait.mock.calls).toEqual([[500]]);
        expect(signMessage).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenCalledTimes(2);
        expect(mockExtraAgents).toHaveBeenCalledTimes(5);
      },
    );

    it.each([hd, 'hw-1--0', 'external--60--test'])(
      'withholds the signature if the named grant changes during confirmation for %s',
      async (accountId) => {
        const { revoke, request, signMessage } = prepareRemoval(accountId);
        mockExtraAgents
          .mockResolvedValueOnce([row])
          .mockResolvedValue([{ ...row, address: ADDRESS_B }]);
        await expect(revoke()).rejects.toThrow(
          ETranslations.perp_active_agent_changed__msg,
        );
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(request).not.toHaveBeenCalled();
      },
    );

    it.each(['lock', 'account', 'offline'])(
      'does not submit the signature after %s during the final grant lookup',
      async (change) => {
        const { checker, revoke, request, signMessage } = prepareRemoval();
        mockExtraAgents
          .mockResolvedValueOnce([row])
          .mockImplementationOnce(async () => {
            if (change === 'lock') await checker.disposeExchangeClients();
            if (change === 'account') selectAccount(ADDRESS_B);
            if (change === 'offline') throw new OneKeyLocalError('offline');
            return [row];
          });
        await expect(revoke()).rejects.toThrow(
          change === 'offline' ? 'offline' : accountChangedMessage,
        );
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(request).not.toHaveBeenCalled();
      },
    );

    it('returns the last rejection after a bounded number of attempts', async () => {
      const { revoke, request, wait } = prepareRemoval();
      request.mockResolvedValue(pendingRemoval);
      await expect(revoke()).rejects.toMatchObject({
        response: pendingRemoval,
      });
      expect(request).toHaveBeenCalledTimes(5);
      expect(wait).toHaveBeenCalledTimes(4);
    });

    it.each(['hw-1--0', 'qr-1--0', 'external--60--test'])(
      'never retries a device or external signature for %s',
      async (accountId) => {
        const { revoke, request, signMessage, wait } =
          prepareRemoval(accountId);
        await expect(revoke()).rejects.toMatchObject({
          response: pendingRemoval,
        });
        expect(request).toHaveBeenCalledTimes(1);
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(wait).not.toHaveBeenCalled();
      },
    );

    it('does not replay a request when only the transport error text matches', async () => {
      const { revoke, request, wait } = prepareRemoval();
      const error = new Error(pendingRemoval.response);
      request.mockReset().mockRejectedValueOnce(error);
      await expect(revoke()).rejects.toBe(error);
      expect(request).toHaveBeenCalledTimes(1);
      expect(wait).not.toHaveBeenCalled();
    });

    it.each(['account', 'session', 'replacement'] as const)(
      'does not sign again after a change to the %s during the wait',
      async (change) => {
        const { checker, revoke, request, signMessage, wait } =
          prepareRemoval();
        wait.mockImplementationOnce(async () => {
          if (change === 'account') selectAccount(ADDRESS_B);
          if (change === 'session') await checker.disposeExchangeClients();
          if (change === 'replacement')
            mockExtraAgents.mockResolvedValue([{ ...row, address: ADDRESS_B }]);
        });
        await expect(revoke()).rejects.toThrow(
          change === 'replacement'
            ? ETranslations.perp_active_agent_changed__msg
            : accountChangedMessage,
        );
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('reconciles the previewed address in the same slot after a lost receipt and concurrent refresh', async () => {
    selectAccount(ADDRESS_A);
    let saved = credentialFor(ADDRESS_A);
    const { agentName, agentAddress, validUntil } = saved;
    const account = { accountId: ADDRESS_A, accountAddress: ADDRESS_A };
    const rows = [
      { name: agentName, address: agentAddress, validUntil },
      { name: 'ThirdParty', address: ADDRESS_B, validUntil: null },
      { name: 'OtherAgent', address: ADDRESS_A, validUntil: null },
    ];
    const reachedList = createDeferred<void>();
    const resumeList = createDeferred<void>();
    mockExtraAgents.mockResolvedValue(rows).mockImplementationOnce(async () => {
      reachedList.resolve();
      await resumeList.promise;
      return rows;
    });
    mockAgentApprovalResponse.mockImplementationOnce(async (request) => {
      rows[0].address = request.agentAddress;
      throw Object.assign(new Error('Approval response timed out'), {
        name: 'HttpRequestError',
        request: { action: { type: 'approveAgent', ...request } },
      });
    });
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceAccount: {
        getHyperLiquidAgentCredentialInfo: async () => ({ ...saved }),
        addOrUpdateHyperLiquidAgentCredential: async (
          credential: typeof saved,
        ) => {
          saved = credential;
          return { credentialId: 'agent' };
        },
      },
      servicePassword: {
        ensureHyperLiquidAgentPasswordSessionReady: async () => {},
        encodeSensitiveText: async () => 'encoded-fixture',
      },
    };
    const checker = createAccountChecker(api);
    Object.assign(checker, {
      checkBuilderFeeStatus: jest.fn(),
      fetchUserAbstraction: async () => 'unifiedAccount',
    });
    const target = { ...account, agentName, agentAddress };
    const preview = await checker.prepareAgentRotation(target);
    const replacing = checker.rotateActiveAgent({ ...target, ...preview });
    await reachedList.promise;
    const refresh = checker.checkPerpsAccountStatus();
    await flush();
    resumeList.resolve();
    await Promise.all([replacing, refresh]);
    expect(mockAgentApprovalResponse).toHaveBeenCalledTimes(1);
    expect(mockAgentApprovalResponse).toHaveBeenCalledWith({
      agentName: `${agentName} valid_until ${saved.validUntil}`,
      agentAddress: preview.nextAgentAddress,
    });
    expect(saved.agentAddress).toBe(preview.nextAgentAddress);
    const active = await checker.getActiveAgentInfo(account);
    expect(active?.agentAddress).toBe(preview.nextAgentAddress);
  });

  it('saves an accepted replacement credential when confirmation never sees the new address', async () => {
    selectAccount(ADDRESS_A);
    let saved = credentialFor(ADDRESS_A);
    const { agentName, agentAddress, validUntil } = saved;
    mockExtraAgents.mockResolvedValue([
      { name: agentName, address: agentAddress, validUntil },
    ]);
    const api = {
      ...backgroundApi,
      serviceHyperliquidExchange: service,
      serviceAccount: {
        getHyperLiquidAgentCredentialInfo: async () => ({ ...saved }),
        addOrUpdateHyperLiquidAgentCredential: async (
          credential: typeof saved,
        ) => {
          saved = credential;
          return { credentialId: 'agent' };
        },
      },
      servicePassword: {
        ensureHyperLiquidAgentPasswordSessionReady: async () => {},
        encodeSensitiveText: async () => 'encoded-fixture',
      },
    };
    const checker = createAccountChecker(api);
    jest.spyOn(checker, 'checkPerpsAccountStatus').mockResolvedValue(undefined);
    const target = {
      accountId: ADDRESS_A,
      accountAddress: ADDRESS_A,
      agentName,
      agentAddress,
    };
    const preview = await checker.prepareAgentRotation(target);

    jest.useFakeTimers();
    try {
      await Promise.all([
        expect(
          checker.rotateActiveAgent({ ...target, ...preview }),
        ).rejects.toThrow(ETranslations.perp_agent_replace_unconfirmed__msg),
        jest.advanceTimersByTimeAsync(10_000),
      ]);
    } finally {
      jest.useRealTimers();
    }
    expect(saved.agentAddress).toBe(preview.nextAgentAddress);
  });

  it('rejects a stale replacement token before signing', async () => {
    const { api, request, signMessage } = prepareSignerLookup(ADDRESS_A);
    const credential = credentialFor(ADDRESS_A);
    const { agentName, agentAddress, validUntil } = credential;
    mockExtraAgents.mockResolvedValue([
      { name: agentName, address: agentAddress, validUntil },
    ]);
    const rotationApi = {
      ...api,
      serviceAccount: {
        ...api.serviceAccount,
        getHyperLiquidAgentCredentialInfo: async () => ({ ...credential }),
      },
      servicePassword: {
        ensureHyperLiquidAgentPasswordSessionReady: async () => {},
      },
    };
    const checker = createAccountChecker(rotationApi);
    jest.spyOn(checker, 'checkPerpsAccountStatus').mockResolvedValue(undefined);
    const target = {
      accountId: ADDRESS_A,
      accountAddress: ADDRESS_A,
      agentName,
      agentAddress,
    };
    const stale = await checker.prepareAgentRotation(target);
    await checker.prepareAgentRotation(target);
    await expect(
      checker.rotateActiveAgent({ ...target, ...stale }),
    ).rejects.toThrow(ETranslations.perp_agent_request_expired__msg);
    expect(signMessage).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('dispatches a cancellation for A once if only the selection changes to B during preparation', async () => {
    jest
      .spyOn(
        service as unknown as { _buildLogContext: () => Promise<object> },
        '_buildLogContext',
      )
      .mockImplementationOnce(async () => {
        mockActiveAccountState.value = { accountAddress: ADDRESS_B };
        return {};
      });
    await service.cancelOrder([{ assetId: 0, oid: 7 }], {
      expectedAccountAddress: ADDRESS_A,
    });
    expect(mockExchangeClients[0].cancel.mock.calls).toEqual([
      [{ cancels: [{ a: 0, o: 7 }] }],
    ]);
  });

  it.each(['order', 'twap'] as const)(
    'rejects stale %s cancellation when background has already switched accounts',
    async (kind) => {
      await switchTo(ADDRESS_B);
      const options = { expectedAccountAddress: ADDRESS_A };
      const pending =
        kind === 'order'
          ? service.cancelOrder([{ assetId: 0, oid: 7 }], options)
          : service.cancelTwapOrder({ assetId: 0, twapId: 7 }, options);
      await expect(pending).rejects.toThrow(accountChangedMessage);
      for (const client of mockExchangeClients) {
        expect(client.cancel).not.toHaveBeenCalled();
        expect(client.twapCancel).not.toHaveBeenCalled();
      }
    },
  );

  it('signs an add-position order with the confirmed account', async () => {
    await service.placeOrderByCoin(addPositionParams);

    expect(mockExchangeClients).toHaveLength(1);
    expect(mockExchangeClients[0].userAddress).toBe(ADDRESS_A);
    expect(mockExchangeClients[0].order).toHaveBeenCalledTimes(1);
  });

  it('rejects an add-position order when the account switches during the metadata lookup', async () => {
    const meta = createDeferred<typeof symbolMeta>();
    getSymbolMeta.mockReturnValueOnce(meta.promise);

    const pending = service.placeOrderByCoin(addPositionParams);
    await flush();
    expect(getSymbolMeta).toHaveBeenCalledTimes(1);

    await switchTo(ADDRESS_B);
    meta.resolve(symbolMeta);

    await expect(pending).rejects.toThrow(accountChangedMessage);
    expect(mockExchangeClients.map((client) => client.userAddress)).toEqual([
      ADDRESS_A,
      ADDRESS_B,
    ]);
    expect(orderCalls()).toBe(0);
  });

  it('rejects a chase amendment when the account switches during the metadata lookup', async () => {
    const meta = createDeferred<typeof symbolMeta>();
    getSymbolMeta.mockReturnValueOnce(meta.promise);

    const pending = service.amendOrderPriceByOid(chaseParams);
    await flush();
    expect(getSymbolMeta).toHaveBeenCalledTimes(1);

    await switchTo(ADDRESS_B);
    meta.resolve(symbolMeta);

    await expect(pending).rejects.toThrow(accountChangedMessage);
    expect(modifyCalls()).toBe(0);
  });

  it('binds a plain order open to the account that was active when it started', async () => {
    const universe = createDeferred<typeof tradingUniverse>();
    getTradingUniverse.mockReturnValueOnce(universe.promise);

    const pending = service.orderOpen({
      assetId: 0,
      isBuy: true,
      size: '0.1',
      price: '100',
      type: 'limit',
      tif: 'Gtc',
    });
    await flush();
    expect(getTradingUniverse).toHaveBeenCalledTimes(1);

    await switchTo(ADDRESS_B);
    universe.resolve(tradingUniverse);

    await expect(pending).rejects.toThrow(accountChangedMessage);
    expect(orderCalls()).toBe(0);
  });
});
