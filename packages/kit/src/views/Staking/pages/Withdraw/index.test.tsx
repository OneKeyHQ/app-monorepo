/** @jest-environment jsdom */
import { Component } from 'react';
import type { ReactNode, Ref } from 'react';

import WithdrawPage from '.';

import { act, render, waitFor } from '@testing-library/react';

import {
  accountSelectorStorageReadyAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import type {
  IDBIndexedAccount,
  IDBWallet,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IEarnToken } from '@onekeyhq/shared/types/staking';

// Native reads wait for an idle moment, which jsdom doesn't have
Object.assign(globalThis, {
  requestIdleCallback: (callback: () => void) => setTimeout(callback, 0),
  cancelIdleCallback: clearTimeout,
});

const mockGetAccount = jest.fn<Promise<{ address: string }>, [unknown]>();
const mockEstimateFee = jest.fn<Promise<{ feeFiatValue: string }>, [unknown]>();
const mockGetEarnAccount = jest.fn<Promise<unknown>, [unknown]>();
const mockFetchTokensDetails = jest.fn<Promise<unknown[]>, [unknown]>();
const mockFeeShortfallParams = jest.fn<void, [unknown]>();
let mockActionInline = true;
let mockPageTouchStart: ((event: unknown) => void) | undefined;

const nativeEth: IEarnToken = {
  uniqueKey: 'evm--1_native',
  address: '',
  decimals: 18,
  isNative: true,
  logoURI: '',
  name: 'Ether',
  symbol: 'ETH',
  totalSupply: '0',
  riskLevel: 0,
  coingeckoId: 'ethereum',
  networkId: 'evm--1',
};

const mockRouteParams: IModalStakingParamList[EModalStakingRoutes.Withdraw] = {
  accountId: 'account-a',
  networkId: 'evm--1',
  symbol: 'ETH',
  provider: 'stakefish',
  identity: 'order-1',
  amount: '1',
  fromPage: EModalStakingRoutes.WithdrawOptions,
  protocolInfo: {
    provider: 'stakefish',
    networkId: 'evm--1',
    symbol: 'ETH',
    vault: '0xvault',
    stakeTag: 'stakefish',
    providerDetail: { name: 'Stakefish', logoURI: '' },
  },
  tokenInfo: {
    accountId: 'account-a',
    networkId: 'evm--1',
    provider: 'stakefish',
    vault: '0xvault',
    balanceParsed: '1',
    price: '3000',
    token: nativeEth,
  },
};

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise,
    useIsWebHorizontalLayout: () => false,
    useMedia: () => ({}),
    useNetInfo: () => ({ isRawInternetReachable: true }),
    usePreventRemove: () => undefined,
    Page: Object.assign(
      ({
        children,
        scrollProps,
      }: {
        children?: ReactNode;
        scrollProps?: { onTouchStart?: typeof mockPageTouchStart };
      }) => {
        mockPageTouchStart = scrollProps?.onTouchStart;
        return <div>{children}</div>;
      },
      {
        Header: ({ title }: { title?: string }) => <h1>{title}</h1>,
        Body: Box,
      },
    ),
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Dialog: { show: () => ({ close: async () => undefined }) },
    HeightTransition: Box,
    Icon: () => null,
    IconButton: () => null,
    Notice: () => null,
    NoticeGroup: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    Stack: Box,
    Toast: { error: () => undefined, message: () => undefined },
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccount: (params: unknown) => mockGetAccount(params),
    },
    serviceNetwork: {
      getNetwork: () => Promise.resolve(undefined),
      getGlobalDeriveTypeOfNetwork: () => Promise.resolve('default'),
    },
    serviceStaking: {
      getStakingConfigs: () => Promise.resolve({}),
      checkAmount: () => Promise.resolve({ code: 0, data: { alerts: [] } }),
      getTransactionConfirmation: () => Promise.resolve(undefined),
      estimateFee: (params: unknown) => mockEstimateFee(params),
      getEarnAccount: (params: unknown) => mockGetEarnAccount(params),
    },
    serviceToken: {
      getNativeTokenAddress: () => Promise.resolve(''),
      fetchTokensDetails: (params: unknown) => mockFetchTokensDetails(params),
    },
  },
}));
// Only the real provider: the barrel also loads selector triggers this page
// never renders.
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AccountSelector/AccountSelectorProvider')
  >('@onekeyhq/kit/src/components/AccountSelector/AccountSelectorProvider')
    .AccountSelectorProviderMirror,
}));
// The tracker registers the scene so the app root mounts the effects that load
// its selection from storage; the test seeds that selection instead.
jest.mock(
  '@onekeyhq/kit/src/states/jotai/utils/JotaiContextStoreMirrorTracker',
  () => ({ JotaiContextStoreMirrorTracker: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({
    useAccountSelectorActions: () => ({
      current: { reloadActiveAccountInfo: () => Promise.resolve() },
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: () => Promise.resolve(false),
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({ current: { handleOpenWebSite: () => undefined } }),
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({ children }: { children?: ReactNode }) =>
      children,
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));
// The done view is covered by index.done.test.tsx
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnWithdrawDone',
  () => ({ EarnWithdrawDone: () => null }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pop: () => undefined,
    push: () => undefined,
    pushModal: () => undefined,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: () => undefined }),
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: () => Promise.resolve(undefined),
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { toastIfError: () => undefined, showToastOfError: () => undefined },
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
  calcPercentBalance: () => '0',
}));
jest.mock(
  '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus',
  () => ({
    useAmountInputFocus: () => ({
      isAmountFocused: false,
      onAmountFocusChange: () => undefined,
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({ buildKeyboardPressProps: () => undefined }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog',
  () => ({ useEarnRiskWarningGate: () => () => Promise.resolve(true) }),
);
jest.mock('../../hooks/useUniversalHooks', () => ({
  useUniversalWithdraw: () => () => Promise.resolve(true),
}));
jest.mock('../../hooks/usePendleLayoutState', () => ({
  usePendleLayoutState: () => ({ showPendleTransactionSection: false }),
}));
jest.mock('../../hooks/useQuoteRefresh', () => ({
  useQuoteRefresh: () => ({
    quoteRefreshing: false,
    handleLocalRefreshQuote: () => undefined,
  }),
}));
jest.mock('../../hooks/useUtilsHooks', () => ({
  useTrackTokenAllowance: () => ({
    allowance: '0',
    allowanceAvailable: true,
    allowanceError: false,
    loading: false,
    retryAllowance: () => undefined,
    trackAllowance: () => undefined,
    fetchAllowanceResponse: () => Promise.resolve({ allowanceParsed: '0' }),
  }),
}));
jest.mock('../ProtocolDetails/useHandleActions', () => ({
  useHandleWithdraw: () => () => Promise.resolve(),
}));
jest.mock('../../components/ServerExecutedOrderDialog', () => ({
  showServerExecutedOrderDialog: () => undefined,
}));
jest.mock('../../components/ClaimConversionDialog', () => ({
  runClaimConversion: () => undefined,
}));
// The ways kit: its row's Token pulls in native scale helpers; the form's fee
// shortfall check is read through what it is handed
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils'),
  EarnFeeShortReason: () => null,
  EarnWaysFundingValue: () => null,
  EarnWaysRow: () => null,
  useEarnFeeShortReason: () => undefined,
  useEarnFeeShortfall: (params: unknown) => {
    mockFeeShortfallParams(params);
    return { isFeeShort: false, refresh: () => undefined };
  },
  useEarnWays: () => ({
    visible: false,
    active: false,
    phase: 'idle',
    purpose: 'fee',
    run: () => Promise.resolve(),
  }),
}));
jest.mock('../../components/EarnFormFooter', () => ({
  EarnFormFooter: ({ keypadRaised }: { keypadRaised?: boolean }) => (
    <div data-testid="form-footer" data-keypad-raised={keypadRaised} />
  ),
  useIsEarnActionInline: () => mockActionInline,
}));
// The in-app keypad's own suites cover its keys: here, whether it's up
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypad: () => null,
  AmountKeypadPanel: () => null,
  AmountKeypadShortcut: () => null,
  AmountRejectShake: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('../../components/CalculationList', () => ({
  CalculationListItem: () => null,
}));
jest.mock('../../components/ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: () => null,
}));
jest.mock('../../components/ProtocolDetails/EarnActionIcon', () => ({
  ActionPopupContent: () => null,
  EarnActionIcon: () => null,
}));
jest.mock('../../components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
  getCheckAmountAlertProps: () => ({}),
  resolveEarnAlertType: (type?: string) => type ?? 'warning',
}));
jest.mock('../../components/ProtocolDetails/PendleSharedComponents', () => ({
  usePendleTransactionDetails: () => [],
}));
jest.mock('../../components/UniversalStake/EarnFormSummary', () => ({
  EarnFormSummary: () => null,
  EarnFormRow: () => null,
  buildRewardNoteRows: () => [],
  buildRewardsOutcome: () => ({ values: [] }),
}));
jest.mock('../../components/showHighPriceImpactDialog', () => ({
  calcPriceImpactInfo: () => undefined,
  showHighPriceImpactDialog: () => Promise.resolve(true),
}));
jest.mock('../../components/StakeProgress', () => ({
  EStakeProgressStep: { approve: 0, deposit: 1, unstake: 2 },
  StakeProgress: () => null,
}));
jest.mock('../../components/StakingAmountInput', () => ({
  StakingAmountInput: ({
    value,
    keypad,
    onKeypadFocusChange,
  }: {
    value: string;
    keypad?: { editor: { fieldRef: unknown } };
    onKeypadFocusChange?: (focused: boolean) => void;
  }) => (
    <input
      aria-label="amount"
      readOnly
      value={value}
      ref={keypad?.editor.fieldRef as Ref<HTMLInputElement>}
      onFocus={() => onKeypadFocusChange?.(true)}
      onBlur={() => onKeypadFocusChange?.(false)}
    />
  ),
  useOnBlurAmountValue: () => () => undefined,
}));

