import { act, renderHook } from '@testing-library/react-native';

import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { swapProFeatureConfig } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { swapQuoteEventTimeout } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  ESwapApproveTransactionStatus,
  ESwapDirectionType,
  ESwapQuoteKind,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchQuoteResult,
  ISwapApproveTransaction,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { useDebounce } from '../../../hooks/useDebounce';
import {
  useSwapActions,
  useSwapManualSelectQuoteProvidersAtom,
} from '../../../states/jotai/contexts/swap';
import {
  type ISwapQuoteSelectionIntent,
  getSwapQuoteInputScope,
  hasSwapQuoteAllowanceMismatch,
} from '../../../states/jotai/contexts/swap/quoteProgress';
import { buildSwapMaxAmountSnapshot } from '../utils/swapAmountUtils';

import { useSwapQuote } from './useSwapQuote';

import type { EventEmitter } from 'events';

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    current: {
      getCurrentRoute: (() => {
        const getCurrentRoute = jest.fn();
        (
          globalThis as unknown as {
            __swapQuoteGetCurrentRouteMock: typeof getCurrentRoute;
          }
        ).__swapQuoteGetCurrentRouteMock = getCurrentRoute;
        return getCurrentRoute;
      })(),
    },
  },
  useIsOverlayPage: () => false,
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: jest.fn(() => true),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [
    (globalThis as unknown as { __swapQuoteLocked: boolean }).__swapQuoteLocked,
  ],
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => {
  const { EventEmitter: MockEventEmitter } =
    jest.requireActual<typeof import('events')>('events');
  return {
    EAppEventBusNames: {
      SwapQuoteEvent: 'SwapQuoteEvent',
      SwapApprovingSuccess: 'SwapApprovingSuccess',
    },
    appEventBus: new MockEventEmitter(),
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap', marketSwap: 'marketSwap' },
  useSettingsAtom: () => [{}],
  useSettingsPersistAtom: () => [{}],
}));

jest.mock('../../../hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: jest.fn((_routeName, callback) => {
    (
      globalThis as unknown as {
        __swapQuoteTabFocusCallback: (
          isFocus: boolean,
          isHiddenModel: boolean,
        ) => void;
      }
    ).__swapQuoteTabFocusCallback = callback;
  }),
}));

jest.mock('../../../hooks/useDebounce', () => ({
  useDebounce: jest.fn((value: unknown) => value),
}));

jest.mock('./useSwapAccount', () => ({
  useSwapAddressInfo: () =>
    (
      globalThis as unknown as {
        __swapQuoteAddressInfo: ISwapQuoteAddressInfoFixture;
      }
    ).__swapQuoteAddressInfo,
}));

jest.mock('./useSwapPro', () => ({
  useSwapProInputToken: jest.fn(),
  useSwapProToToken: jest.fn(),
}));

jest.mock('./useSwapState', () => ({
  useSwapSlippagePercentageModeInfo: () => ({ slippageItem: { key: 'auto' } }),
}));

jest.mock('../../../states/jotai/contexts/swap', () => {
  const setter = jest.fn();
  const setProviderIntent = jest.fn();
  const fetchingSetter = jest.fn();
  const quoteListSetter = jest.fn();
  const totalCountSetter = jest.fn();
  const completedSetter = jest.fn();
  const providerKeysSetter = jest.fn();
  const receivedCountSetter = jest.fn();
  const amounts = globalThis as typeof globalThis & IQuoteAmountFixture;
  const quoteStateFixture = globalThis as unknown as IQuoteStateFixture;
  const setFromAmount = (update: IQuoteAmountUpdate) => {
    amounts.__swapQuoteFromAmount =
      typeof update === 'function'
        ? update(amounts.__swapQuoteFromAmount)
        : update;
  };
  const setToAmount = (update: IQuoteAmountUpdate) => {
    amounts.__swapQuoteToAmount =
      typeof update === 'function'
        ? update(amounts.__swapQuoteToAmount)
        : update;
  };
  (
    globalThis as unknown as {
      __swapQuoteFetchingSetter: typeof fetchingSetter;
      __swapQuoteListSetter: typeof quoteListSetter;
      __swapQuoteTotalCountSetter: typeof totalCountSetter;
      __swapQuoteCompletedSetter: typeof completedSetter;
      __swapQuoteProviderKeysSetter: typeof providerKeysSetter;
      __swapQuoteReceivedCountSetter: typeof receivedCountSetter;
    }
  ).__swapQuoteFetchingSetter = fetchingSetter;
  (
    globalThis as unknown as {
      __swapQuoteListSetter: typeof quoteListSetter;
    }
  ).__swapQuoteListSetter = quoteListSetter;
  (
    globalThis as unknown as {
      __swapQuoteTotalCountSetter: typeof totalCountSetter;
    }
  ).__swapQuoteTotalCountSetter = totalCountSetter;
  (
    globalThis as unknown as {
      __swapQuoteCompletedSetter: typeof completedSetter;
    }
  ).__swapQuoteCompletedSetter = completedSetter;
  (
    globalThis as unknown as {
      __swapQuoteProviderKeysSetter: typeof providerKeysSetter;
    }
  ).__swapQuoteProviderKeysSetter = providerKeysSetter;
  (
    globalThis as unknown as {
      __swapQuoteReceivedCountSetter: typeof receivedCountSetter;
    }
  ).__swapQuoteReceivedCountSetter = receivedCountSetter;
  const actions = {
    current: {
      quoteAction: jest.fn(),
      resumeQuoteAction: jest.fn(),
      requireManualQuoteRefresh: jest.fn(),
      replayDeferredQuote: jest.fn(),
      cleanQuoteInterval: jest.fn(),
      quoteEventHandler: jest.fn(),
      advanceSwapTabPrefillEditRevision: jest.fn(() => 1),
      restoreApprovedSwapDraft: jest.fn(),
      closeQuoteEvent: jest.fn(),
      swapTypeSwitchAction: jest.fn(),
    },
  };
  (
    globalThis as unknown as {
      __swapQuoteLifecycleActions: typeof actions;
    }
  ).__swapQuoteLifecycleActions = actions;
  return {
    useSwapActions: () => actions,
    useSwapRecipientAddressSetting: () => [false, setter],
    useSwapLimitPriceUseRateAtom: () => [{}],
    useSwapQuoteActionLockAtom: () => [
      quoteStateFixture.__swapQuoteActionLock ?? { quoteRequestId: 'quote-1' },
      setter,
    ],
    useSwapTypeSwitchAtom: () => [
      (globalThis as unknown as { __swapQuoteType?: string }).__swapQuoteType ??
        'swap',
    ],
    useSwapStockExecutionTokenSyncIdAtom: () => [undefined],
    useSwapProTradeTypeAtom: () => [
      (globalThis as unknown as { __swapQuoteProTradeType?: string })
        .__swapQuoteProTradeType ?? 'limit',
    ],
    useSwapProInputAmountAtom: () => [
      (globalThis as unknown as { __swapQuoteProAmount?: string })
        .__swapQuoteProAmount ?? '',
    ],
    useSwapSelectFromTokenAtom: () => [
      (globalThis as unknown as { __swapQuoteFromToken?: ISwapToken })
        .__swapQuoteFromToken,
      setter,
    ],
    useSwapSelectToTokenAtom: () => [
      (globalThis as unknown as { __swapQuoteToToken?: ISwapToken })
        .__swapQuoteToToken,
      setter,
    ],
    useSwapSelectTokenNetworkAtom: () => [undefined],
    useSwapMarketPairBlockedAtom: () => [
      quoteStateFixture.__swapMarketPairBlocked,
    ],
    useSwapSelectedTokenMultiplierStatusAtom: () => [
      (globalThis as unknown as { __swapQuoteMultiplierStatus?: string })
        .__swapQuoteMultiplierStatus ?? 'ready',
    ],
    useSwapSlippageDialogOpeningAtom: () => [{ status: false }],
    useSwapApproveAllowanceSelectOpenAtom: () => [false],
    useSwapFromTokenAmountAtom: () => [
      amounts.__swapQuoteFromAmount,
      setFromAmount,
    ],
    useSwapToTokenAmountAtom: () => [amounts.__swapQuoteToAmount, setToAmount],
    useSwapQuoteListAtom: () => [
      quoteStateFixture.__swapQuoteList ?? [],
      quoteListSetter,
    ],
    useSwapQuoteCurrentSelectAtom: () => {
      const { selectSwapCurrentEventQuotes, selectSwapCurrentQuote } =
        jest.requireActual<
          typeof import('../../../states/jotai/contexts/swap/quoteProgress')
        >('../../../states/jotai/contexts/swap/quoteProgress');
      const { sortSwapQuotes } = jest.requireActual<
        typeof import('@onekeyhq/shared/src/utils/swapQuoteSortUtils')
      >('@onekeyhq/shared/src/utils/swapQuoteSortUtils');
      const { ESwapProviderSort } = jest.requireActual<
        typeof import('@onekeyhq/shared/types/swap/SwapProvider.constants')
      >('@onekeyhq/shared/types/swap/SwapProvider.constants');
      const quotes = quoteStateFixture.__swapQuoteList ?? [];
      const quoteEventTotalCount = quoteStateFixture.__swapQuoteTotalCount ?? {
        count: 0,
      };
      const currentEventProviderKeys =
        quoteStateFixture.__swapQuoteProviderKeys ?? [];
      const quoteActionLock = quoteStateFixture.__swapQuoteActionLock ?? {};
      const currentEventList = selectSwapCurrentEventQuotes({
        quotes,
        quoteEventTotalCount,
        currentEventProviderKeys,
      });
      const recommendedSortedList = sortSwapQuotes(currentEventList, {
        sort: ESwapProviderSort.RECOMMENDED,
        fromTokenAmount:
          (quoteActionLock.rawFromTokenAmount as string | undefined) ??
          (quoteActionLock.fromTokenAmount as string | undefined) ??
          amounts.__swapQuoteFromAmount?.value,
      });
      return [
        selectSwapCurrentQuote({
          currentEventSortedQuotes: recommendedSortedList,
          selectionIntent: quoteStateFixture.__swapQuoteIntent,
          quoteEventTotalCount,
          currentEventProviderKeys,
          quoteEventCompleted:
            quoteStateFixture.__swapQuoteEventCompleted ?? false,
        }),
      ];
    },
    useSwapManualSelectQuoteProvidersAtom: () => [
      quoteStateFixture.__swapQuoteIntent,
      setProviderIntent,
    ],
    useSwapQuoteCurrentEventProviderKeysAtom: () => [
      quoteStateFixture.__swapQuoteProviderKeys ?? [],
      providerKeysSetter,
    ],
    useSwapQuoteCurrentEventReceivedCountAtom: () => [0, receivedCountSetter],
    useSwapQuoteEventCompletedAtom: () => [
      quoteStateFixture.__swapQuoteEventCompleted ?? false,
      completedSetter,
    ],
    useSwapQuoteEventTotalCountAtom: () => [
      quoteStateFixture.__swapQuoteTotalCount ?? { count: 0 },
      totalCountSetter,
    ],
    useSwapQuoteFetchingAtom: () => [
      quoteStateFixture.__swapQuoteFetching ?? false,
      fetchingSetter,
    ],
    useSwapShouldRefreshQuoteAtom: () => [false],
  };
});

