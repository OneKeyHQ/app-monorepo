import { useCallback } from 'react';

import { useMarketDetailPositionTabPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { useMarketTwoColumn } from '../../MarketTabLayout/MarketTwoColumnContext';

/**
 * Remembers whether the last tab picked on any market detail page was My
 * position. Pages open on My position when it was, and on their own default
 * tab otherwise. The choice is only read when a page opens; nothing switches
 * tabs afterwards, so an asset without a position shows its empty state.
 * A detail beside the market list always opens on its default tab: it is opened
 * anew for every row tapped there, and its footer shows the position anyway.
 */
export function useMarketDetailPositionTab() {
  const [{ preferPosition }, setPositionTabPreference] =
    useMarketDetailPositionTabPersistAtom();
  const { canFullscreen: isBesideList } = useMarketTwoColumn();

  // Called for tab changes the user makes (taps and swipes).
  const recordTabChange = useCallback(
    (isPositionTab: boolean) => {
      setPositionTabPreference({ preferPosition: isPositionTab });
    },
    [setPositionTabPreference],
  );

  return {
    preferPosition: preferPosition && !isBesideList,
    recordTabChange,
  };
}
