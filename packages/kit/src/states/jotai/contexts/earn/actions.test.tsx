/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  useDesktopStableAssetList,
  useEarnPageAvailableAssets,
} from '@onekeyhq/kit/src/views/Earn/components/desktopHome/useEarnPageAvailableAssets';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';
import type { IEarnPermitCache } from '@onekeyhq/shared/types/earn';
import type {
  IAvailableAsset,
  IRecommendAsset,
} from '@onekeyhq/shared/types/staking';

import { useEarnActions } from './actions';
import {
  ProviderJotaiContextEarn,
  basicEarnAtom,
  earnPermitCacheAtom,
  earnStorageReadyAtom,
  useEarnAssetRequestsAtom,
  useEarnAtom,
} from './atoms';

type IGetEarnData = () => Promise<Record<string, never>>;
type ISetRawData = (payload: Record<string, unknown>) => void;

const mockGetEarnData: jest.MockedFunction<IGetEarnData> = jest.fn(
  async () => ({}),
);
const mockReadCategory = jest.fn<
  Promise<IAvailableAsset[]>,
  [{ type: EAvailableAssetsTypeEnum }]
>();
const mockSetRawData: jest.MockedFunction<ISetRawData> = jest.fn();

const mockGetEarnCatalog = jest.fn<void, []>();

jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<typeof import('@onekeyhq/components')>(
    '@onekeyhq/components',
  ),
  useDeferredPromise: jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnCatalog: () => mockGetEarnCatalog(),
      getAvailableAssets: (args: { type: EAvailableAssetsTypeEnum }) =>
        mockReadCategory(args),
    },
    simpleDb: {
      earn: {
        getEarnData: () => mockGetEarnData(),
        setRawData: (payload: Record<string, unknown>) =>
          mockSetRawData(payload),
      },
    },
  },
}));

function createWrapper(permitCache?: IEarnPermitCache) {
  const store = createStore();
  store.set(earnStorageReadyAtom(), true);
  if (permitCache) {
    store.set(earnPermitCacheAtom(), {
      [earnUtils.getEarnPermitCacheKey(permitCache)]: permitCache,
    });
  }
  store.set(basicEarnAtom(), {
    earnAccount: {},
    availableAssetsByType: {},
    recommendedTokens: [],
    refreshTrigger: 0,
  });

  return function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextEarn store={store}>
        {children}
      </ProviderJotaiContextEarn>
    );
  };
}

