/** @jest-environment jsdom */
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { BaseUSDC } from '@onekeyhq/shared/src/consts/addresses';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { getDesktopGuideScope } from './earnGuide.utils';
import {
  getExternalGuideScopeSnapshot,
  verifyExternalGuideScope,
} from './externalGuideScopeRegistry';
import {
  beginGuideDepositOrigin,
  recordGuideDepositSubmitted,
} from './guideDepositOrigin';
import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope.desktop';
import { useEarnFloatingGuideActions as useRealEarnFloatingGuideActions } from './useEarnFloatingGuideActions';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard.desktop';

import type { IEarnGuide } from './earnGuideStore';

const testSelectorGuard = {
  isCurrent: () => true,
  isOwnerCurrent: () => true,
};
function useEarnFloatingGuideActions(
  args: Omit<
    Parameters<typeof useRealEarnFloatingGuideActions>[0],
    'selectorGuard'
  >,
) {
  return useRealEarnFloatingGuideActions({
    ...args,
    selectorGuard: testSelectorGuard,
  });
}

const mockFetch = jest.fn();
const mockSelectorStore = createStore();
const mockNative = jest.fn();
const mockGas = jest.fn();
const mockOffers = jest.fn();
const mockAbortOffers = jest.fn();
const mockGetEarnAccount = jest.fn();
const mockNavigate = jest.fn();
const mockCheckBackup = jest.fn();
const mockWidget = jest.fn();
const mockEnvelope = jest.fn();
const mockOpenFiat = jest.fn();
const mockVaultSettings = jest.fn();
let mockPendingReceive: (() => void) | undefined;
let mockActiveIndexedOverride: string | undefined;
let mockOriginLive = { scope: '', hasWallet: true, isWatching: false };
let mockReconciliation: Record<
  string,
  { token: string; status: 'checking' | 'pending' }
> = {};
const mockStoreListeners = new Set<() => void>();
const mockSaveSubmitted = jest.fn();
const mockSelection = {
  indexedAccountId: 'a' as string | undefined,
  othersWalletAccountId: undefined as string | undefined,
};
let mockAccount = {
  walletId: 'wallet',
  accountId: 'account-a',
  accountAddress: '0xaaaa',
  account: { id: 'account-a' },
};

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      fetchTokensDetails: (...args: unknown[]): unknown =>
        mockFetch(...args) as unknown,
      getNativeToken: (...args: unknown[]): unknown =>
        mockNative(...args) as unknown,
    },
    serviceStaking: {
      getProtocolList: (...args: unknown[]): unknown =>
        mockOffers(...args) as unknown,
      getEarnAccount: (...args: unknown[]): unknown =>
        mockGetEarnAccount(...args) as unknown,
      abortPendingRequestsByRequestId: (...args: unknown[]): unknown =>
        mockAbortOffers(...args) as unknown,
    },
    serviceNetwork: {
      getNetworkSafe: async () => ({ logoURI: 'base.png' }),
      getVaultSettings: (...args: unknown[]): unknown =>
        mockVaultSettings(...args) as unknown,
    },
    serviceAccount: {
      checkIsWalletNotBackedUp: (...args: unknown[]): unknown =>
        mockCheckBackup(...args) as unknown,
    },
    serviceFiatCrypto: {
      generateWidgetUrl: (...args: unknown[]): unknown =>
        mockWidget(...args) as unknown,
    },
    serviceAccountProfile: {
      fetchAccountNativeBalance: (...args: unknown[]): unknown =>
        mockGas(...args) as unknown,
    },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger',
  () => ({
    useAccountSelectorTrigger: () => ({ showAccountSelector: jest.fn() }),
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockNavigate }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
  openFiatCryptoUrl: (...args: unknown[]): unknown =>
    mockOpenFiat(...args) as unknown,
}));
jest.mock('@onekeyhq/components', () => ({ Toast: { error: jest.fn() } }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'error' }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: (
      ...args: unknown[]
    ): unknown => mockEnvelope(...args) as unknown,
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useBotWalletDeactivatedStatus', () => ({
  useBotWalletDeactivatedStatus: () => ({
    isBotWallet: false,
    isBotWalletDeactivated: false,
  }),
}));
jest.mock('../../../FiatCrypto/hooks', () => ({
  useSupportToken: () => ({ result: true }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockSelectorStore }),
  useActiveAccount: () => ({
    activeAccount: {
      ready: true,
      wallet: { id: 'wallet' },
      account: {
        id: mockAccount.accountId,
        address: mockAccount.accountAddress,
      },
      indexedAccount: {
        id: mockActiveIndexedOverride ?? mockSelection.indexedAccountId,
      },
      vaultSettings: { disabledSwapAction: false },
    },
  }),
  useSelectedAccount: () => ({ selectedAccount: mockSelection }),
}));
jest.mock('../../../Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({ earnAccount: mockAccount, isLoading: false }),
}));
jest.mock(
  '../../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror',
  () => ({
    HomeTokenListProviderMirror: ({
      children,
    }: {
      children: React.ReactNode;
    }) => children,
  }),
);
jest.mock('../../../Home/components/WalletActions/WalletActionReceive', () => ({
  WalletActionReceive: ({
    customization,
    renderTrigger,
  }: {
    customization: { onPress: () => void };
    renderTrigger: (props: {
      disabled: boolean;
      onPress: () => void;
    }) => React.ReactElement;
  }) =>
    renderTrigger({
      disabled: false,
      onPress: () => {
        mockPendingReceive = customization.onPress;
      },
    }),
}));
jest.mock('./earnGuideStore', () => ({
  earnGuideStore: {
    setPolledGas: jest.fn(),
    getSnapshot: () => ({
      live: mockOriginLive,
      pendingReconciliation: mockReconciliation,
    }),
    subscribe: (listener: () => void) => {
      mockStoreListeners.add(listener);
      return () => mockStoreListeners.delete(listener);
    },
    setReconciliationStatus: (
      scope: string,
      token: string,
      status: 'checking' | 'pending',
    ) => {
      mockReconciliation[scope] = { token, status };
      mockStoreListeners.forEach((listener) => listener());
      return true;
    },
    clearReconciliation: (scope: string) => {
      delete mockReconciliation[scope];
      mockStoreListeners.forEach((listener) => listener());
    },
    saveSubmitted: (...args: unknown[]): unknown =>
      mockSaveSubmitted(...args) as unknown,
  },
}));

