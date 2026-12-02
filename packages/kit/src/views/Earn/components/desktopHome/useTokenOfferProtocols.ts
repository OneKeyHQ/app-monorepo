import { useLayoutEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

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
    | {
        scope: typeof scope;
        fetchedAt: number;
        protocols: IStakeProtocolListItem[];
      }
    | undefined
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
            throwOnReadError: isDesktop,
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
          protocols: isDesktop ? previous?.protocols : undefined,
          fetchedAt: previous?.fetchedAt ?? 0,
          failed: true,
        };
      }
    },
    [scope, accountId, networkId, symbol, isDesktop],
    { watchLoading: true, resumeOnEffectReconnect: isDesktop },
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
  const current = !isDesktop || result?.scope === scope ? result : undefined;
  return {
    protocols: current?.protocols,
    hasError: isDesktop && Boolean(current?.failed),
    fetchedAt: current?.fetchedAt ?? 0,
    isLoading: isDesktop ? !current || Boolean(isLoading) : Boolean(isLoading),
    run,
  };
}
