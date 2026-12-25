import { memo, useLayoutEffect, useMemo } from 'react';

import { AppState } from 'react-native';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useJotaiContextRootStore } from '@onekeyhq/kit/src/states/jotai/utils/useJotaiContextRootStore';
import {
  EJotaiContextStoreNames,
  perpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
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
  isCurrentPerpsPositionSession,
  perpsActivePositionAtom,
  perpsResumePositionsAtom,
} from '../../states/jotai/contexts/hyperliquid/atoms';

import { isPerpsAccountAddressMatched } from './utils/accountScopedData';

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
    const resume = perpsResumePositionsAtom();
    const account = perpsActiveAccountAtom.atom();
    const owns = (address: string | undefined) =>
      isPerpsAccountAddressMatched({
        activeAccountAddress: jotaiDefaultStore.get(account).accountAddress,
        dataAccountAddress: address,
      });
    // Home can select a wallet directly via the background service. Forget A
    // even if B switches back to A before another position frame arrives.
    const unsubscribe = jotaiDefaultStore.sub(account, () => {
      const previous = store.get(resume);
      if (previous && !owns(previous.owner)) store.set(resume, undefined);
    });
    const invalidate = () => {
      backgrounded = true;
      // Read the store before invalidating it. A close or reversal may not
      // have rendered yet. Repeated backgrounding can span a single refresh.
      const live = store.get(perpsActivePositionAtom());
      if (
        live.accountAddress &&
        isCurrentPerpsPositionSession(live.positionSession)
      ) {
        store.set(
          resume,
          owns(live.accountAddress)
            ? { owner: live.accountAddress, positions: live.activePositions }
            : undefined,
        );
      }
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
      unsubscribe();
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
