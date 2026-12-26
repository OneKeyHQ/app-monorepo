/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react-native';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import { useAggregateBalanceRefresh } from './useAggregateBalanceRefresh';

type IMockChangedAccount = { accountId: string; networkId: string };

const mockFetchAccountHistory = jest.fn<
  Promise<{ accountsWithChangedTxs: IMockChangedAccount[] }>,
  [IMockChangedAccount]
>();
const mockReadTokenDetails = jest.fn<
  Promise<object>,
  [IMockChangedAccount & { tokenAddress: string }]
>();
const mockRequestBalanceRefresh = jest.fn<void, [IMockChangedAccount]>();
const mockLogError = jest.fn<void, [string]>();
let mockTokenAccountMap: Record<string, string> = {};
// Asks for a refresh the way a member's history list does.
let mockAskForRefresh: (account: IMockChangedAccount) => void;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      fetchAccountHistory: (params: IMockChangedAccount) =>
        mockFetchAccountHistory(params),
    },
  },
}));
jest.mock('./TokenDetailsContext', () => ({
  useTokenDetailsContext: () => {
    const { useCallback, useState } =
      jest.requireActual<typeof import('react')>('react');
    const [balanceRefreshSeq, setSeq] = useState<Record<string, number>>({});
    const [tokenAccountMap, setTokenAccountMap] = useState(mockTokenAccountMap);
    const requestBalanceRefresh = useCallback(
      (account: IMockChangedAccount) => {
        mockRequestBalanceRefresh(account);
        const key = `${account.accountId}_${account.networkId}`;
        setSeq((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
      },
      [],
    );
    mockAskForRefresh = requestBalanceRefresh;
    mockTokenAccountMap = tokenAccountMap;
    return {
      balanceRefreshSeq,
      requestBalanceRefresh,
      readTokenDetails: mockReadTokenDetails,
      tokenAccountMap,
      setTokenAccountMap,
    };
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));
// The history read runs through the real usePromiseResult, which takes these
// hooks from the components package.
jest.mock('@onekeyhq/components', () => {
  const deferredPromiseModule = require('../../../../../../components/src/hooks/useDeferredPromise');
  const netInfoModule = require('../../../../../../components/src/hooks/useNetInfo');
  return {
    __esModule: true,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: deferredPromiseModule.useDeferredPromise,
    useNetInfo: netInfoModule.useNetInfo,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));

const arbitrum = {
  $key: 'arbitrum-usdc',
  accountId: 'evm-account',
  networkId: 'evm--42161',
  address: '0xarb',
} as IAccountToken;
const base = {
  $key: 'base-usdc',
  accountId: 'evm-account',
  networkId: 'evm--8453',
  address: '0xbase',
} as IAccountToken;
const tokens = [arbitrum, base];
const arbitrumAccount = { accountId: 'evm-account', networkId: 'evm--42161' };
const otherAccount = { accountId: 'sol-account', networkId: 'sol--101' };

// One history read: the debounce, then the request and what follows it.
const settleHistoryRead = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });

describe('useAggregateBalanceRefresh', () => {
  let emit: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    mockFetchAccountHistory.mockReset();
    mockReadTokenDetails.mockReset().mockResolvedValue({ data: {} });
    mockRequestBalanceRefresh.mockClear();
    mockTokenAccountMap = {};
    emit = jest.spyOn(appEventBus, 'emit').mockImplementation(() => true);
  });

  afterEach(() => {
    emit.mockRestore();
    jest.useRealTimers();
  });

  it('reads the All Networks history of the account while the Overview is shown', async () => {
    mockFetchAccountHistory.mockResolvedValue({ accountsWithChangedTxs: [] });
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens,
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(mockFetchAccountHistory).toHaveBeenCalledTimes(1);
    expect(mockFetchAccountHistory).toHaveBeenCalledWith({
      accountId: 'home-account',
      networkId: getNetworkIdsMap().onekeyall,
    });
    expect(mockReadTokenDetails).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    unmount();
  });

  it('reads a changed member balance again and asks its tab to do the same', async () => {
    mockFetchAccountHistory.mockResolvedValue({
      accountsWithChangedTxs: [arbitrumAccount],
    });
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens,
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(1);
    expect(mockReadTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({ ...arbitrumAccount, tokenAddress: '0xarb' }),
    );
    expect(mockRequestBalanceRefresh).toHaveBeenCalledTimes(1);
    expect(mockRequestBalanceRefresh).toHaveBeenCalledWith(arbitrumAccount);
    unmount();
  });

  it('finds a member whose address was created on this page', async () => {
    const createdOnPage = { ...base, accountId: '' };
    const baseAccount = { accountId: 'evm-account', networkId: 'evm--8453' };
    mockTokenAccountMap = { 'evm--8453_0xbase': 'evm-account' };
    mockFetchAccountHistory.mockResolvedValue({
      accountsWithChangedTxs: [baseAccount],
    });
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens: [arbitrum, createdOnPage],
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(1);
    expect(mockReadTokenDetails).toHaveBeenCalledWith(
      expect.objectContaining({ ...baseAccount, tokenAddress: '0xbase' }),
    );
    expect(mockRequestBalanceRefresh).toHaveBeenCalledWith(baseAccount);
    unmount();
  });

  it('finds a member whose address was created outside its own tab', async () => {
    const baseAccount = { accountId: 'evm-account', networkId: 'evm--8453' };
    mockFetchAccountHistory
      .mockResolvedValueOnce({ accountsWithChangedTxs: [baseAccount] })
      .mockResolvedValue({ accountsWithChangedTxs: [] });
    const membersWithoutBase = [arbitrum, { ...base, accountId: '' }];
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens: membersWithoutBase,
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    // The Overview row finds its balance through this map.
    expect(mockTokenAccountMap).toEqual({ 'evm--8453_0xbase': 'evm-account' });
    expect(mockReadTokenDetails.mock.calls[0][0]).toMatchObject({
      ...baseAccount,
      tokenAddress: '0xbase',
    });
    unmount();
  });

  it('reads a member again when its own tab saw the change, once the Overview is back', async () => {
    mockFetchAccountHistory.mockResolvedValue({ accountsWithChangedTxs: [] });
    const { rerender, unmount } = renderHook(
      ({ isActive }: { isActive: boolean }) =>
        useAggregateBalanceRefresh({
          accountId: 'home-account',
          tokens,
          isAllNetworks: true,
          isActive,
        }),
      { initialProps: { isActive: false } },
    );

    act(() => mockAskForRefresh(arbitrumAccount));
    await settleHistoryRead();
    expect(mockReadTokenDetails).not.toHaveBeenCalled();

    rerender({ isActive: true });
    await settleHistoryRead();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(1);

    // The member's history answers late, after the switch to the Overview.
    act(() => mockAskForRefresh(arbitrumAccount));
    await settleHistoryRead();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('reads a member again at the next interval until its balance arrives', async () => {
    mockFetchAccountHistory
      .mockResolvedValueOnce({ accountsWithChangedTxs: [arbitrumAccount] })
      .mockResolvedValue({ accountsWithChangedTxs: [] });
    mockReadTokenDetails
      .mockRejectedValueOnce(new Error('unknown address 0xwallet'))
      .mockResolvedValueOnce({});
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens,
        isAllNetworks: true,
        isActive: true,
      }),
    );
    const nextInterval = () =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(15_000);
      });

    await settleHistoryRead();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(1);
    expect(mockLogError).toHaveBeenCalledWith(
      'Aggregate token balance refresh failed (evm--42161)',
    );
    // The first read failed, the second came back empty.
    await nextInterval();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(2);
    await nextInterval();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(3);
    await nextInterval();
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(3);
    unmount();
  });

  it('hands every changed account on to the wallet home, members or not', async () => {
    const accountsWithChangedTxs = [otherAccount, arbitrumAccount];
    mockFetchAccountHistory.mockResolvedValue({ accountsWithChangedTxs });
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens,
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.RefreshTokenList, {
      accounts: accountsWithChangedTxs,
    });
    // Only the member among them is read here.
    expect(mockReadTokenDetails).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('keeps reading the history at the history polling interval', async () => {
    mockFetchAccountHistory.mockResolvedValue({ accountsWithChangedTxs: [] });
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens,
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(mockFetchAccountHistory).toHaveBeenCalledTimes(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(15_000 + 1000);
    });
    expect(mockFetchAccountHistory).toHaveBeenCalledTimes(2);
    unmount();
  });

  it.each([
    { isAllNetworks: true, isActive: false },
    { isAllNetworks: false, isActive: true },
  ])(
    'reads nothing with isAllNetworks=$isAllNetworks isActive=$isActive',
    async ({ isAllNetworks, isActive }) => {
      mockFetchAccountHistory.mockResolvedValue({
        accountsWithChangedTxs: [arbitrumAccount],
      });
      const { unmount } = renderHook(() =>
        useAggregateBalanceRefresh({
          accountId: 'home-account',
          tokens,
          isAllNetworks,
          isActive,
        }),
      );

      await act(async () => {
        await jest.advanceTimersByTimeAsync(15_000 + 1000);
      });
      expect(mockFetchAccountHistory).not.toHaveBeenCalled();
      expect(mockReadTokenDetails).not.toHaveBeenCalled();
      unmount();
    },
  );
});