const guide: IEarnGuide = {
  scope: 'a',
  saved: {},
  state: { done: [true, true, false, false], current: 3 },
  displayState: { done: [true, false, false], current: 2 },
  isShown: true,
  isSkipped: false,
  isCollapsed: false,
  isPreview: false,
  live: {
    scope: 'a',
    hasWallet: true,
    isWatching: false,
    hasPositions: false,
    isLoading: false,
    hasGas: true,
  },
};
const token = {
  name: 'USD Coin',
  symbol: 'USDC',
  address: BaseUSDC,
  decimals: 6,
  isNative: false,
  networkId: 'evm--8453',
};

beforeEach(() => {
  mockSelectorStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'wallet',
      indexedAccountId: 'a',
    },
  });
  mockSelectorStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet: {
        id: 'wallet',
        name: 'wallet',
        type: 'hd',
        backuped: true,
        accounts: [],
        nextIds: {},
        walletNo: 0,
      },
      indexedAccount: {
        id: 'a',
        name: 'a',
        walletId: 'wallet',
        index: 0,
        idHash: 'a',
      },
    },
  });
  mockSelectorStore.set(activeAccountEpochAtom(), { 0: 1 });
  mockSelection.indexedAccountId = 'a';
  mockSelection.othersWalletAccountId = undefined;
  mockActiveIndexedOverride = undefined;
  mockAccount = {
    walletId: 'wallet',
    accountId: 'account-a',
    accountAddress: '0xaaaa',
    account: { id: 'account-a' },
  };
  mockFetch.mockReset();
  mockNative.mockReset();
  mockGas.mockReset();
  mockOffers.mockReset();
  mockAbortOffers.mockReset().mockResolvedValue(undefined);
  mockGetEarnAccount.mockReset();
  mockNavigate.mockReset();
  mockCheckBackup.mockReset();
  mockCheckBackup.mockResolvedValue(false);
  mockEnvelope.mockReset();
  mockEnvelope.mockResolvedValue(false);
  mockWidget.mockReset();
  mockWidget.mockResolvedValue({ url: 'https://example.com', build: true });
  mockOpenFiat.mockReset();
  mockVaultSettings.mockReset();
  mockVaultSettings.mockResolvedValue({ disabledSwapAction: false });
  mockPendingReceive = undefined;
  mockSaveSubmitted.mockReset().mockResolvedValue(true);
  mockReconciliation = {};
  mockStoreListeners.clear();
  mockNative.mockResolvedValue(null);
  mockOffers.mockResolvedValue([]);
});

