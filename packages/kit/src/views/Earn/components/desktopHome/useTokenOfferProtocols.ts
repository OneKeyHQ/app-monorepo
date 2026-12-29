import { useLayoutEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

export function useTokenOfferProtocols({
  enabled = true,
  scopeKey,
  accountId,
  networkId,
  symbol,
}: {
  enabled?: boolean;
  scopeKey: string;
  accountId?: string;
  networkId?: string;
  symbol: string;
}) {
  const scope = useCommittedEarnScopeGuard(scopeKey);
  const lastSuccessRef = useRef<
    | {
        scope: typeof scope;
        fetchedAt: number;
        protocols: IStakeProtocolListItem[];
      }
    | undefined
  >(undefined);
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!enabled) return undefined;
      try {
        const protocols =
          await backgroundApiProxy.serviceStaking.getProtocolList({
            symbol,
            accountId,
            networkId,
            includeWithdrawOnly: true,
            throwOnReadError: true,
          });
        const fetchedAt = Date.now();
        return { scope, protocols, fetchedAt, failed: false };
      } catch {
        const previous =
          lastSuccessRef.current?.scope === scope
            ? lastSuccessRef.current
            : undefined;
        return {
          scope,
          protocols: previous?.protocols,
          fetchedAt: previous?.fetchedAt ?? 0,
          failed: true,
        };
      }
    },
    [enabled, scope, accountId, networkId, symbol],
    { watchLoading: true, resumeOnEffectReconnect: true },
  );
  useLayoutEffect(() => {
    if (result?.scope === scope && !result.failed && result.protocols) {
      lastSuccessRef.current = {
        scope,
        fetchedAt: result.fetchedAt,
        protocols: result.protocols,
      };
    }
  }, [result, scope]);
  const current = enabled && result?.scope === scope ? result : undefined;
  return {
    protocols: current?.protocols,
    hasError: Boolean(current?.failed),
    fetchedAt: current?.fetchedAt ?? 0,
    isLoading: enabled && (!current || Boolean(isLoading)),
    run,
  };
}
