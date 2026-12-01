import type { IRewardCenterCloseResult } from '@onekeyhq/shared/src/routes';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

// The free claim resets at 00:00 GMT+8.
const CLAIM_DAY_MS = timerUtils.getTimeDurationMs({ day: 1 });
const CLAIM_DAY_OFFSET_MS = timerUtils.getTimeDurationMs({ hour: 8 });
// Claimed energy has to be used within this window.
const CLAIM_VALID_MS = timerUtils.getTimeDurationMs({ minute: 10 });

export function getTronClaimDay(now: number) {
  return Math.floor((now + CLAIM_DAY_OFFSET_MS) / CLAIM_DAY_MS);
}

export function getMsUntilTronClaimReset(now: number) {
  return CLAIM_DAY_MS - ((now + CLAIM_DAY_OFFSET_MS) % CLAIM_DAY_MS);
}

// The address a request was made for.
export type ITronClaimOwner = { accountId: string; networkId: string };

function getClaimKey({ accountId, networkId }: ITronClaimOwner) {
  return `${networkId}/${accountId}`;
}

// The free claim and the code redemption of one open view. Each is a request
// that is either idle or pending, plus what its last success left behind.
export type ITronIssuanceState = {
  claim: 'idle' | 'pending';
  redeem: 'idle' | 'pending';
  // Claims confirmed while this view is open: `networkId/accountId` -> the
  // GMT+8 claim day they count for. A fact of its own, apart from the
  // inventory: a read that fails, or still answers from before the claim,
  // does not take the claim back, and keeps its own error and retry. Nothing
  // of the inventory is kept here, because the pool is shared and moves on.
  confirmedClaims: Record<string, number>;
  // The latest claim and the time its energy has to be used by.
  lastClaim?: ITronClaimOwner & { validUntil: number };
  // The selection whose code was redeemed and whose input was not edited
  // since: its button reads "redeemed" instead of "redeem".
  redeemedSelection?: string;
  // What the view reports to its opener when it closes.
  closeResult: IRewardCenterCloseResult;
};

export const initialTronIssuanceState: ITronIssuanceState = {
  claim: 'idle',
  redeem: 'idle',
  confirmedClaims: {},
  closeResult: { isResourceClaimed: false, isResourceRedeemed: false },
};

export type ITronIssuanceAction =
  | { type: 'claimStarted' }
  | {
      type: 'claimConfirmed';
      owner: ITronClaimOwner;
      startedAt: number;
      settledAt: number;
    }
  | { type: 'claimSettled' }
  | { type: 'claimWindowExpired' }
  | { type: 'claimDayEnded' }
  | { type: 'redeemStarted' }
  | { type: 'redeemConfirmed'; selectionKey: string }
  | { type: 'redeemSettled' }
  | { type: 'redeemCodeEdited' }
  | { type: 'selectionChanged' };

// The supplier counts a claim for the day it accepted it. The success body
// can be empty, so that day is only known when the request started and
// finished on the same one.
export function getCountedClaimDay({
  startedAt,
  settledAt,
}: {
  startedAt: number;
  settledAt: number;
}) {
  const claimDay = getTronClaimDay(startedAt);
  return claimDay === getTronClaimDay(settledAt) ? claimDay : undefined;
}

export function tronIssuanceReducer(
  state: ITronIssuanceState,
  action: ITronIssuanceAction,
): ITronIssuanceState {
  switch (action.type) {
    case 'claimStarted':
      return { ...state, claim: 'pending' };
    case 'claimConfirmed': {
      const { owner, startedAt } = action;
      const claimDay = getCountedClaimDay(action);
      return {
        ...state,
        confirmedClaims:
          claimDay === undefined
            ? state.confirmedClaims
            : { ...state.confirmedClaims, [getClaimKey(owner)]: claimDay },
        lastClaim: { ...owner, validUntil: startedAt + CLAIM_VALID_MS },
        closeResult: { ...state.closeResult, isResourceClaimed: true },
      };
    }
    case 'claimSettled':
      return { ...state, claim: 'idle' };
    case 'claimWindowExpired':
      return { ...state, lastClaim: undefined };
    case 'claimDayEnded':
      return { ...state, confirmedClaims: {} };
    case 'redeemStarted':
      return { ...state, redeem: 'pending' };
    case 'redeemConfirmed':
      return {
        ...state,
        redeemedSelection: action.selectionKey,
        closeResult: { ...state.closeResult, isResourceRedeemed: true },
      };
    case 'redeemSettled':
      return { ...state, redeem: 'idle' };
    case 'redeemCodeEdited':
    case 'selectionChanged':
      return state.redeemedSelection === undefined
        ? state
        : { ...state, redeemedSelection: undefined };
    default:
      return state;
  }
}

// The claim day a confirmed claim of `owner` counts for, if there is one.
export function getConfirmedClaimDay(
  state: ITronIssuanceState,
  owner: Partial<ITronClaimOwner>,
) {
  return owner.accountId && owner.networkId
    ? state.confirmedClaims[
        getClaimKey({ accountId: owner.accountId, networkId: owner.networkId })
      ]
    : undefined;
}

// Until when the energy of `owner`'s latest claim can be used.
export function getClaimValidUntil(
  state: ITronIssuanceState,
  owner: Partial<ITronClaimOwner>,
) {
  const { lastClaim } = state;
  return lastClaim &&
    lastClaim.accountId === owner.accountId &&
    lastClaim.networkId === owner.networkId
    ? lastClaim.validUntil
    : undefined;
}
