import { useCallback, useEffect, useRef } from 'react';

import { AppState, Platform } from 'react-native';

import BootRecovery from './index.native';

import type {
  IBootRecoveryLayoutEvent,
  IUseIOSBootRecoveryMainUILayoutParams,
} from './useIOSBootRecoveryMainUILayout';

export function useIOSBootRecoveryMainUILayout({
  source,
  enabled = true,
  canReport = true,
}: IUseIOSBootRecoveryMainUILayoutParams):
  | ((event: IBootRecoveryLayoutEvent) => void)
  | undefined {
  const generationRef = useRef<number | null>(null);
  const hasRealLayoutRef = useRef(false);
  const isAvailable =
    Platform.OS === 'ios' && BootRecovery.isIOSLifecycleCoordinatorAvailable();
  const isLayoutTracked = isAvailable && enabled;
  const shouldReport = isLayoutTracked && canReport;

  const reportIfReady = useCallback(() => {
    if (!shouldReport || !hasRealLayoutRef.current) {
      return;
    }
    const gen = generationRef.current;
    if (typeof gen !== 'number' || gen <= 0) {
      return;
    }
    void BootRecovery.reportMainUIReady(source, true, gen).catch(
      () => undefined,
    );
  }, [shouldReport, source]);

  const reportIfReadyRef = useRef(reportIfReady);
  reportIfReadyRef.current = reportIfReady;

  // Bind runtime generation once per tracked mounted surface so a late
  // callback or refocus from an older JS runtime can never claim a newer
  // replacement host's generation.
  useEffect(() => {
    if (!isLayoutTracked) {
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
      hasRealLayoutRef.current = false;
      generationRef.current = null;
    };
  }, [isLayoutTracked]);

  // Focus/canReport and AppState only gate reporting and listener lifetime;
  // they preserve both layout evidence and the originally captured generation.
  useEffect(() => {
    if (!shouldReport) {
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
    };
  }, [shouldReport, reportIfReady]);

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
      }
    },
    [isLayoutTracked, reportIfReady],
  );

  return isLayoutTracked ? handleLayout : undefined;
}
