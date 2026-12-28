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
  const latest = useRef(current);
  useLayoutEffect(() => {
    latest.current = current;
  }, [current]);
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
  // The account or the page can change while a read is in flight, and two
  // reads of one scope can overlap: only the latest read may land.
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const readIdRef = useRef(0);

  const refresh = useCallback(async () => {
    if (
      !scopeKey ||
      !accountId ||
      !accountAddress ||
      scopeKeyRef.current !== scopeKey ||
      accountScopeRef.current.generation !== accountGeneration
    ) {
      return;
    }
    readIdRef.current += 1;
    const readId = readIdRef.current;
    const prior = latest.current?.scopes[scopeKey];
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
        scopeKeyRef.current !== scopeKey ||
        readId !== readIdRef.current ||
        (shared && latest.current?.scopes[scopeKey] !== prior)
      ) {
        return;
      }
      // Use the shared bucket as the single source once Portfolio owns
      // this scope. A direct detail entry can still load a scope of its own.
      const publishToPortfolio =
        shared &&
        prior &&
        !response.errors.length &&
        latest.current?.requestedScopes?.some(({ key }) => key === scopeKey);
      setFresh(
        publishToPortfolio
          ? undefined
          : { accountScope, accountGeneration, scopeKey, response, prior },
      );
      if (shared && !publishToPortfolio) return;
      if (earnAccountKey) {
        setCache((prev) => {
          if (accountScopeRef.current.generation !== accountGeneration)
            return prev;
          const cached = prev[earnAccountKey];
          // A detail can update one existing position. It cannot discover
          // scopes, remove a failure, or replace a more recent portfolio read.
          if (
            shared &&
            (cached?.accountScope !== accountScope ||
              cached.scopes[scopeKey] !== prior ||
              !cached.requestedScopes?.some(({ key }) => key === scopeKey))
          )
            return prev;
          const existing =
            cached?.accountScope === accountScope ? cached : undefined;
          return {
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
    let responses: IEarnPortfolioPositionsResponse[];
    if (
      fresh &&
      fresh.accountScope === accountScope &&
      fresh.accountGeneration === accountGeneration &&
      fresh.scopeKey === scopeKey &&
      // A newer shared response (including an empty withdrawal result)
      // takes precedence over this page's last successful read.
      (!shared || scopes[fresh.scopeKey] === fresh.prior)
    ) {
      responses = [fresh.response];
    } else if (scopeKey) {
      responses = scopes[scopeKey] ? [scopes[scopeKey]] : [];
    } else {
      responses = Object.values(scopes);
    }
    const sources = holdingPositionsOf(responses, identity);
    const retained =
      shared && current
        ? getReadOnlyPortfolioPositions(scopes, current.failures)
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
