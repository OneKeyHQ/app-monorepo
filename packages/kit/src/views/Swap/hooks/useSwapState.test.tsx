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
  swapQuoteActionLockAtom,
  swapQuoteEventCompletedAtom,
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

import { useSwapActionState } from './useSwapState';

import type { useSwapAddressInfo } from './useSwapAccount';
import type { IXmrSwapPaymentStatus } from './useSwapXmrPaymentCheck';

type ISwapAddressInfo = ReturnType<typeof useSwapAddressInfo>;
type IUnsupportedContext = NonNullable<
  ISwapAlertState['accountNetworkUnsupportedContext']
>;

let mockFromAddressInfo: ISwapAddressInfo;
let mockToAddressInfo: ISwapAddressInfo;
const mockIntl = {
  formatMessage: ({ id }: { id: string }) => id,
};
const mockInvalidateSwapWarningCheck = jest.fn();
const mockCheckSwapWarning = jest.fn();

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
  useRouteIsFocused: () => false,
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
    indexedAccount: undefined,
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
  mockFromAddressInfo = {
    address: fromAccountInfo.account?.address,
    networkId: payToken.networkId,
    accountInfo: fromAccountInfo,
    activeAccount: fromAccountInfo,
    isAddressInfoReady: true,
    isRecipientValidationReady: true,
    validationScopeKey: '',
  };
  mockToAddressInfo = {
    address: toAccountInfo.account?.address,
    networkId: stockToken.networkId,
    accountInfo: toAccountInfo,
    activeAccount: toAccountInfo,
    isAddressInfoReady: true,
    isRecipientValidationReady: true,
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
