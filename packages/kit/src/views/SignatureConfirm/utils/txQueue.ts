import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import type { IHasId, LinkedDeck } from '../../../hooks/useLinkedList';

// A network may refuse a tx that was built too long ago (TRON, ten minutes),
// and requests that are signed one after another are built together, ahead of
// time. So a request is refreshed right before it is shown or signed, under
// the same uuid; most networks return it as it is. One that can't be
// refreshed goes on as it was built: the node has the last word.
export async function refreshExpiringTx<T extends IUnsignedTxPro>(
  unsignedTx: T,
): Promise<T> {
  const { accountId, networkId } = unsignedTx;
  if (!accountId || !networkId) {
    return unsignedTx;
  }
  try {
    return (await backgroundApiProxy.serviceSend.refreshExpiringUnsignedTx({
      accountId,
      networkId,
      unsignedTx,
    })) as T;
  } catch (error) {
    defaultLogger.approval.revoke.stepFailed({
      step: 'refreshTx',
      networkId,
      error,
    });
    return unsignedTx;
  }
}

type IShowQueuedTxParams = {
  unsignedTxQueue: LinkedDeck<IUnsignedTxPro & IHasId>;
  updateDecodedTxsInit: (init: boolean) => void;
  updateUnsignedTxs: (unsignedTxs: IUnsignedTxPro[]) => void;
};

// The queues whose request is on its way to the page. Such a queue does not
// move again: the page still shows the request before, so another press
// would act on one that was never shown.
const queuesBeingShown = new WeakSet<object>();

// Moves the queue, then shows the request it stands at, refreshed.
async function moveQueueAndShowTx(
  {
    unsignedTxQueue,
    updateDecodedTxsInit,
    updateUnsignedTxs,
  }: IShowQueuedTxParams,
  move: (queue: IShowQueuedTxParams['unsignedTxQueue']) => void,
) {
  if (queuesBeingShown.has(unsignedTxQueue)) {
    return;
  }
  move(unsignedTxQueue);
  const queuedTx = unsignedTxQueue.current;
  if (!queuedTx) {
    return;
  }
  // The request is unread from the same render, so the button can't send it before it is read.
  updateDecodedTxsInit(false);
  queuesBeingShown.add(unsignedTxQueue);
  try {
    updateUnsignedTxs([await refreshExpiringTx<IUnsignedTxPro>(queuedTx)]);
  } finally {
    queuesBeingShown.delete(unsignedTxQueue);
  }
}

// Leaves the request the page shows and brings the next one of the queue.
export async function showNextQueuedTx(params: IShowQueuedTxParams) {
  await moveQueueAndShowTx(params, (queue) => queue.removeCurrent());
}

// Shows the request before or after the one the page shows, and keeps the
// whole queue.
export async function showAdjacentQueuedTx(
  params: IShowQueuedTxParams,
  direction: 'prev' | 'next',
) {
  await moveQueueAndShowTx(params, (queue) => queue[direction]());
}

// What the page was handed for the request it opened with, as it holds for
// the request it shows now. Free energy was claimed for the first request of
// a queue: what that saved is not shown next to the fee of a later one.
export function getQueuedTxTransferPayload({
  transferPayload,
  isQueueMode,
  firstTxUuid,
  currentTxUuid,
}: {
  transferPayload: ITransferPayload | undefined;
  isQueueMode: boolean | undefined;
  firstTxUuid: string | undefined;
  currentTxUuid: string | undefined;
}) {
  if (
    !isQueueMode ||
    !transferPayload?.isTronResourceAutoClaimed ||
    firstTxUuid === currentTxUuid
  ) {
    return transferPayload;
  }
  return {
    ...transferPayload,
    isTronResourceAutoClaimed: undefined,
    txOriginalFee: undefined,
  };
}
