import { EarnFundingUnknownNotice } from '../../../Earn/components/EarnFundingUnknownNotice';
import { useWithdrawSendHold } from '../../earnWithdrawTask/useWithdrawSendHold';

import type { IDirectCancelWithdrawalPosition } from './directCancelWithdrawal';

/**
 * Under a position row whose direct Cancel is held by a withdrawal that may
 * have gone out (T5): why the button is greyed, with Recheck and, after one,
 * Dismiss, which the button's fixed slot has no room for. Nothing while the
 * position holds no such withdrawal.
 */
export function HeldCancelWithdrawalNotice({
  position,
  onRecheck,
}: {
  position: IDirectCancelWithdrawalPosition;
  // Reads the position again with each Recheck
  onRecheck?: () => void;
}) {
  const { notice } = useWithdrawSendHold(position, onRecheck);
  return notice ? <EarnFundingUnknownNotice {...notice} /> : null;
}
