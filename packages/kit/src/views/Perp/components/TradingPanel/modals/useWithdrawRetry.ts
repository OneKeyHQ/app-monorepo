import { useEffect, useRef, useState } from 'react';

import { Toast } from '@onekeyhq/components';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';

export function useWithdrawRetry({
  scopeKey,
  routeReady,
  enabled,
  ready,
  errorMessage,
  retryRoute,
  retryFee,
  retryReserve,
}: {
  scopeKey: string;
  routeReady: boolean;
  enabled: boolean;
  ready: boolean;
  errorMessage: string;
  retryRoute?: () => Promise<void>;
  retryFee?: () => Promise<void>;
  retryReserve?: () => Promise<void>;
}) {
  const focused = useRouteIsFocusedWhenEnabled({ enabled });
  const notified = useRef(false);
  const retryInFlight = useRef<symbol | undefined>(undefined);
  const [retryingScope, setRetryingScope] = useState<string>();
  const isRetrying = retryingScope === scopeKey;
  // Speculative checks can fail before we know if the route even needs them.
  const failed = Boolean(
    retryRoute || (routeReady && (retryFee || retryReserve)),
  );

  useEffect(() => {
    notified.current = false;
    retryInFlight.current = undefined;
    setRetryingScope(undefined);
  }, [scopeKey]);

  useEffect(() => {
    // A background refresh can temporarily clear a failure while still pending.
    // Only successful validation or an explicit retry rearms the toast.
    if (ready) {
      notified.current = false;
    } else if (
      enabled &&
      focused &&
      failed &&
      !isRetrying &&
      !notified.current
    ) {
      notified.current = true;
      Toast.error({ title: errorMessage });
    }
  }, [scopeKey, enabled, ready, focused, failed, isRetrying, errorMessage]);

  const retry = async () => {
    if (!enabled || !failed || retryInFlight.current) return;
    const request = Symbol('withdrawRetry');
    retryInFlight.current = request;
    notified.current = false;
    setRetryingScope(scopeKey);
    try {
      await Promise.allSettled([
        retryRoute?.(),
        routeReady ? retryFee?.() : undefined,
        routeReady ? retryReserve?.() : undefined,
      ]);
    } finally {
      if (retryInFlight.current === request) {
        retryInFlight.current = undefined;
        setRetryingScope(undefined);
      }
    }
  };

  return { showRetry: enabled && (failed || isRetrying), isRetrying, retry };
}
