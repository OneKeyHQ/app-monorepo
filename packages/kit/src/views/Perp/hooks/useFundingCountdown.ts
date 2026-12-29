import { useLayoutEffect, useState } from 'react';

function formatCountdown(nextFundingTime?: number | null) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const diff =
    nextFundingTime && nextFundingTime > now
      ? nextFundingTime - now
      : hour - (now % hour);
  const minutes = Math.floor(diff / 60_000);
  const seconds = Math.floor((diff % 60_000) / 1000);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// Count down to the provided funding settlement, or the next full UTC hour.
export function useFundingCountdown(
  nextFundingTime?: number | null,
  // While disabled the countdown keeps its last value and stops ticking.
  { enabled = true }: { enabled?: boolean } = {},
) {
  const [countdown, setCountdown] = useState(() =>
    enabled ? formatCountdown(nextFundingTime) : '00:00',
  );

  // Catch up before the first paint after returning to the tab.
  useLayoutEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const updateCountdown = () =>
      setCountdown(formatCountdown(nextFundingTime));

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [enabled, nextFundingTime]);

  return countdown;
}
