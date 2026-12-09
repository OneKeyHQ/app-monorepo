import { useCallback, useState } from 'react';

import BigNumber from 'bignumber.js';

import { useEarnSelectorRevision } from '../../../Earn/hooks/useEarnSelectorRevision';

import type { IEarnDesktopHoldOffer } from '../../../Earn/components/desktopHome/earnDesktopHome.utils';

export type IWithdrawnInfo = {
  amount: string;
  // What reaches the wallet, where the way taken charges a fee (an instant
  // withdrawal's): the form's You receive
  receivedAmount?: string;
  symbol?: string;
  tokenImageUri?: string;
  // The protocol's logo, for a receipt no offer names
  providerLogoURI?: string;
  isQueued?: boolean;
  // ms; when a queued withdrawal can be claimed, where the server said (B7)
  claimableAt?: number;
  isShareAmount?: boolean;
};

type IWithdrawReceipt = Omit<IWithdrawnInfo, 'isShareAmount'> & {
  offer?: IEarnDesktopHoldOffer;
  fromOffer?: IEarnDesktopHoldOffer;
  isOwnerCurrent: () => boolean;
};

// Every withdrawal with an amount ends on the done view, on every platform
// and queued ones too (12-06 Q2 rule 2, P268, P269): its amount is what
// reaches the wallet, which the better rate's Deposit then starts from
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
    ({ isShareAmount, ...info }: IWithdrawnInfo) => {
      if (!isOwnerCurrent()) return;
      if (!new BigNumber(info.amount).gt(0)) {
        onUnavailable();
        return;
      }
      const { receivedAmount } = info;
      leaveFormThen(() => {
        if (!isOwnerCurrent()) return;
        setWithdrawn({
          ...info,
          amount:
            receivedAmount && new BigNumber(receivedAmount).gt(0)
              ? receivedAmount
              : info.amount,
          offer:
            info.isQueued ||
            isShareAmount ||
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
    if (!withdrawn || !offer || !withdrawn.isOwnerCurrent()) return;
    growIntoRouter(() => {
      if (!withdrawn.isOwnerCurrent()) {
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
    depositDisabled: Boolean(withdrawn && !withdrawn.isOwnerCurrent()),
  };
}
