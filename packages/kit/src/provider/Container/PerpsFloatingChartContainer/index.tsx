import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useIsSplitDetailActive } from '@onekeyhq/components';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';

import { ErrorBoundarySimple } from '../../../components/ErrorBoundary';

// Lazy: the chart's settings and the Perps navigation stay off the startup
// graph.
const loadPerpsFloatingChartSync = () =>
  import('../../../views/Perp/components/FloatingChart/PerpsFloatingChartSync').then(
    (m) => ({ default: m.PerpsFloatingChartSync }),
  );

/** Should it fail to load, the window stays as it is and so does the app. */
function OpenFloatingChartSync() {
  // Made for each window, so the next one loads again after a failure.
  const [PerpsFloatingChartSync] = useState(() =>
    lazy(loadPerpsFloatingChartSync),
  );
  return (
    <ErrorBoundarySimple fallback={null}>
      <Suspense fallback={null}>
        <PerpsFloatingChartSync />
      </Suspense>
    </ErrorBoundarySimple>
  );
}

/**
 * Serves an open floating chart wherever the user is in the app: it stays in
 * the app's current look, and the user can return to the chart page from it.
 */
export function PerpsFloatingChartContainer() {
  const { isOpen } = useSyncExternalStore(
    floatingChart.subscribe,
    floatingChart.getState,
  );
  // Whether the chart shows beside the trade page, which it does not when the
  // user turned the split view off.
  const isSplitDetailActive = useIsSplitDetailActive();
  const isSplitDetailActiveRef = useRef(isSplitDetailActive);
  isSplitDetailActiveRef.current = isSplitDetailActive;

  // Outside of the part that only mounts with an open window: the window
  // closes as the user returns from it.
  useEffect(
    () =>
      floatingChart.onRestore((coin) => {
        void import('../../../views/Perp/utils/openPerpsChartPage').then(
          ({ openPerpsChartPage }) =>
            openPerpsChartPage({
              coin,
              getIsSplitDetailActive: () => isSplitDetailActiveRef.current,
            }),
        );
      }),
    [],
  );

  return isOpen ? <OpenFloatingChartSync /> : null;
}
