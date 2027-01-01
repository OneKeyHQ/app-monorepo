import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, Skeleton } from '@onekeyhq/components';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { showOneKeyIdLoginFailedToast } from '@onekeyhq/kit/src/views/Prime/components/oneKeyIdLoginToastUtils';
import type { ITronRewardCardState } from '@onekeyhq/kit/src/views/RewardCenter/pages/RewardCenter';
import { getCachedTronPool } from '@onekeyhq/kit/src/views/RewardCenter/pages/RewardCenter';
import { getTronClaimLabel } from '@onekeyhq/kit/src/views/RewardCenter/tronClaimLabel';
import { tronRewardActionSize } from '@onekeyhq/kit/src/views/RewardCenter/tronRewardActionSize';
import type { ISubsidyBenefit } from '@onekeyhq/shared/src/routes';

import type { ISubsidyPanel } from './DesktopSubsidyLayout';

export function useSubsidySignIn() {
  const intl = useIntl();
  const { isLoggedIn, loginOneKeyId } = useOneKeyAuth();
  const loginPendingRef = useRef(false);
  const [loginPending, setLoginPending] = useState(false);
  const isMounted = useIsMounted();
  const showLogin = async (onSuccess?: () => void) => {
    if (loginPendingRef.current) return;
    loginPendingRef.current = true;
    setLoginPending(true);
    try {
      await loginOneKeyId();
      if (isMounted.current) onSuccess?.();
    } catch (error) {
      showOneKeyIdLoginFailedToast({ error, intl });
    } finally {
      loginPendingRef.current = false;
      if (isMounted.current) setLoginPending(false);
    }
  };
  return { isLoggedIn: Boolean(isLoggedIn), loginPending, showLogin };
}

// Which benefit is open: the panel beside the sidebar on the wide page, the
// claim sheet on the narrow one.
export function useSubsidyPanels({
  wide,
  opensTronClaim,
  canResume,
}: {
  wide: boolean;
  canResume: boolean;
  opensTronClaim: boolean;
}) {
  const [activePanel, setPanel] = useState<ISubsidyPanel>('tron');
  const [claimDialogOpen, setClaimDialogOpen] = useState(false);
  const openTron = useCallback(() => {
    setPanel('tron');
    setClaimDialogOpen(!wide);
  }, [wide]);
  // Select the panel before the first member render. Only the TRON sheet
  // needs to wait for focus and the current breakpoint after sign-in.
  const [pendingTron, setPendingTron] = useState(false);
  const resumeAfterLogin = useCallback((benefit: ISubsidyBenefit) => {
    setPanel(benefit);
    setPendingTron(benefit === 'tron');
  }, []);
  useEffect(() => {
    if (!canResume || !pendingTron) return;
    setPendingTron(false);
    setClaimDialogOpen(!wide);
  }, [canResume, pendingTron, wide]);

  // The claim sheet opens once the page has settled; opening it during the
  // push transition would race the modal animation.
  const handlePageMounted = useCallback(() => {
    if (opensTronClaim && !wide) {
      setClaimDialogOpen(true);
    }
  }, [opensTronClaim, wide]);
  return {
    activePanel,
    setPanel,
    resumeAfterLogin,
    openTron,
    handlePageMounted,
    claimDialog: {
      open: claimDialogOpen,
      onClose: () => setClaimDialogOpen(false),
    },
  };
}

// What the claim panel shows until the account is resolved: the same
// structure as the loaded panel, so it settles in place instead of
// replacing a single placeholder line. Today's pool is shared by every
// address, so once it is known (any earlier open in this session) it is
// shown from the first frame; only the first open has nothing to show.
export function useLoadingClaimDetails(networkId: string | undefined) {
  const intl = useIntl();
  const cachedPool = getCachedTronPool(networkId);
  return useMemo<ITronRewardCardState['claimDetails']>(
    () => ({
      remaining: cachedPool?.remaining,
      total: cachedPool?.total,
      inventoryLoading: true,
      inventoryFallback: <Skeleton.BodyLg />,
      accountSelector: <Skeleton width={96} height="$6" />,
      claimButton: (
        <Button
          testID="subsidy-tron-claim-loading"
          variant="primary"
          {...tronRewardActionSize}
          disabled
        >
          {intl.formatMessage({ id: getTronClaimLabel(false, false) })}
        </Button>
      ),
      redeemField: null,
      redeemButton: null,
    }),
    [intl, cachedPool?.remaining, cachedPool?.total],
  );
}
