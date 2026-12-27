import BigNumber from 'bignumber.js';

import { SWAP_HISTORY_LONG_PENDING_WARNING_THRESHOLD_MS } from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import { getEarnWayTokenAddress } from './earnWays.utils';

import type {
  IEarnWay,
  IEarnWayKind,
  IEarnWayNeed,
  IEarnWayPurpose,
  IEarnWaySource,
} from './earnWays.types';

/**
 * A whole payment sent across (12-10), kept past the form that sent it: a
 * form opened again on the same payment (the window back from a page it
 * opened, its amount and Pay with as left) takes up the order it left on its
 * way, so it is never offered to pay it twice
 */
export type IEarnSentTransfer = {
  kind: IEarnWayKind;
  way: IEarnWay;
  ways: IEarnWay[];
  /** When the Swap modal opened for it: its order is created after */
  sentAt: number;
  txId?: string;
  /** What the account held where it lands, before it */
  startHeld: string | undefined;
};

type IEarnWayTarget = Pick<IEarnWayNeed, 'networkId' | 'accountId'> & {
  token: Pick<IToken, 'address' | 'isNative'>;
};
type IEarnTransferSource = Pick<
  IEarnWaySource,
  'networkId' | 'accountId' | 'token'
>;

// Swap calls an order this old long pending: a payment sent before it is
// not taken up again
const SENT_TRANSFER_MS = SWAP_HISTORY_LONG_PENDING_WARNING_THRESHOLD_MS;

const sentTransfers = new Map<string, IEarnSentTransfer>();

// The need a way runs for: what comes in, where, for which account
export function buildEarnWayNeedKey(
  purpose: IEarnWayPurpose,
  need: IEarnWayTarget,
) {
  return JSON.stringify([
    purpose,
    need.networkId,
    need.accountId,
    getEarnWayTokenAddress(need.token, need.networkId),
  ]);
}

// One payment: the need it lands for, what pays, and how much
export function buildEarnTransferKey({
  needKey,
  source,
  fromAmount,
  scope,
}: {
  needKey: string;
  source: IEarnTransferSource;
  fromAmount: string;
  scope?: string;
}) {
  const amount = new BigNumber(fromAmount);
  return JSON.stringify([
    needKey,
    source.networkId,
    source.accountId ?? '',
    getEarnWayTokenAddress(source.token, source.networkId),
    amount.isFinite() ? amount.toFixed() : fromAmount,
    ...(scope ? [scope] : []),
  ]);
}

export function recordEarnSentTransfer(key: string, sent: IEarnSentTransfer) {
  sentTransfers.set(key, sent);
}

export function readEarnSentTransfer(key: string | undefined) {
  if (!key) return undefined;
  const sent = sentTransfers.get(key);
  if (sent && Date.now() - sent.sentAt >= SENT_TRANSFER_MS) {
    sentTransfers.delete(key);
    return undefined;
  }
  return sent;
}

export function forgetEarnSentTransfer(key: string | undefined) {
  if (key) sentTransfers.delete(key);
}

/**
 * This payment already went across from Pay with's token: the form stays on
 * it though that token is short by it now
 */
export function isEarnTransferSent({
  need,
  source,
  fromAmount,
  scope,
}: {
  need: IEarnWayTarget;
  source: IEarnTransferSource;
  fromAmount: string;
  scope?: string;
}) {
  return Boolean(
    readEarnSentTransfer(
      buildEarnTransferKey({
        needKey: buildEarnWayNeedKey('balance', need),
        source,
        fromAmount,
        scope,
      }),
    ),
  );
}
