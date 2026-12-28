/** @jest-environment jsdom */

import { Suspense, startTransition } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IAllNetworkAccountInfo } from '@onekeyhq/kit-bg/src/services/ServiceAllNetwork/ServiceAllNetwork';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { buildSwapAllNetworkTokenListCacheKey } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import { swapPopularTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchTokensParams,
  ISwapNetwork,
  ISwapToken,
  ISwapTokenCatch,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import useListenTabFocusState from '../../../hooks/useListenTabFocusState';
import { buildSwapNetworkReadyKey } from '../utils/swapNetworkCacheUtils';
import {
  buildSwapTokenListCacheKey,
  getSwapTokenSelectorCacheEpoch,
} from '../utils/swapTokenSelectorCacheUtils';

import {
  useSwapSelectedTokenInfo,
  useSwapTokenList,
  useSwapTokenSearchKeyword,
} from './useSwapTokens';

const network: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  supportSingleSwap: true,
  supportLimit: false,
  supportStock: false,
  backendIndex: true,
  isDeFiEnabled: true,
};
const allNetwork: ISwapNetwork = {
  ...network,
  networkId: getNetworkIdsMap().onekeyall,
  name: 'All networks',
  isAllNetworks: true,
};
const solanaNetwork: ISwapNetwork = {
  ...network,
  networkId: 'sol--101',
  name: 'Solana',
  symbol: 'SOL',
};
const solanaContract = '6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN';
const token: ISwapToken = {
  networkId: network.networkId,
  contractAddress: '0xtoken',
  decimals: 18,
  symbol: 'TOKEN',
  balanceParsed: '1',
  price: '1',
};
let mockNetworks = [network];
let mockSelectedNetwork: ISwapNetwork | undefined;
let mockDeriveType: string | undefined;
let mockFocused = true;
let mockTokenCatch: Record<string, ISwapTokenCatch> = {};
let mockAllNetworkLists: Record<string, ISwapToken[]> = {};
let mockAllNetworkStatus: Record<string, { identityVersion: number }> = {};
let mockTokenListRequests: Record<string, { identityVersion: number }> = {};
const mockGetSupportAccounts = jest
  .fn<
    Promise<{
      supportAccountsFetchFailed: boolean;
      swapSupportAccounts: IAllNetworkAccountInfo[];
    }>,
    [unknown]
  >()
  .mockResolvedValue({
    supportAccountsFetchFailed: false,
    swapSupportAccounts: [],
  });
const mockFetchTokenList = jest.fn<
  Promise<ISwapToken[] | void>,
  [IFetchTokensParams]
>();
const mockLoadAllNetworks = jest.fn<Promise<void>, unknown[]>();
const mockLookUpByContract = jest.fn<Promise<ISwapToken[]>, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockLoadSelectedToken = jest.fn<Promise<void>, unknown[]>();
let mockRefreshRequested = { from: false, to: false };
const mockSetRefreshRequested = jest.fn(
  (
    update: (
      previous: typeof mockRefreshRequested,
    ) => typeof mockRefreshRequested,
  ) => {
    mockRefreshRequested = update(mockRefreshRequested);
  },
);
let mockBalanceAddressInfo:
  | {
      address?: string;
      networkId: string;
      isAddressInfoReady: boolean;
      accountInfo?: { account: { id: string } };
    }
  | undefined;
const mockActions = {
  tokenListFetchAction: mockFetchTokenList,
  swapLoadAllNetworkTokenList: mockLoadAllNetworks,
  loadSwapSelectTokenDetail: mockLoadSelectedToken,
};
const mockAccountInfo = { indexedAccount: { id: 'loading-test-account' } };
const originalDesktop = platformEnv.isDesktop;
const originalWeb = platformEnv.isWeb;
const originalExtension = platformEnv.isExtension;
let mockGtMd = true;

jest.mock('@onekeyhq/components', () => ({
  useIsOverlayPage: () => false,
  useMedia: () => ({ gtMd: mockGtMd }),
  Toast: { error: (params: unknown) => mockToastError(params) },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
const mockLogTokenSelectorSearch = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    swap: {
      tokenSelectorSearch: {
        swapTokenSelectorSearch: (params: unknown) =>
          mockLogTokenSelectorSearch(params),
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
}));
jest.mock('../../../hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('./useSwapAccount', () => ({
  useSwapAddressInfo: (type: ESwapDirectionType) =>
    mockBalanceAddressInfo && type === ESwapDirectionType.FROM
      ? mockBalanceAddressInfo
      : {
          accountInfo: mockAccountInfo,
          deriveType: mockDeriveType,
          ...mockBalanceAddressInfo,
          ...(mockBalanceAddressInfo && type === ESwapDirectionType.TO
            ? { address: 'custom-recipient', networkId: 'sol--101' }
            : {}),
        },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getSupportSwapAllAccounts: (params: unknown) =>
        mockGetSupportAccounts(params),
      fetchSwapTokensByHex64Contract: (params: unknown) =>
        mockLookUpByContract(params),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
  useInAppNotificationAtom: () => [{ swapHistoryPendingList: [] }],
}));
jest.mock('../../../states/jotai/contexts/swap', () => ({
  useSwapActions: () => ({ current: mockActions }),
  useSwapTokenMapAtom: () => [{ tokenCatch: mockTokenCatch }],
  useSwapAllNetworkTokenListMapAtom: () => [mockAllNetworkLists],
  useSwapAllNetworkTokenListStatusAtom: () => [mockAllNetworkStatus],
  useSwapNetworksAtom: () => [mockNetworks],
  useSwapNetworksIncludeAllNetworkAtom: () => [mockNetworks],
  useSwapSelectTokenNetworkAtom: () => [mockSelectedNetwork],
  useSwapSelectedTokenBalanceRefreshRequestedAtom: () => [
    mockRefreshRequested,
    mockSetRefreshRequested,
  ],
  useSwapTokenListRequestsAtom: () => [mockTokenListRequests],
}));

