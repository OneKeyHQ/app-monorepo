import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { EApproveType, EDecodedTxActionType } from '@onekeyhq/shared/types/tx';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

import type { ISignatureConfirmPageTitle } from './signatureConfirmPageModel';

type ILocalTransaction = {
  decodedTx: Pick<IDecodedTx, 'actions'>;
  unsignedTx?: Pick<IUnsignedTxPro, 'swapInfo' | 'stakingInfo'>;
};

// A display the app built itself has no server type; its own decode says what the request does. The wallet's swap and
// staking are decoded as a transfer of what they move, to the contract they call: they are no send, whose address is who
// is paid and whose details fold away.
export function getLocalParseType({
  decodedTx,
  unsignedTx,
}: ILocalTransaction) {
  switch (decodedTx.actions?.[0]?.type) {
    case EDecodedTxActionType.ASSET_TRANSFER:
      if (unsignedTx?.swapInfo) return 'swap';
      if (unsignedTx?.stakingInfo) return 'stake';
      return 'send';
    case EDecodedTxActionType.TOKEN_APPROVE:
      return 'approveToken';
    default:
      return undefined;
  }
}

// Several transactions on one page are decoded on the device, where only the first one carries a title and it names what
// they are all for (Swap, Bridge, a staking action). Each one is named here by what it does itself: the one the others
// are for keeps that title, an approval ahead of it is an approval.
export function getLocalTransactionTitle({
  decodedTx,
  unsignedTx,
  groupTitle,
}: ILocalTransaction & {
  groupTitle?: string;
}): ISignatureConfirmPageTitle {
  if ((unsignedTx?.swapInfo || unsignedTx?.stakingInfo) && groupTitle) {
    return { source: 'server', text: groupTitle };
  }
  const action = decodedTx.actions?.[0];
  if (action?.type === EDecodedTxActionType.TOKEN_APPROVE) {
    const approve = action.tokenApprove;
    // Only an absolute approve of nothing takes an allowance away; raising one by nothing does not.
    const isAbsolute =
      !approve?.approveType || approve.approveType === EApproveType.Approve;
    const isRevoke =
      Boolean(approve) &&
      isAbsolute &&
      new BigNumber(approve?.amount ?? '').isZero();
    return { source: 'client', key: isRevoke ? 'revoke' : 'approval' };
  }
  if (action?.type === EDecodedTxActionType.ASSET_TRANSFER) {
    const { sends, receives } = action.assetTransfer ?? {};
    if (sends?.length && !receives?.length) {
      return { source: 'client', key: 'send' };
    }
  }
  return { source: 'client', key: 'contractInteraction' };
}
