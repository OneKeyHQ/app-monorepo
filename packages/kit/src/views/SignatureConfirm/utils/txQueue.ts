import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import type { IHasId, LinkedDeck } from '../../../hooks/useLinkedList';

// Leaves the request the page shows and brings the next one of the queue.
//
// The queued requests were built together before the first one was shown, and
// a network may refuse a tx that was built too long ago (TRON, ten minutes).
// The next request is refreshed before it is shown; most networks return it
// as it is.
export async function showNextQueuedTx({
  unsignedTxQueue,
  updateDecodedTxsInit,
  updateUnsignedTxs,
}: {
  unsignedTxQueue: LinkedDeck<IUnsignedTxPro & IHasId>;
  updateDecodedTxsInit: (init: boolean) => void;
  updateUnsignedTxs: (unsignedTxs: IUnsignedTxPro[]) => void;
}) {
  unsignedTxQueue.removeCurrent();
  const nextTx = unsignedTxQueue.current;
  if (!nextTx) {
    return;
  }
  // The next request is unread from the same render, so the button can't send it before it is read.
  updateDecodedTxsInit(false);

  let txToShow: IUnsignedTxPro = nextTx;
  const { accountId, networkId } = nextTx;
  if (accountId && networkId) {
    try {
      txToShow = await backgroundApiProxy.serviceSend.refreshExpiringUnsignedTx(
        {
          accountId,
          networkId,
          unsignedTx: nextTx,
        },
      );
    } catch {
      // The tx as built before is shown; the node has the last word.
    }
  }

  // Skipped while it was refreshed: the call that skipped it shows what is
  // current now.
  if (unsignedTxQueue.current?.uuid !== nextTx.uuid) {
    return;
  }
  updateUnsignedTxs([txToShow]);
}
