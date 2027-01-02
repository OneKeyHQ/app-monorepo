import BigNumber from 'bignumber.js';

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
type ISweepEvidence = {
  token: IAsset;
  coveredBalances?: ReadonlySet<string>;
  replenishedBalance?: string;
  confirmedInflow?: BigNumber;
};
export type IProtectedBroadcast = ISweepEvidence & {
  uuid: string;
  sequence?: number;
  result?: IResult;
};

export function sweepSourceKey(row: IAsset) {
  return `${row.sourceWalletId}|${migrationFundingKey(row)}`;
}

// The same native balance can appear under more than one account or wallet.
// Keep token receipts and sequence checks in their original wallet scope.
function broadcastKey(row: IAsset) {
  return row.isNative ? migrationFundingKey(row) : sweepSourceKey(row);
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

  // A settled receipt can leave the registry before the account RPC catches
  // up. Keep the used sequence independently of any target's retry rights.
  private readonly lastSequenceBySource = new Map<string, number>();

  // Balances can lag a successful receipt across target changes and reopens.
  // Keep the source-only evidence, separate from broadcasts awaiting a verdict.
  private readonly confirmedSweeps = new Map<string, ISweepEvidence>();

  private readonly bySource = new Map<
    string,
    Map<string, IProtectedBroadcast>
  >();

  lastSequence(item: IAsset) {
    return this.lastSequenceBySource.get(sweepSourceKey(item));
  }

  recordSequence(item: IAsset, sequence: number) {
    const key = sweepSourceKey(item);
    this.lastSequenceBySource.set(
      key,
      Math.max(sequence, this.lastSequenceBySource.get(key) ?? 0),
    );
  }

  track(
    uuid: string,
    item: IAsset,
    sequence?: number,
    coveredBalances?: string[],
  ) {
    const key = broadcastKey(item);
    const source =
      this.bySource.get(key) ?? new Map<string, IProtectedBroadcast>();
    const existing = source.get(uuid);
    if (existing) return existing;
    const txid = item.status === Status.Succeeded ? item.txid : undefined;
    // Keep old amounts visible while the newest broadcast is pending too.
    // Copy the set so a rejected attempt cannot change confirmed evidence.
    let covered: Set<string> | undefined;
    if (coveredBalances) {
      covered = new Set(this.confirmedSweeps.get(key)?.coveredBalances);
      for (const balance of coveredBalances)
        covered.add(new BigNumber(balance).toFixed());
    }
    const record: IProtectedBroadcast = {
      uuid,
      sequence,
      coveredBalances: covered,
      // Acknowledgement skips UUID recovery, never the receipt check.
      result: txid ? { status: Verdict.Broadcast, txid } : undefined,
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
        isNative: item.isNative,
        isNativeMaxSweep: item.isNativeMaxSweep,
        payer: item.payer,
        usesTronEnergySubsidy: item.usesTronEnergySubsidy,
        status: txid ? Status.Succeeded : Status.Failed,
        txid,
        failureReason: txid ? undefined : 'uncertain',
        // A foreign target's evidence is never a retryable transfer.
        excludedFromRun: true,
      },
    };
    source.set(uuid, record);
    this.bySource.set(key, source);
    return record;
  }

  nativeSweeps(coin: IAsset) {
    return Array.from(
      this.bySource.get(migrationFundingKey(coin))?.values() ?? [],
    );
  }

  confirmedSweep(coin: IAsset) {
    // A later broadcast must resolve on its own, even if a previous deposit
    // at this address has already been swept.
    if (this.nativeSweeps(coin).length) return undefined;
    return this.confirmedSweeps.get(migrationFundingKey(coin))?.token;
  }

  latestSweep(coin: IAsset): ISweepEvidence | undefined {
    return (
      this.nativeSweeps(coin)[0] ??
      this.confirmedSweeps.get(migrationFundingKey(coin))
    );
  }

  // Scan evidence can reopen a row or distinguish aliases. It cannot
  // authorize an amount in a later review, fee pass or signing request.
  hasNewNativeBalance(coin: IAsset) {
    const prior = this.latestSweep(coin);
    const amount = new BigNumber(coin.balanceParsed);
    if (!prior || !amount.isFinite() || !amount.gt(0)) return false;
    return (
      amount.eq(prior.replenishedBalance ?? '') ||
      !!prior.confirmedInflow?.gte(amount) ||
      (!!prior.coveredBalances?.size &&
        !prior.coveredBalances.has(amount.toFixed()))
    );
  }

  recordConfirmedSweep(token: IAsset) {
    if (!token.isNative || !token.isNativeMaxSweep || !token.txid) return;
    const record = this.nativeSweeps(token).find(
      (row) => row.token.txid === token.txid,
    );
    const key = migrationFundingKey(token);
    this.confirmedSweeps.set(key, {
      token,
      coveredBalances:
        record?.coveredBalances ??
        this.confirmedSweeps.get(key)?.coveredBalances,
      replenishedBalance: record?.replenishedBalance,
      confirmedInflow: record?.confirmedInflow,
    });
    this.settled(token);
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
    const key = broadcastKey(record.token);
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
      // A different target can resolve this UUID after its owner has closed.
      if (record.sequence !== undefined)
        this.recordSequence(token, record.sequence);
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
    const source = this.bySource.get(broadcastKey(token));
    if (!source) return;
    for (const record of source.values()) {
      if (record.token.txid === token.txid) this.release(record);
    }
  }
}
