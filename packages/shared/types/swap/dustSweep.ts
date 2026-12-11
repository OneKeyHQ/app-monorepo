import type { ISwapErrorMessage, ISwapNetwork, ISwapToken } from './types';

export const DUST_SWEEP_PROVIDER = 'SwapOKX';
export const DUST_SWEEP_THRESHOLDS = [10, 100, 500] as const;

export type IDustSweepEntry =
  | 'lowValueRow'
  | 'tokenListHeader'
  | 'tokenListSettings'
  | 'homeBanner'
  | 'walletMore';
export type IDustSweepRouteParams = {
  accountId?: string;
  indexedAccountId?: string;
  walletId: string;
  networkId?: string;
  // On All Networks, the network to open on while it has something to sweep;
  // the picker still lists the others.
  preferredNetworkId?: string;
  entry: IDustSweepEntry;
};
export type IDustSweepThreshold = (typeof DUST_SWEEP_THRESHOLDS)[number];
export type IDustSweepReason =
  | 'priceImpact'
  | 'valueDrop'
  | 'noQuote'
  | 'insufficientGas'
  | 'insufficientBalance'
  | 'txFailed'
  | 'unknown';
export type IDustSweepToken = ISwapToken & {
  key: string;
  amount: string;
  valueUsd: string;
  suspicious: boolean;
};
export type IDustSweepNetwork = {
  network: ISwapNetwork;
  accountId: string;
  address: string;
  deriveAddressEncoding?: string;
  tokens: IDustSweepToken[];
  nativeToken: ISwapToken;
  /** Total USD value of the account's tokens on this network (risk tokens excluded). */
  balanceUsd: string;
};
export enum EDustSweepItemStatus {
  Waiting = 'waiting',
  Preparing = 'preparing',
  Building = 'building',
  Signing = 'signing',
  Broadcasted = 'broadcasted',
  Success = 'success',
  Skipped = 'skipped',
  Failed = 'failed',
  Unknown = 'unknown',
}
export type IDustSweepItemStatus = `${EDustSweepItemStatus}`;
export type IDustSweepItem = {
  token: IDustSweepToken;
  status: IDustSweepItemStatus;
  /** Approval transactions already broadcast before a later signing cancel. */
  approvalTxIds?: string[];
  txId?: string;
  receivedAmount?: string;
  receivedAmountEstimated?: boolean;
  receiptUnavailable?: boolean;
  reason?: IDustSweepReason;
  message?: string;
  /** User-facing send API error while the transaction outcome is unresolved. */
  submissionErrorMessage?: string;
  providerErrorMessage?: string;
  localError?: ISwapErrorMessage;
};
export type IDustSweepSnapshot = {
  id: string;
  accountId: string;
  address: string;
  networkId: string;
  deriveAddressEncoding?: string;
  nativeToken: ISwapToken;
  slippage: number;
  tokens: IDustSweepToken[];
};