test('distinguishes an exact zero balance from a missing or failed result', async () => {
  mockFetch.mockResolvedValueOnce([{ info: token, balanceParsed: '0' }]);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() => expect(result.current.usdcStatus).toBe('empty'));
  expect(mockFetch).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: 'account-a',
      networkId: 'evm--8453',
      expectedAccountAddress: '0xaaaa',
      contractList: [BaseUSDC],
    }),
  );
  mockFetch.mockResolvedValueOnce([]);
  act(() => result.current.onRetryUsdc());
  await waitFor(() => expect(result.current.usdcStatus).toBe('error'));
  mockFetch.mockRejectedValueOnce(new Error('offline'));
  act(() => result.current.onRetryUsdc());
  await waitFor(() => expect(result.current.usdcStatus).toBe('error'));
});

test('ignores a stale balance response after an account switch', async () => {
  let resolveFirst: (value: unknown) => void = () => {};
  mockFetch
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    )
    .mockResolvedValueOnce([{ info: token, balanceParsed: '2' }]);
  const { result, rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: guide } },
  );
  mockSelection.indexedAccountId = 'b';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  rerender({
    currentGuide: {
      ...guide,
      scope: 'b',
      live: { ...guide.live!, scope: 'b' },
    },
  });
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  await act(async () => resolveFirst([{ info: token, balanceParsed: '0' }]));
  expect(result.current.usdcStatus).toBe('available');
});

test('deposit origin survives modal focus loss but is invalidated by account change or unmount', () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result, rerender, unmount } = renderHook(
    ({ enabled, currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled }),
    { initialProps: { enabled: true, currentGuide: guide } },
  );
  const origin = result.current.captureDepositOrigin();
  expect(origin?.isCurrent()).toBe(true);
  rerender({ enabled: false, currentGuide: guide });
  expect(origin?.isCurrent()).toBe(true);
  mockSelection.indexedAccountId = 'b';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  rerender({ enabled: false, currentGuide: guide });
  expect(origin?.isCurrent()).toBe(false);
  expect(result.current.captureDepositOrigin()).toBeUndefined();
  rerender({
    enabled: false,
    currentGuide: {
      ...guide,
      scope: 'b',
      live: {
        scope: 'b',
        hasWallet: true,
        isWatching: false,
        hasPositions: false,
        isLoading: false,
        hasGas: true,
      },
    },
  });
  const next = result.current.captureDepositOrigin();
  expect(next?.isCurrent()).toBe(true);
  unmount();
  expect(next?.isCurrent()).toBe(false);
});

test('clears polled gas when the address changes even if the account ID is unchanged', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { earnGuideStore } = jest.requireMock('./earnGuideStore') as {
    earnGuideStore: { setPolledGas: jest.Mock };
  };
  earnGuideStore.setPolledGas.mockClear();
  const { rerender } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  expect(earnGuideStore.setPolledGas).toHaveBeenCalledTimes(1);
  mockAccount = { ...mockAccount, accountAddress: '0xbbbb' };
  rerender();
  expect(earnGuideStore.setPolledGas).toHaveBeenCalledTimes(2);
  mockAccount = { ...mockAccount, accountAddress: '0xaaaa' };
  rerender();
  expect(earnGuideStore.setPolledGas).toHaveBeenCalledTimes(3);
  expect(earnGuideStore.setPolledGas).toHaveBeenLastCalledWith(undefined);
  await act(async () => {});
});

test('ignores a receive click after the account changes away and back while wallet checks run', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result, rerender } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() =>
    expect(result.current.usdcActions.receive.disabled).toBe(false),
  );
  const view = render(
    result.current.usdcActions.receive.renderTrigger?.(
      ({ onPress, disabled }) => (
        <button onClick={onPress} disabled={disabled}>
          Receive
        </button>
      ),
    ),
  );
  fireEvent.click(view.getByText('Receive'));
  expect(mockPendingReceive).toBeDefined();
  mockAccount = { ...mockAccount, accountAddress: '0xbbbb' };
  rerender();
  mockAccount = { ...mockAccount, accountAddress: '0xaaaa' };
  rerender();
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  await waitFor(() => expect(result.current.offerLoading).toBe(false));
  act(() => mockPendingReceive?.());
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('opens bridge with the exact Base token and current account identity', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() =>
    expect(result.current.usdcActions.bridge.disabled).toBe(false),
  );
  act(() => result.current.usdcActions.bridge.onPress());
  expect(mockNavigate).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      params: expect.objectContaining({
        importNetworkId: 'evm--8453',
        importToToken: expect.objectContaining({
          networkId: 'evm--8453',
          contractAddress: BaseUSDC,
          symbol: 'USDC',
        }),
        importAccountKey: expect.any(String),
      }),
    }),
  );
  expect(mockVaultSettings).toHaveBeenCalledWith({ networkId: 'evm--8453' });
});

