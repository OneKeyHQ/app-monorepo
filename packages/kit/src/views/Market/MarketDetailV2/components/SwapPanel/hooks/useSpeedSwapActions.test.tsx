/** @jest-environment jsdom */

import { type ReactNode, useMemo } from 'react';

import {
  act,
  renderHook as testingLibraryRenderHook,
  waitFor,
} from '@testing-library/react';
import BigNumber from 'bignumber.js';
import { createStore } from 'jotai';

import {
  ProviderJotaiContextSwap,
  swapQuoteActionLockAtom,
  swapQuoteEventCompletedAtom,
  swapQuoteFetchingAtom,
  swapQuoteListAtom,
  swapShouldRefreshQuoteAtom,
  swapStockExecutionTokensAtom,
  swapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import type { ISwapMaxAmountSnapshot } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  type ISwapReviewPreparation,
  createSwapReviewAnalytics,
  getSwapReviewOrderId,
  measureSwapReviewStage,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewAnalytics';
import type { ISwapReviewState } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import { OneKeyError, OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ARC_ERC20_USDC_CONTRACT_ADDRESS,
  ARC_EURC_CONTRACT_ADDRESS,
  ARC_NETWORK_ID,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchBuildTxResponse,
  IFetchQuoteResult,
  ISwapApproveTransaction,
  ISwapToken,
  ISwapTokenBase,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapApproveTransactionStatus,
  ESwapFetchCancelCause,
  ESwapNetworkFeeLevel,
  ESwapQuoteSource,
  ESwapSlippageSegmentKey,
  ESwapStepType,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { resolveMarketTradeActionState } from '../components/ActionButton.utils';

import {
  buildMarketReviewTokens,
  buildMarketSwapHistoryItem,
  isMarketQuoteResultForPair,
  isMarketUserCancelledError,
  parseMarketTokenBalance,
  useSpeedSwapActions,
} from './useSpeedSwapActions';
import { ESwapDirection } from './useTradeType';

import type * as marketDirectSendTx from './marketDirectSendTx';

type IFetchSwapTokenDetailsParams = {
  accountId?: string;
  networkId?: string;
  contractAddress?: string;
  accountAddress?: string;
  currency?: string;
  balanceMultiplier?: string;
  throwOnError?: boolean;
  requireFreshBalanceMultiplier?: boolean;
};

type IFetchSwapNativeTokenConfigParams = {
  networkId: string;
};

type IUsePaymentTokenPriceResult = {
  price?: BigNumber;
  tokenKey?: string;
  isLoading: boolean;
  refetch: jest.Mock;
};

type IUsePaymentTokenPriceMock = (
  paymentToken?: ISwapTokenBase & { price?: string },
  networkId?: string,
  currencyId?: string,
) => IUsePaymentTokenPriceResult;

type IMarketDirectSendValidationParams = Parameters<
  typeof marketDirectSendTx.sendMarketDirectUnsignedTxs
>[0];

const mockFetchSwapTokenDetails: jest.MockedFunction<
  (params: IFetchSwapTokenDetailsParams) => Promise<ISwapToken[]>
> = jest.fn();
const mockFetchMultiplierDetails: jest.MockedFunction<
  (params: IFetchSwapTokenDetailsParams) => Promise<ISwapToken[]>
> = jest.fn();
const mockFetchSwapNativeTokenConfig: jest.MockedFunction<
  (
    params: IFetchSwapNativeTokenConfigParams,
  ) => Promise<{ networkId: string; reserveGas: string }>
> = jest.fn();
const mockFetchQuotesEvents: jest.MockedFunction<
  (params: unknown) => Promise<void>
> = jest.fn();
const mockFetchApproveAllowance: jest.MockedFunction<
  (
    params: unknown,
  ) => Promise<{ isApproved: boolean; shouldResetApprove?: boolean }>
> = jest.fn();
const mockFetchBuildTx: jest.MockedFunction<
  (params: unknown) => Promise<IFetchBuildTxResponse | undefined>
> = jest.fn();
const mockCloseApproving: jest.MockedFunction<() => Promise<void>> = jest.fn();
const mockCancelFetchQuoteEvents: jest.MockedFunction<
  (quoteRequestId?: string) => Promise<void>
> = jest.fn();
const mockSetInAppNotificationAtom = jest.fn();
const mockNavigationToTxConfirm = jest.fn();
const mockNetAccountRun = jest.fn();
const mockReceivingAccountRun = jest.fn();
const mockMarketDeriveInfoRun = jest.fn();
const mockUsePaymentTokenPrice: jest.MockedFunction<IUsePaymentTokenPriceMock> =
  jest.fn();
const mockSendMarketDirectUnsignedTxs: jest.MockedFunction<
  (params: IMarketDirectSendValidationParams) => Promise<ISendTxOnSuccessData[]>
> = jest.fn();
const mockCloseReviewDialog = jest.fn();
const mockSignMessage: jest.MockedFunction<
  (params: unknown) => Promise<string>
> = jest.fn();
const mockAddSwapHistoryItem: jest.MockedFunction<
  (params: unknown) => Promise<void>
> = jest.fn();
const mockSwapSendTx = jest.spyOn(defaultLogger.swap.swapSendTx, 'swapSendTx');
const mockCreateOrder = jest.spyOn(
  defaultLogger.swap.createSwapOrder,
  'swapCreateOrder',
);

let mockUsePromiseResultCallCount = 0;
let mockPaymentTokenPriceCache: Record<string, BigNumber> = {};
let mockNetAccountPromiseResult: {
  result?: {
    id: string;
    addressDetail: {
      address: string;
      networkId: string;
    };
  };
  run: jest.Mock;
};
let mockReceivingAccountPromiseResult: {
  result?: {
    id: string;
    addressDetail: {
      address: string;
      networkId: string;
    };
  };
  run: jest.Mock;
};
let mockMarketDeriveInfoPromiseResult: {
  result?: {
    addressEncoding?: string;
  };
  run: jest.Mock;
};
let mockInAppNotificationAtomState: {
  speedSwapApprovingLoading?: boolean;
  speedSwapApprovingTransaction?: ISwapApproveTransaction;
} = {};
let mockCurrencyInfo = {
  id: 'usd',
  symbol: '$',
};
let mockSwapStore: ReturnType<typeof createStore>;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      swapNetworksSort: {
        setRawData: jest.fn().mockResolvedValue(undefined),
      },
    },
    serviceSwap: {
      addSwapHistoryItem: (params: unknown) => mockAddSwapHistoryItem(params),
      fetchSwapTokenDetails: (params: IFetchSwapTokenDetailsParams) =>
        params.throwOnError
          ? mockFetchMultiplierDetails(params)
          : mockFetchSwapTokenDetails(params),
      fetchSwapNativeTokenConfig: (params: IFetchSwapNativeTokenConfigParams) =>
        mockFetchSwapNativeTokenConfig(params),
      fetchQuotesEvents: (params: unknown) => mockFetchQuotesEvents(params),
      fetchApproveAllowance: (params: unknown) =>
        mockFetchApproveAllowance(params),
      fetchBuildTx: (params: unknown) => mockFetchBuildTx(params),
      closeApproving: () => mockCloseApproving(),
      cancelFetchQuoteEvents: (quoteRequestId?: string) =>
        mockCancelFetchQuoteEvents(quoteRequestId),
    },
    serviceSend: {
      signMessage: (params: unknown) => mockSignMessage(params),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));

jest.mock('@onekeyhq/kit/src/hooks/useDebounce', () => ({
  useDebounce: (value: string) => value,
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => {
    const promiseResults = [
      mockNetAccountPromiseResult,
      mockReceivingAccountPromiseResult,
      mockMarketDeriveInfoPromiseResult,
    ];
    const nextResult =
      promiseResults[mockUsePromiseResultCallCount % promiseResults.length];
    mockUsePromiseResultCallCount += 1;
    return nextResult;
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToTxConfirm: mockNavigationToTxConfirm,
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: {
        id: 'account-1',
      },
      indexedAccount: undefined,
      deriveType: 'default',
    },
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2/atoms', () => ({
  useSelectedDeriveTypeAtom: () => [undefined],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  settingsAtom: {
    get: jest.fn().mockResolvedValue({ swapIncognitoMode: false }),
  },
  useInAppNotificationAtom: () => [
    mockInAppNotificationAtomState,
    mockSetInAppNotificationAtom,
  ],
  useSettingsPersistAtom: () => [
    {
      currencyInfo: mockCurrencyInfo,
      isFirstTimeSwap: false,
    },
  ],
  useCurrencyPersistAtom: () => [
    {
      currencyMap: {},
    },
  ],
  useSettingsAtom: () => [
    {
      swapIncognitoMode: false,
    },
  ],
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    NetworkDeriveTypeChanged: 'NetworkDeriveTypeChanged',
    SwapSpeedApprovingReset: 'SwapSpeedApprovingReset',
    SwapSpeedBalanceUpdate: 'SwapSpeedBalanceUpdate',
    SwapSpeedBuildTxSuccess: 'SwapSpeedBuildTxSuccess',
    SwapQuoteEvent: 'SwapQuoteEvent',
  },
  appEventBus: {
    on: jest.fn(),
    off: jest.fn(),
    emit: jest.fn(),
  },
}));

jest.mock('./usePaymentTokenPrice', () => ({
  usePaymentTokenPrice: (
    paymentToken?: ISwapTokenBase & { price?: string },
    networkId?: string,
    currencyId?: string,
  ): IUsePaymentTokenPriceResult =>
    mockUsePaymentTokenPrice(paymentToken, networkId, currencyId),
}));

jest.mock('./marketDirectSendTx', () => {
  const actual = jest.requireActual<typeof import('./marketDirectSendTx')>(
    './marketDirectSendTx',
  );
  return {
    ...actual,
    sendMarketDirectUnsignedTxs: (params: IMarketDirectSendValidationParams) =>
      mockSendMarketDirectUnsignedTxs(params),
  };
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return {
    promise,
    resolve,
    reject,
  };
}

function createTokenDetail(overrides: Partial<ISwapToken> = {}): ISwapToken[] {
  return [
    {
      networkId: 'evm--1',
      contractAddress: '0xtoken',
      symbol: 'TOKEN',
      decimals: 18,
      ...overrides,
    },
  ];
}

const usdcToken: ISwapTokenBase = {
  networkId: 'evm--1',
  contractAddress: '0xusdc',
  symbol: 'USDC',
  decimals: 6,
  isNative: false,
};

const usdtToken: ISwapTokenBase = {
  networkId: 'evm--1',
  contractAddress: '0xusdt',
  symbol: 'USDT',
  decimals: 6,
  isNative: false,
};

const btcToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xbtc',
  symbol: 'BTC',
  decimals: 8,
  isNative: false,
};

const stockToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xstock',
  symbol: 'NVDAon',
  decimals: 18,
  isNative: false,
  isStock: true,
};

const nativeBtcToken: ISwapToken = {
  networkId: 'btc--0',
  contractAddress: '',
  symbol: 'BTC',
  decimals: 8,
  isNative: true,
};

const ethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
  isNative: true,
};

const wethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xweth',
  symbol: 'WETH',
  decimals: 18,
  isNative: false,
};

const tonMarketToken: ISwapToken = {
  networkId: 'ton--239',
  contractAddress: '0xton',
  symbol: 'TON',
  decimals: 9,
  isNative: false,
};

const tonUsdtToken: ISwapTokenBase = {
  networkId: 'ton--239',
  contractAddress: '0x11112222',
  symbol: 'USDT',
  decimals: 6,
  isNative: false,
};

const solToken: ISwapTokenBase = {
  networkId: 'sol--101',
  contractAddress: '0xsol',
  symbol: 'SOL',
  decimals: 9,
  isNative: false,
};

function getTokenKey(
  token?: ISwapTokenBase,
  networkId?: string,
  currencyId = 'usd',
) {
  return `${networkId ?? token?.networkId ?? ''}:${
    token?.contractAddress ?? ''
  }:${currencyId}`;
}

function createHookProps({
  marketToken = btcToken,
  tradeToken = usdcToken,
}: {
  marketToken?: ISwapToken;
  tradeToken?: ISwapTokenBase;
} = {}) {
  return {
    marketToken: {
      ...marketToken,
      currency: marketToken.currency ?? 'usd',
    },
    tradeToken: {
      ...tradeToken,
      currency: tradeToken.currency ?? 'usd',
    },
    tradeType: ESwapDirection.BUY,
    fromTokenAmount: '0',
    slippageItem: {
      key: ESwapSlippageSegmentKey.CUSTOM,
      value: 0.5,
    },
    antiMEV: false,
    onCloseReviewDialog: mockCloseReviewDialog,
  };
}

