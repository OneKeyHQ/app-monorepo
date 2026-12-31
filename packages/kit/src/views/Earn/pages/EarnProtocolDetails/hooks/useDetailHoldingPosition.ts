import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnPortfolioPositionsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';
import type { IProtocolInfo } from '@onekeyhq/shared/types/staking';

import { useEarnAccountKey } from '../../../hooks/useEarnAccountKey';
import {
  earnPortfolioAccountScope,
  earnPositionCacheKey,
} from '../../../utils/portfolioAccountScope';
import {
  getReadOnlyPortfolioPositions,
  holdingPositionsOf,
  positionsScopeKey,
} from '../../EarnPositions/mobile/earnPortfolioPositions.utils';
import { buildHoldingView } from '../../EarnPositions/mobile/earnPositionModel';
import {
  captureEarlierPortfolioReads,
  carryPortfolioReads,
} from '../../EarnPositions/mobile/useEarnPortfolioPositions';

import type { IEarnHoldingIdentity } from '../../EarnPositions/mobile/earnPortfolioPositions.utils';

/**
 * The holding the phone detail page shows, as the My portfolio card shows it
 * (product 10-14: the Portfolio tab's Balance and Rewards are that card).
 * It opens on what My portfolio cached for the wallet, then reads this
 * page's own positions scope (the page's earn account on its network, its
 * provider) on every `refresh`, and writes the result back to that cache so
 * the card is current when the user goes back. A failed read keeps what was
 * shown. `holding` is undefined until a position of this holding is known:
 * the page then falls back to the server's Portfolio groups.
 */
