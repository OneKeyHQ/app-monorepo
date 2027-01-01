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
  type IEarnPortfolioReadScope,
  useEarnPortfolioPositionsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import { shouldInvalidateAccountScopedData } from '@onekeyhq/kit/src/utils/accountUpdate';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import type { IEarnAvailableAssetV2 } from '@onekeyhq/shared/types/earn';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { useEarnAccountKey } from '../../../hooks/useEarnAccountKey';
import { isEarnDesktopDesignPlatform } from '../../../hooks/useEarnLayout';
import { normalizeTaskAccountAddress } from '../../../tasks/taskAddress';
import {
  earnPortfolioAccountScope,
  earnPositionCacheKey,
} from '../../../utils/portfolioAccountScope';

import {
  EMPTY_POSITIONS_RESPONSE,
  type IPositionsRequest,
  buildPositionsRequests,
  getReadOnlyPortfolioPositions,
  keepFailedVaultPositions,
  mergePortfolioPositionsResponses,
} from './earnPortfolioPositions.utils';

import type { IRefreshOptions } from '../../../hooks/useEarnPortfolio';

const EMPTY_CACHE: Record<string, IEarnPortfolioPositionsResponse> = {};
const POSITION_REOPEN_FRESH_MS = 20_000;
const EMPTY_POSITION_ASSETS: IEarnAvailableAssetV2[] = [];

type IPositionCache = ReturnType<typeof useEarnPortfolioPositionsAtom>[0];
type IPositionRead = {
  accountScope: string;
  request: IPositionsRequest;
  positionRevision: number;
  reusable: boolean;
  // Only subscribers to the very same settlement may join a forced read.
  settlement?: IRefreshOptions;
  completedAt?: number;
  promise: Promise<IEarnPortfolioPositionsResponse>;
};
type IPositionReads = Map<string, IPositionRead>;
const readsByCache = new WeakMap<IPositionCache, IPositionReads>();
const verifiedResponses = new WeakMap<
  IEarnPortfolioPositionsResponse,
  { key: string; read: IPositionRead; readAt: number }
>();
let positionRevision = 0;
let observingPositionChanges = false;

function observePositionChanges() {
  if (observingPositionChanges) return;
  observingPositionChanges = true;
  const invalidate = () => {
    positionRevision += 1;
  };
  // A transaction can settle or the wallet can refresh while Portfolio is closed.
  appEventBus.on(EAppEventBusNames.LocalPendingTxConfirmed, invalidate);
  appEventBus.on(EAppEventBusNames.EarnServerOrderSettled, invalidate);
  appEventBus.on(EAppEventBusNames.AccountDataUpdate, invalidate);
  appEventBus.on(EAppEventBusNames.AccountUpdate, (payload) => {
    if (shouldInvalidateAccountScopedData(payload)) invalidate();
  });
}

function readsFor(cache: IPositionCache): IPositionReads {
  let reads = readsByCache.get(cache);
  if (!reads) {
    reads = new Map();
    readsByCache.set(cache, reads);
  }
  return reads;
}

// Keep only the latest wallet's discovery with its read registry. A failed
// discovery is never a successful empty inventory.
async function discoverPositions(accountId: string, indexedAccountId: string) {
  const [assets, accounts] = await Promise.all([
    backgroundApiProxy.serviceStaking.getAvailableAssetsV2(),
    backgroundApiProxy.serviceStaking.getEarnAvailableAccountsParams({
      ...(isEarnDesktopDesignPlatform() && { requireComplete: true }),
      accountId,
      networkId: getNetworkIdsMap().onekeyall,
      indexedAccountId,
    }),
  ]);
  return { assets, accounts };
}
type IDiscovery = {
  key: string;
  revision: number;
  readAt: number;
  promise: ReturnType<typeof discoverPositions>;
};
const discoveries = new WeakMap<IPositionReads, IDiscovery>();

function discoverSharedPositions(
  reads: IPositionReads,
  key: string,
  accountId: string,
  indexedAccountId: string,
  reuse: boolean,
  retryFailed: boolean,
) {
  const prior = discoveries.get(reads);
  if (
    reuse &&
    prior?.key === key &&
    prior.revision === positionRevision &&
    (retryFailed || Date.now() - prior.readAt < POSITION_REOPEN_FRESH_MS)
  )
    return prior.promise;
  // A result completed off screen belongs only to the discovery that sent it.
  for (const [readKey, read] of reads) {
    if (read.completedAt !== undefined) reads.delete(readKey);
  }
  const promise = discoverPositions(accountId, indexedAccountId);
  discoveries.set(reads, {
    key,
    revision: positionRevision,
    readAt: Date.now(),
    promise,
  });
  void promise.catch(() => {
    if (discoveries.get(reads)?.promise === promise) discoveries.delete(reads);
  });
  return promise;
}