describe('useSwapSelectedTokenInfo requested refresh', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockFocused = true;
    mockSelectedNetwork = undefined;
    mockRefreshRequested = { from: false, to: false };
    mockBalanceAddressInfo = {
      address: 'current-from-wallet',
      networkId: 'evm--1',
      isAddressInfoReady: true,
    };
    mockLoadSelectedToken.mockResolvedValue(undefined);
  });
  afterEach(() => {
    mockBalanceAddressInfo = undefined;
    jest.useRealTimers();
  });

  it('forces only the two selected tokens using the FROM wallet for both directions', () => {
    mockRefreshRequested = { from: true, to: true };
    renderHook(() => {
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token });
      useSwapSelectedTokenInfo({
        type: ESwapDirectionType.TO,
        token: {
          ...token,
          networkId: 'sol--101',
          contractAddress: solanaContract,
        },
      });
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(2);
    for (const direction of [ESwapDirectionType.FROM, ESwapDirectionType.TO]) {
      expect(mockLoadSelectedToken).toHaveBeenCalledWith(
        direction,
        expect.objectContaining({
          address: 'current-from-wallet',
          networkId: 'evm--1',
        }),
        true,
      );
    }
    expect(mockRefreshRequested).toEqual({ from: false, to: false });
    expect(mockLoadAllNetworks).not.toHaveBeenCalled();
  });

  it('refreshes the selected XMR balance only for the matching local account', () => {
    mockBalanceAddressInfo = {
      address: 'current-monero-wallet',
      networkId: 'xmr--0',
      isAddressInfoReady: true,
      accountInfo: { account: { id: 'current-xmr-account' } },
    };
    const xmr = {
      ...token,
      networkId: 'xmr--0',
      contractAddress: '',
      isNative: true,
      decimals: 12,
      symbol: 'XMR',
    };
    const { rerender, unmount } = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token: xmr }),
    );
    act(() => jest.advanceTimersByTime(300));
    mockLoadSelectedToken.mockClear();
    const account = { networkId: 'xmr--0', accountId: 'current-xmr-account' };
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, {
        ...account,
        accountId: 'other-xmr-account',
      });
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, {
        ...account,
        networkId: 'zec--0',
      });
    });
    expect(mockRefreshRequested.from).toBe(false);
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, account);
    });
    expect(mockRefreshRequested.from).toBe(true);
    rerender();
    act(() => jest.advanceTimersByTime(300));
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken).toHaveBeenCalledWith(
      ESwapDirectionType.FROM,
      expect.objectContaining({ address: 'current-monero-wallet' }),
      true,
    );
    unmount();
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, account);
    });
    expect(mockRefreshRequested.from).toBe(false);
  });

  it('does not reset the 300ms detail debounce when useSwapAddressInfo returns a fresh object with identical fields', () => {
    mockBalanceAddressInfo = {
      address: 'sol-wallet',
      networkId: 'sol--101',
      isAddressInfoReady: true,
      accountInfo: { account: { id: 'sol-account-1' } },
    };
    const solSelectedToken: ISwapToken = {
      ...token,
      networkId: 'sol--101',
      contractAddress: solanaContract,
    };
    const { rerender } = renderHook(() =>
      useSwapSelectedTokenInfo({
        type: ESwapDirectionType.FROM,
        token: solSelectedToken,
      }),
    );

    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(mockLoadSelectedToken).not.toHaveBeenCalled();

    // Simulate unrelated atom renders producing a new addressInfo wrapper
    // object with identical account and address primitives.
    mockBalanceAddressInfo = {
      address: 'sol-wallet',
      networkId: 'sol--101',
      isAddressInfoReady: true,
      accountInfo: { account: { id: 'sol-account-1' } },
    };
    rerender();

    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
  });

  it('retains forced refresh through selector browsing, unresolved address and ordinary debounce replacement', () => {
    mockRefreshRequested = { from: true, to: false };
    mockSelectedNetwork = solanaNetwork;
    const { rerender } = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );
    act(() => {
      jest.advanceTimersByTime(300);
    });
    // Ordinary loads still run; only the forced balance waits.
    expect(mockLoadSelectedToken).toHaveBeenLastCalledWith(
      ESwapDirectionType.FROM,
      expect.anything(),
      false,
    );
    expect(mockRefreshRequested.from).toBe(true);

    mockSelectedNetwork = undefined;
    mockBalanceAddressInfo = { networkId: 'evm--1', isAddressInfoReady: false };
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenLastCalledWith(
      ESwapDirectionType.FROM,
      expect.anything(),
      false,
    );
    expect(mockRefreshRequested.from).toBe(true);
    mockLoadSelectedToken.mockClear();

    mockBalanceAddressInfo = {
      address: 'latest-wallet',
      networkId: 'evm--1',
      isAddressInfoReady: true,
    };
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken).toHaveBeenCalledWith(
      ESwapDirectionType.FROM,
      expect.objectContaining({ address: 'latest-wallet' }),
      true,
    );
    expect(mockRefreshRequested.from).toBe(false);
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
  });

  it('keeps loading TO details and drops the request when the FROM wallet has no address', () => {
    mockRefreshRequested = { from: false, to: true };
    mockBalanceAddressInfo = { networkId: 'evm--1', isAddressInfoReady: true };
    const { rerender } = renderHook(
      ({ selected }: { selected: ISwapToken }) =>
        useSwapSelectedTokenInfo({
          type: ESwapDirectionType.TO,
          token: selected,
        }),
      { initialProps: { selected: token } },
    );
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken).toHaveBeenCalledWith(
      ESwapDirectionType.TO,
      expect.objectContaining({ isAddressInfoReady: true }),
      false,
    );
    expect(mockRefreshRequested.to).toBe(false);

    // Later ordinary loads (a token change) are not held back either.
    rerender({
      selected: {
        ...token,
        networkId: 'sol--101',
        contractAddress: solanaContract,
      },
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(2);
  });

  it('does not retain a forced flag in debounce after the refresh intent is cancelled', () => {
    mockRefreshRequested = { from: true, to: false };
    const { rerender } = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );
    mockRefreshRequested = { from: false, to: false };
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken.mock.calls[0][2]).toBe(false);
  });

  it('removes its swap history listener on unmount', () => {
    const listenerCount = () =>
      appEventBus.listenerCount(EAppEventBusNames.SwapTxHistoryStatusUpdate);
    const before = listenerCount();
    const { unmount } = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );
    const onTabFocus = jest
      .mocked(useListenTabFocusState)
      .mock.calls.at(-1)?.[1];
    act(() => {
      onTabFocus?.(true, false, undefined);
      onTabFocus?.(true, false, undefined);
    });
    expect(listenerCount()).toBe(before + 1);
    unmount();
    expect(listenerCount()).toBe(before);
  });

  it('keeps an undispatched refresh through unmount and consumes it on return', () => {
    mockRefreshRequested = { from: true, to: false };
    const first = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );
    first.unmount();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).not.toHaveBeenCalled();
    expect(mockRefreshRequested.from).toBe(true);

    renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken.mock.calls[0][2]).toBe(true);
  });

  it('cancels a pending debounced detail load on focus loss and consumes a preserved refresh on focus return', () => {
    mockRefreshRequested = { from: true, to: false };
    const { rerender } = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );

    // SwapModal opens over HomeTradePanel before the 300ms debounce fires.
    mockFocused = false;
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).not.toHaveBeenCalled();
    expect(mockRefreshRequested.from).toBe(true);

    // Closing SwapModal restores focus and consumes the preserved refresh.
    mockFocused = true;
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken.mock.calls[0][2]).toBe(true);
    expect(mockRefreshRequested.from).toBe(false);
  });

  it('preserves a settled-tx forced balance refresh across focus loss before the 300ms debounce fires', () => {
    const { rerender, unmount } = renderHook(() =>
      useSwapSelectedTokenInfo({ type: ESwapDirectionType.FROM, token }),
    );
    const onTabFocus = jest
      .mocked(useListenTabFocusState)
      .mock.calls.at(-1)?.[1];
    act(() => {
      onTabFocus?.(true, false, undefined);
      jest.advanceTimersByTime(300);
    });
    mockLoadSelectedToken.mockClear();

    // Settlement/refund history update arrives while focused, then the route
    // loses focus 100ms later before the 300ms debounce dispatches.
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
        status: ESwapTxHistoryStatus.SUCCESS,
        fromToken: token,
      });
      jest.advanceTimersByTime(100);
    });
    expect(mockLoadSelectedToken).not.toHaveBeenCalled();
    expect(mockRefreshRequested.from).toBe(true);

    mockFocused = false;
    rerender();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(mockLoadSelectedToken).not.toHaveBeenCalled();
    expect(mockRefreshRequested.from).toBe(true);

    // Returning focus consumes the preserved refresh with fetchBalance = true.
    mockFocused = true;
    rerender();
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockLoadSelectedToken).toHaveBeenCalledTimes(1);
    expect(mockLoadSelectedToken.mock.calls[0][2]).toBe(true);
    expect(mockRefreshRequested.from).toBe(false);
    unmount();
  });
});

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function cacheAllNetworks(
  tokens: ISwapToken[],
  protocol = ESwapTabSwitchType.SWAP,
  lpToken = false,
) {
  const key = buildSwapAllNetworkTokenListCacheKey({
    accountId: mockAccountInfo.indexedAccount.id,
    lpToken,
    currency: 'usd',
    protocol,
  });
  mockAllNetworkLists = {
    [key]: tokens,
  };
  mockAllNetworkStatus = {
    [key]: { identityVersion: getSwapTokenSelectorCacheEpoch().identity },
  };
}

function cacheScopedTokens(params: IFetchTokensParams, tokens: ISwapToken[]) {
  mockTokenCatch = {
    ...mockTokenCatch,
    [buildSwapTokenListCacheKey(params)]: {
      data: tokens,
      updatedAt: Date.now(),
      refreshVersion: getSwapTokenSelectorCacheEpoch().refresh,
      identityVersion: getSwapTokenSelectorCacheEpoch().identity,
    },
  };
}

function renderList(networkId = network.networkId) {
  return renderHook(() =>
    useSwapTokenList(
      ESwapDirectionType.FROM,
      networkId,
      undefined,
      ESwapTabSwitchType.SWAP,
      false,
    ),
  );
}

function renderSearchList(keywords = '', searchRound = 0) {
  return renderHook(
    ({ query, round }) =>
      useSwapTokenList(
        ESwapDirectionType.FROM,
        network.networkId,
        query,
        ESwapTabSwitchType.SWAP,
        false,
        undefined,
        undefined,
        round,
      ),
    { initialProps: { query: keywords, round: searchRound } },
  );
}

function renderNetworkSearch(query: string, pending = false) {
  mockNetworks = [allNetwork, network, solanaNetwork];
  mockSelectedNetwork = allNetwork;
  return renderHook(
    ({ networkId, isPending }) =>
      useSwapTokenList(
        ESwapDirectionType.FROM,
        networkId,
        query,
        ESwapTabSwitchType.SWAP,
        false,
        undefined,
        undefined,
        1,
        isPending,
      ),
    { initialProps: { networkId: allNetwork.networkId, isPending: pending } },
  );
}

function getDisplayedTokens(result: ReturnType<typeof useSwapTokenList>) {
  return result.currentTokens.map((item) =>
    'item' in item ? item.item : item,
  );
}

