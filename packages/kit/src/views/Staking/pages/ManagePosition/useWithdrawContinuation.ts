import { useCallback, useState } from 'react';

import BigNumber from 'bignumber.js';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useEarnSelectorRevision } from '../../../Earn/hooks/useEarnSelectorRevision';

import type { IEarnDesktopHoldOffer } from '../../../Earn/components/desktopHome/earnDesktopHome.utils';

type IWithdrawReceipt = {
  amount: string;
  tokenImageUri?: string;
  offer: IEarnDesktopHoldOffer;
  fromOffer?: IEarnDesktopHoldOffer;
  isOwnerCurrent: () => boolean;
};

export function useWithdrawContinuation({
  better,
  from,
  leaveFormThen,
  growIntoRouter,
  onUnavailable,
  onContinue,
  onAbortGrow,
}: {
  better?: IEarnDesktopHoldOffer;
  from?: IEarnDesktopHoldOffer;
  leaveFormThen: (action: () => void) => void;
  growIntoRouter: (action: () => void) => void;
  onUnavailable: () => void;
  onContinue: (receipt: IWithdrawReceipt) => void;
  onAbortGrow: () => void;
}) {
  const { isOwnerCurrent } = useEarnSelectorRevision();
  const [withdrawn, setWithdrawn] = useState<IWithdrawReceipt>();
  const handleWithdrawn = useCallback(
    (info: { amount: string; tokenImageUri?: string }) => {
      if (platformEnv.isDesktop && !isOwnerCurrent()) return;
      if (!better || !new BigNumber(info.amount).gt(0)) {
        onUnavailable();
        return;
      }
      leaveFormThen(() => {
        if (platformEnv.isDesktop && !isOwnerCurrent()) return;
        setWithdrawn({
          ...info,
          offer: better,
          fromOffer: from,
          isOwnerCurrent,
        });
      });
    },
    [better, from, isOwnerCurrent, leaveFormThen, onUnavailable],
  );
  const handleDepositBetter = useCallback(() => {
    if (!withdrawn || (platformEnv.isDesktop && !withdrawn.isOwnerCurrent()))
      return;
    growIntoRouter(() => {
      if (platformEnv.isDesktop && !withdrawn.isOwnerCurrent()) {
        onAbortGrow();
        return;
      }
      onContinue(withdrawn);
      setWithdrawn(undefined);
    });
  }, [growIntoRouter, onAbortGrow, onContinue, withdrawn]);
  return {
    withdrawn,
    handleWithdrawn,
    handleDepositBetter,
    depositDisabled: Boolean(
      platformEnv.isDesktop && withdrawn && !withdrawn.isOwnerCurrent(),
    ),
  };
}
