/** @jest-environment jsdom */

import React from 'react';

import { act, render, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import { Dialog, Toast } from '@onekeyhq/components';
import type { IPerpsActiveTwapOrder } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions';
import {
  ProviderJotaiContextHyperliquid,
  perpsActiveOpenOrdersAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import type { IPerpsBboWithLocalReceivedAt } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/l2BookUtils';
import type { IBackgroundApi } from '@onekeyhq/kit-bg/src/apis/IBackgroundApi';
import ServiceHyperliquidExchange from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange';
import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { hyperLiquidErrorResolver } from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { useOpenOrderActions } from './useOpenOrderActions';

let mockAddress = '0xabc';
let mockSkipOrderConfirm = true;
let mockConnected = false;
let mockNetworkReady = true;
let mockBbo: IPerpsBboWithLocalReceivedAt | null = null;
const mockBboListeners = new Set<() => void>();
const dialogInstance = {
  close: () => undefined,
  getForm: () => undefined,
  isExist: () => true,
  preventClose: jest.fn(),
};
const mockFetchBook = jest.fn<
  Promise<{
    coin?: string;
    levels: { px: string }[][];
    time: number;
  }>,
  [{ coin: string }]
>();
const mockCancel = jest.fn().mockResolvedValue(undefined);
const mockCancelTwap = jest.fn().mockResolvedValue(undefined);
const mockChase = jest.fn().mockResolvedValue(undefined);
const mockModify = jest.fn();
type IAmend = ServiceHyperliquidExchange['amendOrderPriceByOid'];
const mockAmend = jest.fn<ReturnType<IAmend>, Parameters<IAmend>>();
jest.mock('@nktkas/hyperliquid', () => ({
  HttpTransport: jest.fn(),
  ExchangeClient: jest.fn(() => ({ modify: mockModify })),
}));
jest.mock('ethersV6', () => ({ ethers: {} }));
const mockEnsure = jest.fn().mockResolvedValue(undefined);
const mockMeta = jest
  .fn<
    Promise<{ assetId: number; universe: { szDecimals: number } }>,
    unknown[]
  >()
  .mockResolvedValue({
    assetId: 12,
    universe: { szDecimals: 2 },
  });
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children: import('react').ReactNode }) =>
    createElement('div', undefined, children);
  return {
    Dialog: { show: jest.fn() },
    Toast: {
      error: jest.fn(),
      message: jest.fn(),
      success: jest.fn(),
      loading: jest.fn(),
    },
    Checkbox: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquidExchange: {
      amendOrderPriceByOid: (...args: Parameters<IAmend>) => mockAmend(...args),
    },
    serviceHyperliquid: {
      getSymbolMeta: (
        ...args: unknown[]
      ): Promise<{ assetId: number; universe: { szDecimals: number } }> =>
        mockMeta(...args),
      fetchL2BookByCoin: (params: { coin: string }) =>
        mockFetchBook(params).then((book) => ({ coin: params.coin, ...book })),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => {
  const { useSyncExternalStore } =
    jest.requireActual<typeof import('react')>('react');
  const subscribe = (listener: () => void) => {
    mockBboListeners.add(listener);
    return () => mockBboListeners.delete(listener);
  };
  return {
    useBboAtom: () => [useSyncExternalStore(subscribe, () => mockBbo)],
    useHyperliquidActions: () => ({
      current: {
        cancelOrder: mockCancel,
        cancelTwapOrder: mockCancelTwap,
        chaseOrder: mockChase,
      },
    }),
  };
});
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms')
  >('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms'),
  useGetBboForOrderPrice: () => () => mockBbo,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAccountAtom: {
    get: async () => ({ accountAddress: mockAddress }),
  },
  perpsActiveAccountStatusAtom: {
    get: async () => ({ canTrade: true, details: { agentOk: true } }),
  },
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockAddress }],
  usePerpsCustomSettingsAtom: () => [
    { skipOrderConfirm: mockSkipOrderConfirm },
  ],
}));
jest.mock('../../../hooks/useEnableTradingWithDepositFallback', () => ({
  useEnsureTradingEnabled: () => mockEnsure,
}));
jest.mock('../../../hooks/usePerpsMarketDataFreshness', () => ({
  getCurrentPerpsMarketDataFreshness: () => ({
    isReady: mockConnected && mockNetworkReady,
  }),
  usePerpsMarketDataFreshness: () => ({
    isReady: mockConnected && mockNetworkReady,
  }),
}));
jest.mock('../../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({
    children,
  }: {
    children: import('react').ReactNode;
  }) => children,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
