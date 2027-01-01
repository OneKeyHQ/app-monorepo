/** @jest-environment jsdom */

import * as React from 'react';

import { act, render, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import { Dialog, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions';
import {
  ProviderJotaiContextHyperliquid,
  perpsActiveOpenOrdersAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import type { IPerpsBboWithLocalReceivedAt } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/l2BookUtils';
import { atom as mockAtom } from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
import type ServiceHyperliquidExchange from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange';
import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { hyperLiquidErrorResolver } from '@onekeyhq/shared/src/utils/hyperLiquidErrorResolver';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  createPerpsTestExchange,
  perpsTestSdk,
} from '../../../__fixtures__/perpsTestExchange';

import { useOpenOrderActions } from './useOpenOrderActions';

let mockAddress = '0xabc';
let mockSkipOrderConfirm = true;
let mockConnected = false;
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
const mockChase = jest.fn().mockResolvedValue(undefined);
const mockCaptureSigner = jest.fn();
const mockCancel = jest.fn().mockResolvedValue(undefined);
const mockCancelTwap = jest.fn().mockResolvedValue(undefined);
const mockModify = perpsTestSdk.modify;
type IAmend = ServiceHyperliquidExchange['amendOrderPriceByOid'];
const mockAmend = jest.fn<ReturnType<IAmend>, Parameters<IAmend>>();
jest.mock(
  '@nktkas/hyperliquid',
  () =>
    jest.requireActual<
      typeof import('../../../__fixtures__/perpsTestExchange')
    >('../../../__fixtures__/perpsTestExchange').perpsTestSdkModule,
);
jest.mock('ethersV6', () => ({ ethers: {} }));
const mockEnsure = jest.fn().mockResolvedValue(undefined);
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
      getSymbolMeta: async () => ({ assetId: 12, universe: { szDecimals: 2 } }),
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
        chaseOrder: mockChase,
        captureOrderSigner: mockCaptureSigner,
        cancelOrder: mockCancel,
        cancelTwapOrder: mockCancelTwap,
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
    atom: () => mockAtom({ accountId: 'wallet', accountAddress: mockAddress }),
    get: async () => ({ accountAddress: mockAddress }),
  },
  perpsActiveAccountStatusAtom: {
    atom: () => mockAtom({ details: { signingMode: 'main' } }),
    get: async () => ({
      canTrade: true,
      details: { signingMode: 'main', agentOk: false },
    }),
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
    isReady: mockConnected,
  }),
  usePerpsMarketDataFreshness: () => ({
    isReady: mockConnected,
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
  mockBbo = null;
});

afterEach(() => jest.useRealTimers());