export function carryPortfolioReads(
  previous: IPositionCache,
  next: IPositionCache,
) {
  readsByCache.set(next, readsFor(previous));
  return next;
}

// Capture only reads already in flight when this detail request starts.
// A settlement that starts later must still be allowed to publish.
export function captureEarlierPortfolioReads(
  cache: IPositionCache,
  accountScope: string,
  scopeKey: string,
) {
  const prior = Array.from(readsFor(cache).values()).filter(
    (read) =>
      read.accountScope === accountScope && read.request.key === scopeKey,
  );
  return () => {
    for (const read of prior) read.reusable = false;
  };
}

function isReusableRead(read: IPositionRead) {
  return read.reusable && read.positionRevision === positionRevision;
}

function positionReadKey(accountScope: string, request: IPositionsRequest) {
  return stableStringify([
    accountScope,
    request.accountId,
    request.networkId,
    request.provider,
    request.accountAddress,
    request.publicKey,
    // ServiceStaking always requests the ledger-inclusive projection.
    true,
  ]);
}

function readPositionScope({
  accountScope,
  reads,
  key,
  request,
  reuseRead,
  settlement,
}: {
  accountScope: string;
  reads: IPositionReads;
  key: string;
  request: IPositionsRequest;
  reuseRead: boolean;
  settlement?: IRefreshOptions;
}) {
  const previous = reads.get(key);
  if (
    previous &&
    (reuseRead || (settlement && settlement === previous.settlement)) &&
    isReusableRead(previous) &&
    (previous.completedAt === undefined ||
      Date.now() - previous.completedAt < POSITION_REOPEN_FRESH_MS)
  )
    return previous;
  const discovery = discoveries.get(reads);
  if (previous) previous.reusable = false;
  const read: IPositionRead = {
    accountScope,
    request,
    positionRevision,
    settlement,
    reusable: true,
    promise: backgroundApiProxy.serviceStaking
      .getPortfolioPositions(request)
      .then((response) => {
        // Preserve a successful shared read until a current page accepts it.
        // A blurred page still cannot publish rows or update the atom.
        if (
          discovery?.key === accountScope &&
          discoveries.get(reads) === discovery &&
          isReusableRead(read) &&
          !response.errors.length
        ) {
          read.completedAt = Date.now();
        }
        return response;
      })
      .finally(() => {
        if (read.completedAt === undefined && reads.get(key) === read)
          reads.delete(key);
      }),
  };
  reads.set(key, read);
  return read;
}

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

// The read of the account failed when its scopes could not be found or a
// whole scope's request failed. A vault the server could not read inside an
// answered scope fails that vault alone: its last rows stay, read-only
// (getReadOnlyPortfolioPositions), and the page states what it read. One
// such vault used to fail the page of an account with nothing in it (QA 052)
function hasFailures(failures: ReturnType<typeof seedFailures>) {
  return (
    failures.discovery ||
    Array.from(failures.scopes.values()).some(
      (entry) => entry.failure === 'scope',
    )
  );
}

/**
 * Every position of the active wallet across its earn accounts, fetched one
 * (account, network, provider) scope at a time so the page fills in as the
 * scopes land. The last responses stay in the Earn context per account.
 * Desktop can reuse a recent complete response after rediscovering its scope.
 * A scope that fails keeps what it showed before; a full refresh drops scopes
 * the wallet no longer holds on. `refresh({ provider })` fetches only that
 * provider again, which is what a settled claim / stake asks for.
 */
