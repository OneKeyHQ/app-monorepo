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
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';
import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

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

/** Where the user's return from the window to the chart page can fail. */
type IRestoreStage = 'loadChartPage' | 'openChartPage';

/**
 * Brings up the chart page the user returns to from the window, which has
 * closed by then. A failure leaves the app where it is: the page's button
 * opens the window again, and the next return loads and opens the page anew.
 */
async function restorePerpsChartPage({
  coin,
  getIsSplitDetailActive,
}: {
  coin: string;
  getIsSplitDetailActive: () => boolean;
}) {
  let stage: IRestoreStage = 'loadChartPage';
  try {
    const { openPerpsChartPage } =
      await import('../../../views/Perp/utils/openPerpsChartPage');
    stage = 'openChartPage';
    await openPerpsChartPage({ coin, getIsSplitDetailActive });
  } catch (error) {
    // The kind of error only: its text can quote what it failed on.
    const { name, className, code } = toPlainErrorObject(error);
    defaultLogger.app.error.log(
      `Perps floating chart restore failed at ${stage} on ${
        platformEnv.appPlatform ?? 'unknown'
      }: ${stringUtils.stableStringify({ name, className, code })}`,
    );
  }
}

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
        void restorePerpsChartPage({
          coin: restoredCoin,
          getIsSplitDetailActive: () => isSplitDetailActiveRef.current,
        });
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
