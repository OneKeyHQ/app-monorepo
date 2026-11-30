import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import pLimit from 'p-limit';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  type IEarnPortfolioReadFailures,
  useEarnPortfolioPositionsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { useEarnAccountKey } from '../../../hooks/useEarnAccountKey';
import { earnPortfolioAccountScope } from '../../../utils/portfolioAccountScope';

import {
  EMPTY_POSITIONS_RESPONSE,
  buildPositionsRequests,
  getReadOnlyPortfolioPositions,
  keepFailedVaultPositions,
  mergePortfolioPositionsResponses,
} from './earnPortfolioPositions.utils';

import type { IRefreshOptions } from '../../../hooks/useEarnPortfolio';

const EMPTY_CACHE: Record<string, IEarnPortfolioPositionsResponse> = {};

function seedFailures(
  cached: Record<string, IEarnPortfolioPositionsResponse>,
  failures?: IEarnPortfolioReadFailures,
) {
  const keys = new Set([
    ...Object.entries(cached)
      .filter(([, value]) => value.errors.length > 0)
      .map(([key]) => key),
    ...(failures?.scopes ?? []),
  ]);
  const unavailable = new Set(failures?.scopes);
  if (failures?.discovery) {
    Object.keys(cached).forEach((key) => {
      keys.add(key);
      unavailable.add(key);
    });
  }
  return {
    discovery: failures?.discovery ?? false,
    discoverySeq: 0,
    scopes: new Map<string, { seq: number; failure?: 'scope' | 'vault' }>(
      Array.from(keys, (key) => [
        key,
        { seq: 0, failure: unavailable.has(key) ? 'scope' : 'vault' },
      ]),
    ),
  };
}

function hasFailures(failures: ReturnType<typeof seedFailures>) {
  return (
    failures.discovery ||
    Array.from(failures.scopes.values()).some((entry) => entry.failure)
  );
}

/**
 * Every position of the active wallet across its earn accounts, fetched one
 * (account, network, provider) scope at a time so the page fills in as the
 * scopes land. The last responses stay in the Earn context per account, so
 * the page opens on what it showed last time and refreshes behind it. A
 * scope that fails keeps what it showed before; a full refresh drops scopes
 * the wallet no longer holds on. `refresh({ provider })` fetches only that
 * provider again, which is what a settled claim / stake asks for.
 */