export function useEarnPortfolioPositions({
  isActive,
  sharedCurrency,
}: {
  isActive: boolean;
  /** Desktop Home and Portfolio share the ledger-inclusive, fiat-valued view. */
  sharedCurrency?: string;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { account, indexedAccount } = activeAccount;
  const accountId = account?.id ?? '';
  const indexedAccountId =
    account?.indexedAccountId || indexedAccount?.id || '';
  const owner = earnPortfolioAccountScope({ account, indexedAccountId });
  const shared = sharedCurrency !== undefined;
  const accountKey = earnPositionCacheKey(owner, sharedCurrency);
  const [discovered, setDiscovered] = useState<{
    accountKey: string;
    requests: IPositionsRequest[];
    assets: IEarnAvailableAssetV2[];
  }>();
  // Retire this page's queued reads on blur without cancelling a sibling's
  // request for the same account. The shared cache key stays independent.
  const paused = shared && !isActive;
  const accountScope = useCommittedEarnScopeGuard(
    paused ? stableStringify(['paused', accountKey]) : accountKey,
  );
  const walletKey = useEarnAccountKey();
  const earnAccountKey = earnPositionCacheKey(walletKey, sharedCurrency);
  const [cache, setCache] = useEarnPortfolioPositionsAtom();
  const cacheRef = useRef(cache);
  const bucket = earnAccountKey ? cache[earnAccountKey] : undefined;
  const cached =
    bucket?.accountScope === accountKey ? bucket.scopes : EMPTY_CACHE;
  const cachedFailures =
    bucket?.accountScope === accountKey ? bucket.failures : undefined;
  // A sibling can publish one scope while others are still in flight.
  const pendingSeed =
    Object.keys(cached).length === 0 ||
    Boolean(
      shared &&
      bucket?.accountScope === accountKey &&
      bucket.requestedScopes?.some(({ key }) => !cached[key]),
    );
  // Never re-run account activation just because a sibling wrote a scope.
  const resultsRef = useRef(
    new Map<string, IEarnPortfolioPositionsResponse>(Object.entries(cached)),
  );
  const cachedRef = useRef(cached);
  const pendingSeedRef = useRef(pendingSeed);
  const cachedFailuresRef = useRef(cachedFailures);
  useLayoutEffect(() => {
    if (shared && earnAccountKey && cached !== cachedRef.current) {
      resultsRef.current = new Map(Object.entries(cached));
    }
    cacheRef.current = cache;
    cachedRef.current = cached;
    pendingSeedRef.current = pendingSeed;
    cachedFailuresRef.current = cachedFailures;
  }, [cache, cached, cachedFailures, earnAccountKey, pendingSeed, shared]);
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
  // Cached rows can render immediately. A home switching readers still needs
  // to know when this activation (including discovery) finishes a full read.
  const [settledScope, setSettledScope] = useState<typeof accountScope>();
  const [isLoadingState, setIsLoadingState] = useState(pendingSeed);
  const isSeeded = resultsState.accountKey === accountKey;
  const results =
    isSeeded && !(shared && earnAccountKey) ? resultsState.results : cached;
  const isLoading = isSeeded ? isLoadingState : pendingSeed;
  const hasError =
    failureState.accountKey === accountKey
      ? failureState.hasError
      : hasFailures(seedFailures(cached, cachedFailures));
  // A full refresh or unmount retires the previous group. Partial reads
  // can replace a provider's response without cancelling the other providers.
  const readGroupRef = useRef(new Map<string, number>());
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

  const publishFailures = useCallback(
    (requestedScopes?: IEarnPortfolioReadScope[]) => {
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
          const current =
            prev[earnAccountKey]?.accountScope === accountKey
              ? prev[earnAccountKey]
              : undefined;
          if (
            !hasCurrentFailure &&
            !requestedScopes &&
            Object.keys(byScope).length === 0 &&
            !current
          )
            return prev;
          // Only full discovery can remove scopes. Keep the latest value
          // of every surviving key, including writes from a detail page.
          const scopes = current?.scopes ?? byScope;
          const wanted =
            requestedScopes && new Set(requestedScopes.map(({ key }) => key));
          return carryPortfolioReads(prev, {
            ...prev,
            [earnAccountKey]: {
              ...current,
              ...(requestedScopes && { requestedScopes }),
              accountScope: accountKey,
              scopes: wanted
                ? Object.fromEntries(
                    Object.entries(scopes).filter(
                      ([key]) => wanted.has(key) || byScope[key],
                    ),
                  )
                : scopes,
              failures: savedFailures,
            },
          });
        });
      }
    },
    [accountKey, accountScope, earnAccountKey, setCache],
  );

  const publish = useCallback(
    (update?: { key: string; response: IEarnPortfolioPositionsResponse }) => {
      const byScope = Object.fromEntries(resultsRef.current);
      if (!shared || !earnAccountKey)
        setResultsState({ accountKey, results: byScope });
      if (shared && !update) return;
      if (earnAccountKey) {
        setCache((prev) => {
          if (!accountScope.isCurrent()) return prev;
          const current =
            prev[earnAccountKey]?.accountScope === accountKey
              ? prev[earnAccountKey]
              : undefined;
          let scopes = byScope;
          if (shared && update) {
            // A sibling can have updated another provider in this same batch.
            const previous = current?.scopes[update.key];
            scopes = {
              ...current?.scopes,
              [update.key]: previous
                ? keepFailedVaultPositions({
                    previous,
                    response: update.response,
                  })
                : update.response,
            };
          }
          return carryPortfolioReads(prev, {
            ...prev,
            [earnAccountKey]: { ...current, accountScope: accountKey, scopes },
          });
        });
      }
    },
    [accountKey, accountScope, earnAccountKey, setCache, shared],
  );

  const refreshPositions = useCallback(
    async (
      options?: IRefreshOptions & { failedOnly?: boolean },
      automatic = false,
    ) => {
      if (paused || !accountScope.isCurrent()) {
        return;
      }
      const isPartial = Boolean(options?.provider || options?.networkId);
      const retryFailedScopes =
        options?.failedOnly && !isPartial && !failuresRef.current.discovery;
      const fullRead = !isPartial && !retryFailedScopes;
      const desktopPositions = isEarnDesktopDesignPlatform();
      const canReuse = automatic && desktopPositions;
      // Home and a pushed Portfolio can both receive the same event. Compare
      // event identity, never just provider or time: a later settlement (or
      // manual refresh) must supersede the pending read.
      const settlement =
        shared && options && 'orderId' in options ? options : undefined;
      const reads = readsFor(cacheRef.current);
      if (desktopPositions && !automatic) {
        const matches = (read: IPositionRead) =>
          read.accountScope === accountKey &&
          (!options?.provider || options.provider === read.request.provider) &&
          (!options?.networkId ||
            options.networkId === read.request.networkId) &&
          (!retryFailedScopes ||
            failuresRef.current.scopes.get(read.request.key)?.failure);
        for (const read of reads.values()) {
          if (matches(read) && (!settlement || settlement !== read.settlement))
            read.reusable = false;
        }
        for (const response of resultsRef.current.values()) {
          const record = verifiedResponses.get(response);
          if (record && matches(record.read))
            verifiedResponses.delete(response);
        }
      }
      if (!isActive) return;
      if (desktopPositions) observePositionChanges();
      if (fullRead) {
        readGroupRef.current = new Map();
      }
      const group = readGroupRef.current;
      if (!accountId && !indexedAccountId) {
        resultsRef.current.clear();
        failuresRef.current.discovery = false;
        failuresRef.current.scopes.clear();
        publishFailures(shared ? [] : undefined);
        publish();
        setSettledScope(accountScope);
        setIsLoadingState(false);
        return;
      }
      // A settlement can replace a provider during an Electron account load.
      // Wait for the latest read of each affected provider, not a retired order.
      sentSeqRef.current += 1;
      const discoverySeq = sentSeqRef.current;
      const joinsRead =
        fullRead || (platformEnv.isDesktop && shared && group.size > 0);
      const channel = fullRead
        ? 'all'
        : stableStringify([options?.provider, options?.networkId]);
      if (joinsRead) group.set(channel, discoverySeq);
      const isStale = () =>
        group !== readGroupRef.current ||
        !accountScope.isCurrent() ||
        (joinsRead && group.get(channel) !== discoverySeq);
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
          ({ assets, accounts } = await (shared
            ? discoverSharedPositions(
                reads,
                accountKey,
                accountId,
                indexedAccountId,
                automatic || isPartial || Boolean(retryFailedScopes),
                Boolean(retryFailedScopes),
              )
            : discoverPositions(accountId, indexedAccountId)));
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
          includeAirdrops: shared,
        });
        if (!isPartial && discoverySeq >= membershipRef.current.seq) {
          if (shared) {
            setDiscovered({ accountKey, requests, assets });
            if (
              fullRead &&
              requests.some(({ key }) => !resultsRef.current.has(key))
            )
              setIsLoadingState(true);
          }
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
          publishFailures(
            shared
              ? requests.map(({ key, networkId, provider }) => ({
                  key,
                  networkId,
                  provider,
                }))
              : undefined,
          );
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
              let read: IPositionRead | undefined;
              try {
                const key = positionReadKey(accountKey, request);
                const cachedResponse = resultsRef.current.get(request.key);
                const verified =
                  cachedResponse && verifiedResponses.get(cachedResponse);
                if (
                  canReuse &&
                  verified?.key === key &&
                  isReusableRead(verified.read) &&
                  !failuresRef.current.scopes.get(request.key)?.failure &&
                  Date.now() - verified.readAt < POSITION_REOPEN_FRESH_MS
                ) {
                  return;
                }
                read = desktopPositions
                  ? readPositionScope({
                      accountScope: accountKey,
                      reads,
                      key,
                      request,
                      reuseRead: canReuse,
                      settlement,
                    })
                  : undefined;
                const response = await (read?.promise ??
                  backgroundApiProxy.serviceStaking.getPortfolioPositions(
                    request,
                  ));
                if (
                  isScopeStale(request.key) ||
                  (shared && read && !read.reusable) ||
                  (shownSeqRef.current.get(request.key) ?? 0) > seq
                ) {
                  return;
                }
                if (read && reads.get(key) === read) reads.delete(key);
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
                if (read && !response.errors.length && isReusableRead(read)) {
                  verifiedResponses.set(response, {
                    key,
                    read,
                    readAt: read.completedAt ?? Date.now(),
                  });
                }
                resultsRef.current.set(
                  request.key,
                  previous
                    ? keepFailedVaultPositions({ previous, response })
                    : response,
                );
                publish({ key: request.key, response });
              } catch {
                // Keep what this scope showed before; the next refresh retries.
                const previousFailure = failuresRef.current.scopes.get(
                  request.key,
                );
                if (
                  !isScopeStale(request.key) &&
                  (!shared || !read || read.reusable) &&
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
        if (joinsRead && !isStale()) {
          group.delete(channel);
          if (!group.size) setSettledScope(accountScope);
          if (fullRead) setIsLoadingState(false);
        }
      }
    },
    [
      isActive,
      shared,
      paused,
      accountId,
      accountKey,
      indexedAccountId,
      accountScope,
      publish,
      publishFailures,
    ],
  );

  const refresh = useCallback(
    (options?: IRefreshOptions & { failedOnly?: boolean }) =>
      refreshPositions(options),
    [refreshPositions],
  );
  const refreshAutomatically = useCallback(
    () => refreshPositions(undefined, true),
    [refreshPositions],
  );

  const refreshRef = useRef(refreshAutomatically);
  useLayoutEffect(() => {
    refreshRef.current = refreshAutomatically;
  }, [refreshAutomatically]);
  useLayoutEffect(() => {
    if (!isActive) {
      if (shared) loadedAccountKeyRef.current = undefined;
      return;
    }
    if (loadedAccountKeyRef.current === accountKey) return;
    const previousAccountKey = loadedAccountKeyRef.current;
    loadedAccountKeyRef.current = accountKey;
    for (const read of readsFor(cacheRef.current).values()) {
      if (read.accountScope === previousAccountKey) read.reusable = false;
    }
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
    setIsLoadingState(pendingSeedRef.current);
  }, [accountKey, isActive, shared, publishFailures]);
  const passiveConnectedRef = useRef(false);
  const lastPassiveRefreshRef = useRef<typeof refreshAutomatically | undefined>(
    undefined,
  );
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
    lastPassiveRefreshRef.current = refreshAutomatically;
    void refreshAutomatically();
  }, [accountKey, isActive, refreshAutomatically]);

  useEffect(
    () => () => {
      // Unmount: no in-flight scope may publish into a page that is gone.
      readGroupRef.current = new Map();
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

  const discovery =
    discovered?.accountKey === accountKey ? discovered : undefined;
  const hasIncompletePrincipal = useMemo(
    () =>
      Boolean(
        shared &&
        discovery?.requests.some(({ key, provider, networkId }) =>
          results[key]?.errors.some((error) =>
            discovery.assets.some(
              (asset) =>
                asset.type === 'normal' &&
                asset.networkId === networkId &&
                asset.provider.toLowerCase() === provider.toLowerCase() &&
                asset.symbol?.toLowerCase() === error.symbol.toLowerCase() &&
                (!asset.vault ||
                  !error.vault ||
                  normalizeTaskAccountAddress(networkId, asset.vault) ===
                    normalizeTaskAccountAddress(networkId, error.vault)),
            ),
          ),
        ),
      ),
    [shared, discovery, results],
  );
  return {
    response,
    hasIncompletePrincipal,
    readOnlyPositions,
    hasSettledRead: settledScope === accountScope,
    isLoading,
    hasError,
    refresh,
    failures,
    results,
    requests: discovery?.requests,
    positionAssets: shared
      ? (discovery?.assets ?? EMPTY_POSITION_ASSETS)
      : undefined,
  };
}
