import { useEffect, useMemo, useState } from 'react';

import { useMarketBasicConfig } from '@onekeyhq/kit/src/views/Market/hooks/useMarketBasicConfig';
import { getUSMarketTradingHours } from '@onekeyhq/shared/src/utils/tradingHoursUtils';

import { useInterval } from './useInterval';

/** Keep badges and the panel on the same server schedule and boundary clock. */
export function useUSMarketTradingHours({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const { basicConfig } = useMarketBasicConfig({ enabled });
  const config = basicConfig?.stockTradingHours?.US;
  const [now, setNow] = useState(() => new Date());
  useInterval(() => setNow(new Date()), enabled ? 60_000 : undefined);
  useEffect(() => setNow(new Date()), [config]);
  useEffect(() => {
    if (!enabled || !config) return undefined;
    const nowMs = Date.now();
    const boundaries = [
      config.validUntil,
      ...config.sessions.flatMap(({ start, end }) => [start, end]),
    ]
      .map((seconds) => seconds * 1000)
      .filter((instant) => instant > nowMs);
    const delay = Math.min(...boundaries.map((instant) => instant - nowMs));
    if (delay > 60_000) return undefined;
    const timer = setTimeout(() => setNow(new Date()), delay);
    return () => clearTimeout(timer);
  }, [config, now, enabled]);
  const tradingHours = useMemo(
    () => (enabled ? getUSMarketTradingHours(now, config) : undefined),
    [now, config, enabled],
  );
  return { tradingHours, now };
}
