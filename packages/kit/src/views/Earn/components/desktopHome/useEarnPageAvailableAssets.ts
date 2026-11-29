import { useCallback, useEffect, useMemo, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useEarnActions,
  useEarnAssetRequestsAtom,
  useEarnAtom,
  useEarnLoadingStatesAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EAvailableAssetsTypeEnum } from '@onekeyhq/shared/types/earn';

import { mergeSimpleEarnWithStakingAssets } from '../../utils/availableAssetsUtils';

import { useContentStable } from './useContentStable';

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

export function useDesktopStableAssetList() {
  const actions = useEarnActions();
  const [{ availableAssetsByType, isMounted }] = useEarnAtom();
  const [requests] = useEarnAssetRequestsAtom();
  useEffect(() => {
    if (isMounted) {
      void actions.current.readDesktopAssetCategory(STABLE_TYPE, 'initial');
    }
  }, [actions, isMounted]);
  const retryStableList = useCallback(async () => {
    await actions.current.readDesktopAssetCategory(STABLE_TYPE, 'retry');
  }, [actions]);
  return {
    assets: availableAssetsByType?.[STABLE_TYPE],
    hasStableListError: Boolean(requests[STABLE_TYPE]?.failed),
    retryStableList,
  };
}

function useLegacyStableAssetList() {
  const { result: assets, run } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceStaking.getAvailableAssets({
        type: STABLE_TYPE,
      }),
    [],
    { undefinedResultIfError: true },
  );
  return { assets, hasStableListError: false, retryStableList: run };
}

const useStableAssets = platformEnv.isDesktop
  ? useDesktopStableAssetList
  : useLegacyStableAssetList;

export function useEarnStableAssetList() {
  const { assets, hasStableListError, retryStableList } = useStableAssets();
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
  isHome = false,
  enabled = true,
} = {}) {
  const actions = useEarnActions();
  const [{ availableAssetsByType: atomAssetsByType, isMounted }] =
    useEarnAtom();
  const availableAssetsByType = useContentStable(
    atomAssetsByType ?? EMPTY_ASSETS_BY_TYPE,
  );
  const [loadingStates] = useEarnLoadingStatesAtom();

  const [requests] = useEarnAssetRequestsAtom();
  const retryAssets = useCallback(async () => {
    await Promise.all(
      LIST_TYPES.map((type) =>
        actions.current.readDesktopAssetCategory(type, 'retry'),
      ),
    );
  }, [actions]);
  const askedRef = useRef(false);
  useEffect(() => {
    if (platformEnv.isDesktop) {
      if (enabled && isMounted) {
        LIST_TYPES.forEach((type) => {
          void actions.current.readDesktopAssetCategory(type, 'initial');
        });
      }
      return;
    }
    if (isHome || askedRef.current) {
      return;
    }
    askedRef.current = true;
    LIST_TYPES.forEach((type) => {
      if (
        availableAssetsByType[type] ||
        loadingStates[`availableAssets-${type}`]
      ) {
        return;
      }
      actions.current.setLoadingState(`availableAssets-${type}`, true);
      void backgroundApiProxy.serviceStaking
        .getAvailableAssets({ type })
        .catch(() => [] as IEarnAvailableAsset[])
        .then((assets) => {
          actions.current.updateAvailableAssetsByType(type, assets);
          actions.current.setLoadingState(`availableAssets-${type}`, false);
        });
    });
  }, [
    actions,
    availableAssetsByType,
    enabled,
    isHome,
    isMounted,
    loadingStates,
  ]);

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
    platformEnv.isDesktop
      ? availableAssetsByType[type] === undefined && !requests[type]?.failed
      : Boolean(loadingStates[`availableAssets-${type}`]) ||
        !availableAssetsByType[type];
  const trendingLoading =
    isWaiting(EAvailableAssetsTypeEnum.SimpleEarn) ||
    (Boolean(platformEnv.isDesktop) &&
      isWaiting(EAvailableAssetsTypeEnum.Staking));
  const fixedRateLoading = isWaiting(EAvailableAssetsTypeEnum.FixedRate);
  const hasAssetError =
    Boolean(platformEnv.isDesktop) &&
    LIST_TYPES.some((type) => requests[type]?.failed);
  const isMissing = (type: EAvailableAssetsTypeEnum) =>
    Boolean(
      requests[type]?.failed && availableAssetsByType[type] === undefined,
    );
  const missingTrending =
    Boolean(platformEnv.isDesktop) &&
    (isMissing(EAvailableAssetsTypeEnum.SimpleEarn) ||
      isMissing(EAvailableAssetsTypeEnum.Staking));
  const missingFixed =
    Boolean(platformEnv.isDesktop) &&
    isMissing(EAvailableAssetsTypeEnum.FixedRate);
  const hasMissingAssetError = missingTrending || missingFixed;
  const isRetryingAssets =
    hasAssetError &&
    LIST_TYPES.some(
      (type) => requests[type]?.failed && Boolean(requests[type]?.pending),
    );
  const tableStates = useMemo<IEarnTableCatalogStates>(() => {
    const trending = getCatalogState(trendingLoading, missingTrending);
    if (!platformEnv.isDesktop) {
      return { all: trending, trending, fixedIncome: trending };
    }
    return {
      all: getCatalogState(
        trendingLoading || fixedRateLoading,
        missingTrending || missingFixed,
      ),
      trending,
      fixedIncome: getCatalogState(fixedRateLoading, missingFixed),
    };
  }, [fixedRateLoading, missingFixed, missingTrending, trendingLoading]);
  return {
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
