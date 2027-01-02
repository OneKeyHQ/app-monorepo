import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

// What a lending reserve's buttons do (12-04), on the reserve page and in the
// rows of My portfolio. Both only read: each button opens its own window, one
// action per window
export type IReserveAction = 'supply' | 'withdraw' | 'borrow' | 'repay';

export const RESERVE_ACTION_LABEL: Record<IReserveAction, ETranslations> = {
  supply: ETranslations.defi_supply,
  withdraw: ETranslations.global_withdraw,
  borrow: ETranslations.global_borrow,
  repay: ETranslations.defi_repay,
};

/**
 * The window each action opens (12-04): Supply alone (D341), Withdraw alone
 * (D473), Repay alone (D470). Borrow opens the Loans window instead
 */
export function getReserveActionWindow(
  action: Exclude<IReserveAction, 'borrow'>,
): {
  type: EManagePositionType;
  depositOnly?: boolean;
  withdrawOnly?: boolean;
} {
  switch (action) {
    case 'withdraw':
      return { type: EManagePositionType.Withdraw, withdrawOnly: true };
    case 'repay':
      return { type: EManagePositionType.Repay, withdrawOnly: true };
    case 'supply':
    default:
      return { type: EManagePositionType.Supply, depositOnly: true };
  }
}
