import { memo, useLayoutEffect, useMemo } from 'react';

import { AppState } from 'react-native';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useJotaiContextRootStore } from '@onekeyhq/kit/src/states/jotai/utils/useJotaiContextRootStore';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import {
  ProviderJotaiContextHyperliquid,
  beginPerpsPositionSession,
  emptyPerpsPositions,
  getPerpsPositionSession,
  perpsActivePositionAtom,
  perpsResumeSnapshotAtom,
} from '../../states/jotai/contexts/hyperliquid/atoms';

export function usePerpsContextStoreInitData() {
  const data = useMemo(
    () => ({
      storeName: EJotaiContextStoreNames.perps,
    }),
    [],
  );
  return data;
}

export const PerpsRootProvider = memo(() => {
  const data = usePerpsContextStoreInitData();
  const store = useJotaiContextRootStore(data);
  useLayoutEffect(() => {
    if (!platformEnv.isNative) return;
    let backgrounded = false;
    let backgroundAt = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const clearPreview = () => store.set(perpsResumeSnapshotAtom(), undefined);
    const invalidate = () => {
      clearTimeout(expiry);
      backgroundAt = Date.now();
      const previous = store.get(perpsActivePositionAtom());
      backgrounded = true;
      beginPerpsPositionSession();
      store.set(
        perpsResumeSnapshotAtom(),
        previous.accountAddress
          ? {
              accountAddress: previous.accountAddress,
              activePositions: previous.activePositions,
            }
          : undefined,
      );
      store.set(perpsActivePositionAtom(), emptyPerpsPositions);
    };
    const requestSnapshot = () => {
      const session = getPerpsPositionSession();
      if (session !== undefined) {
        void backgroundApiProxy.serviceHyperliquidSubscription.requestPositionSnapshot(
          session,
        );
      }
    };
    if (
      AppState.currentState === 'background' ||
      AppState.currentState === 'inactive'
    ) {
      invalidate();
    } else {
      requestSnapshot();
    }
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background' && !backgrounded) invalidate();
      if (state === 'active' && backgrounded) {
        backgrounded = false;
        if (
          Date.now() - backgroundAt >
          HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS
        ) {
          clearPreview();
        } else if (store.get(perpsResumeSnapshotAtom())) {
          expiry = setTimeout(clearPreview, 2000);
        }
        requestSnapshot();
      }
    });
    const onConnection = ({
      data: { status },
    }: {
      data: { status: string };
    }) => {
      if (status === 'connected' && !backgrounded) requestSnapshot();
    };
    appEventBus.on(EAppEventBusNames.HyperliquidConnectionChange, onConnection);
    return () => {
      clearTimeout(expiry);
      clearPreview();
      listener.remove();
      appEventBus.off(
        EAppEventBusNames.HyperliquidConnectionChange,
        onConnection,
      );
    };
  }, [store]);
  return <ProviderJotaiContextHyperliquid store={store} />;
});
PerpsRootProvider.displayName = 'PerpsRootProvider';
