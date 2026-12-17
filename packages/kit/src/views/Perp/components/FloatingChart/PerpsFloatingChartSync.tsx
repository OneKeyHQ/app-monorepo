import { useEffect } from 'react';

import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';

import { PerpsProviderMirror } from '../../PerpsProviderMirror';

import { usePerpsFloatingChartAppearance } from './usePerpsFloatingChartAppearance';
import { usePerpsFloatingChartTokenSync } from './usePerpsFloatingChartTokenSync';

function FloatingChartSync() {
  const appearance = usePerpsFloatingChartAppearance();
  useEffect(() => {
    void floatingChart.update(appearance);
  }, [appearance]);
  usePerpsFloatingChartTokenSync();
  return null;
}

/**
 * Keeps the open floating chart in the app's current look and on the token
 * the page trades.
 */
export function PerpsFloatingChartSync() {
  return (
    // The trade token is the Perps pages' state.
    <PerpsProviderMirror>
      <FloatingChartSync />
    </PerpsProviderMirror>
  );
}
