import { useCallback, useState } from 'react';

import BigNumber from 'bignumber.js';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useEarnSelectorRevision } from '../../../Earn/hooks/useEarnSelectorRevision';

import type { IEarnDesktopHoldOffer } from '../../../Earn/components/desktopHome/earnDesktopHome.utils';

type IWithdrawReceipt = {
  amount: string;
  symbol?: string;
  tokenImageUri?: string;
  isQueued?: boolean;
  offer?: IEarnDesktopHoldOffer;
  fromOffer?: IEarnDesktopHoldOffer;
  isOwnerCurrent: () => boolean;
};

export function useWithdrawContinuation({
  better,
  depositSymbol,
  from,
  leaveFormThen,
  growIntoRouter,
  onUnavailable,
  onContinue,
  onAbortGrow,
}: {
  better?: IEarnDesktopHoldOffer;
  depositSymbol?: string;
  from?: IEarnDesktopHoldOffer;
  leaveFormThen: (action: () => void) => void;
  growIntoRouter: (action: () => void) => void;
  onUnavailable: () => void;
  onContinue: (
    receipt: IWithdrawReceipt & { offer: IEarnDesktopHoldOffer },
  ) => void;
  onAbortGrow: () => void;
}) {
  const { isOwnerCurrent } = useEarnSelectorRevision();
  const [withdrawn, setWithdrawn] = useState<IWithdrawReceipt>();
  const handleWithdrawn = useCallback(
    (info: {
      amount: string;
      symbol?: string;
      tokenImageUri?: string;
      isQueued?: boolean;
      isShareAmount?: boolean;
    }) => {
      if (platformEnv.isDesktop && !isOwnerCurrent()) return;
      if (
        (!platformEnv.isDesktop && !better) ||
        !new BigNumber(info.amount).gt(0)
      ) {
        onUnavailable();
        return;
      }
      leaveFormThen(() => {
        if (platformEnv.isDesktop && !isOwnerCurrent()) return;
        setWithdrawn({
          ...info,
          offer:
            info.isQueued ||
            info.isShareAmount ||
            (info.symbol && depositSymbol && info.symbol !== depositSymbol)
              ? undefined
              : better,
          fromOffer: from,
          isOwnerCurrent,
        });
      });
    },
    [better, depositSymbol, from, isOwnerCurrent, leaveFormThen, onUnavailable],
  );
  const handleDepositBetter = useCallback(() => {
    const offer = withdrawn?.offer;
    if (
      !withdrawn ||
      !offer ||
      (platformEnv.isDesktop && !withdrawn.isOwnerCurrent())
    )
      return;
    growIntoRouter(() => {
      if (platformEnv.isDesktop && !withdrawn.isOwnerCurrent()) {
        onAbortGrow();
        return;
      }
      onContinue({ ...withdrawn, offer });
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
