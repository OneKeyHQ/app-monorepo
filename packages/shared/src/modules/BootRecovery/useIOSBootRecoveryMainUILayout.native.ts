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
  navigation,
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

  const shouldReportRef = useRef(false);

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

  // Reuse the cached owning main JS runtime generation so later mounts or
  // refocuses in an older JS host during reload never claim a replacement
  // host's generation. Runs in useLayoutEffect so disable/unmount revokes
  // readiness synchronously on React commit.
  useLayoutEffect(() => {
    if (!isLayoutTracked) {
      revokeActiveToken();
      hasRealLayoutRef.current = false;
      generationRef.current = null;
      return undefined;
    }
    let cancelled = false;
    void BootRecovery.getRuntimeGeneration('main')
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

  // Focus/canReport, inherited visibility, direct navigation focus/blur, and
  // AppState gate reporting and listener lifetime while preserving layout
  // evidence and the owning generation. Direct navigation listeners revoke
  // synchronously on blur even under freezeOnBlur without a React commit.
  useLayoutEffect(() => {
    let appStateSubscription:
      | ReturnType<typeof AppState.addEventListener>
      | undefined;

    const updateVisibility = (visible: boolean) => {
      shouldReportRef.current = visible;
      if (!visible) {
        appStateSubscription?.remove();
        appStateSubscription = undefined;
        revokeActiveToken();
        return;
      }
      if (!appStateSubscription) {
        appStateSubscription = AppState.addEventListener(
          'change',
          (nextState) => {
            if (nextState === 'active') {
              reportIfReadyRef.current();
            }
          },
        );
      }
      reportIfReadyRef.current();
    };

    if (!shouldReport) {
      updateVisibility(false);
      return undefined;
    }

    if (!navigation) {
      updateVisibility(true);
      return () => {
        updateVisibility(false);
      };
    }

    if (
      typeof navigation.addListener !== 'function' ||
      typeof navigation.isFocused !== 'function'
    ) {
      updateVisibility(false);
      return undefined;
    }

    updateVisibility(Boolean(navigation.isFocused()));
    const unsubscribeFocus = navigation.addListener('focus', () => {
      updateVisibility(Boolean(navigation.isFocused?.()));
    });
    const unsubscribeBlur = navigation.addListener('blur', () => {
      updateVisibility(false);
    });

    return () => {
      unsubscribeFocus();
      unsubscribeBlur();
      updateVisibility(false);
    };
  }, [navigation, revokeActiveToken, shouldReport]);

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
