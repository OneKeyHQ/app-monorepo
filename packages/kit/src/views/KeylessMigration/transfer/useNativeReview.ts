import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useIsFocused } from '@react-navigation/native';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  EAppEventBusNames,
  type IAppEventBusPayload,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

const confirmations = EAppEventBusNames.KeylessMigrationTokenConfirmations;

// The fee page and the result page can both start a review for the same
// plan. A late response or cleanup only belongs to the page that started it.
export function useNativeReview(planId: string) {
  const focused = useIsFocused();
  const pending = useRef<string | undefined>(undefined);
  const [remaining, setRemaining] = useState<number>();
  const interrupt = useCallback(() => {
    const reviewRequestId = pending.current;
    if (!reviewRequestId) return;
    pending.current = undefined;
    setRemaining(undefined);
    void backgroundApiProxy.serviceKeylessMigration
      .pauseMigration({ planId, reviewRequestId })
      .catch(() => undefined);
  }, [planId]);

  useLayoutEffect(() => {
    if (!focused) return;
    const update = (event: IAppEventBusPayload[typeof confirmations]) => {
      if (pending.current && pending.current === event.reviewRequestId)
        setRemaining(event.remaining);
    };
    appEventBus.on(confirmations, update);
    if (platformEnv.isRuntimeBrowser)
      window.addEventListener('pagehide', interrupt);
    return () => {
      appEventBus.off(confirmations, update);
      if (platformEnv.isRuntimeBrowser)
        window.removeEventListener('pagehide', interrupt);
      interrupt();
    };
  }, [focused, interrupt]);

  const prepare = useCallback(
    async (params: {
      selectedItemIds: string[];
      signOnly: boolean;
      risksOnly?: boolean;
    }) => {
      if (!focused || pending.current) return undefined;
      const reviewRequestId = generateUUID();
      pending.current = reviewRequestId;
      setRemaining(0);
      try {
        const review =
          await backgroundApiProxy.serviceKeylessMigration.prepareMigrationNativeReview(
            { ...params, planId, reviewRequestId },
          );
        return pending.current === reviewRequestId ? review : undefined;
      } catch (error) {
        if (pending.current === reviewRequestId) throw error;
        return undefined;
      } finally {
        if (pending.current === reviewRequestId) {
          pending.current = undefined;
          setRemaining(undefined);
        }
      }
    },
    [focused, planId],
  );
  return { prepare, interrupt, preparing: remaining !== undefined, remaining };
}
