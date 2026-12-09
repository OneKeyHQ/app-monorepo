import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import type { IEarnEarningsPeriod } from '@onekeyhq/shared/types/earn/portfolioEarnings';

export type IEarnEarningsPeriodState = {
  period: IEarnEarningsPeriod;
  setPeriod: (period: IEarnEarningsPeriod) => void;
};

const EarnEarningsPeriodContext = createContext<
  IEarnEarningsPeriodState | undefined
>(undefined);

/**
 * One page's Total earned period: every window on the page shows the period
 * last picked in any of them. It starts on All, is not saved, and goes back
 * to All when the page loses focus, so the user finds All on coming back,
 * also to a page that stayed mounted under a pushed page or another tab.
 */
export function EarnEarningsPeriodProvider({ children }: PropsWithChildren) {
  const [period, setPeriod] = useState<IEarnEarningsPeriod>('all');
  // Leaving the page is what resets it; the lock screen is not leaving
  const isFocused = useRouteIsFocused({ disableLockScreenCheck: true });
  useEffect(() => {
    if (!isFocused) {
      setPeriod('all');
    }
  }, [isFocused]);
  const value = useMemo(() => ({ period, setPeriod }), [period]);
  return (
    <EarnEarningsPeriodContext.Provider value={value}>
      {children}
    </EarnEarningsPeriodContext.Provider>
  );
}

/** The page's period; a window outside a page provider keeps its own. */
export function useEarnEarningsPeriod(): IEarnEarningsPeriodState {
  const pageState = useContext(EarnEarningsPeriodContext);
  const [period, setPeriod] = useState<IEarnEarningsPeriod>('all');
  const ownState = useMemo(() => ({ period, setPeriod }), [period]);
  return pageState ?? ownState;
}
