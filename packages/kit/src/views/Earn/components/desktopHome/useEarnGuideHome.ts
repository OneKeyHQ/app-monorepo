import { useCallback, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { EarnNavigation } from '../../earnUtils';

import {
  EARN_GUIDE_SYMBOL,
  getEarnGuideNetworkId,
  getEarnGuideOfferKey,
  getGuideProgress,
} from './earnGuide.utils';
import { earnGuideStore } from './earnGuideStore';
import { useEarnDesktopGuide } from './useEarnDesktopGuide';
import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';

import type { IEarnHomeModel } from '../phoneHome/useEarnHomeModel';

export type IEarnGuideHome = {
  /**
   * The entry card on the Trending USDC row (D120, P456); without a wallet
   * its button connects one (D127, P463)
   */
  entry?: 'wallet' | 'noWallet';
  /** The folded guide: the pill (D125), the bar on a phone (P402) */
  bar?: { done: number; total: number };
  /** Earn, or the USDC row under the entry card: the guide's Earn window */
  onEarn: () => void;
  onConnectWallet: () => void;
  /** The entry card's X folds the guide */
  onFold: () => void;
  /** The pill: the current step's card, or the entry card with no wallet */
  onOpenStep: () => void;
  /** The pill's X: hidden until the next launch, with Undo (D126, P462) */
  onHide: () => void;
};

/** What the guide reads from the home's model */
export type IEarnGuideHomeModel = Pick<
  IEarnHomeModel,
  | 'activeAccount'
  | 'hasNoWallet'
  | 'hasPositions'
  | 'hasCurrentDesktopOwner'
  | 'isPortfolioSettled'
  | 'isPrincipalVerified'
> & {
  accountMarkets: Pick<IEarnHomeModel['accountMarkets'], 'hasPositionSnapshot'>;
  wallet: Pick<
    IEarnHomeModel['wallet'],
    'isGuideBalanceReady' | 'networkGroups'
  >;
};

/**
 * The guide on the Earn home, D and P alike: tells the guide what the home
 * knows about the account (the only caller of useEarnDesktopGuide), and what
 * the home shows of it. Off, it shows and saves nothing
 */
export function useEarnGuideHome({
  model,
  isActive,
  enabled = true,
}: {
  model: IEarnGuideHomeModel;
  isActive: boolean;
  enabled?: boolean;
}): IEarnGuideHome {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const {
    activeAccount,
    hasNoWallet,
    hasPositions,
    hasCurrentDesktopOwner,
    isPortfolioSettled,
    isPrincipalVerified,
    accountMarkets,
    wallet,
  } = model;
  const accountId = activeAccount.account?.id;
  const indexedAccountId = activeAccount.indexedAccount?.id;
  const { scope: currentScope, isPending } = useEarnDesktopGuideScope({
    accountId,
    indexedAccountId,
  });
  const isPositionsLoading =
    !hasCurrentDesktopOwner ||
    !isPortfolioSettled ||
    !isPrincipalVerified ||
    !accountMarkets.hasPositionSnapshot;
  const { guide } = useEarnDesktopGuide({
    accountId,
    indexedAccountId,
    walletId: activeAccount.wallet?.id,
    hasWallet: !hasNoWallet,
    hasPositions,
    isLoading:
      !enabled ||
      !activeAccount.ready ||
      (!hasNoWallet && (isPositionsLoading || !wallet.isGuideBalanceReady)),
    walletNetworkGroups: wallet.networkGroups,
    resolvedScope: currentScope,
    isScopePending: isPending,
  });
  const selectorGuard = useEarnGuideSelectorGuard({
    scope: guide.scope,
    currentScope,
    isScopePending: isPending,
  });
  const viewGuard = useCommittedEarnScopeGuard(
    isActive ? 'active' : 'inactive',
  );
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
  });
  const { scope, isShown, isCollapsed, isCardOpen, live, flow } = guide;
  const isCurrentScope = scope === currentScope && !isPending;
  const hasWallet = Boolean(live?.hasWallet);
  const canActNow = useCallback(
    () =>
      enabled &&
      isCurrentScope &&
      isActive &&
      viewGuard.isCurrent() &&
      selectorGuard.isCurrent(),
    [enabled, isActive, isCurrentScope, selectorGuard, viewGuard],
  );
  const onEarn = useCallback(() => {
    if (!canActNow()) return;
    // From here the pill keeps the progress: the window closed, the guide is
    // folded (D123)
    earnGuideStore.setCollapsed(scope, true);
    EarnNavigation.pushToEarnOffersDeposit(navigation, {
      symbol: EARN_GUIDE_SYMBOL,
      networkId: getEarnGuideNetworkId(),
      offerKey: getEarnGuideOfferKey(),
      allNetworks: true,
      guide: true,
    });
  }, [canActNow, navigation, scope]);
  const onConnectWallet = useCallback(() => {
    if (canActNow()) showAccountSelector();
  }, [canActNow, showAccountSelector]);
  const onFold = useCallback(() => {
    if (canActNow()) earnGuideStore.setCollapsed(scope, true);
  }, [canActNow, scope]);
  const onOpenStep = useCallback(() => {
    if (!canActNow()) return;
    if (!hasWallet) {
      earnGuideStore.setCollapsed(scope, false);
      return;
    }
    onEarn();
  }, [canActNow, hasWallet, onEarn, scope]);
  const hideRevisionRef = useRef(0);
  const onHide = useCallback(() => {
    if (!canActNow()) return;
    hideRevisionRef.current += 1;
    const revision = hideRevisionRef.current;
    earnGuideStore.hideForSession(scope);
    const toast = Toast.message({
      title: intl.formatMessage({ id: ETranslations.earn_guide_hidden__msg }),
      actions: [
        {
          testID: 'earn-guide-undo',
          label: intl.formatMessage({ id: ETranslations.menu_undo }),
          onPress: () => {
            try {
              // Only the latest hide's toast brings its account's guide back
              if (revision === hideRevisionRef.current) {
                earnGuideStore.showForSession(scope);
              }
            } finally {
              toast?.close();
            }
          },
        },
      ],
    });
  }, [canActNow, intl, scope]);

  // No pill while a window shows a step card (D120)
  const isVisible =
    enabled && isActive && isShown && isCurrentScope && !isCardOpen;
  const isEntry = isVisible && !isCollapsed && !live?.hasPositions;
  const { done, total } = getGuideProgress(flow);
  let entry: IEarnGuideHome['entry'];
  if (isEntry) entry = hasWallet ? 'wallet' : 'noWallet';
  const hasBar = isVisible && !isEntry;
  return useMemo(
    () => ({
      entry,
      bar: hasBar ? { done, total } : undefined,
      onEarn,
      onConnectWallet,
      onFold,
      onOpenStep,
      onHide,
    }),
    [
      done,
      entry,
      hasBar,
      onConnectWallet,
      onEarn,
      onFold,
      onHide,
      onOpenStep,
      total,
    ],
  );
}