const order: IPerpsFrontendOrder = {
  coin: 'BTC',
  oid: 7,
  side: 'B',
  orderType: 'Limit',
  tif: 'Gtc',
  isTrigger: false,
  reduceOnly: false,
  sz: '1',
  origSz: '1',
  limitPx: '99',
  isPositionTpsl: false,
  triggerCondition: '',
  triggerPx: '0',
  timestamp: 1,
  cloid: null,
  children: [],
};

function setBbo(
  bid: string,
  ask: string,
  coin = 'BTC',
  time = Date.now(),
  localReceivedAt = time,
) {
  mockBbo = {
    coin,
    time,
    localReceivedAt,
    bbo: [
      { px: bid, sz: '1', n: 1 },
      { px: ask, sz: '1', n: 1 },
    ],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFetchBook.mockReset().mockImplementation(async () => ({
    levels: [[{ px: '100' }], [{ px: '101' }]],
    time: Date.now(),
  }));
  mockAddress = '0xabc';
  mockSkipOrderConfirm = true;
  mockConnected = false;
  mockNetworkReady = true;
  mockBbo = null;
});

afterEach(() => jest.useRealTimers());

it('uses the REST ask on bypass when BBO is for another coin', async () => {
  mockConnected = true;
  setBbo('200', '201', 'ETH');
  const { result } = renderHook(() => useOpenOrderActions('0xabc', 'simple'));
  await act(async () =>
    result.current.handleChaseOrderPress({ ...order, side: 'A' }),
  );
  expect(mockFetchBook).toHaveBeenCalledWith({ coin: 'BTC' });
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({
      tradingUiMode: 'simple',
      coin: 'BTC',
      oid: 7,
      newPrice: '101',
      expectedAccountAddress: '0xabc',
    }),
  );
});

it('keeps the WS bid seen on the bypass tap through trading setup', async () => {
  mockConnected = true;
  setBbo('102', '103');
  mockEnsure.mockImplementationOnce(async () => setBbo('104', '105'));
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({
      tradingUiMode: 'pro',
      coin: 'BTC',
      oid: 7,
      newPrice: '102',
      expectedAccountAddress: '0xabc',
    }),
  );
  expect(mockFetchBook).not.toHaveBeenCalled();
});