test('drops old receive, bridge and pending buy actions when selection changes before React commits', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  let finishBackup: (blocked: boolean) => void = () => {};
  mockCheckBackup.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishBackup = resolve;
      }),
  );
  const { result } = renderHook(() => {
    const selectorGuard = useEarnGuideSelectorGuard({
      scope: 'a',
      currentScope: 'a',
    });
    return useRealEarnFloatingGuideActions({
      guide,
      enabled: true,
      selectorGuard,
    });
  });
  await waitFor(() =>
    expect(result.current.usdcActions.bridge.disabled).toBe(false),
  );
  const actions = result.current.usdcActions;
  const view = render(
    actions.receive.renderTrigger?.(({ onPress, disabled }) => (
      <button onClick={onPress} disabled={disabled}>
        Receive guarded
      </button>
    )),
  );
  fireEvent.click(view.getByText('Receive guarded'));
  expect(mockPendingReceive).toBeDefined();
  act(() => actions.buy.onPress());
  await waitFor(() => expect(mockCheckBackup).toHaveBeenCalled());
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'b',
      },
    });
    actions.bridge.onPress();
    mockPendingReceive?.();
    actions.buy.onPress();
  });
  await act(async () => finishBackup(false));
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockWidget).not.toHaveBeenCalled();
  expect(mockOpenFiat).not.toHaveBeenCalled();
});

test('keeps a deposit origin through a network epoch but invalidates it on an account round trip', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result } = renderHook(() => {
    const selectorGuard = useEarnGuideSelectorGuard({
      scope: 'a',
      currentScope: 'a',
    });
    return useRealEarnFloatingGuideActions({
      guide,
      enabled: true,
      selectorGuard,
    });
  });
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  await waitFor(() => expect(result.current.offerLoading).toBe(false));
  await act(async () => {});
  const origin = result.current.captureDepositOrigin();
  expect(origin?.isCurrent()).toBe(true);
  act(() => mockSelectorStore.set(activeAccountEpochAtom(), { 0: 2 }));
  expect(origin?.isOwnerCurrent()).toBe(true);
  expect(origin?.isCurrent()).toBe(true);
  act(() => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'b',
      },
    });
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet',
        indexedAccountId: 'a',
      },
    });
  });
  expect(origin?.isOwnerCurrent()).toBe(false);
  expect(origin?.isCurrent()).toBe(false);
  await act(async () => {});
});

test('recovers Buy after an epoch change invalidates an in-flight request', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  let finishBackup: (blocked: boolean) => void = () => {};
  mockCheckBackup.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishBackup = resolve;
      }),
  );
  const { result } = renderHook(() => {
    const selectorGuard = useEarnGuideSelectorGuard({
      scope: 'a',
      currentScope: 'a',
    });
    return useRealEarnFloatingGuideActions({
      guide,
      enabled: true,
      selectorGuard,
    });
  });
  await waitFor(() =>
    expect(result.current.usdcActions.buy.disabled).toBe(false),
  );
  act(() => result.current.usdcActions.buy.onPress());
  await waitFor(() => expect(mockCheckBackup).toHaveBeenCalledTimes(1));
  act(() => mockSelectorStore.set(activeAccountEpochAtom(), { 0: 2 }));
  await act(async () => finishBackup(false));
  expect(mockWidget).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(result.current.usdcActions.buy.disabled).toBe(false),
  );
  act(() => result.current.usdcActions.buy.onPress());
  await waitFor(() => expect(mockOpenFiat).toHaveBeenCalledTimes(1));
});

