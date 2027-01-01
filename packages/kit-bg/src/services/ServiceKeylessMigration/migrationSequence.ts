import type { IEncodedTxAptos } from '@onekeyhq/core/src/chains/aptos/types';
import type { IEncodedTxCosmos } from '@onekeyhq/core/src/chains/cosmos/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  IMPL_APTOS,
  IMPL_COSMOS,
  IMPL_NEAR,
  IMPL_STELLAR,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  EKeylessMigrationConfirmationError as ConfirmationError,
  type IKeylessMigrationAssetItem as IAsset,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { sweepSourceKey } from './migrationBroadcastProtection';
import { waitForTokenReceipts } from './migrationSweepChecks';

import type { MigrationSession } from './migrationSession';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';

// These vaults read the confirmed account/access-key sequence during build
// or signing. Passing nonceInfo does not advance it for a pending transfer.
const confirmedSequence = new Set([
  IMPL_APTOS,
  IMPL_COSMOS,
  IMPL_NEAR,
  IMPL_STELLAR,
]);

export function needsSequenceCheck(item: IAsset) {
  return (
    !item.isNative && confirmedSequence.has(networkUtils.getNetworkImpl(item))
  );
}

export function createSequenceChecks(
  api: IBackgroundApi,
  session: MigrationSession,
  signal: AbortSignal,
) {
  const waiting = new Map<string, Promise<void>>();
  const confirmed = new Set<IAsset>();
  const checkedSequences = new Map<string, number>();
  const failures = new Map<string, ConfirmationError>();

  function canProcess(item: IAsset) {
    if (!needsSequenceCheck(item) || session.isUncertain(item)) return true;
    const key = sweepSourceKey(item);
    if (waiting.has(key)) return false;
    // Only a timeout stops this source for the rest of the batch. An
    // unresolved UUID can just have been cleared by a NotBroadcast verdict.
    if (failures.get(key) === ConfirmationError.Timeout) return true;
    failures.delete(key);
    const prior = session.broadcasts
      .forSources([item])
      .map(({ token }) => token)
      .filter((token) => !confirmed.has(token));
    // Native settlement may already have cleared all receipts for this
    // source. Its last used sequence still needs an account check.
    const previous = session.previousNonce(item);
    if (!prior.length && checkedSequences.get(key) === previous) return true;
    // Only the original attempt is allowed to reconcile an unknown broadcast.
    if (prior.some((token) => !token.txid)) {
      failures.set(key, ConfirmationError.Unavailable);
      return true;
    }
    item.status = Status.Confirming;
    const sequenceReady = async () => {
      if (previous === undefined) return true;
      const next = await api.serviceSend.getNextNonce({
        networkId: item.networkId,
        accountId: item.sourceAccountId,
        accountAddress: item.sourceAddress,
      });
      return Number.isSafeInteger(next) && next > previous;
    };
    waiting.set(
      key,
      waitForTokenReceipts(api, prior, signal, sequenceReady).then((ok) => {
        waiting.delete(key);
        if (ok) {
          for (const token of prior) confirmed.add(token);
          if (previous !== undefined) checkedSequences.set(key, previous);
        } else failures.set(key, ConfirmationError.Timeout);
      }),
    );
    return false;
  }

  return {
    canProcess,
    failure: (item: IAsset) =>
      session.isUncertain(item)
        ? undefined
        : failures.get(sweepSourceKey(item)),
    waitForChange: () => Promise.race(waiting.values()),
  };
}

function parseSequence(value: string) {
  const nonce = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(nonce))
    throw new OneKeyLocalError('Invalid migration sequence');
  return nonce;
}

// Track the field the signer actually consumes. Only simulations may
// advance a Cosmos document locally without the account moving on-chain.
export function prepareTransferSequence(
  item: IAsset,
  tx: IUnsignedTxPro,
  signOnly: boolean,
  lockedNonce?: number,
  previous?: number,
) {
  const impl = networkUtils.getNetworkImpl(item);
  if (impl === IMPL_APTOS) {
    const encoded = tx.encodedTx as IEncodedTxAptos;
    if (!encoded.bcsTxn && !encoded.disableEditTx) {
      if (!signOnly && encoded.sequence_number !== undefined)
        return parseSequence(encoded.sequence_number);
      // Without this field the signer reads the account again, possibly
      // from a node lagging behind the one that confirmed the receipt.
      if (lockedNonce !== undefined) {
        tx.encodedTx = { ...encoded, sequence_number: String(lockedNonce) };
        return lockedNonce;
      }
    }
  } else if (impl === IMPL_COSMOS) {
    const encoded = tx.encodedTx as IEncodedTxCosmos;
    const { signDoc } = encoded;
    if (signDoc && 'sequence' in signDoc) {
      const current = parseSequence(signDoc.sequence);
      if (!signOnly || encoded.mode !== 'amino') return current;
      const nonce = Math.max(current, (previous ?? -1) + 1);
      if (!Number.isSafeInteger(nonce))
        throw new OneKeyLocalError('Invalid migration sequence');
      tx.encodedTx = {
        ...encoded,
        signDoc: { ...signDoc, sequence: String(nonce) },
      };
      tx.nonce = nonce;
      return nonce;
    }
  }
  return undefined;
}
