/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import {
  EProtocolOfExchange,
  ESwapAlertActionType,
  ESwapAlertLevel,
  ESwapDirectionType,
  ESwapQuoteKind,
  ESwapTabSwitchType,
  type ISwapAlertState,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  ProviderJotaiContextSwap,
  swapAlertsAtom,
  swapFromTokenAmountAtom,
  swapManualSelectQuoteProvidersAtom,
  swapQuoteActionLockAtom,
  swapQuoteCurrentEventListAtom,
  swapQuoteCurrentEventProviderKeysAtom,
  swapQuoteCurrentSelectAtom,
  swapQuoteEventCompletedAtom,
  swapQuoteEventTotalCountAtom,
  swapQuoteListAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapShouldRefreshQuoteAtom,
  swapStockSelectedFromTokenBalanceAtom,
  swapToTokenAmountAtom,
  swapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap/atoms';
import {
  buildSwapBalanceAccountIdentity,
  buildSwapBalanceOwner,
} from '../utils/swapBalanceOwnerUtils';

import { useSwapActionState, useSwapQuoteProgressState } from './useSwapState';

import type { useSwapAddressInfo } from './useSwapAccount';
import type { IXmrSwapPaymentStatus } from './useSwapXmrPaymentCheck';

type ISwapAddressInfo = ReturnType<typeof useSwapAddressInfo>;
type IUnsupportedContext = NonNullable<
  ISwapAlertState['accountNetworkUnsupportedContext']
>;

let mockFromAddressInfo: ISwapAddressInfo;
let mockToAddressInfo: ISwapAddressInfo;
const mockIntl = {
  formatMessage: ({ id }: { id: string }, _values?: Record<string, string>) =>
    id,
};
let mockManualCreating: { isLoading: boolean; key?: string } = {
  isLoading: false,
};
const mockInvalidateSwapWarningCheck = jest.fn();
const mockCheckSwapWarning = jest.fn();
let mockIsFocused = false;

jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('../../../states/jotai/contexts/swap/actions', () => ({
  useSwapActions: () => ({
    current: {
      checkSwapWarning: mockCheckSwapWarning,
      invalidateSwapWarningCheck: mockInvalidateSwapWarningCheck,
    },
  }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorStorageInitDoneAtom: () => [true],
  useIsAccountSelectorActiveAccountInitDone: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: { wallets: [] }, isLoading: false }),
}));
jest.mock('../../../hooks/useDebounce', () => ({
  useDebounce: <T,>(value: T) => value,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsAtom: () => [{ swapIncognitoMode: false }],
  useAccountManualCreatingAtom: () => [mockManualCreating],
  useInAppNotificationAtom: () => [{ swapApprovingLoading: false }],
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./useSwapAccount', () => ({
  useSwapAddressInfo: (direction: ESwapDirectionType) =>
    direction === ESwapDirectionType.TO
      ? mockToAddressInfo
      : mockFromAddressInfo,
}));

const payToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xusdc',
  symbol: 'USDC',
  decimals: 6,
  isNative: false,
};
const stockToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xaapl',
  symbol: 'AAPL',
  decimals: 18,
  isNative: false,
  isStock: true,
};

function buildAccountInfo(
  accountId: string,
  walletId: string,
): IAccountSelectorActiveAccountInfo {
  const account: INetworkAccount = {
    id: accountId,
    name: accountId,
    type: undefined,
    path: "m/44'/60'/0'/0/0",
    coinType: '60',
    impl: 'evm',
    pub: '',
    address: `0x${accountId}`,
    addressDetail: {
      address: `0x${accountId}`,
      baseAddress: `0x${accountId}`,
      normalizedAddress: `0x${accountId}`,
      displayAddress: `0x${accountId}`,
      networkId: payToken.networkId,
      isValid: true,
      allowEmptyAddress: false,
    },
  };
  return {
    ready: true,
    account,
    indexedAccount: {
      id: `${walletId}--0`,
      name: accountId,
      walletId,
      index: 0,
      idHash: '',
    },
    dbAccount: undefined,
    accountName: accountId,
    wallet: {
      id: walletId,
      name: walletId,
      type: 'hd',
      backuped: true,
      accounts: [],
      nextIds: {},
      walletNo: 1,
    },
    device: undefined,
    network: undefined,
    vaultSettings: undefined,
    deriveType: undefined,
    deriveInfoItems: [],
  };
}

const fromAccountInfo = buildAccountInfo('from-account', 'hd-1');
const toAccountInfo = buildAccountInfo('to-account', 'hd-2');

function buildUnsupportedAlert(
  directionType = ESwapDirectionType.FROM,
  context: Partial<IUnsupportedContext> = {},
  alertLevel = ESwapAlertLevel.ERROR,
): ISwapAlertState {
  const accountInfo =
    directionType === ESwapDirectionType.TO ? toAccountInfo : fromAccountInfo;
  return {
    message: 'Account does not support this network',
    alertLevel,
    isAccountNetworkUnsupported: true,
    accountNetworkUnsupportedContext: {
      accountId: accountInfo.account?.id,
      walletId: accountInfo.wallet?.id,
      networkId: payToken.networkId,
      directionType,
      ...context,
    },
  };
}