test('ignores delayed balance, offers and gas results after selector changes', async () => {
  let finishBalance: (value: unknown) => void = () => {};
  let finishOffers: (value: unknown) => void = () => {};
  let finishGas: (value: unknown) => void = () => {};
  mockFetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishBalance = resolve;
      }),
  );
  mockOffers.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishOffers = resolve;
      }),
  );
  mockGas.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishGas = resolve;
      }),
  );
  const { earnGuideStore } = jest.requireMock('./earnGuideStore') as {
    earnGuideStore: { setPolledGas: jest.Mock };
  };
  earnGuideStore.setPolledGas.mockClear();
  const gasGuide = {
    ...guide,
    state: {
      ...guide.state,
      done: [false, true, false, false] as [boolean, boolean, boolean, boolean],
    },
  };
  const { result } = renderHook(() => {
    const selectorGuard = useEarnGuideSelectorGuard({
      scope: 'a',
      currentScope: 'a',
    });
    return useRealEarnFloatingGuideActions({
      guide: gasGuide,
      enabled: true,
      selectorGuard,
    });
  });
  await waitFor(() => expect(mockGas).toHaveBeenCalledTimes(1));
  await act(async () => {
    mockSelectorStore.set(selectedAccountsAtom(), {
      0: {
        ...defaultSelectedAccount(),
        walletId: 'wallet-b',
        indexedAccountId: 'b',
      },
    });
    finishBalance([{ info: token, balanceParsed: '10' }]);
    finishOffers([]);
    finishGas({ balanceParsed: '1' });
    await Promise.resolve();
  });
  expect(result.current.usdcStatus).toBe('loading');
  expect(result.current.offerLoading).toBe(true);
  expect(earnGuideStore.setPolledGas).not.toHaveBeenCalledWith(
    expect.objectContaining({ scope: 'a' }),
  );
});

test('does not restart gas polling when the same guide step is rendered again', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  mockGas.mockResolvedValue({ balanceParsed: '0' });
  const { earnGuideStore } = jest.requireMock('./earnGuideStore') as {
    earnGuideStore: { setPolledGas: jest.Mock };
  };
  earnGuideStore.setPolledGas.mockClear();
  const { rerender } = renderHook(
    ({ hasGas }) => {
      const gasGuide: IEarnGuide = {
        ...guide,
        state: { ...guide.state, done: [hasGas, true, false, false] },
      };
      return useEarnFloatingGuideActions({ guide: gasGuide, enabled: true });
    },
    { initialProps: { hasGas: false } },
  );
  await waitFor(() =>
    expect(earnGuideStore.setPolledGas).toHaveBeenCalledWith({
      scope: 'a',
      amount: 0,
    }),
  );
  expect(mockGas).toHaveBeenCalledTimes(1);
  rerender({ hasGas: false });
  await act(async () => {});
  expect(mockGas).toHaveBeenCalledTimes(1);
  rerender({ hasGas: true });
  await act(async () => {});
  expect(mockGas).toHaveBeenCalledTimes(1);
});

test('buy waits for wallet protections and drops an old click after an address change', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  let finishBackup: (blocked: boolean) => void = () => {};
  mockCheckBackup.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishBackup = resolve;
      }),
  );
  const { result, rerender } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() =>
    expect(result.current.usdcActions.buy.disabled).toBe(false),
  );
  act(() => result.current.usdcActions.buy.onPress());
  await waitFor(() => expect(mockCheckBackup).toHaveBeenCalled());
  mockAccount = { ...mockAccount, accountAddress: '0xbbbb' };
  rerender();
  mockAccount = { ...mockAccount, accountAddress: '0xaaaa' };
  rerender();
  await act(async () => finishBackup(false));
  expect(mockEnvelope).toHaveBeenCalledWith({
    walletId: 'wallet',
    accountId: 'account-a',
  });
  expect(mockWidget).not.toHaveBeenCalled();
  expect(mockOpenFiat).not.toHaveBeenCalled();
});

test('buy opens the supported Base token only after wallet checks', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() =>
    expect(result.current.usdcActions.buy.disabled).toBe(false),
  );
  act(() => result.current.usdcActions.buy.onPress());
  await waitFor(() =>
    expect(mockOpenFiat).toHaveBeenCalledWith('https://example.com'),
  );
  expect(mockWidget).toHaveBeenCalledWith({
    networkId: 'evm--8453',
    tokenAddress: BaseUSDC,
    accountId: 'account-a',
    type: 'buy',
  });
  expect(mockCheckBackup).toHaveBeenCalledWith({ walletId: 'wallet' });
});

test('buy does not generate a widget when the backup guard blocks', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  mockCheckBackup.mockResolvedValue(true);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() =>
    expect(result.current.usdcActions.buy.disabled).toBe(false),
  );
  act(() => result.current.usdcActions.buy.onPress());
  await waitFor(() => expect(mockCheckBackup).toHaveBeenCalled());
  expect(mockWidget).not.toHaveBeenCalled();
  expect(mockOpenFiat).not.toHaveBeenCalled();
});

