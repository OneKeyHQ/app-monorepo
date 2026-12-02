import { useCallback, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';

import { useIsMounted } from './useIsMounted';
import { usePromiseResult } from './usePromiseResult';

type IPrivacyRegionStatus = 'allowed' | 'restricted' | 'failed';

type IPrivacyRegionState = {
  enabled: boolean;
  generation: number;
  isChecking: boolean;
  result?: IPrivacyRegionResult;
};

type IPrivacyRegionResult = {
  id: number;
  generation: number;
  status: IPrivacyRegionStatus;
  allowedCheckId?: number;
};

type IPrivacyRegionRequest = {
  generation: number;
  forAction: boolean;
  promise: Promise<IPrivacyRegionStatus | undefined>;
};

async function fetchPrivacyRegionStatus(): Promise<IPrivacyRegionStatus> {
  try {
    const isMainland = await backgroundApiProxy.serviceSwap.checkMainlandIp();
    return isMainland ? 'restricted' : 'allowed';
  } catch {
    return 'failed';
  }
}

export function usePrivacyRegionCheck(enabled: boolean) {
  const [state, setState] = useState<IPrivacyRegionState>({
    enabled,
    generation: 0,
    isChecking: enabled,
  });
  if (state.enabled !== enabled) {
    setState({
      enabled,
      generation: state.generation + 1,
      isChecking: enabled,
    });
  }
  const mounted = useIsMounted();
  const { generation } = state;
  const scopeRef = useRef({ enabled, generation });
  scopeRef.current = { enabled, generation };
  const requestRef = useRef<IPrivacyRegionRequest | undefined>(undefined);
  const lastResultRef = useRef<IPrivacyRegionResult | undefined>(undefined);

  const check = useCallback(
    (requestedGeneration: number, forAction = false) => {
      const { enabled: active, generation: activeGeneration } =
        scopeRef.current;
      if (
        !active ||
        activeGeneration !== requestedGeneration ||
        !mounted.current
      ) {
        return Promise.resolve(undefined);
      }
      const pending = requestRef.current;
      // A trade must make a fresh request even when a background probe was
      // started earlier. Focus and reconnect probes can join an action check.
      if (
        pending?.generation === requestedGeneration &&
        (!forAction || pending.forAction)
      ) {
        return pending.promise;
      }

      setState((current) =>
        current.generation === requestedGeneration
          ? { ...current, isChecking: true }
          : current,
      );
      const promise: IPrivacyRegionRequest['promise'] =
        fetchPrivacyRegionStatus().then((status) => {
          if (requestRef.current?.promise !== promise) return undefined;
          requestRef.current = undefined;
          if (
            !mounted.current ||
            !scopeRef.current.enabled ||
            scopeRef.current.generation !== requestedGeneration
          ) {
            return undefined;
          }
          const previous = lastResultRef.current;
          const id = (previous?.id ?? 0) + 1;
          const previousAllowedCheckId =
            previous?.generation === requestedGeneration
              ? previous.allowedCheckId
              : undefined;
          const result: IPrivacyRegionResult = {
            id,
            generation: requestedGeneration,
            status,
            allowedCheckId:
              status === 'allowed' ? (previousAllowedCheckId ?? id) : undefined,
          };
          lastResultRef.current = result;
          setState((current) =>
            current.generation === requestedGeneration
              ? { ...current, result, isChecking: false }
              : current,
          );
          return status;
        });
      requestRef.current = {
        generation: requestedGeneration,
        forAction,
        promise,
      };
      return promise;
    },
    [mounted],
  );

  usePromiseResult(
    async () => {
      if (enabled) await check(generation);
    },
    [check, enabled, generation],
    {
      checkIsFocused: enabled,
      revalidateOnFocus: enabled,
      revalidateOnReconnect: enabled,
      resumeOnEffectReconnect: true,
    },
  );

  const redetect = useCallback(async () => {
    await check(scopeRef.current.generation);
  }, [check]);
  const checkBeforeAction = useCallback(
    () => check(scopeRef.current.generation, true),
    [check],
  );
  const getPendingCheck = useCallback(() => {
    const request = requestRef.current;
    return request?.generation === scopeRef.current.generation
      ? request.promise
      : undefined;
  }, []);
  const isActionAllowed = useCallback(
    (allowedCheckId: number | undefined) => {
      const scope = scopeRef.current;
      const result = lastResultRef.current;
      // Quote identity stays stable while checking; action eligibility follows
      // the live request even before React commits the next render.
      return (
        allowedCheckId !== undefined &&
        mounted.current &&
        scope.enabled &&
        requestRef.current?.generation !== scope.generation &&
        result?.generation === scope.generation &&
        result.allowedCheckId === allowedCheckId
      );
    },
    [mounted],
  );
  const result = enabled && state.enabled ? state.result : undefined;
  const status = result?.status;
  const isChecking = enabled && (state.isChecking || status === undefined);

  return {
    status,
    isChecking,
    isBlocked: enabled && (isChecking || status !== 'allowed'),
    allowedCheckId: result?.allowedCheckId,
    redetect,
    checkBeforeAction,
    getPendingCheck,
    isActionAllowed,
  };
}

export type IPrivacyRegionCheck = ReturnType<typeof usePrivacyRegionCheck>;
