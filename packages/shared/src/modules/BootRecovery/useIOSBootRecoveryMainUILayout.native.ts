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
}: IUseIOSBootRecoveryMainUILayoutParams):
  | ((event: IBootRecoveryLayoutEvent) => void)
  | undefined {
  const generationRef = useRef<number | null>(null);
  const hasRealLayoutRef = useRef(false);
  const isAvailable =
    Platform.OS === 'ios' && BootRecovery.isIOSLifecycleCoordinatorAvailable();
  const isActive = isAvailable && enabled;

  const reportIfReady = useCallback(() => {
    if (!isActive || !hasRealLayoutRef.current) {
      return;
    }
    const gen = generationRef.current;
    if (typeof gen !== 'number' || gen <= 0) {
      return;
    }
    void BootRecovery.reportMainUIReady(source, true, gen).catch(
      () => undefined,
    );
  }, [isActive, source]);

  useEffect(() => {
    if (!isActive) {
      hasRealLayoutRef.current = false;
      return undefined;
    }
    let cancelled = false;
    void BootRecovery.getRuntimeGeneration()
      .then((gen) => {
        if (cancelled) return;
        generationRef.current = gen;
        reportIfReady();
      })
      .catch(() => undefined);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        reportIfReady();
      }
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [isActive, reportIfReady]);

  const handleLayout = useCallback(
    (event: IBootRecoveryLayoutEvent) => {
      if (!isActive) {
        return;
      }
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        hasRealLayoutRef.current = true;
        reportIfReady();
      }
    },
    [isActive, reportIfReady],
  );

  return isActive ? handleLayout : undefined;
}
