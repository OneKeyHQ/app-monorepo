import BigNumber from 'bignumber.js';

import { EApproveType } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { MORPHO_MARKET_PROVIDER } from '../../borrowMarketDisplayName';

import type {
  IBorrowActionType,
  IBorrowApproveTarget,
  IBorrowDelegationApproveTarget,
} from './types';

const borrowMaxApprovalAllowanceThreshold = new BigNumber(2).pow(128);

export function buildBorrowTokenApproveTarget({
  accountId,
  networkId,
  spenderAddress,
  token,
}: {
  accountId: string;
  networkId: string;
  spenderAddress?: string;
  token?: IToken;
}): IBorrowApproveTarget | undefined {
  if (!spenderAddress || !token || token.isNative) {
    return undefined;
  }
  return {
    accountId,
    networkId,
    spenderAddress,
    token,
  };
}

export function resolveBorrowApprovalType(approveType?: EApproveType) {
  return approveType === EApproveType.Permit
    ? EApproveType.Legacy
    : approveType;
}

export function isBorrowTokenApprovalEnabled({
  action,
  approveType,
  approveTarget,
}: {
  action: IBorrowActionType;
  approveType?: EApproveType;
  approveTarget?: IBorrowApproveTarget;
}) {
  return (
    (action === 'supply' || action === 'withdraw' || action === 'repay') &&
    approveType === EApproveType.Legacy &&
    !!approveTarget?.spenderAddress &&
    !!approveTarget.token &&
    !approveTarget.token.isNative
  );
}

/**
 * Morpho lends and gives collateral back through its router, which acts for
 * the account once allowed to: in full, or not at all
 */
export function getMorphoDelegationAllowance({
  isAllowed,
}: {
  isAllowed: boolean;
}) {
  return isAllowed ? borrowMaxApprovalAllowanceThreshold.toFixed() : '0';
}

export function buildMorphoDelegationApproveTarget({
  action,
  provider,
  isAllowed,
  ...market
}: Omit<IBorrowDelegationApproveTarget, 'allowance'> & {
  action: IBorrowActionType;
  isAllowed: boolean;
}): IBorrowDelegationApproveTarget | undefined {
  if (
    provider !== MORPHO_MARKET_PROVIDER ||
    (action !== 'borrow' && action !== 'withdraw')
  ) {
    return undefined;
  }
  return {
    ...market,
    provider,
    allowance: getMorphoDelegationAllowance({ isAllowed }),
  };
}

export function isBorrowDelegationApprovalEnabled({
  action,
  approveTarget,
}: {
  action: IBorrowActionType;
  approveTarget?: IBorrowDelegationApproveTarget;
}) {
  return (
    (action === 'borrow' || action === 'withdraw') &&
    !!approveTarget?.provider &&
    !!approveTarget.marketAddress &&
    approveTarget.reserveAddress !== undefined
  );
}

export function isBorrowTokenApprovalRequired({
  enabled,
  amount,
  allowance,
  requiresMaxApproval,
}: {
  enabled: boolean;
  amount: string;
  allowance: string;
  requiresMaxApproval?: boolean;
}) {
  if (!enabled) {
    return false;
  }

  const amountBN = new BigNumber(amount || '0');
  const allowanceBN = new BigNumber(allowance || '0');

  if (amountBN.isNaN() || allowanceBN.isNaN() || amountBN.lte(0)) {
    return false;
  }

  if (requiresMaxApproval) {
    return !isBorrowMaxApprovalAllowanceEnough({ allowance });
  }

  return allowanceBN.lt(amountBN);
}

export type IBorrowApprovalActionStep =
  | 'idle'
  | 'submit'
  | 'resetUSDT'
  | 'approve';

export function isBorrowAllowanceEnough({
  amount,
  allowance,
  requiresMaxApproval,
}: {
  amount: string;
  allowance: string;
  requiresMaxApproval?: boolean;
}) {
  const amountBN = new BigNumber(amount || '0');
  const allowanceBN = new BigNumber(allowance || '0');

  if (amountBN.isNaN() || allowanceBN.isNaN() || amountBN.lte(0)) {
    return false;
  }

  if (requiresMaxApproval) {
    return isBorrowMaxApprovalAllowanceEnough({ allowance });
  }

  return allowanceBN.gte(amountBN);
}

export function isBorrowMaxApprovalAllowanceEnough({
  allowance,
}: {
  allowance: string;
}) {
  const allowanceBN = new BigNumber(allowance || '0');

  if (allowanceBN.isNaN() || allowanceBN.lte(0)) {
    return false;
  }

  return allowanceBN.gte(borrowMaxApprovalAllowanceThreshold);
}

export function isBorrowAllowanceZero(allowance: string) {
  const allowanceBN = new BigNumber(allowance || '0');
  return !allowanceBN.isNaN() && allowanceBN.eq(0);
}

export function resolveBorrowApprovalActionStep({
  enabled,
  amount,
  allowance,
  shouldResetUSDT,
  requiresMaxApproval,
}: {
  enabled: boolean;
  amount: string;
  allowance: string;
  shouldResetUSDT: boolean;
  requiresMaxApproval?: boolean;
}): IBorrowApprovalActionStep {
  if (!enabled) {
    return 'idle';
  }

  const amountBN = new BigNumber(amount || '0');
  const allowanceBN = new BigNumber(allowance || '0');

  if (amountBN.isNaN() || allowanceBN.isNaN() || amountBN.lte(0)) {
    return 'idle';
  }

  if (requiresMaxApproval) {
    if (isBorrowMaxApprovalAllowanceEnough({ allowance })) {
      return 'submit';
    }

    if (shouldResetUSDT && allowanceBN.gt(0)) {
      return 'resetUSDT';
    }

    return 'approve';
  }

  if (allowanceBN.gte(amountBN)) {
    return 'submit';
  }

  if (shouldResetUSDT && allowanceBN.gt(0)) {
    return 'resetUSDT';
  }

  return 'approve';
}