test('does not enable Base bridge when its vault settings cannot be loaded', async () => {
  mockVaultSettings.mockRejectedValue(new Error('offline'));
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  expect(result.current.usdcActions.bridge.disabled).toBe(true);
  act(() => result.current.usdcActions.bridge.onPress());
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('does not revive cached A balances or tokens after switching A to B to A', async () => {
  const pending = () => new Promise(() => {});
  mockFetch
    .mockResolvedValueOnce([{ info: token, balanceParsed: '1' }])
    .mockImplementation(pending);
  mockNative
    .mockResolvedValueOnce({
      name: 'Ethereum',
      symbol: 'ETH',
      address: '',
      decimals: 18,
      isNative: true,
      networkId: 'evm--8453',
    })
    .mockImplementation(pending);
  mockOffers.mockResolvedValueOnce([]).mockImplementation(pending);
  const { result, rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: guide } },
  );
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  await waitFor(() =>
    expect(result.current.gasActions.receive.disabled).toBe(false),
  );
  const bGuide = {
    ...guide,
    scope: 'b',
    live: {
      ...guide.live,
      scope: 'b',
      hasWallet: true,
      isWatching: false,
      hasPositions: false,
      isLoading: false,
      hasGas: true,
    },
  };
  mockSelection.indexedAccountId = 'b';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  rerender({ currentGuide: bGuide });
  mockSelection.indexedAccountId = 'a';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-a',
    accountAddress: '0xaaaa',
    account: { id: 'account-a' },
  };
  rerender({ currentGuide: guide });
  expect(result.current.usdcStatus).toBe('loading');
  expect(result.current.usdcActions.receive.disabled).toBe(true);
  expect(result.current.gasActions.receive.disabled).toBe(true);
  expect(result.current.offerLoading).toBe(true);
});

test('waits for the active account to catch up to selection before enabling money actions', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  mockSelection.indexedAccountId = 'b';
  mockActiveIndexedOverride = 'a';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  const bGuide = {
    ...guide,
    scope: 'b',
    live: {
      scope: 'b',
      hasWallet: true,
      isWatching: false,
      hasPositions: false,
      isLoading: false,
      hasGas: true,
    },
  };
  const { result, rerender } = renderHook(() =>
    useEarnFloatingGuideActions({ guide: bGuide, enabled: true }),
  );
  expect(result.current.captureDepositOrigin()).toBeUndefined();
  expect(result.current.usdcActions.bridge.disabled).toBe(true);
  expect(mockFetch).not.toHaveBeenCalled();
  mockActiveIndexedOverride = 'b';
  rerender();
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  expect(result.current.captureDepositOrigin()?.accountId).toBe('account-b');
});

test('requires both external Base address reads to agree before permitting a deposit origin', async () => {
  const external = 'external--eth--injected--example';
  const addressA = '0x1111111111111111111111111111111111111111';
  const addressB = '0x2222222222222222222222222222222222222222';
  const makeGuide = (address: string): IEarnGuide => {
    const scope = getDesktopGuideScope({
      accountId: external,
      baseAccountId: external,
      baseAddress: address,
    }).scope;
    return {
      ...guide,
      scope,
      live: {
        scope,
        hasWallet: true,
        isWatching: false,
        hasPositions: false,
        isLoading: false,
        hasGas: true,
      },
    };
  };
  mockSelection.indexedAccountId = undefined;
  mockSelection.othersWalletAccountId = external;
  mockAccount = {
    ...mockAccount,
    accountId: external,
    accountAddress: addressB,
    account: { id: external },
  };
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result, rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: makeGuide(addressA) } },
  );
  expect(result.current.captureDepositOrigin()).toBeUndefined();
  expect(result.current.usdcActions.receive.disabled).toBe(true);
  expect(mockFetch).not.toHaveBeenCalled();
  act(() => {
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      makeGuide(addressB).scope,
    );
  });
  rerender({ currentGuide: makeGuide(addressB) });
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  const originB = result.current.captureDepositOrigin();
  expect(originB?.accountAddress).toBe(addressB);
  expect(originB?.scope).toBe(makeGuide(addressB).scope);
  mockAccount = { ...mockAccount, accountAddress: addressA };
  rerender({ currentGuide: makeGuide(addressB) });
  expect(originB?.isCurrent()).toBe(false);
  expect(result.current.captureDepositOrigin()).toBeUndefined();
  act(() => {
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      makeGuide(addressA).scope,
    );
  });
  rerender({ currentGuide: makeGuide(addressA) });
  expect(result.current.captureDepositOrigin()?.accountAddress).toBe(addressA);
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  await waitFor(() => expect(result.current.offerLoading).toBe(false));
});

