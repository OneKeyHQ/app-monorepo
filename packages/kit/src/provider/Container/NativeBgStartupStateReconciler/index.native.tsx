import { useEffect } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EAtomNames } from '@onekeyhq/kit-bg/src/states/jotai/atomNames';
import { jotaiUpdateFromUiByBgBroadcast } from '@onekeyhq/kit-bg/src/states/jotai/jotaiInitFromUi';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';

export const NATIVE_BG_STARTUP_RECONCILE_DELAY_MS = 5000;

const STARTUP_RECONCILE_ATOM_NAMES = [EAtomNames.localDbOpenErrorAtom];

async function reconcileNativeBgStartupStates() {
  const { states } = await backgroundApiProxy.getAtomStates(
    STARTUP_RECONCILE_ATOM_NAMES,
  );

  await Promise.all(
    STARTUP_RECONCILE_ATOM_NAMES.map(async (name) => {
      if (!Object.prototype.hasOwnProperty.call(states, name)) {
        return;
      }
      await jotaiUpdateFromUiByBgBroadcast({
        $$isFromBgStatesSyncBroadcast: true,
        name,
        payload: states[name],
      });
    }),
  );
}

export function NativeBgStartupStateReconciler() {
  useEffect(() => {
    if (!platformEnv.enableNativeBackgroundThread) {
      return undefined;
    }

    // Delay the targeted reconciliation until after the cold-start critical
    // path. The RPC waits for bg readiness if the runtime is still starting.
    const timer = setTimeout(() => {
      void reconcileNativeBgStartupStates().catch((error: unknown) => {
        defaultLogger.app.error.log(
          `[NativeBgStartupStateReconciler] ${
            (error as Error)?.message || String(error)
          }`,
        );
      });
    }, NATIVE_BG_STARTUP_RECONCILE_DELAY_MS);

    // The native bg runtime receives no AppState events: relay visibility so
    // availability snapshots flush on hidden and native privacy-chain actors
    // pause/resume cleanly and refresh OS proxy settings. Reconcile initial
    // state on mount so Android Activity recreation after Back-button exit
    // clears any stale paused flag left in the surviving bg runtime.
    void backgroundApiProxy.serviceApp?.setPrivacyChainVisibility?.(
      getCurrentVisibilityState(),
    );
    const unsubscribeVisibility = onVisibilityStateChange((visible) => {
      void backgroundApiProxy.serviceApp?.setPrivacyChainVisibility?.(visible);
      if (!visible) {
        void backgroundApiProxy.serviceApp?.flushAvailabilitySnapshotOnHidden?.();
      }
    });

    return () => {
      clearTimeout(timer);
      unsubscribeVisibility();
    };
  }, []);

  return null;
}
