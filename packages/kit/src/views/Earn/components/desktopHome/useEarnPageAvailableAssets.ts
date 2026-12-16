import { useCallback, useEffect, useMemo } from 'react';

import {
  useEarnActions,
  useEarnAssetRequestsAtom,
  useEarnAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';

import { mergeSimpleEarnWithStakingAssets } from '../../utils/availableAssetsUtils';

import { useContentStable } from './useContentStable';
import { useDesktopCatalog } from './useDesktopCatalog';

type IEarnCatalogState = 'loading' | 'unavailable' | 'ready';
export type IEarnTableCatalogStates = Record<
  'all' | 'fixedIncome' | 'trending',
  IEarnCatalogState
>;
function getCatalogState(
  isWaiting: boolean,
  isMissing: boolean,
): IEarnCatalogState {
  if (isWaiting) return 'loading';
  return isMissing ? 'unavailable' : 'ready';
}

const EMPTY_ASSETS: IEarnAvailableAsset[] = [];
const EMPTY_ASSETS_BY_TYPE: Partial<
  Record<EAvailableAssetsTypeEnum, IEarnAvailableAsset[]>
> = {};
const LIST_TYPES = [
  EAvailableAssetsTypeEnum.SimpleEarn,
  EAvailableAssetsTypeEnum.FixedRate,
  EAvailableAssetsTypeEnum.Staking,
] as const;

const STABLE_TYPE = EAvailableAssetsTypeEnum.StableCoins;

export function useDesktopStableAssetList({ enabled = true } = {}) {
  const actions = useEarnActions();
  const [{ availableAssetsByType, isMounted }] = useEarnAtom();
  const [requests] = useEarnAssetRequestsAtom();
  useEffect(() => {
    if (enabled && isMounted) {
      void actions.current.readDesktopAssetCategory(STABLE_TYPE, 'initial');
    }
  }, [actions, enabled, isMounted]);
  const retryStableList = useCallback(async () => {
    await actions.current.readDesktopAssetCategory(STABLE_TYPE, 'retry');
  }, [actions]);
  return {
    assets: availableAssetsByType?.[STABLE_TYPE],
    hasStableListError: Boolean(requests[STABLE_TYPE]?.failed),
    retryStableList,
  };
}

/** The stablecoin list, read once the Earn store is in (every platform) */
export function useEarnStableAssetList({ enabled = true } = {}) {
  const { assets, hasStableListError, retryStableList } =
    useDesktopStableAssetList({ enabled });
  const stableSymbols = useMemo(
    () => new Set((assets ?? []).map((asset) => asset.symbol.toUpperCase())),
    [assets],
  );
  return {
    stableSymbols,
    isStableListIn: assets !== undefined,
    hasStableListError,
    retryStableList,
  };
}

/**
 * The Earn lists a page of the DeFi home reads, Trending tokens (with
 * staking) and Fixed Income, from the Earn store the home fills. Opened
 * straight from its address, before the home ever loaded, the page asks for
 * the lists itself
 */
export function useEarnPageAvailableAssets({
  enabled = true,
  desktopCatalog = false,
} = {}) {
  const catalog = useDesktopCatalog({ enabled: enabled && desktopCatalog });
  const projected = useMemo(
    () => ({
      trendingAssets: catalog.rows
        .filter((row) => row.item.productType === 'flexible')
        .map((row) => row.asset),
      fixedRateAssets: catalog.rows
        .filter((row) => row.item.productType === 'fixed')
        .map((row) => row.asset),
    }),
    [catalog.rows],
  );
  const actions = useEarnActions();
  const [{ availableAssetsByType: atomAssetsByType, isMounted }] =
    useEarnAtom();
  const availableAssetsByType = useContentStable(
    atomAssetsByType ?? EMPTY_ASSETS_BY_TYPE,
  );
  const [requests] = useEarnAssetRequestsAtom();
  const retryAssets = useCallback(async () => {
    await Promise.all(
      LIST_TYPES.map((type) =>
        actions.current.readDesktopAssetCategory(type, 'retry'),
      ),
    );
  }, [actions]);
  // Read once the store is in: a list answered before it would be dropped
  // and wait for good
  useEffect(() => {
    if (desktopCatalog || !enabled || !isMounted) return;
    LIST_TYPES.forEach((type) => {
      void actions.current.readDesktopAssetCategory(type, 'initial');
    });
  }, [actions, desktopCatalog, enabled, isMounted]);

  const trendingAssets = useMemo(
    () =>
      mergeSimpleEarnWithStakingAssets(
        availableAssetsByType[EAvailableAssetsTypeEnum.SimpleEarn] ??
          EMPTY_ASSETS,
        availableAssetsByType[EAvailableAssetsTypeEnum.Staking] ?? EMPTY_ASSETS,
      ),
    [availableAssetsByType],
  );
  const fixedRateAssets =
    availableAssetsByType[EAvailableAssetsTypeEnum.FixedRate] ?? EMPTY_ASSETS;
  // A list not yet in counts as loading, so nothing reads it as empty
  const isWaiting = (type: EAvailableAssetsTypeEnum) =>
    availableAssetsByType[type] === undefined && !requests[type]?.failed;
  const trendingLoading =
    isWaiting(EAvailableAssetsTypeEnum.SimpleEarn) ||
    isWaiting(EAvailableAssetsTypeEnum.Staking);
  const fixedRateLoading = isWaiting(EAvailableAssetsTypeEnum.FixedRate);
  const hasAssetError = LIST_TYPES.some((type) => requests[type]?.failed);
  const isMissing = (type: EAvailableAssetsTypeEnum) =>
    Boolean(
      requests[type]?.failed && availableAssetsByType[type] === undefined,
    );
  const missingTrending =
    isMissing(EAvailableAssetsTypeEnum.SimpleEarn) ||
    isMissing(EAvailableAssetsTypeEnum.Staking);
  const missingFixed = isMissing(EAvailableAssetsTypeEnum.FixedRate);
  const hasMissingAssetError = missingTrending || missingFixed;
  const isRetryingAssets =
    hasAssetError &&
    LIST_TYPES.some(
      (type) => requests[type]?.failed && Boolean(requests[type]?.pending),
    );
  const tableStates = useMemo<IEarnTableCatalogStates>(() => {
    const trending = getCatalogState(trendingLoading, missingTrending);
    return {
      all: getCatalogState(
        trendingLoading || fixedRateLoading,
        missingTrending || missingFixed,
      ),
      trending,
      fixedIncome: getCatalogState(fixedRateLoading, missingFixed),
    };
  }, [fixedRateLoading, missingFixed, missingTrending, trendingLoading]);
  if (desktopCatalog) {
    const state = getCatalogState(
      catalog.isLoading && !catalog.rows.length,
      catalog.failed,
    );
    return {
      ...projected,
      catalogRows: catalog.rows,
      isAssetsLoading: state === 'loading',
      trendingLoading: state === 'loading',
      fixedRateLoading: state === 'loading',
      hasAssetError: catalog.failed,
      hasMissingAssetError: catalog.failed,
      isRetryingAssets: catalog.failed && catalog.isLoading,
      tableStates: { all: state, trending: state, fixedIncome: state },
      retryAssets: catalog.retry,
    };
  }
  return {
    catalogRows: undefined,
    trendingAssets,
    fixedRateAssets,
    isAssetsLoading: LIST_TYPES.some(isWaiting),
    trendingLoading,
    fixedRateLoading,
    hasAssetError,
    hasMissingAssetError,
    isRetryingAssets,
    tableStates,
    retryAssets,
  };
}
