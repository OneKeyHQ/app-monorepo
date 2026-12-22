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

function isAppStateActive(state?: string | null): boolean {
  return state !== 'inactive' && state !== 'background';
}

type IInteractiveOperationPhase =
  | 'waiting'
  | 'dispatching'
  | 'dispatchingWithInactive'
  | 'granted'
  | 'declined';

interface IActiveInteractiveOperation {
  token: string;
  source: string;
  maxDurationMs: number;
  activeElapsedMs: number;
  activeSinceMs: number | null;
  phase: IInteractiveOperationPhase;
  attemptSeq: number;
  cleanup: (() => void) | null;
}

interface ITrackingState {
  generation: number | null;
  hasLayout: boolean;
  token: string | null;
  activeOperation: IActiveInteractiveOperation | null;
  pendingGeneration: boolean;
  hasRetriedGeneration: boolean;
  isInheritedVisible: boolean;
  isAppActive: boolean;
  appStateSubscription?: ReturnType<typeof AppState.addEventListener>;
}

function isPendingLeasePhase(phase?: IInteractiveOperationPhase): boolean {
  return (
    phase === 'waiting' ||
    phase === 'dispatching' ||
    phase === 'dispatchingWithInactive'
  );
}

function syncActiveElapsed(
  op: IActiveInteractiveOperation,
  isAppActive: boolean,
): number {
  const now = monotonicNowMs();
  if (op.activeSinceMs !== null) {
    op.activeElapsedMs += Math.max(0, now - op.activeSinceMs);
    op.activeSinceMs = isAppActive ? now : null;
  } else if (isAppActive && isPendingLeasePhase(op.phase)) {
    op.activeSinceMs = now;
  }
  return op.activeElapsedMs;
}