describe('useSwapTokenList loading lifecycle', () => {
  beforeEach(() => {
    platformEnv.isExtension = false;
    mockGtMd = true;
    appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
      networkImpl: 'evm',
    });
    jest.clearAllMocks();
    mockNetworks = [network];
    mockSelectedNetwork = undefined;
    mockDeriveType = undefined;
    mockFocused = true;
    mockTokenCatch = {};
    mockAllNetworkLists = {};
    mockAllNetworkStatus = {};
    mockTokenListRequests = {};
    mockFetchTokenList.mockReset();
    mockFetchTokenList.mockResolvedValue(undefined);
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [],
    });
    mockLoadAllNetworks.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    platformEnv.isDesktop = originalDesktop;
    platformEnv.isWeb = originalWeb;
    platformEnv.isExtension = originalExtension;
  });

  it.each([
    { platform: 'desktop', query: '', allNetworks: false },
    { platform: 'web', query: '', allNetworks: true },
    { platform: 'desktop', query: 'TOKEN', allNetworks: false },
    { platform: 'web', query: 'TOKEN', allNetworks: true },
  ])(
    'loads basic-ready $platform tokens without DeFi metadata (query=$query, all=$allNetworks)',
    async ({ platform, query, allNetworks }) => {
      platformEnv.isDesktop = platform === 'desktop';
      platformEnv.isWeb = platform === 'web';
      mockNetworks = [{ ...network, isDeFiEnabled: undefined }];
      mockFetchTokenList.mockImplementation(async (params) => {
        if (!params.keywords) cacheScopedTokens(params, [token]);
        return [token];
      });
      const { result, unmount } = renderHook(() =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          allNetworks ? getNetworkIdsMap().onekeyall : network.networkId,
          query,
          ESwapTabSwitchType.SWAP,
          false,
        ),
      );
      await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(result.current.fetchLoading).toBe(false));
      expect(getDisplayedTokens(result.current)).toEqual([token]);
      unmount();
    },
  );

  it('waits for DeFi metadata only when the DeFi filter is requested', async () => {
    platformEnv.isDesktop = true;
    mockNetworks = [{ ...network, isDeFiEnabled: undefined }];
    const { rerender, unmount } = renderHook(() =>
      useSwapTokenList(
        ESwapDirectionType.FROM,
        network.networkId,
        undefined,
        ESwapTabSwitchType.SWAP,
        true,
      ),
    );
    await waitFor(() => expect(mockGetSupportAccounts).toHaveBeenCalled());
    expect(mockFetchTokenList).not.toHaveBeenCalled();
    mockNetworks = [network];
    rerender();
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
    unmount();
  });

  it.each([
    { platform: 'desktop', isDesktop: true, isWeb: false },
    { platform: 'web', isDesktop: false, isWeb: true },
    { platform: 'wide extension', isDesktop: false, isWeb: false },
  ])(
    'keeps the $platform skeleton when the full chain snapshot was evicted but aggregate holdings remain',
    async ({ isDesktop, isWeb }) => {
      platformEnv.isDesktop = isDesktop;
      platformEnv.isWeb = isWeb;
      platformEnv.isExtension = !isDesktop && !isWeb;
      cacheAllNetworks([token]);
      // Other chain snapshots can outlive the selected chain's LRU entry.
      cacheScopedTokens(
        {
          networkId: 'evm--56',
          protocol: ESwapTabSwitchType.SWAP,
          currency: 'usd',
          lpToken: false,
        },
        [],
      );
      const request = deferred();
      const completeList = [
        token,
        { ...token, contractAddress: '0xrecommended', balanceParsed: '0' },
      ];
      mockFetchTokenList.mockImplementation(async (params) => {
        await request.promise;
        cacheScopedTokens(params, completeList);
        return completeList;
      });
      const { result, unmount } = renderList();
      await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
      expect(result.current.currentTokens).toEqual([]);
      expect(result.current.fetchLoading).toBe(true);
      await act(async () => {
        request.resolve();
      });
      expect(result.current.currentTokens).toEqual(completeList);
      expect(result.current.fetchLoading).toBe(false);
      unmount();
    },
  );

  it.each([
    { platform: 'desktop', isDesktop: true, isWeb: false },
    { platform: 'web', isDesktop: false, isWeb: true },
    { platform: 'wide extension', isDesktop: false, isWeb: false },
  ])(
    'does not promote aggregate holdings to a full $platform snapshot after a failed request',
    async ({ isDesktop, isWeb }) => {
      platformEnv.isDesktop = isDesktop;
      platformEnv.isWeb = isWeb;
      platformEnv.isExtension = !isDesktop && !isWeb;
      cacheAllNetworks([token]);
      const request = deferred();
      mockFetchTokenList.mockImplementation(async () => {
        await request.promise;
        throw new OneKeyLocalError('chain request failed');
      });
      const { result, rerender, unmount } = renderList();
      await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
      expect(result.current.currentTokens).toEqual([]);
      expect(result.current.fetchLoading).toBe(true);
      await act(async () => {
        request.resolve();
      });
      expect(result.current.currentTokens).toEqual([]);
      expect(result.current.fetchLoading).toBe(false);
      expect(mockTokenCatch).toEqual({});
      rerender();
      expect(result.current.currentTokens).toEqual([]);
      expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
      unmount();
    },
  );

  it.each([
    { platform: 'native', isDesktop: false, protocol: ESwapTabSwitchType.SWAP },
    {
      platform: 'desktop Stock',
      isDesktop: true,
      protocol: ESwapTabSwitchType.STOCK,
    },
  ])(
    'preserves the existing $platform holdings fallback',
    async ({ isDesktop, protocol }) => {
      platformEnv.isDesktop = isDesktop;
      platformEnv.isWeb = false;
      cacheAllNetworks([token], protocol);
      const request = deferred();
      mockFetchTokenList.mockImplementation(async () => request.promise);
      const { result, unmount } = renderHook(() =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          network.networkId,
          undefined,
          protocol,
          false,
        ),
      );
      await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
      expect(result.current.currentTokens).toEqual([token]);
      expect(result.current.fetchLoading).toBe(false);
      await act(async () => {
        request.resolve();
      });
      expect(result.current.currentTokens).toEqual([token]);
      unmount();
    },
  );

  it.each([
    {
      platform: 'wide extension',
      extension: true,
      gtMd: true,
      protocol: ESwapTabSwitchType.SWAP,
      expected: 1,
    },
    {
      platform: 'narrow extension',
      extension: true,
      gtMd: false,
      protocol: ESwapTabSwitchType.SWAP,
      expected: 0,
    },
    {
      platform: 'extension stock',
      extension: true,
      gtMd: true,
      protocol: ESwapTabSwitchType.STOCK,
      expected: 0,
    },
    {
      platform: 'native',
      extension: false,
      gtMd: true,
      protocol: ESwapTabSwitchType.SWAP,
      expected: 0,
    },
  ])(
    'refreshes the concrete-chain wallet only for $platform wide ordinary selection',
    async ({ extension, gtMd, protocol, expected }) => {
      platformEnv.isDesktop = false;
      platformEnv.isWeb = false;
      platformEnv.isExtension = extension;
      mockGtMd = gtMd;
      mockFetchTokenList.mockImplementation(async (params) => {
        cacheScopedTokens(params, [token]);
        return [token];
      });
      const { result, unmount } = renderHook(() =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          network.networkId,
          undefined,
          protocol,
          false,
        ),
      );
      await waitFor(() => expect(result.current.fetchLoading).toBe(false));
      expect(mockLoadAllNetworks).toHaveBeenCalledTimes(expected);
      unmount();
    },
  );

  it.each(['completed', 'inflight'] as const)(
    'starts a full sweep when a %s compact extension session becomes wide',
    async (state) => {
      platformEnv.isDesktop = false;
      platformEnv.isWeb = false;
      platformEnv.isExtension = true;
      mockGtMd = false;
      mockNetworks = [allNetwork, network];
      const compact = deferred();
      mockLoadAllNetworks.mockImplementationOnce(() => compact.promise);
      const { rerender, unmount } = renderList(allNetwork.networkId);
      await waitFor(() => expect(mockLoadAllNetworks).toHaveBeenCalledTimes(1));
      expect(mockLoadAllNetworks).toHaveBeenLastCalledWith(
        'loading-test-account',
        undefined,
        false,
        'usd',
        { policy: 'revalidate', fullChainLists: false },
      );
      if (state === 'completed') await act(async () => compact.resolve());
      mockGtMd = true;
      rerender();
      try {
        await waitFor(() =>
          expect(mockLoadAllNetworks).toHaveBeenCalledTimes(2),
        );
        expect(mockLoadAllNetworks).toHaveBeenLastCalledWith(
          'loading-test-account',
          undefined,
          false,
          'usd',
          { policy: 'revalidate', fullChainLists: true },
        );
      } finally {
        await act(async () => compact.resolve());
        unmount();
      }
    },
  );

  it('replaces a warm wide-extension chain snapshot through the wallet refresh', async () => {
    platformEnv.isDesktop = false;
    platformEnv.isWeb = false;
    platformEnv.isExtension = true;
    const account: IAllNetworkAccountInfo = {
      networkId: network.networkId,
      accountId: 'wide-account',
      apiAddress: '0xwide',
      accountXpub: undefined,
      pub: undefined,
      dbAccount: undefined,
      isNftEnabled: true,
      isBackendIndexed: true,
      deriveType: undefined,
      deriveInfo: undefined,
      isTestnet: false,
    };
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [account],
    });
    const params: IFetchTokensParams = {
      networkId: network.networkId,
      accountNetworkId: account.networkId,
      accountAddress: account.apiAddress,
      accountId: account.accountId,
      protocol: ESwapTabSwitchType.SWAP,
      lpToken: false,
      currency: 'usd',
    };
    cacheScopedTokens(params, [token]);
    const refresh = deferred();
    const updated = { ...token, balanceParsed: '2' };
    mockLoadAllNetworks.mockImplementationOnce(async () => {
      await refresh.promise;
      cacheScopedTokens(params, [updated]);
    });
    const { result, unmount } = renderList();
    await waitFor(() => expect(result.current.currentTokens).toEqual([token]));
    expect(mockLoadAllNetworks).toHaveBeenCalledTimes(1);
    expect(mockFetchTokenList).not.toHaveBeenCalled();
    await act(async () => refresh.resolve());
    expect(result.current.currentTokens).toEqual([updated]);
    unmount();
  });

  it.each<{ holdings: ISwapToken[] }>([
    { holdings: [] },
    { holdings: [{ ...token, networkId: 'evm--56' }] },
  ])(
    'waits for the selected network when the all-network snapshot provides no rows ($holdings)',
    async ({ holdings }) => {
      cacheAllNetworks(holdings);
      const request = deferred();
      mockFetchTokenList.mockImplementation(async (params) => {
        await request.promise;
        cacheScopedTokens(params, [token]);
      });
      const { result, unmount } = renderList();
      await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
      expect(result.current.currentTokens).toEqual([]);
      expect(result.current.fetchLoading).toBe(true);

      await act(async () => {
        request.resolve();
      });
      expect(result.current.currentTokens).toEqual([token]);
      expect(result.current.fetchLoading).toBe(false);
      unmount();
    },
  );

  it('waits for recommendations when the all-network holdings snapshot is empty', async () => {
    cacheAllNetworks([]);
    const request = deferred();
    mockFetchTokenList.mockImplementation(async (params) => {
      await request.promise;
      cacheScopedTokens(params, [token]);
    });
    const { result, unmount } = renderList(getNetworkIdsMap().onekeyall);
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    await act(async () => {
      request.resolve();
    });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('does not reuse ordinary holdings to finish a new DeFi scope', async () => {
    cacheAllNetworks([token]);
    const request = deferred();
    mockFetchTokenList.mockImplementation(async (params) => {
      await request.promise;
      cacheScopedTokens(params, [token]);
    });
    const { result, rerender, unmount } = renderHook(
      ({ lpToken }) =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          getNetworkIdsMap().onekeyall,
          undefined,
          ESwapTabSwitchType.SWAP,
          lpToken,
        ),
      { initialProps: { lpToken: false } },
    );
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    expect(result.current.fetchLoading).toBe(false);
    expect(result.current.currentTokens).toEqual([token]);
    rerender({ lpToken: true });
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(2));
    expect(result.current.fetchLoading).toBe(true);
    expect(result.current.currentTokens).toEqual([]);
    await act(async () => {
      request.resolve();
    });
    expect(result.current.fetchLoading).toBe(false);
    expect(result.current.currentTokens).toEqual([token]);
    unmount();
  });

  it('keeps a successful scoped empty result authoritative during refresh', async () => {
    const request = deferred();
    mockFetchTokenList.mockImplementation(async () => request.promise);
    cacheScopedTokens(
      {
        protocol: ESwapTabSwitchType.SWAP,
        networkId: network.networkId,
        keywords: undefined,
        lpToken: false,
        currency: 'usd',
      },
      [],
    );
    cacheAllNetworks([token]);
    const { result, unmount } = renderList();
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(false);
    await act(async () => {
      request.resolve();
    });
    unmount();
  });

  it('keeps usable fallback rows visible throughout a failed refresh', async () => {
    const request = deferred();
    cacheAllNetworks([token]);
    mockFetchTokenList.mockImplementation(async () => request.promise);
    const { result, unmount } = renderList();
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    await act(async () => {
      request.resolve();
    });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('ends cold all-network loading after discovery fails and exposes successful recommendations', async () => {
    const request = deferred();
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: true,
      swapSupportAccounts: [],
    });
    mockFetchTokenList.mockImplementation(async (params) => {
      await request.promise;
      cacheScopedTokens(params, [token]);
    });
    const { result, unmount } = renderList(getNetworkIdsMap().onekeyall);
    await waitFor(() => expect(mockLoadAllNetworks).toHaveBeenCalled());
    expect(result.current.fetchLoading).toBe(true);
    await act(async () => {
      request.resolve();
    });
    expect(result.current.fetchLoading).toBe(false);
    expect(result.current.currentTokens).toEqual([token]);
    expect(Object.keys(mockAllNetworkLists)).toEqual([]);
    unmount();

    const retry = deferred();
    mockFetchTokenList.mockImplementation(async () => retry.promise);
    const reopened = renderList(getNetworkIdsMap().onekeyall);
    await waitFor(() => {
      expect(mockGetSupportAccounts).toHaveBeenCalledTimes(2);
      expect(mockFetchTokenList).toHaveBeenCalledTimes(2);
    });
    expect(reopened.result.current.fetchLoading).toBe(true);
    await act(async () => {
      retry.resolve();
    });
    await waitFor(() => {
      expect(reopened.result.current.fetchLoading).toBe(false);
    });
    reopened.unmount();
  });

  it('finishes without creating a fake snapshot when both cold requests fail', async () => {
    const request = deferred();
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: true,
      swapSupportAccounts: [],
    });
    mockFetchTokenList.mockImplementation(async () => request.promise);
    const { result, rerender, unmount } = renderList(
      getNetworkIdsMap().onekeyall,
    );
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
    await act(async () => {
      request.resolve();
    });
    expect(result.current.fetchLoading).toBe(false);
    expect(result.current.currentTokens).toEqual([]);
    expect(Object.keys(mockAllNetworkLists)).toEqual([]);

    mockFocused = false;
    rerender();
    const retry = deferred();
    mockFetchTokenList.mockImplementation(async () => retry.promise);
    mockFocused = true;
    rerender();
    expect(result.current.fetchLoading).toBe(true);
    await act(async () => {
      retry.resolve();
    });
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('still waits for complete network support metadata after a request settles', async () => {
    mockNetworks = [
      {
        networkId: network.networkId,
        name: network.name,
        symbol: network.symbol,
      },
    ];
    mockFetchTokenList.mockResolvedValue(undefined);
    const { result, rerender, unmount } = renderList(
      getNetworkIdsMap().onekeyall,
    );
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalled());
    expect(result.current.fetchLoading).toBe(true);
    expect(mockLoadAllNetworks).not.toHaveBeenCalled();
    mockNetworks = [network];
    rerender();
    await waitFor(() => expect(mockLoadAllNetworks).toHaveBeenCalled());
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    unmount();
  });

  it('does not restart the same request when cached account discovery returns equivalent objects', async () => {
    const firstOpen = renderList();
    await waitFor(() =>
      expect(firstOpen.result.current.fetchLoading).toBe(false),
    );
    firstOpen.unmount();

    mockFetchTokenList.mockClear();
    const discovery = deferred();
    const request = deferred();
    mockGetSupportAccounts.mockImplementation(async () => {
      await discovery.promise;
      return { supportAccountsFetchFailed: false, swapSupportAccounts: [] };
    });
    mockFetchTokenList.mockImplementation(async (params) => {
      await request.promise;
      cacheScopedTokens(params, [token]);
    });

    const { result, unmount } = renderList();
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    await act(async () => {
      discovery.resolve();
    });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    await act(async () => {
      request.resolve();
    });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('immediately reuses A after A → B → A while the B request is pending', async () => {
    const chainB = 'evm--42161';
    const requestB = deferred();
    const paramsA = {
      protocol: ESwapTabSwitchType.SWAP,
      networkId: network.networkId,
      lpToken: false,
      currency: 'usd',
    };
    cacheScopedTokens(paramsA, [token]);
    mockFetchTokenList.mockImplementation(async (params) => {
      if (params.networkId === chainB) {
        await requestB.promise;
      }
    });
    const { result, rerender, unmount } = renderHook(
      ({ networkId }) =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          networkId,
          undefined,
          ESwapTabSwitchType.SWAP,
          false,
        ),
      { initialProps: { networkId: network.networkId } },
    );
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    expect(result.current.currentTokens).toEqual([token]);

    mockTokenListRequests = {
      [buildSwapTokenListCacheKey({ ...paramsA, networkId: chainB })]: {
        identityVersion: getSwapTokenSelectorCacheEpoch().identity,
      },
    };
    rerender({ networkId: chainB });
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    rerender({ networkId: network.networkId });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);

    await act(async () => {
      requestB.resolve();
    });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('does not restart the committed request after a different chain render is suspended', async () => {
    const suspendedRender = deferred();
    const { result, rerender, unmount } = renderHook(
      ({ networkId, suspend }) => {
        const list = useSwapTokenList(
          ESwapDirectionType.FROM,
          networkId,
          undefined,
          ESwapTabSwitchType.SWAP,
          false,
        );
        if (suspend) {
          throw suspendedRender.promise;
        }
        return list;
      },
      {
        initialProps: { networkId: network.networkId, suspend: false },
        wrapper: ({ children }) => (
          <Suspense fallback={null}>{children}</Suspense>
        ),
      },
    );
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    act(() => {
      startTransition(() => {
        rerender({ networkId: 'evm--42161', suspend: true });
      });
    });
    rerender({ networkId: network.networkId, suspend: false });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('ignores another chain request when the current request has settled without data', async () => {
    mockTokenListRequests = {
      [buildSwapTokenListCacheKey({ networkId: 'evm--42161' })]: {
        identityVersion: getSwapTokenSelectorCacheEpoch().identity,
      },
    };
    const { result, unmount } = renderList();
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(result.current.currentTokens).toEqual([]);
    unmount();
  });

  it('refreshes once for a swap event while retaining the displayed snapshot', async () => {
    mockFetchTokenList.mockImplementation(async (params) => {
      cacheScopedTokens(params, [token]);
    });
    const { result, unmount } = renderList();
    await waitFor(() => expect(result.current.currentTokens).toEqual([token]));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    const refresh = deferred();
    mockFetchTokenList.mockImplementation(async () => refresh.promise);
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
        status: ESwapTxHistoryStatus.SUCCESS,
      });
    });
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(2));
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    await act(async () => {
      refresh.resolve();
    });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('does not reuse a cleared wallet address while account discovery is pending', async () => {
    const account: IAllNetworkAccountInfo = {
      networkId: network.networkId,
      accountId: 'cleared-account',
      apiAddress: '0x1234567890123456789012345678901234567890',
      accountXpub: undefined,
      pub: undefined,
      dbAccount: undefined,
      isNftEnabled: true,
      isBackendIndexed: true,
      deriveType: undefined,
      deriveInfo: undefined,
      isTestnet: false,
    };
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [account],
    });
    mockFetchTokenList.mockImplementation(async (params) => {
      cacheScopedTokens(params, [token]);
    });
    const { result, unmount } = renderList();
    await waitFor(() => expect(result.current.currentTokens).toEqual([token]));

    const discovery = deferred();
    mockGetSupportAccounts.mockImplementation(async () => {
      await discovery.promise;
      return { supportAccountsFetchFailed: false, swapSupportAccounts: [] };
    });
    act(() => {
      appEventBus.emit(EAppEventBusNames.WalletClear, undefined);
    });
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);

    await act(async () => {
      discovery.resolve();
    });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(2);
    expect(mockFetchTokenList.mock.calls[1][0].accountAddress).toBeUndefined();
    unmount();
  });

  it('keeps ordinary tokens when a prior DeFi request completes after switching back', async () => {
    const lpToken: ISwapToken = {
      ...token,
      contractAddress: '0xlptoken',
      symbol: 'LP',
    };
    const lpRequest = deferred();
    mockFetchTokenList.mockImplementation(async (params) => {
      if (params.lpToken) {
        await lpRequest.promise;
        cacheScopedTokens(params, [lpToken]);
      } else {
        cacheScopedTokens(params, [token]);
      }
    });
    const { result, rerender, unmount } = renderHook(
      ({ lpOnly }) =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          network.networkId,
          undefined,
          ESwapTabSwitchType.SWAP,
          lpOnly,
        ),
      { initialProps: { lpOnly: false } },
    );
    await waitFor(() => expect(result.current.currentTokens).toEqual([token]));
    rerender({ lpOnly: true });
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    rerender({ lpOnly: false });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    await act(async () => {
      lpRequest.resolve();
    });
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it.each([
    { query: 'TOKEN', firstTokens: [token] },
    {
      query: '0x1234567890123456789012345678901234567890',
      firstTokens: [token],
    },
    { query: 'missing', firstTokens: [] },
  ])(
    'requests a new $query search after clearing a completed result',
    async ({ query, firstTokens }) => {
      mockFetchTokenList.mockResolvedValue(firstTokens);
      const { result, rerender, unmount } = renderSearchList(query, 1);
      await waitFor(() => expect(result.current.fetchLoading).toBe(false));
      expect(getDisplayedTokens(result.current)).toEqual(firstTokens);
      expect(mockTokenCatch).toEqual({});

      rerender({ query: '', round: 2 });
      const nextSearch = deferred();
      const nextToken = { ...token, symbol: 'UPDATED' };
      mockFetchTokenList.mockImplementation(async () => {
        await nextSearch.promise;
        return [nextToken];
      });
      rerender({ query, round: 3 });
      expect(result.current.currentTokens).toEqual([]);
      expect(result.current.fetchLoading).toBe(true);
      expect(
        mockFetchTokenList.mock.calls.filter(
          ([params]) => params.keywords === query,
        ),
      ).toHaveLength(2);
      await act(async () => {
        nextSearch.resolve();
      });
      expect(getDisplayedTokens(result.current)).toEqual([nextToken]);
      expect(result.current.fetchLoading).toBe(false);
      unmount();
    },
  );

  it('refreshes completed contract searches on network changes even with the same HTTP identity', async () => {
    mockFetchTokenList.mockResolvedValue([]);
    const { result, rerender, unmount } = renderNetworkSearch(solanaContract);
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    const refresh = deferred();
    mockFetchTokenList.mockImplementationOnce(async () => {
      await refresh.promise;
      return [];
    });
    mockSelectedNetwork = solanaNetwork;
    rerender({ networkId: solanaNetwork.networkId, isPending: false });
    expect(result.current.fetchLoading).toBe(true);
    expect(result.current.currentTokens).toEqual([]);
    expect(mockFetchTokenList).toHaveBeenCalledTimes(2);
    await act(async () => refresh.resolve());
    expect(result.current.fetchLoading).toBe(false);

    mockSelectedNetwork = network;
    rerender({ networkId: network.networkId, isPending: false });
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(3);
    mockSelectedNetwork = allNetwork;
    rerender({ networkId: allNetwork.networkId, isPending: false });
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(4);
    expect(
      new Set(
        mockFetchTokenList.mock.calls.map(([params]) =>
          buildSwapTokenListCacheKey(params),
        ),
      ).size,
    ).toBe(1);
    mockSelectedNetwork = { ...allNetwork };
    rerender({ networkId: allNetwork.networkId, isPending: false });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(4);
    expect(mockLoadAllNetworks).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('resubscribes to the same pending search after switching networks and back', async () => {
    const request = deferred();
    const searchedToken = { ...token, contractAddress: solanaContract };
    mockFetchTokenList.mockImplementation(async () => {
      await request.promise;
      return [searchedToken];
    });
    const { result, rerender, unmount } = renderNetworkSearch(solanaContract);
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    mockSelectedNetwork = solanaNetwork;
    rerender({ networkId: solanaNetwork.networkId, isPending: false });
    mockSelectedNetwork = allNetwork;
    rerender({ networkId: allNetwork.networkId, isPending: false });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(3);
    expect(result.current.fetchLoading).toBe(true);
    expect(
      new Set(
        mockFetchTokenList.mock.calls.map(([params]) =>
          buildSwapTokenListCacheKey(params),
        ),
      ).size,
    ).toBe(1);
    await act(async () => request.resolve());
    expect(getDisplayedTokens(result.current)).toEqual([searchedToken]);
    expect(result.current.fetchLoading).toBe(false);
    expect(mockLoadAllNetworks).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('keeps text debounce pending across network changes before starting the search', async () => {
    mockFetchTokenList.mockResolvedValue([]);
    const { result, rerender, unmount } = renderNetworkSearch(
      solanaContract,
      true,
    );
    await waitFor(() =>
      expect(mockGetSupportAccounts).toHaveBeenCalledTimes(1),
    );
    mockSelectedNetwork = solanaNetwork;
    rerender({ networkId: solanaNetwork.networkId, isPending: true });
    expect(mockFetchTokenList).not.toHaveBeenCalled();
    rerender({ networkId: solanaNetwork.networkId, isPending: false });
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    expect(mockFetchTokenList.mock.calls[0][0]).toMatchObject({
      networkId: allNetwork.networkId,
      keywords: solanaContract,
    });
    unmount();
  });

  it('ignores a previous network response that finishes after the new symbol search', async () => {
    const previousRequest = deferred();
    const currentRequest = deferred();
    const currentToken = { ...token, networkId: solanaNetwork.networkId };
    mockFetchTokenList.mockImplementation(async (params) => {
      if (params.networkId === allNetwork.networkId) {
        await previousRequest.promise;
        return [token];
      }
      await currentRequest.promise;
      return [currentToken];
    });
    const { result, rerender, unmount } = renderNetworkSearch('TOKEN');
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    mockSelectedNetwork = solanaNetwork;
    rerender({ networkId: solanaNetwork.networkId, isPending: false });
    expect(result.current.fetchLoading).toBe(true);
    await act(async () => currentRequest.resolve());
    expect(getDisplayedTokens(result.current)).toEqual([currentToken]);
    await act(async () => previousRequest.resolve());
    expect(getDisplayedTokens(result.current)).toEqual([currentToken]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('does not read an old completed search snapshot or refetch on an equivalent render', async () => {
    cacheScopedTokens(
      {
        networkId: network.networkId,
        protocol: ESwapTabSwitchType.SWAP,
        keywords: 'TOKEN',
        onlySwapTokens: true,
        currency: 'usd',
        lpToken: false,
      },
      [token],
    );
    const request = deferred();
    const updatedToken = { ...token, balanceParsed: '2' };
    mockFetchTokenList.mockImplementation(async () => {
      await request.promise;
      return [updatedToken];
    });
    const { result, rerender, unmount } = renderSearchList('TOKEN', 1);
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    await act(async () => {
      request.resolve();
    });
    expect(getDisplayedTokens(result.current)).toEqual([updatedToken]);
    mockNetworks = [{ ...network }];
    rerender({ query: 'TOKEN', round: 1 });
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    expect(getDisplayedTokens(result.current)).toEqual([updatedToken]);
    unmount();
  });

  it('logs a finished search without the typed text', async () => {
    mockSelectedNetwork = network;
    mockFetchTokenList.mockResolvedValue([token]);
    const { result, unmount } = renderSearchList(
      'abandon ability able about above absent',
      1,
    );
    await waitFor(() =>
      expect(getDisplayedTokens(result.current)).toEqual([token]),
    );
    expect(mockLogTokenSelectorSearch).toHaveBeenCalledTimes(1);
    expect(mockLogTokenSelectorSearch).toHaveBeenCalledWith({
      resultCount: 1,
      networkId: network.networkId,
      networkName: network.name,
      network: network.name,
      direction: ESwapDirectionType.FROM,
      from: ESwapTabSwitchType.SWAP,
      tokenRole: 'from',
      tokenListType: 'swap',
    });
    unmount();
  });

  it('waits for the new search round to settle even when its debounced text matches the previous round', async () => {
    mockFetchTokenList.mockResolvedValue([token]);
    const { result, rerender, unmount } = renderHook(
      ({ pending, round }) =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          network.networkId,
          'TOKEN',
          ESwapTabSwitchType.SWAP,
          false,
          undefined,
          undefined,
          round,
          pending,
        ),
      { initialProps: { pending: true, round: 1 } },
    );
    await waitFor(() =>
      expect(mockGetSupportAccounts).toHaveBeenCalledTimes(1),
    );
    expect(mockFetchTokenList).not.toHaveBeenCalled();
    rerender({ pending: false, round: 1 });
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    rerender({ pending: true, round: 2 });
    expect(result.current.currentTokens).toEqual([]);
    expect(mockFetchTokenList).toHaveBeenCalledTimes(1);
    rerender({ pending: false, round: 2 });
    await waitFor(() => expect(result.current.fetchLoading).toBe(false));
    expect(mockFetchTokenList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('ignores a late response from another search round', async () => {
    const requestA = deferred();
    const requestB = deferred();
    const tokenA = { ...token, symbol: 'A' };
    const tokenB = { ...token, symbol: 'B' };
    mockFetchTokenList.mockImplementation(async (params) => {
      await (params.keywords === 'A' ? requestA.promise : requestB.promise);
      return params.keywords === 'A' ? [tokenA] : [tokenB];
    });
    const { result, rerender, unmount } = renderSearchList('A', 1);
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    rerender({ query: 'B', round: 2 });
    await act(async () => {
      requestB.resolve();
    });
    expect(getDisplayedTokens(result.current)).toEqual([tokenB]);
    await act(async () => {
      requestA.resolve();
    });
    expect(getDisplayedTokens(result.current)).toEqual([tokenB]);
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('publishes contract search results before a slower all-network refresh finishes', async () => {
    const balanceRefresh = deferred();
    const searchRequest = deferred();
    mockLoadAllNetworks.mockReturnValue(balanceRefresh.promise);
    mockFetchTokenList.mockImplementation(async () => {
      await searchRequest.promise;
      return [token];
    });
    const { result, unmount } = renderHook(() =>
      useSwapTokenList(
        ESwapDirectionType.FROM,
        getNetworkIdsMap().onekeyall,
        '0x1234567890123456789012345678901234567890',
        ESwapTabSwitchType.SWAP,
        false,
      ),
    );
    await waitFor(() => expect(mockLoadAllNetworks).toHaveBeenCalledTimes(1));
    await act(async () => {
      searchRequest.resolve();
    });
    expect(getDisplayedTokens(result.current)).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    await act(async () => {
      balanceRefresh.resolve();
    });
    unmount();
  });

  it('discards a pending search response after the wallet identity changes', async () => {
    const oldRequest = deferred();
    const newRequest = deferred();
    mockFetchTokenList
      .mockImplementationOnce(async () => {
        await oldRequest.promise;
        return [token];
      })
      .mockImplementation(async () => {
        await newRequest.promise;
        return [];
      });
    const { result, unmount } = renderSearchList('TOKEN', 1);
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(1));
    act(() => {
      appEventBus.emit(EAppEventBusNames.WalletClear, undefined);
    });
    await waitFor(() => expect(mockFetchTokenList).toHaveBeenCalledTimes(2));
    await act(async () => {
      oldRequest.resolve();
    });
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    await act(async () => {
      newRequest.resolve();
    });
    expect(result.current.fetchLoading).toBe(false);
    unmount();
  });

  it('preserves cached rows when network order and the selected chain derive resolve', async () => {
    const solana = {
      ...network,
      networkId: 'sol--101',
      name: 'Solana',
      symbol: 'SOL',
    };
    mockNetworks = [network, solana];
    cacheAllNetworks([token]);
    const { result, rerender, unmount } = renderList();
    await waitFor(() => expect(result.current.currentTokens).toEqual([token]));
    const discoveryCalls = mockGetSupportAccounts.mock.calls.length;
    const request = deferred();
    mockGetSupportAccounts.mockImplementation(async () => {
      await request.promise;
      return { supportAccountsFetchFailed: false, swapSupportAccounts: [] };
    });
    mockNetworks = [solana, network];
    mockDeriveType = 'default';
    rerender();
    expect(result.current.currentTokens).toEqual([token]);
    expect(result.current.fetchLoading).toBe(false);
    expect(mockGetSupportAccounts).toHaveBeenCalledTimes(discoveryCalls);
    expect(buildSwapNetworkReadyKey([network, solana])).toBe(
      buildSwapNetworkReadyKey([solana, network]),
    );

    mockFetchTokenList.mockImplementation(async (params) => {
      cacheScopedTokens(params, [token]);
    });

    act(() => {
      appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
        networkImpl: 'btc',
      });
    });
    expect(result.current.currentTokens).toEqual([]);
    expect(result.current.fetchLoading).toBe(true);
    expect(mockGetSupportAccounts).toHaveBeenCalledTimes(discoveryCalls + 1);
    await act(async () => {
      request.resolve();
    });
    expect(result.current.currentTokens).toEqual([token]);
    unmount();
  });
});

describe('useSwapTokenList search text that is 32-byte hex', () => {
  // secp256k1 private key 1: as text it has the form of an Aptos token contract.
  const contract = `0x${'0'.repeat(63)}1`;
  const mnemonic =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  const aptosNetwork: ISwapNetwork = {
    ...network,
    networkId: 'aptos--1',
    name: 'Aptos',
    symbol: 'APT',
    logoURI: 'aptos-logo',
  };
  const aptosToken: ISwapToken = {
    networkId: aptosNetwork.networkId,
    contractAddress: contract,
    decimals: 6,
    symbol: 'FA',
    price: '1',
  };

  function renderHexSearch(
    query: string,
    {
      networks = [allNetwork, network, aptosNetwork],
      from = ESwapTabSwitchType.SWAP,
      lpToken = false,
      disabledNetworkIds,
    }: {
      networks?: ISwapNetwork[];
      from?: ESwapTabSwitchType;
      lpToken?: boolean;
      disabledNetworkIds?: string[];
    } = {},
  ) {
    mockNetworks = networks;
    mockSelectedNetwork = network;
    return renderHook(() =>
      useSwapTokenList(
        ESwapDirectionType.FROM,
        network.networkId,
        query,
        from,
        lpToken,
        undefined,
        undefined,
        1,
        false,
        disabledNetworkIds,
      ),
    );
  }
  const searchedKeywords = () =>
    mockFetchTokenList.mock.calls.flatMap(([params]) =>
      params.keywords ? [params.keywords] : [],
    );
  async function settle() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    platformEnv.isExtension = false;
    mockGtMd = true;
    appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
      networkImpl: 'evm',
    });
    jest.clearAllMocks();
    mockDeriveType = undefined;
    mockFocused = true;
    mockTokenCatch = {};
    mockAllNetworkLists = {};
    mockAllNetworkStatus = {};
    mockTokenListRequests = {};
    mockFetchTokenList.mockReset().mockResolvedValue(undefined);
    mockLookUpByContract.mockReset().mockResolvedValue([]);
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [],
    });
    mockLoadAllNetworks.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    mockNetworks = [network];
    mockSelectedNetwork = undefined;
    platformEnv.isDesktop = originalDesktop;
    platformEnv.isWeb = originalWeb;
    platformEnv.isExtension = originalExtension;
  });

  it('shows a held token with that contract, and sends nothing', async () => {
    const held = {
      ...aptosToken,
      contractAddress: `0x${'ab'.repeat(32)}`,
      balanceParsed: '3',
    };
    cacheAllNetworks([held]);
    const { result, unmount } = renderHexSearch(`0x${'AB'.repeat(32)}`);
    await settle();

    expect(getDisplayedTokens(result.current)).toEqual([held]);
    expect(result.current.contractLookup.suggestions).toEqual([]);
    expect(result.current.searchNetworkId).toBe(allNetwork.networkId);
    expect(searchedKeywords()).toEqual([]);
    expect(mockLookUpByContract).not.toHaveBeenCalled();
    expect(mockLogTokenSelectorSearch).not.toHaveBeenCalled();
    unmount();
  });

  it('hides the match of a contract while the next search text settles', async () => {
    const held = {
      ...aptosToken,
      contractAddress: `0x${'ab'.repeat(32)}`,
      balanceParsed: '3',
    };
    cacheAllNetworks([held]);
    mockNetworks = [allNetwork, network, aptosNetwork];
    mockSelectedNetwork = network;
    // The selector passes the settled text: while other text settles, the
    // contract is still the requested one, with a new round pending.
    const { result, rerender, unmount } = renderHook(
      ({ round, pending }: { round: number; pending: boolean }) =>
        useSwapTokenList(
          ESwapDirectionType.FROM,
          network.networkId,
          held.contractAddress,
          ESwapTabSwitchType.SWAP,
          false,
          undefined,
          undefined,
          round,
          pending,
        ),
      { initialProps: { round: 1, pending: false } },
    );
    await settle();
    expect(getDisplayedTokens(result.current)).toEqual([held]);

    rerender({ round: 2, pending: true });
    await settle();
    expect(getDisplayedTokens(result.current)).toEqual([]);
    unmount();
  });

  it('shows a token of the list on screen with that contract', async () => {
    mockNetworks = [allNetwork, network, aptosNetwork];
    cacheScopedTokens(
      {
        networkId: network.networkId,
        protocol: ESwapTabSwitchType.SWAP,
        currency: 'usd',
        lpToken: false,
      },
      [token, { ...aptosToken, networkId: network.networkId }],
    );
    const { result, unmount } = renderHexSearch(contract);
    await settle();

    expect(getDisplayedTokens(result.current)).toEqual([
      { ...aptosToken, networkId: network.networkId },
    ]);
    expect(searchedKeywords()).toEqual([]);
    expect(mockLookUpByContract).not.toHaveBeenCalled();
    unmount();
  });

  it('shows a popular token with that contract', async () => {
    const popular = swapPopularTokens[aptosNetwork.networkId].find(
      (item) => !item.isNative && /^0x[0-9a-f]{64}$/.test(item.contractAddress),
    );
    expect(popular).toBeDefined();
    const { result, unmount } = renderHexSearch(popular?.contractAddress ?? '');
    await settle();

    expect(getDisplayedTokens(result.current)).toEqual([popular]);
    expect(searchedKeywords()).toEqual([]);
    expect(mockLookUpByContract).not.toHaveBeenCalled();
    unmount();
  });

  const aptosSuggestion = {
    networkId: aptosNetwork.networkId,
    name: aptosNetwork.name,
    logoURI: aptosNetwork.logoURI,
    isLookingUp: false,
  };

  describe('with the DeFi tokens switch on', () => {
    it('shows no popular token and suggests no lookup', async () => {
      const popular = swapPopularTokens[aptosNetwork.networkId].find(
        (item) =>
          !item.isNative && /^0x[0-9a-f]{64}$/.test(item.contractAddress),
      );
      const { result, unmount } = renderHexSearch(
        popular?.contractAddress ?? '',
        { lpToken: true },
      );
      await settle();

      expect(getDisplayedTokens(result.current)).toEqual([]);
      expect(result.current.contractLookup.suggestions).toEqual([]);
      expect(result.current.fetchLoading).toBe(false);
      expect(searchedKeywords()).toEqual([]);
      expect(mockLookUpByContract).not.toHaveBeenCalled();
      unmount();
    });

    it('suggests no lookup for an unknown contract', async () => {
      const { result, unmount } = renderHexSearch(contract, { lpToken: true });
      await settle();

      expect(getDisplayedTokens(result.current)).toEqual([]);
      expect(result.current.contractLookup.suggestions).toEqual([]);
      await act(async () => {
        await result.current.contractLookup.lookUp(aptosNetwork.networkId);
      });
      expect(searchedKeywords()).toEqual([]);
      expect(mockLookUpByContract).not.toHaveBeenCalled();
      unmount();
    });

    it('shows a DeFi token the wallet holds with that contract', async () => {
      const deFiNetwork: ISwapNetwork = {
        ...aptosNetwork,
        backendIndex: true,
        isDeFiEnabled: true,
      };
      const heldDeFi = { ...aptosToken, symbol: 'LP', balanceParsed: '3' };
      cacheAllNetworks([heldDeFi], ESwapTabSwitchType.SWAP, true);
      const { result, unmount } = renderHexSearch(contract, {
        networks: [allNetwork, network, deFiNetwork],
        lpToken: true,
      });
      await settle();

      expect(getDisplayedTokens(result.current)).toEqual([heldDeFi]);
      expect(result.current.contractLookup.suggestions).toEqual([]);
      expect(searchedKeywords()).toEqual([]);
      expect(mockLookUpByContract).not.toHaveBeenCalled();
      unmount();
    });
  });

  it('suggests the lookup for an unknown contract and sends it only when asked', async () => {
    mockGetSupportAccounts.mockResolvedValue({
      supportAccountsFetchFailed: false,
      swapSupportAccounts: [
        {
          networkId: aptosNetwork.networkId,
          apiAddress: 'aptos-account-address',
          accountId: 'aptos-account-id',
        } as IAllNetworkAccountInfo,
      ],
    });
    let answerLookup: (tokens: ISwapToken[]) => void = () => undefined;
    mockLookUpByContract.mockReturnValue(
      new Promise<ISwapToken[]>((resolve) => {
        answerLookup = resolve;
      }),
    );
    const { result, unmount } = renderHexSearch(` ${contract} `);
    await settle();

    expect(getDisplayedTokens(result.current)).toEqual([]);
    expect(result.current.fetchLoading).toBe(false);
    expect(result.current.contractLookup.suggestions).toEqual([
      aptosSuggestion,
    ]);
    expect(searchedKeywords()).toEqual([]);
    expect(mockLookUpByContract).not.toHaveBeenCalled();

    let asked: Promise<void> | undefined;
    act(() => {
      asked = result.current.contractLookup.lookUp(aptosNetwork.networkId);
    });
    expect(mockLookUpByContract).toHaveBeenCalledTimes(1);
    expect(mockLookUpByContract).toHaveBeenCalledWith({
      contractAddress: contract,
      network: {
        networkId: aptosNetwork.networkId,
        accountAddress: 'aptos-account-address',
        accountId: 'aptos-account-id',
      },
      protocol: ESwapTabSwitchType.SWAP,
      currency: 'usd',
    });
    expect(result.current.contractLookup.suggestions).toEqual([
      { ...aptosSuggestion, isLookingUp: true },
    ]);

    await act(async () => {
      answerLookup([aptosToken]);
      await asked;
    });
    expect(getDisplayedTokens(result.current)).toEqual([
      { ...aptosToken, networkLogoURI: 'aptos-logo' },
    ]);
    expect(result.current.contractLookup.suggestions).toEqual([]);
    expect(searchedKeywords()).toEqual([]);
    expect(mockLogTokenSelectorSearch).not.toHaveBeenCalled();
    unmount();
  });

  it('matches and suggests only on networks this side can choose', async () => {
    const starknetNetwork: ISwapNetwork = {
      ...network,
      networkId: 'starknet--mainnet',
      name: 'Starknet',
      symbol: 'STRK',
      logoURI: 'starknet-logo',
    };
    // Held on a network the selector shows but disables, as the To side does
    // for a bridge-only source network.
    cacheAllNetworks([{ ...aptosToken, balanceParsed: '3' }]);
    const { result, unmount } = renderHexSearch(contract, {
      networks: [allNetwork, network, aptosNetwork, starknetNetwork],
      disabledNetworkIds: [aptosNetwork.networkId],
    });
    await settle();

    expect(getDisplayedTokens(result.current)).toEqual([]);
    expect(result.current.contractLookup.suggestions).toEqual([
      {
        networkId: starknetNetwork.networkId,
        name: starknetNetwork.name,
        logoURI: starknetNetwork.logoURI,
        isLookingUp: false,
      },
    ]);
    expect(searchedKeywords()).toEqual([]);
    expect(mockLookUpByContract).not.toHaveBeenCalled();
    unmount();
  });

  it('asks only the network of the row, and keeps the other rows', async () => {
    const starknetNetwork: ISwapNetwork = {
      ...network,
      networkId: 'starknet--mainnet',
      name: 'Starknet',
      symbol: 'STRK',
      logoURI: 'starknet-logo',
    };
    const starknetSuggestion = {
      networkId: starknetNetwork.networkId,
      name: starknetNetwork.name,
      logoURI: starknetNetwork.logoURI,
      isLookingUp: false,
    };
    const { result, unmount } = renderHexSearch(contract, {
      networks: [allNetwork, network, aptosNetwork, starknetNetwork],
    });
    await settle();
    expect(result.current.contractLookup.suggestions).toEqual([
      aptosSuggestion,
      starknetSuggestion,
    ]);

    await act(async () => {
      await result.current.contractLookup.lookUp(aptosNetwork.networkId);
    });
    expect(mockLookUpByContract).toHaveBeenCalledTimes(1);
    expect(mockLookUpByContract).toHaveBeenCalledWith(
      expect.objectContaining({
        network: expect.objectContaining({ networkId: 'aptos--1' }),
      }),
    );
    // Nothing on Aptos: its row goes, the other stays.
    expect(getDisplayedTokens(result.current)).toEqual([]);
    expect(result.current.contractLookup.suggestions).toEqual([
      starknetSuggestion,
    ]);

    const onStarknet = { ...aptosToken, networkId: starknetNetwork.networkId };
    mockLookUpByContract.mockResolvedValue([onStarknet]);
    await act(async () => {
      await result.current.contractLookup.lookUp(starknetNetwork.networkId);
    });
    expect(getDisplayedTokens(result.current)).toEqual([
      { ...onStarknet, networkLogoURI: 'starknet-logo' },
    ]);
    expect(result.current.contractLookup.suggestions).toEqual([]);
    unmount();
  });

  it('shows the ordinary empty result after a lookup that found nothing', async () => {
    const { result, unmount } = renderHexSearch(contract);
    await settle();
    await act(async () => {
      await result.current.contractLookup.lookUp(aptosNetwork.networkId);
    });

    expect(getDisplayedTokens(result.current)).toEqual([]);
    expect(result.current.contractLookup.suggestions).toEqual([]);
    unmount();
  });

  it('suggests the lookup again after it failed', async () => {
    mockLookUpByContract.mockRejectedValue(new OneKeyLocalError('offline'));
    const { result, unmount } = renderHexSearch(contract);
    await settle();
    await act(async () => {
      await result.current.contractLookup.lookUp(aptosNetwork.networkId);
    });

    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockToastError.mock.calls)).not.toContain(
      contract.slice(2),
    );
    expect(result.current.contractLookup.suggestions).toEqual([
      aptosSuggestion,
    ]);
    unmount();
  });

  it('suggests nothing where the text is no contract', async () => {
    const { result, unmount } = renderHexSearch(contract, {
      networks: [allNetwork, network, solanaNetwork],
    });
    await settle();

    expect(getDisplayedTokens(result.current)).toEqual([]);
    expect(result.current.contractLookup.suggestions).toEqual([]);
    await act(async () => {
      await result.current.contractLookup.lookUp(network.networkId);
    });
    expect(mockLookUpByContract).not.toHaveBeenCalled();
    expect(searchedKeywords()).toEqual([]);
    unmount();
  });

  it.each([
    ['recovery phrase', mnemonic],
    ['AIP-80 private key', `ed25519-priv-${contract}`],
    ['WIF private key', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['128 hex private key', `${'0'.repeat(127)}1`],
    ['Cardano extended private key', `xprv1${'q'.repeat(160)}`],
    ['key in quotes', `"${contract}"`],
    ['key after a label', `PRIVATE_KEY=${contract}`],
  ])('never suggests the lookup for a %s', async (_, query) => {
    const { result, unmount } = renderHexSearch(query);
    await settle();

    expect(result.current.contractLookup.contractAddress).toBeUndefined();
    expect(result.current.contractLookup.suggestions).toEqual([]);
    await act(async () => {
      await result.current.contractLookup.lookUp(aptosNetwork.networkId);
    });
    expect(mockLookUpByContract).not.toHaveBeenCalled();
    unmount();
  });

  it('takes an upper-case 0X prefix as the same contract', async () => {
    const { result, unmount } = renderHexSearch(`0X${contract.slice(2)}`);
    await settle();

    expect(result.current.contractLookup.contractAddress).toBe(contract);
    expect(result.current.contractLookup.suggestions).toEqual([
      aptosSuggestion,
    ]);
    expect(searchedKeywords()).toEqual([]);
    unmount();
  });

  it('leaves the Stock selector as it is', async () => {
    const { result, unmount } = renderHexSearch(contract, {
      from: ESwapTabSwitchType.STOCK,
    });
    await settle();

    expect(result.current.contractLookup.contractAddress).toBeUndefined();
    expect(result.current.contractLookup.suggestions).toEqual([]);
    unmount();
  });
});

