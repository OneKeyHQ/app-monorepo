import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isMigrationSponsored } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  EOnChainHistoryTxStatus,
  type IOnChainHistoryTx,
} from '@onekeyhq/shared/types/history';
import {
  EKeylessMigrationConfirmationError as ConfirmationError,
  type IKeylessMigrationAssetItem as IAsset,
} from '@onekeyhq/shared/types/keylessMigration';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

async function matchesSource(token: IAsset, tx: IOnChainHistoryTx) {
  const { sourceAddress, tokenAddress } = token;
  const senders = new Set<string>();
  if (tx.sends?.length) {
    // A transaction may pay for several unrelated transfers. Neither its
    // fee payer nor a sender of another asset identifies this token's owner.
    if (!tokenAddress) return false;
    for (const send of tx.sends) {
      if (!send.isNative && send.token?.trim() === tokenAddress) {
        const sender = send.from?.trim();
        if (sender) senders.add(sender);
      }
    }
    if (!senders.size) return false;
  } else {
    // Some histories only return the transaction status and a top-level
    // payer. A sponsorship payer alone doesn't contradict the owner.
    const from = tx.from?.trim();
    if (!from || isMigrationSponsored(token)) return true;
    senders.add(from);
  }
  if (senders.has(sourceAddress)) return true;
  if (!networkUtils.isSolanaNetworkByNetworkId(token.networkId)) return false;

  // A sponsored SPL transfer can name only its fee payer and the source
  // token account. Verify the actual associated account for either program.
  const [{ PublicKey }, spl] = await Promise.all([
    import('@solana/web3.js'),
    import('@solana/spl-token'),
  ]);
  const owner = new PublicKey(sourceAddress);
  const mint = new PublicKey(tokenAddress);
  return [spl.TOKEN_PROGRAM_ID, spl.TOKEN_2022_PROGRAM_ID].some((program) => {
    const ata = spl
      .getAssociatedTokenAddressSync(mint, owner, true, program)
      .toBase58();
    return senders.has(ata);
  });
}

export async function readNonEvmReceipt(api: IBackgroundApi, token: IAsset) {
  const { networkId, txid, sourceAccountId, sourceAddress } = token;
  if (!txid?.trim() || !sourceAddress || !api.serviceHistory?.fetchTxDetails) {
    throw new OneKeyLocalError(ConfirmationError.Unavailable);
  }
  const details = await api.serviceHistory
    .fetchTxDetails({
      networkId,
      txid,
      accountId: sourceAccountId,
      expectedAccountAddress: sourceAddress,
      suppressErrorLog: true,
    })
    .catch(() => null);
  if (!details) return null;
  const tx = details.data;
  // Transaction IDs on chains such as Solana are case sensitive. Never
  // attribute a success or a revert to an unrelated sender.
  if (
    tx?.networkId === networkId &&
    tx.tx === txid &&
    (await matchesSource(token, tx))
  ) {
    if (tx.status === EOnChainHistoryTxStatus.Pending) return null;
    if (tx.status === EOnChainHistoryTxStatus.Success)
      return { reverted: false };
    if (tx.status === EOnChainHistoryTxStatus.Failed) return { reverted: true };
  }
  throw new OneKeyLocalError(ConfirmationError.Unavailable);
}
