import type { EEarnLabels } from '../staking';

export type IEarnFundingIntent = {
  intentAmount?: string;
  positionBefore?: string;
  swapRecovery?: IEarnSwapRecovery;
  swapTxUuid?: string;
  destinationRecovery?: IEarnDestinationRecovery;
};

// The Earn order a deposit's transaction reports to, kept before its send so
// a transaction recovered after a restart can still be reported (#99)
export type IEarnFundingOrder = {
  orderId: string;
  label?: EEarnLabels;
  protocol?: string;
  tags?: string[];
};

export type IEarnDestinationRecovery = {
  uuid: string;
  accountId: string;
  networkId: string;
  accountAddress: string;
  order?: IEarnFundingOrder;
};

export type IEarnSwapRecovery = {
  sender: IEarnSwapRecoverySide;
  receiver: IEarnSwapRecoverySide;
  provider: { provider: string; providerName: string; providerLogo?: string };
  serviceOrderId?: string;
  orderId?: string;
  useOrderId: boolean;
  ctx?: unknown;
  currency: { id: string; symbol: string };
  createdAt: number;
};

export type IEarnSwapRecoverySide = {
  accountId: string;
  networkId: string;
  address: string;
  amount: string;
  token: {
    networkId: string;
    contractAddress: string;
    symbol: string;
    decimals: number;
    isNative?: boolean;
    name?: string;
    logoURI?: string;
  };
};

export type IEarnFundingReceipt = { scope: string; txId: string };

// Another hash of a submitted send: one that replaced it from History (a
// speed-up, or a cancel that only moves the nonce on), or a second one the
// wallet reported for it. The chain runs one of them (PR-30)
export type IEarnFundingReplacement = { txId: string; cancel?: true };

export const EARN_FUNDING_MAX_REPLACEMENTS = 8;

export type IEarnFundingReplaceTx = {
  networkId: string;
  prevTxId: string;
  nextTxId: string;
  cancel?: boolean;
  nonce?: number;
};

export type IEarnFundingState = (
// An unconfirmed send still owns its scope until accepted or safely cancelled.
| { status: 'unknown' }
  | {
      status: 'submitted';
      txId: string;
      sourceTxFailed?: true;
      // The other hashes this send may run under
      replacements?: IEarnFundingReplacement[];
      // The sender's nonce the transaction and its replacements share
      nonce?: number;
    }
  | { status: 'funded'; txId: string; receivedAmount: string }
) &
  IEarnFundingIntent & { source?: IEarnFundingReceipt };

export type IEarnFundingChange =
  | ({
      type: 'claim';
      // Checked only while claiming. No relationship to persist or consume.
      conflictScopes?: string[];
      group?: string;
      startsGroup?: true;
      attemptId: string;
      source?: IEarnFundingReceipt;
    } & IEarnFundingIntent)
  | { type: 'submitted'; attemptId: string; txId: string; nonce?: number }
  // txId: the original transaction or a speed-up of it that ran
  | { type: 'settled'; txId: string; receivedAmount: string }
  | { type: 'cancelled'; attemptId: string }
  | { type: 'clear'; txId: string; status: 'submitted' | 'funded' }
  | { type: 'complete'; txId: string; keepDestination?: true };
