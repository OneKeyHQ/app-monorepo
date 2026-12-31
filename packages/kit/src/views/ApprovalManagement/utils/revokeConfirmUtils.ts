import { isEmpty } from 'lodash';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

// What a network does for a tx before its confirm page opens: on TRON, the
// free energy claim. A send asks for it in useSignatureConfirm. A revoke opens
// the confirm page itself, so it asks here, for the tx the page shows first.
//
// The confirm page shows the answer for as long as it is open. So it is asked
// for only when every tx the page will show is of the same account and
// network. Nothing is returned for a network without such a step, and the page
// then opens with the params it always had.
export async function getRevokeConfirmTransferPayload({
  unsignedTxs,
}: {
  unsignedTxs: IUnsignedTxPro[];
}): Promise<ITransferPayload | undefined> {
  const firstTx = unsignedTxs[0];
  const { accountId, networkId } = firstTx ?? {};
  if (!accountId || !networkId) {
    return undefined;
  }
  if (
    unsignedTxs.some(
      (tx) => tx.accountId !== accountId || tx.networkId !== networkId,
    )
  ) {
    return undefined;
  }
  try {
    const result =
      await backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeConfirm({
        accountId,
        networkId,
        unsignedTxs: [firstTx],
      });
    return isEmpty(result) ? undefined : (result as ITransferPayload);
  } catch (error) {
    // The revoke goes on without the step, as a send does.
    defaultLogger.approval.revoke.stepFailed({
      step: 'preConfirm',
      networkId,
      error,
    });
    return undefined;
  }
}
