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

interface ITrackingState {
  generation: number | null;
  hasLayout: boolean;
  token: string | null;
  pendingGeneration: boolean;
  hasRetriedGeneration: boolean;
}

export function useIOSBootRecoveryMainUILayout({
  source,
  enabled = true,
  canReport = true,
  navigation,
}: IUseIOSBootRecoveryMainUILayoutParams):
  | ((event: IBootRecoveryLayoutEvent) => void)
  | undefined {
  const trackingRef = useRef<ITrackingState | null>(null);
  const isInheritedVisible = useIOSBootRecoveryMainUIVisibility();
  const isAvailable =
    Platform.OS === 'ios' && BootRecovery.isIOSLifecycleCoordinatorAvailable();
  const isLayoutTracked = isAvailable && enabled;
  const shouldReport = isLayoutTracked && canReport && isInheritedVisible;

  const shouldReportRef = useRef(false);

  const revokeActiveToken = useCallback(() => {
    const state = trackingRef.current;
    if (!state?.token) {
      return;
    }
    const { token, generation } = state;
    state.token = null;
    if (generation !== null) {
      void BootRecovery.revokeMainUIReady(generation, token).catch(
        () => undefined,
      );
    }
  }, []);

  const reportIfReadyRef = useRef<() => void>(() => undefined);

  const requestGenerationIfNeeded = useCallback(function fetchGeneration(
    state: ITrackingState,
  ) {
    if (
      trackingRef.current !== state ||
      state.pendingGeneration ||
      state.generation !== null
    ) {
      return;
    }
    state.pendingGeneration = true;
    void BootRecovery.getRuntimeGeneration('main')
      .catch(() => null)
      .then((gen) => {
        if (trackingRef.current !== state) {
          return;
        }
        state.pendingGeneration = false;
        if (typeof gen === 'number' && gen > 0) {
          state.generation = gen;
          reportIfReadyRef.current();
        } else if (
          shouldReportRef.current &&
          state.hasLayout &&
          !state.hasRetriedGeneration
        ) {
          state.hasRetriedGeneration = true;
          fetchGeneration(state);
        }
      });
  }, []);

  const reportIfReady = useCallback(() => {
    const state = trackingRef.current;
    if (!state || !shouldReportRef.current || !state.hasLayout) {
      return;
    }
    if (state.generation === null) {
      requestGenerationIfNeeded(state);
      return;
    }
    state.token ??= mintSourceToken(source);
    void BootRecovery.reportMainUIReady(
      source,
      true,
      state.generation,
      state.token,
    ).catch(() => undefined);
  }, [requestGenerationIfNeeded, source]);

  reportIfReadyRef.current = reportIfReady;

  // Reuse the cached owning main JS runtime generation so later mounts or
  // refocuses in an older JS host during reload never claim a replacement
  // host's generation. Runs in useLayoutEffect so disable/unmount revokes
  // readiness synchronously on React commit.
  useLayoutEffect(() => {
    if (!isLayoutTracked) {
      return undefined;
    }
    const state: ITrackingState = {
      generation: null,
      hasLayout: false,
      token: null,
      pendingGeneration: false,
      hasRetriedGeneration: false,
    };
    trackingRef.current = state;
    requestGenerationIfNeeded(state);

    return () => {
      if (trackingRef.current === state) {
        revokeActiveToken();
        trackingRef.current = null;
      }
    };
  }, [isLayoutTracked, requestGenerationIfNeeded, revokeActiveToken]);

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
      return () => updateVisibility(false);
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
      const state = trackingRef.current;
      if (!isLayoutTracked || !state) {
        return;
      }
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        state.hasLayout = true;
        reportIfReady();
      } else {
        state.hasLayout = false;
        revokeActiveToken();
      }
    },
    [isLayoutTracked, reportIfReady, revokeActiveToken],
  );

  return isLayoutTracked ? handleLayout : undefined;
}
