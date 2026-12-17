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
  const useStrictSource = Boolean(!platformEnv.isNative && useStrictDesktop);
  const legacy = useBorrowMarkets({ isActive: isActive && !useStrictSource });
  const desktop = useDesktopBorrowMarkets({
    isActive,
    enabled: useStrictSource,
  });
  const markets = useStrictSource
    ? desktop.markets
    : (legacy.markets ?? EMPTY_MARKETS);
  const isReady = useStrictSource
    ? desktop.generation > 0 && !desktop.lastAttemptFailed
    : markets.length > 0 || !legacy.isLoading;
  const hasError = useStrictSource && desktop.status === 'error';
  const retryDesktop = desktop.retry;
  const retryLegacy = legacy.refetchMarkets;
  const retry = useCallback(async () => {
    if (useStrictSource) {
      await retryDesktop();
    } else {
      await retryLegacy();
    }
  }, [useStrictSource, retryDesktop, retryLegacy]);
  return {
    markets,
    isReady,
    hasError,
    isLoading: useStrictSource
      ? desktop.status === 'idle' || desktop.status === 'loading'
      : legacy.isLoading,
    isRefreshing: useStrictSource && desktop.status === 'loading' && isReady,
    generation: useStrictSource ? desktop.generation : undefined,
    isGenerationCurrent: useStrictSource
      ? isDesktopGenerationCurrent
      : undefined,
    retry,
  };
}
