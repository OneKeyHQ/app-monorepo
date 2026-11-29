import { useCallback } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { useBorrowMarkets } from '../../../Borrow/hooks/useBorrowMarkets';

import {
  getDesktopBorrowMarketsSnapshot,
  useDesktopBorrowMarkets,
} from './useDesktopBorrowMarkets';

const EMPTY_MARKETS: IBorrowMarketItem[] = [];

function isDesktopGenerationCurrent(generation: number | undefined) {
  const snapshot = getDesktopBorrowMarketsSnapshot();
  return (
    generation !== undefined &&
    snapshot.generation === generation &&
    !snapshot.lastAttemptFailed
  );
}

export function useEarnBorrowMarketList({
  isActive,
  useStrictDesktop = true,
}: {
  isActive: boolean;
  useStrictDesktop?: boolean;
}) {
  const isDesktop = Boolean(platformEnv.isDesktop && useStrictDesktop);
  const legacy = useBorrowMarkets({ isActive: isActive && !isDesktop });
  const desktop = useDesktopBorrowMarkets({ isActive, enabled: isDesktop });
  const markets = isDesktop
    ? desktop.markets
    : (legacy.markets ?? EMPTY_MARKETS);
  const isReady = isDesktop
    ? desktop.generation > 0 && !desktop.lastAttemptFailed
    : markets.length > 0 || !legacy.isLoading;
  const hasError = isDesktop && desktop.status === 'error';
  const retryDesktop = desktop.retry;
  const retryLegacy = legacy.refetchMarkets;
  const retry = useCallback(async () => {
    if (isDesktop) {
      await retryDesktop();
    } else {
      await retryLegacy();
    }
  }, [isDesktop, retryDesktop, retryLegacy]);
  return {
    markets,
    isReady,
    hasError,
    isLoading: isDesktop
      ? desktop.status === 'idle' || desktop.status === 'loading'
      : legacy.isLoading,
    isRefreshing: isDesktop && desktop.status === 'loading' && isReady,
    generation: isDesktop ? desktop.generation : undefined,
    isGenerationCurrent: isDesktop ? isDesktopGenerationCurrent : undefined,
    retry,
  };
}