describe('useSwapTokenSearchKeyword rounds', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps a full 500ms debounce after clearing and retyping the same keyword', async () => {
    const { result, unmount } = renderHook(() => useSwapTokenSearchKeyword());
    act(() => result.current.setSearchKeyword('TOKEN'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(result.current.requestedSearchKeyword).toBe('TOKEN');
    expect(result.current.isSearchKeywordSettling).toBe(false);
    const firstRound = result.current.searchRound;

    act(() => result.current.setSearchKeyword(''));
    expect(result.current.requestedSearchKeyword).toBe('');
    expect(result.current.isSearchKeywordSettling).toBe(false);
    act(() => result.current.setSearchKeyword('TOKEN'));
    expect(result.current.searchRound).toBeGreaterThan(firstRound);
    expect(result.current.isSearchKeywordSettling).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(499);
    });
    expect(result.current.isSearchKeywordSettling).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.requestedSearchKeyword).toBe('TOKEN');
    expect(result.current.isSearchKeywordSettling).toBe(false);
    unmount();
  });

  it('does not start another round for an equivalent trimmed value or rerender', async () => {
    const { result, rerender, unmount } = renderHook(() =>
      useSwapTokenSearchKeyword(),
    );
    act(() => result.current.setSearchKeyword('TOKEN'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    const round = result.current.searchRound;
    act(() => result.current.setSearchKeyword(' TOKEN '));
    rerender();
    expect(result.current.searchRound).toBe(round);
    expect(result.current.isSearchKeywordSettling).toBe(false);
    unmount();
  });
});
