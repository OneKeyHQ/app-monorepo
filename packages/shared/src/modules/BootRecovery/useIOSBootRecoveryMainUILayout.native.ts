import { useCallback, useLayoutEffect, useRef } from 'react';

import { AppState, Platform } from 'react-native';

import BootRecovery from './index.native';
import { useIOSBootRecoveryMainUIVisibility } from './iosBootRecoveryVisibilityContext';

import type {
  IBootRecoveryLayoutEvent,
  IUseIOSBootRecoveryMainUILayoutParams,
} from './useIOSBootRecoveryMainUILayout';

let nextTokenSeq = 0;

function mintToken(source: string, prefix = ''): string {
  nextTokenSeq += 1;
  return `${source}#${prefix}${nextTokenSeq}`;
}

interface ITrackingState {
  generation: number | null;
  hasLayout: boolean;
  token: string | null;
  activeOperationToken: string | null;
  pendingGeneration: boolean;
  hasRetriedGeneration: boolean;
}

export function useIOSBootRecoveryMainUILayout({
  source,
  enabled = true,
  canReport = true,
  navigation,
  operationControllerRef,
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
  const reportIfReadyRef = useRef<() => void>(() => undefined);

  const revokeActiveToken = useCallback(() => {
    const state = trackingRef.current;
    if (!state?.token) return;
    const { token, generation } = state;
    state.token = null;
    if (generation !== null) {
      void BootRecovery.revokeMainUIReady(generation, token).catch(
        () => undefined,
      );
    }
  }, []);

  const endActiveOperation = useCallback((shouldRepublish = false) => {
    const state = trackingRef.current;
    if (!state?.activeOperationToken) return;
    const { activeOperationToken, generation } = state;
    state.activeOperationToken = null;
    if (generation !== null) {
      void BootRecovery.endInteractiveOperation(
        generation,
        activeOperationToken,
      ).catch(() => undefined);
    }
    if (shouldRepublish) reportIfReadyRef.current();
  }, []);

  const beginInteractiveOperation = useCallback(
    ({ maxDurationMs }: { maxDurationMs: number }) => {
      const state = trackingRef.current;
      if (
        !state ||
        !shouldReportRef.current ||
        !state.hasLayout ||
        state.generation === null ||
        !state.token ||
        !Number.isFinite(maxDurationMs) ||
        maxDurationMs <= 0 ||
        !BootRecovery.isIOSInteractiveOperationAvailable()
      ) {
        return () => undefined;
      }
      endActiveOperation();
      const { generation, token: sourceToken } = state;
      // Transfer token ownership to native lease (which atomically revokes it)
      // so the subsequent canReport=false commit cannot race revokeMainUIReady.
      state.token = null;
      const operationToken = mintToken(source, 'op');
      state.activeOperationToken = operationToken;
      void BootRecovery.beginInteractiveOperation(
        generation,
        source,
        sourceToken,
        operationToken,
        maxDurationMs,
      )
        .catch(() => false)
        .then((accepted) => {
          if (accepted) return;
          void BootRecovery.revokeMainUIReady(generation, sourceToken).catch(
            () => undefined,
          );
          if (
            trackingRef.current === state &&
            state.activeOperationToken === operationToken
          ) {
            state.activeOperationToken = null;
          }
        });
      return () => {
        if (
          trackingRef.current === state &&
          state.activeOperationToken === operationToken
        ) {
          endActiveOperation(true);
        }
      };
    },
    [endActiveOperation, source],
  );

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
        if (trackingRef.current !== state) return;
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
    if (
      !state ||
      !shouldReportRef.current ||
      !state.hasLayout ||
      state.activeOperationToken
    ) {
      return;
    }
    if (state.generation === null) {
      requestGenerationIfNeeded(state);
      return;
    }
    state.token ??= mintToken(source);
    void BootRecovery.reportMainUIReady(
      source,
      true,
      state.generation,
      state.token,
    ).catch(() => undefined);
  }, [requestGenerationIfNeeded, source]);

  reportIfReadyRef.current = reportIfReady;

  // Bind cached owning main JS generation once per tracked mount; revoke
  // readiness and end any active operation synchronously on disable/unmount.
  useLayoutEffect(() => {
    if (!isLayoutTracked) return undefined;
    const state: ITrackingState = {
      generation: null,
      hasLayout: false,
      token: null,
      activeOperationToken: null,
      pendingGeneration: false,
      hasRetriedGeneration: false,
    };
    trackingRef.current = state;
    requestGenerationIfNeeded(state);

    return () => {
      if (trackingRef.current === state) {
        revokeActiveToken();
        endActiveOperation();
        trackingRef.current = null;
      }
    };
  }, [
    endActiveOperation,
    isLayoutTracked,
    requestGenerationIfNeeded,
    revokeActiveToken,
  ]);

  useLayoutEffect(() => {
    if (!operationControllerRef) return undefined;
    operationControllerRef.current = isLayoutTracked
      ? { beginInteractiveOperation }
      : null;
    return () => {
      operationControllerRef.current = null;
    };
  }, [beginInteractiveOperation, isLayoutTracked, operationControllerRef]);

  // Focus/canReport, inherited visibility, direct navigation focus/blur, and
  // AppState gate reporting and listener lifetime while preserving layout
  // evidence and owning generation. Direct blur listeners revoke synchronously
  // even under freezeOnBlur without a React commit.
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
      appStateSubscription ??= AppState.addEventListener(
        'change',
        (nextState) => {
          if (nextState === 'active') reportIfReadyRef.current();
        },
      );
      reportIfReadyRef.current();
    };

    if (!shouldReport) {
      if (!isInheritedVisible) endActiveOperation();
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
  }, [
    endActiveOperation,
    isInheritedVisible,
    navigation,
    revokeActiveToken,
    shouldReport,
  ]);

  const handleLayout = useCallback(
    (event: IBootRecoveryLayoutEvent) => {
      const state = trackingRef.current;
      if (!isLayoutTracked || !state) return;
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        state.hasLayout = true;
        reportIfReady();
      } else {
        state.hasLayout = false;
        revokeActiveToken();
        endActiveOperation();
      }
    },
    [endActiveOperation, isLayoutTracked, reportIfReady, revokeActiveToken],
  );

  return isLayoutTracked ? handleLayout : undefined;
}