describe('Chase exchange deadline', () => {
  const exchangeTime = 1_790_000_000_000;
  const previousScope = globalThis.$onekeyIsInBackground;
  const expiryError = () =>
    Object.assign(new Error('Action already expired'), {
      name: 'ApiRequestError',
      response: { status: 'err', response: 'Action already expired' },
    });

  beforeEach(async () => {
    jest.useFakeTimers({ now: exchangeTime + 2000 });
    globalThis.$onekeyIsInBackground = true;
    mockSkipOrderConfirm = false;
    const service = new ServiceHyperliquidExchange({
      backgroundApi: {
        serviceHyperliquid: { getSymbolMeta: mockMeta },
        serviceHyperliquidWallet: { getOnekeyWallet: async () => ({}) },
        simpleDb: {
          perp: {
            getPerpData: async () => ({}),
            getTradingUniverse: async () => ({ universesByDex: [] }),
            getSpotMeta: async () => ({ universes: [] }),
          },
        },
      } as unknown as IBackgroundApi,
    });
    await service.setup({ userAccountId: 'wallet', userAddress: '0xabc' });
    mockModify
      .mockReset()
      .mockResolvedValue({ status: 'ok', response: { type: 'default' } });
    mockAmend.mockImplementation(
      async (params: Parameters<typeof service.amendOrderPriceByOid>[0]) => {
        try {
          return await service.amendOrderPriceByOid(params);
        } catch (error) {
          throw toPlainErrorObject(error);
        }
      },
    );
  });

  async function openChase(
    placedOrder = order,
    mode: 'simple' | 'pro' = 'pro',
  ) {
    const store = createStore();
    store.set(perpsActiveOpenOrdersAtom(), {
      accountAddress: mockAddress,
      openOrders: [placedOrder],
      openOrdersByCoin: { BTC: [placedOrder] },
    });
    const { result } = renderHook(useHyperliquidActions, {
      wrapper: ({ children }) =>
        React.createElement(
          ProviderJotaiContextHyperliquid,
          { store },
          children,
        ),
    });
    mockChase.mockImplementation(result.current.current.chaseOrder);
    const page = renderHook(() => useOpenOrderActions(mockAddress, mode));
    await act(async () =>
      page.result.current.handleChaseOrderPress(placedOrder),
    );
  }

  afterEach(() => {
    hyperLiquidErrorResolver.updateLocales(undefined);
    globalThis.$onekeyIsInBackground = previousScope;
    mockChase.mockReset().mockResolvedValue(undefined);
  });

  it.each([
    ['WS', 'simple', 'B', '102'],
    ['REST', 'pro', 'A', '103'],
  ] as const)(
    'sends the rendered %s price and exchange deadline to modify',
    async (source, mode, side, price) => {
      mockConnected = source === 'WS';
      setBbo('100', '101', 'BTC', exchangeTime - 1, Date.now());
      mockFetchBook.mockResolvedValueOnce({
        levels: [[{ px: '102' }], [{ px: '103' }]],
        time: exchangeTime,
      });
      await openChase({ ...order, side }, mode);
      const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock
        .calls[0];
      const modal = render(renderContent);
      if (mockConnected) {
        act(() => {
          setBbo('102', '103', 'BTC', exchangeTime, Date.now());
          mockBboListeners.forEach((notify) => notify());
        });
        setBbo('104', '105', 'BTC', exchangeTime + 1, Date.now());
      }
      expect(modal.getByText(`$${price}`)).toBeTruthy();
      await act(async () => onConfirm?.(dialogInstance));
      expect(mockModify).toHaveBeenCalledWith(
        expect.objectContaining({
          order: expect.objectContaining({
            p: price,
            b: side === 'B',
            t: { limit: { tif: 'Alo' } },
          }),
        }),
        { expiresAfter: exchangeTime + 30_000 },
      );
    },
  );

  it.each([false, true])(
    'handles an exchange expiry once with skipOrderConfirm=%s',
    async (skip) => {
      mockConnected = true;
      mockSkipOrderConfirm = skip;
      setBbo('102', '103', 'BTC', exchangeTime, Date.now());
      hyperLiquidErrorResolver.updateLocales([
        {
          i18nKey: 'expiry',
          variables: [],
          rawMessage: 'Action already expired',
          localizedMessage: '请求已过期',
          matcher: { type: 'exact', value: 'Action already expired' },
        },
      ]);
      mockModify.mockRejectedValueOnce(expiryError());
      await openChase({ ...order, origSz: '2', sz: '0.75', reduceOnly: true });
      if (skip) {
        expect(mockModify).toHaveBeenCalledTimes(1);
        expect(Toast.error).toHaveBeenCalledWith({
          title: 'current_best_price_unavailable__msg',
        });
        expect(Toast.error).toHaveBeenCalledTimes(1);
        expect(Toast.success).not.toHaveBeenCalled();
        expect(Dialog.show).not.toHaveBeenCalled();
        return;
      }
      const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock
        .calls[0];
      const modal = render(renderContent);
      expect(modal.getByText('$102')).toBeTruthy();
      setBbo('104', '105', 'BTC', exchangeTime + 1, Date.now());
      await act(async () => onConfirm?.(dialogInstance));
      expect(mockModify).toHaveBeenCalledTimes(1);
      expect(dialogInstance.preventClose).toHaveBeenCalledTimes(1);
      expect(modal.getByText('$104')).toBeTruthy();
      expect(Toast.message).toHaveBeenCalledTimes(1);
      expect(Toast.error).not.toHaveBeenCalled();
      expect(Toast.success).not.toHaveBeenCalled();
      await act(async () => onConfirm?.(dialogInstance));
      expect(mockModify).toHaveBeenCalledTimes(2);
      expect(mockModify).toHaveBeenLastCalledWith(
        expect.objectContaining({
          order: expect.objectContaining({ p: '104', s: '0.75', r: true }),
        }),
        { expiresAfter: exchangeTime + 1 + 30_000 },
      );
      expect(dialogInstance.preventClose).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['SDK response', 'REST refresh'] as const)(
    'discards expiry recovery when the dialog closes during the %s',
    async (stage) => {
      mockConnected = true;
      setBbo('102', '103', 'BTC', exchangeTime, Date.now());
      await openChase();
      const [{ renderContent, onConfirm, onCloseStart }] = jest.mocked(
        Dialog.show,
      ).mock.calls[0];
      render(renderContent);
      mockModify.mockImplementationOnce(async () => {
        if (stage === 'SDK response') onCloseStart?.();
        throw expiryError();
      });
      mockFetchBook.mockImplementationOnce(async () => {
        if (stage === 'REST refresh') onCloseStart?.();
        throw new OneKeyLocalError('Book unavailable');
      });
      await act(async () => onConfirm?.(dialogInstance));
      expect(mockModify).toHaveBeenCalledTimes(1);
      expect(mockFetchBook).toHaveBeenCalledTimes(
        stage === 'SDK response' ? 0 : 1,
      );
      expect(Toast.error).not.toHaveBeenCalled();
      expect(Toast.message).not.toHaveBeenCalled();
    },
  );
});

it('rejects a REST book for another coin before trading setup', async () => {
  mockFetchBook.mockResolvedValueOnce({
    coin: 'ETH',
    levels: [[{ px: '200' }], [{ px: '201' }]],
    time: Date.now(),
  });
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  expect(mockEnsure).not.toHaveBeenCalled();
  expect(mockChase).not.toHaveBeenCalled();
  expect(Toast.error).toHaveBeenCalledWith({
    title: 'current_best_price_unavailable__msg',
  });
});

it('does not submit when dismissal starts during trading setup, even before the dialog unmounts', async () => {
  mockSkipOrderConfirm = false;
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm, onCloseStart }] = jest.mocked(Dialog.show)
    .mock.calls[0];
  render(renderContent);
  mockEnsure.mockImplementationOnce(async () => onCloseStart?.());
  await act(async () => onConfirm?.(dialogInstance));
  expect(mockEnsure).toHaveBeenCalledTimes(1);
  expect(mockChase).not.toHaveBeenCalled();
});

