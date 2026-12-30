import { useEffect, useMemo } from 'react';

import { getCurrentVisibilityState } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnPortfolioPositionsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { shouldInvalidateAccountScopedData } from '@onekeyhq/kit/src/utils/accountUpdate';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import {
  getReadOnlyPortfolioPositions,
  mergePortfolioPositionsResponses,
} from '../pages/EarnPositions/mobile/earnPortfolioPositions.utils';
import { useEarnPortfolioPositions } from '../pages/EarnPositions/mobile/useEarnPortfolioPositions';
import {
  earnPortfolioAccountScope,
  earnPositionCacheKey,
} from '../utils/portfolioAccountScope';

import {
  homePositionReadState,
  projectHomePositions,
} from './earnHomePositions';
import { useEarnAccountKey } from './useEarnAccountKey';
import { useIsEarnDesktopDesign, usesDesktopEarnReads } from './useEarnLayout';
import {
  type IUseEarnPortfolioReturn,
  useEarnPortfolio,
} from './useEarnPortfolio';
import { useEarnServerOrderRefresh } from './useEarnServerOrderRefresh';

export function useEarnHomePortfolio({
  isActive,
}: {
  isActive: boolean;
}): IUseEarnPortfolioReturn {
  const desktopReads = usesDesktopEarnReads(useIsEarnDesktopDesign());
  const { id: currencyId } = useCurrency();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const legacy = useEarnPortfolio({
    isActive: !desktopReads && isActive,
    syncOverview: !desktopReads,
  });
  const enabled = desktopReads && isActive;
  const focused = useRouteIsFocusedWhenEnabled({ enabled });
  const {
    response,
    readOnlyPositions,
    hasSettledRead,
    isLoading,
    hasError,
    hasIncompletePrincipal,
    refresh,
    requests,
    positionAssets,
    failures,
    results,
  } = useEarnPortfolioPositions({
    isActive: enabled,
    sharedCurrency: desktopReads ? currencyId : undefined,
  });
  useEarnServerOrderRefresh({
    accountId: enabled ? activeAccount.account?.id : undefined,
    indexedAccountId: enabled
      ? activeAccount.account?.indexedAccountId ||
        activeAccount.indexedAccount?.id
      : undefined,
    onRefresh: (order) => {
      void refresh(order);
    },
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const reload = () => {
      void refresh();
    };
    const onAccountUpdate = (payload: unknown) => {
      if (shouldInvalidateAccountScopedData(payload)) reload();
    };
    appEventBus.on(EAppEventBusNames.AccountDataUpdate, reload);
    appEventBus.on(EAppEventBusNames.AccountUpdate, onAccountUpdate);
    const timer = setInterval(
      () => {
        if (focused && getCurrentVisibilityState()) reload();
      },
      timerUtils.getTimeDurationMs({ minute: 3 }),
    );
    return () => {
      clearInterval(timer);
      appEventBus.off(EAppEventBusNames.AccountDataUpdate, reload);
      appEventBus.off(EAppEventBusNames.AccountUpdate, onAccountUpdate);
    };
  }, [enabled, focused, refresh]);
  const projection = useMemo(
    () =>
      desktopReads
        ? projectHomePositions(response, readOnlyPositions)
        : undefined,
    [desktopReads, response, readOnlyPositions],
  );
  const positionReadState = useMemo(
    () => homePositionReadState({ requests, failures, results, isLoading }),
    [requests, failures, results, isLoading],
  );
  const positionNetworks = useMemo(
    () => [...new Set(requests?.map(({ networkId }) => networkId))],
    [requests],
  );
  if (!projection) return legacy;
  // The reader distinguishes failed requests from individual vault errors.
  const settledRead = hasError ? 'failed' : 'complete';
  return {
    ...projection,
    hasIncompletePrincipal,
    retryFailedPositions: () => refresh({ failedOnly: true }),
    positionNetworks,
    positionAssets,
    positionReadState,
    cachedOverviewTotalFiatValue: undefined,
    cachedOverviewEarnings24h: undefined,
    isLoading,
    isSettled: !isLoading,
    hasSettledRead,
    principalRead: isLoading ? 'pending' : settledRead,
    refresh,
  };
}

// See all is a projection of the Home holdings card. Home stays mounted
// underneath it and owns refresh, polling and settlement subscriptions.
export function useEarnHoldingInvestments(
  isActive: boolean,
  desktopCatalog: boolean,
) {
  const desktopReads = usesDesktopEarnReads(desktopCatalog);
  const legacy = useEarnPortfolio({
    isActive: isActive && !desktopReads,
    syncOverview: !desktopReads,
  });
  const { id: currency } = useCurrency();
  const {
    activeAccount: { account, indexedAccount },
  } = useActiveAccount({ num: 0 });
  const owner = earnPortfolioAccountScope({
    account,
    indexedAccountId: account?.indexedAccountId || indexedAccount?.id,
  });
  const walletKey = useEarnAccountKey();
  const [cache] = useEarnPortfolioPositionsAtom();
  const bucket =
    desktopReads && !desktopCatalog && walletKey
      ? cache[earnPositionCacheKey(walletKey, currency)]
      : undefined;
  return useMemo(() => {
    if (!desktopReads) return legacy.investments;
    if (bucket?.accountScope !== earnPositionCacheKey(owner, currency))
      return [];
    return projectHomePositions(
      mergePortfolioPositionsResponses(Object.values(bucket.scopes)),
      getReadOnlyPortfolioPositions(bucket.scopes, bucket.failures),
    ).investments;
  }, [desktopReads, legacy.investments, bucket, owner, currency]);
}
