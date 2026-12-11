import { useCallback, useEffect, useSyncExternalStore } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { createDesktopBorrowMarketsStore } from './desktopBorrowMarketsStore';

const store = createDesktopBorrowMarketsStore(
  () => backgroundApiProxy.serviceStaking.getBorrowMarketsStrict(),
  timerUtils.getTimeDurationMs({ minute: 3 }),
  {
    getCurrent: () => getCurrentVisibilityState({ ignoreDesktopFocus: true }),
    subscribe: (listener) =>
      onVisibilityStateChange(listener, { ignoreDesktopFocus: true }),
  },
);

export const getDesktopBorrowMarketsSnapshot = store.getSnapshot;

export function useDesktopBorrowMarkets({
  isActive,
  enabled,
}: {
  isActive: boolean;
  enabled: boolean;
}) {
  const isEnabled = Boolean(enabled && !platformEnv.isNative);
  const isFocused = useRouteIsFocusedWhenEnabled({ enabled: isEnabled });
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  useEffect(() => {
    if (isEnabled && isActive && isFocused) return store.activate();
    return undefined;
  }, [isEnabled, isActive, isFocused]);
  const retry = useCallback(
    () => (isEnabled ? store.retry() : Promise.resolve(false)),
    [isEnabled],
  );
  return { ...(isEnabled ? snapshot : store.getServerSnapshot()), retry };
}
