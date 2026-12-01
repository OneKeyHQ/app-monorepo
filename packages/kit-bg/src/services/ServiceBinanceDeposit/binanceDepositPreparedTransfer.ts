import BigNumber from 'bignumber.js';

import type { IEncodedTxXrp } from '@onekeyhq/core/src/chains/xrp/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { IMPL_XRP } from '@onekeyhq/shared/src/engine/engineConsts';
import { isSameBinanceDepositAddress } from '@onekeyhq/shared/src/utils/binanceDepositUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EDecodedTxActionType } from '@onekeyhq/shared/types/tx';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

// Reads what a transaction sends from the transaction itself, as its network
// decodes it, and holds that against a deposit destination. Pure: nothing
// here stores or requests anything.

export interface IBinanceDepositTransfer {
  to: string;
  // Empty for the native token.
  contractAddress: string;
  // In the token's own units, as the minimum is named.
  amount: BigNumber;
  // The destination tag the transaction carries; empty when it carries none.
  tag: string;
}

const UNSIGNED_INTEGER_REGEX = /^\d+$/;

// The server names a tag as text and a transaction may carry it as a number:
// both are brought to one written form, so `0123` and 123 are the same tag.
export function normalizeBinanceDepositTag(
  tag: string | number | null | undefined,
): string {
  if (tag === undefined || tag === null) {
    return '';
  }
  const text = String(tag);
  return UNSIGNED_INTEGER_REGEX.test(text)
    ? new BigNumber(text).toFixed()
    : text;
}

// The destination tag as the transaction of a network carries it. A signer
// reads the tag from here, not from what the amount page handed over.
const TAG_READERS: Record<string, (unsignedTx: IUnsignedTxPro) => string> = {
  [IMPL_XRP]: (unsignedTx) =>
    normalizeBinanceDepositTag(
      (unsignedTx.encodedTx as IEncodedTxXrp | undefined)?.DestinationTag,
    ),
};

// A deposit is one transfer of one asset to one recipient. A transaction that
// decodes to anything else is not read: an action the vault could not
// describe, a second action next to the transfer, or a tag this client cannot
// read back from the transaction.
export function readBinanceDepositTransfer({
  networkId,
  decodedTx,
  unsignedTx,
  expectsTag,
}: {
  networkId: string;
  decodedTx: Pick<IDecodedTx, 'actions' | 'nativeAmount'>;
  // Absent for a transaction read back from history, which names no tag.
  unsignedTx?: IUnsignedTxPro;
  expectsTag?: boolean;
}): IBinanceDepositTransfer | undefined {
  if (decodedTx.actions.length !== 1) {
    return undefined;
  }
  const [action] = decodedTx.actions;
  const sends =
    action.type === EDecodedTxActionType.ASSET_TRANSFER
      ? action.assetTransfer?.sends
      : undefined;
  if (!sends || sends.length !== 1) {
    return undefined;
  }
  const [send] = sends;
  const isNative = send.isNative === true;
  if (!send.to || send.isNFT || (!isNative && !send.tokenIdOnNetwork)) {
    return undefined;
  }
  // A native amount is the one the decode totals: a vault may take the fee
  // out of the transfer on its own.
  const amount = new BigNumber(
    isNative
      ? (decodedTx.nativeAmount ??
          action.assetTransfer?.nativeAmount ??
          send.amount)
      : send.amount,
  );
  if (!amount.isFinite() || amount.lt(0)) {
    return undefined;
  }
  const readTag = TAG_READERS[networkUtils.getNetworkImpl({ networkId })] as
    | ((unsignedTx: IUnsignedTxPro) => string)
    | undefined;
  if (expectsTag && (!readTag || !unsignedTx)) {
    return undefined;
  }
  return {
    to: send.to,
    contractAddress: isNative ? '' : send.tokenIdOnNetwork,
    amount,
    tag: readTag && unsignedTx ? readTag(unsignedTx) : '',
  };
}

// The asset and the tag of a transfer against those of a destination. The
// recipient is compared by the caller, which can ask the network for the
// normalized form of an address.
export function isBinanceDepositTransferFor({
  transfer,
  networkId,
  contractAddress,
  addressTag,
}: {
  transfer: IBinanceDepositTransfer;
  networkId: string;
  contractAddress?: string;
  addressTag?: string;
}): boolean {
  const isSameAsset =
    contractAddress && transfer.contractAddress
      ? isSameBinanceDepositAddress({
          networkId,
          a: contractAddress,
          b: transfer.contractAddress,
        })
      : !contractAddress && !transfer.contractAddress;
  return isSameAsset && transfer.tag === normalizeBinanceDepositTag(addressTag);
}