class RenderErrorProbe extends Component<
  { children: ReactNode; onError: (error: Error) => void },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const wallet: IDBWallet = {
  id: 'hd-1',
  name: 'Wallet 1',
  type: 'hd',
  backuped: true,
  accounts: [],
  nextIds: {},
  walletNo: 1,
};
const indexedAccount: IDBIndexedAccount = {
  id: 'hd-1--0',
  name: 'Account 1',
  walletId: wallet.id,
  index: 0,
  idHash: '',
};

// The selection the home scene's root effects would load from storage.
function seedHomeAccountSelector() {
  const store = jotaiContextStore.getOrCreateStore({
    storeName: EJotaiContextStoreNames.accountSelector,
    accountSelectorInfo: {
      sceneName: EAccountSelectorSceneName.home,
      sceneUrl: '',
      enabledNum: [0],
    },
  });
  store.set(accountSelectorStorageReadyAtom(), true);
  store.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: wallet.id,
      indexedAccountId: indexedAccount.id,
      networkId: 'evm--1',
      deriveType: 'default',
    },
  });
  store.set(activeAccountsAtom(), {
    0: { ...defaultActiveAccountInfo(), ready: true, wallet, indexedAccount },
  });
}

beforeEach(() => {
  jotaiContextStore.storeCache.clear();
  jotaiContextStore.storeResetRequests.clear();
  mockGetAccount.mockReset().mockResolvedValue({ address: '0xaccount' });
  mockEstimateFee.mockReset().mockResolvedValue({ feeFiatValue: '1.23' });
  mockGetEarnAccount.mockReset().mockResolvedValue({
    accountId: 'account-a',
    networkId: 'evm--1',
    walletId: wallet.id,
    accountAddress: '0xaccount',
  });
  mockFetchTokensDetails
    .mockReset()
    .mockResolvedValue([{ info: nativeEth, balance: '0', balanceParsed: '0' }]);
  seedHomeAccountSelector();
});

