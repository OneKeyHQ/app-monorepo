import { useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';

type IPrivacyRegionStatus = 'allowed' | 'restricted' | 'failed';

export function usePrivacyRegionCheck(enabled: boolean) {
  const [scope, setScope] = useState({ enabled, generation: 0 });
  if (scope.enabled !== enabled) {
    setScope({ enabled, generation: scope.generation + 1 });
  }
  const checkIdRef = useRef(0);
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!enabled) return undefined;

      const checkId = (checkIdRef.current += 1);
      let status: IPrivacyRegionStatus;
      try {
        const isMainland =
          await backgroundApiProxy.serviceSwap.checkMainlandIp();
        status = isMainland ? 'restricted' : 'allowed';
      } catch {
        status = 'failed';
      }
      return { generation: scope.generation, checkId, status };
    },
    [enabled, scope.generation],
    {
      watchLoading: true,
      revalidateOnFocus: enabled,
      revalidateOnReconnect: enabled,
      resumeOnEffectReconnect: true,
    },
  );

  const currentCheck =
    enabled && scope.enabled && result?.generation === scope.generation
      ? result
      : undefined;
  const status = currentCheck?.status;
  const isChecking = enabled && (Boolean(isLoading) || status === undefined);

  return {
    status,
    isChecking,
    isBlocked: enabled && (isChecking || status !== 'allowed'),
    allowedCheckId:
      !isChecking && status === 'allowed' ? currentCheck?.checkId : undefined,
    redetect: run,
  };
}