function SwapContextWrapper({ children }: { children?: ReactNode }) {
  const store = useMemo(() => {
    const nextStore = createStore();
    mockSwapStore = nextStore;
    return nextStore;
  }, []);
  return (
    <ProviderJotaiContextSwap store={store}>
      {children}
    </ProviderJotaiContextSwap>
  );
}

const renderSwapHook: typeof testingLibraryRenderHook = (render, options) =>
  testingLibraryRenderHook(render, {
    ...options,
    wrapper: SwapContextWrapper,
  } as never);

describe('parseMarketTokenBalance', () => {
  it.each([null, '', 'NaN', 'Infinity', '-Infinity', 'invalid', '-1'])(
    'keeps invalid balance %p unknown',
    (balanceParsed) => {
      expect(parseMarketTokenBalance(balanceParsed)).toBeUndefined();
    },
  );

  it('preserves a valid zero balance', () => {
    expect(parseMarketTokenBalance('0')?.isZero()).toBe(true);
  });
});

describe('isMarketUserCancelledError', () => {
  it('does not treat default internal errors as user cancellation', () => {
    expect(isMarketUserCancelledError(new OneKeyError('account error'))).toBe(
      false,
    );
    expect(
      isMarketUserCancelledError(new OneKeyLocalError('insufficient balance')),
    ).toBe(false);
  });

  it.each([
    { key: 'global.cancel' },
    { code: 803 },
    { message: 'User rejected the request' },
  ])('accepts an explicit cancellation signal %#', (error) => {
    expect(isMarketUserCancelledError(error)).toBe(true);
  });
});

describe('isMarketQuoteResultForPair', () => {
  const quoteResult: IFetchQuoteResult = {
    info: {
      provider: 'liquidMesh',
      providerName: 'liquidMesh',
    },
    fromTokenInfo: usdcToken,
    toTokenInfo: stockToken,
    fromAmount: '1',
    toAmount: '0.01',
  };

  it('accepts only a quote for the currently selected pair', () => {
    expect(
      isMarketQuoteResultForPair({
        fromToken: usdcToken,
        quoteResult,
        toToken: stockToken,
      }),
    ).toBe(true);
    expect(
      isMarketQuoteResultForPair({
        fromToken: stockToken,
        quoteResult,
        toToken: usdcToken,
      }),
    ).toBe(false);
    expect(
      isMarketQuoteResultForPair({
        fromToken: usdcToken,
        quoteResult,
        toToken: { ...stockToken, balanceMultiplier: '2' },
      }),
    ).toBe(false);
  });
});