const eventBus = appEventBus as unknown as EventEmitter;
const routeMock = (
  globalThis as unknown as {
    __swapQuoteGetCurrentRouteMock: jest.Mock;
  }
).__swapQuoteGetCurrentRouteMock;
const focusMock = jest.mocked(useRouteIsFocused);
const lockFixture = globalThis as unknown as { __swapQuoteLocked: boolean };
type IQuoteAmount = {
  value: string;
  isInput: boolean;
  maxAmountSnapshot?: ReturnType<typeof buildSwapMaxAmountSnapshot>;
};
type IQuoteAmountUpdate =
  | IQuoteAmount
  | ((amount: IQuoteAmount) => IQuoteAmount);
type IQuoteAmountFixture = {
  __swapQuoteFromAmount: IQuoteAmount;
  __swapQuoteToAmount: IQuoteAmount;
};
type IQuoteStateFixture = {
  __swapMarketPairBlocked?: boolean;
  __swapQuoteActionLock?: Record<string, unknown>;
  __swapQuoteList?: IFetchQuoteResult[];
  __swapQuoteProviderKeys?: string[];
  __swapQuoteIntent?: ISwapQuoteSelectionIntent;
  __swapQuoteEventCompleted?: boolean;
  __swapQuoteTotalCount?: {
    count: number;
    eventId?: string;
    totalQuoteCountReceived?: boolean;
  };
  __swapQuoteFetching?: boolean;
};
const amountFixture = globalThis as typeof globalThis & IQuoteAmountFixture;
const quoteFixture = globalThis as typeof globalThis & IQuoteStateFixture;
const typeFixture = globalThis as typeof globalThis & {
  __swapQuoteType?: string;
};
const tokenFixture = globalThis as unknown as {
  __swapQuoteFromToken?: ISwapToken;
  __swapQuoteToToken?: ISwapToken;
  __swapQuoteMultiplierStatus?: 'checking' | 'ready';
};
type ISwapQuoteAddressInfoFixture = {
  isAddressInfoReady?: boolean;
  address?: string;
  networkId?: string;
  accountInfo?: { account?: { id: string } };
  isImportedSourceAccountUnresolved?: boolean;
};
const addressInfo: ISwapQuoteAddressInfoFixture = ((
  globalThis as unknown as {
    __swapQuoteAddressInfo: ISwapQuoteAddressInfoFixture;
  }
).__swapQuoteAddressInfo = {});
const getTabFocusCallback = () =>
  (
    globalThis as unknown as {
      __swapQuoteTabFocusCallback: (
        isFocus: boolean,
        isHiddenModel: boolean,
      ) => void;
    }
  ).__swapQuoteTabFocusCallback;
const lifecycleActions = (
  globalThis as unknown as {
    __swapQuoteLifecycleActions: {
      current: {
        quoteAction: jest.Mock;
        closeQuoteEvent: jest.Mock;
        quoteEventHandler: jest.Mock;
      };
    };
  }
).__swapQuoteLifecycleActions;

const approvedTrade: ISwapApproveTransaction = {
  fromToken: {
    networkId: 'evm--1',
    contractAddress: 'from-token',
    symbol: 'FROM',
    decimals: 6,
  },
  toToken: {
    networkId: 'evm--1',
    contractAddress: 'to-token',
    symbol: 'TO',
    decimals: 6,
  },
  protocol: EProtocolOfExchange.SWAP,
  swapType: ESwapTabSwitchType.SWAP,
  provider: 'provider',
  providerName: 'Provider',
  useAddress: 'account-address',
  spenderAddress: 'spender-address',
  amount: '7',
  status: ESwapApproveTransactionStatus.SUCCESS,
};
const approvedProviderIntent = {
  type: 'manual-provider',
  info: {
    provider: approvedTrade.provider,
    providerName: approvedTrade.providerName,
  },
};

