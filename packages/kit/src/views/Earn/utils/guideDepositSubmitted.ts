import BigNumber from 'bignumber.js';

import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { normalizeTaskAccountAddress } from '../tasks/taskAddress';

export type IEarnDepositSubmitted = {
  accountId: string;
  accountAddress: string;
  networkId: string;
  provider: string;
  vault?: string;
  marketAddress?: string;
  reserveAddress?: string;
  tokenAddress: string;
  tokenIsNative: boolean;
  symbol: string;
  amount: string;
  txid: string;
};

export type IEarnGuideDepositSubmitted = IEarnDepositSubmitted & {
  offerKey: string;
};

export function matchesEarnDepositOffer(
  event: IEarnDepositSubmitted,
  offer: {
    networkId: string;
    provider: string;
    symbol: string;
    vault?: string;
    marketAddress?: string;
    reserveAddress?: string;
  },
) {
  const sameText = (a: string, b: string) =>
    a.toLowerCase() === b.toLowerCase();
  const sameAddress = (a?: string, b?: string) =>
    (normalizeTaskAccountAddress(event.networkId, a) ?? '') ===
    (normalizeTaskAccountAddress(event.networkId, b) ?? '');
  return (
    event.networkId === offer.networkId &&
    sameText(event.provider, offer.provider) &&
    sameText(event.symbol, offer.symbol) &&
    sameAddress(event.vault, offer.vault) &&
    sameAddress(event.marketAddress, offer.marketAddress) &&
    sameAddress(event.reserveAddress, offer.reserveAddress)
  );
}

export function buildEarnDepositSubmitted({
  data,
  ...identity
}: Omit<IEarnDepositSubmitted, 'txid'> & {
  data: ISendTxOnSuccessData[];
}): IEarnDepositSubmitted | undefined {
  const last = data.at(-1);
  const txid = (last?.signedTx?.txid || last?.decodedTx?.txid)?.trim();
  const amount = new BigNumber(identity.amount);
  if (
    !txid ||
    last?.signedTx?.isReplayedPayload ||
    last?.decodedTx?.accountId !== identity.accountId ||
    last?.decodedTx?.networkId !== identity.networkId ||
    (last?.decodedTx?.status !== EDecodedTxStatus.Pending &&
      last?.decodedTx?.status !== EDecodedTxStatus.Confirmed) ||
    !identity.accountId.trim() ||
    !identity.accountAddress.trim() ||
    !identity.networkId.trim() ||
    !identity.provider.trim() ||
    !identity.symbol.trim() ||
    (!identity.tokenIsNative && !identity.tokenAddress.trim()) ||
    !amount.isFinite() ||
    !amount.gt(0)
  ) {
    return undefined;
  }
  return { ...identity, txid };
}
