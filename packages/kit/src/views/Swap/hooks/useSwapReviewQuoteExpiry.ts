import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

const MAX_TIMER_DELAY = 2_147_483_647;

export function useSwapReviewQuoteExpiry({
  enabled,
  quoteResult,
  expiredTime,
  absoluteDeadline,
  expiryKey,
  ready,
}: {
  enabled: boolean;
  quoteResult?: IFetchQuoteResult;
  expiredTime?: number;
  absoluteDeadline?: number;
  expiryKey?: string;
  ready: boolean;
}) {
  const expiryRef = useRef<
    | {
        key: string | IFetchQuoteResult;
        deadline?: number;
        absoluteDeadline?: number;
        confirmed?: boolean;
      }
    | undefined
  >(undefined);
  const [expired, setExpired] = useState(false);
  const [revision, setRevision] = useState(0);

  useLayoutEffect(() => {
    if (!enabled || !quoteResult || !ready) {
      return;
    }
    const key = expiryKey ?? quoteResult;
    if (
      expiryRef.current?.key === key &&
      expiryRef.current.absoluteDeadline === absoluteDeadline
    ) {
      return;
    }

    const duration = expiredTime;
    let deadline = absoluteDeadline;
    if (deadline === undefined && duration !== undefined) {
      deadline =
        Number.isFinite(duration) && duration > 0
          ? Date.now() + duration * 1000
          : Date.now();
      if (!Number.isFinite(deadline)) deadline = Date.now();
    }
    expiryRef.current = { key, deadline, absoluteDeadline };
    setExpired(deadline !== undefined && deadline <= Date.now());
    setRevision((value) => value + 1);
  }, [absoluteDeadline, enabled, expiredTime, expiryKey, quoteResult, ready]);

  const checkExpired = useCallback(() => {
    const expiry = expiryRef.current;
    const deadline = expiry?.deadline;
    const isExpired =
      (!expiry?.confirmed || expiry.absoluteDeadline !== undefined) &&
      deadline !== undefined &&
      Date.now() >= deadline;
    if (isExpired) {
      setExpired(true);
    }
    return isExpired;
  }, []);

  const confirmQuote = useCallback(() => {
    if (checkExpired()) return undefined;
    const expiry = expiryRef.current;
    if (!expiry) return () => {};
    // A second tap while the parent checks the region must still return a
    // working resume callback for this same deadline.
    if (!expiry.confirmed) {
      expiry.confirmed = true;
      setRevision((value) => value + 1);
    }
    return () => {
      if (expiryRef.current !== expiry || !expiry.confirmed) return;
      expiry.confirmed = false;
      checkExpired();
      setRevision((value) => value + 1);
    };
  }, [checkExpired]);

  // Keep the execution guard present without carrying a post-confirm deadline.
  const captureQuoteValidity = useCallback(() => () => true, []);

  useEffect(() => {
    const expiry = expiryRef.current;
    const deadline = expiry?.deadline;
    if (!enabled || !expiry || deadline === undefined) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      if (
        expiryRef.current !== expiry ||
        (expiry.confirmed && expiry.absoluteDeadline === undefined)
      )
        return;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        setExpired(true);
        return;
      }
      timer = setTimeout(schedule, Math.min(remaining, MAX_TIMER_DELAY));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled, revision]);

  const onAppActive = useCallback(() => {
    checkExpired();
  }, [checkExpired]);
  useHandleAppStateActive(enabled ? onAppActive : undefined);

  return {
    expired: enabled && expired,
    checkExpired,
    confirmQuote,
    captureQuoteValidity,
  };
}