it('uses REST for bypass when the connected BBO has expired', async () => {
  mockConnected = true;
  const receivedAt = Date.now() - PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS - 1;
  setBbo('90', '91', 'BTC', receivedAt);
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({ newPrice: '100' }),
  );
  expect(mockFetchBook).toHaveBeenCalledWith({
    coin: 'BTC',
  });
});

it.each([1, PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1])(
  'keeps the rendered REST quote when WS repeats its timestamp after %i ms',
  async (age) => {
    jest.useFakeTimers();
    mockSkipOrderConfirm = false;
    mockConnected = true;
    const restTime = Date.now();
    const { result } = renderHook(() => useOpenOrderActions('0xabc'));
    await act(async () => result.current.handleChaseOrderPress(order));
    const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock
      .calls[0];
    const modal = render(renderContent);
    expect(modal.getByText('$100')).toBeTruthy();

    jest.advanceTimersByTime(age);
    act(() => {
      setBbo('102', '103', 'BTC', restTime, Date.now());
      mockBboListeners.forEach((notify) => notify());
    });
    expect(modal.queryByText('$102')).toBeNull();
    expect(modal.getByText('$100')).toBeTruthy();
    mockEnsure.mockImplementationOnce(async () => {
      mockConnected = false;
    });
    if (age > PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS) {
      await act(async () => onConfirm?.(dialogInstance));
      expect(mockChase).not.toHaveBeenCalled();
      expect(dialogInstance.preventClose).toHaveBeenCalledTimes(1);
    }

    await act(async () => onConfirm?.(dialogInstance));
    const submittedTime =
      age > PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS ? Date.now() : restTime;
    expect(mockChase).toHaveBeenCalledWith(
      expect.objectContaining({
        newPrice: '100',
        expiresAfter: submittedTime + PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS,
      }),
    );
  },
);

