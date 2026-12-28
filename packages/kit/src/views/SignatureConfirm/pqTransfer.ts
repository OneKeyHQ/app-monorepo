import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { PQ_SEPOLIA_NETWORK_ID } from '@onekeyhq/shared/src/config/pqDemo';

export function getPQFundingPair(networkId: string, txs: IUnsignedTxPro[]) {
  if (networkId !== PQ_SEPOLIA_NETWORK_ID || txs.length !== 2) return;
  const funding = txs[0].transfersInfo?.[0];
  const payment = txs[1].transfersInfo?.[0];
  if (
    funding?.pqFunding &&
    !funding.pqAccountAddress &&
    payment?.pqAccountAddress &&
    payment.pqAccountAddress.toLowerCase() === funding.to.toLowerCase() &&
    txs[1].isInternalTransfer
  ) {
    return { funding, payment };
  }
}
