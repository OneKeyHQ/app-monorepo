import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import type { IBorrowRewardsBatch } from '@onekeyhq/shared/types/earn/borrowRewardsBatch';

import { normalizeTaskAccountAddress } from '../../../tasks/taskAddress';

import type { IEarnLendingMarketRef } from './earnLendingPositions';

type ISource = IBorrowRewardsBatch['items'][number];

export function findPortfolioBorrowRewards(
  items: ISource[],
  { market, accountAddress }: IEarnLendingMarketRef,
) {
  if (!accountAddress) return undefined;
  const { networkId, provider, marketAddress } = market;
  const normalize = (address: string) =>
    normalizeTaskAccountAddress(networkId, address);
  return items.find(
    (source) =>
      source.networkId === networkId &&
      source.provider.toLowerCase() === provider.toLowerCase() &&
      normalize(source.accountAddress) === normalize(accountAddress) &&
      source.marketAddresses.some(
        (address) => normalize(address) === normalize(marketAddress),
      ),
  );
}

export function usePortfolioBorrowRewards({
  enabled,
  isFocused,
  accountId,
  indexedAccountId,
  accountScope,
  currencyId,
}: {
  enabled: boolean;
  isFocused: boolean;
  accountId?: string;
  indexedAccountId?: string;
  accountScope: string;
  currencyId: string;
}) {
  const scope = useCommittedEarnScopeGuard(
    JSON.stringify([
      enabled,
      accountScope,
      accountId,
      indexedAccountId,
      currencyId,
    ]),
  );
  const [read, setRead] = useState<{
    scope: typeof scope;
    data?: IBorrowRewardsBatch;
  }>();
  const lastStarted = useRef<(() => boolean) | undefined>(undefined);
  const focused = useRef(isFocused);
  useLayoutEffect(() => {
    focused.current = isFocused;
  }, [isFocused]);
  const refresh = useCallback(async () => {
    if (!enabled || !scope.isCurrent() || !(accountId || indexedAccountId))
      return;
    scope.invalidate();
    // A settlement while covered needs one new read on return.
    if (!focused.current) return;
    const current = scope.capture();
    lastStarted.current = current;
    try {
      const data =
        await backgroundApiProxy.serviceStaking.getBorrowRewardsBatch({
          accountId: accountId ?? '',
          indexedAccountId,
        });
      if (current()) setRead({ scope, data });
    } catch {
      if (current()) setRead({ scope });
    }
  }, [accountId, enabled, indexedAccountId, scope]);
  useEffect(() => {
    if (isFocused && !lastStarted.current?.()) void refresh();
  }, [isFocused, scope, refresh]);
  const current = read?.scope === scope ? read : undefined;
  return useMemo(
    () =>
      enabled
        ? {
            refresh,
            invalidate: scope.invalidate,
            hasError:
              !!current && (!current.data || current.data.errors.length > 0),
            get: (market: IEarnLendingMarketRef) =>
              findPortfolioBorrowRewards(current?.data?.items ?? [], market),
          }
        : undefined,
    [enabled, current, refresh, scope],
  );
}