const ordinaryQuoteError: ISwapAlertState = {
  message: 'Provider error',
  alertLevel: ESwapAlertLevel.ERROR,
};

function createWrapper(alerts: ISwapAlertState[] = []) {
  const store = createStore();
  store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
  store.set(swapSelectFromTokenAtom(), payToken);
  store.set(swapSelectToTokenAtom(), stockToken);
  store.set(swapStockSelectedFromTokenBalanceAtom(), '0');
  store.set(swapAlertsAtom(), { states: alerts, quoteId: '' });

  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    );
  }
  return { store, Wrapper };
}

beforeEach(() => {
  globalJotaiStorageReadyHandler.resolveReady(true);
  jest.clearAllMocks();
  mockIsFocused = false;
  mockManualCreating = { isLoading: false };
  mockFromAddressInfo = {
    address: fromAccountInfo.account?.address,
    networkId: payToken.networkId,
    accountInfo: fromAccountInfo,
    activeAccount: fromAccountInfo,
    isAddressInfoReady: true,
    isRecipientValidationReady: true,
    usesCustomRecipient: false,
    validationScopeKey: '',
  };
  mockToAddressInfo = {
    address: toAccountInfo.account?.address,
    networkId: stockToken.networkId,
    accountInfo: toAccountInfo,
    activeAccount: toAccountInfo,
    isAddressInfoReady: true,
    isRecipientValidationReady: true,
    usesCustomRecipient: false,
    validationScopeKey: '',
  };
});

it.each<{
  balance: string;
  paymentStatus?: IXmrSwapPaymentStatus;
  label: ETranslations;
  disabled: boolean;
}>([
  {
    balance: '0.1',
    label: ETranslations.swap_top_up_token__action,
    disabled: false,
  },
  {
    balance: '0.1618',
    label: ETranslations.swap_page_toast_insufficient_balance_title,
    disabled: true,
  },
  {
    balance: '0.16182025',
    paymentStatus: 'checking',
    label: ETranslations.global_review,
    disabled: true,
  },
  {
    balance: '0.16182025',
    paymentStatus: 'insufficient',
    label: ETranslations.swap_page_toast_insufficient_balance_title,
    disabled: true,
  },
  {
    balance: '0.16182025',
    paymentStatus: 'sufficient',
    label: ETranslations.global_review,
    disabled: false,
  },
])(
  'sets the XMR action for balance $balance and payment status $paymentStatus',
  ({ balance, paymentStatus, label, disabled }) => {
    const { store, Wrapper } = createWrapper();
    const xmrToken: ISwapToken = {
      networkId: 'xmr--0',
      contractAddress: '',
      isNative: true,
      decimals: 12,
      symbol: 'XMR',
    };
    mockFromAddressInfo = {
      ...mockFromAddressInfo,
      address: `4${'aB'.repeat(47)}`,
      networkId: xmrToken.networkId,
    };
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectFromTokenAtom(), xmrToken);
    store.set(swapSelectToTokenAtom(), payToken);
    store.set(swapFromTokenAmountAtom(), { value: '0.1618', isInput: true });
    store.set(swapToTokenAmountAtom(), { value: '10', isInput: false });
    store.set(swapQuoteActionLockAtom(), {
      actionLock: false,
      type: ESwapTabSwitchType.SWAP,
      fromToken: xmrToken,
      toToken: payToken,
      fromTokenAmount: '0.1618',
      accountId: fromAccountInfo.account?.id,
      address: mockFromAddressInfo.address,
      receivingAddress: mockToAddressInfo.address,
    });
    store.set(swapQuoteListAtom(), [
      {
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: xmrToken,
        toTokenInfo: payToken,
        fromAmount: '0.1618',
        toAmount: '10',
        info: { provider: 'SwapChangelly', providerName: 'Changelly' },
      },
    ]);
    store.set(swapQuoteEventCompletedAtom(), true);
    store.set(swapSelectedFromTokenBalanceAtom(), balance);
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: xmrToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));

    const { result } = renderHook(() => useSwapActionState(paymentStatus), {
      wrapper: Wrapper,
    });
    expect(result.current.label).toBe(label);
    expect(result.current.disabled).toBe(disabled);
  },
);

it.each([
  { address: undefined, expectedLoading: false },
  { address: 'invalid-receiving-address', expectedLoading: false },
  { address: `4${'aB'.repeat(47)}`, expectedLoading: true },
])(
  'waits for a quote only when the XMR receiving address is usable ($expectedLoading)',
  ({ address, expectedLoading }) => {
    const { store, Wrapper } = createWrapper();
    const xmrToken: ISwapToken = {
      networkId: 'xmr--0',
      contractAddress: '',
      isNative: true,
      decimals: 12,
      symbol: 'XMR',
    };
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address,
      networkId: xmrToken.networkId,
    };
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectToTokenAtom(), xmrToken);
    store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.isQuoteActionLoading).toBe(expectedLoading);
    expect(result.current.disabled).toBe(true);
  },
);

