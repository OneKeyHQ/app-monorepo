import { Suspense, lazy, useEffect, useRef, useSyncExternalStore } from 'react';

import { useIsSplitView } from '@onekeyhq/components';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';

// Lazy: the chart's settings and the Perps navigation stay off the startup
// graph.
const PerpsFloatingChartSync = lazy(() =>
  import('../../../views/Perp/components/FloatingChart/PerpsFloatingChartSync').then(
    (m) => ({ default: m.PerpsFloatingChartSync }),
  ),
);

/**
 * Serves an open floating chart wherever the user is in the app: it stays in
 * the app's current look, and the user can return to the chart page from it.
 */
export function PerpsFloatingChartContainer() {
  const { isOpen } = useSyncExternalStore(
    floatingChart.subscribe,
    floatingChart.getState,
  );
  const isSplitView = useIsSplitView();
  const isSplitViewRef = useRef(isSplitView);
  isSplitViewRef.current = isSplitView;

  // Outside of the part that only mounts with an open window: the window
  // closes as the user returns from it.
  useEffect(
    () =>
      floatingChart.onRestore((coin) => {
        void import('../../../views/Perp/utils/openPerpsChartPage').then(
          ({ openPerpsChartPage }) =>
            openPerpsChartPage({
              coin,
              getIsSplitView: () => isSplitViewRef.current,
            }),
        );
      }),
    [],
  );

  return isOpen ? (
    <Suspense fallback={null}>
      <PerpsFloatingChartSync />
    </Suspense>
  ) : null;
}