it('keeps a newer REST target visible when an older BBO reaches the dialog', async () => {
  mockSkipOrderConfirm = false;
  mockConnected = true;
  const restTime = Date.now();
  setBbo('90', '91', 'ETH');
  mockFetchBook.mockImplementationOnce(async () => {
    const staleTime = restTime - PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS - 1;
    setBbo('90', '91', 'BTC', staleTime);
    return {
      levels: [[{ px: '100' }], [{ px: '101' }]],
      time: restTime,
    };
  });
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$100')).toBeTruthy();
  act(() => {
    setBbo('92', '93', 'BTC', restTime - 1, Date.now());
    mockBboListeners.forEach((notify) => notify());
  });
  expect(modal.getByText('$100')).toBeTruthy();
  expect(modal.queryByText('$92')).toBeNull();
  await act(async () => {
    await onConfirm?.(dialogInstance);
  });
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({ newPrice: '100' }),
  );
});

it('refreshes an expired inactive-market quote and waits for another confirm', async () => {
  jest.useFakeTimers();
  mockSkipOrderConfirm = false;
  mockConnected = true;
  setBbo('200', '201', 'ETH');
  const { result } = renderHook(() => useOpenOrderActions('0xabc', 'simple'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$100')).toBeTruthy();

  jest.advanceTimersByTime(PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1);
  let resolveBook:
    | ((book: Awaited<ReturnType<typeof mockFetchBook>>) => void)
    | undefined;
  mockFetchBook.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveBook = resolve;
      }),
  );
  let pending: void | Promise<void>;
  await act(async () => {
    pending = onConfirm?.(dialogInstance);
  });
  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).not.toHaveBeenCalled();
  expect(mockFetchBook).toHaveBeenCalledTimes(2);
  expect(mockFetchBook).toHaveBeenLastCalledWith({
    coin: 'BTC',
  });

  await act(async () => {
    resolveBook?.({
      levels: [[{ px: '110' }], [{ px: '111' }]],
      time: Date.now(),
    });
    await pending;
  });
  expect(modal.getByText('$110')).toBeTruthy();
  expect(mockChase).not.toHaveBeenCalled();
  expect(dialogInstance.preventClose).toHaveBeenCalled();
  expect(Toast.message).toHaveBeenCalledTimes(1);

  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledTimes(1);
  expect(mockChase).toHaveBeenCalledWith({
    tradingUiMode: 'simple',
    coin: 'BTC',
    oid: 7,
    newPrice: '110',
    expiresAfter: Date.now() + PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS,
    expectedAccountAddress: '0xabc',
  });
});