it('shows only the previous rate for pending manual A and keeps Review disabled until A responds', () => {
  const { store, Wrapper } = createWrapper();
  const retained = {
    eventId: 'refresh',
    kind: ESwapQuoteKind.SELL,
    protocol: EProtocolOfExchange.STOCK,
    fromTokenInfo: payToken,
    toTokenInfo: stockToken,
    fromAmount: '1',
    toAmount: '3',
    info: { provider: 'A', providerName: 'A' },
  };
  const returned = {
    ...retained,
    info: { provider: 'B', providerName: 'B' },
    toAmount: '2',
  };
  store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
  store.set(swapToTokenAmountAtom(), { value: '3', isInput: false });
  store.set(swapStockSelectedFromTokenBalanceAtom(), '10');
  store.set(swapManualSelectQuoteProvidersAtom(), {
    type: 'manual-provider',
    info: retained.info,
  });
  store.set(swapQuoteListAtom(), [retained, returned]);
  store.set(swapQuoteCurrentEventProviderKeysAtom(), ['B-B']);
  store.set(swapQuoteEventTotalCountAtom(), {
    eventId: 'refresh',
    count: 2,
    paused: true,
  });
  store.set(swapQuoteEventCompletedAtom(), true);
  const { result } = renderHook(
    () => ({
      progress: useSwapQuoteProgressState(),
      action: useSwapActionState(),
    }),
    { wrapper: Wrapper },
  );
  expect(store.get(swapQuoteCurrentEventListAtom())).toEqual([returned]);
  expect(store.get(swapQuoteCurrentSelectAtom())).toBeUndefined();
  expect(result.current.progress.displayQuote).toMatchObject(retained);
  expect(result.current.progress.hasActionableQuote).toBe(false);
  expect(result.current.action).toMatchObject({
    disabled: true,
    isQuoteActionLoading: false,
  });
  const fresh = { ...retained, eventId: 'next', toAmount: '4' };
  act(() => {
    store.set(swapQuoteEventTotalCountAtom(), { eventId: 'next', count: 1 });
    store.set(swapQuoteCurrentEventProviderKeysAtom(), ['A-A']);
    store.set(swapQuoteListAtom(), [fresh]);
  });
  expect(store.get(swapQuoteCurrentSelectAtom())).toMatchObject(fresh);
  expect(result.current.progress.displayQuote).toMatchObject(fresh);
  expect(result.current.action.disabled).toBe(false);
});

it.each([
  {
    type: ESwapTabSwitchType.SWAP,
    token: payToken,
    input: '1',
    threshold: '30.034249',
    side: 'min',
  },
  {
    type: ESwapTabSwitchType.SWAP,
    token: payToken,
    input: '31',
    threshold: '30.034249',
    side: 'max',
  },
  {
    type: ESwapTabSwitchType.BRIDGE,
    token: { ...payToken, balanceMultiplier: '100' },
    input: '100',
    threshold: '3003.4249',
    side: 'min',
  },
  {
    type: ESwapTabSwitchType.BRIDGE,
    token: { ...payToken, balanceMultiplier: '100' },
    input: '3100',
    threshold: '3003.4249',
    side: 'max',
  },
] as const)(
  'shows the settled $type $side limit, allows retries after interruption and accepts the boundary',
  ({ type, token, input, threshold, side }) => {
    const { store, Wrapper } = createWrapper();
    const xmr: ISwapToken = {
      networkId: 'xmr--0',
      contractAddress: '',
      isNative: true,
      decimals: 12,
      symbol: 'XMR',
    };
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: `4${'aB'.repeat(47)}`,
      networkId: xmr.networkId,
    };
    const request = {
      actionLock: false,
      type,
      fromToken: token,
      toToken: xmr,
      fromTokenAmount: input,
      accountId: fromAccountInfo.account?.id,
      address: mockFromAddressInfo.address,
      receivingAddress: mockToAddressInfo.address,
    };
    // A provider can return only the limit, with neither amount populated.
    const quote = {
      eventId: 'round',
      protocol: EProtocolOfExchange.SWAP,
      kind: ESwapQuoteKind.SELL,
      info: { provider: 'A', providerName: 'A' },
      fromTokenInfo: token,
      toTokenInfo: xmr,
      limit: { [side]: '30.034249' },
    };
    store.set(swapTypeSwitchAtom(), type);
    store.set(swapSelectFromTokenAtom(), token);
    store.set(swapSelectToTokenAtom(), xmr);
    store.set(swapFromTokenAmountAtom(), { value: input, isInput: true });
    store.set(swapQuoteActionLockAtom(), request);
    store.set(swapQuoteEventTotalCountAtom(), { eventId: 'round', count: 2 });
    store.set(swapQuoteListAtom(), [quote]);
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.isQuoteActionLoading).toBe(true);

    act(() => store.set(swapQuoteEventCompletedAtom(), true));
    const rejected = {
      label:
        side === 'min'
          ? ETranslations.dust_swap_amount_too_small
          : ETranslations.provider_max_amount_required,
      disabled: true,
      isRefreshQuote: false,
      isQuoteActionLoading: false,
    };
    expect(result.current).toMatchObject(rejected);
    act(() => store.set(swapShouldRefreshQuoteAtom(), true));
    expect(result.current).toMatchObject(rejected);

    act(() => {
      store.set(swapSelectedFromTokenBalanceAtom(), '10000');
      store.set(swapToTokenAmountAtom(), { value: '2', isInput: false });
      store.set(swapShouldRefreshQuoteAtom(), false);
      store.set(swapQuoteListAtom(), [
        {
          ...quote,
          fromAmount: side === 'min' ? '1' : '31',
          toAmount: '2',
        },
      ]);
      store.set(swapQuoteEventCompletedAtom(), false);
      store.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'round',
        count: 2,
      });
    });
    expect(result.current).toMatchObject({
      disabled: true,
      isQuoteActionLoading: true,
    });

    act(() => {
      store.set(swapQuoteEventCompletedAtom(), true);
      store.set(swapQuoteEventTotalCountAtom(), {
        eventId: 'round',
        count: 2,
        interrupted: true,
      });
    });
    expect(result.current).toMatchObject({
      label: ETranslations.swap_page_button_refresh_quotes,
      disabled: false,
    });

    act(() => {
      store.set(swapShouldRefreshQuoteAtom(), true);
      store.set(swapQuoteListAtom(), [quote]);
    });
    expect(result.current).toMatchObject({
      label: ETranslations.swap_page_button_refresh_quotes,
      disabled: false,
      isRefreshQuote: true,
    });

    act(() => {
      store.set(swapQuoteEventTotalCountAtom(), { eventId: 'round', count: 2 });
      store.set(swapShouldRefreshQuoteAtom(), false);
      store.set(swapFromTokenAmountAtom(), { value: '2', isInput: true });
    });
    expect(result.current.label).not.toBe(rejected.label);
    expect(result.current.isQuoteActionLoading).toBe(true);

    act(() => {
      store.set(swapFromTokenAmountAtom(), { value: threshold, isInput: true });
      store.set(swapQuoteActionLockAtom(), {
        ...request,
        fromTokenAmount: threshold,
      });
      store.set(swapQuoteListAtom(), [
        { ...quote, fromAmount: quote.limit[side], toAmount: '0.1' },
      ]);
      store.set(swapToTokenAmountAtom(), { value: '0.1', isInput: false });
    });
    expect(result.current).toMatchObject({
      label: ETranslations.global_review,
      disabled: false,
      isRefreshQuote: false,
    });

    act(() => {
      store.set(swapQuoteListAtom(), []);
      store.set(swapShouldRefreshQuoteAtom(), true);
    });
    expect(result.current).toMatchObject({
      label: ETranslations.swap_page_button_refresh_quotes,
      disabled: false,
      isRefreshQuote: true,
    });
  },
);