it.each(['limit', 'twap'])(
  'keeps the %s cancellation signer across trading setup',
  async (kind) => {
    const signer = { accountId: 'wallet', mode: 'agent' };
    mockCaptureSigner.mockReturnValue(signer);
    mockEnsure.mockImplementationOnce(async () => {
      mockCaptureSigner.mockReturnValue({ ...signer, mode: 'main' });
    });
    const { result } = renderHook(() => useOpenOrderActions(mockAddress));
    if (kind === 'limit') {
      await result.current.handleCancelOrder(order);
    } else {
      await result.current.handleCancelTwapOrder({
        twapId: 7,
        state: {
          user: '0xabc',
          coin: 'BTC',
          side: 'B',
          sz: '1',
          executedSz: '0',
          executedNtl: '0',
          minutes: 5,
          randomize: false,
          reduceOnly: false,
          timestamp: 1,
          trigger: null,
          stopPx: null,
        },
      });
    }
    expect(kind === 'limit' ? mockCancel : mockCancelTwap).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedAccountAddress: mockAddress,
        expectedSigner: signer,
      }),
    );
  },
);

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
    mockCaptureSigner.mockReturnValue({ accountId: 'wallet', mode: 'main' });
    const service = createPerpsTestExchange(
      backgroundApiProxy.serviceHyperliquid,
    );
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
      const placedSize = '0.75';
      await openChase(
        { ...order, side, sz: placedSize, reduceOnly: true },
        mode,
      );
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
            s: placedSize,
            r: true,
            b: side === 'B',
            t: { limit: { tif: 'Alo' } },
          }),
        }),
        { expiresAfter: exchangeTime + 30_000 },
      );
    },
  );

  it.each([true, false])(
    'keeps the original signer through Chase pricing with skipOrderConfirm=%s',
    async (skip) => {
      mockSkipOrderConfirm = skip;
      const signer = { accountId: 'wallet', mode: 'agent' };
      mockCaptureSigner.mockReturnValue(signer);
      mockFetchBook.mockImplementationOnce(async () => {
        mockCaptureSigner.mockReturnValue({ ...signer, mode: 'main' });
        return {
          levels: [[{ px: '100' }], [{ px: '101' }]],
          time: exchangeTime,
        };
      });
      await openChase();
      if (!skip) {
        const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock
          .calls[0];
        render(renderContent);
        jest.advanceTimersByTime(PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1);
        await act(async () => onConfirm?.(dialogInstance));
        expect(mockAmend).not.toHaveBeenCalled();
        await act(async () => onConfirm?.(dialogInstance));
      }
      expect(mockAmend).toHaveBeenCalledWith(
        expect.objectContaining({ expectedSigner: signer }),
      );
      expect(mockModify).not.toHaveBeenCalled();
    },
  );

  it('rejects a REST book for another coin before modifying the order', async () => {
    mockSkipOrderConfirm = true;
    mockFetchBook.mockResolvedValueOnce({
      coin: 'ETH',
      levels: [[{ px: '102' }], [{ px: '103' }]],
      time: exchangeTime,
    });
    await openChase();
    expect(mockModify).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledWith({
      title: 'current_best_price_unavailable__msg',
    });
  });

  it('does not resend an exchange-expired quote after a failed refresh', async () => {
    await openChase();
    const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock
      .calls[0];
    render(renderContent);
    mockModify.mockRejectedValueOnce(expiryError());
    mockFetchBook.mockRejectedValueOnce(
      new OneKeyLocalError('Book unavailable'),
    );
    await act(async () => onConfirm?.(dialogInstance));
    expect(mockModify).toHaveBeenCalledTimes(1);
    await act(async () => onConfirm?.(dialogInstance));
    expect(mockModify).toHaveBeenCalledTimes(1);
  });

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
    },
  );

  it('does not modify the order when the dialog closes during trading setup', async () => {
    await openChase();
    const [{ renderContent, onConfirm, onCloseStart }] = jest.mocked(
      Dialog.show,
    ).mock.calls[0];
    render(renderContent);
    mockEnsure.mockImplementationOnce(async () => onCloseStart?.());
    await act(async () => onConfirm?.(dialogInstance));
    expect(mockModify).not.toHaveBeenCalled();
  });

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
  it('requires a second confirm when the rendered WS quote has expired and a newer tick has yet to render', async () => {
    mockSkipOrderConfirm = false;
    mockConnected = true;
    setBbo('101', '102');
    await openChase({ ...order, side: 'A' });
    const [{ renderContent, onConfirm }] = jest.mocked(Dialog.show).mock
      .calls[0];
    const modal = render(renderContent);
    expect(modal.getByText('$102')).toBeTruthy();

    jest.advanceTimersByTime(PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1);
    setBbo('111', '112');
    expect(modal.getByText('$102')).toBeTruthy();
    await act(async () => onConfirm?.(dialogInstance));
    expect(mockModify).not.toHaveBeenCalled();
    expect(modal.getByText('$112')).toBeTruthy();

    await act(async () => onConfirm?.(dialogInstance));
    expect(mockModify).toHaveBeenCalledWith(
      expect.objectContaining({ order: expect.objectContaining({ p: '112' }) }),
      { expiresAfter: Date.now() + 30_000 },
    );
  });
});