it('requires a second confirm when the rendered WS quote has expired and a newer tick has yet to render', async () => {
  jest.useFakeTimers();
  mockSkipOrderConfirm = false;
  mockConnected = true;
  setBbo('101', '102');
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () =>
    result.current.handleChaseOrderPress({ ...order, side: 'A' }),
  );
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$102')).toBeTruthy();

  jest.advanceTimersByTime(PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1);
  setBbo('111', '112');
  expect(modal.getByText('$102')).toBeTruthy();
  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).not.toHaveBeenCalled();
  expect(mockFetchBook).not.toHaveBeenCalled();
  expect(dialogInstance.preventClose).toHaveBeenCalled();
  expect(modal.getByText('$112')).toBeTruthy();

  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({ newPrice: '112' }),
  );
});

it('does not overwrite a newer rendered BBO with a late REST refresh', async () => {
  jest.useFakeTimers();
  mockSkipOrderConfirm = false;
  mockConnected = true;
  setBbo('200', '201', 'ETH');
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$100')).toBeTruthy();

  jest.advanceTimersByTime(PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1);
  const restTime = Date.now();
  let resolveBook:
    | ((book: Awaited<ReturnType<typeof mockFetchBook>>) => void)
    | undefined;
  mockFetchBook.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveBook = resolve;
      }),
  );
  let pending: void | Promise<void>;
  await act(async () => {
    pending = onConfirm?.(dialogInstance);
  });
  act(() => {
    jest.advanceTimersByTime(1);
    setBbo('110', '111');
    mockBboListeners.forEach((notify) => notify());
  });
  expect(modal.getByText('$110')).toBeTruthy();

  await act(async () => {
    resolveBook?.({
      levels: [[{ px: '108' }], [{ px: '109' }]],
      time: restTime,
    });
    await pending;
  });
  expect(modal.getByText('$110')).toBeTruthy();
  expect(mockChase).not.toHaveBeenCalled();
  expect(dialogInstance.preventClose).toHaveBeenCalledTimes(1);

  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({ newPrice: '110' }),
  );
});

it('does not resubmit an exchange-expired quote after a failed refresh', async () => {
  jest.useFakeTimers();
  mockSkipOrderConfirm = false;
  const restTime = Date.now();
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$100')).toBeTruthy();

  mockChase.mockResolvedValueOnce('expired');
  jest.advanceTimersByTime(1);
  mockFetchBook.mockResolvedValueOnce({
    levels: [[{ px: '90' }], [{ px: '91' }]],
    time: restTime,
  });
  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledTimes(1);
  expect(dialogInstance.preventClose).toHaveBeenCalledTimes(1);
  expect(Toast.error).toHaveBeenCalledWith({
    title: 'current_best_price_unavailable__msg',
  });
  expect(Toast.message).not.toHaveBeenCalled();
  expect(modal.getByText('$100')).toBeTruthy();

  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledTimes(1);
  expect(dialogInstance.preventClose).toHaveBeenCalledTimes(2);
  expect(modal.getByText('$100')).toBeTruthy();
  expect(Toast.message).toHaveBeenCalledWith({
    title: 'buy_error_quote_expired__msg',
  });

  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledTimes(2);
  expect(mockChase).toHaveBeenLastCalledWith(
    expect.objectContaining({
      newPrice: '100',
      expiresAfter: restTime + 1 + 30_000,
    }),
  );
});

