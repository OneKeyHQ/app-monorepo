import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnPortfolioPositionsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';
import type { IProtocolInfo } from '@onekeyhq/shared/types/staking';

import { useEarnAccountKey } from '../../../hooks/useEarnAccountKey';
import { earnPortfolioAccountScope } from '../../../utils/portfolioAccountScope';
import {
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
  enabled,
}: {
  identity: IEarnHoldingIdentity;
  earnAccount: IProtocolInfo['earnAccount'];
  enabled: boolean;
}) {
  const intl = useIntl();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountScope = earnPortfolioAccountScope({
    account: activeAccount.account,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
  });
  const accountScopeRef = useRef({ value: accountScope, generation: 0 });
  if (accountScopeRef.current.value !== accountScope) {
    accountScopeRef.current = {
      value: accountScope,
      generation: accountScopeRef.current.generation + 1,
    };
  }
  const accountGeneration = accountScopeRef.current.generation;
  const earnAccountKey = useEarnAccountKey();
  const [cache, setCache] = useEarnPortfolioPositionsAtom();
  const [fresh, setFresh] = useState<
    | {
        accountScope: string;
        accountGeneration: number;
        scopeKey: string;
        response: IEarnPortfolioPositionsResponse;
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
        readId !== readIdRef.current
      ) {
        return;
      }
      setFresh({ accountScope, accountGeneration, scopeKey, response });
      if (earnAccountKey) {
        setCache((prev) => {
          if (accountScopeRef.current.generation !== accountGeneration)
            return prev;
          const bucket = prev[earnAccountKey];
          return {
            ...prev,
            [earnAccountKey]: {
              accountScope,
              failures:
                bucket?.accountScope === accountScope
                  ? bucket.failures
                  : undefined,
              scopes: {
                ...(bucket?.accountScope === accountScope ? bucket.scopes : {}),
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
    const bucket = earnAccountKey ? cache[earnAccountKey] : undefined;
    const scopes = bucket?.accountScope === accountScope ? bucket.scopes : {};
    let responses: IEarnPortfolioPositionsResponse[];
    if (
      fresh &&
      fresh.accountScope === accountScope &&
      fresh.accountGeneration === accountGeneration &&
      fresh.scopeKey === scopeKey
    ) {
      responses = [fresh.response];
    } else if (scopeKey) {
      responses = scopes[scopeKey] ? [scopes[scopeKey]] : [];
    } else {
      responses = Object.values(scopes);
    }
    return buildHoldingView({
      sources: holdingPositionsOf(responses, identity),
      provider,
      translate: (id: ETranslations) => intl.formatMessage({ id }),
    });
  }, [
    enabled,
    fresh,
    accountScope,
    accountGeneration,
    scopeKey,
    earnAccountKey,
    cache,
    identity,
    provider,
    intl,
  ]);

  const actionableHolding = scopeKey ? holding : undefined;
  return { holding, actionableHolding, refresh };
}
