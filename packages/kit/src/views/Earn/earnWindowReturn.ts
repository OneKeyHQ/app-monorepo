import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { useNavigation, useRoute } from '@react-navigation/native';

import { rootNavigationRef } from '@onekeyhq/components';
import {
  useAccountSelectorStorageInitDoneAtom,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import type {
  EModalStakingRoutes,
  ETabEarnRoutes,
  IEarnWindowScope,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { createExternalEarnReturnGuard } from './externalEarnReturnGuard';
import { isEarnOwnerGuardedAccount } from './hooks/earnOwnerGuard';
import { useVerifiedExternalWalletOwner } from './hooks/useVerifiedExternalWalletOwner';

import type { IExternalEarnReturnGuard } from './externalEarnReturnGuard';

// Back from a page a window opened (the Earn window's Details, the Loans
// window's Manage) opens that window again as it was left (demo 10-30).
// Only a plain back does: the page's back arrow, the header's, the
// browser's. The breadcrumb and the tab bar go where they always go, and so
// does Back once a deposit, a withdrawal or a loan went out from the page

export type IEarnWindowReturn =
  | {
      screen: EModalStakingRoutes.ManagePosition;
      params: IModalStakingParamList[EModalStakingRoutes.ManagePosition];
    }
  | {
      screen: EModalStakingRoutes.EarnLoanRouter;
      params: IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter];
    };

type ITicket = {
  window: IEarnWindowReturn;
  scope: IEarnWindowScope;
  // The page the window closed for: by its name until it shows, then by
  // its key
  pageName: ETabEarnRoutes;
  pageKey?: string;
  leftAt: number;
  ownerGuard?: IExternalEarnReturnGuard;
  claimTimer?: ReturnType<typeof setTimeout>;
};

// One at a time: the last page a window opened
let ticket: ITicket | undefined;

// The pages that read which window opened them follow the ticket
const ticketListeners = new Set<() => void>();
const notifyTicket = () => ticketListeners.forEach((listener) => listener());
const subscribeTicket = (listener: () => void) => {
  ticketListeners.add(listener);
  return () => {
    ticketListeners.delete(listener);
  };
};

function clearTicket(mine: ITicket | undefined) {
  if (!mine || ticket !== mine) return;
  ticket = undefined;
  if (mine.claimTimer) clearTimeout(mine.claimTimer);
  mine.ownerGuard?.dispose();
  notifyTicket();
}

// A page showing later than this after its window closed isn't that one
const CLAIM_MS = 5000;
// The screen under the page settles before the window opens over it
const REOPEN_DELAY_MS = 80;

export function leaveEarnWindowFor(
  pageName: ETabEarnRoutes,
  window: IEarnWindowReturn,
  scope: IEarnWindowScope,
) {
  if (scope.networkId && ('anonymous' in scope || scope.accountId)) {
    let ownerGuard: IExternalEarnReturnGuard | undefined;
    // An external wallet's way back needs its verified owner wherever the
    // desktop design runs; native's owner guard is a stub until the phone
    // design brings it
    if ('accountId' in scope && isEarnOwnerGuardedAccount(scope.accountId)) {
      if (scope.ownerToken && scope.ownerRevision) {
        ownerGuard = createExternalEarnReturnGuard({
          accountId: scope.accountId,
          ownerToken: scope.ownerToken,
          ownerRevision: scope.ownerRevision,
        });
      }
      if (!ownerGuard) {
        clearTicket(ticket);
        return;
      }
    }
    clearTicket(ticket);
    const next: ITicket = {
      window,
      scope,
      pageName,
      leftAt: Date.now(),
      ownerGuard,
    };
    ticket = next;
    next.claimTimer = setTimeout(() => {
      if (!next.pageKey) clearTicket(next);
    }, CLAIM_MS);
  }
}

export const matchesEarnWindowScope = (
  a: IEarnWindowScope | undefined,
  b: IEarnWindowScope | undefined,
) => {
  if (!a || !b || a.networkId !== b.networkId) return false;
  if ('anonymous' in a) return 'anonymous' in b;
  if (!('accountId' in b) || a.accountId !== b.accountId) return false;
  const requiresOwner = Boolean(
    a.ownerToken ||
    b.ownerToken ||
    a.ownerRevision ||
    b.ownerRevision ||
    isEarnOwnerGuardedAccount(a.accountId),
  );
  return (
    !requiresOwner ||
    Boolean(
      a.ownerToken &&
      a.ownerRevision &&
      a.ownerToken === b.ownerToken &&
      a.ownerRevision === b.ownerRevision,
    )
  );
};

export function useEarnWindowScope({
  accountId,
  indexedAccountId,
  networkId,
}: {
  accountId?: string;
  indexedAccountId?: string;
  networkId?: string;
}): IEarnWindowScope | undefined {
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const [isStorageInitialized] = useAccountSelectorStorageInitDoneAtom();
  // Only a guarded account's owner is checked: elsewhere the answer is unused
  const owner = useVerifiedExternalWalletOwner(
    isEarnOwnerGuardedAccount(accountId) ? accountId : undefined,
  );
  if (!networkId || !isStorageInitialized) return undefined;
  if (accountId) {
    const isCurrentWallet =
      selectedAccount.walletId ===
      accountUtils.getWalletIdFromAccountId({ accountId });
    const isCurrentAccount = selectedAccount.othersWalletAccountId
      ? selectedAccount.othersWalletAccountId === accountId
      : isCurrentWallet &&
        selectedAccount.indexedAccountId === indexedAccountId;
    if (!isCurrentAccount) return undefined;
    if (isEarnOwnerGuardedAccount(accountId)) {
      return owner.isReady && owner.ownerToken && owner.isCurrent()
        ? {
            accountId,
            networkId,
            ownerToken: owner.ownerToken,
            ownerRevision: owner.sharedRevision,
          }
        : undefined;
    }
    return { accountId, networkId };
  }
  if (
    !selectedAccount.walletId &&
    !selectedAccount.indexedAccountId &&
    !selectedAccount.othersWalletAccountId
  )
    return { anonymous: true, networkId };
  return undefined;
}

// What moves funds into or out of a position; a claim leaves it as it was
const MOVING_LABELS = new Set<EEarnLabels>([
  EEarnLabels.Stake,
  EEarnLabels.Withdraw,
  EEarnLabels.Redeem,
  EEarnLabels.Supply,
  EEarnLabels.Borrow,
  EEarnLabels.Repay,
  EEarnLabels.Buy,
  EEarnLabels.Sell,
]);

// As a transaction goes out (the shared confirm's success)
export function captureEarnWindowReturnOnSend(
  label: EEarnLabels | undefined,
  scope: IEarnWindowScope,
) {
  const mine = ticket;
  const guardWasCurrent = !mine?.ownerGuard || mine.ownerGuard.isCurrent();
  return () => {
    if (
      label &&
      MOVING_LABELS.has(label) &&
      ticket === mine &&
      guardWasCurrent &&
      (!mine?.ownerGuard || mine.ownerGuard.isCurrent()) &&
      mine?.scope.networkId === scope.networkId &&
      'accountId' in mine.scope &&
      'accountId' in scope &&
      mine.scope.accountId === scope.accountId
    ) {
      clearTicket(mine);
    }
  };
}

type IRouteTree = {
  index?: number;
  routes?: { key: string; state?: IRouteTree }[];
};
const getRootTree = () =>
  rootNavigationRef.current?.getRootState() as IRouteTree | undefined;
const hasRoute = (tree: IRouteTree | undefined, key: string): boolean =>
  tree?.routes?.some((item) => item.key === key || hasRoute(item.state, key)) ??
  false;
const getFocusedKey = (tree: IRouteTree | undefined): string | undefined => {
  const routes = tree?.routes ?? [];
  const focused = routes[tree?.index ?? routes.length - 1];
  return focused?.state ? getFocusedKey(focused.state) : focused?.key;
};

function reopen(mine: ITicket, underKey: string | undefined) {
  setTimeout(() => {
    void (async () => {
      if (ticket !== mine) return;
      if (
        (underKey && getFocusedKey(getRootTree()) !== underKey) ||
        (mine.ownerGuard &&
          (!mine.ownerGuard.isCurrent() ||
            !(await mine.ownerGuard.verify()))) ||
        ticket !== mine ||
        (mine.ownerGuard && !mine.ownerGuard.isCurrent()) ||
        (underKey && getFocusedKey(getRootTree()) !== underKey)
      ) {
        clearTicket(mine);
        return;
      }
      clearTicket(mine);
      rootNavigationRef.current?.navigate(ERootRoutes.Modal, {
        screen: EModalRoutes.StakingModal,
        params: mine.window,
      });
    })();
  }, REOPEN_DELAY_MS);
}

/**
 * On a page a window may have opened: takes the way back once it shows.
 * Returns the window it holds the way back to, while it holds it: the
 * reserve page's Borrow goes back to the Loans window that opened it (12-04)
 */
export function useEarnWindowReturn(
  scope?: IEarnWindowScope,
): IEarnWindowReturn['screen'] | undefined {
  const navigation = useNavigation();
  const { key: routeKey, name: routeName } = useRoute();
  const getOpener = useCallback(
    () => (ticket?.pageKey === routeKey ? ticket.window.screen : undefined),
    [routeKey],
  );
  const opener = useSyncExternalStore(subscribeTicket, getOpener, getOpener);
  const accountId = scope && 'accountId' in scope ? scope.accountId : undefined;
  const anonymous = Boolean(scope && 'anonymous' in scope);
  const networkId = scope?.networkId;
  const ownerToken =
    scope && 'accountId' in scope ? scope.ownerToken : undefined;
  const ownerRevision =
    scope && 'accountId' in scope ? scope.ownerRevision : undefined;
  useEffect(() => {
    const mine = ticket;
    if (!mine) return undefined;
    const accountScope =
      networkId && accountId
        ? { accountId, networkId, ownerToken, ownerRevision }
        : undefined;
    const guestScope: IEarnWindowScope | undefined =
      networkId && anonymous ? { anonymous: true, networkId } : undefined;
    const pendingExternalScope =
      !networkId &&
      !accountId &&
      !anonymous &&
      Boolean(mine.ownerGuard?.isCurrent());
    if (
      !pendingExternalScope &&
      !matchesEarnWindowScope(mine.scope, accountScope ?? guestScope)
    ) {
      if (mine.pageKey === routeKey) clearTicket(mine);
      return undefined;
    }
    const isFor = mine?.pageKey
      ? mine.pageKey === routeKey
      : mine?.pageName === routeName && Date.now() - mine.leftAt <= CLAIM_MS;
    if (!isFor) {
      return undefined;
    }
    mine.pageKey = routeKey;
    if (mine.claimTimer) clearTimeout(mine.claimTimer);
    notifyTicket();
    const isMine = () => ticket === mine;
    // What a back from the page shows: the screen under it
    const stackRoutes = navigation.getState()?.routes ?? [];
    const underKey =
      stackRoutes[stackRoutes.findIndex((item) => item.key === routeKey) - 1]
        ?.key;
    let isReopening = false;
    const backToWindow = () => {
      if (isMine() && !isReopening) {
        isReopening = true;
        reopen(mine, underKey);
      }
    };
    let isLeavingByAction = false;
    const offRemove = navigation.addListener('beforeRemove', (event) => {
      isLeavingByAction = true;
      const { type, payload } = event.data.action;
      const isSinglePop =
        type === 'POP' && payload && 'count' in payload && payload.count === 1;
      // The page's back arrow and the header's; the breadcrumb (POP_TO) and
      // the tab bar (POP_TO_TOP) go where they always go
      if (type === 'GO_BACK' || isSinglePop) {
        setTimeout(backToWindow, 0);
      } else if (isMine()) {
        clearTicket(mine);
      }
    });
    return () => {
      offRemove();
      if (isLeavingByAction || !underKey) {
        return;
      }
      // Gone without an action: the browser's back, which brings back the
      // history entry before the page, the screen under it in front
      setTimeout(() => {
        const tree = getRootTree();
        if (!hasRoute(tree, routeKey) && getFocusedKey(tree) === underKey) {
          backToWindow();
        }
      }, 0);
    };
  }, [
    accountId,
    anonymous,
    navigation,
    networkId,
    ownerRevision,
    ownerToken,
    routeKey,
    routeName,
  ]);
  return opener;
}
