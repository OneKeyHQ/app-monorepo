import { useCallback } from 'react';

import { useEarnUnknownSendRecovery } from '../../Earn/components/EarnFundingUnknownNotice/useEarnFundingUnknownRecovery';

import {
  getWithdrawSendKey,
  useWithdrawSendBlocked,
  withdrawSendRegistry,
} from './withdrawSendRegistry';

import type { IWithdrawSendBlocked } from './withdrawSendRegistry';
import type { IEarnFundingUnknownNoticeProps } from '../../Earn/components/EarnFundingUnknownNotice';

const readBlocked = async (key: string) =>
  withdrawSendRegistry.findBlocked(key);
const dismissBlocked = async (key: string, blocked: IWithdrawSendBlocked) =>
  withdrawSendRegistry.dismissBlocked(key, blocked);

/**
 * A withdrawal of this position whose send may have gone out without a
 * result holds each of its Withdraw entries until a Recheck finds it on
 * record or the user lets it go (T5, WD-FOREIGN-3). History stays on the
 * title bar's clock.
 */
export function useWithdrawSendHold(
  position: Parameters<typeof getWithdrawSendKey>[0] | undefined,
  // Reads the position again with each Recheck
  onRecheck?: () => void,
): { isBlocked: boolean; notice?: IEarnFundingUnknownNoticeProps } {
  const key = position ? getWithdrawSendKey(position) : undefined;
  const blocked = useWithdrawSendBlocked(key);
  const recheck = useCallback(async () => {
    onRecheck?.();
    if (key) await withdrawSendRegistry.recheck(key);
  }, [key, onRecheck]);
  const recovery = useEarnUnknownSendRecovery({
    scope: blocked ? key : undefined,
    recheck,
    readCandidate: readBlocked,
    abandon: dismissBlocked,
  });
  if (!blocked) return { isBlocked: false };
  return {
    isBlocked: true,
    notice: {
      testID: 'withdraw-unknown',
      onRecheck: () => {
        void recovery.recheck();
      },
      isRechecking: recovery.isRechecking,
      canDismiss: recovery.canDismiss,
      onDismiss: recovery.dismiss,
      isDismissing: recovery.isDismissing,
    },
  };
}
