import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import { isSwapTwapOrderEnded } from '@onekeyhq/shared/src/utils/swapTwapUtils';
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
    const wake = () => {
      const current = boundaries.get(at);
      if (current?.listeners !== listeners) return;
      const now = Date.now();
      // A timer can fire before the wall clock advances. Keep the subscription
      // alive until the deadline, even if React would skip the same timestamp.
      if (now < at) {
        current.timer = setTimeout(wake, at - now);
        return;
      }
      boundaries.delete(at);
      for (const update of listeners) update(now);
    };
    boundary = {
      timer: setTimeout(wake, Math.max(0, at - Date.now())),
      listeners,
    };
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
  const enabled = orders.length > 0;
  const refresh = useCallback(() => {
    if (enabled) setNowMs(Date.now());
  }, [enabled]);
  // A blur can precede the initial order response. Keep observing transitions
  // while loading so that the first return to the window also resyncs.
  const handlers = useMemo(() => ({ onActiveFromBlur: refresh }), [refresh]);
  useHandleAppStateActive(refresh, handlers);
  useInterval(refresh, enabled && showCountdown ? 10_000 : undefined);

  useLayoutEffect(() => {
    refresh();
  }, [orders, refresh]);

  useEffect(() => {
    if (!enabled) return;
    // Midnight can fall between rendering a dated reminder and this effect.
    let next = new Date(nowMs).setHours(24, 0, 0, 0);
    for (const order of orders) {
      const parts = isSwapTwapOrderEnded(order.lastState?.status)
        ? []
        : (order.lastState?.parts ?? []);
      for (const part of parts) {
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