describe('useSpeedSwapActions', () => {
  beforeEach(() => {
    mockSwapSendTx.mockClear();
    mockCreateOrder.mockClear();
    mockSignMessage.mockReset().mockResolvedValue('0xsigned');
    mockAddSwapHistoryItem.mockReset().mockResolvedValue(undefined);
    mockFetchSwapTokenDetails.mockReset();
    mockFetchMultiplierDetails
      .mockReset()
      .mockImplementation(async ({ networkId, contractAddress }) => [
        {
          networkId: networkId ?? '',
          contractAddress: contractAddress ?? '',
          symbol: 'TEST',
          decimals: 18,
          isNative: !contractAddress,
        },
      ]);
    mockFetchSwapNativeTokenConfig.mockReset();
    mockFetchQuotesEvents.mockReset();
    mockFetchQuotesEvents.mockResolvedValue();
    mockFetchApproveAllowance.mockReset();
    mockFetchApproveAllowance.mockResolvedValue({ isApproved: true });
    mockFetchBuildTx.mockReset();
    mockCloseApproving.mockReset();
    mockCloseApproving.mockResolvedValue();
    mockCancelFetchQuoteEvents.mockReset();
    mockCancelFetchQuoteEvents.mockResolvedValue();
    mockSetInAppNotificationAtom.mockReset();
    mockNavigationToTxConfirm.mockReset();
    mockNetAccountRun.mockReset();
    mockReceivingAccountRun.mockReset();
    mockMarketDeriveInfoRun.mockReset();
    mockUsePaymentTokenPrice.mockReset();
    mockSendMarketDirectUnsignedTxs.mockReset();
    mockSendMarketDirectUnsignedTxs.mockResolvedValue([]);
    mockCloseReviewDialog.mockReset();
    mockCloseReviewDialog.mockResolvedValue(undefined);
    mockUsePromiseResultCallCount = 0;
    mockPaymentTokenPriceCache = {};
    mockInAppNotificationAtomState = {};
    mockUsePaymentTokenPrice.mockImplementation(
      (
        paymentToken?: ISwapTokenBase & { price?: string },
        networkId?: string,
        currencyId?: string,
      ) => {
        const priceValue = paymentToken?.price;
        let price: BigNumber | undefined;
        if (priceValue) {
          mockPaymentTokenPriceCache[priceValue] =
            mockPaymentTokenPriceCache[priceValue] ?? new BigNumber(priceValue);
          if (mockPaymentTokenPriceCache[priceValue].gt(0)) {
            price = mockPaymentTokenPriceCache[priceValue];
          }
        }
        return {
          price,
          tokenKey: getTokenKey(paymentToken, networkId, currencyId),
          isLoading: false,
          refetch: jest.fn(),
        };
      },
    );
    mockCurrencyInfo = {
      id: 'usd',
      symbol: '$',
    };
    mockFetchSwapNativeTokenConfig.mockResolvedValue({
      networkId: 'evm--1',
      reserveGas: '0.01',
    });
    mockNetAccountPromiseResult = {
      result: {
        id: 'net-account-1',
        addressDetail: {
          address: '0xuser',
          networkId: 'evm--1',
        },
      },
      run: mockNetAccountRun,
    };
    mockReceivingAccountPromiseResult = {
      result: {
        id: 'receiving-account-1',
        addressDetail: {
          address: '0xuser',
          networkId: 'evm--1',
        },
      },
      run: mockReceivingAccountRun,
    };
    mockMarketDeriveInfoPromiseResult = {
      result: undefined,
      run: mockMarketDeriveInfoRun,
    };
  });

  it('matches a scaled Market approval by its raw amount and owner', async () => {
    const scaledToken = { ...usdcToken, balanceMultiplier: '1.5' };
    const approval: ISwapApproveTransaction = {
      protocol: EProtocolOfExchange.SWAP,
      swapType: ESwapTabSwitchType.SWAP,
      provider: 'Provider',
      providerName: 'Provider',
      fromToken: scaledToken,
      toToken: btcToken,
      useAddress: '0xUSER',
      spenderAddress: '0xspender',
      amount: '10',
      status: ESwapApproveTransactionStatus.PENDING,
    };
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    mockInAppNotificationAtomState = {
      speedSwapApprovingLoading: true,
      speedSwapApprovingTransaction: approval,
    };
    const { result, rerender } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({ tradeToken: scaledToken }),
        fromTokenAmount: '15',
      }),
    );
    await waitFor(() => {
      expect(result.current.swapApprovingMatchLoading).toBe(true);
    });

    mockInAppNotificationAtomState = {
      speedSwapApprovingLoading: true,
      speedSwapApprovingTransaction: { ...approval, useAddress: '0xother' },
    };
    rerender();
    expect(result.current.swapApprovingMatchLoading).toBe(false);
  });

  it('never requotes the old Market Max as a manual amount after the multiplier changes', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    const initialProps: {
      multiplier: string;
      amount: string;
      snapshot?: ISwapMaxAmountSnapshot;
    } = { multiplier: '2', amount: '0' };
    const { result, rerender } = renderSwapHook(
      ({ multiplier, amount, snapshot }) =>
        useSpeedSwapActions({
          ...createHookProps({
            tradeToken: { ...usdcToken, balanceMultiplier: multiplier },
          }),
          fromTokenAmount: amount,
          maxAmountSnapshot: snapshot,
        }),
      { initialProps },
    );
    await waitFor(() => {
      expect(result.current.multiplierMetadataReady).toBe(true);
    });
    const snapshot = result.current.createMaxAmountSnapshot('10');
    expect(snapshot?.displayAmount).toBe('20');
    rerender({ multiplier: '2', amount: '20', snapshot });
    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({ fromTokenAmount: '10' }),
      );
    });
    rerender({ multiplier: '4', amount: '20', snapshot });
    await waitFor(() => {
      expect(result.current.isMaxAmountStale).toBe(true);
    });
    expect(mockFetchQuotesEvents).not.toHaveBeenCalledWith(
      expect.objectContaining({ fromTokenAmount: '5' }),
    );
  });

  describe('Max on the paying balance', () => {
    const useSolAccount = () => {
      mockNetAccountPromiseResult = {
        result: {
          id: 'net-account-sol',
          addressDetail: { address: 'sol-user', networkId: solToken.networkId },
        },
        run: mockNetAccountRun,
      };
    };
    const countBalanceRequests = () =>
      mockFetchSwapTokenDetails.mock.calls.filter(
        ([params]: [IFetchSwapTokenDetailsParams]) => params.accountId,
      ).length;

    it('fills a scaled SOL balance the moment it shows, and the multiplier check never changes it', async () => {
      useSolAccount();
      const check = createDeferred<void>();
      mockFetchMultiplierDetails.mockImplementation(
        async ({ networkId, contractAddress }) => {
          await check.promise;
          return createTokenDetail({
            networkId,
            contractAddress,
            ...(contractAddress === solToken.contractAddress
              ? { balanceMultiplier: '2' }
              : {}),
          });
        },
      );
      // Wallet's raw balance and multiplier, from one response.
      mockFetchSwapTokenDetails.mockResolvedValue(
        createTokenDetail({
          networkId: solToken.networkId,
          contractAddress: solToken.contractAddress,
          decimals: solToken.decimals,
          balanceParsed: '10',
          balanceMultiplier: '2',
        }),
      );
      const initialProps: {
        amount: string;
        snapshot?: ISwapMaxAmountSnapshot;
      } = { amount: '0' };
      const { result, rerender } = renderSwapHook(
        ({ amount, snapshot }) =>
          useSpeedSwapActions({
            ...createHookProps({ tradeToken: solToken }),
            fromTokenAmount: amount,
            maxAmountSnapshot: snapshot,
          }),
        { initialProps },
      );
      await waitFor(() => {
        expect(result.current.balance?.toFixed()).toBe('10');
      });
      expect(result.current.multiplierMetadataReady).toBe(false);
      expect(result.current.balanceToken.balanceMultiplier).toBe('2');

      const snapshot = result.current.createMaxAmountSnapshot('10');
      expect(snapshot).toEqual(
        expect.objectContaining({ rawAmount: '10', displayAmount: '20' }),
      );
      rerender({ amount: '20', snapshot });
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
      const balanceRequests = countBalanceRequests();

      await act(async () => {
        check.resolve();
      });
      await waitFor(() => {
        expect(result.current.multiplierMetadataReady).toBe(true);
      });
      expect(result.current.isMaxAmountStale).toBe(false);
      expect(result.current.balance?.toFixed()).toBe('10');
      expect(countBalanceRequests()).toBe(balanceRequests);
      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
          expect.objectContaining({ fromTokenAmount: '10' }),
        );
      });
    });

    it('shows no SOL balance, so offers no Max, while its unit is unknown', async () => {
      useSolAccount();
      const check = createDeferred<void>();
      mockFetchMultiplierDetails.mockImplementation(async (params) => {
        await check.promise;
        return createTokenDetail({
          networkId: params.networkId,
          contractAddress: params.contractAddress,
        });
      });
      mockFetchSwapTokenDetails.mockResolvedValue(
        createTokenDetail({
          networkId: solToken.networkId,
          contractAddress: solToken.contractAddress,
          balanceParsed: '10',
        }),
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions(createHookProps({ tradeToken: solToken })),
      );
      await waitFor(() => {
        expect(countBalanceRequests()).toBe(1);
        expect(result.current.fetchBalanceLoading).toBe(false);
      });
      expect(result.current.balance).toBeUndefined();
    });

    it('fills an EVM balance the moment it shows, without waiting for either check', async () => {
      const check = createDeferred<void>();
      mockFetchMultiplierDetails.mockImplementation(async (params) => {
        await check.promise;
        return createTokenDetail({
          networkId: params.networkId,
          contractAddress: params.contractAddress,
        });
      });
      mockFetchSwapTokenDetails.mockResolvedValue(
        createTokenDetail({
          networkId: usdcToken.networkId,
          contractAddress: usdcToken.contractAddress,
          decimals: usdcToken.decimals,
          balanceParsed: '100',
        }),
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions(createHookProps()),
      );
      await waitFor(() => {
        expect(result.current.balance?.toFixed()).toBe('100');
      });
      expect(result.current.multiplierMetadataReady).toBe(false);
      expect(result.current.createMaxAmountSnapshot('100')).toEqual(
        expect.objectContaining({ rawAmount: '100', displayAmount: '100' }),
      );
      await act(async () => {
        check.resolve();
      });
    });

    it('re-fetches Wallet raw balance when an unscaled EVM token is first discovered to carry a scaling multiplier', async () => {
      const check = createDeferred<void>();
      mockFetchMultiplierDetails.mockImplementation(async (params) => {
        await check.promise;
        return createTokenDetail({
          networkId: params.networkId,
          contractAddress: params.contractAddress,
          ...(params.contractAddress === usdcToken.contractAddress
            ? { balanceMultiplier: '3' }
            : {}),
        });
      });
      mockFetchSwapTokenDetails.mockImplementation(async (params) =>
        createTokenDetail({
          networkId: usdcToken.networkId,
          contractAddress: usdcToken.contractAddress,
          decimals: usdcToken.decimals,
          ...(params.balanceMultiplier === '3'
            ? { balanceParsed: '10', balanceMultiplier: '3' }
            : { balanceParsed: '30' }),
        }),
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions(createHookProps()),
      );
      await waitFor(() => {
        expect(result.current.balance?.toFixed()).toBe('30');
      });

      await act(async () => {
        check.resolve();
      });
      await waitFor(() => {
        expect(result.current.balanceToken.balanceMultiplier).toBe('3');
        expect(result.current.balance?.toFixed()).toBe('10');
      });
      expect(result.current.createMaxAmountSnapshot('10')).toEqual(
        expect.objectContaining({ rawAmount: '10', displayAmount: '30' }),
      );
    });

    it('invalidates a loaded balance snapshot multiplier when forceRefreshMarketQuote verifies a multiplier mismatch', async () => {
      const scaledToken = { ...usdcToken, balanceMultiplier: '2' };
      mockFetchSwapTokenDetails.mockImplementation(
        async ({ requireFreshBalanceMultiplier }) =>
          createTokenDetail({
            ...scaledToken,
            balanceParsed: '10',
            balanceMultiplier: requireFreshBalanceMultiplier ? '3' : '2',
          }),
      );
      mockFetchMultiplierDetails.mockImplementation(
        async ({
          networkId,
          contractAddress,
          requireFreshBalanceMultiplier,
        }) => [
          contractAddress === scaledToken.contractAddress
            ? {
                ...scaledToken,
                balanceMultiplier: requireFreshBalanceMultiplier ? '3' : '2',
              }
            : {
                ...btcToken,
                networkId: networkId ?? '',
                contractAddress: contractAddress ?? '',
              },
        ],
      );
      const initialProps: {
        amount: string;
        snapshot?: ISwapMaxAmountSnapshot;
      } = { amount: '6' };
      const { result, rerender } = renderSwapHook(
        ({ amount, snapshot }) =>
          useSpeedSwapActions({
            ...createHookProps({ tradeToken: scaledToken }),
            fromTokenAmount: amount,
            maxAmountSnapshot: snapshot,
          }),
        { initialProps },
      );

      await waitFor(() => {
        expect(result.current.balance?.toFixed()).toBe('10');
        expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
          expect.objectContaining({ fromTokenAmount: '3' }),
        );
      });
      const oldMaxSnapshot = result.current.createMaxAmountSnapshot('10');
      expect(oldMaxSnapshot?.displayAmount).toBe('20');

      act(() => {
        mockSwapStore.set(swapQuoteFetchingAtom(), false);
        mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
        mockSwapStore.set(swapShouldRefreshQuoteAtom(), true);
        mockSwapStore.set(swapQuoteActionLockAtom(), (request) => ({
          ...request,
          actionLock: false,
          hasMultiplierMismatch: true,
        }));
      });
      act(() => result.current.forceRefreshMarketQuote());

      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
          expect.objectContaining({ fromTokenAmount: '2' }),
        );
      });
      rerender({ amount: '20', snapshot: oldMaxSnapshot });
      expect(result.current.isMaxAmountStale).toBe(true);
    });
  });

  it('clears allowance loading when an expired quote has no replacement request', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    const allowanceRequest = createDeferred<{
      isApproved: boolean;
      shouldResetApprove?: boolean;
    }>();
    mockFetchApproveAllowance.mockReturnValue(allowanceRequest.promise);

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({ marketToken: stockToken }),
        fromTokenAmount: '1',
      }),
    );
    const quoteWithAllowance: IFetchQuoteResult = {
      info: { provider: 'stock-provider', providerName: 'Stock Provider' },
      fromAmount: '1',
      fromTokenInfo: usdcToken,
      toAmount: '1',
      toTokenInfo: stockToken,
      allowanceResult: {
        allowanceTarget: '0xspender',
        amount: '1',
      },
    };

    act(() => {
      mockSwapStore.set(swapQuoteListAtom(), [quoteWithAllowance]);
    });
    await waitFor(() => {
      expect(mockFetchApproveAllowance).toHaveBeenCalledTimes(1);
      expect(result.current.checkTokenAllowanceLoading).toBe(true);
    });

    act(() => {
      mockSwapStore.set(swapQuoteListAtom(), []);
    });
    await act(async () => {
      allowanceRequest.reject(
        Object.assign(new Error('allowance request canceled'), {
          cause: ESwapFetchCancelCause.SWAP_APPROVE_ALLOWANCE_CANCEL,
        }),
      );
    });

    expect(result.current.checkTokenAllowanceLoading).toBe(false);
    expect(result.current.shouldApprove).toBe(false);
  });

  it('keeps the replacement allowance request authoritative after an older cancellation', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    const firstAllowanceRequest = createDeferred<{
      isApproved: boolean;
      shouldResetApprove?: boolean;
    }>();
    const replacementAllowanceRequest = createDeferred<{
      isApproved: boolean;
      shouldResetApprove?: boolean;
    }>();
    mockFetchApproveAllowance
      .mockReturnValueOnce(firstAllowanceRequest.promise)
      .mockReturnValueOnce(replacementAllowanceRequest.promise);

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({ marketToken: stockToken }),
        fromTokenAmount: '1',
      }),
    );
    const buildQuote = (allowanceTarget: string): IFetchQuoteResult => ({
      info: { provider: allowanceTarget, providerName: allowanceTarget },
      fromAmount: '1',
      fromTokenInfo: usdcToken,
      toAmount: '1',
      toTokenInfo: stockToken,
      allowanceResult: {
        allowanceTarget,
        amount: '1',
      },
    });

    act(() => {
      mockSwapStore.set(swapQuoteListAtom(), [buildQuote('0xfirst')]);
    });
    await waitFor(() => {
      expect(mockFetchApproveAllowance).toHaveBeenCalledTimes(1);
      expect(result.current.checkTokenAllowanceLoading).toBe(true);
    });

    act(() => {
      mockSwapStore.set(swapQuoteListAtom(), [buildQuote('0xreplacement')]);
    });
    await waitFor(() => {
      expect(mockFetchApproveAllowance).toHaveBeenCalledTimes(2);
      expect(result.current.checkTokenAllowanceLoading).toBe(true);
    });

    await act(async () => {
      firstAllowanceRequest.reject(
        Object.assign(new Error('allowance request canceled'), {
          cause: ESwapFetchCancelCause.SWAP_APPROVE_ALLOWANCE_CANCEL,
        }),
      );
    });
    expect(result.current.checkTokenAllowanceLoading).toBe(true);

    await act(async () => {
      replacementAllowanceRequest.resolve({ isApproved: false });
    });
    await waitFor(() => {
      expect(result.current.checkTokenAllowanceLoading).toBe(false);
      expect(result.current.shouldApprove).toBe(true);
    });
  });

  it('loads Arc gas reserves when the input changes from EURC to ERC-20 USDC', async () => {
    const arcUsdc: ISwapTokenBase = {
      ...usdcToken,
      networkId: ARC_NETWORK_ID,
      contractAddress: ARC_ERC20_USDC_CONTRACT_ADDRESS,
      isNative: false,
    };
    const otherArcToken: ISwapTokenBase = {
      ...arcUsdc,
      contractAddress: ARC_EURC_CONTRACT_ADDRESS,
      symbol: 'EURC',
    };
    mockFetchSwapNativeTokenConfig.mockResolvedValue({
      networkId: ARC_NETWORK_ID,
      reserveGas: '0.1',
    });
    const { rerender } = renderSwapHook(
      ({ tradeToken }: { tradeToken: ISwapTokenBase }) =>
        useSpeedSwapActions(createHookProps({ tradeToken })),
      { initialProps: { tradeToken: otherArcToken } },
    );
    expect(mockFetchSwapNativeTokenConfig).not.toHaveBeenCalled();
    rerender({ tradeToken: arcUsdc });
    await waitFor(() => {
      expect(mockFetchSwapNativeTokenConfig).toHaveBeenCalledWith({
        networkId: ARC_NETWORK_ID,
      });
    });
  });

  it('keeps the latest same-network balance when stablecoin balance requests resolve out of order', async () => {
    const oldBalanceRequest = createDeferred<ISwapToken[]>();
    const newBalanceRequest = createDeferred<ISwapToken[]>();

    mockFetchSwapTokenDetails.mockImplementation(
      ({ accountId, contractAddress }: IFetchSwapTokenDetailsParams) => {
        if (!accountId) {
          return Promise.resolve([]);
        }
        if (contractAddress === usdcToken.contractAddress) {
          return oldBalanceRequest.promise;
        }
        if (contractAddress === usdtToken.contractAddress) {
          return newBalanceRequest.promise;
        }
        return Promise.resolve([]);
      },
    );

    const { result, rerender } = renderSwapHook(
      ({ tradeToken }: { tradeToken: ISwapTokenBase }) =>
        useSpeedSwapActions(
          createHookProps({
            marketToken: {
              ...btcToken,
              price: '100000',
            },
            tradeToken: {
              ...tradeToken,
              price: '1',
            },
          }),
        ),
      {
        initialProps: {
          tradeToken: usdcToken,
        },
      },
    );

    await waitFor(() => {
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(1);
    });

    rerender({
      tradeToken: usdtToken,
    });

    await waitFor(() => {
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
      expect(result.current.balanceToken.symbol).toBe('USDT');
    });

    await act(async () => {
      newBalanceRequest.resolve(
        createTokenDetail({
          networkId: usdtToken.networkId,
          contractAddress: usdtToken.contractAddress,
          symbol: usdtToken.symbol,
          decimals: usdtToken.decimals,
          balanceParsed: '250',
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.balance?.toFixed()).toBe('250');
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    await act(async () => {
      oldBalanceRequest.resolve(
        createTokenDetail({
          networkId: usdcToken.networkId,
          contractAddress: usdcToken.contractAddress,
          symbol: usdcToken.symbol,
          decimals: usdcToken.decimals,
          balanceParsed: '100',
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.balanceToken.symbol).toBe('USDT');
      expect(result.current.balance?.toFixed()).toBe('250');
      expect(result.current.fetchBalanceLoading).toBe(false);
    });
  });

  it('blocks automatic quotes, manual refresh and review until the current pair is ready', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    const { result, rerender } = renderSwapHook(
      ({ executionReady }: { executionReady: boolean }) =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
          executionReady,
        }),
      { initialProps: { executionReady: false } },
    );

    await act(async () => {
      result.current.forceRefreshMarketQuote();
      await expect(result.current.prepareMarketSwapReview()).rejects.toThrow(
        'Market trade pair is not ready.',
      );
    });
    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();

    rerender({ executionReady: true });
    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    });

    mockCancelFetchQuoteEvents.mockClear();
    rerender({ executionReady: false });
    await waitFor(() => {
      expect(mockCancelFetchQuoteEvents).toHaveBeenCalled();
    });
    act(() => {
      result.current.forceRefreshMarketQuote();
    });
    expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
  });

  it('waits for multiplier metadata and retries after a detail failure', async () => {
    const pending = createDeferred<ISwapToken[]>();
    mockFetchMultiplierDetails.mockImplementation(() => pending.promise);
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({ ...createHookProps(), fromTokenAmount: '4' }),
    );
    await act(async () => {
      await expect(result.current.prepareMarketSwapReview()).rejects.toThrow(
        'Market trade pair is not ready.',
      );
    });
    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
    await act(async () => {
      pending.reject(new Error('network error'));
    });
    expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
    mockFetchMultiplierDetails.mockImplementation(
      async ({ networkId, contractAddress }) => [
        {
          networkId: networkId ?? '',
          contractAddress: contractAddress ?? '',
          symbol: 'TEST',
          decimals: 18,
          isNative: !contractAddress,
          ...(contractAddress === usdcToken.contractAddress
            ? { balanceMultiplier: '2' }
            : {}),
        },
      ],
    );
    await act(async () => {
      result.current.forceRefreshMarketQuote();
    });
    await waitFor(() => expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1));
    expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
      expect.objectContaining({ fromTokenAmount: '2' }),
    );
  });

  it.each([false, true])(
    'does not show an in-panel metadata retry when the trade must open Swap (account supported: %s)',
    async (isAccountNetworkSupported) => {
      mockFetchMultiplierDetails.mockRejectedValue(new Error('network error'));
      mockFetchSwapTokenDetails.mockResolvedValue([]);
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '4',
          supportSpeedSwap: !isAccountNetworkSupported,
          isAccountNetworkSupported,
        }),
      );
      await waitFor(() =>
        expect(result.current.quoteActionLoading).toBe(false),
      );
      expect(result.current.quoteNeedsRefresh).toBe(false);
      expect(result.current.quoteRefreshActionActive).toBe(false);
      expect(mockFetchQuotesEvents).not.toHaveBeenCalled();
    },
  );

  it('forces Wallet verification after an EVM multiplier mismatch before requoting', async () => {
    const scaledToken = { ...usdcToken, balanceMultiplier: '2' };
    mockFetchSwapTokenDetails.mockResolvedValue([]);
    mockFetchMultiplierDetails.mockImplementation(
      async ({ networkId, contractAddress, requireFreshBalanceMultiplier }) => [
        contractAddress === scaledToken.contractAddress
          ? {
              ...scaledToken,
              balanceMultiplier: requireFreshBalanceMultiplier
                ? '3'
                : undefined,
            }
          : {
              ...btcToken,
              networkId: networkId ?? '',
              contractAddress: contractAddress ?? '',
            },
      ],
    );
    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({ tradeToken: scaledToken }),
        fromTokenAmount: '6',
      }),
    );
    await waitFor(() =>
      expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ fromTokenAmount: '3' }),
      ),
    );
    act(() => {
      mockSwapStore.set(swapQuoteFetchingAtom(), false);
      mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
      mockSwapStore.set(swapShouldRefreshQuoteAtom(), true);
      mockSwapStore.set(swapQuoteActionLockAtom(), (request) => ({
        ...request,
        actionLock: false,
        hasMultiplierMismatch: true,
      }));
    });
    expect(result.current.quoteReadyForReview).toBe(false);
    act(() => result.current.forceRefreshMarketQuote());

    await waitFor(() =>
      expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ fromTokenAmount: '2' }),
      ),
    );
    expect(mockFetchMultiplierDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        contractAddress: scaledToken.contractAddress,
        requireFreshBalanceMultiplier: true,
      }),
    );
  });

  it.each([true, false])(
    'keeps the Swap fallback available with Speed Swap disabled (multiplier mismatch: %s)',
    async (hasMultiplierMismatch) => {
      mockFetchSwapTokenDetails.mockResolvedValue([]);
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps({
            tradeToken: hasMultiplierMismatch
              ? { ...usdcToken, balanceMultiplier: '2' }
              : usdcToken,
          }),
          fromTokenAmount: '6',
          supportSpeedSwap: false,
          isAccountNetworkSupported: true,
        }),
      );
      await waitFor(() =>
        expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
          expect.objectContaining({
            fromTokenAmount: hasMultiplierMismatch ? '3' : '6',
          }),
        ),
      );
      expect(result.current.multiplierMetadataReady).toBe(true);
      act(() => {
        mockSwapStore.set(swapQuoteFetchingAtom(), false);
        mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
        mockSwapStore.set(swapShouldRefreshQuoteAtom(), true);
        mockSwapStore.set(swapQuoteActionLockAtom(), (request) => ({
          ...request,
          actionLock: false,
          hasMultiplierMismatch,
        }));
      });
      expect(result.current.quoteReadyForReview).toBe(false);
      expect(result.current.quoteNeedsRefresh).toBe(!hasMultiplierMismatch);
      expect(result.current.quoteRefreshActionActive).toBe(
        !hasMultiplierMismatch,
      );
      expect(
        resolveMarketTradeActionState({
          supportSpeedSwap: false,
          isAccountNetworkSupported: true,
          isBalanceAvailable: true,
          isInsufficientBalance: false,
          isRefreshQuote: result.current.quoteRefreshActionActive,
        }).shouldJumpToSwap,
      ).toBe(hasMultiplierMismatch);
    },
  );

  it('re-requests the provider quote when a stock live-open state changes', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    const { rerender } = renderSwapHook(
      ({ stockIsOpen }: { stockIsOpen?: boolean }) =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
          stockIsOpen,
        }),
      {
        initialProps: {
          stockIsOpen: false,
        },
      },
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    });
    expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: ESwapQuoteSource.MARKET }),
    );

    rerender({ stockIsOpen: true });

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
    });
  });

  it('uses the Trade Stocks execution channel for a stock market token', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({ marketToken: stockToken }),
        swapType: ESwapTabSwitchType.STOCK,
        fromTokenAmount: '1',
      }),
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({
          protocol: ESwapTabSwitchType.STOCK,
          source: ESwapQuoteSource.MARKET,
          fromToken: expect.objectContaining({
            contractAddress: usdcToken.contractAddress,
          }),
          toToken: expect.objectContaining({
            contractAddress: stockToken.contractAddress,
            isStock: true,
          }),
        }),
      );
    });

    expect(mockSwapStore.get(swapTypeSwitchAtom())).toBe(
      ESwapTabSwitchType.STOCK,
    );
    expect(mockSwapStore.get(swapStockExecutionTokensAtom())).toEqual(
      expect.objectContaining({
        fromToken: expect.objectContaining({
          contractAddress: usdcToken.contractAddress,
        }),
        toToken: expect.objectContaining({
          contractAddress: stockToken.contractAddress,
          isStock: true,
        }),
      }),
    );
  });

  it('keeps the stock token as the sell side in the Trade Stocks channel', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({ marketToken: stockToken }),
        tradeType: ESwapDirection.SELL,
        swapType: ESwapTabSwitchType.STOCK,
        fromTokenAmount: '1',
      }),
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
        expect.objectContaining({
          protocol: ESwapTabSwitchType.STOCK,
          source: ESwapQuoteSource.MARKET,
          fromToken: expect.objectContaining({
            contractAddress: stockToken.contractAddress,
            isStock: true,
          }),
          toToken: expect.objectContaining({
            contractAddress: usdcToken.contractAddress,
          }),
        }),
      );
    });

    expect(mockSwapStore.get(swapStockExecutionTokensAtom())).toEqual(
      expect.objectContaining({
        fromToken: expect.objectContaining({
          contractAddress: stockToken.contractAddress,
          isStock: true,
        }),
        toToken: expect.objectContaining({
          contractAddress: usdcToken.contractAddress,
        }),
      }),
    );
  });

  it.each([
    {
      autoSlippage: true,
      key: ESwapSlippageSegmentKey.AUTO,
    },
    {
      autoSlippage: false,
      key: ESwapSlippageSegmentKey.CUSTOM,
    },
  ])(
    'quotes Market with $key slippage semantics',
    async ({ autoSlippage, key }) => {
      mockFetchSwapTokenDetails.mockResolvedValue([]);

      renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
          slippageItem: {
            key,
            value: 0.5,
          },
        }),
      );

      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledWith(
          expect.objectContaining({
            autoSlippage,
            slippagePercentage: 0.5,
            source: ESwapQuoteSource.MARKET,
          }),
        );
      });
    },
  );

  it('preserves automatic slippage when manually refreshing Market quotes', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps(),
        fromTokenAmount: '1',
        slippageItem: {
          key: ESwapSlippageSegmentKey.AUTO,
          value: 0.5,
        },
      }),
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    });
    const quoteRequest = mockSwapStore.get(swapQuoteActionLockAtom());

    act(() => {
      mockSwapStore.set(swapQuoteFetchingAtom(), false);
      mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
      mockSwapStore.set(swapQuoteActionLockAtom(), {
        ...quoteRequest,
        actionLock: false,
      });
      mockSwapStore.set(swapShouldRefreshQuoteAtom(), true);
    });

    await waitFor(() => {
      expect(result.current.quoteNeedsRefresh).toBe(true);
    });
    act(() => {
      result.current.refreshMarketQuote();
    });

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
    });
    expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({
        autoSlippage: true,
        slippagePercentage: 0.5,
        source: ESwapQuoteSource.MARKET,
      }),
    );
  });

  it('allows the rate row to force-refresh a current Market quote', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps(),
        fromTokenAmount: '1',
      }),
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    });
    const quoteRequest = mockSwapStore.get(swapQuoteActionLockAtom());

    act(() => {
      mockSwapStore.set(swapQuoteFetchingAtom(), false);
      mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
      mockSwapStore.set(swapQuoteActionLockAtom(), {
        ...quoteRequest,
        actionLock: false,
      });
      mockSwapStore.set(swapShouldRefreshQuoteAtom(), false);
    });

    await waitFor(() => {
      expect(result.current.quoteNeedsRefresh).toBe(false);
    });
    act(() => {
      result.current.forceRefreshMarketQuote();
    });

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
    });
    expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({
        source: ESwapQuoteSource.MARKET,
      }),
    );
    expect(mockSwapStore.get(swapQuoteActionLockAtom()).manualRefresh).toBe(
      true,
    );
  });

  it.each([
    {
      direction: 'EVM to native BTC',
      tradeType: ESwapDirection.BUY,
      fromAccountId: 'evm-account',
      fromAddress: '0xevm-user',
      fromNetworkId: usdcToken.networkId,
      receivingAccountId: 'btc-account',
      receivingAddress: 'bc1qreceiver',
      receivingNetworkId: nativeBtcToken.networkId,
      requestSource: ESwapQuoteSource.MARKET,
    },
    {
      direction: 'native BTC to EVM',
      tradeType: ESwapDirection.SELL,
      fromAccountId: 'btc-account',
      fromAddress: 'bc1qsender',
      fromNetworkId: nativeBtcToken.networkId,
      receivingAccountId: 'evm-account',
      receivingAddress: '0xevm-receiver',
      receivingNetworkId: usdcToken.networkId,
      requestSource: ESwapQuoteSource.MARKET,
    },
  ])(
    'quotes $direction with independent network addresses',
    async ({
      tradeType,
      fromAccountId,
      fromAddress,
      fromNetworkId,
      receivingAccountId,
      receivingAddress,
      receivingNetworkId,
      requestSource,
    }) => {
      mockFetchSwapTokenDetails.mockResolvedValue([]);
      mockNetAccountPromiseResult = {
        result: {
          id: fromAccountId,
          addressDetail: { address: fromAddress, networkId: fromNetworkId },
        },
        run: mockNetAccountRun,
      };
      mockReceivingAccountPromiseResult = {
        result: {
          id: receivingAccountId,
          addressDetail: {
            address: receivingAddress,
            networkId: receivingNetworkId,
          },
        },
        run: mockReceivingAccountRun,
      };

      renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps({ marketToken: nativeBtcToken }),
          tradeType,
          fromTokenAmount: '1',
        }),
      );

      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
      });
      expect(mockFetchQuotesEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({
          accountId: fromAccountId,
          userAddress: fromAddress,
          receivingAddress,
          fromToken: expect.objectContaining({
            networkId: fromNetworkId,
          }),
          toToken: expect.objectContaining({
            networkId: receivingNetworkId,
          }),
          source: requestSource,
        }),
      );
    },
  );

  it('pauses Market quotes while review is open and resumes after close', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue([]);

    const { rerender } = renderSwapHook(
      ({ isReviewDialogOpen }: { isReviewDialogOpen: boolean }) =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
          isReviewDialogOpen,
        }),
      {
        initialProps: {
          isReviewDialogOpen: false,
        },
      },
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
    });
    const initialQuoteRequestId = mockSwapStore.get(
      swapQuoteActionLockAtom(),
    ).quoteRequestId;

    rerender({ isReviewDialogOpen: true });

    await waitFor(() => {
      expect(mockCancelFetchQuoteEvents).toHaveBeenCalledWith(
        initialQuoteRequestId,
      );
    });
    expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);

    rerender({ isReviewDialogOpen: false });

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(2);
    });
  });

  it('defers signed quote building but still rebuilds an invalidated review', async () => {
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      Promise.resolve(
        accountId ? createTokenDetail({ balanceParsed: '100' }) : [],
      ),
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps(),
        fromTokenAmount: '1',
        slippageItem: {
          key: ESwapSlippageSegmentKey.AUTO,
          value: 0.5,
        },
      }),
    );

    await waitFor(() => {
      expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    const quoteRequest = mockSwapStore.get(swapQuoteActionLockAtom());
    const signedQuote: IFetchQuoteResult = {
      quoteId: 'synthetic-quote-id',
      quoteResultCtx: { oneInchFusionOrderCtx: {} },
      protocol: EProtocolOfExchange.SWAP,
      info: {
        provider: 'oneInchFusion',
        providerName: '1inch Fusion',
      },
      fromTokenInfo: quoteRequest.fromToken ?? usdcToken,
      toTokenInfo: quoteRequest.toToken ?? btcToken,
      fromAmount: '1',
      toAmount: '0.00001',
      autoSuggestedSlippage: 1.25,
      swapShouldSignedData: {
        unSignedInfo: {
          origin: 'https://app.onekey.so',
          scope: 'swap',
          signedType: 'eth_signTypedData_v4' as never,
        },
        oneInchFusionOrder: {
          makerAddress: '0xuser',
          typedData: {} as never,
        },
      },
    };

    act(() => {
      mockSwapStore.set(swapQuoteListAtom(), [signedQuote]);
      mockSwapStore.set(swapQuoteFetchingAtom(), false);
      mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
      mockSwapStore.set(swapQuoteActionLockAtom(), {
        ...quoteRequest,
        actionLock: false,
      });
    });

    await waitFor(() => {
      expect(result.current.quoteReadyForReview).toBe(true);
    });

    let reviewState: ISwapReviewState | undefined;
    const reviewAnalytics = createSwapReviewAnalytics({
      reviewSessionId: 'signed-session',
    });
    await act(async () => {
      reviewState = await result.current.prepareMarketSwapReview({
        reviewAnalytics,
      });
    });

    expect(mockFetchBuildTx).not.toHaveBeenCalled();
    expect(reviewState?.steps.map((step) => step.type)).toEqual([
      ESwapStepType.SIGN_MESSAGE,
    ]);
    expect(reviewState?.preSwapData.slippage).toBe(1.25);
    expect(
      reviewState?.preSwapData.swapBuildResultData?.swapInfo?.swapBuildResData
        .orderId,
    ).toBe('synthetic-quote-id');
    expect(
      getSwapReviewOrderId(
        reviewState?.preSwapData.swapBuildResultData?.swapInfo,
      ),
    ).toBeUndefined();

    const placeholderPreparation: ISwapReviewPreparation = {
      timings: {},
      fail: jest.fn(),
      measure: async (_stage, action) => action(),
    };
    await act(async () => {
      await result.current.prepareMarketSwapReview({
        quoteResult: signedQuote,
        reviewPreparation: placeholderPreparation,
      });
    });
    expect(placeholderPreparation.timings.buildTxMs).toBeUndefined();
    expect(mockFetchBuildTx).not.toHaveBeenCalled();

    mockFetchBuildTx.mockResolvedValue({
      orderId: 'real-service-order',
      result: {
        ...signedQuote,
        slippage: 1,
      },
    });

    await act(async () => {
      reviewState = await result.current.rebuildMarketSwapReview({
        slippagePercentage: 1,
        isCurrent: () => true,
        onPhaseChange: jest.fn(),
        onExecutionReady: jest.fn(),
      });
    });

    expect(mockFetchBuildTx).toHaveBeenCalledWith(
      expect.objectContaining({
        slippagePercentage: 1,
      }),
    );
    expect(reviewState?.preSwapData.slippage).toBe(1);
    expect(
      getSwapReviewOrderId(
        reviewState?.preSwapData.swapBuildResultData?.swapInfo,
      ),
    ).toBe('real-service-order');
    expect(mockSwapSendTx).not.toHaveBeenCalled();

    const historyError = new Error('history unavailable');
    mockAddSwapHistoryItem.mockRejectedValue(historyError);
    await act(async () => {
      await expect(result.current.sendMarketSignMessage()).rejects.toBe(
        historyError,
      );
    });
    expect(mockSignMessage).toHaveBeenCalledTimes(1);
    expect(mockSwapSendTx).toHaveBeenCalledTimes(1);
    expect(mockSwapSendTx).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'signed-session',
        quoteId: 'synthetic-quote-id',
        orderId: 'real-service-order',
        status: 'success',
      }),
    );
    expect(mockSendMarketDirectUnsignedTxs).not.toHaveBeenCalled();
  });

  it.each([
    {
      buildRoutes: undefined,
      quoteRoutes: [{ amount: '99' }],
      expectedRouter: '[{"amount":"99"}]',
    },
    {
      buildRoutes: [],
      quoteRoutes: [{ amount: '99' }],
      expectedRouter: '[{"amount":"99"}]',
    },
    {
      buildRoutes: [{ amount: '98' }],
      quoteRoutes: [{ amount: '99' }],
      expectedRouter: '[{"amount":"98"}]',
    },
    { buildRoutes: undefined, quoteRoutes: undefined, expectedRouter: '""' },
    { buildRoutes: [], quoteRoutes: [], expectedRouter: '[]' },
  ])(
    'retains Market create-order routes without mutating build or quote: %j',
    async ({ buildRoutes, quoteRoutes, expectedRouter }) => {
      mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
        Promise.resolve(
          accountId ? createTokenDetail({ balanceParsed: '100' }) : [],
        ),
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
        }),
      );
      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(result.current.fetchBalanceLoading).toBe(false);
      });
      const quoteRequest = mockSwapStore.get(swapQuoteActionLockAtom());
      const quote: IFetchQuoteResult = {
        quoteId: 'routes-quote',
        info: { provider: 'provider', providerName: 'Provider' },
        fromTokenInfo: quoteRequest.fromToken ?? usdcToken,
        toTokenInfo: quoteRequest.toToken ?? btcToken,
        fromAmount: '1',
        toAmount: '0.00001',
        routesData: quoteRoutes,
      };
      const buildResponse: IFetchBuildTxResponse = {
        orderId: 'routes-order',
        result: { ...quote, routesData: buildRoutes },
        tx: { to: '0xrouter', value: '0', data: '0xswap' },
      };
      mockFetchBuildTx.mockResolvedValueOnce(buildResponse);
      act(() => {
        mockSwapStore.set(swapQuoteListAtom(), [quote]);
        mockSwapStore.set(swapQuoteFetchingAtom(), false);
        mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
        mockSwapStore.set(swapQuoteActionLockAtom(), {
          ...quoteRequest,
          actionLock: false,
        });
      });
      await waitFor(() => {
        expect(result.current.quoteReadyForReview).toBe(true);
      });
      let review: ISwapReviewState | undefined;
      await act(async () => {
        review = await result.current.prepareMarketSwapReview();
      });
      const executionBuild =
        review?.preSwapData.swapBuildResultData?.swapInfo?.swapBuildResData;
      expect(executionBuild?.orderId).toBe('routes-order');
      expect(JSON.stringify(executionBuild?.result.routesData ?? '')).toBe(
        expectedRouter,
      );
      expect(mockCreateOrder).toHaveBeenCalledTimes(1);
      expect(mockCreateOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'routes-order',
          quoteId: 'routes-quote',
          status: 'success',
          isPreBuild: true,
          router: expectedRouter,
        }),
      );
      expect(buildResponse.result.routesData).toBe(buildRoutes);
      expect(quote.routesData).toBe(quoteRoutes);
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
      expect(mockSendMarketDirectUnsignedTxs).not.toHaveBeenCalled();
      expect(mockNavigationToTxConfirm).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'preserves the build outcome when create-order logging throws: build failure %s',
    async (buildFails) => {
      mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
        Promise.resolve(
          accountId ? createTokenDetail({ balanceParsed: '100' }) : [],
        ),
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
        }),
      );
      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(result.current.fetchBalanceLoading).toBe(false);
      });
      const quoteRequest = mockSwapStore.get(swapQuoteActionLockAtom());
      const quote: IFetchQuoteResult = {
        quoteId: 'telemetry-failure-quote',
        info: { provider: 'provider', providerName: 'Provider' },
        fromTokenInfo: quoteRequest.fromToken ?? usdcToken,
        toTokenInfo: quoteRequest.toToken ?? btcToken,
        fromAmount: '1',
        toAmount: '0.00001',
      };
      const buildFailure = new Error('Build RPC failed');
      if (buildFails) {
        mockFetchBuildTx.mockRejectedValueOnce(buildFailure);
      } else {
        mockFetchBuildTx.mockResolvedValueOnce({
          orderId: 'service-order',
          result: quote,
          tx: { to: '0xrouter', value: '0', data: '0xswap' },
        });
      }
      mockCreateOrder.mockImplementationOnce(() => {
        throw new OneKeyLocalError('Telemetry unavailable');
      });
      act(() => {
        mockSwapStore.set(swapQuoteListAtom(), [quote]);
        mockSwapStore.set(swapQuoteFetchingAtom(), false);
        mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
        mockSwapStore.set(swapQuoteActionLockAtom(), {
          ...quoteRequest,
          actionLock: false,
        });
      });
      await waitFor(() => {
        expect(result.current.quoteReadyForReview).toBe(true);
      });

      await act(async () => {
        if (buildFails) {
          await expect(result.current.prepareMarketSwapReview()).rejects.toBe(
            buildFailure,
          );
        } else {
          const review = await result.current.prepareMarketSwapReview();
          expect(review?.preSwapData.swapBuildResultData?.swapInfo).toEqual(
            expect.objectContaining({
              swapBuildResData: expect.objectContaining({
                orderId: 'service-order',
              }),
            }),
          );
        }
      });
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
      expect(mockCreateOrder).toHaveBeenCalledTimes(1);
      expect(mockSendMarketDirectUnsignedTxs).not.toHaveBeenCalled();
      expect(mockNavigationToTxConfirm).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, 25])(
    'records cached build timing without replacing measured time: %s',
    async (previousBuildTxMs) => {
      mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
        Promise.resolve(
          accountId ? createTokenDetail({ balanceParsed: '100' }) : [],
        ),
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
        }),
      );
      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(result.current.fetchBalanceLoading).toBe(false);
      });
      const quoteRequest = mockSwapStore.get(swapQuoteActionLockAtom());
      const quote: IFetchQuoteResult = {
        quoteId: 'cached-quote',
        info: { provider: 'provider', providerName: 'Provider' },
        fromTokenInfo: quoteRequest.fromToken ?? usdcToken,
        toTokenInfo: quoteRequest.toToken ?? btcToken,
        fromAmount: '1',
        toAmount: '0.00001',
      };
      mockFetchBuildTx.mockResolvedValue({
        orderId: 'cached-order',
        result: quote,
        tx: { to: '0xrouter', value: '0', data: '0xswap' },
      });
      act(() => {
        mockSwapStore.set(swapQuoteListAtom(), [quote]);
        mockSwapStore.set(swapQuoteFetchingAtom(), false);
        mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
        mockSwapStore.set(swapQuoteActionLockAtom(), {
          ...quoteRequest,
          actionLock: false,
        });
      });
      await waitFor(() => {
        expect(result.current.quoteReadyForReview).toBe(true);
      });
      let reviewState: ISwapReviewState | undefined;
      await act(async () => {
        reviewState = await result.current.prepareMarketSwapReview();
      });
      expect(reviewState?.preSwapData.supportPreBuild).toBe(true);
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);

      const reviewPreparation: ISwapReviewPreparation = {
        timings: { buildTxMs: previousBuildTxMs },
        fail: jest.fn(),
        measure: async (_stage, action) => action(),
      };
      await act(async () => {
        await result.current.prepareMarketSwapReview({
          quoteResult: quote,
          reviewPreparation,
        });
      });
      expect(reviewPreparation.timings.buildTxMs).toBe(previousBuildTxMs ?? 0);
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    },
  );

  it('clears a previous token balance while the next balance is loading', async () => {
    const nextBalanceRequest = createDeferred<ISwapToken[]>();

    mockFetchSwapTokenDetails.mockImplementation(
      ({ accountId, contractAddress }: IFetchSwapTokenDetailsParams) => {
        if (!accountId) {
          return Promise.resolve([]);
        }
        if (contractAddress === usdtToken.contractAddress) {
          return nextBalanceRequest.promise;
        }
        return Promise.resolve(
          createTokenDetail({
            networkId: usdcToken.networkId,
            contractAddress: usdcToken.contractAddress,
            symbol: usdcToken.symbol,
            decimals: usdcToken.decimals,
            balanceParsed: '100',
          }),
        );
      },
    );

    const { result, rerender } = renderSwapHook(
      ({ tradeToken }: { tradeToken: ISwapTokenBase }) =>
        useSpeedSwapActions(
          createHookProps({
            marketToken: { ...btcToken, price: '100000' },
            tradeToken: { ...tradeToken, price: '1' },
          }),
        ),
      { initialProps: { tradeToken: usdcToken } },
    );

    await waitFor(() => {
      expect(result.current.balance?.toFixed()).toBe('100');
    });

    rerender({ tradeToken: usdtToken });

    await waitFor(() => {
      expect(result.current.balanceToken.symbol).toBe('USDT');
      expect(result.current.fetchBalanceLoading).toBe(true);
      expect(result.current.balance).toBeUndefined();
    });

    await act(async () => {
      nextBalanceRequest.resolve(
        createTokenDetail({
          networkId: usdtToken.networkId,
          contractAddress: usdtToken.contractAddress,
          symbol: usdtToken.symbol,
          decimals: usdtToken.decimals,
          balanceParsed: '250',
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.balance?.toFixed()).toBe('250');
      expect(result.current.fetchBalanceLoading).toBe(false);
    });
  });

  it('keeps the balance unknown when the balance request fails', async () => {
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      accountId
        ? Promise.reject(new Error('balance request failed'))
        : Promise.resolve([]),
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(createHookProps()),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
      expect(result.current.balance).toBeUndefined();
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 'net-account-1' }),
      );
    });
  });

  it('preserves a successfully fetched zero balance', async () => {
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      Promise.resolve(
        accountId ? createTokenDetail({ balanceParsed: '0' }) : [],
      ),
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(createHookProps()),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
      expect(result.current.balance?.isZero()).toBe(true);
    });
  });

  it('checks the latest balance before creating a wrapped review snapshot', async () => {
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      Promise.resolve(
        accountId ? createTokenDetail({ balanceParsed: '0.5' }) : [],
      ),
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: wethToken,
          tradeToken: ethToken,
        }),
      ),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    await expect(
      result.current.prepareMarketSwapReview({
        fromAmount: '1',
        fromToken: ethToken,
        toToken: wethToken,
        isWrap: true,
      }),
    ).rejects.toThrow('insufficient_balance_title');
  });

  it.each(
    [
      { unwrap: false, insufficient: false },
      { unwrap: false, insufficient: true },
      { unwrap: true, insufficient: false },
      { unwrap: true, insufficient: true },
    ].flatMap((scenario) =>
      [false, true].map((recoverFee) => ({ ...scenario, recoverFee })),
    ),
  )(
    'measures post-open wrapped balances: unwrap $unwrap, insufficient $insufficient, recovered fee $recoverFee',
    async ({ unwrap, insufficient, recoverFee }) => {
      let time = 0;
      let opened = false;
      const logger = {
        swapReviewOpen: jest.fn(),
        swapReviewReady: jest.fn(),
        swapReviewConfirm: jest.fn(),
        swapReviewClose: jest.fn(),
      };
      const analytics = createSwapReviewAnalytics({
        clock: () => time,
        logger,
      });
      const encodedTx = {
        from: '0xuser',
        to: '0xweth',
        value: '0',
        data: '0xwrap',
      };
      const directSend = jest.requireMock<typeof marketDirectSendTx>(
        './marketDirectSendTx',
      );
      const prepare = jest
        .spyOn(directSend, 'prepareMarketDirectUnsignedTx')
        .mockResolvedValue({ encodedTx });
      const estimate = jest
        .spyOn(directSend, 'estimateMarketDirectGasInfos')
        .mockResolvedValue({
          preparedUnsignedTx: { encodedTx },
          gasInfos: [
            {
              encodeTx: encodedTx,
              gasInfo: {
                common: {
                  feeDecimals: 9,
                  feeSymbol: 'Gwei',
                  nativeDecimals: 18,
                  nativeSymbol: 'ETH',
                },
                gas: { gasLimit: '21000', gasPrice: '10000' },
              },
            },
          ],
        });
      mockFetchSwapTokenDetails.mockImplementation(
        ({ accountId, contractAddress }) => {
          if (opened && accountId) time += 40;
          return Promise.resolve(
            accountId
              ? createTokenDetail({
                  // For unwrap, let the token check pass and fail the subsequent native gas check.
                  balanceParsed:
                    opened && insufficient && (recoverFee || !contractAddress)
                      ? '0'
                      : '100',
                })
              : [],
          );
        },
      );
      try {
        const { result } = renderSwapHook(() =>
          useSpeedSwapActions({
            ...createHookProps({
              marketToken: wethToken,
              tradeToken: ethToken,
            }),
            tradeType: unwrap ? ESwapDirection.SELL : ESwapDirection.BUY,
          }),
        );
        await waitFor(() =>
          expect(result.current.fetchBalanceLoading).toBe(false),
        );
        let review: ISwapReviewState | undefined;
        await act(async () => {
          review = await result.current.prepareMarketSwapReview({
            reviewAnalytics: analytics,
            fromAmount: '1',
            fromToken: unwrap ? wethToken : ethToken,
            toToken: unwrap ? ethToken : wethToken,
            isWrap: true,
          });
        });
        expect(analytics.beginPreparation()).toBeUndefined();
        expect(logger.swapReviewReady).not.toHaveBeenCalled();
        analytics.open({
          quoteId: review?.quoteResult?.quoteId,
          swapProvider: 'Wrap',
          swapType: 'Swap',
          sourceChain: 'evm--1',
          receivedChain: 'evm--1',
          sourceTokenSymbol: unwrap ? 'WETH' : 'ETH',
          receivedTokenSymbol: unwrap ? 'ETH' : 'WETH',
          createFrom: 'marketDex',
          walletType: 'hd',
          supportPreBuild: true,
          needApprove: false,
        });
        opened = true;
        const preparation = analytics.beginPreparation();
        if (recoverFee) {
          estimate.mockImplementationOnce(({ reviewPreparation }) =>
            measureSwapReviewStage(
              reviewPreparation,
              'estimateFee',
              async () => {
                time += 25;
                throw new OneKeyLocalError(
                  'RPC failure with private transaction data',
                );
              },
            ),
          );
        }
        await act(async () => {
          const preparing = result.current.prepareMarketSwapReview({
            quoteResult: review?.quoteResult,
            networkFeeLevel: ESwapNetworkFeeLevel.HIGH,
            reviewPreparation: preparation,
          });
          if (insufficient)
            await expect(preparing).rejects.toThrow(
              'insufficient_balance_title',
            );
          else {
            const prepared = await preparing;
            expect(prepared.preSwapData.stepBeforeActionsError).toBeUndefined();
            expect(prepared.preSwapData.estimateNetworkFeeLoading).toBe(false);
            if (recoverFee)
              expect(prepared.preSwapData.netWorkFee).toBeUndefined();
          }
        });
        analytics.observe({
          ready: !insufficient,
          fallback: false,
          error: insufficient,
          loading: false,
          supportPreBuild: true,
        });
        expect(logger.swapReviewReady).toHaveBeenCalledTimes(1);
        expect(logger.swapReviewReady).toHaveBeenCalledWith(
          expect.objectContaining({
            status: insufficient ? 'error' : 'ready',
            balanceCheckMs: unwrap && !recoverFee ? 80 : 40,
            totalMs: (unwrap && !recoverFee ? 80 : 40) + (recoverFee ? 25 : 0),
            ...(recoverFee ? { estimateFeeMs: 25 } : { message: undefined }),
            failedStage: insufficient ? 'balanceCheck' : undefined,
            ...(insufficient
              ? {
                  message: 'Insufficient balance',
                }
              : { message: undefined }),
          }),
        );
        expect(prepare).toHaveBeenCalledTimes(2);
        expect(estimate).toHaveBeenCalledTimes(2);
        expect(mockSendMarketDirectUnsignedTxs).not.toHaveBeenCalled();
      } finally {
        prepare.mockRestore();
        estimate.mockRestore();
      }
    },
  );

  it.each([false, true])(
    'keeps approval estimates attached to the originating Review after reset: fallback %s',
    async (fallback) => {
      const subscribe = jest.spyOn(appEventBus, 'on');
      mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
        Promise.resolve(
          accountId ? createTokenDetail({ balanceParsed: '100' }) : [],
        ),
      );
      let pendingApproval: ISwapApproveTransaction | undefined;
      mockSetInAppNotificationAtom.mockImplementation(
        (
          update: (prev: object) => {
            speedSwapApprovingTransaction?: ISwapApproveTransaction;
          },
        ) => {
          pendingApproval = update({
            speedSwapApprovingTransaction: pendingApproval,
          }).speedSwapApprovingTransaction;
        },
      );
      const { result } = renderSwapHook(() =>
        useSpeedSwapActions({
          ...createHookProps(),
          fromTokenAmount: '1',
          isCustomRpcUnavailable: fallback,
        }),
      );
      await waitFor(() => {
        expect(mockFetchQuotesEvents).toHaveBeenCalledTimes(1);
        expect(result.current.fetchBalanceLoading).toBe(false);
      });
      const request = mockSwapStore.get(swapQuoteActionLockAtom());
      const quote: IFetchQuoteResult = {
        quoteId: 'approval-quote-A',
        info: { provider: 'provider', providerName: 'Provider' },
        fromTokenInfo: usdcToken,
        toTokenInfo: btcToken,
        fromAmount: '1',
        toAmount: '0.001',
        allowanceResult: { allowanceTarget: '0xspender', amount: '1' },
      };
      mockFetchBuildTx.mockResolvedValue({
        orderId: 'approval-order-A',
        result: quote,
        tx: { to: '0xrouter', value: '0', data: '0xswap' },
      });
      act(() => {
        mockSwapStore.set(swapQuoteListAtom(), [quote]);
        mockSwapStore.set(swapQuoteFetchingAtom(), false);
        mockSwapStore.set(swapQuoteEventCompletedAtom(), true);
        mockSwapStore.set(swapQuoteActionLockAtom(), {
          ...request,
          actionLock: false,
        });
      });
      await waitFor(() =>
        expect(result.current.quoteReadyForReview).toBe(true),
      );
      await act(async () => {
        await result.current.prepareMarketSwapReview({
          reviewAnalytics: createSwapReviewAnalytics({
            reviewSessionId: 'session-A',
          }),
        });
        const delayedSend = createDeferred<ISendTxOnSuccessData[]>();
        if (!fallback)
          mockSendMarketDirectUnsignedTxs.mockReturnValueOnce(
            delayedSend.promise,
          );
        const sending = result.current.sendMarketApproveTx({
          quoteResult: quote,
          amount: '1',
          isResetApprove: true,
        });
        if (fallback) await sending;
        const captured = pendingApproval;
        if (!captured?.analyticsSwapInfo)
          throw new OneKeyLocalError('Missing approval context');
        pendingApproval = {
          ...captured,
          analyticsSwapInfo: {
            ...captured.analyticsSwapInfo,
            reviewAnalyticsContext: {
              reviewSessionId: 'unrelated-pending-session',
            },
          },
        };
        const data: ISendTxOnSuccessData[] = [
          {
            signedTx: { txid: '0xreset', rawTx: '', encodedTx: {} },
            decodedTx: {} as ISendTxOnSuccessData['decodedTx'],
          },
        ];
        if (fallback) {
          const confirmation = mockNavigationToTxConfirm.mock.calls[0][0] as {
            onSuccess: (data: ISendTxOnSuccessData[]) => void;
          };
          confirmation.onSuccess(data);
        } else {
          delayedSend.resolve(data);
          await sending;
        }
      });
      expect(
        pendingApproval?.analyticsSwapInfo?.reviewAnalyticsContext,
      ).toEqual({
        reviewSessionId: 'session-A',
        quoteId: 'approval-quote-A',
        orderId: 'approval-order-A',
      });
      const originalApproval = JSON.parse(
        JSON.stringify(pendingApproval),
      ) as ISwapApproveTransaction;
      if (!fallback) {
        expect(
          mockSendMarketDirectUnsignedTxs.mock.calls[0][0].analyticsSwapInfo,
        ).toEqual(originalApproval.analyticsSwapInfo);
        expect(
          mockSendMarketDirectUnsignedTxs.mock.calls[0][0].buildUnsignedParams
            .swapInfo,
        ).toBeUndefined();
      }
      await act(async () => {
        await result.current.prepareMarketSwapReview({
          reviewAnalytics: createSwapReviewAnalytics({
            reviewSessionId: 'session-B',
          }),
        });
      });
      const resetHandler = subscribe.mock.calls
        .filter(
          ([event]) => event === EAppEventBusNames.SwapSpeedApprovingReset,
        )
        .at(-1)?.[1];
      expect(resetHandler).toBeDefined();
      mockSendMarketDirectUnsignedTxs.mockClear();
      await act(async () => {
        resetHandler?.({
          approvedSwapInfo: {
            ...originalApproval,
            status: ESwapApproveTransactionStatus.SUCCESS,
          },
        });
      });
      expect(mockSendMarketDirectUnsignedTxs).toHaveBeenCalledTimes(1);
      expect(
        mockSendMarketDirectUnsignedTxs.mock.calls[0][0].analyticsSwapInfo
          ?.reviewAnalyticsContext?.reviewSessionId,
      ).toBe('session-A');
      expect(
        mockSendMarketDirectUnsignedTxs.mock.calls[0][0].buildUnsignedParams
          .swapInfo,
      ).toBeUndefined();
      mockSendMarketDirectUnsignedTxs.mockClear();
      await act(async () => {
        resetHandler?.({
          approvedSwapInfo: {
            ...originalApproval,
            analyticsSwapInfo: undefined,
            status: ESwapApproveTransactionStatus.SUCCESS,
          },
        });
      });
      expect(mockSendMarketDirectUnsignedTxs).toHaveBeenCalledTimes(1);
      expect(
        mockSendMarketDirectUnsignedTxs.mock.calls[0][0].analyticsSwapInfo,
      ).toBeUndefined();
      expect(mockSwapSendTx).not.toHaveBeenCalled();
    },
  );

  it('checks the latest balance again before sending a wrapped transaction', async () => {
    let latestBalance = '2';
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      Promise.resolve(
        accountId ? createTokenDetail({ balanceParsed: latestBalance }) : [],
      ),
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: wethToken,
          tradeToken: ethToken,
        }),
      ),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    await act(async () => {
      await result.current.prepareMarketSwapReview({
        fromAmount: '1',
        fromToken: ethToken,
        toToken: wethToken,
        isWrap: true,
      });
    });

    latestBalance = '0.5';

    await act(async () => {
      await expect(result.current.sendMarketWrappedTx()).rejects.toThrow(
        'insufficient_balance_title',
      );
    });
  });

  it('closes the review before opening a fallback transaction confirm', async () => {
    const calls: string[] = [];
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      Promise.resolve(
        accountId ? createTokenDetail({ balanceParsed: '2' }) : [],
      ),
    );
    mockCloseReviewDialog.mockImplementation(async () => {
      calls.push('close-review');
    });
    mockNavigationToTxConfirm.mockImplementation(async () => {
      calls.push('open-tx-confirm');
    });

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions({
        ...createHookProps({
          marketToken: wethToken,
          tradeToken: ethToken,
        }),
        isCustomRpcUnavailable: true,
      }),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    await act(async () => {
      await result.current.prepareMarketSwapReview({
        reviewAnalytics: createSwapReviewAnalytics({
          reviewSessionId: 'fallback-session',
        }),
        fromAmount: '1',
        fromToken: ethToken,
        toToken: wethToken,
        isWrap: true,
      });
      await result.current.sendMarketWrappedTx();
    });

    expect(calls).toEqual(['close-review', 'open-tx-confirm']);
    expect(mockSwapSendTx).not.toHaveBeenCalled();
    const confirmation = mockNavigationToTxConfirm.mock.calls[0][0] as {
      onSuccess: (data: ISendTxOnSuccessData[]) => Promise<void>;
    };
    await act(async () => {
      await confirmation.onSuccess([
        {
          signedTx: { txid: '0xfallback', rawTx: '', encodedTx: {} },
          decodedTx: {} as ISendTxOnSuccessData['decodedTx'],
        },
      ]);
    });
    expect(mockSwapSendTx).toHaveBeenCalledTimes(1);
    expect(mockSwapSendTx).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'fallback-session',
        status: 'success',
        orderId: '',
      }),
    );
  });

  it('checks rebuilt amount plus gas before signing a wrapped transaction', async () => {
    let latestBalance = '2';
    mockFetchSwapTokenDetails.mockImplementation(({ accountId }) =>
      Promise.resolve(
        accountId ? createTokenDetail({ balanceParsed: latestBalance }) : [],
      ),
    );
    mockSendMarketDirectUnsignedTxs.mockImplementation(async (params) => {
      await params.validateFinalGasInfos?.([
        {
          encodeTx: { data: '0xfinal-wrap' } as never,
          gasInfo: {
            common: {
              feeDecimals: 9,
              feeSymbol: 'Gwei',
              nativeDecimals: 18,
              nativeSymbol: 'ETH',
            },
            gas: {
              gasLimit: '21000',
              gasPrice: '10000',
            },
          },
        },
      ]);
      return [];
    });

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: wethToken,
          tradeToken: ethToken,
        }),
      ),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    await act(async () => {
      await result.current.prepareMarketSwapReview({
        fromAmount: '1',
        fromToken: ethToken,
        toToken: wethToken,
        isWrap: true,
      });
    });

    latestBalance = '1.1';

    await act(async () => {
      await expect(result.current.sendMarketWrappedTx()).rejects.toThrow(
        'insufficient_balance_title',
      );
    });
    expect(mockSendMarketDirectUnsignedTxs).toHaveBeenCalledWith(
      expect.objectContaining({
        validateFinalGasInfos: expect.any(Function),
      }),
    );
  });

  it('checks the wrapped token and rebuilt native gas before signing an unwrap', async () => {
    mockFetchSwapTokenDetails.mockImplementation(
      ({ accountId, contractAddress }) => {
        if (!accountId) {
          return Promise.resolve([]);
        }
        return Promise.resolve(
          createTokenDetail({
            contractAddress: contractAddress ?? '',
            isNative: !contractAddress,
            symbol: contractAddress ? 'WETH' : 'ETH',
            balanceParsed: contractAddress ? '2' : '0.1',
          }),
        );
      },
    );
    mockSendMarketDirectUnsignedTxs.mockImplementation(async (params) => {
      await params.validateFinalGasInfos?.([
        {
          encodeTx: { data: '0xfinal-unwrap' } as never,
          gasInfo: {
            common: {
              feeDecimals: 9,
              feeSymbol: 'Gwei',
              nativeDecimals: 18,
              nativeSymbol: 'ETH',
            },
            gas: {
              gasLimit: '21000',
              gasPrice: '10000',
            },
          },
        },
      ]);
      return [];
    });

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: ethToken,
          tradeToken: wethToken,
        }),
      ),
    );

    await waitFor(() => {
      expect(result.current.fetchBalanceLoading).toBe(false);
    });

    await act(async () => {
      await result.current.prepareMarketSwapReview({
        fromAmount: '1',
        fromToken: wethToken,
        toToken: ethToken,
        isWrap: true,
      });
    });

    await act(async () => {
      await expect(result.current.sendMarketWrappedTx()).rejects.toThrow(
        'insufficient_balance_title',
      );
    });
    expect(
      mockFetchSwapTokenDetails.mock.calls.some(
        ([params]) => params.accountId && !params.contractAddress,
      ),
    ).toBe(true);
  });

  it('waits for the matching network account before refreshing the current token balance', async () => {
    // A TON jetton's balance comes back with the multiplier Wallet confirmed.
    mockFetchSwapTokenDetails.mockImplementation(
      async ({ networkId, contractAddress }: IFetchSwapTokenDetailsParams) =>
        createTokenDetail({
          networkId,
          contractAddress,
          decimals: 6,
          balanceParsed: '100',
          ...(networkId === tonUsdtToken.networkId
            ? { balanceMultiplier: '1' }
            : {}),
        }),
    );
    const getBalanceFetchCalls = () =>
      mockFetchSwapTokenDetails.mock.calls.filter(
        ([params]) => params.accountId,
      );

    const { result, rerender } = renderSwapHook(
      ({
        marketToken,
        tradeToken,
      }: {
        marketToken: ISwapToken;
        tradeToken: ISwapTokenBase;
      }) =>
        useSpeedSwapActions(
          createHookProps({
            marketToken,
            tradeToken,
          }),
        ),
      {
        initialProps: {
          marketToken: btcToken,
          tradeToken: usdcToken,
        },
      },
    );

    await waitFor(() => {
      expect(getBalanceFetchCalls()).toHaveLength(1);
      expect(result.current.balance?.toFixed()).toBe('100');
    });

    rerender({
      marketToken: tonMarketToken,
      tradeToken: tonUsdtToken,
    });

    await waitFor(() => {
      expect(getBalanceFetchCalls()).toHaveLength(1);
      expect(result.current.balanceToken.networkId).toBe(
        tonUsdtToken.networkId,
      );
      expect(result.current.balance).toBeUndefined();
    });

    mockNetAccountPromiseResult = {
      result: {
        id: 'net-account-ton',
        addressDetail: {
          address: 'ton-user',
          networkId: tonUsdtToken.networkId,
        },
      },
      run: mockNetAccountRun,
    };

    rerender({
      marketToken: tonMarketToken,
      tradeToken: tonUsdtToken,
    });

    await waitFor(() => {
      expect(getBalanceFetchCalls()).toHaveLength(2);
      expect(getBalanceFetchCalls().at(-1)?.[0]).toEqual(
        expect.objectContaining({
          accountId: 'net-account-ton',
          accountAddress: 'ton-user',
          networkId: tonUsdtToken.networkId,
          contractAddress: tonUsdtToken.contractAddress,
        }),
      );
      expect(result.current.balance?.toFixed()).toBe('100');
    });
  });

  it('ignores unrelated balance update events while the current balance request is in flight', async () => {
    const currentBalanceRequest = createDeferred<ISwapToken[]>();

    mockFetchSwapTokenDetails.mockImplementation(
      ({ accountId }: IFetchSwapTokenDetailsParams) => {
        if (!accountId) {
          return Promise.resolve([]);
        }
        return currentBalanceRequest.promise;
      },
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: btcToken,
          tradeToken: usdcToken,
        }),
      ),
    );

    await waitFor(() => {
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'net-account-1',
          networkId: usdcToken.networkId,
          contractAddress: usdcToken.contractAddress,
        }),
      );
    });

    const balanceUpdateListener = (appEventBus.on as jest.Mock).mock.calls.find(
      ([eventName]) => eventName === EAppEventBusNames.SwapSpeedBalanceUpdate,
    )?.[1] as
      | ((params: {
          orderFromToken: ISwapTokenBase;
          orderToToken: ISwapTokenBase;
        }) => void)
      | undefined;

    expect(balanceUpdateListener).toBeDefined();

    act(() => {
      balanceUpdateListener?.({
        orderFromToken: solToken,
        orderToToken: tonUsdtToken,
      });
    });

    await act(async () => {
      currentBalanceRequest.resolve(
        createTokenDetail({
          networkId: usdcToken.networkId,
          contractAddress: usdcToken.contractAddress,
          symbol: usdcToken.symbol,
          decimals: usdcToken.decimals,
          balanceParsed: '100',
        }),
      );
    });

    await waitFor(() => {
      expect(result.current.balance?.toFixed()).toBe('100');
      expect(result.current.fetchBalanceLoading).toBe(false);
    });
  });

  it('does not refetch the current balance when only the market token price changes', async () => {
    mockFetchSwapTokenDetails.mockResolvedValue(
      createTokenDetail({
        networkId: btcToken.networkId,
        contractAddress: btcToken.contractAddress,
        symbol: btcToken.symbol,
        decimals: btcToken.decimals,
        balanceParsed: '3',
      }),
    );

    const getBalanceFetchCalls = () =>
      mockFetchSwapTokenDetails.mock.calls.filter(
        ([params]) => params.accountId,
      );

    const { rerender } = renderSwapHook(
      ({ marketPrice }: { marketPrice: string }) =>
        useSpeedSwapActions({
          ...createHookProps({
            marketToken: {
              ...btcToken,
              price: marketPrice,
            },
            tradeToken: {
              ...usdcToken,
              price: '1',
            },
          }),
          tradeType: ESwapDirection.SELL,
        }),
      {
        initialProps: {
          marketPrice: '100000',
        },
      },
    );

    await waitFor(() => {
      expect(getBalanceFetchCalls()).toHaveLength(1);
      expect(getBalanceFetchCalls()[0][0]).toEqual(
        expect.objectContaining({
          accountId: 'net-account-1',
          networkId: btcToken.networkId,
          contractAddress: btcToken.contractAddress,
        }),
      );
    });

    rerender({
      marketPrice: '120000',
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(getBalanceFetchCalls()).toHaveLength(1);
  });

  it('falls back to the current token price sources when the live price still belongs to the previous token', async () => {
    mockNetAccountPromiseResult = {
      result: undefined,
      run: mockNetAccountRun,
    };
    mockUsePaymentTokenPrice.mockReturnValue({
      price: new BigNumber(1),
      tokenKey: getTokenKey(usdcToken),
      isLoading: false,
      refetch: jest.fn(),
    });
    mockFetchSwapTokenDetails.mockImplementation(
      ({
        accountId,
        networkId,
        contractAddress,
      }: IFetchSwapTokenDetailsParams) => {
        if (accountId) {
          return Promise.resolve([]);
        }

        const requestKey = `${networkId ?? ''}:${contractAddress ?? ''}`;
        switch (requestKey) {
          case `${usdtToken.networkId}:${usdtToken.contractAddress}`:
            return Promise.resolve(
              createTokenDetail({
                networkId: usdtToken.networkId,
                contractAddress: usdtToken.contractAddress,
                symbol: usdtToken.symbol,
                decimals: usdtToken.decimals,
                price: '1',
              }),
            );
          case `${tonMarketToken.networkId}:${tonMarketToken.contractAddress}`:
            return Promise.resolve(
              createTokenDetail({
                networkId: tonMarketToken.networkId,
                contractAddress: tonMarketToken.contractAddress,
                symbol: tonMarketToken.symbol,
                decimals: tonMarketToken.decimals,
                price: '5',
              }),
            );
          default:
            return Promise.resolve([]);
        }
      },
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: {
            ...tonMarketToken,
            price: '5',
          },
          tradeToken: {
            ...usdtToken,
            price: '0',
          },
        }),
      ),
    );

    await waitFor(() => {
      expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(2);
      expect(result.current.priceRate).toEqual(
        expect.objectContaining({
          fromTokenSymbol: 'USDT',
          toTokenSymbol: 'TON',
          loading: false,
        }),
      );
      expect(result.current.priceRate?.rate).toBeCloseTo(0.2);
    });
  });

  it('uses refreshed live payment token prices without requiring token reselection', async () => {
    mockNetAccountPromiseResult = {
      result: undefined,
      run: mockNetAccountRun,
    };
    mockUsePaymentTokenPrice.mockReturnValue({
      price: new BigNumber(2),
      tokenKey: getTokenKey(usdcToken),
      isLoading: false,
      refetch: jest.fn(),
    });

    const { result, rerender } = renderSwapHook(
      ({ revision }: { revision: number }) => {
        void revision;
        return useSpeedSwapActions(
          createHookProps({
            marketToken: {
              ...tonMarketToken,
              price: '5',
            },
            tradeToken: {
              ...usdcToken,
              price: '1',
            },
          }),
        );
      },
      {
        initialProps: {
          revision: 0,
        },
      },
    );

    await waitFor(() => {
      expect(result.current.priceRate).toEqual(
        expect.objectContaining({
          fromTokenSymbol: 'USDC',
          toTokenSymbol: 'TON',
          loading: false,
        }),
      );
      expect(result.current.priceRate?.rate).toBeCloseTo(0.4);
    });

    expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();

    mockUsePaymentTokenPrice.mockReturnValue({
      price: new BigNumber(4),
      tokenKey: getTokenKey(usdcToken),
      isLoading: false,
      refetch: jest.fn(),
    });

    rerender({
      revision: 1,
    });

    await waitFor(() => {
      expect(result.current.priceRate?.rate).toBeCloseTo(0.8);
    });

    expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
  });

  it('ignores live payment token prices from a stale currency scope', async () => {
    mockCurrencyInfo = {
      id: 'cny',
      symbol: 'CNY',
    };
    mockNetAccountPromiseResult = {
      result: undefined,
      run: mockNetAccountRun,
    };
    mockUsePaymentTokenPrice.mockReturnValue({
      price: new BigNumber(2),
      tokenKey: getTokenKey(usdcToken, undefined, 'usd'),
      isLoading: false,
      refetch: jest.fn(),
    });

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: {
            ...tonMarketToken,
            price: '5',
            currency: 'cny',
          },
          tradeToken: {
            ...usdcToken,
            price: '10',
            currency: 'cny',
          },
        }),
      ),
    );

    await waitFor(() => {
      expect(mockUsePaymentTokenPrice).toHaveBeenCalledWith(
        expect.objectContaining({
          contractAddress: usdcToken.contractAddress,
        }),
        usdcToken.networkId,
        'cny',
      );
      expect(result.current.priceRate?.rate).toBeCloseTo(2);
    });

    expect(mockFetchSwapTokenDetails).not.toHaveBeenCalled();
  });

  it('falls back to same-currency fetched prices when inline price currencies differ', async () => {
    mockCurrencyInfo = {
      id: 'cny',
      symbol: 'CNY',
    };
    mockNetAccountPromiseResult = {
      result: undefined,
      run: mockNetAccountRun,
    };
    mockUsePaymentTokenPrice.mockReturnValue({
      price: new BigNumber(10),
      tokenKey: getTokenKey(usdcToken, undefined, 'cny'),
      isLoading: false,
      refetch: jest.fn(),
    });
    mockFetchSwapTokenDetails.mockImplementation(
      ({
        accountId,
        networkId,
        contractAddress,
      }: IFetchSwapTokenDetailsParams) => {
        if (accountId) {
          return Promise.resolve([]);
        }

        const requestKey = `${networkId ?? ''}:${contractAddress ?? ''}`;
        switch (requestKey) {
          case `${usdcToken.networkId}:${usdcToken.contractAddress}`:
            return Promise.resolve(
              createTokenDetail({
                networkId: usdcToken.networkId,
                contractAddress: usdcToken.contractAddress,
                symbol: usdcToken.symbol,
                decimals: usdcToken.decimals,
                price: '2',
              }),
            );
          case `${tonMarketToken.networkId}:${tonMarketToken.contractAddress}`:
            return Promise.resolve(
              createTokenDetail({
                networkId: tonMarketToken.networkId,
                contractAddress: tonMarketToken.contractAddress,
                symbol: tonMarketToken.symbol,
                decimals: tonMarketToken.decimals,
                price: '4',
              }),
            );
          default:
            return Promise.resolve([]);
        }
      },
    );

    const { result } = renderSwapHook(() =>
      useSpeedSwapActions(
        createHookProps({
          marketToken: {
            ...tonMarketToken,
            price: '5',
            currency: 'usd',
          },
          tradeToken: {
            ...usdcToken,
            price: '10',
            currency: 'cny',
          },
        }),
      ),
    );

    await waitFor(() => {
      expect(result.current.priceRate?.rate).toBeCloseTo(0.5);
    });

    expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: usdcToken.networkId,
        contractAddress: usdcToken.contractAddress,
        currency: 'usd',
      }),
    );
    expect(mockFetchSwapTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: tonMarketToken.networkId,
        contractAddress: tonMarketToken.contractAddress,
        currency: 'usd',
      }),
    );
  });
});

