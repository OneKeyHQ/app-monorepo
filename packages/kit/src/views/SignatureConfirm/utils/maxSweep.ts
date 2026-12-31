import BigNumber from 'bignumber.js';

import type { IEncodedTxBtc } from '@onekeyhq/core/src/chains/btc/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';

// What the recipient of a "Max" send that sweeps a fixed set of coins is paid
// by the transaction as built; nothing for any other transaction. The live
// balance can't tell: it may count coins the sweep leaves behind.
export function getMaxSweepAmount({
  unsignedTx,
  decimals,
}: {
  unsignedTx: IUnsignedTxPro | undefined;
  decimals: number;
}): string | undefined {
  if (!unsignedTx?.transfersInfo?.[0]?.maxSendUtxoKeys) {
    return undefined;
  }
  const { outputs } = unsignedTx.encodedTx as IEncodedTxBtc;
  const paid = outputs.find(
    ({ payload }) => !payload?.isChange && !payload?.opReturn,
  );
  return paid && new BigNumber(paid.value).shiftedBy(-decimals).toFixed();
}
