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

import {
  ProviderJotaiContextHyperliquid,
  beginPerpsPositionSession,
  emptyPerpsPositions,
  getPerpsPositionSession,
  perpsActivePositionAtom,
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
    const invalidate = () => {
      backgrounded = true;
      beginPerpsPositionSession();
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