test('invalidates external actions and submitted origins synchronously on account update before React commits', async () => {
  const external = 'external--eth--injected--example';
  const address = '0x1111111111111111111111111111111111111111';
  const scope = getDesktopGuideScope({
    accountId: external,
    baseAccountId: external,
    baseAddress: address,
  }).scope;
  const currentGuide = {
    ...guide,
    scope,
    live: {
      scope,
      hasWallet: true,
      isWatching: false,
      hasPositions: false,
      isLoading: false,
      hasGas: true,
    },
  };
  mockSelection.indexedAccountId = undefined;
  mockSelection.othersWalletAccountId = external;
  mockAccount = {
    ...mockAccount,
    accountId: external,
    accountAddress: address,
    account: { id: external },
  };
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
  );
  act(() => {
    verifyExternalGuideScope(getExternalGuideScopeSnapshot().generation, scope);
  });
  await waitFor(() =>
    expect(result.current.usdcActions.bridge.disabled).toBe(false),
  );
  const origin = result.current.captureDepositOrigin();
  expect(origin?.isCurrent()).toBe(true);
  mockOriginLive = { scope, hasWallet: true, isWatching: false };
  const originToken = origin && beginGuideDepositOrigin(origin);
  expect(originToken).toBeDefined();
  const oldActions = result.current;
  const view = render(
    oldActions.usdcActions.receive.renderTrigger?.(({ onPress, disabled }) => (
      <button onClick={onPress} disabled={disabled}>
        Receive
      </button>
    )),
  );
  fireEvent.click(view.getByText('Receive'));
  const guardedReceive = mockPendingReceive;
  expect(guardedReceive).toBeDefined();
  act(() => {
    appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    expect(origin?.isCurrent()).toBe(false);
    expect(origin?.isOwnerCurrent()).toBe(true);
    expect(
      recordGuideDepositSubmitted(originToken, {
        accountId: external,
        accountAddress: address,
        networkId: 'evm--8453',
        provider: 'morpho',
        tokenAddress: BaseUSDC,
        tokenIsNative: false,
        symbol: 'USDC',
        amount: '2',
        txid: 'tx',
        offerKey: 'offer',
      }),
    ).toBe(true);
    expect(mockSaveSubmitted).not.toHaveBeenCalled();
    expect(mockReconciliation[scope]?.status).toBe('checking');
    expect(oldActions.captureDepositOrigin()).toBeUndefined();
    oldActions.usdcActions.bridge.onPress();
    oldActions.usdcActions.buy.onPress();
    guardedReceive?.();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockEnvelope).not.toHaveBeenCalled();
    verifyExternalGuideScope(getExternalGuideScopeSnapshot().generation, scope);
    expect(mockSaveSubmitted).toHaveBeenCalledTimes(1);
    expect(mockSaveSubmitted).toHaveBeenCalledWith(
      scope,
      expect.objectContaining({ amount: '2', vaultKey: 'offer' }),
      originToken,
    );
    expect(mockReconciliation[scope]).toBeUndefined();
    expect(origin?.isCurrent()).toBe(false);
    expect(origin?.isOwnerCurrent()).toBe(true);
    expect(oldActions.captureDepositOrigin()).toBeUndefined();
    const otherScope = getDesktopGuideScope({
      accountId: external,
      baseAccountId: external,
      baseAddress: '0x2222222222222222222222222222222222222222',
    }).scope;
    verifyExternalGuideScope(
      getExternalGuideScopeSnapshot().generation,
      otherScope,
    );
    verifyExternalGuideScope(getExternalGuideScopeSnapshot().generation, scope);
    expect(origin?.isOwnerCurrent()).toBe(false);
  });
  await waitFor(() => expect(result.current.usdcStatus).toBe('available'));
  await waitFor(() => expect(result.current.offerLoading).toBe(false));
});

