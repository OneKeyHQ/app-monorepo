import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

import { buildHoldRows } from './earnDesktopHome.utils';
import { useContentStable } from './useContentStable';

import type {
  IEarnDesktopHoldRow,
  IEarnDesktopLendingOffer,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';

type IProtocolLists = {
  key: string;
  scope: ReturnType<typeof useCommittedEarnScopeGuard>;
  ownerScope: ReturnType<typeof useCommittedEarnScopeGuard>;
  bySymbol: Map<string, IStakeProtocolListItem[]>;
  failedSymbols: string[];
};

const EMPTY_ROWS: IEarnDesktopHoldRow[] = [];
const subscribeNothing = () => () => undefined;

export type IEarnDesktopHoldOwner = {
  isExternalOwner: boolean;
  ownerToken?: string;
  ownerRevision: string;
  isOwnerCurrent: () => boolean;
  verifyOwnerCurrent: () => Promise<boolean>;
  subscribeOwner: (listener: () => void) => () => void;
};

/**
 * What the wallet holds, a row per token over every network it sits on, with
 * what Earn offers for it on any network the wallet has an account on. The
 * protocol list is asked once per held symbol, the call the table makes when
 * a token opens; it covers every network.
 */
export function useEarnDesktopHoldRows({
  networkGroups,
  accountNetworkIds,
  trendingAssets,
  fixedRateAssets,
  lendingOffers,
  retainedLendingOffers,
  isActive,
  areWalletAssetsReady,
  isAccountAligned,
  isReady,
  hasReadError,
  owner,
}: {
  networkGroups: IEarnDesktopWalletNetworkGroup[];
  /** The networks the wallet has an account on */
  accountNetworkIds: string[];
  trendingAssets: IEarnAvailableAsset[];
  fixedRateAssets: IEarnAvailableAsset[];
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  retainedLendingOffers?: Map<string, IEarnDesktopLendingOffer[]>;
  isActive: boolean;
  areWalletAssetsReady: boolean;
  isAccountAligned: boolean;
  /** The wallet, the Earn lists and the markets have all answered */
  isReady: boolean;
  hasReadError: boolean;
  owner: IEarnDesktopHoldOwner;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const accountId = activeAccount.account?.id;
  const accountNetworkId = activeAccount.network?.id;
  const isDesktop = Boolean(platformEnv.isDesktop);
  const {
    isExternalOwner,
    ownerToken,
    ownerRevision,
    isOwnerCurrent: isExternalOwnerCurrent,
    verifyOwnerCurrent,
    subscribeOwner,
  } = owner;
  const isExternal = isDesktop && isExternalOwner;
  const isOwnerCurrent = useCallback(
    () => !isExternal || Boolean(ownerToken && isExternalOwnerCurrent()),
    [isExternal, ownerToken, isExternalOwnerCurrent],
  );
  const ownerCurrent = useSyncExternalStore(
    isExternal ? subscribeOwner : subscribeNothing,
    isOwnerCurrent,
    isOwnerCurrent,
  );
  const assets = useMemo(
    () => [...trendingAssets, ...fixedRateAssets],
    [fixedRateAssets, trendingAssets],
  );

  const heldSymbols = useMemo(() => {
    const listed = new Map(
      assets.map((asset) => [asset.symbol.toLowerCase(), asset.symbol]),
    );
    const held = new Set<string>();
    networkGroups.forEach(({ tokens }) =>
      tokens.forEach((token) => {
        const symbol = listed.get(token.symbol.toLowerCase());
        if (symbol) {
          held.add(symbol);
        }
      }),
    );
    return Array.from(held).toSorted();
  }, [assets, networkGroups]);
  const stableSymbols = useContentStable(heldSymbols);
  const symbols = isDesktop ? stableSymbols : heldSymbols;
  const ownerKey = isDesktop
    ? JSON.stringify([
        earnPortfolioAccountScope({
          account: activeAccount.account,
          indexedAccountId:
            activeAccount.account?.indexedAccountId ||
            activeAccount.indexedAccount?.id,
        }),
        accountNetworkId,
        isExternal ? ownerToken : undefined,
        ownerRevision,
        ownerCurrent,
      ])
    : 'shared';
  const ownerScope = useCommittedEarnScopeGuard(ownerKey);
  const listsKey = isDesktop
    ? JSON.stringify([ownerKey, symbols])
    : `${accountId ?? ''}|${symbols.join(',')}`;
  const scope = useCommittedEarnScopeGuard(isDesktop ? listsKey : 'shared');
  const requestDeps = useMemo(
    () => [
      accountId,
      accountNetworkId,
      isActive,
      listsKey,
      symbols,
      scope,
      ownerScope,
      isDesktop,
      isExternal,
      isOwnerCurrent,
      verifyOwnerCurrent,
    ],
    [
      accountId,
      accountNetworkId,
      isActive,
      listsKey,
      symbols,
      scope,
      ownerScope,
      isDesktop,
      isExternal,
      isOwnerCurrent,
      verifyOwnerCurrent,
    ],
  );

  const listsRef = useRef<IProtocolLists | undefined>(undefined);
  const requestSequence = useRef(0);
  const {
    result: lists,
    run,
    isLoading,
  } = usePromiseResult(
    async () => {
      requestSequence.current += 1;
      const sequence = requestSequence.current;
      const scopeIsCurrent = scope.capture();
      const canPublish = () =>
        !isDesktop ||
        (scopeIsCurrent() &&
          sequence === requestSequence.current &&
          isOwnerCurrent());
      const verifyOwner = async () => {
        try {
          return await verifyOwnerCurrent();
        } catch {
          return false;
        }
      };
      if (isDesktop && !isOwnerCurrent()) return undefined;
      // The rows stay as they were while the page is in the background
      if (!isActive && listsRef.current) {
        const cached = listsRef.current;
        if (isDesktop && cached.ownerScope !== ownerScope) return undefined;
        if (isExternal && (!(await verifyOwner()) || !canPublish()))
          return undefined;
        return cached;
      }
      if (isExternal && (!(await verifyOwner()) || !canPublish()))
        return undefined;
      const previous =
        listsRef.current?.ownerScope === ownerScope
          ? listsRef.current
          : undefined;
      const entries = await Promise.all(
        symbols.map(async (symbol) => {
          const key = symbol.toLowerCase();
          try {
            const protocols =
              await backgroundApiProxy.serviceStaking.getProtocolList({
                symbol,
                accountId,
                networkId: accountNetworkId,
                throwOnReadError: isDesktop,
              });
            return { key, symbol, protocols, failed: false };
          } catch {
            return {
              key,
              symbol,
              protocols: isDesktop ? previous?.bySymbol.get(key) : undefined,
              failed: isDesktop,
            };
          }
        }),
      );
      const next: IProtocolLists = {
        key: listsKey,
        scope,
        ownerScope,
        bySymbol: new Map(
          entries.map(({ key, protocols }) => [key, protocols ?? []]),
        ),
        failedSymbols: entries
          .filter((entry) => entry.failed)
          .map((entry) => entry.symbol),
      };
      if (isExternal && (!(await verifyOwner()) || !canPublish()))
        return undefined;
      if (!canPublish()) return undefined;
      listsRef.current = next;
      return next;
    },
    [
      accountId,
      accountNetworkId,
      isActive,
      listsKey,
      symbols,
      scope,
      ownerScope,
      isDesktop,
      isExternal,
      isOwnerCurrent,
      verifyOwnerCurrent,
    ],
    { resumeOnEffectReconnect: isDesktop, watchLoading: isDesktop },
  );

  const runRef = useRef(run);
  useLayoutEffect(() => {
    runRef.current = run;
  }, [run]);
  const requestDepsRef = useRef(requestDeps);
  useLayoutEffect(() => {
    requestDepsRef.current = requestDeps;
  }, [requestDeps]);
  const passiveConnectedRef = useRef(false);
  const lastPassiveDepsRef = useRef<typeof requestDeps | undefined>(undefined);
  const wasHiddenRef = useRef(false);
  useLayoutEffect(() => {
    if (
      isDesktop &&
      wasHiddenRef.current &&
      passiveConnectedRef.current &&
      lastPassiveDepsRef.current === requestDepsRef.current
    ) {
      void runRef.current({ triggerByDeps: true });
    }
    wasHiddenRef.current = false;
    return () => {
      wasHiddenRef.current = true;
    };
  }, [isDesktop]);
  useEffect(() => {
    passiveConnectedRef.current = true;
    return () => {
      passiveConnectedRef.current = false;
    };
  }, []);
  useEffect(() => {
    lastPassiveDepsRef.current = requestDeps;
  }, [requestDeps]);
  const currentLists =
    !isDesktop || (isAccountAligned && ownerCurrent && lists?.scope === scope)
      ? lists
      : undefined;

  const isLoaded = isReady && currentLists?.key === listsKey;
  const displayed = useRef<
    { owner: typeof ownerScope; completed: boolean } | undefined
  >(undefined);
  const sameDisplayOwner = displayed.current?.owner === ownerScope;
  const balanceOnly =
    isDesktop &&
    !isLoaded &&
    !(sameDisplayOwner && displayed.current?.completed);
  const canStartBalancePreview =
    balanceOnly &&
    Boolean(accountId) &&
    !isExternal &&
    areWalletAssetsReady &&
    !hasReadError &&
    currentLists?.key === listsKey;
  const displayLists =
    isDesktop &&
    isAccountAligned &&
    ownerCurrent &&
    sameDisplayOwner &&
    lists?.ownerScope === ownerScope
      ? lists
      : currentLists;
  const builtRows = useMemo(() => {
    if (!displayLists) return EMPTY_ROWS;
    const next = buildHoldRows({
      groups: networkGroups,
      assets,
      protocolsBySymbol: displayLists.bySymbol,
      failedProtocolSymbols: displayLists.failedSymbols,
      lendingOffers,
      retainedLendingOffers,
      accountNetworkIds,
    });
    if (!isDesktop || isLoaded) return next;
    if (balanceOnly) {
      // A confirmed deposit target establishes eligibility. The highest rate
      // is unknown until public markets complete, so publish only the balance.
      return next
        .filter((row) => !row.offersUnavailable)
        .map((row) => ({ ...row, offersUnavailable: true, offers: [] }));
    }
    return next.map((row) => ({ ...row, offersUnavailable: true }));
  }, [
    isDesktop,
    isLoaded,
    balanceOnly,
    accountNetworkIds,
    assets,
    lendingOffers,
    retainedLendingOffers,
    displayLists,
    networkGroups,
  ]);
  // The protocol lists are asked again when the page comes back into focus
  const rows = useContentStable(builtRows);
  // Keep visible balances while the same wallet discovers more symbols.
  // Fresh wallet groups still remove spent tokens, and only current offers can open.
  useLayoutEffect(() => {
    if (isLoaded) {
      displayed.current = rows.length
        ? { owner: ownerScope, completed: true }
        : undefined;
    } else if (canStartBalancePreview && rows.length && !sameDisplayOwner) {
      displayed.current = { owner: ownerScope, completed: false };
    }
  }, [
    canStartBalancePreview,
    isLoaded,
    ownerScope,
    rows.length,
    sameDisplayOwner,
  ]);
  const isDisplayReady =
    isLoaded ||
    (isDesktop &&
      rows.length > 0 &&
      (sameDisplayOwner || canStartBalancePreview));

  return {
    rows,
    scopeKey: listsKey,
    failedSymbols: currentLists?.failedSymbols,
    isRetrying: Boolean(currentLists?.failedSymbols.length && isLoading),
    retry: run,
    isLoaded,
    isDisplayReady,
    isDisplayUnavailable: isDesktop && hasReadError && !isDisplayReady,
  };
}