describe('useSwapActionState zero-balance deposit gate', () => {
  const btcToken: ISwapToken = {
    networkId: 'btc--0',
    contractAddress: '',
    symbol: 'BTC',
    decimals: 8,
    isNative: true,
  };

  it('keeps the cached zero balance from offering a deposit while the form source resolves', () => {
    const { store, Wrapper } = createWrapper();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectFromTokenAtom(), btcToken);
    store.set(swapSelectedFromTokenBalanceAtom(), '0');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: btcToken,
          accountAddress: 'preferred-btc-address',
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));
    mockFromAddressInfo = {
      ...mockFromAddressInfo,
      address: undefined,
      networkId: btcToken.networkId,
      accountInfo: { ...fromAccountInfo, account: undefined },
      isAddressInfoReady: false,
    };
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.shouldDepositToTrade).toBe(true);

    // This cached zero is for a different address in the same wallet.
    mockFromAddressInfo = {
      ...mockFromAddressInfo,
      isImportedSourceAccountUnresolved: true,
    };
    act(() => rerender());

    expect(result.current.shouldDepositToTrade).toBe(false);
  });

  it('waits for the selected BTC address balance before evaluating an actionable quote', () => {
    const { store, Wrapper } = createWrapper();
    const setBalance = (accountAddress: string, balance: string) => {
      store.set(swapSelectedFromTokenBalanceAtom(), balance);
      store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
        ...meta,
        from: {
          ...buildSwapBalanceOwner({
            token: btcToken,
            accountAddress,
            accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
          }),
          unverified: false,
        },
      }));
    };
    mockFromAddressInfo = {
      ...mockFromAddressInfo,
      address: 'legacy-btc-address',
      networkId: btcToken.networkId,
      isImportedSourceAccountUnresolved: false,
    };
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectFromTokenAtom(), btcToken);
    store.set(swapSelectToTokenAtom(), payToken);
    store.set(swapFromTokenAmountAtom(), { value: '0.02', isInput: true });
    store.set(swapToTokenAmountAtom(), { value: '10', isInput: false });
    store.set(swapQuoteActionLockAtom(), {
      actionLock: false,
      type: ESwapTabSwitchType.SWAP,
      fromToken: btcToken,
      toToken: payToken,
      fromTokenAmount: '0.02',
      accountId: fromAccountInfo.account?.id,
      address: mockFromAddressInfo.address,
      receivingAddress: mockToAddressInfo.address,
    });
    store.set(swapQuoteListAtom(), [
      {
        protocol: EProtocolOfExchange.SWAP,
        kind: ESwapQuoteKind.SELL,
        fromTokenInfo: btcToken,
        toTokenInfo: payToken,
        fromAmount: '0.02',
        toAmount: '10',
        info: { provider: 'SwapChangelly', providerName: 'Changelly' },
      },
    ]);
    store.set(swapQuoteEventCompletedAtom(), true);
    setBalance('segwit-btc-address', '0.01');

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current).toMatchObject({
      label: ETranslations.global_review,
      disabled: true,
      shouldDepositToTrade: false,
    });

    act(() => store.set(swapShouldRefreshQuoteAtom(), true));
    expect(result.current).toMatchObject({
      label: ETranslations.swap_page_button_refresh_quotes,
      disabled: false,
    });

    act(() => {
      store.set(swapShouldRefreshQuoteAtom(), false);
      setBalance('legacy-btc-address', '0.01');
    });
    expect(result.current).toMatchObject({
      label: ETranslations.swap_top_up_token__action,
      disabled: false,
      shouldDepositToTrade: true,
    });

    // A stale quote behind the top-up entry: the action button no longer
    // refreshes, so the rate-line refresh must not defer to it.
    act(() => store.set(swapShouldRefreshQuoteAtom(), true));
    expect(result.current).toMatchObject({
      label: ETranslations.swap_top_up_token__action,
      disabled: false,
      shouldDepositToTrade: true,
      isRefreshQuote: false,
    });

    act(() => setBalance('legacy-btc-address', '0.04'));
    expect(result.current).toMatchObject({
      label: ETranslations.swap_page_button_refresh_quotes,
      disabled: false,
      shouldDepositToTrade: false,
      isRefreshQuote: true,
    });

    act(() => store.set(swapShouldRefreshQuoteAtom(), false));
    expect(result.current).toMatchObject({
      label: ETranslations.global_review,
      disabled: false,
    });

    const updatedToken = { ...payToken, balanceMultiplier: '2' };
    act(() => store.set(swapSelectToTokenAtom(), updatedToken));
    expect(result.current).toMatchObject({
      disabled: true,
      isQuoteActionLoading: true,
    });
    // A matching request cannot make a quote with an old multiplier reviewable.
    act(() =>
      store.set(swapQuoteActionLockAtom(), (lock) => ({
        ...lock,
        toToken: updatedToken,
      })),
    );
    expect(result.current).toMatchObject({
      label: ETranslations.swap_page_button_refresh_quotes,
      disabled: false,
      isRefreshQuote: true,
    });
  });

  it.each([ESwapDirectionType.FROM, ESwapDirectionType.TO])(
    'does not override a current %s unsupported-account error when addresses exist',
    (directionType) => {
      const { Wrapper } = createWrapper([buildUnsupportedAlert(directionType)]);
      const { result } = renderHook(() => useSwapActionState(), {
        wrapper: Wrapper,
      });

      expect(result.current.shouldDepositToTrade).toBe(false);
      expect(result.current.disabled).toBe(true);
    },
  );

  it('offers the top-up entry when the amount exceeds a partial balance', () => {
    const { store, Wrapper } = createWrapper();
    store.set(swapStockSelectedFromTokenBalanceAtom(), '5');
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.shouldDepositToTrade).toBe(false);

    act(() => {
      store.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
    });

    expect(result.current.shouldDepositToTrade).toBe(true);
    expect(result.current.label).toBe(ETranslations.swap_top_up_token__action);
    expect(result.current.disabled).toBe(false);

    act(() => {
      store.set(swapFromTokenAmountAtom(), { value: '5', isInput: true });
    });

    expect(result.current.shouldDepositToTrade).toBe(false);
  });

  it('offers the top-up entry for a partial BTC balance', () => {
    const { store, Wrapper } = createWrapper();
    mockFromAddressInfo = {
      ...mockFromAddressInfo,
      networkId: btcToken.networkId,
    };
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectFromTokenAtom(), btcToken);
    store.set(swapSelectToTokenAtom(), payToken);
    store.set(swapFromTokenAmountAtom(), { value: '0.5', isInput: true });
    store.set(swapSelectedFromTokenBalanceAtom(), '0.1');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: btcToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(true);
    expect(result.current.label).toBe(ETranslations.swap_top_up_token__action);
    expect(result.current.disabled).toBe(false);
  });

  it('keeps the disabled label when the shortfall comes from an unverified balance', () => {
    const { store, Wrapper } = createWrapper();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.LIMIT);
    store.set(swapSelectFromTokenAtom(), payToken);
    store.set(swapSelectToTokenAtom(), btcToken);
    store.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
    store.set(swapToTokenAmountAtom(), { value: '1', isInput: false });
    // A failed fetch leaves a placeholder figure that is not this account's
    // real balance, so it must not turn the button into a top-up prompt.
    store.set(swapSelectedFromTokenBalanceAtom(), '0');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: payToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: true,
      },
    }));

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.label).toBe(
      ETranslations.swap_page_toast_insufficient_balance_title,
    );
    expect(result.current.disabled).toBe(true);
  });

  it('ignores a balance that belongs to another account', () => {
    const { store, Wrapper } = createWrapper();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectFromTokenAtom(), payToken);
    store.set(swapSelectToTokenAtom(), btcToken);
    store.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
    // Left over from the previous source account until the reload lands.
    store.set(swapSelectedFromTokenBalanceAtom(), '5');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: payToken,
          accountAddress: '0xprevious-account',
          accountIdentity: buildSwapBalanceAccountIdentity(toAccountInfo),
        }),
        unverified: false,
      },
    }));

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.disabled).toBe(true);
  });

  it.each(['0', '5'])(
    'keeps the insufficient label when selling a stock token with balance %s',
    (balance) => {
      const { store, Wrapper } = createWrapper();
      store.set(swapSelectFromTokenAtom(), stockToken);
      store.set(swapSelectToTokenAtom(), payToken);
      store.set(swapStockSelectedFromTokenBalanceAtom(), balance);
      store.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });

      const { result } = renderHook(() => useSwapActionState(), {
        wrapper: Wrapper,
      });

      expect(result.current.shouldDepositToTrade).toBe(false);
      expect(result.current.isBalanceInsufficient).toBe(true);
      expect(result.current.label).toBe(
        ETranslations.swap_page_toast_insufficient_balance_title,
      );
      expect(result.current.disabled).toBe(true);
    },
  );

  it('reports a stock-sell shortfall while the quote is still loading', () => {
    const { store, Wrapper } = createWrapper();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectFromTokenAtom(), stockToken);
    store.set(swapSelectToTokenAtom(), payToken);
    store.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
    store.set(swapSelectedFromTokenBalanceAtom(), '5');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: stockToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.isQuoteActionLoading).toBe(true);
    expect(result.current.isBalanceInsufficient).toBe(true);
    expect(result.current.label).toBe(
      ETranslations.swap_page_toast_insufficient_balance_title,
    );
    expect(result.current.disabled).toBe(true);
  });

  it('asks for an amount before reporting a zero stock balance', () => {
    const { store, Wrapper } = createWrapper();
    store.set(swapSelectFromTokenAtom(), stockToken);
    store.set(swapSelectToTokenAtom(), payToken);
    store.set(swapStockSelectedFromTokenBalanceAtom(), '0');

    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.isBalanceInsufficient).toBe(false);
    expect(result.current.label).toBe(
      ETranslations.swap_page_button_enter_amount,
    );
    expect(result.current.disabled).toBe(true);
  });

  it('finds the current unsupported-account error after an ordinary quote error', () => {
    const { Wrapper } = createWrapper([
      ordinaryQuoteError,
      buildUnsupportedAlert(),
    ]);
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.disabled).toBe(true);
  });

  it.each<Partial<IUnsupportedContext>>([
    { accountId: 'previous-account' },
    { walletId: 'previous-wallet' },
    { networkId: 'evm--1' },
    { directionType: ESwapDirectionType.TO },
  ])(
    'ignores an unsupported-account error with a stale %j context',
    (context) => {
      const { Wrapper } = createWrapper([
        buildUnsupportedAlert(ESwapDirectionType.FROM, context),
      ]);
      const { result } = renderHook(() => useSwapActionState(), {
        wrapper: Wrapper,
      });

      expect(result.current.shouldDepositToTrade).toBe(true);
      expect(result.current.disabled).toBe(false);
    },
  );

  it.each([
    ordinaryQuoteError,
    buildUnsupportedAlert(ESwapDirectionType.FROM, {}, ESwapAlertLevel.WARNING),
  ])('keeps deposit available for a non-blocking alert: $message', (alert) => {
    const { Wrapper } = createWrapper([alert]);
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(true);
    expect(result.current.disabled).toBe(false);
  });

  it('recomputes the deposit verdict when only the TO account becomes identity-only', () => {
    mockToAddressInfo = { ...mockToAddressInfo, address: undefined };
    const { store, Wrapper } = createWrapper([
      ordinaryQuoteError,
      buildUnsupportedAlert(ESwapDirectionType.TO, { accountId: undefined }),
    ]);
    const alerts = store.get(swapAlertsAtom());
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.shouldDepositToTrade).toBe(true);

    // Keep address/readiness, FROM scope, alerts and intl stable. Only the TO
    // account identity changes, while the ordinary error keeps hasError true.
    mockToAddressInfo = {
      ...mockToAddressInfo,
      accountInfo: { ...toAccountInfo, account: undefined },
    };
    act(() => rerender());

    expect(store.get(swapAlertsAtom())).toBe(alerts);
    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.disabled).toBe(true);
  });
});