test('re-enables external actions only after a fresh Base address is independently resolved', async () => {
  const external = 'external--eth--injected--example';
  const addressA = '0x1111111111111111111111111111111111111111';
  const addressB = '0x2222222222222222222222222222222222222222';
  let finishNext: (result: unknown) => void = () => {};
  mockSelection.indexedAccountId = undefined;
  mockSelection.othersWalletAccountId = external;
  mockAccount = {
    ...mockAccount,
    accountId: external,
    accountAddress: addressA,
    account: { id: external },
  };
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  mockGetEarnAccount
    .mockResolvedValueOnce({ accountId: external, accountAddress: addressA })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishNext = resolve;
        }),
    )
    .mockResolvedValue({ accountId: external, accountAddress: addressB });
  const { result } = renderHook(() => {
    const resolved = useEarnDesktopGuideScope({ accountId: external });
    const currentGuide = {
      ...guide,
      scope: resolved.scope,
      live: {
        scope: resolved.scope,
        hasWallet: true,
        isWatching: false,
        hasPositions: false,
        isLoading: resolved.isPending,
        hasGas: true,
      },
    };
    return {
      resolved,
      actions: useEarnFloatingGuideActions({
        guide: currentGuide,
        enabled: !resolved.isPending,
      }),
    };
  });
  await waitFor(() =>
    expect(result.current.actions.usdcActions.bridge.disabled).toBe(false),
  );
  const originA = result.current.actions.captureDepositOrigin();
  expect(originA?.accountAddress).toBe(addressA);
  act(() => {
    appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    expect(originA?.isCurrent()).toBe(false);
  });
  expect(result.current.resolved.isPending).toBe(true);
  expect(result.current.actions.captureDepositOrigin()).toBeUndefined();
  mockAccount = { ...mockAccount, accountAddress: addressB };
  await act(async () => {
    finishNext({ accountId: external, accountAddress: addressB });
  });
  await waitFor(() => expect(result.current.resolved.isPending).toBe(false));
  expect(result.current.actions.captureDepositOrigin()?.accountAddress).toBe(
    addressB,
  );
  expect(originA?.isCurrent()).toBe(false);
});

test('distinguishes an offer request failure from a successful empty list and retries with a fresh request', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  mockOffers
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([]);
  const { result } = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  await waitFor(() => expect(result.current.offerError).toBe(true));
  expect(result.current.offerLoading).toBe(false);
  const first = mockOffers.mock.calls[0]?.[0] as { requestId: string };
  expect(first.requestId).toEqual(expect.any(String));
  act(() => result.current.onRetryOffer());
  await waitFor(() => expect(result.current.offerLoading).toBe(false));
  expect(result.current.offerError).toBe(false);
  expect(result.current.offer).toBeUndefined();
  const second = mockOffers.mock.calls[1]?.[0] as { requestId: string };
  expect(second.requestId).not.toBe(first.requestId);
  expect(mockAbortOffers).toHaveBeenCalledWith({ requestId: first.requestId });
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockWidget).not.toHaveBeenCalled();
  expect(mockEnvelope).not.toHaveBeenCalled();
});

test('uses separate offer request IDs so unmounting one consumer cannot cancel another', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  let finishSecond: (value: unknown) => void = () => {};
  mockOffers
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSecond = resolve;
        }),
    );
  const first = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  const second = renderHook(() =>
    useEarnFloatingGuideActions({ guide, enabled: true }),
  );
  const firstRequest = mockOffers.mock.calls[0]?.[0] as { requestId: string };
  const secondRequest = mockOffers.mock.calls[1]?.[0] as { requestId: string };
  expect(firstRequest.requestId).not.toBe(secondRequest.requestId);
  first.unmount();
  expect(mockAbortOffers).toHaveBeenCalledWith({
    requestId: firstRequest.requestId,
  });
  expect(mockAbortOffers).not.toHaveBeenCalledWith({
    requestId: secondRequest.requestId,
  });
  await act(async () => finishSecond([]));
  expect(second.result.current.offerLoading).toBe(false);
  expect(second.result.current.offerError).toBe(false);
});

test('ignores a canceled old account offer response after switching accounts', async () => {
  mockFetch.mockResolvedValue([{ info: token, balanceParsed: '1' }]);
  let finishFirst: (value: unknown) => void = () => {};
  mockOffers
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    )
    .mockResolvedValueOnce([]);
  const { result, rerender } = renderHook(
    ({ currentGuide }) =>
      useEarnFloatingGuideActions({ guide: currentGuide, enabled: true }),
    { initialProps: { currentGuide: guide } },
  );
  const firstRequest = mockOffers.mock.calls[0]?.[0] as { requestId: string };
  mockSelection.indexedAccountId = 'b';
  mockAccount = {
    ...mockAccount,
    accountId: 'account-b',
    accountAddress: '0xbbbb',
    account: { id: 'account-b' },
  };
  rerender({
    currentGuide: {
      ...guide,
      scope: 'b',
      live: {
        scope: 'b',
        hasWallet: true,
        isWatching: false,
        hasPositions: false,
        isLoading: false,
        hasGas: true,
      },
    },
  });
  await waitFor(() => expect(result.current.offerLoading).toBe(false));
  await act(async () => finishFirst([]));
  expect(result.current.offerError).toBe(false);
  expect(mockAbortOffers).toHaveBeenCalledWith({
    requestId: firstRequest.requestId,
  });
});
