import { useLayoutEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';

export function useTokenOfferProtocols({
  scopeKey,
  accountId,
  networkId,
  symbol,
  isDesktop,
}: {
  scopeKey: string;
  accountId?: string;
  networkId?: string;
  symbol: string;
  isDesktop: boolean;
}) {
  const scope = useCommittedEarnScopeGuard(isDesktop ? scopeKey : 'shared');
  const lastSuccessRef = useRef<
    { scope: typeof scope; fetchedAt: number } | undefined
  >(undefined);
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      try {
        const protocols =
          await backgroundApiProxy.serviceStaking.getProtocolList({
            symbol,
            accountId,
            networkId,
            includeWithdrawOnly: true,
          });
        const fetchedAt = Date.now();
        return { scope, protocols, fetchedAt };
      } catch {
        return {
          scope,
          protocols: undefined,
          fetchedAt:
            lastSuccessRef.current?.scope === scope
              ? lastSuccessRef.current.fetchedAt
              : 0,
        };
      }
    },
    [scope, accountId, networkId, symbol],
    { watchLoading: true, resumeOnEffectReconnect: isDesktop },
  );
  useLayoutEffect(() => {
    if (result?.scope === scope && result.protocols) {
      lastSuccessRef.current = { scope, fetchedAt: result.fetchedAt };
    }
  }, [result, scope]);
  const current = !isDesktop || result?.scope === scope ? result : undefined;
  return {
    protocols: current?.protocols,
    fetchedAt: current?.fetchedAt ?? 0,
    isLoading: isDesktop ? !current || Boolean(isLoading) : Boolean(isLoading),
    run,
  };
}
