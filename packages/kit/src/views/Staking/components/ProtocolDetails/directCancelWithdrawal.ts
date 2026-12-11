import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { EStakingActionType } from '@onekeyhq/shared/types/staking';
import type {
  IEarnActionIcon,
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import type { getWithdrawSendKey } from '../../earnWithdrawTask/withdrawSendRegistry';

/** The position whose withdrawals a direct Cancel answers to */
export type IDirectCancelWithdrawalPosition = Parameters<
  typeof getWithdrawSendKey
>[0];

/**
 * The position a Cancel withdrawal button cancels in place, which a
 * withdrawal whose send may be out holds (WD-FOREIGN-3). None for any other
 * button, or for a provider whose Cancel opens the request picker, which
 * holds its own requests.
 */
export function getDirectCancelWithdrawalPosition({
  actionIcon,
  protocolInfo,
  tokenInfo,
}: {
  actionIcon?: IEarnActionIcon;
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
}): IDirectCancelWithdrawalPosition | undefined {
  const provider = protocolInfo?.provider || tokenInfo?.provider || '';
  const accountId = protocolInfo?.earnAccount?.accountId;
  if (
    actionIcon?.type !== EStakingActionType.CancelWithdrawal ||
    !accountId ||
    !provider ||
    getEarnProtocol(provider).getCancelWithdrawalRoute() !== 'direct'
  ) {
    return undefined;
  }
  return {
    accountId,
    networkId: protocolInfo?.networkId || tokenInfo?.networkId || '',
    provider,
    vault: protocolInfo?.vault,
  };
}

/** A position row's direct Cancel, among the row's buttons */
export function findDirectCancelWithdrawalPosition({
  buttons,
  protocolInfo,
  tokenInfo,
}: {
  buttons?: IEarnActionIcon[];
  protocolInfo?: IProtocolInfo;
  tokenInfo?: IEarnTokenInfo;
}): IDirectCancelWithdrawalPosition | undefined {
  return getDirectCancelWithdrawalPosition({
    actionIcon: buttons?.find(
      (button) => button.type === EStakingActionType.CancelWithdrawal,
    ),
    protocolInfo,
    tokenInfo,
  });
}