export function useEarnPortfolioPositions({ isActive }: { isActive: boolean }) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { account, indexedAccount } = activeAccount;
  const accountId = account?.id ?? '';
  const indexedAccountId =
    account?.indexedAccountId || indexedAccount?.id || '';
  const accountKey = earnPortfolioAccountScope({ account, indexedAccountId });
  const accountScope = useCommittedEarnScopeGuard(accountKey);
  const earnAccountKey = useEarnAccountKey();
  const [cache, setCache] = useEarnPortfolioPositionsAtom();
  const bucket = earnAccountKey ? cache[earnAccountKey] : undefined;
  const cached =
    bucket?.accountScope === accountKey ? bucket.scopes : EMPTY_CACHE;
  const cachedFailures =
    bucket?.accountScope === accountKey ? bucket.failures : undefined;
  // Read by the account-switch effect only; the cache must not re-run it.
  const cachedRef = useRef(cached);
  const cachedFailuresRef = useRef(cachedFailures);
  useLayoutEffect(() => {
    cachedRef.current = cached;
    cachedFailuresRef.current = cachedFailures;
  }, [cached, cachedFailures]);

  const resultsRef = useRef(
    new Map<string, IEarnPortfolioPositionsResponse>(Object.entries(cached)),
  );
  const failuresRef = useRef(seedFailures(cached, cachedFailures));
  const [failureState, setFailureState] = useState(() => ({
    failures: cachedFailures,
    accountKey,
    hasError: hasFailures(seedFailures(cached, cachedFailures)),
  }));
  // What the page renders is marked with the account it belongs to: on an
  // account switch the new account's cache stands in the very render the
  // account changes, before the effect below seeds the refs, so not one
  // frame shows the previous wallet's holdings.
  const [resultsState, setResultsState] = useState<{
    accountKey: string;
    results: Record<string, IEarnPortfolioPositionsResponse>;
  }>(() => ({ accountKey, results: cached }));
  const [isLoadingState, setIsLoadingState] = useState(
    Object.keys(cached).length === 0,
  );
  const isSeeded = resultsState.accountKey === accountKey;
  const results = isSeeded ? resultsState.results : cached;
  const isLoading = isSeeded
    ? isLoadingState
    : Object.keys(cached).length === 0;
  const hasError =
    failureState.accountKey === accountKey
      ? failureState.hasError
      : hasFailures(seedFailures(cached, cachedFailures));
  // Bumped by a full refresh and on unmount: every read started before is
  // stale. A partial refresh rides alongside whatever is in flight, so a
  // claim's refresh of one provider never cancels a full load.
  const requestIdRef = useRef(0);
  const hasCompleteRead = useRef(false);
  // Reads of one scope land in the order they were sent: a read takes the
  // next number as it goes out, and a scope records the number of the read
  // it shows. A read sent earlier than the one shown is dropped, so a full
  // load's slow read of a provider never puts back the balance a claim's
  // later partial read has already replaced.
  const sentSeqRef = useRef(0);
  const scopeDiscoverySeqRef = useRef(new Map<string, number>());
  // The first full discovery that continuously included each scope. An older
  // request may still update a healthy sibling, but cannot resurrect one
  // that a newer discovery removed (even if it was subsequently re-added).
  const membershipRef = useRef({ seq: 0, since: new Map<string, number>() });
  const shownSeqRef = useRef(new Map<string, number>());
  const loadedAccountKeyRef = useRef<string | undefined>(undefined);

  const publishFailures = useCallback(() => {
    const failures = failuresRef.current;
    const savedFailures = {
      discovery: failures.discovery,
      scopes: Array.from(failures.scopes.entries())
        .filter(([, entry]) => entry.failure === 'scope')
        .map(([key]) => key),
    };
    const hasCurrentFailure = hasFailures(failures);
    setFailureState({
      accountKey,
      failures: savedFailures,
      hasError: hasCurrentFailure,
    });
    if (earnAccountKey) {
      const byScope = Object.fromEntries(resultsRef.current);
      setCache((prev) => {
        if (!accountScope.isCurrent()) return prev;
        if (
          !hasCurrentFailure &&
          Object.keys(byScope).length === 0 &&
          prev[earnAccountKey]?.accountScope !== accountKey
        )
          return prev;
        return {
          ...prev,
          [earnAccountKey]: {
            accountScope: accountKey,
            scopes:
              prev[earnAccountKey]?.accountScope === accountKey
                ? prev[earnAccountKey].scopes
                : byScope,
            failures: savedFailures,
          },
        };
      });
    }
  }, [accountKey, accountScope, earnAccountKey, setCache]);

  const publish = useCallback(() => {
    const byScope = Object.fromEntries(resultsRef.current);
    setResultsState({ accountKey, results: byScope });
    if (earnAccountKey) {
      setCache((prev) =>
        accountScope.isCurrent()
          ? {
              ...prev,
              [earnAccountKey]: {
                accountScope: accountKey,
                scopes: byScope,
                failures:
                  prev[earnAccountKey]?.accountScope === accountKey
                    ? prev[earnAccountKey].failures
                    : undefined,
              },
            }
          : prev,
      );
    }
  }, [accountKey, accountScope, earnAccountKey, setCache]);

  const refresh = useCallback(
    async (options?: IRefreshOptions & { failedOnly?: boolean }) => {
      if (!isActive || !accountScope.isCurrent()) {
        return;
      }
      const isPartial = Boolean(options?.provider || options?.networkId);
      const retryFailedScopes =
        options?.failedOnly && !isPartial && !failuresRef.current.discovery;
      const fullRead = !isPartial && !retryFailedScopes;
      if (fullRead) {
        requestIdRef.current += 1;
      }
      const requestId = requestIdRef.current;
      const isStale = () =>
        requestId !== requestIdRef.current || !accountScope.isCurrent();
      if (!accountId && !indexedAccountId) {
        resultsRef.current.clear();
        failuresRef.current.discovery = false;
        failuresRef.current.scopes.clear();
        publishFailures();
        publish();
        setIsLoadingState(false);
        return;
      }
      // Only an empty page shows the spinner; cached rows stay on screen
      // while the scopes behind them refresh.
      if (
        fullRead &&
        resultsRef.current.size === 0 &&
        !hasCompleteRead.current
      ) {
        setIsLoadingState(true);
      }
      try {
        sentSeqRef.current += 1;
        const discoverySeq = sentSeqRef.current;
        let assets: Awaited<
          ReturnType<
            typeof backgroundApiProxy.serviceStaking.getAvailableAssetsV2
          >
        >;
        let accounts: Awaited<
          ReturnType<
            typeof backgroundApiProxy.serviceStaking.getEarnAvailableAccountsParams
          >
        >;
        try {
          [assets, accounts] = await Promise.all([
            backgroundApiProxy.serviceStaking.getAvailableAssetsV2(),
            backgroundApiProxy.serviceStaking.getEarnAvailableAccountsParams({
              ...(platformEnv.isDesktop && { requireComplete: true }),
              accountId,
              networkId: getNetworkIdsMap().onekeyall,
              indexedAccountId,
            }),
          ]);
        } catch {
          // The asset list or the accounts could not be read: keep what the
          // page shows; the next refresh retries.
          if (!isStale() && discoverySeq >= failuresRef.current.discoverySeq) {
            failuresRef.current.discoverySeq = discoverySeq;
            failuresRef.current.discovery = true;
            // Discovery can recover before the individual scopes settle. Keep
            // old actions unavailable until each scope has its own new result.
            for (const key of resultsRef.current.keys()) {
              const prior = failuresRef.current.scopes.get(key);
              if (!prior || prior.seq <= discoverySeq) {
                failuresRef.current.scopes.set(key, {
                  seq: discoverySeq,
                  failure: 'scope',
                });
              }
            }
            publishFailures();
          }
          return;
        }
        if (isStale()) {
          return;
        }
        if (!isPartial && discoverySeq >= failuresRef.current.discoverySeq) {
          failuresRef.current.discoverySeq = discoverySeq;
          failuresRef.current.discovery = false;
          publishFailures();
        }
        const requests = buildPositionsRequests({
          accountId,
          assets,
          accounts,
        });
        if (!isPartial && discoverySeq >= membershipRef.current.seq) {
          const previous = membershipRef.current;
          const wanted = new Map(
            requests.map(
              ({ key }) =>
                [
                  key,
                  previous.since.get(key) ?? (previous.seq ? discoverySeq : 0),
                ] as const,
            ),
          );
          membershipRef.current = { seq: discoverySeq, since: wanted };
          let pruned = false;
          Array.from(resultsRef.current.keys()).forEach((key) => {
            if (
              !wanted.has(key) &&
              (scopeDiscoverySeqRef.current.get(key) ?? 0) <= discoverySeq
            ) {
              resultsRef.current.delete(key);
              shownSeqRef.current.delete(key);
              scopeDiscoverySeqRef.current.delete(key);
              pruned = true;
            }
          });
          Array.from(failuresRef.current.scopes.keys()).forEach((key) => {
            if (
              !wanted.has(key) &&
              (scopeDiscoverySeqRef.current.get(key) ?? 0) <= discoverySeq
            ) {
              failuresRef.current.scopes.delete(key);
              scopeDiscoverySeqRef.current.delete(key);
            }
          });
          publishFailures();
          // A scope the wallet no longer holds on leaves the page and the
          // cache now, not only once some other scope happens to land.
          if (pruned) {
            publish();
          }
        }
        let toFetch = requests;
        if (retryFailedScopes) {
          toFetch = requests.filter(
            ({ key }) =>
              !resultsRef.current.has(key) ||
              failuresRef.current.scopes.get(key)?.failure,
          );
        } else if (isPartial) {
          toFetch = requests.filter(
            (request) =>
              (!options?.provider || request.provider === options.provider) &&
              (!options?.networkId || request.networkId === options.networkId),
          );
        }
        // One scope is one short server call (0.4-1.7 s on the test
        // environment), so the wall time is the number of scopes over the
        // concurrency; eight keeps a 30-scope wallet under a few seconds.
        const isScopeStale = (key: string) => {
          if (isStale()) return true;
          const membership = membershipRef.current;
          if (discoverySeq >= membership.seq) return false;
          const since = membership.since.get(key);
          return since === undefined || discoverySeq < since;
        };
        const limit = pLimit(8);
        await Promise.all(
          toFetch.map((request) =>
            limit(async () => {
              if (isScopeStale(request.key)) {
                return;
              }
              sentSeqRef.current += 1;
              const seq = sentSeqRef.current;
              scopeDiscoverySeqRef.current.set(
                request.key,
                Math.max(
                  scopeDiscoverySeqRef.current.get(request.key) ?? 0,
                  discoverySeq,
                ),
              );
              try {
                const response =
                  await backgroundApiProxy.serviceStaking.getPortfolioPositions(
                    request,
                  );
                if (
                  isScopeStale(request.key) ||
                  (shownSeqRef.current.get(request.key) ?? 0) > seq
                ) {
                  return;
                }
                shownSeqRef.current.set(request.key, seq);
                const previousFailure = failuresRef.current.scopes.get(
                  request.key,
                );
                if (!previousFailure || previousFailure.seq <= seq) {
                  failuresRef.current.scopes.set(request.key, {
                    seq,
                    failure: response.errors.length ? 'vault' : undefined,
                  });
                  publishFailures();
                }
                // A vault whose read failed inside the scope keeps what it
                // showed before; the vaults that read update.
                const previous = resultsRef.current.get(request.key);
                resultsRef.current.set(
                  request.key,
                  previous
                    ? keepFailedVaultPositions({
                        previous,
                        response,
                        keepVaultSnapshot: Boolean(platformEnv.isDesktop),
                      })
                    : response,
                );
                publish();
              } catch {
                // Keep what this scope showed before; the next refresh retries.
                const previousFailure = failuresRef.current.scopes.get(
                  request.key,
                );
                if (
                  !isScopeStale(request.key) &&
                  (!previousFailure || previousFailure.seq <= seq)
                ) {
                  failuresRef.current.scopes.set(request.key, {
                    seq,
                    failure: 'scope',
                  });
                  publishFailures();
                }
              }
            }),
          ),
        );
        if (fullRead && !isStale() && !hasFailures(failuresRef.current)) {
          hasCompleteRead.current = true;
        }
      } finally {
        if (fullRead && !isStale()) {
          setIsLoadingState(false);
        }
      }
    },
    [
      isActive,
      accountId,
      indexedAccountId,
      accountScope,
      publish,
      publishFailures,
    ],
  );

  const refreshRef = useRef(refresh);
  useLayoutEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useLayoutEffect(() => {
    if (!isActive || loadedAccountKeyRef.current === accountKey) return;
    loadedAccountKeyRef.current = accountKey;
    // A reveal can refresh during layout, so seed before any B-account read.
    const seed = cachedRef.current;
    resultsRef.current = new Map(Object.entries(seed));
    failuresRef.current = seedFailures(seed, cachedFailuresRef.current);
    publishFailures();
    shownSeqRef.current = new Map();
    scopeDiscoverySeqRef.current = new Map();
    membershipRef.current = { seq: 0, since: new Map() };
    hasCompleteRead.current = false;
    setResultsState({ accountKey, results: seed });
    setIsLoadingState(Object.keys(seed).length === 0);
  }, [accountKey, isActive, publishFailures]);
  const passiveConnectedRef = useRef(false);
  const lastPassiveRefreshRef = useRef<typeof refresh | undefined>(undefined);
  const wasHiddenRef = useRef(false);
  useLayoutEffect(() => {
    if (
      wasHiddenRef.current &&
      passiveConnectedRef.current &&
      lastPassiveRefreshRef.current === refreshRef.current
    ) {
      void refreshRef.current();
    }
    wasHiddenRef.current = false;
    return () => {
      // Suspense disconnects layout effects while retaining passive effects.
      // A read finishing while hidden cannot publish, so refresh on reveal.
      wasHiddenRef.current = true;
    };
  }, []);

  useEffect(() => {
    passiveConnectedRef.current = true;
    return () => {
      passiveConnectedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    lastPassiveRefreshRef.current = refresh;
    void refresh();
  }, [accountKey, isActive, refresh]);

  useEffect(
    () => () => {
      // Unmount: no in-flight scope may publish into a page that is gone.
      requestIdRef.current += 1;
    },
    [],
  );

  const response = useMemo(
    () =>
      results === EMPTY_CACHE
        ? EMPTY_POSITIONS_RESPONSE
        : mergePortfolioPositionsResponses(Object.values(results)),
    [results],
  );
  const failures =
    failureState.accountKey === accountKey
      ? failureState.failures
      : cachedFailures;
  const readOnlyPositions = useMemo(
    () => getReadOnlyPortfolioPositions(results, failures),
    [results, failures],
  );

  return { response, readOnlyPositions, isLoading, hasError, refresh };
}
