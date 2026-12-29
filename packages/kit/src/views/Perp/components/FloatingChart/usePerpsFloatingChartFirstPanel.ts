import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ITradingViewNativeSource } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';

/**
 * The first panel of the floating window: the page's trade token, or another
 * one the user picks there, which holds until the page moves on.
 */
export function usePerpsFloatingChartFirstPanel(pageCoin: string) {
  const [picked, setPicked] = useState<{ pageCoin: string; coin: string }>();
  useEffect(() => setPicked(undefined), [pageCoin]);
  const coin = picked?.pageCoin === pageCoin ? picked.coin : pageCoin;
  const source = useMemo<ITradingViewNativeSource>(
    () => ({ kind: 'hyperliquid', coin, environment: 'mainnet' }),
    [coin],
  );
  const selectSource = useCallback(
    async (next: ITradingViewNativeSource) => {
      if (next.kind !== 'hyperliquid') return false;
      setPicked({ pageCoin, coin: next.coin });
      return true;
    },
    [pageCoin],
  );
  return useMemo(
    () => ({ coin, selectSource, source }),
    [coin, selectSource, source],
  );
}

export type IPerpsFloatingChartFirstPanel = ReturnType<
  typeof usePerpsFloatingChartFirstPanel
>;
