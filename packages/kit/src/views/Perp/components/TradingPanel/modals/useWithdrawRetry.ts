import { useEffect, useRef, useState } from 'react';

import { Toast } from '@onekeyhq/components';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';

export function useWithdrawRetry({
  scopeKey,
  routeReady,
  routeFailed,
  enabled,
  ready,
  errorMessage,
  retryRoute,
  retryFee,
  retryReserve,
}: {
  scopeKey: string;
  routeReady: boolean;
  routeFailed?: boolean;
  enabled: boolean;
  ready: boolean;
  errorMessage: string;
  // False stops checks for a route that changed or could not be confirmed.
  retryRoute: () => Promise<boolean>;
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
    routeFailed || (routeReady && (retryFee || retryReserve)),
  );

  useEffect(() => {
    notified.current = false;
    setRetryingScope(undefined);
    return () => {
      retryInFlight.current = undefined;
    };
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
      if (!(await retryRoute())) return;
      if (retryInFlight.current !== request) return;
      await Promise.allSettled([retryFee?.(), retryReserve?.()]);
    } finally {
      if (retryInFlight.current === request) {
        retryInFlight.current = undefined;
        setRetryingScope(undefined);
      }
    }
  };

  return { showRetry: enabled && (failed || isRetrying), isRetrying, retry };
}