describe('useEarnActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNative = false;
  });

  it('shares a failed stable classification across consumers and recovers both with one retry', async () => {
    const wrapper = createWrapper();
    mockReadCategory.mockRejectedValueOnce(
      new Error('stable category unavailable'),
    );
    const earn = renderHook(useDesktopStableAssetList, { wrapper });
    const loans = renderHook(useDesktopStableAssetList, { wrapper });
    await act(async () => {});
    expect(mockReadCategory).toHaveBeenCalledTimes(1);
    expect(earn.result.current.hasStableListError).toBe(true);
    expect(loans.result.current.assets).toBeUndefined();
    mockReadCategory.mockResolvedValueOnce([]);
    await act(async () => {
      await Promise.all([
        earn.result.current.retryStableList(),
        loans.result.current.retryStableList(),
      ]);
    });
    expect(mockReadCategory).toHaveBeenCalledTimes(2);
    expect(earn.result.current.hasStableListError).toBe(false);
    expect(loans.result.current.assets).toEqual([]);
  });

  it('retains successful assets on refresh failure, and distinguishes a first failure from confirmed empty', async () => {
    const { result } = renderHook(
      () => ({
        read: useEarnActions().current.readDesktopAssetCategory,
        data: useEarnAtom()[0].availableAssetsByType,
        requests: useEarnAssetRequestsAtom()[0],
      }),
      { wrapper: createWrapper() },
    );
    await act(async () => {
      await Promise.resolve();
    });
    const type = EAvailableAssetsTypeEnum.SimpleEarn;
    const asset: IAvailableAsset = {
      name: 'USD Coin',
      symbol: 'USDC',
      logoURI: '',
      apr: '2',
      aprWithoutFee: '2',
      tags: [],
      rewardUnit: 'APY',
      protocols: [],
    };
    mockReadCategory.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.read(type, 'initial');
    });
    expect(result.current.data?.[type]).toBeUndefined();
    expect(result.current.requests[type]?.failed).toBe(true);
    mockReadCategory.mockResolvedValueOnce([asset]);
    await act(async () => {
      await Promise.all([
        result.current.read(type, 'retry'),
        result.current.read(type, 'retry'),
      ]);
    });
    const original = result.current.data?.[type];
    expect(original).toEqual([asset]);
    expect(mockReadCategory).toHaveBeenCalledTimes(2);
    let rejectRefresh: ((error: Error) => void) | undefined;
    mockReadCategory.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRefresh = reject;
        }),
    );
    let refresh: Promise<void> | undefined;
    await act(async () => {
      refresh = result.current.read(type, 'refresh');
      await Promise.resolve();
    });
    expect(result.current.data?.[type]).toBe(original);
    expect(result.current.requests[type]?.pending).toBeDefined();
    await act(async () => {
      rejectRefresh?.(new Error('offline'));
      await refresh;
    });
    expect(result.current.data?.[type]).toBe(original);
    expect(result.current.requests[type]?.failed).toBe(true);
    mockReadCategory.mockResolvedValueOnce([]);
    await act(async () => {
      await result.current.read(type, 'retry');
    });
    expect(result.current.data?.[type]).toEqual([]);
    expect(result.current.requests[type]?.failed).toBe(false);
    await act(async () => {
      await result.current.read(type, 'initial');
      await result.current.read(type, 'retry');
      await result.current.read(EAvailableAssetsTypeEnum.FixedRate, 'retry');
    });
    expect(mockReadCategory).toHaveBeenCalledTimes(4);
    expect(
      mockSetRawData.mock.calls.every(
        ([payload]) => !('pending' in payload) && !('failed' in payload),
      ),
    ).toBe(true);
  });

  it('keeps the desktop category ready while the same catalog refreshes', async () => {
    mockReadCategory.mockResolvedValue([]);
    const type = EAvailableAssetsTypeEnum.SimpleEarn;
    const { result, unmount } = renderHook(
      () => {
        const catalog = useEarnPageAvailableAssets();
        const { readDesktopAssetCategory } = useEarnActions().current;
        return { catalog, readDesktopAssetCategory };
      },
      { wrapper: createWrapper() },
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.catalog.isAssetsLoading).toBe(false);
    expect(mockReadCategory).toHaveBeenCalledTimes(3);
    let resolveRefresh: ((assets: IAvailableAsset[]) => void) | undefined;
    mockReadCategory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = result.current.readDesktopAssetCategory(type, 'refresh');
      await Promise.resolve();
    });
    expect(result.current.catalog.trendingLoading).toBe(false);
    expect(result.current.catalog.isAssetsLoading).toBe(false);
    await act(async () => {
      resolveRefresh?.([]);
      await pending;
    });
    expect(mockGetEarnCatalog).not.toHaveBeenCalled();
    unmount();
  });

  it('keeps a slow fixed-income category independent from failed trending assets and retries only the failed category', async () => {
    let finishFixed: ((assets: IAvailableAsset[]) => void) | undefined;
    let finishRetry: ((assets: IAvailableAsset[]) => void) | undefined;
    mockReadCategory.mockImplementation(({ type }) => {
      if (type === EAvailableAssetsTypeEnum.FixedRate) {
        return new Promise((resolve) => {
          finishFixed = resolve;
        });
      }
      if (type === EAvailableAssetsTypeEnum.SimpleEarn) {
        return Promise.reject(new Error('offline'));
      }
      return Promise.resolve([]);
    });
    const { result, unmount } = renderHook(() => useEarnPageAvailableAssets(), {
      wrapper: createWrapper(),
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.tableStates).toEqual({
      all: 'loading',
      trending: 'unavailable',
      fixedIncome: 'loading',
    });
    await act(async () => {
      finishFixed?.([]);
      await Promise.resolve();
    });
    expect(result.current.tableStates).toEqual({
      all: 'unavailable',
      trending: 'unavailable',
      fixedIncome: 'ready',
    });
    expect(result.current.isRetryingAssets).toBe(false);
    mockReadCategory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRetry = resolve;
        }),
    );
    let retry: Promise<void> | undefined;
    await act(async () => {
      retry = result.current.retryAssets();
      await Promise.resolve();
    });
    expect(result.current.isRetryingAssets).toBe(true);
    expect(result.current.tableStates.fixedIncome).toBe('ready');
    expect(mockReadCategory).toHaveBeenCalledTimes(4);
    expect(mockReadCategory).toHaveBeenLastCalledWith({
      type: EAvailableAssetsTypeEnum.SimpleEarn,
    });
    await act(async () => {
      finishRetry?.([]);
      await retry;
    });
    expect(result.current.tableStates).toEqual({
      all: 'ready',
      trending: 'ready',
      fixedIncome: 'ready',
    });
    expect(result.current.isRetryingAssets).toBe(false);
    expect(mockGetEarnCatalog).not.toHaveBeenCalled();
    unmount();
  });

  it('reads the catalog on native as elsewhere: a failed category waits for its retry', async () => {
    platformEnv.isNative = true;
    mockReadCategory.mockImplementation(({ type }) =>
      type === EAvailableAssetsTypeEnum.SimpleEarn
        ? Promise.reject(new Error('offline'))
        : Promise.resolve([]),
    );
    const { result, unmount } = renderHook(() => useEarnPageAvailableAssets(), {
      wrapper: createWrapper(),
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockReadCategory).toHaveBeenCalledTimes(3);
    expect(result.current.tableStates).toEqual({
      all: 'unavailable',
      trending: 'unavailable',
      fixedIncome: 'ready',
    });
    expect(result.current.hasAssetError).toBe(true);
    expect(result.current.hasMissingAssetError).toBe(true);
    expect(mockGetEarnCatalog).not.toHaveBeenCalled();
    unmount();
  });

  it('increments the available-assets refresh trigger when triggerRefresh runs', async () => {
    const { result } = renderHook(
      () => {
        const actions = useEarnActions().current;
        const [earnState] = useEarnAtom();

        return {
          actions,
          earnState,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.actions.triggerRefresh();
    });

    expect(result.current.earnState.refreshTrigger).toBe(1);
    expect(mockSetRawData).toHaveBeenCalledWith(
      expect.objectContaining({
        refreshTrigger: 1,
      }),
    );
  });

  it('writes recommendation tokens and their account scope together', async () => {
    const tokens: IRecommendAsset[] = [
      {
        name: 'Ether',
        symbol: 'ETH',
        logoURI: '',
        protocols: [{ networkId: 'evm--1', provider: 'native' }],
        aprWithoutFee: '1',
        aprInfo: {},
        bgColor: '$bg',
        available: { text: '10', color: '$text' },
        isRecommended: true,
        isPinedRecommend: false,
        badges: [],
      },
    ];
    const { result } = renderHook(
      () => {
        const actions = useEarnActions().current;
        const [earnState] = useEarnAtom();
        return { actions, earnState };
      },
      { wrapper: createWrapper() },
    );
    await act(async () => {
      await Promise.resolve();
    });

    act(() =>
      result.current.actions.updateRecommendedTokens(tokens, 'scope-a'),
    );

    expect(result.current.earnState.recommendedTokens).toEqual(tokens);
    expect(result.current.earnState.recommendedTokensScope).toBe('scope-a');
    expect(mockSetRawData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        recommendedTokens: tokens,
        recommendedTokensScope: 'scope-a',
      }),
    );
  });

  it('does not reuse EtherFi permits across deposit attempts', () => {
    const { result } = renderHook(() => useEarnActions().current, {
      wrapper: createWrapper(),
    });
    const key = {
      accountId: 'account',
      networkId: 'evm--1',
      providerName: 'EtherFi',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xtoken',
      amount: '1',
    };
    act(() => {
      result.current.updatePermitCache({
        ...key,
        signature: 'signature',
        expiredAt: Date.now() + 60_000,
      });
    });
    expect(result.current.getPermitCache(key)).toBeNull();
  });

  it('ignores an EtherFi permit already present in the cache', () => {
    const permit = {
      accountId: 'account',
      networkId: 'evm--1',
      providerName: 'etherfi',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xtoken',
      amount: '1',
      signature: 'stale-signature',
      expiredAt: Date.now() + 60_000,
    };
    const { result } = renderHook(() => useEarnActions().current, {
      wrapper: createWrapper(permit),
    });
    expect(result.current.getPermitCache(permit)).toBeNull();
  });

  it('keeps caching permits for providers using the existing flow', () => {
    const { result } = renderHook(() => useEarnActions().current, {
      wrapper: createWrapper(),
    });
    const key = {
      accountId: 'account',
      networkId: 'evm--1',
      providerName: 'Morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xtoken',
      amount: '1',
    };
    act(() => {
      result.current.updatePermitCache({
        ...key,
        signature: 'signature',
        expiredAt: Date.now() + 60_000,
      });
    });
    expect(result.current.getPermitCache(key)?.signature).toBe('signature');
  });

  it('removes only the matching old Permit and keeps a newer same-key signature', () => {
    const { result } = renderHook(() => useEarnActions().current, {
      wrapper: createWrapper(),
    });
    const key = {
      accountId: 'account',
      networkId: 'evm--1',
      providerName: 'Morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xtoken',
      amount: '1',
    };
    const old = {
      ...key,
      accountAddress: '0xowner',
      signature: 'old',
      expiredAt: Date.now() + 60_000,
    };
    act(() => result.current.updatePermitCache(old));
    act(() =>
      result.current.removePermitCache({
        ...key,
        expectedSignature: 'old',
        expectedAccountAddress: '0xowner',
      }),
    );
    expect(result.current.getPermitCache(key)).toBeNull();
    act(() => result.current.updatePermitCache({ ...old, signature: 'new' }));
    act(() =>
      result.current.removePermitCache({
        ...key,
        expectedSignature: 'new',
        expectedAccountAddress: '0xother',
      }),
    );
    expect(result.current.getPermitCache(key)?.signature).toBe('new');
    act(() =>
      result.current.removePermitCache({
        ...key,
        expectedSignature: 'old',
        expectedAccountAddress: '0xowner',
      }),
    );
    expect(result.current.getPermitCache(key)?.signature).toBe('new');
    act(() => result.current.removePermitCache(key));
    expect(result.current.getPermitCache(key)).toBeNull();
  });

  it('keeps the stored asset list when a refetch answers with an equal one', async () => {
    const { result } = renderHook(
      () => {
        const actions = useEarnActions().current;
        const [earnState] = useEarnAtom();

        return {
          actions,
          earnState,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    await act(async () => {
      await Promise.resolve();
    });

    const assets: IAvailableAsset[] = [
      {
        name: 'USD Coin',
        symbol: 'USDC',
        logoURI: '',
        apr: '2',
        aprWithoutFee: '2',
        tags: [],
        rewardUnit: 'APY',
        protocols: [],
      },
    ];
    act(() => {
      result.current.actions.updateAvailableAssetsByType(
        EAvailableAssetsTypeEnum.SimpleEarn,
        assets,
      );
    });
    const stored = result.current.earnState.availableAssetsByType;
    expect(mockSetRawData).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.actions.updateAvailableAssetsByType(
        EAvailableAssetsTypeEnum.SimpleEarn,
        structuredClone(assets),
      );
    });
    expect(result.current.earnState.availableAssetsByType).toBe(stored);
    expect(mockSetRawData).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.actions.updateAvailableAssetsByType(
        EAvailableAssetsTypeEnum.SimpleEarn,
        [...assets, ...assets],
      );
    });
    expect(
      result.current.earnState.availableAssetsByType?.[
        EAvailableAssetsTypeEnum.SimpleEarn
      ],
    ).toHaveLength(2);
    expect(mockSetRawData).toHaveBeenCalledTimes(2);
  });
});
