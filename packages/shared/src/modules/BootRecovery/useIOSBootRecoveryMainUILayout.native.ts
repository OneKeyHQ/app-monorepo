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

function monotonicNowMs(): number {
  return typeof globalThis.performance?.now === 'function'
    ? globalThis.performance.now()
    : Date.now();
}

interface IPendingInteractiveOperation {
  source: string;
  sourceToken: string;
  maxDurationMs: number;
  startedAtMs: number;
}

interface IActiveInteractiveOperation {
  token: string;
  pending: IPendingInteractiveOperation | null;
  cleanup: (() => void) | null;
}

interface ITrackingState {
  generation: number | null;
  hasLayout: boolean;
  token: string | null;
  activeOperation: IActiveInteractiveOperation | null;
  pendingGeneration: boolean;
  hasRetriedGeneration: boolean;
}

function dispatchInteractiveOperation(
  generation: number,
  source: string,
  sourceToken: string,
  operationToken: string,
  maxDurationMs: number,
  isSyntheticSource: boolean,
): () => void {
  let revokedSourceToken = false;
  const revokeSourceTokenOnce = () => {
    if (revokedSourceToken) return;
    revokedSourceToken = true;
    void BootRecovery.revokeMainUIReady(generation, sourceToken).catch(
      () => undefined,
    );
  };

  if (isSyntheticSource) {
    // Queue reportMainUIReady and beginInteractiveOperation in the same JS turn
    // so native queue->main->queue FIFO registers and atomically hands off the
    // synthetic source token without awaiting readiness first.
    void BootRecovery.reportMainUIReady(source, true, generation, sourceToken)
      .catch(() => false)
      .then((accepted) => {
        if (accepted === false) revokeSourceTokenOnce();
      });
  }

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
      // Retain activeOperation until the same operation cleans up so
      // fast/batched canReport transitions still republish on endOp.
      revokeSourceTokenOnce();
    });

  return () => {
    if (isSyntheticSource) revokeSourceTokenOnce();
    void BootRecovery.endInteractiveOperation(generation, operationToken).catch(
      () => undefined,
    );
  };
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
    const activeOperation = state?.activeOperation;
    if (!state || !activeOperation) return;
    state.activeOperation = null;
    activeOperation.pending = null;
    activeOperation.cleanup?.();
    if (shouldRepublish) reportIfReadyRef.current();
  }, []);

  const beginInteractiveOperation = useCallback(
    ({ maxDurationMs }: { maxDurationMs: number }) => {
      const state = trackingRef.current;
      if (
        !state ||
        !shouldReportRef.current ||
        !state.hasLayout ||
        state.activeOperation ||
        !Number.isFinite(maxDurationMs) ||
        maxDurationMs <= 0 ||
        !BootRecovery.isIOSInteractiveOperationAvailable()
      ) {
        return () => undefined;
      }

      if (state.generation !== null ? !state.token : !state.pendingGeneration) {
        return () => undefined;
      }

      const operationToken = mintToken(source, 'op');

      if (state.generation !== null) {
        const { generation, token: sourceToken } = state;
        if (!sourceToken) return () => undefined;
        // Transfer token ownership to native lease (which atomically revokes it)
        // so the subsequent canReport=false commit cannot race revokeMainUIReady.
        state.token = null;
        state.activeOperation = {
          token: operationToken,
          pending: null,
          cleanup: dispatchInteractiveOperation(
            generation,
            source,
            sourceToken,
            operationToken,
            maxDurationMs,
            false,
          ),
        };
      } else {
        state.activeOperation = {
          token: operationToken,
          pending: {
            source,
            sourceToken: mintToken(source),
            maxDurationMs,
            startedAtMs: monotonicNowMs(),
          },
          cleanup: null,
        };
      }

      return () => {
        if (
          trackingRef.current === state &&
          state.activeOperation?.token === operationToken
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
          const activeOperation = state.activeOperation;
          const pending = activeOperation?.pending;
          if (activeOperation && pending) {
            activeOperation.pending = null;
            if (
              state.hasLayout &&
              BootRecovery.isIOSInteractiveOperationAvailable()
            ) {
              const elapsedMs = Math.max(
                0,
                monotonicNowMs() - pending.startedAtMs,
              );
              const remainingDurationMs = pending.maxDurationMs - elapsedMs;
              if (remainingDurationMs > 0) {
                activeOperation.cleanup = dispatchInteractiveOperation(
                  gen,
                  pending.source,
                  pending.sourceToken,
                  activeOperation.token,
                  remainingDurationMs,
                  true,
                );
              }
            }
            return;
          }
          reportIfReadyRef.current();
        } else if (
          state.hasLayout &&
          !state.hasRetriedGeneration &&
          (shouldReportRef.current || Boolean(state.activeOperation?.pending))
        ) {
          state.hasRetriedGeneration = true;
          fetchGeneration(state);
        } else if (state.activeOperation?.pending) {
          state.activeOperation.pending = null;
        }
      });
  }, []);

  const reportIfReady = useCallback(() => {
    const state = trackingRef.current;
    if (
      !state ||
      !shouldReportRef.current ||
      !state.hasLayout ||
      state.activeOperation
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
      activeOperation: null,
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

    const isFocused = Boolean(navigation.isFocused());
    if (!isFocused) endActiveOperation();
    updateVisibility(isFocused);
    const unsubscribeFocus = navigation.addListener('focus', () => {
      const nextFocused = Boolean(navigation.isFocused?.());
      if (!nextFocused) endActiveOperation();
      updateVisibility(nextFocused);
    });
    const unsubscribeBlur = navigation.addListener('blur', () => {
      endActiveOperation();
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
