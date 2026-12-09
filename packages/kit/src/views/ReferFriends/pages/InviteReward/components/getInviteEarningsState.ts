import { toAmount } from '@onekeyhq/kit/src/views/ReferFriends/utils';

export interface IInviteEarningsInput {
  distributed?: string;
  undistributed?: string;
}

export interface IInviteEarningsState {
  isZero: boolean;
  undistributed: string;
  distributed: string;
  cumulative: string;
}

export function getInviteEarningsState(
  cumulativeRewards?: IInviteEarningsInput | null,
): IInviteEarningsState {
  const undistributed = toAmount(cumulativeRewards?.undistributed);
  const distributed = toAmount(cumulativeRewards?.distributed);
  const cumulative = distributed.plus(undistributed);

  return {
    isZero: undistributed.isZero() && distributed.isZero(),
    // `cumulativeRewards` arrives already converted to the wallet currency
    // and rounded to cents by the server; keep it as is and let <Currency>
    // format it.
    undistributed: undistributed.toFixed(),
    distributed: distributed.toFixed(),
    cumulative: cumulative.toFixed(),
  };
}