describe('buildMarketSwapHistoryItem', () => {
  it('includes the selected fiat currency id in market swap history', () => {
    const swapInfo: ISwapTxInfo = {
      protocol: EProtocolOfExchange.SWAP,
      sender: {
        amount: '100',
        token: usdcToken,
        accountInfo: {
          accountId: 'account-1',
          networkId: usdcToken.networkId,
        },
      },
      receiver: {
        amount: '0.001',
        token: btcToken,
        accountInfo: {
          accountId: 'account-1',
          networkId: btcToken.networkId,
        },
      },
      accountAddress: '0xsender',
      receivingAddress: '0xreceiver',
      swapBuildResData: {
        result: {
          info: {
            provider: 'onekey',
            providerName: 'OneKey',
          },
          fromTokenInfo: usdcToken,
          toTokenInfo: btcToken,
          fromAmount: '100',
          toAmount: '0.001',
          instantRate: '0.00001',
          fee: {
            percentageFee: 0.1,
          },
        },
        ctx: {
          cowSwapOrderId: 'cow-order-1',
        },
      },
    };

    const { historyOrderId, swapHistoryItem } = buildMarketSwapHistoryItem({
      swapInfo,
      txHash: '0xswap',
      gasFeeFiatValue: '1.23',
      gasFeeInNative: '0.00042',
      currency: '$',
      currencyId: 'usd',
      now: () => 1000,
    });

    expect(historyOrderId).toBe('cow-order-1');
    expect(swapHistoryItem).toEqual(
      expect.objectContaining({
        status: ESwapTxHistoryStatus.PENDING,
        currency: '$',
        currencyId: 'usd',
        date: {
          created: 1000,
          updated: 1000,
        },
      }),
    );
    expect(swapHistoryItem.txInfo).toEqual(
      expect.objectContaining({
        txId: '0xswap',
        orderId: 'cow-order-1',
        gasFeeFiatValue: '1.23',
        gasFeeInNative: '0.00042',
      }),
    );
    expect(swapHistoryItem.baseInfo.fromNetwork?.networkId).toBe(
      usdcToken.networkId,
    );
    expect(swapHistoryItem.baseInfo.toNetwork?.networkId).toBe(
      btcToken.networkId,
    );
    expect(swapHistoryItem.baseInfo.fromNetwork).toMatchObject({
      name: 'Ethereum',
      symbol: 'ETH',
    });
    expect(swapHistoryItem.baseInfo.toNetwork).toMatchObject({
      name: 'Ethereum',
      symbol: 'ETH',
    });
  });

  it('keeps a dynamic network id for background history enrichment', () => {
    const dynamicToken: ISwapToken = {
      ...btcToken,
      networkId: 'evm--4663',
      networkLogoURI: 'https://example.com/robinhood.png',
    };
    const swapInfo: ISwapTxInfo = {
      protocol: EProtocolOfExchange.SWAP,
      sender: {
        amount: '1',
        token: dynamicToken,
        accountInfo: {
          networkId: dynamicToken.networkId,
        },
      },
      receiver: {
        amount: '1',
        token: dynamicToken,
        accountInfo: {
          networkId: dynamicToken.networkId,
        },
      },
      accountAddress: '0xsender',
      receivingAddress: '0xreceiver',
      swapBuildResData: {
        result: {
          info: {
            provider: 'onekey',
            providerName: 'OneKey',
          },
          fromTokenInfo: dynamicToken,
          toTokenInfo: dynamicToken,
          fromAmount: '1',
          toAmount: '1',
          instantRate: '1',
        },
      },
    };

    const { swapHistoryItem } = buildMarketSwapHistoryItem({ swapInfo });

    expect(swapHistoryItem.baseInfo.fromNetwork).toEqual({
      networkId: 'evm--4663',
      name: '',
      symbol: '',
      shortcode: '',
      logoURI: 'https://example.com/robinhood.png',
    });
    expect(swapHistoryItem.baseInfo.toNetwork).toEqual(
      swapHistoryItem.baseInfo.fromNetwork,
    );
  });
});

describe('buildMarketReviewTokens', () => {
  it('applies the live payment token price to the buy review from token', () => {
    const reviewTokens = buildMarketReviewTokens({
      tradeType: ESwapDirection.BUY,
      fromToken: {
        ...usdcToken,
        price: '0',
      } as ISwapToken,
      toToken: {
        ...tonMarketToken,
        price: '5',
      },
      tradeTokenPrice: new BigNumber(2),
    });

    expect(reviewTokens.fromToken.price).toBe('2');
    expect(reviewTokens.toToken.price).toBe('5');
  });

  it('applies the live payment token price to the sell review to token', () => {
    const reviewTokens = buildMarketReviewTokens({
      tradeType: ESwapDirection.SELL,
      fromToken: {
        ...tonMarketToken,
        price: '5',
      },
      toToken: {
        ...usdcToken,
        price: '0',
      } as ISwapToken,
      tradeTokenPrice: new BigNumber(2),
    });

    expect(reviewTokens.fromToken.price).toBe('5');
    expect(reviewTokens.toToken.price).toBe('2');
  });
});
