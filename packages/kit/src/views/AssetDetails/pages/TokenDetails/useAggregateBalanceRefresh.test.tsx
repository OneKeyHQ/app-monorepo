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
const mockFetchTokensDetails = jest.fn<
  Promise<{ balanceParsed: string }[]>,
  [IMockChangedAccount & { contractList: string[] }]
>();
const mockUpdateTokenDetails = jest.fn();
const mockRequestBalanceRefresh = jest.fn();
let mockTokenAccountMap: Record<string, string> = {};

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      fetchAccountHistory: (params: IMockChangedAccount) =>
        mockFetchAccountHistory(params),
    },
    serviceToken: {
      fetchTokensDetails: (
        params: IMockChangedAccount & { contractList: string[] },
      ) => mockFetchTokensDetails(params),
    },
  },
}));
jest.mock('./TokenDetailsContext', () => ({
  useTokenDetailsContext: () => ({
    updateTokenDetails: mockUpdateTokenDetails,
    requestBalanceRefresh: mockRequestBalanceRefresh,
    tokenAccountMap: mockTokenAccountMap,
  }),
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
    mockFetchTokensDetails.mockReset();
    mockUpdateTokenDetails.mockClear();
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
    expect(mockFetchTokensDetails).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    unmount();
  });

  it('reads a changed member balance again and asks its tab to do the same', async () => {
    mockFetchAccountHistory.mockResolvedValue({
      accountsWithChangedTxs: [arbitrumAccount],
    });
    const freshDetails = { balanceParsed: '0' };
    mockFetchTokensDetails.mockResolvedValue([freshDetails]);
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens,
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(1);
    expect(mockFetchTokensDetails).toHaveBeenCalledWith({
      ...arbitrumAccount,
      contractList: ['0xarb'],
    });
    expect(mockUpdateTokenDetails).toHaveBeenCalledWith({
      ...arbitrumAccount,
      isInit: true,
      data: freshDetails,
    });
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
    mockFetchTokensDetails.mockResolvedValue([{ balanceParsed: '5' }]);
    const { unmount } = renderHook(() =>
      useAggregateBalanceRefresh({
        accountId: 'home-account',
        tokens: [arbitrum, createdOnPage],
        isAllNetworks: true,
        isActive: true,
      }),
    );

    await settleHistoryRead();
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(1);
    expect(mockFetchTokensDetails).toHaveBeenCalledWith({
      ...baseAccount,
      contractList: ['0xbase'],
    });
    expect(mockRequestBalanceRefresh).toHaveBeenCalledWith(baseAccount);
    unmount();
  });

  it('hands every changed account on to the wallet home, members or not', async () => {
    const accountsWithChangedTxs = [otherAccount, arbitrumAccount];
    mockFetchAccountHistory.mockResolvedValue({ accountsWithChangedTxs });
    mockFetchTokensDetails.mockResolvedValue([{ balanceParsed: '0' }]);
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
    expect(mockFetchTokensDetails).toHaveBeenCalledTimes(1);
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
      expect(mockFetchTokensDetails).not.toHaveBeenCalled();
      unmount();
    },
  );
});
