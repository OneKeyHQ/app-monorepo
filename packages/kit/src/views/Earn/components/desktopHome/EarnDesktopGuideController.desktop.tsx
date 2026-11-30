import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { EarnNavigation } from '../../earnUtils';

import { EarnDesktopFloatingGuide } from './EarnDesktopFloatingGuide';
import { EarnDesktopGuidePortal } from './EarnDesktopGuidePortal';
import { EARN_GUIDE_SYMBOL, getEarnGuideNetworkId } from './earnGuide.utils';
import { earnGuideStore } from './earnGuideStore';
import {
  beginGuideDepositOrigin,
  cancelGuideDepositOrigin,
} from './guideDepositOrigin';
import { useEarnFloatingGuideActions } from './useEarnFloatingGuideActions';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard.desktop';

import type { IEarnDesktopGuideControllerProps } from './EarnDesktopGuideController';
import type { IEarnDesktopHoldOffer } from './earnDesktopHome.utils';

export function EarnDesktopGuideController({
  guide,
  currentScope,
  isScopePending,
  isActive,
  onOpenPortfolio,
}: IEarnDesktopGuideControllerProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const selectorGuard = useEarnGuideSelectorGuard({
    scope: guide.scope,
    currentScope,
    isScopePending,
  });
  const viewGuard = useCommittedEarnScopeGuard(
    isActive ? 'active' : 'inactive',
  );
  const actions = useEarnFloatingGuideActions({
    guide,
    enabled: isActive && guide.isShown,
    selectorGuard,
  });
  const [previewCollapsed, setPreviewCollapsed] = useState(false);
  const skipRevisionRef = useRef(0);
  useEffect(() => setPreviewCollapsed(false), [guide.isPreview, guide.scope]);
  const canAct = guide.scope === currentScope;
  const canActNow = useCallback(
    () =>
      canAct && isActive && viewGuard.isCurrent() && selectorGuard.isCurrent(),
    [canAct, isActive, selectorGuard, viewGuard],
  );
  const handleCollapse = useCallback(() => {
    if (!canActNow()) return;
    if (guide.isPreview) setPreviewCollapsed(true);
    else earnGuideStore.setCollapsed(guide.scope, true);
  }, [canActNow, guide.isPreview, guide.scope]);
  const handleExpand = useCallback(() => {
    if (!canActNow()) return;
    if (guide.isPreview) setPreviewCollapsed(false);
    else earnGuideStore.setCollapsed(guide.scope, false);
  }, [canActNow, guide.isPreview, guide.scope]);
  const handleSkip = useCallback(() => {
    if (!canActNow()) return;
    if (guide.isPreview) {
      earnGuideStore.setPreview(undefined);
      return;
    }
    const scope = guide.scope;
    skipRevisionRef.current += 1;
    const revision = skipRevisionRef.current;
    earnGuideStore.setSkipped(scope, true);
    const toast = Toast.message({
      title: ETranslations.earn_guide_hidden__msg,
      actions: [
        {
          testID: 'earn-floating-guide-undo',
          label: intl.formatMessage({ id: ETranslations.menu_undo }),
          onPress: () => {
            try {
              if (
                revision === skipRevisionRef.current &&
                earnGuideStore.getSnapshot().saved[scope]?.skipped
              ) {
                earnGuideStore.setSkipped(scope, false);
              }
            } finally {
              toast?.close();
            }
          },
        },
      ],
    });
  }, [canActNow, guide.isPreview, guide.scope, intl]);
  const handlePortfolio = useCallback(() => {
    if (!canActNow()) return;
    const snapshot = earnGuideStore.getSnapshot();
    if (
      !guide.isPreview &&
      !snapshot.pendingReconciliation?.[guide.scope] &&
      !snapshot.pendingSubmitted?.[guide.scope]
    ) {
      earnGuideStore.save(guide.scope, { completed: true, flowVersion: 2 });
    }
    onOpenPortfolio();
  }, [canActNow, guide.isPreview, guide.scope, onOpenPortfolio]);
  const handleDeposit = useCallback(
    (offer: IEarnDesktopHoldOffer) => {
      const snapshot = earnGuideStore.getSnapshot();
      if (
        !canActNow() ||
        guide.isPreview ||
        snapshot.pendingReconciliation?.[guide.scope] ||
        snapshot.pendingSubmitted?.[guide.scope] ||
        actions.offer?.key !== offer.key
      )
        return;
      const origin = actions.captureDepositOrigin();
      if (!origin) return;
      const token = beginGuideDepositOrigin(origin);
      if (!token) return;
      try {
        EarnNavigation.pushToEarnOffersDeposit(navigation, {
          symbol: EARN_GUIDE_SYMBOL,
          networkId: getEarnGuideNetworkId(),
          offerKey: offer.key,
          wide: true,
          guideOrigin: token,
        });
      } catch (error) {
        cancelGuideDepositOrigin(token);
        throw error;
      }
    },
    [actions, canActNow, guide.isPreview, guide.scope, navigation],
  );

  const submissionStatus =
    guide.persistenceStatus ?? guide.reconciliationStatus;
  if (!isActive || !guide.isShown || !canAct) return null;
  return (
    <EarnDesktopGuidePortal>
      <EarnDesktopFloatingGuide
        state={guide.state}
        hasWallet={Boolean(guide.live?.hasWallet)}
        collapsed={guide.isPreview ? previewCollapsed : guide.isCollapsed}
        usdcStatus={actions.usdcStatus}
        offer={actions.offer}
        offerLoading={actions.offerLoading}
        offerError={actions.offerError}
        depositDisabled={
          !actions.depositReady || guide.isPreview || Boolean(submissionStatus)
        }
        submissionStatus={submissionStatus}
        onRetrySave={() => {
          if (
            canActNow() &&
            !guide.isPreview &&
            earnGuideStore.getSnapshot().pendingSubmitted?.[guide.scope]
              ?.status === 'failed'
          ) {
            void earnGuideStore.retrySubmitted(guide.scope);
          }
        }}
        networkLogoURI={actions.networkLogoURI}
        onCollapse={handleCollapse}
        onExpand={handleExpand}
        onSkip={handleSkip}
        gasActions={actions.gasActions}
        usdcActions={actions.usdcActions}
        onDeposit={handleDeposit}
        onPortfolio={handlePortfolio}
        onTutorial={() => {
          if (canActNow()) actions.onTutorial();
        }}
        onConnectWallet={() => {
          if (canActNow()) actions.onConnectWallet();
        }}
        onRetryUsdc={() => {
          if (canActNow()) actions.onRetryUsdc();
        }}
        onRetryOffer={() => {
          if (canActNow()) actions.onRetryOffer();
        }}
      />
    </EarnDesktopGuidePortal>
  );
}