export function useDetailHoldingPosition({
  identity,
  earnAccount,
  sharedCurrency,
  enabled,
}: {
  identity: IEarnHoldingIdentity;
  earnAccount: IProtocolInfo['earnAccount'];
  sharedCurrency?: string;
  enabled: boolean;
}) {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const owner = earnPortfolioAccountScope({
    account: activeAccount.account,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
  });
  const shared = sharedCurrency !== undefined;
  const accountScope = earnPositionCacheKey(owner, sharedCurrency);
  const accountScopeRef = useRef({ value: accountScope, generation: 0 });
  if (accountScopeRef.current.value !== accountScope) {
    accountScopeRef.current = {
      value: accountScope,
      generation: accountScopeRef.current.generation + 1,
    };
  }
  const accountGeneration = accountScopeRef.current.generation;
  const walletKey = useEarnAccountKey();
  const earnAccountKey = earnPositionCacheKey(walletKey, sharedCurrency);
  const [cache, setCache] = useEarnPortfolioPositionsAtom();
  const bucket = earnAccountKey ? cache[earnAccountKey] : undefined;
  const current = bucket?.accountScope === accountScope ? bucket : undefined;
  const [fresh, setFresh] = useState<
    | {
        accountScope: string;
        accountGeneration: number;
        scopeKey: string;
        response: IEarnPortfolioPositionsResponse;
        prior?: IEarnPortfolioPositionsResponse;
      }
    | undefined
  >();

  const { networkId, provider } = identity;
  const accountId = earnAccount?.accountId;
  const accountAddress = earnAccount?.accountAddress;
  const publicKey = earnAccount?.account?.pub?.trim() || undefined;
  const scopeKey =
    enabled &&
    accountId &&
    accountAddress &&
    earnAccount?.networkId === networkId
      ? positionsScopeKey({ networkId, provider, accountAddress, publicKey })
      : undefined;
  // Keep the committed scope and its read sequence together. A portfolio
  // update can replace the bucket without invalidating unrelated reads.
  const read = useRef({ scopeKey, bucket: current, cache, sequence: 0 });
  useLayoutEffect(() => {
    read.current.bucket = current;
    read.current.cache = cache;
    // Retire an overridden detail permanently, even if the list later
    // restores an older snapshot (for example, on a failed refresh).
    if (shared && fresh && current?.scopes[fresh.scopeKey] !== fresh.prior) {
      setFresh(undefined);
    }
  }, [cache, current, fresh, shared]);
  useLayoutEffect(() => {
    const active = read.current;
    active.scopeKey = scopeKey;
    return () => {
      active.scopeKey = undefined;
      active.sequence += 1;
    };
  }, [scopeKey]);

  const refresh = useCallback(async () => {
    if (
      !scopeKey ||
      !accountId ||
      !accountAddress ||
      read.current.scopeKey !== scopeKey ||
      accountScopeRef.current.generation !== accountGeneration
    ) {
      return;
    }
    read.current.sequence += 1;
    const readId = read.current.sequence;
    const prior = read.current.bucket?.scopes[scopeKey];
    const retireEarlierReads = shared
      ? captureEarlierPortfolioReads(read.current.cache, accountScope, scopeKey)
      : undefined;
    try {
      const response =
        await backgroundApiProxy.serviceStaking.getPortfolioPositions({
          accountId,
          accountAddress,
          networkId,
          provider,
          ...(publicKey ? { publicKey } : {}),
        });
      if (
        accountScopeRef.current.generation !== accountGeneration ||
        readId !== read.current.sequence ||
        (shared && read.current.bucket?.scopes[scopeKey] !== prior)
      ) {
        return;
      }
      // Portfolio can mark the scope failed in the same batch. Keep the
      // detail until a shared update has actually superseded its snapshot.
      setFresh({ accountScope, accountGeneration, scopeKey, response, prior });
      if (shared && response.errors.length) return;
      if (earnAccountKey) {
        setCache((prev) => {
          if (accountScopeRef.current.generation !== accountGeneration)
            return prev;
          const cached = prev[earnAccountKey];
          const existing =
            cached?.accountScope === accountScope ? cached : undefined;
          if (shared) {
            if (!existing || existing.scopes[scopeKey] !== prior) return prev;
            // A successful detail also supersedes an older retry. Leave the
            // failure marker and read-only rows for Portfolio's next retry.
            if (
              existing.failures?.discovery ||
              existing.failures?.scopes.includes(scopeKey)
            ) {
              retireEarlierReads?.();
              return prev;
            }
            if (
              !prior ||
              !existing.requestedScopes?.some(({ key }) => key === scopeKey)
            )
              return prev;
            retireEarlierReads?.();
          }
          const next = {
            ...prev,
            [earnAccountKey]: {
              ...existing,
              accountScope,
              scopes: {
                ...existing?.scopes,
                [scopeKey]: response,
              },
            },
          };
          return shared ? carryPortfolioReads(prev, next) : next;
        });
      }
    } catch {
      // Keep what the page showed; the next refresh retries.
    }
  }, [
    scopeKey,
    accountScope,
    accountGeneration,
    accountId,
    accountAddress,
    networkId,
    provider,
    publicKey,
    earnAccountKey,
    shared,
    setCache,
  ]);

  const holding = useMemo(() => {
    if (!enabled) {
      return undefined;
    }
    // Before the page's account resolves, every scope the wallet cached
    // stands in, so the page opens on the card at once; once it has, only
    // this scope's cache does, so an address the wallet moved away from (a
    // derive path change) never fills in for the one the page is on.
    const scopes = current?.scopes ?? {};
    const local =
      fresh &&
      fresh.accountScope === accountScope &&
      fresh.accountGeneration === accountGeneration &&
      fresh.scopeKey === scopeKey &&
      // A newer shared response (including an empty withdrawal result)
      // takes precedence over this page's last successful read.
      (!shared || scopes[fresh.scopeKey] === fresh.prior)
        ? fresh
        : undefined;
    let selected = scopes;
    if (local) {
      selected = { [local.scopeKey]: local.response };
    } else if (scopeKey) {
      if (!scopes[scopeKey]) return undefined;
      selected = { [scopeKey]: scopes[scopeKey] };
    }
    const sources = holdingPositionsOf(Object.values(selected), identity);
    // The detail's own vault errors still apply to its fresh response.
    const retained = shared
      ? getReadOnlyPortfolioPositions(
          selected,
          local ? undefined : current?.failures,
        )
      : undefined;
    return buildHoldingView({
      sources: retained?.size
        ? sources.filter((position) => !retained.has(position))
        : sources,
      provider,
      translate: (id: ETranslations) => intl.formatMessage({ id }),
    });
  }, [
    enabled,
    fresh,
    accountScope,
    accountGeneration,
    scopeKey,
    shared,
    current,
    identity,
    provider,
    intl,
  ]);

  const actionableHolding = scopeKey ? holding : undefined;
  return { holding, actionableHolding, refresh };
}
