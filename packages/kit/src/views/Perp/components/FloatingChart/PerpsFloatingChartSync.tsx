import { useEffect } from 'react';

import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';

import { usePerpsFloatingChartAppearance } from './usePerpsFloatingChartAppearance';

/** Keeps the open floating chart in the app's current look. */
export function PerpsFloatingChartSync() {
  const appearance = usePerpsFloatingChartAppearance();
  useEffect(() => {
    void floatingChart.update(appearance);
  }, [appearance]);
  return null;
}