describe.each([false, true])(
  'Swap route quote lifecycle (native=%s)',
  (isNative) => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.clearAllMocks();
      jest.mocked(useDebounce).mockImplementation((value) => value);
      Object.assign(platformEnv, { isNative });
      Object.assign(addressInfo, {
        isAddressInfoReady: true,
        address: undefined,
        networkId: undefined,
        accountInfo: undefined,
        isImportedSourceAccountUnresolved: undefined,
      });
      focusMock.mockReturnValue(true);
      lockFixture.__swapQuoteLocked = false;
      amountFixture.__swapQuoteFromAmount = { value: '', isInput: true };
      amountFixture.__swapQuoteToAmount = { value: '', isInput: false };
      tokenFixture.__swapQuoteFromToken = undefined;
      tokenFixture.__swapQuoteToToken = undefined;
      tokenFixture.__swapQuoteMultiplierStatus = 'ready';
      quoteFixture.__swapQuoteActionLock = undefined;
      quoteFixture.__swapMarketPairBlocked = false;
      quoteFixture.__swapQuoteList = undefined;
      quoteFixture.__swapQuoteProviderKeys = undefined;
      quoteFixture.__swapQuoteIntent = undefined;
      quoteFixture.__swapQuoteEventCompleted = undefined;
      quoteFixture.__swapQuoteTotalCount = undefined;
      quoteFixture.__swapQuoteFetching = undefined;
      (globalThis as unknown as { __swapQuoteType?: string }).__swapQuoteType =
        'swap';
      (
        globalThis as unknown as { __swapQuoteProTradeType?: string }
      ).__swapQuoteProTradeType = 'limit';
      (
        globalThis as unknown as { __swapQuoteProAmount?: string }
      ).__swapQuoteProAmount = '';
      routeMock.mockReturnValue({ key: 'swap', name: 'Swap' });
    });

    it.each(
      isNative
        ? [ESwapQuoteKind.SELL]
        : [ESwapQuoteKind.SELL, ESwapQuoteKind.BUY],
    )(
      'keeps the cleared %s input empty when Stock exit restored a draft during the debounce window',
      (kind) => {
        jest
          .mocked(useDebounce)
          .mockImplementation(
            jest.requireActual<typeof import('../../../hooks/useDebounce')>(
              '../../../hooks/useDebounce',
            ).useDebounce,
          );
        const networkId = 'evm--1';
        const emptyAmount = { value: '', isInput: false };
        const isSell = kind === ESwapQuoteKind.SELL;
        const amountKey = isSell
          ? '__swapQuoteFromAmount'
          : '__swapQuoteToAmount';
        const tokenKey = isSell ? '__swapQuoteFromToken' : '__swapQuoteToToken';
        Object.assign(addressInfo, { address: 'account-address', networkId });
        tokenFixture.__swapQuoteFromToken = {
          networkId,
          contractAddress: 'from-token',
          symbol: 'FROM',
          decimals: 18,
        };
        tokenFixture.__swapQuoteToToken = {
          networkId,
          contractAddress: 'to-token',
          symbol: 'TO',
          decimals: 18,
        };
        amountFixture.__swapQuoteFromAmount = emptyAmount;
        amountFixture.__swapQuoteToAmount = emptyAmount;
        typeFixture.__swapQuoteType = 'stock';
        const { result, rerender, unmount } = renderHook(() => {
          useSwapQuote();
          return useSwapActions().current;
        });
        const quoteAction = jest.mocked(result.current.quoteAction);
        const requestQuote = jest.fn();
        quoteAction.mockImplementation((...args) => {
          const amount = amountFixture[amountKey].value;
          if (args[5] === kind && Number(amount) > 0) {
            requestQuote(amount);
          }
          return Promise.resolve();
        });

        typeFixture.__swapQuoteType = isSell ? 'swap' : 'limit';
        amountFixture[amountKey] = { value: '1.12345678', isInput: true };
        rerender(undefined);
        expect(requestQuote).toHaveBeenCalledWith('1.12345678');
        requestQuote.mockClear();

        act(() => jest.advanceTimersByTime(100));
        tokenFixture[tokenKey] = {
          networkId,
          contractAddress: 'prefilled-token',
          decimals: 6,
          symbol: 'PREFILL',
        };
        amountFixture[amountKey] = emptyAmount;
        rerender(undefined);

        expect(amountFixture[amountKey]).toEqual(emptyAmount);
        expect(requestQuote).not.toHaveBeenCalled();
        act(() => jest.advanceTimersByTime(500));
        expect(amountFixture[amountKey]).toEqual(emptyAmount);
        expect(requestQuote).not.toHaveBeenCalled();

        amountFixture[amountKey] = { value: '0.25', isInput: true };
        rerender(undefined);
        expect(requestQuote).toHaveBeenCalledWith('0.25');
        unmount();
      },
    );

    afterEach(() => {
      lifecycleActions.current.quoteAction.mockReset();
      eventBus.removeAllListeners();
      jest.useRealTimers();
    });

    it.each([true, false])(
      'claims the form before waiting for the mode switch and restores only while visible (visible=%s)',
      async (remainsVisible) => {
        typeFixture.__swapQuoteType = ESwapTabSwitchType.STOCK;
        const { result, rerender } = renderHook(() => {
          useSwapQuote();
          return useSwapActions().current;
        });
        const { advanceSwapTabPrefillEditRevision, restoreApprovedSwapDraft } =
          result.current;
        let resolveSwitch: () => void = () => undefined;
        jest.mocked(result.current.swapTypeSwitchAction).mockReturnValueOnce(
          new Promise<undefined>((resolve) => {
            resolveSwitch = () => resolve(undefined);
          }),
        );

        act(() => {
          appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
            approvedSwapInfo: approvedTrade,
            enableFilled: true,
          });
        });

        expect(advanceSwapTabPrefillEditRevision).toHaveBeenCalledTimes(1);
        expect(result.current.swapTypeSwitchAction).toHaveBeenCalledWith(
          ESwapTabSwitchType.SWAP,
        );
        expect(restoreApprovedSwapDraft).not.toHaveBeenCalled();
        if (!remainsVisible) {
          focusMock.mockReturnValue(false);
          rerender(undefined);
        }
        await act(async () => resolveSwitch());

        if (remainsVisible) {
          expect(restoreApprovedSwapDraft).toHaveBeenCalledWith({
            editRevision: 1,
            providerIntent: approvedProviderIntent,
            fromToken: approvedTrade.fromToken,
            toToken: approvedTrade.toToken,
            direction: ESwapDirectionType.FROM,
            amount: approvedTrade.amount,
          });
        } else {
          expect(restoreApprovedSwapDraft).not.toHaveBeenCalled();
        }
      },
    );

    it.each([
      { enableFilled: false, swapType: ESwapTabSwitchType.SWAP },
      { enableFilled: true, swapType: ESwapTabSwitchType.SWAP },
      { enableFilled: true, swapType: ESwapTabSwitchType.BRIDGE },
    ])(
      'refreshes a matching approved draft and only claims it on an explicit restore (explicit=$enableFilled, type=$swapType)',
      ({ enableFilled, swapType }) => {
        const approval = {
          ...approvedTrade,
          swapType,
          toToken:
            swapType === ESwapTabSwitchType.BRIDGE
              ? { ...approvedTrade.toToken, networkId: 'evm--137' }
              : approvedTrade.toToken,
        };
        tokenFixture.__swapQuoteFromToken = approval.fromToken;
        tokenFixture.__swapQuoteToToken = approval.toToken;
        amountFixture.__swapQuoteFromAmount = {
          value: approval.amount,
          isInput: true,
        };
        const { result } = renderHook(() => {
          useSwapQuote();
          const [, setProviderIntent] = useSwapManualSelectQuoteProvidersAtom();
          return { ...useSwapActions().current, setProviderIntent };
        });
        const { quoteAction, setProviderIntent } = result.current;
        jest.mocked(quoteAction).mockClear();

        act(() => {
          appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
            approvedSwapInfo: approval,
            enableFilled,
          });
        });

        expect(quoteAction).toHaveBeenCalledTimes(1);
        expect(setProviderIntent).toHaveBeenCalledTimes(1);
        expect(setProviderIntent).toHaveBeenCalledWith(approvedProviderIntent);
        expect(
          result.current.advanceSwapTabPrefillEditRevision,
        ).toHaveBeenCalledTimes(enableFilled ? 1 : 0);
        expect(result.current.swapTypeSwitchAction).not.toHaveBeenCalled();
        expect(result.current.restoreApprovedSwapDraft).not.toHaveBeenCalled();
      },
    );

    if (!isNative) {
      it.each([false, true])(
        'handles a matching pair and amount in another mode only on explicit approval return (explicit=%s)',
        async (enableFilled) => {
          typeFixture.__swapQuoteType = ESwapTabSwitchType.LIMIT;
          tokenFixture.__swapQuoteFromToken = approvedTrade.fromToken;
          tokenFixture.__swapQuoteToToken = approvedTrade.toToken;
          amountFixture.__swapQuoteFromAmount = {
            value: approvedTrade.amount,
            isInput: true,
          };
          const { result } = renderHook(() => {
            useSwapQuote();
            const [, setProviderIntent] =
              useSwapManualSelectQuoteProvidersAtom();
            return { ...useSwapActions().current, setProviderIntent };
          });
          const {
            advanceSwapTabPrefillEditRevision,
            quoteAction,
            restoreApprovedSwapDraft,
            setProviderIntent,
            swapTypeSwitchAction,
          } = result.current;
          jest.mocked(quoteAction).mockClear();

          await act(async () => {
            appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
              approvedSwapInfo: approvedTrade,
              enableFilled,
            });
          });

          expect(quoteAction).not.toHaveBeenCalled();
          expect(setProviderIntent).not.toHaveBeenCalled();
          if (enableFilled) {
            expect(advanceSwapTabPrefillEditRevision).toHaveBeenCalledTimes(1);
            expect(swapTypeSwitchAction).toHaveBeenCalledWith(
              ESwapTabSwitchType.SWAP,
            );
            expect(restoreApprovedSwapDraft).toHaveBeenCalledWith({
              editRevision: 1,
              providerIntent: approvedProviderIntent,
              fromToken: approvedTrade.fromToken,
              toToken: approvedTrade.toToken,
              direction: ESwapDirectionType.FROM,
              amount: approvedTrade.amount,
            });
          } else {
            expect(advanceSwapTabPrefillEditRevision).not.toHaveBeenCalled();
            expect(swapTypeSwitchAction).not.toHaveBeenCalled();
            expect(restoreApprovedSwapDraft).not.toHaveBeenCalled();
          }
        },
      );

      it.each([ESwapQuoteKind.BUY, ESwapQuoteKind.SELL])(
        'restores the approved %s input when the matching value is currently derived',
        (kind) => {
          const isBuy = kind === ESwapQuoteKind.BUY;
          const approval = {
            ...approvedTrade,
            protocol: EProtocolOfExchange.LIMIT,
            swapType: ESwapTabSwitchType.LIMIT,
            kind,
            toAmount: '14',
          };
          typeFixture.__swapQuoteType = approval.swapType;
          tokenFixture.__swapQuoteFromToken = approval.fromToken;
          tokenFixture.__swapQuoteToToken = approval.toToken;
          amountFixture.__swapQuoteFromAmount = {
            value: approval.amount,
            isInput: isBuy,
          };
          amountFixture.__swapQuoteToAmount = {
            value: approval.toAmount,
            isInput: !isBuy,
          };
          const { result } = renderHook(() => {
            useSwapQuote();
            return useSwapActions().current;
          });
          const {
            quoteAction,
            restoreApprovedSwapDraft,
            swapTypeSwitchAction,
          } = result.current;
          jest.mocked(quoteAction).mockClear();

          act(() => {
            appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
              approvedSwapInfo: approval,
              enableFilled: true,
            });
          });

          expect(quoteAction).not.toHaveBeenCalled();
          expect(swapTypeSwitchAction).not.toHaveBeenCalled();
          expect(restoreApprovedSwapDraft).toHaveBeenCalledWith({
            editRevision: 1,
            providerIntent: approvedProviderIntent,
            fromToken: approval.fromToken,
            toToken: approval.toToken,
            direction: isBuy ? ESwapDirectionType.TO : ESwapDirectionType.FROM,
            amount: isBuy ? approval.toAmount : approval.amount,
          });
        },
      );
    }

    it('waits for the restored Limit Max account before checking the snapshot', () => {
      typeFixture.__swapQuoteType = ESwapTabSwitchType.LIMIT;
      tokenFixture.__swapQuoteFromToken = approvedTrade.fromToken;
      tokenFixture.__swapQuoteToToken = approvedTrade.toToken;
      const maxAmountSnapshot = buildSwapMaxAmountSnapshot({
        token: approvedTrade.fromToken,
        rawAmount: '2',
        accountId: 'limit-account',
        accountAddress: 'limit-address',
      });
      amountFixture.__swapQuoteFromAmount = {
        value: '2',
        isInput: true,
        maxAmountSnapshot,
      };
      addressInfo.isAddressInfoReady = false;
      const { result, rerender } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      const requestQuote = jest.mocked(result.current.quoteAction);
      expect(requestQuote).not.toHaveBeenCalled();

      Object.assign(addressInfo, {
        isAddressInfoReady: true,
        address: 'limit-address',
        networkId: approvedTrade.fromToken.networkId,
        accountInfo: { account: { id: 'limit-account' } },
      });
      rerender(undefined);
      expect(requestQuote.mock.calls[0]?.slice(1, 3)).toEqual([
        'limit-address',
        'limit-account',
      ]);
    });

    it('waits for the imported BTC source before the first quote request', () => {
      tokenFixture.__swapQuoteFromToken = {
        networkId: 'btc--0',
        contractAddress: '',
        symbol: 'BTC',
        decimals: 8,
        isNative: true,
      };
      tokenFixture.__swapQuoteToToken = approvedTrade.toToken;
      amountFixture.__swapQuoteFromAmount = { value: '0.01', isInput: true };
      addressInfo.isImportedSourceAccountUnresolved = true;
      const { result, rerender } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      const requestQuote = jest.mocked(result.current.quoteAction);
      expect(requestQuote).not.toHaveBeenCalled();

      Object.assign(addressInfo, {
        address: 'funded-address',
        networkId: 'btc--0',
        accountInfo: { account: { id: 'funded-account' } },
        isImportedSourceAccountUnresolved: false,
      });
      rerender(undefined);

      expect(requestQuote.mock.calls[0]?.slice(1, 3)).toEqual([
        'funded-address',
        'funded-account',
      ]);
    });

    it('pauses amount effects until the restored Market route is ready', () => {
      tokenFixture.__swapQuoteFromToken = approvedTrade.fromToken;
      tokenFixture.__swapQuoteToToken = approvedTrade.toToken;
      Object.assign(addressInfo, { networkId: 'evm--1', address: 'source' });
      amountFixture.__swapQuoteFromAmount = { value: '25', isInput: true };
      quoteFixture.__swapMarketPairBlocked = true;
      const { result, rerender } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      const request = jest.mocked(result.current.quoteAction);
      amountFixture.__swapQuoteFromAmount = { value: '7', isInput: true };
      rerender(undefined);
      expect(request).not.toHaveBeenCalled();
      quoteFixture.__swapMarketPairBlocked = false;
      rerender(undefined);
      expect(request).toHaveBeenCalled();
    });

    it('does not request a new quote when only multiplier verification finishes', () => {
      const networkId = 'sol--101';
      Object.assign(addressInfo, { address: 'account-address', networkId });
      tokenFixture.__swapQuoteFromToken = {
        networkId,
        contractAddress: 'scaled-mint',
        decimals: 8,
        symbol: 'SCALED',
        balanceMultiplier: '2',
      };
      tokenFixture.__swapQuoteToToken = {
        networkId,
        contractAddress: '',
        decimals: 9,
        symbol: 'SOL',
        isNative: true,
      };
      amountFixture.__swapQuoteFromAmount = { value: '12', isInput: true };
      tokenFixture.__swapQuoteMultiplierStatus = 'checking';
      const { result, rerender, unmount } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      jest.mocked(result.current.quoteAction).mockClear();
      jest.mocked(result.current.replayDeferredQuote).mockClear();
      tokenFixture.__swapQuoteMultiplierStatus = 'ready';
      rerender(undefined);
      expect(result.current.quoteAction).not.toHaveBeenCalled();
      expect(result.current.replayDeferredQuote).toHaveBeenCalledTimes(1);
      unmount();
    });

    it('restores amount effects on same-page unlock without a router callback', () => {
      const { result, rerender, unmount } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      act(() => getTabFocusCallback()(true, false));
      lockFixture.__swapQuoteLocked = true;
      focusMock.mockReturnValue(false);
      rerender(undefined);
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      lockFixture.__swapQuoteLocked = false;
      focusMock.mockReturnValue(true);
      rerender(undefined);
      jest.mocked(result.current.quoteAction).mockClear();
      amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
      rerender(undefined);
      expect(result.current.quoteAction).toHaveBeenCalledTimes(1);
      unmount();
    });

    it.each([false, true])(
      'pauses immediately on lock and resumes preserved input once (picker=%s)',
      (picker) => {
        amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
        const { result, rerender, unmount } = renderHook(() => {
          useSwapQuote();
          return useSwapActions().current;
        });
        act(() => getTabFocusCallback()(true, false));
        if (picker) {
          routeMock.mockReturnValue({
            name: EModalSwapRoutes.SwapProviderSelect,
            params: { storeName: 'swap' },
          });
          act(() => getTabFocusCallback()(false, true));
        }
        jest.mocked(result.current.closeQuoteEvent).mockClear();
        jest.mocked(result.current.resumeQuoteAction).mockClear();
        lockFixture.__swapQuoteLocked = true;
        focusMock.mockReturnValue(false);
        rerender(undefined);
        expect(result.current.closeQuoteEvent).toHaveBeenCalledWith('quote-1');
        expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(
          0,
        );
        act(() => jest.runAllTimers());
        expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(
          0,
        );
        lockFixture.__swapQuoteLocked = false;
        focusMock.mockReturnValue(!picker);
        rerender(undefined);
        act(() => getTabFocusCallback()(!picker, picker));
        expect(result.current.resumeQuoteAction).toHaveBeenCalledTimes(1);
        expect(result.current.resumeQuoteAction).toHaveBeenCalledWith(
          expect.objectContaining({ pausedQuoteRequestId: 'quote-1' }),
        );
        expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(
          2,
        );
        unmount();
      },
    );

    it('starts while locked and restores input effects after the first unlock', () => {
      lockFixture.__swapQuoteLocked = true;
      const { result, rerender, unmount } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      lockFixture.__swapQuoteLocked = false;
      rerender(undefined);
      jest.mocked(result.current.quoteAction).mockClear();
      amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
      rerender(undefined);
      expect(result.current.quoteAction).toHaveBeenCalledTimes(1);
      unmount();
    });

    it('does not clear Stock fetching when the provider picker blurs the route', () => {
      (globalThis as unknown as { __swapQuoteType?: string }).__swapQuoteType =
        'stock';
      const { rerender, unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );
      const fetchingSetter = (
        globalThis as unknown as { __swapQuoteFetchingSetter: jest.Mock }
      ).__swapQuoteFetchingSetter;
      fetchingSetter.mockClear();
      routeMock.mockReturnValue({
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'swap' },
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);
      act(() => jest.runAllTimers());
      expect(fetchingSetter).not.toHaveBeenCalledWith(false);
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      unmount();
    });

    it.each(['changed', 'round-trip', 'same-value'])(
      'waits for trailing Stock input before resuming once (scenario=%s)',
      (scenario) => {
        jest
          .mocked(useDebounce)
          .mockImplementation(
            jest.requireActual<typeof import('../../../hooks/useDebounce')>(
              '../../../hooks/useDebounce',
            ).useDebounce,
          );
        (
          globalThis as unknown as { __swapQuoteType?: string }
        ).__swapQuoteType = 'stock';
        amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
        const { result, rerender, unmount } = renderHook(() => {
          useSwapQuote();
          return useSwapActions().current;
        });
        act(() => getTabFocusCallback()(true, false));
        jest.mocked(result.current.quoteAction).mockClear();
        jest.mocked(result.current.resumeQuoteAction).mockClear();
        amountFixture.__swapQuoteFromAmount = {
          value: scenario === 'same-value' ? '100' : '101',
          isInput: true,
        };
        rerender(undefined);
        if (scenario === 'round-trip') {
          amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
          rerender(undefined);
        }
        lockFixture.__swapQuoteLocked = true;
        rerender(undefined);
        lockFixture.__swapQuoteLocked = false;
        rerender(undefined);
        expect(result.current.resumeQuoteAction).not.toHaveBeenCalled();
        act(() => jest.advanceTimersByTime(500));
        expect(result.current.resumeQuoteAction).toHaveBeenCalledTimes(1);
        expect(result.current.quoteAction).not.toHaveBeenCalled();
        act(() => jest.advanceTimersByTime(500));
        expect(result.current.resumeQuoteAction).toHaveBeenCalledTimes(1);
        expect(result.current.quoteAction).not.toHaveBeenCalled();
        unmount();
      },
    );

    it('keeps the existing quote through a destination published after blur', () => {
      amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
      const { result, unmount } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      act(() => getTabFocusCallback()(true, false));
      jest.mocked(result.current.closeQuoteEvent).mockClear();
      act(() => getTabFocusCallback()(false, true));
      routeMock.mockReturnValue({
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'swap' },
      });
      act(() => jest.runAllTimers());
      expect(result.current.closeQuoteEvent).not.toHaveBeenCalled();
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      unmount();
    });

    it('does not resume a hidden Swap owner for another store provider picker', () => {
      amountFixture.__swapQuoteFromAmount = { value: '100', isInput: true };
      const { result, unmount } = renderHook(() => {
        useSwapQuote();
        return useSwapActions().current;
      });
      act(() => getTabFocusCallback()(true, false));
      act(() => getTabFocusCallback()(false, false));
      act(() => jest.runAllTimers());
      jest.mocked(result.current.resumeQuoteAction).mockClear();
      routeMock.mockReturnValue({
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'marketSwap' },
      });
      act(() => getTabFocusCallback()(false, true));
      act(() => jest.runAllTimers());
      expect(result.current.resumeQuoteAction).not.toHaveBeenCalled();
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      unmount();
    });

    it('resumes native Pro market input even when generic Swap amounts are empty', () => {
      if (!isNative) return;
      swapProFeatureConfig.enabled = true;
      try {
        (
          globalThis as unknown as { __swapQuoteType?: string }
        ).__swapQuoteType = 'limit';
        (
          globalThis as unknown as { __swapQuoteProTradeType?: string }
        ).__swapQuoteProTradeType = 'market';
        (
          globalThis as unknown as { __swapQuoteProAmount?: string }
        ).__swapQuoteProAmount = '1';
        const { result, rerender, unmount } = renderHook(() => {
          useSwapQuote();
          return useSwapActions().current;
        });
        act(() => getTabFocusCallback()(true, false));
        jest.mocked(result.current.resumeQuoteAction).mockClear();
        lockFixture.__swapQuoteLocked = true;
        rerender(undefined);
        lockFixture.__swapQuoteLocked = false;
        rerender(undefined);
        expect(result.current.resumeQuoteAction).toHaveBeenCalledTimes(1);
        unmount();
      } finally {
        swapProFeatureConfig.enabled = false;
      }
    });

    it('removes listeners when a focused route is unmounted without a blur', () => {
      const { result, unmount } = renderHook(() => {
        useSwapQuote({ isEmbeddedSwap: true });
        return useSwapActions().current.quoteEventHandler;
      });
      const quoteEventHandler = result.current;
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      expect(
        eventBus.listenerCount(EAppEventBusNames.SwapApprovingSuccess),
      ).toBe(1);

      unmount();
      act(() => jest.runAllTimers());

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      expect(
        eventBus.listenerCount(EAppEventBusNames.SwapApprovingSuccess),
      ).toBe(0);
      eventBus.emit(EAppEventBusNames.SwapQuoteEvent, { type: 'test' });
      expect(quoteEventHandler).not.toHaveBeenCalled();
    });

    it('cleans listeners when the provider picker route is also unmounted', () => {
      routeMock.mockReturnValue({
        key: 'provider-picker',
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'swap' },
      });
      const { unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      unmount();

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      expect(
        eventBus.listenerCount(EAppEventBusNames.SwapApprovingSuccess),
      ).toBe(0);
    });

    it('keeps receiving quotes while the provider picker blurs the swap route', () => {
      const { result, rerender } = renderHook(() => {
        useSwapQuote({ isEmbeddedSwap: true });
        return useSwapActions().current.quoteEventHandler;
      });
      routeMock.mockReturnValue({
        key: 'provider-picker',
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'swap' },
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);
      act(() => jest.runAllTimers());

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      expect(
        eventBus.listenerCount(EAppEventBusNames.SwapApprovingSuccess),
      ).toBe(1);
      eventBus.emit(EAppEventBusNames.SwapQuoteEvent, { type: 'test' });
      expect(result.current).toHaveBeenCalledTimes(1);
    });

    it('receives quotes while the native provider picker route settles after focus loss', () => {
      if (!isNative) {
        return;
      }

      const { result, rerender } = renderHook(() => {
        useSwapQuote({ isEmbeddedSwap: true });
        return useSwapActions().current.quoteEventHandler;
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      expect(
        eventBus.listenerCount(EAppEventBusNames.SwapApprovingSuccess),
      ).toBe(1);
      eventBus.emit(EAppEventBusNames.SwapQuoteEvent, { type: 'gap' });
      expect(result.current).toHaveBeenCalledTimes(1);

      routeMock.mockReturnValue({
        key: 'provider-picker',
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'swap' },
      });
      act(() => jest.runAllTimers());

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      expect(
        eventBus.listenerCount(EAppEventBusNames.SwapApprovingSuccess),
      ).toBe(1);
      eventBus.emit(EAppEventBusNames.SwapQuoteEvent, { type: 'test' });
      expect(result.current).toHaveBeenCalledTimes(2);
    });

    it('pauses the quote before an unfocused route unmounts', () => {
      if (!isNative) {
        return;
      }

      const { unmount, rerender } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );
      focusMock.mockReturnValue(false);
      rerender(undefined);
      unmount();
      expect(lifecycleActions.current.closeQuoteEvent).toHaveBeenCalledWith(
        'quote-1',
      );
      const closeCount =
        lifecycleActions.current.closeQuoteEvent.mock.calls.length;
      act(() => jest.runAllTimers());
      expect(lifecycleActions.current.closeQuoteEvent).toHaveBeenCalledTimes(
        closeCount,
      );
    });

    it('drives tab visibility through the real focus listener', () => {
      const { unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: false }),
      );
      act(() => getTabFocusCallback()(true, false));
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);

      act(() => getTabFocusCallback()(false, true));
      if (isNative) {
        expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(
          2,
        );
      }
      act(() => jest.runAllTimers());

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      unmount();
    });

    it('flushes hidden-tab cleanup before native unmount completes', () => {
      if (!isNative) {
        return;
      }

      const { unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: false }),
      );
      act(() => getTabFocusCallback()(true, false));
      act(() => getTabFocusCallback()(false, true));
      unmount();

      expect(lifecycleActions.current.closeQuoteEvent).toHaveBeenCalledWith(
        'quote-1',
      );
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
      const closeCount =
        lifecycleActions.current.closeQuoteEvent.mock.calls.length;
      act(() => jest.runAllTimers());
      expect(lifecycleActions.current.closeQuoteEvent).toHaveBeenCalledTimes(
        closeCount,
      );
    });

    it('keeps quote listeners flat when the quote address changes', () => {
      if (!isNative) {
        return;
      }

      addressInfo.address = '0x1';
      const { rerender, unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);

      addressInfo.address = '0x2';
      rerender(undefined);
      addressInfo.address = '0x3';
      rerender(undefined);
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);

      unmount();
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(0);
    });

    it('keeps tab quotes alive for the provider picker and cancels stale hides', () => {
      const { unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: false }),
      );
      act(() => getTabFocusCallback()(true, false));
      routeMock.mockReturnValue({
        key: 'provider-picker',
        name: EModalSwapRoutes.SwapProviderSelect,
        params: { storeName: 'swap' },
      });
      act(() => getTabFocusCallback()(false, true));
      act(() => jest.runAllTimers());

      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      eventBus.emit(EAppEventBusNames.SwapQuoteEvent, { type: 'picker' });
      expect(lifecycleActions.current.quoteEventHandler).toHaveBeenCalledTimes(
        1,
      );

      routeMock.mockReturnValue({ key: 'swap', name: 'Swap' });
      act(() => getTabFocusCallback()(true, false));
      act(() => getTabFocusCallback()(false, true));
      act(() => getTabFocusCallback()(true, false));
      act(() => jest.runAllTimers());
      expect(eventBus.listenerCount(EAppEventBusNames.SwapQuoteEvent)).toBe(2);
      unmount();
    });

    it.each<{
      name: string;
      type:
        | ESwapTabSwitchType.LIMIT
        | ESwapTabSwitchType.STOCK
        | ESwapTabSwitchType.SWAP;
      input: string;
      staleAllowance?: boolean;
      staleMultiplier?: boolean;
      settle: boolean;
    }>([
      {
        name: 'LIMIT BUY',
        type: ESwapTabSwitchType.LIMIT,
        input: '1',
        settle: true,
      },
      {
        name: 'LIMIT BUY with a different raw amount',
        type: ESwapTabSwitchType.LIMIT,
        input: '1.00',
        settle: false,
      },
      {
        name: 'STOCK numeric match',
        type: ESwapTabSwitchType.STOCK,
        input: '1.00',
        settle: true,
      },
      {
        name: 'STOCK stale allowance',
        type: ESwapTabSwitchType.STOCK,
        input: '1.00',
        staleAllowance: true,
        settle: false,
      },
      {
        name: 'SELL stale request precision',
        type: ESwapTabSwitchType.SWAP,
        input: '1.00',
        settle: false,
      },
      {
        name: 'SELL outdated output multiplier',
        type: ESwapTabSwitchType.SWAP,
        input: '1',
        staleMultiplier: true,
        settle: false,
      },
    ])(
      'checks $name against current form amounts on blur',
      ({ input, type, staleAllowance, staleMultiplier, settle }) => {
        const limit = type === ESwapTabSwitchType.LIMIT;
        const fromToken = {
          ...approvedTrade.fromToken,
          balanceMultiplier: limit ? '2' : undefined,
        };
        const toToken = approvedTrade.toToken;
        const kind = limit ? ESwapQuoteKind.BUY : ESwapQuoteKind.SELL;
        const protocol = {
          [ESwapTabSwitchType.LIMIT]: EProtocolOfExchange.LIMIT,
          [ESwapTabSwitchType.STOCK]: EProtocolOfExchange.STOCK,
          [ESwapTabSwitchType.SWAP]: EProtocolOfExchange.SWAP,
        }[type];
        const fromAmount = limit ? '2' : input;
        const toAmount = limit ? input : '2';
        const quote: IFetchQuoteResult = {
          kind,
          protocol,
          eventId: 'current',
          info: { provider: 'dex', providerName: 'DEX' },
          fromTokenInfo: fromToken,
          toTokenInfo: staleMultiplier
            ? { ...toToken, balanceMultiplier: '2' }
            : toToken,
          fromAmount: '1',
          toAmount: limit ? '1' : '2',
          allowanceResult: staleAllowance
            ? { amount: '1', allowanceTarget: 'spender' }
            : undefined,
        };
        // An outdated allowance can still be displayed, but it cannot settle.
        const scope = getSwapQuoteInputScope({
          fromToken,
          toToken,
          fromAmount,
          toAmount,
          swapType: type,
        });
        expect(scope.matches(quote)).toBe(settle || Boolean(staleAllowance));
        expect(hasSwapQuoteAllowanceMismatch(quote, scope.rawFromAmount)).toBe(
          Boolean(staleAllowance),
        );
        typeFixture.__swapQuoteType = type;
        tokenFixture.__swapQuoteFromToken = fromToken;
        tokenFixture.__swapQuoteToToken = toToken;
        amountFixture.__swapQuoteFromAmount = {
          value: fromAmount,
          isInput: !limit,
        };
        amountFixture.__swapQuoteToAmount = { value: toAmount, isInput: limit };
        quoteFixture.__swapQuoteActionLock = {
          quoteRequestId: 'pending',
          fromToken,
          toToken,
          type,
          kind,
          fromTokenAmount: limit ? '2' : '1',
          toTokenAmount: toAmount,
          rawFromTokenAmount: '1',
          rawToTokenAmount: quote.toAmount,
        };
        quoteFixture.__swapQuoteList = [quote];
        quoteFixture.__swapQuoteTotalCount = { count: 3, eventId: 'current' };
        quoteFixture.__swapQuoteProviderKeys = ['dex-DEX'];
        quoteFixture.__swapQuoteFetching = true;
        const { rerender, unmount } = renderHook(() =>
          useSwapQuote({ isEmbeddedSwap: true }),
        );
        const {
          __swapQuoteCompletedSetter: completed,
          __swapQuoteListSetter: list,
        } = globalThis as typeof globalThis & {
          __swapQuoteCompletedSetter: jest.Mock;
          __swapQuoteListSetter: jest.Mock;
        };
        completed.mockClear();
        list.mockClear();
        routeMock.mockReturnValue({
          key: 'swap-modal',
          name: EModalSwapRoutes.SwapMainLand,
        });
        focusMock.mockReturnValue(false);
        rerender(undefined);
        act(() => jest.runAllTimers());
        if (settle) {
          expect(completed).toHaveBeenCalledWith(true);
          expect(list).not.toHaveBeenCalledWith([]);
        } else {
          expect(completed).not.toHaveBeenCalledWith(true);
          expect(list).toHaveBeenCalledWith([]);
        }
        unmount();
      },
    );

    it('settles an actionable partial quote stream on focus loss without wiping quotes (OK-68861)', () => {
      const fromToken: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '',
        symbol: 'BNB',
        decimals: 18,
        isNative: true,
      };
      const toToken: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
        symbol: 'USDC',
        decimals: 18,
      };
      const partialQuote = {
        quoteId: 'quote-fast-1',
        eventId: 'evt-1',
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        fromAmount: '0.05',
        toAmount: '22.25',
        instantRate: '445',
        info: {
          provider: 'okx',
          providerName: 'OKX',
        },
      } satisfies IFetchQuoteResult;

      Object.assign(addressInfo, {
        address: '0xbsc-user',
        networkId: 'evm--56',
        accountInfo: { account: { id: 'hd-1--0--56' } },
      });
      tokenFixture.__swapQuoteFromToken = fromToken;
      tokenFixture.__swapQuoteToToken = toToken;
      amountFixture.__swapQuoteFromAmount = { value: '0.05', isInput: true };
      amountFixture.__swapQuoteToAmount = { value: '22.25', isInput: false };
      quoteFixture.__swapQuoteActionLock = {
        quoteRequestId: 'quote-req-1',
        actionLock: true,
        type: ESwapTabSwitchType.SWAP,
        kind: ESwapQuoteKind.SELL,
        accountId: 'hd-1--0--56',
        address: '0xbsc-user',
        receivingAddress: '0xbsc-user',
        fromToken,
        toToken,
        fromTokenAmount: '0.05',
        toTokenAmount: '22.25',
        rawFromTokenAmount: '0.05',
        rawToTokenAmount: '22.25',
      };
      quoteFixture.__swapQuoteList = [partialQuote];
      quoteFixture.__swapQuoteProviderKeys = ['okx-OKX'];
      quoteFixture.__swapQuoteTotalCount = {
        eventId: 'evt-1',
        count: 9,
        totalQuoteCountReceived: true,
      };
      quoteFixture.__swapQuoteEventCompleted = false;
      quoteFixture.__swapQuoteFetching = false;

      const quoteListSetter = (
        globalThis as unknown as { __swapQuoteListSetter: jest.Mock }
      ).__swapQuoteListSetter;
      const totalCountSetter = (
        globalThis as unknown as { __swapQuoteTotalCountSetter: jest.Mock }
      ).__swapQuoteTotalCountSetter;
      const completedSetter = (
        globalThis as unknown as { __swapQuoteCompletedSetter: jest.Mock }
      ).__swapQuoteCompletedSetter;

      const { result, rerender, unmount } = renderHook(() => {
        useSwapQuote({ isEmbeddedSwap: true });
        return useSwapActions().current;
      });

      quoteListSetter.mockClear();
      totalCountSetter.mockClear();
      completedSetter.mockClear();
      jest.mocked(result.current.closeQuoteEvent).mockClear();
      jest.mocked(result.current.quoteAction).mockClear();

      routeMock.mockReturnValue({
        key: 'swap-modal',
        name: EModalSwapRoutes.SwapMainLand,
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);
      act(() => jest.advanceTimersByTime(300));

      expect(result.current.closeQuoteEvent).toHaveBeenCalledWith(
        'quote-req-1',
      );
      expect(completedSetter).toHaveBeenCalledWith(true);
      expect(quoteListSetter).not.toHaveBeenCalledWith([]);
      expect(totalCountSetter).not.toHaveBeenCalledWith({ count: 0 });

      routeMock.mockReturnValue({ key: 'home', name: 'Home' });
      focusMock.mockReturnValue(true);
      rerender(undefined);

      expect(result.current.quoteAction).toHaveBeenCalledTimes(1);

      // The resumed transport never publishes a provider or terminal event.
      // Drive the lock as quoteAction does and expire only its current request.
      quoteFixture.__swapQuoteActionLock = {
        ...quoteFixture.__swapQuoteActionLock,
        quoteRequestId: 'resumed',
        actionLock: true,
      };
      quoteFixture.__swapQuoteFetching = true;
      quoteFixture.__swapQuoteTotalCount = { count: 0 };
      quoteFixture.__swapQuoteProviderKeys = [];
      rerender(undefined);
      // Preparation (closeApproving and the background call) must not use up
      // the timeout of the newly registered quote stream.
      act(() => jest.advanceTimersByTime(30_000));
      const streamStartedAt = Date.now();
      quoteFixture.__swapQuoteActionLock = {
        ...quoteFixture.__swapQuoteActionLock,
        streamStartedAt,
      };
      rerender(undefined);
      act(() => jest.advanceTimersByTime(swapQuoteEventTimeout - 1));
      expect(result.current.requireManualQuoteRefresh).not.toHaveBeenCalled();
      act(() => jest.advanceTimersByTime(1));
      expect(result.current.requireManualQuoteRefresh).toHaveBeenCalledTimes(1);
      expect(result.current.requireManualQuoteRefresh).toHaveBeenCalledWith(
        'resumed',
        { elapsedMs: swapQuoteEventTimeout, streamStartedAt },
      );
      expect(result.current.quoteAction).toHaveBeenCalledTimes(1);
      unmount();
    });

    it('retains the previous actionable quote when an in-flight auto-refresh is paused on focus loss (OK-68861)', () => {
      const fromToken: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '',
        symbol: 'BNB',
        decimals: 18,
        isNative: true,
      };
      const toToken: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
        symbol: 'USDC',
        decimals: 18,
      };
      const retainedQuote = {
        quoteId: 'quote-prev-1',
        eventId: 'evt-1',
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        fromAmount: '0.05',
        toAmount: '22.25',
        instantRate: '445',
        info: {
          provider: 'okx',
          providerName: 'OKX',
        },
      } satisfies IFetchQuoteResult;

      Object.assign(addressInfo, {
        address: '0xbsc-user',
        networkId: 'evm--56',
        accountInfo: { account: { id: 'hd-1--0--56' } },
      });
      tokenFixture.__swapQuoteFromToken = fromToken;
      tokenFixture.__swapQuoteToToken = toToken;
      amountFixture.__swapQuoteFromAmount = { value: '0.05', isInput: true };
      amountFixture.__swapQuoteToAmount = { value: '22.25', isInput: false };
      quoteFixture.__swapQuoteActionLock = {
        quoteRequestId: 'quote-req-2',
        type: ESwapTabSwitchType.SWAP,
        kind: ESwapQuoteKind.SELL,
        accountId: 'hd-1--0--56',
        address: '0xbsc-user',
        receivingAddress: '0xbsc-user',
        fromToken,
        toToken,
        fromTokenAmount: '0.05',
        toTokenAmount: '22.25',
        rawFromTokenAmount: '0.05',
        rawToTokenAmount: '22.25',
      };
      quoteFixture.__swapQuoteList = [retainedQuote];
      quoteFixture.__swapQuoteProviderKeys = [];
      quoteFixture.__swapQuoteTotalCount = {
        eventId: 'evt-2',
        count: 9,
        totalQuoteCountReceived: true,
      };
      quoteFixture.__swapQuoteEventCompleted = false;
      quoteFixture.__swapQuoteFetching = true;

      const quoteListSetter = (
        globalThis as unknown as { __swapQuoteListSetter: jest.Mock }
      ).__swapQuoteListSetter;
      const totalCountSetter = (
        globalThis as unknown as { __swapQuoteTotalCountSetter: jest.Mock }
      ).__swapQuoteTotalCountSetter;
      const completedSetter = (
        globalThis as unknown as { __swapQuoteCompletedSetter: jest.Mock }
      ).__swapQuoteCompletedSetter;
      const providerKeysSetter = (
        globalThis as unknown as { __swapQuoteProviderKeysSetter: jest.Mock }
      ).__swapQuoteProviderKeysSetter;
      const receivedCountSetter = (
        globalThis as unknown as { __swapQuoteReceivedCountSetter: jest.Mock }
      ).__swapQuoteReceivedCountSetter;

      const { rerender, unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );

      quoteListSetter.mockClear();
      totalCountSetter.mockClear();
      completedSetter.mockClear();
      providerKeysSetter.mockClear();
      receivedCountSetter.mockClear();

      routeMock.mockReturnValue({
        key: 'swap-modal',
        name: EModalSwapRoutes.SwapMainLand,
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);
      act(() => jest.runAllTimers());

      expect(providerKeysSetter).toHaveBeenCalledWith([]);
      expect(receivedCountSetter).toHaveBeenCalledWith(0);
      expect(totalCountSetter).toHaveBeenCalledWith({ count: 0 });
      expect(quoteListSetter).toHaveBeenCalledWith([retainedQuote]);
      expect(completedSetter).toHaveBeenCalledWith(true);
      unmount();
    });

    it('preserves responders when manual provider A is pending and only B refreshed on blur', () => {
      const { fromToken, toToken } = approvedTrade;
      const retained: IFetchQuoteResult = {
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        eventId: 'refresh',
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        fromAmount: '1',
        toAmount: '3',
        info: { provider: 'A', providerName: 'A' },
      };
      const returned = {
        ...retained,
        info: { provider: 'B', providerName: 'B' },
        toAmount: '2',
      };
      tokenFixture.__swapQuoteFromToken = fromToken;
      tokenFixture.__swapQuoteToToken = toToken;
      amountFixture.__swapQuoteFromAmount = { value: '1', isInput: true };
      amountFixture.__swapQuoteToAmount = { value: '3', isInput: false };
      quoteFixture.__swapQuoteActionLock = {
        quoteRequestId: 'refresh',
        type: ESwapTabSwitchType.SWAP,
        fromToken,
        toToken,
        fromTokenAmount: '1',
      };
      quoteFixture.__swapQuoteList = [retained, returned];
      quoteFixture.__swapQuoteIntent = {
        type: 'manual-provider',
        info: retained.info,
      };
      quoteFixture.__swapQuoteProviderKeys = ['B-B'];
      quoteFixture.__swapQuoteTotalCount = { eventId: 'refresh', count: 2 };
      const { rerender, unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );
      const setters = globalThis as typeof globalThis & {
        __swapQuoteProviderKeysSetter: jest.Mock;
        __swapQuoteReceivedCountSetter: jest.Mock;
        __swapQuoteTotalCountSetter: jest.Mock;
        __swapQuoteCompletedSetter: jest.Mock;
      };
      jest.clearAllMocks();
      routeMock.mockReturnValue({
        key: 'swap-modal',
        name: EModalSwapRoutes.SwapMainLand,
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);
      act(() => jest.runAllTimers());
      expect(setters.__swapQuoteProviderKeysSetter).not.toHaveBeenCalled();
      expect(setters.__swapQuoteReceivedCountSetter).not.toHaveBeenCalled();
      expect(setters.__swapQuoteTotalCountSetter).toHaveBeenCalledWith({
        eventId: 'refresh',
        count: 2,
        paused: true,
      });
      expect(setters.__swapQuoteCompletedSetter).toHaveBeenCalledWith(true);
      unmount();
    });

    it('keeps the store-selected live quote when a zero-output limit response precedes it in list order (OK-68861)', () => {
      const fromToken: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '',
        symbol: 'BNB',
        decimals: 18,
        isNative: true,
      };
      const toToken: ISwapToken = {
        networkId: 'evm--56',
        contractAddress: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
        symbol: 'USDC',
        decimals: 18,
      };
      const limitZeroQuote = {
        quoteId: 'limit-zero-evt2',
        eventId: 'evt-2',
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        fromAmount: '0.05',
        toAmount: '0',
        limit: { min: '0.1' },
        info: { provider: 'limitDex', providerName: 'LimitDex' },
      } satisfies IFetchQuoteResult;
      const staleHigherUnrefreshedQuote = {
        quoteId: 'stale-high-evt1',
        eventId: 'evt-2',
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        fromAmount: '0.05',
        toAmount: '25',
        info: { provider: 'slowDex', providerName: 'SlowDex' },
      } satisfies IFetchQuoteResult;
      const liveUsableQuote = {
        quoteId: 'live-usable-evt2',
        eventId: 'evt-2',
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        fromAmount: '0.05',
        toAmount: '22',
        info: { provider: 'okx', providerName: 'OKX' },
      } satisfies IFetchQuoteResult;

      Object.assign(addressInfo, {
        address: '0xbsc-user',
        networkId: 'evm--56',
        accountInfo: { account: { id: 'hd-1--0--56' } },
      });
      tokenFixture.__swapQuoteFromToken = fromToken;
      tokenFixture.__swapQuoteToToken = toToken;
      amountFixture.__swapQuoteFromAmount = { value: '0.05', isInput: true };
      amountFixture.__swapQuoteToAmount = { value: '22', isInput: false };
      quoteFixture.__swapQuoteActionLock = {
        quoteRequestId: 'quote-req-refresh',
        type: ESwapTabSwitchType.SWAP,
        kind: ESwapQuoteKind.SELL,
        accountId: 'hd-1--0--56',
        address: '0xbsc-user',
        receivingAddress: '0xbsc-user',
        fromToken,
        toToken,
        fromTokenAmount: '0.05',
        toTokenAmount: '22',
        rawFromTokenAmount: '0.05',
        rawToTokenAmount: '22',
      };
      quoteFixture.__swapQuoteList = [
        limitZeroQuote,
        staleHigherUnrefreshedQuote,
        liveUsableQuote,
      ];
      quoteFixture.__swapQuoteProviderKeys = ['limitDex-LimitDex', 'okx-OKX'];
      quoteFixture.__swapQuoteTotalCount = {
        eventId: 'evt-2',
        count: 5,
        totalQuoteCountReceived: true,
      };
      quoteFixture.__swapQuoteEventCompleted = false;
      quoteFixture.__swapQuoteFetching = false;

      const quoteListSetter = (
        globalThis as unknown as { __swapQuoteListSetter: jest.Mock }
      ).__swapQuoteListSetter;
      const totalCountSetter = (
        globalThis as unknown as { __swapQuoteTotalCountSetter: jest.Mock }
      ).__swapQuoteTotalCountSetter;
      const completedSetter = (
        globalThis as unknown as { __swapQuoteCompletedSetter: jest.Mock }
      ).__swapQuoteCompletedSetter;
      const providerKeysSetter = (
        globalThis as unknown as { __swapQuoteProviderKeysSetter: jest.Mock }
      ).__swapQuoteProviderKeysSetter;

      const { rerender, unmount } = renderHook(() =>
        useSwapQuote({ isEmbeddedSwap: true }),
      );

      quoteListSetter.mockClear();
      totalCountSetter.mockClear();
      completedSetter.mockClear();
      providerKeysSetter.mockClear();

      routeMock.mockReturnValue({
        key: 'swap-modal',
        name: EModalSwapRoutes.SwapMainLand,
      });
      focusMock.mockReturnValue(false);
      rerender(undefined);
      act(() => jest.runAllTimers());

      expect(completedSetter).toHaveBeenCalledWith(true);
      expect(providerKeysSetter).not.toHaveBeenCalledWith([]);
      expect(totalCountSetter).not.toHaveBeenCalledWith({ count: 0 });
      expect(quoteListSetter).not.toHaveBeenCalled();
      unmount();
    });
  },
);
