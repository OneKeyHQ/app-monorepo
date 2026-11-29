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
  bySymbol: Map<string, IStakeProtocolListItem[]>;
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
  isActive,
  isReady,
  owner,
}: {
  networkGroups: IEarnDesktopWalletNetworkGroup[];
  /** The networks the wallet has an account on */
  accountNetworkIds: string[];
  trendingAssets: IEarnAvailableAsset[];
  fixedRateAssets: IEarnAvailableAsset[];
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  isActive: boolean;
  /** The wallet, the Earn lists and the markets have all answered */
  isReady: boolean;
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

  const symbols = useMemo(() => {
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
  const listsKey = isDesktop
    ? JSON.stringify([
        earnPortfolioAccountScope({
          account: activeAccount.account,
          indexedAccountId:
            activeAccount.account?.indexedAccountId ||
            activeAccount.indexedAccount?.id,
        }),
        accountNetworkId,
        symbols,
        isExternal ? ownerToken : undefined,
        ownerRevision,
        ownerCurrent,
      ])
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
      isDesktop,
      isExternal,
      isOwnerCurrent,
      verifyOwnerCurrent,
    ],
  );

  const listsRef = useRef<IProtocolLists | undefined>(undefined);
  const requestSequence = useRef(0);
  const { result: lists, run } = usePromiseResult(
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
        if (isDesktop && cached.scope !== scope) return undefined;
        if (isExternal && (!(await verifyOwner()) || !canPublish()))
          return undefined;
        return cached;
      }
      if (isExternal && (!(await verifyOwner()) || !canPublish()))
        return undefined;
      const entries = await Promise.all(
        symbols.map(async (symbol) => {
          const list = await backgroundApiProxy.serviceStaking
            .getProtocolList({
              symbol,
              accountId,
              networkId: accountNetworkId,
            })
            .catch(() => [] as IStakeProtocolListItem[]);
          return [symbol.toLowerCase(), list] as const;
        }),
      );
      const next: IProtocolLists = {
        key: listsKey,
        scope,
        bySymbol: new Map(entries),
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
      isDesktop,
      isExternal,
      isOwnerCurrent,
      verifyOwnerCurrent,
    ],
    { resumeOnEffectReconnect: isDesktop },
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
    !isDesktop || (ownerCurrent && lists?.scope === scope) ? lists : undefined;

  const builtRows = useMemo(
    () =>
      currentLists
        ? buildHoldRows({
            groups: networkGroups,
            assets,
            protocolsBySymbol: currentLists.bySymbol,
            lendingOffers,
            accountNetworkIds,
          })
        : EMPTY_ROWS,
    [accountNetworkIds, assets, lendingOffers, currentLists, networkGroups],
  );
  // The protocol lists are asked again when the page comes back into focus
  const rows = useContentStable(builtRows);

  return {
    rows,
    // A list for an older set of symbols would show the wrong rows
    isLoaded: isReady && currentLists?.key === listsKey,
  };
}
