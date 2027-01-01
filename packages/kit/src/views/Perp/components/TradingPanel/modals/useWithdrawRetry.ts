import { useEffect, useRef, useState } from 'react';

import { Toast } from '@onekeyhq/components';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';

export function useWithdrawRetry({
  scopeKey,
  modeScopeKey = scopeKey,
  routeReady,
  routeFailed,
  modeFailed = false,
  modeLoading = false,
  enabled,
  ready,
  errorMessage,
  retryRoute,
  retryFee,
  retryReserve,
}: {
  scopeKey: string;
  modeScopeKey?: string;
  routeReady: boolean;
  routeFailed?: boolean;
  modeFailed?: boolean;
  modeLoading?: boolean;
  enabled: boolean;
  ready: boolean;
  errorMessage: string;
  // False stops checks for a route that changed or could not be confirmed.
  retryRoute: () => Promise<boolean>;
  retryFee?: () => Promise<void>;
  retryReserve?: () => Promise<void>;
}) {
  const focused = useRouteIsFocusedWhenEnabled({ enabled });
  const notification = useRef<'initial' | 'retry' | 'shown'>('initial');
  const retryInFlight = useRef<symbol | undefined>(undefined);
  const [retryingScope, setRetryingScope] = useState<string>();
  const isRetrying = retryingScope === scopeKey;
  // Speculative checks can fail before we know if the route even needs them.
  const routeOrFeeFailed = Boolean(
    routeFailed || (routeReady && (retryFee || retryReserve)),
  );
  const failed = routeOrFeeFailed || modeFailed;

  useEffect(() => {
    notification.current = 'initial';
  }, [modeScopeKey]);

  useEffect(() => {
    // A manual mode retry belongs to the account and destination even if
    // refreshing the route invalidates the previous fee checks.
    if (notification.current === 'shown') notification.current = 'initial';
    setRetryingScope(undefined);
    return () => {
      retryInFlight.current = undefined;
    };
  }, [scopeKey]);

  useEffect(() => {
    // A background refresh can temporarily clear a failure while still pending.
    // A route switch can clear isRetrying before the mode lookup settles.
    if (ready) {
      notification.current = 'initial';
    } else if (
      enabled &&
      focused &&
      !isRetrying &&
      notification.current !== 'shown' &&
      (routeOrFeeFailed ||
        (modeFailed && !modeLoading && notification.current === 'retry'))
    ) {
      notification.current = 'shown';
      Toast.error({ title: errorMessage });
    }
  }, [
    scopeKey,
    enabled,
    ready,
    focused,
    routeOrFeeFailed,
    modeFailed,
    modeLoading,
    isRetrying,
    errorMessage,
  ]);

  const retry = async () => {
    if (!enabled || !failed || retryInFlight.current) return;
    const request = Symbol('withdrawRetry');
    retryInFlight.current = request;
    notification.current = modeFailed ? 'retry' : 'initial';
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
