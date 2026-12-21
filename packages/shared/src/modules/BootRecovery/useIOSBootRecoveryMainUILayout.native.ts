import { useCallback, useLayoutEffect, useRef } from 'react';

import { AppState, Platform } from 'react-native';

import BootRecovery from './index.native';
import { useIOSBootRecoveryMainUIVisibility } from './iosBootRecoveryVisibilityContext';

import type {
  IBootRecoveryLayoutEvent,
  IUseIOSBootRecoveryMainUILayoutParams,
} from './useIOSBootRecoveryMainUILayout';

let nextSourceTokenSeq = 0;

function mintSourceToken(source: string): string {
  nextSourceTokenSeq += 1;
  return `${source}#${nextSourceTokenSeq}`;
}

export function useIOSBootRecoveryMainUILayout({
  source,
  enabled = true,
  canReport = true,
}: IUseIOSBootRecoveryMainUILayoutParams):
  | ((event: IBootRecoveryLayoutEvent) => void)
  | undefined {
  const generationRef = useRef<number | null>(null);
  const hasRealLayoutRef = useRef(false);
  const activeTokenRef = useRef<string | null>(null);
  const isInheritedVisible = useIOSBootRecoveryMainUIVisibility();
  const isAvailable =
    Platform.OS === 'ios' && BootRecovery.isIOSLifecycleCoordinatorAvailable();
  const isLayoutTracked = isAvailable && enabled;
  const shouldReport = isLayoutTracked && canReport && isInheritedVisible;

  const shouldReportRef = useRef(shouldReport);
  shouldReportRef.current = shouldReport;

  const revokeActiveToken = useCallback(() => {
    const token = activeTokenRef.current;
    if (!token) {
      return;
    }
    activeTokenRef.current = null;
    const gen = generationRef.current;
    if (typeof gen !== 'number' || gen <= 0) {
      return;
    }
    void BootRecovery.revokeMainUIReady(gen, token).catch(() => undefined);
  }, []);

  const reportIfReady = useCallback(() => {
    if (!shouldReportRef.current || !hasRealLayoutRef.current) {
      return;
    }
    const gen = generationRef.current;
    if (typeof gen !== 'number' || gen <= 0) {
      return;
    }
    const token = activeTokenRef.current ?? mintSourceToken(source);
    activeTokenRef.current = token;
    void BootRecovery.reportMainUIReady(source, true, gen, token).catch(
      () => undefined,
    );
  }, [source]);

  const reportIfReadyRef = useRef(reportIfReady);
  reportIfReadyRef.current = reportIfReady;

  // Bind runtime generation once per tracked mounted surface so a late
  // callback or refocus from an older JS runtime can never claim a newer
  // replacement host's generation. Runs in useLayoutEffect so disable/unmount
  // revokes readiness synchronously on React commit rather than waiting for
  // passive effects (which may never run if JS stalls right after commit).
  useLayoutEffect(() => {
    if (!isLayoutTracked) {
      revokeActiveToken();
      hasRealLayoutRef.current = false;
      generationRef.current = null;
      return undefined;
    }
    let cancelled = false;
    void BootRecovery.getRuntimeGeneration()
      .then((gen) => {
        if (cancelled) return;
        generationRef.current = gen;
        reportIfReadyRef.current();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      revokeActiveToken();
      hasRealLayoutRef.current = false;
      generationRef.current = null;
    };
  }, [isLayoutTracked, revokeActiveToken]);

  // Focus/canReport and AppState only gate reporting and listener lifetime;
  // they preserve both layout evidence and the originally captured generation,
  // while revoking the active visibility token synchronously on commit during
  // blur/disable/unmount so a disappearing surface cannot keep a prior
  // readiness latch alive.
  useLayoutEffect(() => {
    if (!shouldReport) {
      revokeActiveToken();
      return undefined;
    }
    reportIfReady();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        reportIfReady();
      }
    });

    return () => {
      subscription.remove();
      revokeActiveToken();
    };
  }, [shouldReport, reportIfReady, revokeActiveToken]);

  const handleLayout = useCallback(
    (event: IBootRecoveryLayoutEvent) => {
      if (!isLayoutTracked) {
        return;
      }
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        hasRealLayoutRef.current = true;
        reportIfReady();
      } else {
        hasRealLayoutRef.current = false;
        revokeActiveToken();
      }
    },
    [isLayoutTracked, reportIfReady, revokeActiveToken],
  );

  return isLayoutTracked ? handleLayout : undefined;
}
