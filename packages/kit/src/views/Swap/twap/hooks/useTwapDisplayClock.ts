import { useCallback, useEffect, useLayoutEffect, useState } from 'react';

import { startOfTomorrow } from 'date-fns';

import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import { ESwapTwapPartStatus } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

// A transparent modal and the list behind it must advance in one render.
// Share only the wake-up time, never orders or funding data.
type IClockListener = (now: number) => void;
const boundaries = new Map<
  number,
  { timer: ReturnType<typeof setTimeout>; listeners: Set<IClockListener> }
>();

function subscribeToBoundary(at: number, listener: IClockListener) {
  let boundary = boundaries.get(at);
  if (!boundary) {
    const listeners = new Set<IClockListener>();
    const timer = setTimeout(
      () => {
        boundaries.delete(at);
        const now = Date.now();
        for (const update of listeners) update(now);
      },
      Math.max(0, at - Date.now()),
    );
    boundary = { timer, listeners };
    boundaries.set(at, boundary);
  }
  boundary.listeners.add(listener);
  return () => {
    boundary.listeners.delete(listener);
    if (!boundary.listeners.size && boundaries.get(at) === boundary) {
      clearTimeout(boundary.timer);
      boundaries.delete(at);
    }
  };
}

// A snapshot can stay unchanged across multiple windows, even while offline.
// Wake once for the whole list, independently of order and funding requests.
export function useTwapDisplayClock(
  orders: ISwapTwapLocalOrder[],
  showCountdown = false,
) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const refresh = useCallback(() => setNowMs(Date.now()), []);
  const enabled = orders.length > 0;
  useHandleAppStateActive(enabled ? refresh : undefined);
  useInterval(refresh, enabled && showCountdown ? 10_000 : undefined);

  useLayoutEffect(() => {
    if (enabled) refresh();
  }, [enabled, orders, refresh]);

  useEffect(() => {
    if (!enabled) return;
    // At midnight a dated reminder can become a time-only reminder.
    let next = startOfTomorrow().getTime();
    for (const order of orders) {
      for (const part of order.lastState?.parts ?? []) {
        if (
          part.status === ESwapTwapPartStatus.PENDING ||
          part.status === ESwapTwapPartStatus.OPEN
        ) {
          const start = part.validFrom * 1000;
          const end = (part.validTo + 1) * 1000;
          if (start > nowMs) next = Math.min(next, start);
          else if (end > nowMs) next = Math.min(next, end);
        }
      }
    }
    return subscribeToBoundary(next, setNowMs);
  }, [enabled, nowMs, orders]);

  return nowMs;
}