function dispatchInteractiveOperation(
  generation: number,
  source: string,
  sourceToken: string,
  operationToken: string,
  maxDurationMs: number,
  isSyntheticSource: boolean,
  onSettled: (outcome: 'granted' | 'denied' | 'terminal') => void,
): () => void {
  let revokedSourceToken = false;
  const revokeSourceTokenOnce = () => {
    if (revokedSourceToken) return;
    revokedSourceToken = true;
    void BootRecovery.revokeMainUIReady(generation, sourceToken).catch(
      () => undefined,
    );
  };

  const reportResultPromise: Promise<boolean> | null = isSyntheticSource
    ? // Queue reportMainUIReady and beginInteractiveOperation in the same JS turn
      // so native queue->main->queue FIFO registers and atomically hands off the
      // synthetic source token without awaiting readiness first.
      BootRecovery.reportMainUIReady(source, true, generation, sourceToken)
        .catch(() => false)
        .then((accepted) => {
          if (accepted === false) revokeSourceTokenOnce();
          return accepted !== false;
        })
    : null;

  void BootRecovery.beginInteractiveOperation(
    generation,
    source,
    sourceToken,
    operationToken,
    maxDurationMs,
  )
    .then(
      (accepted) => (accepted ? ('granted' as const) : ('denied' as const)),
      () => 'terminal' as const,
    )
    .then((outcome) => {
      if (outcome === 'granted') {
        onSettled('granted');
        return;
      }
      // Retain activeOperation until the same operation cleans up so
      // fast/batched canReport transitions still republish on endOp.
      revokeSourceTokenOnce();
      if (outcome === 'terminal' || !reportResultPromise) {
        onSettled(outcome);
        return;
      }
      // Wait for synthetic reportMainUIReady to settle as well so a late
      // report decline (healthy/stale/recoveryShown) still blocks retries.
      void reportResultPromise.then((reportOk) => {
        onSettled(reportOk ? 'denied' : 'terminal');
      });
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

  const detachAppStateListenerIfUnused = useCallback(
    (state: ITrackingState) => {
      if (
        !shouldReportRef.current &&
        !isPendingLeasePhase(state.activeOperation?.phase)
      ) {
        state.appStateSubscription?.remove();
        state.appStateSubscription = undefined;
      }
    },
    [],
  );

  const tryDispatchActiveOperation = useCallback(
    function dispatchIfEligible(
      state: ITrackingState,
      existingSourceToken?: string,
    ) {
      const op = state.activeOperation;
      if (
        trackingRef.current !== state ||
        !op ||
        op.phase !== 'waiting' ||
        state.generation === null
      ) {
        return;
      }
      if (
        !state.hasLayout ||
        !state.isInheritedVisible ||
        !BootRecovery.isIOSInteractiveOperationAvailable()
      ) {
        op.phase = 'declined';
        op.activeSinceMs = null;
        detachAppStateListenerIfUnused(state);
        return;
      }
      const remainingDurationMs = existingSourceToken
        ? op.maxDurationMs
        : op.maxDurationMs - syncActiveElapsed(op, state.isAppActive);
      if (remainingDurationMs <= 0) {
        op.phase = 'declined';
        op.activeSinceMs = null;
        detachAppStateListenerIfUnused(state);
        return;
      }
      if (!state.isAppActive) return;

      const generation = state.generation;
      const isSyntheticSource = !existingSourceToken;
      const sourceToken = existingSourceToken ?? mintToken(op.source);
      const attemptSeq = op.attemptSeq + 1;
      op.attemptSeq = attemptSeq;
      op.phase = 'dispatching';

      op.cleanup = dispatchInteractiveOperation(
        generation,
        op.source,
        sourceToken,
        op.token,
        remainingDurationMs,
        isSyntheticSource,
        (outcome) => {
          if (
            trackingRef.current !== state ||
            state.activeOperation !== op ||
            op.attemptSeq !== attemptSeq
          ) {
            return;
          }
          if (outcome === 'granted') {
            op.phase = 'granted';
            op.activeSinceMs = null;
            detachAppStateListenerIfUnused(state);
            return;
          }
          // Retry once per observed inactive transition only; active-state
          // false, synthetic report decline, and bridge rejection are terminal.
          // Narrow AppState JS-delivery reordering after native bool false
          // stays conservatively terminal to avoid retrying legitimate declines.
          const observedInactive =
            op.phase === 'dispatchingWithInactive' || !state.isAppActive;
          if (outcome === 'terminal' || !observedInactive) {
            op.phase = 'declined';
            op.activeSinceMs = null;
            detachAppStateListenerIfUnused(state);
            return;
          }
          op.phase = 'waiting';
          syncActiveElapsed(op, state.isAppActive);
          dispatchIfEligible(state);
        },
      );
    },
    [detachAppStateListenerIfUnused],
  );

  const syncAppStateListener = useCallback(
    (state: ITrackingState) => {
      if (
        !shouldReportRef.current &&
        !isPendingLeasePhase(state.activeOperation?.phase)
      ) {
        detachAppStateListenerIfUnused(state);
        return;
      }
      if (state.appStateSubscription) return;
      state.isAppActive = isAppStateActive(AppState.currentState);
      state.appStateSubscription = AppState.addEventListener(
        'change',
        (nextState) => {
          if (trackingRef.current !== state) return;
          const nextActive = nextState === 'active';
          state.isAppActive = nextActive;
          const op = state.activeOperation;
          if (!op) {
            if (nextActive) reportIfReadyRef.current();
            return;
          }
          if (!isPendingLeasePhase(op.phase)) return;
          syncActiveElapsed(op, nextActive);
          if (!nextActive && op.phase === 'dispatching') {
            op.phase = 'dispatchingWithInactive';
          } else if (nextActive && op.phase === 'waiting') {
            tryDispatchActiveOperation(state);
          }
        },
      );
    },
    [detachAppStateListenerIfUnused, tryDispatchActiveOperation],
  );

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

  const endActiveOperation = useCallback(
    (shouldRepublish = false) => {
      const state = trackingRef.current;
      const activeOperation = state?.activeOperation;
      if (!state || !activeOperation) return;
      state.activeOperation = null;
      activeOperation.activeSinceMs = null;
      activeOperation.cleanup?.();
      detachAppStateListenerIfUnused(state);
      if (shouldRepublish) reportIfReadyRef.current();
    },
    [detachAppStateListenerIfUnused],
  );

  const beginInteractiveOperation = useCallback(
    ({ maxDurationMs }: { maxDurationMs: number }) => {
      const state = trackingRef.current;
      if (
        !state ||
        !shouldReportRef.current ||
        !state.hasLayout ||
        !state.isInheritedVisible ||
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
      const existingSourceToken =
        state.generation !== null ? state.token : null;
      if (existingSourceToken) {
        // Transfer token ownership to native lease (which atomically revokes it)
        // so the subsequent canReport=false commit cannot race revokeMainUIReady.
        state.token = null;
      }

      state.activeOperation = {
        token: operationToken,
        source,
        maxDurationMs,
        activeElapsedMs: 0,
        activeSinceMs: state.isAppActive ? monotonicNowMs() : null,
        phase: 'waiting',
        attemptSeq: 0,
        cleanup: null,
      };
      syncAppStateListener(state);

      if (existingSourceToken) {
        if (state.isAppActive) {
          tryDispatchActiveOperation(state, existingSourceToken);
        } else if (state.generation !== null) {
          // Click arrived while AppState is already inactive: revoke the old
          // readiness token so working UI cannot settle healthy, then wait for
          // reactivation to hand off with a fresh synthetic source token.
          void BootRecovery.revokeMainUIReady(
            state.generation,
            existingSourceToken,
          ).catch(() => undefined);
        }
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
    [
      endActiveOperation,
      source,
      syncAppStateListener,
      tryDispatchActiveOperation,
    ],
  );

  const requestGenerationIfNeeded = useCallback(
    function fetchGeneration(state: ITrackingState) {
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
            if (state.activeOperation?.phase === 'waiting') {
              tryDispatchActiveOperation(state);
              return;
            }
            reportIfReadyRef.current();
          } else if (
            state.hasLayout &&
            !state.hasRetriedGeneration &&
            (shouldReportRef.current ||
              state.activeOperation?.phase === 'waiting')
          ) {
            state.hasRetriedGeneration = true;
            fetchGeneration(state);
          } else if (state.activeOperation?.phase === 'waiting') {
            state.activeOperation.phase = 'declined';
            state.activeOperation.activeSinceMs = null;
            detachAppStateListenerIfUnused(state);
          }
        });
    },
    [detachAppStateListenerIfUnused, tryDispatchActiveOperation],
  );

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
      isInheritedVisible: true,
      isAppActive: isAppStateActive(AppState.currentState),
    };
    trackingRef.current = state;
    requestGenerationIfNeeded(state);

    return () => {
      if (trackingRef.current === state) {
        revokeActiveToken();
        endActiveOperation();
        state.appStateSubscription?.remove();
        state.appStateSubscription = undefined;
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
    const updateVisibility = (visible: boolean) => {
      shouldReportRef.current = visible;
      const state = trackingRef.current;
      if (!visible) {
        revokeActiveToken();
        if (state) syncAppStateListener(state);
        return;
      }
      if (state) syncAppStateListener(state);
      reportIfReadyRef.current();
    };

    if (trackingRef.current) {
      trackingRef.current.isInheritedVisible = isInheritedVisible;
    }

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
    syncAppStateListener,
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
