import { useCallback, useEffect, useRef } from 'react';

import type { IStackNavigationOptions } from '@onekeyhq/components';

import { marketCoveredDetailStore } from './marketTabLayoutState';

import type { NavigationProp } from '@react-navigation/core';
import type { ParamListBase } from '@react-navigation/routers';

// A banner page shows itself once it is laid out. The timeout only guards
// against one that never gets there.
const COVER_FALLBACK_MS = 1000;
// Back in two columns, the chart redraws, the tab bar and the header buttons
// animate in, and the trade buttons make room for the tab bar.
const COLUMNS_SETTLE_MS = 300;

// Opening a banner page over a two-column detail, and closing it again, takes
// the columns apart and puts them back. The native screens keep the last frame
// on top while that happens (see getMarketDetailScreenOptions), and this decides for
// how long.
export function useCoveredMarketDetail({
  detailKey,
  topKey,
  navigation,
}: {
  // The detail that has the two columns, also while a page is above it.
  detailKey: string | undefined;
  topKey: string;
  navigation: NavigationProp<ParamListBase> | undefined;
}) {
  const isCovered = detailKey !== undefined && detailKey !== topKey;
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;

  const setTopOptions = useCallback((options: IStackNavigationOptions) => {
    navigationRef.current?.setOptions(options);
  }, []);
  const coverDetail = useCallback(
    () => marketCoveredDetailStore.set(detailKey),
    [detailKey],
  );

  useEffect(() => {
    if (!isCovered) return;
    const timer = setTimeout(
      () => setTopOptions({ contentReady: true }),
      COVER_FALLBACK_MS,
    );
    return () => clearTimeout(timer);
  }, [isCovered, setTopOptions]);

  useEffect(() => {
    const coveredKey = marketCoveredDetailStore.get();
    if (coveredKey === undefined) return;
    const release = () => {
      marketCoveredDetailStore.set(undefined);
      // Has the navigator read the screens' options again.
      setTopOptions({});
    };
    if (coveredKey !== detailKey) {
      release();
      return;
    }
    if (isCovered) return;
    const timer = setTimeout(release, COLUMNS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [detailKey, isCovered, setTopOptions]);

  return { isCovered, coverDetail };
}
