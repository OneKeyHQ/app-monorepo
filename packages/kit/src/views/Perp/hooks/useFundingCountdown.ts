import { useLayoutEffect, useState } from 'react';

// Count down to the provided funding settlement, or the next full UTC hour.
export function useFundingCountdown(
  nextFundingTime?: number | null,
  // While disabled the countdown keeps its last value and stops ticking.
  { enabled = true }: { enabled?: boolean } = {},
) {
  const [countdown, setCountdown] = useState('00:00');

  // A layout effect: the render that resumes the countdown never paints its old value.
  useLayoutEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const updateCountdown = () => {
      const now = new Date();
      const nextHour = new Date(now);
      nextHour.setUTCHours(nextHour.getUTCHours() + 1, 0, 0, 0);
      const resolvedNextFundingTime =
        nextFundingTime && nextFundingTime > now.getTime()
          ? nextFundingTime
          : nextHour.getTime();

      const diff = resolvedNextFundingTime - now.getTime();
      const minutes = Math.floor(diff / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);

      setCountdown(
        `${minutes.toString().padStart(2, '0')}:${seconds
          .toString()
          .padStart(2, '0')}`,
      );
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [enabled, nextFundingTime]);

  return countdown;
}
