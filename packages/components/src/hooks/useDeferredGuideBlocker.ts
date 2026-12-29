import { useLayoutEffect } from 'react';

import { createHeldFlagStore } from '@onekeyhq/shared/src/utils/createHeldFlagStore';

const blockers = createHeldFlagStore();

export function acquireDeferredGuideBlocker(): () => void {
  return blockers.acquire();
}

export function useDeferredGuideBlocker(active: boolean) {
  useLayoutEffect(() => {
    if (active) return acquireDeferredGuideBlocker();
    return undefined;
  }, [active]);
}

export function useIsDeferredGuideBlocked() {
  return blockers.useIsHeld();
}
