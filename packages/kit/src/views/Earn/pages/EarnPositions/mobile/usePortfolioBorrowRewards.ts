import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import type { IBorrowRewardsBatch } from '@onekeyhq/shared/types/earn/borrowRewardsBatch';

import { normalizeTaskAccountAddress } from '../../../tasks/taskAddress';

import type { IEarnLendingMarketRef } from './earnLendingPositions';

type ISource = IBorrowRewardsBatch['items'][number];

// One source can back several market cards. Its reward IDs can also be
// shared by different tokens, so count the source once and all its tokens.
export function sumBorrowRewardSources(items: ISource[]) {
  const seen = new Set<string>();
  let total = new BigNumber(0);
  items.forEach(({ networkId, provider, accountAddress, rewards }) => {
    const key = JSON.stringify([
      networkId,
      provider.toLowerCase(),
      normalizeTaskAccountAddress(networkId, accountAddress),
    ]);
    const { button } = rewards;
    const detail = button.data.rewardsDetail;
    if (seen.has(key) || button.disabled || detail.button?.disabled) return;
    seen.add(key);
    for (const group of detail.claimable ?? []) {
      for (const reward of group.items) {
        if (reward.fiatValue && !reward.button?.disabled)
          total = total.plus(reward.fiatValue);
      }
    }
  });
  return total.toFixed();
}

export function findPortfolioBorrowRewards(
  items: ISource[],
  { market, accountAddress }: IEarnLendingMarketRef,
) {
  if (!accountAddress) return undefined;
  const { networkId, provider, marketAddress } = market;
  const normalize = (address: string) =>
    normalizeTaskAccountAddress(networkId, address);
  const isMorphoGroup =
    provider.toLowerCase() === 'morpho-market' &&
    marketAddress.toLowerCase() === 'morpho-market';
  return items.find(
    (source) =>
      source.networkId === networkId &&
      source.provider.toLowerCase() === provider.toLowerCase() &&
      normalize(source.accountAddress) === normalize(accountAddress) &&
      (isMorphoGroup ||
        source.marketAddresses.some(
          (address) =>
            normalize(address) === normalize(marketAddress) ||
            (provider.toLowerCase() === 'morpho-market' &&
              address.toLowerCase() === 'morpho-market'),
        )),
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
      if (!current()) return;
      if (data.errors.length) lastStarted.current = undefined;
      setRead({ scope, data });
    } catch {
      if (!current()) return;
      lastStarted.current = undefined;
      setRead({ scope });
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
            claimableFiat: sumBorrowRewardSources(current?.data?.items ?? []),
            hasError:
              !!current && (!current.data || current.data.errors.length > 0),
            get: (market: IEarnLendingMarketRef) =>
              findPortfolioBorrowRewards(current?.data?.items ?? [], market),
          }
        : undefined,
    [enabled, current, refresh, scope],
  );
}
