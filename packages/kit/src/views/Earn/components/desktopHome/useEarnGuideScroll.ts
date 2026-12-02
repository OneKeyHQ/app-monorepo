import { useEffect, useLayoutEffect, useRef } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { shouldCollapseGuideOnScroll } from './earnGuideScroll';
import { earnGuideStore } from './earnGuideStore';

import type { IEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';

export function useEarnGuideScroll({
  currentScope,
  isActive,
  selectorGuard,
  onRegister,
}: {
  currentScope: string;
  isActive: boolean;
  selectorGuard: IEarnGuideSelectorGuard;
  onRegister?: (handler: ((offset: number) => void) | null) => void;
}) {
  const state = useRef({ currentScope, isActive, selectorGuard });
  useLayoutEffect(() => {
    state.current = { currentScope, isActive, selectorGuard };
  }, [currentScope, isActive, selectorGuard]);
  useEffect(() => {
    if (!platformEnv.isDesktop || !onRegister) return undefined;
    onRegister((offset) => {
      const snapshot = earnGuideStore.getSnapshot();
      const current = state.current;
      if (
        current.selectorGuard.isCurrent() &&
        shouldCollapseGuideOnScroll({
          active: current.isActive,
          offset,
          currentScope: current.currentScope,
          live: snapshot.live,
          saved: snapshot.saved,
          previewStep: snapshot.previewStep,
        })
      ) {
        earnGuideStore.setCollapsed(current.currentScope, true);
      }
    });
    return () => onRegister(null);
  }, [onRegister]);
}
