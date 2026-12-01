import { useCallback, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';

import { useIsMounted } from './useIsMounted';
import { usePromiseResult } from './usePromiseResult';

type IPrivacyRegionStatus = 'allowed' | 'restricted' | 'failed';

type IPrivacyRegionState = {
  enabled: boolean;
  generation: number;
  lastResultId: number;
  isChecking: boolean;
  status?: IPrivacyRegionStatus;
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
    lastResultId: 0,
    isChecking: enabled,
  });
  if (state.enabled !== enabled) {
    setState({
      enabled,
      generation: state.generation + 1,
      lastResultId: state.lastResultId,
      isChecking: enabled,
    });
  }
  const mounted = useIsMounted();
  const { generation } = state;
  const scopeRef = useRef({ enabled, generation });
  scopeRef.current = { enabled, generation };
  const requestRef = useRef<IPrivacyRegionRequest | undefined>(undefined);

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
          setState((current) => {
            if (current.generation !== requestedGeneration) return current;
            const lastResultId = current.lastResultId + 1;
            return {
              ...current,
              lastResultId,
              status,
              isChecking: false,
              allowedCheckId:
                status === 'allowed'
                  ? (current.allowedCheckId ?? lastResultId)
                  : undefined,
            };
          });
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
  const status = enabled && state.enabled ? state.status : undefined;
  const isChecking = enabled && (state.isChecking || status === undefined);

  return {
    status,
    isChecking,
    isBlocked: enabled && (isChecking || status !== 'allowed'),
    allowedCheckId: status === 'allowed' ? state.allowedCheckId : undefined,
    redetect,
    checkBeforeAction,
  };
}

export type IPrivacyRegionCheck = ReturnType<typeof usePrivacyRegionCheck>;
