import BigNumber from 'bignumber.js';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IBorrowReserveSide } from '@onekeyhq/shared/src/routes';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

// What the reserve page's buttons do (12-04). The page only reads: each
// button opens its own window, one action per window
export type IReserveAction = 'supply' | 'withdraw' | 'borrow' | 'repay';

// The narrow page's tabs (P290-P296)
export type IReserveInfoTab = IBorrowReserveSide | 'more';

export type IReserveActionButton = {
  action: IReserveAction;
  // Filled: the page's own side (the wide rail), or the open tab's (the foot)
  isPrimary: boolean;
  isDisabled: boolean;
};

export type IReserveSideButtons = {
  side: IBorrowReserveSide;
  // Withdraw or Repay beside the side's own action, only where the account
  // holds some
  exit?: IReserveActionButton;
  main: IReserveActionButton;
};

export type IReserveHolding = {
  hasSupplied: boolean;
  hasBorrowed: boolean;
  // Whether deposits of this reserve are offered (Earn's Morpho whitelist)
  canSupply?: boolean;
  // Whether the reserve lends: Borrow is off where it doesn't
  canBorrow: boolean;
  // An Aave native reserve without gateway support: a window would resolve
  // it to the wrong token, so every button is off
  isNativeActionUnsupported: boolean;
};

export const RESERVE_ACTION_LABEL: Record<IReserveAction, ETranslations> = {
  supply: ETranslations.defi_supply,
  withdraw: ETranslations.global_withdraw,
  borrow: ETranslations.global_borrow,
  repay: ETranslations.defi_repay,
};

/** A side's rate over its buttons, as the charts write it: "2.69%" */
export function formatReserveRate(apy?: string) {
  const rate = new BigNumber(apy?.replace(/%$/, '') ?? '');
  return rate.isFinite() ? `${rate.toFixed(2)}%` : '–';
}

const EXIT_OF: Record<IBorrowReserveSide, IReserveAction> = {
  supply: 'withdraw',
  borrow: 'repay',
};

export const RESERVE_SIDES: readonly IBorrowReserveSide[] = [
  'supply',
  'borrow',
];

/**
 * One side's buttons (12-04): Supply, with Withdraw beside it when something
 * is supplied; Borrow, with Repay beside it when there is a loan
 */
export function getReserveSideButtons({
  side,
  primarySide,
  hasSupplied,
  hasBorrowed,
  canSupply = true,
  canBorrow,
  isNativeActionUnsupported,
}: IReserveHolding & {
  side: IBorrowReserveSide;
  primarySide: IBorrowReserveSide;
}): IReserveSideButtons {
  const holds = side === 'supply' ? hasSupplied : hasBorrowed;
  return {
    side,
    exit: holds
      ? {
          action: EXIT_OF[side],
          isPrimary: false,
          isDisabled: isNativeActionUnsupported,
        }
      : undefined,
    main: {
      action: side,
      isPrimary: side === primarySide,
      isDisabled:
        isNativeActionUnsupported ||
        (side === 'borrow' && !canBorrow) ||
        (side === 'supply' && !canSupply),
    },
  };
}

/**
 * The wide page's rail (D340, D360): both sides at once, each side's rate
 * over its buttons; the side the page was opened for has the filled button
 */
export function getReserveRailSides(
  holding: IReserveHolding & { primarySide: IBorrowReserveSide },
): IReserveSideButtons[] {
  return RESERVE_SIDES.map((side) =>
    getReserveSideButtons({ ...holding, side }),
  );
}

/**
 * The side the narrow page's foot holds (P293, P295, P296): the open info
 * tab's. More draws no foot of its own: it keeps the last info tab's, so the
 * foot does not jump
 */
export function getReserveFootSide({
  tab,
  lastSide,
}: {
  tab: IReserveInfoTab;
  lastSide: IBorrowReserveSide;
}): IBorrowReserveSide {
  return tab === 'more' ? lastSide : tab;
}

/** The narrow page's foot: the foot side's buttons, its own action filled */
export function getReserveFootButtons({
  tab,
  lastSide,
  ...holding
}: IReserveHolding & {
  tab: IReserveInfoTab;
  lastSide: IBorrowReserveSide;
}): IReserveSideButtons {
  const side = getReserveFootSide({ tab, lastSide });
  return getReserveSideButtons({ ...holding, side, primarySide: side });
}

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

/**
 * Where the page's buttons stand (12-04): nowhere until the reserve is in,
 * nor where the page is pushed inside a window or a sheet, which only reads
 * it (P290 to P292: Back is the way out). The narrow page the Loans window
 * opened has no foot either; the wide one keeps its column, Borrow going
 * back to the window (D360)
 */
export function getReserveActionPlacement({
  hasDetails,
  isModalPage,
  isFromLoans,
}: {
  hasDetails: boolean;
  isModalPage: boolean;
  isFromLoans: boolean;
}): { showsRail: boolean; showsFoot: boolean } {
  const showsRail = hasDetails && !isModalPage;
  return { showsRail, showsFoot: showsRail && !isFromLoans };
}