describe('useSwapActionState missing-address action', () => {
  const btcToken: ISwapToken = {
    networkId: 'btc--0',
    contractAddress: '',
    symbol: 'BTC',
    decimals: 8,
    isNative: true,
  };
  const markerKey = 'btc--0-default-hd-2-hd-2--0';
  const toMarker: ISwapAlertState = {
    alertLevel: ESwapAlertLevel.INFO,
    action: {
      actionType: ESwapAlertActionType.CREATE_ADDRESS,
      directionType: ESwapDirectionType.TO,
      actionData: {
        num: 0,
        key: markerKey,
        networkName: 'Bitcoin',
        account: {
          walletId: 'hd-2',
          indexedAccountId: 'hd-2--0',
          deriveType: 'default',
          networkId: btcToken.networkId,
        },
      },
    },
  };

  function setup(alerts: ISwapAlertState[] = [toMarker]) {
    const { store, Wrapper } = createWrapper(alerts);
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapSelectToTokenAtom(), btcToken);
    store.set(swapSelectedFromTokenBalanceAtom(), '100');
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: undefined,
      networkId: btcToken.networkId,
      accountInfo: { ...toAccountInfo, account: undefined },
    };
    return { store, Wrapper };
  }

  it('turns the button into the enable-trading entry before any amount is typed', () => {
    const { Wrapper } = setup();
    const formatMessage = jest.spyOn(mockIntl, 'formatMessage');
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    // The copy names the network the address is missing on, not the token.
    expect(formatMessage).toHaveBeenCalledWith(
      { id: ETranslations.swap_enable_network_trading__action },
      { network: 'Bitcoin' },
    );
    formatMessage.mockRestore();

    expect(result.current.label).toBe(
      ETranslations.swap_enable_network_trading__action,
    );
    expect(result.current.disabled).toBe(false);
    expect(result.current.createAddressAction?.directionType).toBe(
      ESwapDirectionType.TO,
    );
    expect(result.current.createAddressAction?.account.networkId).toBe(
      btcToken.networkId,
    );
    expect(result.current.isCreatingAddress).toBe(false);
    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.shouldEnterRecipient).toBe(false);
  });

  it('outranks the top-up entry', () => {
    const { store, Wrapper } = setup();
    store.set(swapSelectedFromTokenBalanceAtom(), '0');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: payToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.createAddressAction).toBeDefined();
    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.label).toBe(
      ETranslations.swap_enable_network_trading__action,
    );
  });

  it('drops the entry of the account the user just left', () => {
    const { Wrapper } = setup();
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.createAddressAction).toBeDefined();

    // Another account on the same network: its lookup is still running and
    // the marker of the previous account has not been replaced yet.
    mockToAddressInfo = {
      ...mockToAddressInfo,
      isAddressInfoReady: false,
      isRecipientValidationReady: false,
      accountInfo: {
        ...toAccountInfo,
        account: undefined,
        indexedAccount: {
          id: 'hd-2--1',
          name: 'to-account-2',
          walletId: 'hd-2',
          index: 1,
          idHash: '',
        },
      },
    };
    act(() => rerender());

    expect(result.current.createAddressAction).toBeUndefined();
    expect(result.current.label).not.toBe(
      ETranslations.swap_enable_network_trading__action,
    );
  });

  it('reports the creation in progress and steps back once it finished', () => {
    const { Wrapper } = setup();
    mockManualCreating = { isLoading: true, key: markerKey };
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.createAddressAction).toBeDefined();
    expect(result.current.isCreatingAddress).toBe(true);

    // Created: the marker is still there until the next warning check.
    mockManualCreating = { isLoading: false, key: markerKey };
    act(() => rerender());

    expect(result.current.createAddressAction).toBeUndefined();
    expect(result.current.isCreatingAddress).toBe(false);
    expect(result.current.label).toBe(
      ETranslations.swap_page_button_enter_amount,
    );
    expect(result.current.disabled).toBe(true);
  });

  it('keeps the entry for a retry after a failed creation', () => {
    const { Wrapper } = setup();
    mockManualCreating = { isLoading: true, key: markerKey };
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    mockManualCreating = { isLoading: false, key: undefined };
    act(() => rerender());

    expect(result.current.createAddressAction).toBeDefined();
    expect(result.current.disabled).toBe(false);
  });

  it('leaves the button alone without a marker', () => {
    const { Wrapper } = setup([]);
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.createAddressAction).toBeUndefined();
    expect(result.current.label).toBe(
      ETranslations.swap_page_button_enter_amount,
    );
  });

  it('leaves the recipient prompt alone when the user enters the recipient', () => {
    // "Send to another address" is on and the receive token moved to another
    // network: the address is empty until the user enters one. A marker from
    // before the switch must not take over the button.
    const { Wrapper } = setup();
    mockToAddressInfo = { ...mockToAddressInfo, usesCustomRecipient: true };
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.createAddressAction).toBeUndefined();
    expect(result.current.label).not.toBe(
      ETranslations.swap_enable_network_trading__action,
    );
  });

  it('does not rush the warning check when the user enters the recipient', () => {
    mockIsFocused = true;
    const { Wrapper } = setup([]);
    mockToAddressInfo = { ...mockToAddressInfo, usesCustomRecipient: true };
    renderHook(() => useSwapActionState(), { wrapper: Wrapper });

    // No marker is on its way, so the check is debounced as usual.
    expect(mockCheckSwapWarning).not.toHaveBeenCalled();
  });

  it('holds the top-up entry until the marker for a missing address arrives', () => {
    // After a token or tab switch the address is already known to be missing
    // while the debounced warning check has not left its marker yet.
    const { store, Wrapper } = setup([]);
    store.set(swapSelectedFromTokenBalanceAtom(), '0');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: payToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.createAddressAction).toBeUndefined();
    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.label).toBe(
      ETranslations.swap_page_button_enter_amount,
    );

    act(() => {
      store.set(swapAlertsAtom(), { states: [toMarker], quoteId: '' });
    });
    act(() => rerender());

    expect(result.current.label).toBe(
      ETranslations.swap_enable_network_trading__action,
    );
  });

  it('runs the warning check at once while the marker for a missing address is pending', () => {
    mockIsFocused = true;
    const { Wrapper } = setup([]);
    renderHook(() => useSwapActionState(), { wrapper: Wrapper });

    expect(mockCheckSwapWarning).toHaveBeenCalledTimes(1);
  });

  it('debounces the warning check once the marker is in place', () => {
    // Typing and quote events re-run the check; they must not skip the
    // debounce for as long as an address is missing.
    jest.useFakeTimers();
    try {
      mockIsFocused = true;
      const { Wrapper } = setup();
      renderHook(() => useSwapActionState(), { wrapper: Wrapper });

      expect(mockCheckSwapWarning).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(mockCheckSwapWarning).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  function setZeroPayBalance(store: ReturnType<typeof setup>['store']) {
    store.set(swapSelectedFromTokenBalanceAtom(), '0');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: payToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));
  }

  it('holds a new top-up entry while the receive address is still looked up', () => {
    // Arriving on the pair: the lookup may end in a missing address.
    const { store, Wrapper } = setup([]);
    setZeroPayBalance(store);
    mockToAddressInfo = {
      ...mockToAddressInfo,
      isAddressInfoReady: false,
      isRecipientValidationReady: false,
    };
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(false);
    expect(result.current.label).toBe(
      ETranslations.swap_page_button_enter_amount,
    );

    // The address exists after all: the entry shows.
    mockToAddressInfo = {
      ...mockToAddressInfo,
      isAddressInfoReady: true,
      isRecipientValidationReady: true,
      address: 'bc1-existing',
      accountInfo: toAccountInfo,
    };
    act(() => rerender());

    expect(result.current.shouldDepositToTrade).toBe(true);
  });

  it('offers the top-up entry when the receive address lookup failed', () => {
    // A failed lookup never becomes ready; the entry must not wait on it.
    const { store, Wrapper } = setup([]);
    setZeroPayBalance(store);
    mockToAddressInfo = {
      ...mockToAddressInfo,
      isAddressInfoReady: false,
      isRecipientValidationReady: true,
    };
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.createAddressAction).toBeUndefined();
    expect(result.current.shouldDepositToTrade).toBe(true);
  });

  it('keeps a top-up entry on the button while another receive address is looked up', () => {
    const { store, Wrapper } = setup([]);
    setZeroPayBalance(store);
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: 'bc1-existing',
      accountInfo: toAccountInfo,
    };
    const { result, rerender } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.shouldDepositToTrade).toBe(true);

    // Only the receive token changes: its lookup starts over.
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: undefined,
      isAddressInfoReady: false,
      isRecipientValidationReady: false,
      accountInfo: { ...toAccountInfo, account: undefined },
    };
    act(() => rerender());

    expect(result.current.shouldDepositToTrade).toBe(true);
    expect(result.current.label).toBe(ETranslations.swap_top_up_token__action);
  });

  it('keeps the top-up entry when the receive token moves to another network', () => {
    const { store, Wrapper } = setup([]);
    setZeroPayBalance(store);
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: 'bc1-existing',
      accountInfo: toAccountInfo,
    };
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });
    expect(result.current.shouldDepositToTrade).toBe(true);

    // The pay token still has no balance, so the entry stays valid while the
    // new receive network's address is looked up: hiding it would flash
    // another label before "Enable trading" or the same entry comes back.
    // The token and its address lookup change in the same render.
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: undefined,
      networkId: 'ltc--0',
      isAddressInfoReady: false,
      isRecipientValidationReady: false,
      accountInfo: { ...toAccountInfo, account: undefined },
    };
    act(() => {
      store.set(swapSelectToTokenAtom(), {
        ...btcToken,
        networkId: 'ltc--0',
        symbol: 'LTC',
      });
    });

    expect(result.current.shouldDepositToTrade).toBe(true);
    expect(result.current.label).toBe(ETranslations.swap_top_up_token__action);
  });

  it('offers the top-up entry once the missing address exists', () => {
    const { store, Wrapper } = setup([]);
    store.set(swapSelectedFromTokenBalanceAtom(), '0');
    store.set(swapSelectedTokenBalanceMetaAtom(), (meta) => ({
      ...meta,
      from: {
        ...buildSwapBalanceOwner({
          token: payToken,
          accountAddress: mockFromAddressInfo.address,
          accountIdentity: buildSwapBalanceAccountIdentity(fromAccountInfo),
        }),
        unverified: false,
      },
    }));
    mockToAddressInfo = {
      ...mockToAddressInfo,
      address: 'bc1-created',
      accountInfo: toAccountInfo,
    };
    const { result } = renderHook(() => useSwapActionState(), {
      wrapper: Wrapper,
    });

    expect(result.current.shouldDepositToTrade).toBe(true);
    expect(result.current.label).toBe(ETranslations.swap_top_up_token__action);
  });
});