it('hands a priced EVM fee estimate to the fee shortfall check', async () => {
  const renderErrors: string[] = [];
  render(
    <RenderErrorProbe onError={(error) => renderErrors.push(error.message)}>
      <WithdrawPage />
    </RenderErrorProbe>,
  );
  await waitFor(
    () =>
      expect(mockEstimateFee).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: 'evm--1',
          provider: 'stakefish',
          action: 'unstake',
          amount: '1',
          accountAddress: '0xaccount',
        }),
      ),
    { timeout: 3000 },
  );
  // The fee coin's balance read belongs to useEarnFeeShortfall and its test
  await waitFor(
    () =>
      expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
        expect.objectContaining({
          accountId: 'account-a',
          networkId: 'evm--1',
          feePayerAddress: '0xaccount',
          feeFiatValue: '1.23',
          enabled: true,
        }),
      ),
    { timeout: 3000 },
  );
  expect(renderErrors).toEqual([]);
});

// OK-70031: raised, the in-app keypad covers the button, so a touch anywhere
// on the page but the amount puts it away
it('puts the raised in-app keypad away on a touch elsewhere on the page', async () => {
  const initialNative = platformEnv.isNative;
  platformEnv.isNative = true;
  mockActionInline = false;
  mockRouteParams.allowPartialWithdraw = true;
  try {
    const view = render(<WithdrawPage />);
    const amount = view.getByLabelText('amount');
    const footer = view.getByTestId('form-footer');
    act(() => amount.focus());
    expect(footer.dataset.keypadRaised).toBe('true');
    act(() => mockPageTouchStart?.({ nativeEvent: { timestamp: 1 } }));
    expect(footer.dataset.keypadRaised).toBe('false');
    expect(document.activeElement).not.toBe(amount);
    await act(async () => undefined);
  } finally {
    platformEnv.isNative = initialNative;
    mockActionInline = true;
    mockRouteParams.allowPartialWithdraw = undefined;
  }
});
