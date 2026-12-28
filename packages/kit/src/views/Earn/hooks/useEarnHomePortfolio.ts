import { useEffect, useMemo } from 'react';

import { getCurrentVisibilityState } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { shouldInvalidateAccountScopedData } from '@onekeyhq/kit/src/utils/accountUpdate';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { useEarnPortfolioPositions } from '../pages/EarnPositions/mobile/useEarnPortfolioPositions';

import {
  homePositionReadState,
  projectHomePositions,
} from './earnHomePositions';
import { useIsEarnDesktopDesign } from './useEarnLayout';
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
  const wide = useIsEarnDesktopDesign();
  const { id: currencyId } = useCurrency();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const legacy = useEarnPortfolio({
    isActive: !wide && isActive,
    syncOverview: !wide,
  });
  const enabled = wide && isActive;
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
    sharedCurrency: wide ? currencyId : undefined,
  });
  useEarnServerOrderRefresh({
    accountId: enabled ? activeAccount.account?.id : undefined,
    indexedAccountId: enabled
      ? activeAccount.account?.indexedAccountId ||
        activeAccount.indexedAccount?.id
      : undefined,
    onRefresh: ({ provider, networkId }) => {
      void refresh({ provider, networkId });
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
      wide ? projectHomePositions(response, readOnlyPositions) : undefined,
    [wide, response, readOnlyPositions],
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
