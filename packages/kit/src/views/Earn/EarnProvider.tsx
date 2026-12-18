import { createContext, memo, useMemo } from 'react';

import { useJotaiContextRootStore } from '@onekeyhq/kit/src/states/jotai/utils/useJotaiContextRootStore';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IEarnAvailableAssetV2 } from '@onekeyhq/shared/types/earn';

import { ProviderJotaiContextEarn } from '../../states/jotai/contexts/earn';

import type { IRefreshOptions } from './hooks/useEarnPortfolio';

// Homes provide settlement refresh data even when there is no claim to render.
// Keep the provider independent of the claim and withdrawal implementations.
export const PortfolioPendingTxsContext = createContext<{
  positionAssets?: IEarnAvailableAssetV2[];
  onRefresh?: (options?: IRefreshOptions) => Promise<void>;
}>({ onRefresh: async () => {} });

export const PortfolioPendingTxsProvider = PortfolioPendingTxsContext.Provider;

// Load the action from the shared entry, not from inside the home chunk.
// That lets the renderer reuse the transaction dependencies of other routes.
export async function loadPortfolioActionButton() {
  return {
    default: (await import('./components/PortfolioTabContent'))
      .WrappedActionButton,
  };
}

export function useEarnContextStoreInitData(
  storeName: EJotaiContextStoreNames,
) {
  const data = useMemo(
    () => ({
      storeName,
    }),
    [storeName],
  );
  return data;
}

export const EarnProvider = memo(() => {
  const data = useEarnContextStoreInitData(EJotaiContextStoreNames.earn);
  const store = useJotaiContextRootStore(data);
  return <ProviderJotaiContextEarn store={store} />;
});
EarnProvider.displayName = 'EarnProvider';
