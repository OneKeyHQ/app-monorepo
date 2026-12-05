import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useIsSplitDetailActive } from '@onekeyhq/components';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';
import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';

import { ErrorBoundarySimple } from '../../../components/ErrorBoundary';

// Lazy: the chart, its settings and the Perps navigation stay off the startup
// graph.
const loadPerpsFloatingChartSync = () =>
  import('../../../views/Perp/components/FloatingChart/PerpsFloatingChartSync').then(
    (m) => ({ default: m.PerpsFloatingChartSync }),
  );
const loadPerpsFloatingChartWindow = () =>
  import('../../../views/Perp/components/FloatingChart/PerpsFloatingChartWindow').then(
    (m) => ({ default: m.PerpsFloatingChartWindow }),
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

/** An empty window shows nothing: it closes, and the next press tries again. */
function CloseFloatingChart() {
  useEffect(() => {
    void floatingChart.close();
  }, []);
  return null;
}

/** The app's own chart in the window, should the platform not draw one. */
function OpenFloatingChartWindow({
  coin,
  host,
}: {
  coin: string;
  host: IFloatingChartHost;
}) {
  // Made for each window, so the next one loads again after a failure.
  const [PerpsFloatingChartWindow] = useState(() =>
    lazy(loadPerpsFloatingChartWindow),
  );
  return (
    <ErrorBoundarySimple fallback={<CloseFloatingChart />}>
      <Suspense fallback={null}>
        <PerpsFloatingChartWindow coin={coin} host={host} />
      </Suspense>
    </ErrorBoundarySimple>
  );
}

/**
 * Serves an open floating chart wherever the user is in the app. On the web
 * and the desktop app the window is an empty one of the app's page, and the
 * app renders its chart into it. iOS and Android draw their windows, which
 * stay in the app's current look; the user can return to the chart page from
 * them.
 */
export function PerpsFloatingChartContainer() {
  const { isOpen, coin, host } = useSyncExternalStore(
    floatingChart.subscribe,
    floatingChart.getState,
  );
  // Whether the chart shows beside the trade page, which it does not when the
  // user turned the split view off.
  const isSplitDetailActive = useIsSplitDetailActive();
  const isSplitDetailActiveRef = useRef(isSplitDetailActive);
  isSplitDetailActiveRef.current = isSplitDetailActive;
  // The app's own chart shows the account's positions, orders and fills,
  // which the lock screen hides, and it is outside the page the lock covers:
  // its window closes as the app locks.
  const [isLocked] = useAppIsLockedAtom();
  const hasHost = Boolean(host);
  useEffect(() => {
    if (isLocked && hasHost) void floatingChart.close();
  }, [hasHost, isLocked]);

  // Outside of the part that only mounts with an open window: the window
  // closes as the user returns from it.
  useEffect(
    () =>
      floatingChart.onRestore((restoredCoin) => {
        void import('../../../views/Perp/utils/openPerpsChartPage').then(
          ({ openPerpsChartPage }) =>
            openPerpsChartPage({
              coin: restoredCoin,
              getIsSplitDetailActive: () => isSplitDetailActiveRef.current,
            }),
        );
      }),
    [],
  );

  if (!isOpen) return null;
  if (host && coin) {
    return isLocked ? null : (
      <OpenFloatingChartWindow coin={coin} host={host} />
    );
  }
  return <OpenFloatingChartSync />;
}