it('rechecks the rendered quote after trading setup when background WS data has become stale', async () => {
  mockSkipOrderConfirm = false;
  mockConnected = true;
  setBbo('101', '102');
  const { result } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$101')).toBeTruthy();

  mockEnsure.mockImplementationOnce(async () => {
    mockNetworkReady = false;
  });
  mockFetchBook.mockImplementationOnce(async () => ({
    levels: [[{ px: '100' }], [{ px: '101' }]],
    time: Date.now() + 1,
  }));
  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).not.toHaveBeenCalled();
  expect(mockFetchBook).toHaveBeenCalledTimes(1);
  expect(dialogInstance.preventClose).toHaveBeenCalled();
  expect(modal.getByText('$100')).toBeTruthy();

  await act(async () => onConfirm?.(dialogInstance));
  expect(mockChase).toHaveBeenCalledWith(
    expect.objectContaining({ newPrice: '100' }),
  );
});

it('binds Chase confirmation to the displayed account before opening trading setup', async () => {
  mockSkipOrderConfirm = false;
  setBbo('200', '201');
  const { result, rerender } = renderHook(() => useOpenOrderActions('0xabc'));
  await act(async () => result.current.handleChaseOrderPress(order));
  const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock.calls[0];
  const modal = render(renderContent);
  expect(modal.getByText('$100')).toBeTruthy();
  expect(mockFetchBook).toHaveBeenCalledWith({
    coin: 'BTC',
  });
  mockAddress = '0xdef';
  rerender();
  await act(async () => {
    await onConfirm?.(dialogInstance);
  });
  expect(mockEnsure).not.toHaveBeenCalled();
  expect(mockChase).not.toHaveBeenCalled();
  expect(Toast.error).toHaveBeenCalled();
});

it.each([false, true])(
  'rejects a protected limit order with skipOrderConfirm=%s',
  async (skipOrderConfirm) => {
    mockSkipOrderConfirm = skipOrderConfirm;
    const { result } = renderHook(() => useOpenOrderActions('0xabc'));
    await act(async () =>
      result.current.handleChaseOrderPress({ ...order, isPositionTpsl: true }),
    );
    expect(Dialog.show).not.toHaveBeenCalled();
    expect(mockFetchBook).not.toHaveBeenCalled();
    expect(mockChase).not.toHaveBeenCalled();
  },
);

it.each(['simple', 'pro'] as const)(
  'routes cancellation in %s and blocks it after an account switch',
  async (tradingUiMode) => {
    const { result, rerender } = renderHook(() =>
      useOpenOrderActions('0xabc', tradingUiMode),
    );
    await act(async () => result.current.handleCancelOrder(order));
    expect(mockCancel).toHaveBeenCalledWith({
      tradingUiMode,
      orders: [{ assetId: 12, oid: 7 }],
      expectedAccountAddress: '0xabc',
    });
    mockCancel.mockClear();
    let finishSetup: (() => void) | undefined;
    mockEnsure.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSetup = resolve;
        }),
    );
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = result.current.handleCancelOrder(order);
    });
    mockAddress = '0xdef';
    rerender();
    await act(async () => {
      finishSetup?.();
      await pending;
    });
    expect(mockCancel).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalled();
  },
);

it('binds TWAP cancellation to the displayed account and rejects a stale callback', async () => {
  mockAddress = '0xabc';
  const twapOrder = {
    twapId: 9,
    dex: '',
    state: {
      coin: 'BTC',
      executedNtl: '0',
      executedSz: '0',
      minutes: 5,
      randomize: false,
      reduceOnly: false,
      side: 'B',
      sz: '1',
      timestamp: 1,
      user: '0xabc',
      stopPx: null,
      trigger: null,
    },
  } satisfies IPerpsActiveTwapOrder;
  const { result, rerender } = renderHook(() => useOpenOrderActions('0xabc'));
  const cancel = result.current.handleCancelTwapOrder;
  await act(async () => cancel(twapOrder));
  expect(mockCancelTwap).toHaveBeenCalledWith({
    assetId: 12,
    twapId: 9,
    expectedAccountAddress: '0xabc',
  });
  mockCancelTwap.mockClear();
  mockAddress = '0xdef';
  rerender();
  await act(async () => cancel(twapOrder));
  expect(mockCancelTwap).not.toHaveBeenCalled();
});
