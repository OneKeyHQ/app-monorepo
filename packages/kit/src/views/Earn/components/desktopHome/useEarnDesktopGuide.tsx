import { useEffect, useMemo } from 'react';

import { preloadModalNavigator } from '@onekeyhq/kit/src/routes/LazyRootNavigators';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  findGuideGas,
  getEarnGuideNetworkId,
  getGuideProgressPatch,
  getGuideScope,
  hasGuideGas,
} from './earnGuide.utils';
import { earnGuideStore, useEarnGuide } from './earnGuideStore';

import type { IEarnDesktopWalletNetworkGroup } from './earnDesktopHome.utils';

/**
 * Tells the guide what the Earn home knows about the account, and saves the
 * progress that follows from it. One caller per home (useEarnGuideHome)
 */
export function useEarnDesktopGuide({
  accountId,
  indexedAccountId,
  resolvedScope,
  isScopePending,
  walletId,
  hasWallet,
  hasPositions,
  isLoading,
  walletNetworkGroups,
}: {
  accountId?: string;
  indexedAccountId?: string;
  resolvedScope?: string;
  isScopePending?: boolean;
  walletId?: string;
  hasWallet: boolean;
  hasPositions: boolean;
  isLoading: boolean;
  walletNetworkGroups: IEarnDesktopWalletNetworkGroup[];
}) {
  const guideScope =
    resolvedScope ?? getGuideScope({ accountId, indexedAccountId });
  const gas = useMemo(
    () => findGuideGas(walletNetworkGroups, getEarnGuideNetworkId()),
    [walletNetworkGroups],
  );
  useEffect(() => {
    earnGuideStore.setLive({
      scope: guideScope,
      hasWallet,
      isWatching: walletId
        ? accountUtils.isWatchingWallet({ walletId })
        : false,
      hasPositions,
      isLoading: isLoading || Boolean(isScopePending),
      hasGas: hasGuideGas(gas),
    });
  }, [
    gas,
    guideScope,
    hasPositions,
    hasWallet,
    isLoading,
    isScopePending,
    walletId,
  ]);
  const guide = useEarnGuide();
  // What the guide shows is the store's: its live scope follows the account
  // in the effect above, so nothing is saved for a scope it has not caught
  // up with
  const { isShown, saved, hasGas: guideHasGas, sponsored, live } = guide;
  const isLiveScope = live?.scope === guideScope;
  const liveHasWallet = Boolean(live?.hasWallet);
  const liveHasPositions = Boolean(live?.hasPositions);
  useEffect(() => {
    if (!isLiveScope) return;
    const patch = getGuideProgressPatch({
      isShown,
      hasWallet: liveHasWallet,
      hasPositions: liveHasPositions,
      saved,
      hasGas: guideHasGas,
      sponsored,
    });
    if (patch) {
      earnGuideStore.save(guideScope, patch);
    }
  }, [
    guideHasGas,
    guideScope,
    isLiveScope,
    isShown,
    liveHasPositions,
    liveHasWallet,
    saved,
    sponsored,
  ]);

  // The modal navigator loads while the guide shows, so the modals its
  // actions open are up at once, the first time too. A failure is left to
  // the open, which loads it again
  useEffect(() => {
    if (guide.isShown) {
      preloadModalNavigator().catch(() => undefined);
    }
  }, [guide.isShown]);

  return { guide };
}
