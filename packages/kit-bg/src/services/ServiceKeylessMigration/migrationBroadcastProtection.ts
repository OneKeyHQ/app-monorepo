import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { migrationFundingKey } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  type IKeylessMigrationAssetItem as IAsset,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { ESignedTxBroadcastStatus as Verdict } from '../../vaults/types';

import { getSweepReadPool } from './migrationReceiptScheduler';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

type IResult = { status: Verdict; txid?: string };
type ITryLookup = () => Promise<IResult> | undefined;
export type IWaitForLookup = (start: ITryLookup) => Promise<IResult>;
export type IProtectedBroadcast = {
  uuid: string;
  token: IAsset;
  result?: IResult;
};

export function sweepSourceKey(row: IAsset) {
  return `${row.sourceWalletId}|${migrationFundingKey(row)}`;
}

// Keep queued work local to a single review. A saturated network must
// not block the next network's UUID behind it in a FIFO worker queue.
export function createBroadcastReview(
  service: IBackgroundApi['serviceSend'],
  signal: AbortSignal,
) {
  const pool = getSweepReadPool(service);
  const waiting = new Set<() => void>();
  let closed = false;
  const active = () => !closed && !signal.aborted;
  const fill = () => {
    for (const tryStart of waiting) {
      if (active() && pool.full) break;
      tryStart();
    }
  };
  pool.listeners.add(fill);
  const wait: IWaitForLookup = (start) =>
    new Promise<IResult>((resolve) => {
      const tryStart = () => {
        if (!active()) {
          waiting.delete(tryStart);
          resolve({ status: Verdict.Unknown });
          return;
        }
        const lookup = start();
        if (lookup) {
          waiting.delete(tryStart);
          resolve(lookup);
        }
      };
      waiting.add(tryStart);
    });
  return {
    wait,
    active,
    close() {
      closed = true;
      pool.listeners.delete(fill);
      fill();
    },
  };
}

// Owned by the background service, independent of target-specific migration
// plans. Keep only source evidence. The signed payload stays in ServiceSend.
export class MigrationBroadcastProtection {
  private readonly inFlight = new Map<string, Promise<IResult>>();

  private readonly bySource = new Map<
    string,
    Map<string, IProtectedBroadcast>
  >();

  track(uuid: string, item: IAsset) {
    const key = sweepSourceKey(item);
    const source =
      this.bySource.get(key) ?? new Map<string, IProtectedBroadcast>();
    const existing = source.get(uuid);
    if (existing) return existing;
    const record: IProtectedBroadcast = {
      uuid,
      token: {
        id: item.id,
        sourceWalletId: item.sourceWalletId,
        sourceAddress: item.sourceAddress,
        sourceAccountId: item.sourceAccountId,
        sourceAccountName: item.sourceAccountName,
        networkId: item.networkId,
        networkName: item.networkName,
        tokenAddress: item.tokenAddress,
        symbol: item.symbol,
        name: item.name,
        decimals: item.decimals,
        balance: item.balance,
        balanceParsed: item.balanceParsed,
        fiatValue: '0',
        isNative: false,
        isNativeMaxSweep: false,
        payer: item.payer,
        usesTronEnergySubsidy: item.usesTronEnergySubsidy,
        status: Status.Failed,
        failureReason: 'uncertain',
        // A foreign target's evidence is never a retryable transfer.
        excludedFromRun: true,
      },
    };
    source.set(uuid, record);
    this.bySource.set(key, source);
    return record;
  }

  forSources(coins: IAsset[]) {
    const records: IProtectedBroadcast[] = [];
    for (const key of new Set(coins.map(sweepSourceKey))) {
      const source = this.bySource.get(key);
      if (source) records.push(...source.values());
    }
    return records;
  }

  hasUnknown(coin: IAsset) {
    const source = this.bySource.get(sweepSourceKey(coin));
    return !!source && Array.from(source.values()).some((item) => !item.result);
  }

  private release(record: IProtectedBroadcast) {
    const key = sweepSourceKey(record.token);
    const source = this.bySource.get(key);
    if (source?.get(record.uuid) !== record) return;
    source.delete(record.uuid);
    if (!source.size) this.bySource.delete(key);
  }

  // Only share the underlying read. Deadlines, cancellation checks and
  // permission to update a session belong to each individual caller.
  lookup(
    uuid: string,
    source: IAsset,
    service: IBackgroundApi['serviceSend'],
    wait?: IWaitForLookup,
  ): Promise<IResult> {
    const key = `${sweepSourceKey(source)}|${uuid}`;
    const { networkId, sourceAccountId: accountId } = source;
    const pool = getSweepReadPool(service);
    const start = () => {
      const pending = this.inFlight.get(key);
      if (pending) return pending;
      const query = pool.tryRun(networkId, () =>
        service.reconcileMigrationBroadcast({ uuid, networkId, accountId }),
      );
      if (!query) return undefined;
      const tracked = query.finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, tracked);
      return tracked;
    };
    // A saturated pool is not evidence that the payment was rejected.
    return (
      start() ?? wait?.(start) ?? Promise.resolve({ status: Verdict.Unknown })
    );
  }

  async resolve(
    record: IProtectedBroadcast,
    service: IBackgroundApi['serviceSend'],
    assertCurrent?: () => void,
    wait?: IWaitForLookup,
  ): Promise<IResult> {
    // The origin session can outlive a check made against a different target.
    // A definitive NotBroadcast may have already removed the stored payload.
    assertCurrent?.();
    if (record.result) return record.result;
    const { token, uuid } = record;
    const verdict = await this.lookup(uuid, token, service, wait);
    assertCurrent?.();
    if (verdict.status === Verdict.NotBroadcast) {
      this.release(record);
    } else if (verdict.status === Verdict.Broadcast && verdict.txid?.trim()) {
      // A broadcast verdict only changes the check from UUID to receipt.
      // A further rescan must not lose a pending transaction.
      record.token = {
        ...token,
        status: Status.Succeeded,
        txid: verdict.txid,
        failureReason: undefined,
      };
    } else {
      throw new OneKeyLocalError('Previous broadcast is unresolved.');
    }
    record.result = verdict;
    return verdict;
  }

  settled(token: IAsset) {
    if (!token.txid) return;
    const source = this.bySource.get(sweepSourceKey(token));
    if (!source) return;
    for (const record of source.values()) {
      if (record.token.txid === token.txid) this.release(record);
    }
  }
}
