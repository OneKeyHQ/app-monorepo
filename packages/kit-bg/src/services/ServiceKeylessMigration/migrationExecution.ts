import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { IMPL_SUI } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isLocalSignCancellation } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import {
  migrationFundingKey,
  migrationQuoteChange,
  migrationSelfPay,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IMigrationSweepHold,
  type IKeylessMigrationProgress as IProgress,
  EKeylessMigrationPhase as Phase,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';

import { INITIAL_KEYLESS_MIGRATION_PROGRESS } from '../../states/jotai/atoms/keyless';

import { readConfirmedBalance } from './evmSweepConfirmation';
import { summarizeProgressCounts } from './keylessMigrationHelpers';
import {
  type IMigrationFeeQuote,
  type IStoredMigrationPlanState as IState,
  getBatchSnapshot,
  sessionFor,
} from './migrationBatch';
import { sweepSourceKey } from './migrationBroadcastProtection';
import { MigrationInterrupted, withMigrationGuard } from './migrationSendGuard';
import {
  createSequenceChecks,
  needsSequenceCheck,
  prepareTransferSequence,
} from './migrationSequence';
import {
  type MigrationSession,
  resetMigrationQuote,
  subsidyExpiration,
} from './migrationSession';
import {
  checkNativeSweeps,
  getPostSweepHold,
  heldSweep,
  readBeforeDeadline,
  waitForSweepRead,
} from './migrationSweepChecks';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type { ISignTransactionPrefetchedCredentials } from '../../vaults/types';

export type INativeSweep = IMigrationFeeQuote & {
  amount: string;
  grossBalance: string;
};
type IExecution = NonNullable<IState['execution']>;
type IExecutionContext = {
  api: IBackgroundApi;
  state: IState;
  execution: IExecution;
  publish: (progress: IProgress) => Promise<IProgress>;
  quote: (
    item: IAsset,
    subsidy: boolean,
    check: () => void,
    options: { prevNonce?: number; refreshNonce: boolean },
  ) => Promise<IMigrationFeeQuote>;
  readNativeBalance: (item: IAsset) => Promise<BigNumber>;
  native: (
    item: IAsset,
    options: {
      prevNonce?: number;
      confirmedBalance?: BigNumber;
      refreshNonce: boolean;
      assertCurrent: () => void;
    },
  ) => Promise<INativeSweep>;
  recheckTokenFunding?: (
    item: IAsset,
    nativeAsset?: IAsset,
  ) => Promise<BigNumber | undefined>;
  build: (params: {
    item: IAsset;
    assertCurrent: () => void;
    transferAmount: string;
    quote: IMigrationFeeQuote;
    prevNonce?: number;
    isEvm: boolean;
    refreshNonce: boolean;
  }) => Promise<{ unsignedTx: IUnsignedTxPro; finalQuote?: IAsset }>;
  watch: <T>(item: IAsset, operation: () => Promise<T>) => Promise<T>;
};

function isNativeFeeBalanceError(error: unknown): boolean {
  if (
    typeof error === 'object' &&
    error !== null &&
    (error as { className?: unknown }).className === 'InsufficientBalance'
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/(erc20|bep20|trc20|token|spl).*exceeds\s+balance/i.test(message)) {
    return false;
  }
  return /(insufficient\s+(funds|balance|lamports|gas|fee)|not\s+enough\s+(native|balance|funds|gas)|gas\s+required\s+exceeds\s+allowance|account\s+balance\s+is\s+too\s+low)/i.test(
    message,
  );
}

export class MigrationExecution {
  private readonly session: MigrationSession;
  private readonly signedSources = new Set<string>();
  private readonly planId: string;
  // Capture this run's signal. Resuming resets the shared flags, but a slow
  // fee or build request from the previous run must stay interrupted.
  private sweepSignal?: AbortSignal;
  constructor(private readonly context: IExecutionContext) {
    this.session = sessionFor(context.state, context.execution.signOnly);
    this.planId = context.state.plan.planId;
  }

  private stopped = () =>
    this.context.state.cancelRequested ||
    !!this.context.state.pauseRequested ||
    !!this.sweepSignal?.aborted;

  private check = () => {
    if (this.stopped()) throw new MigrationInterrupted();
  };

  private async publish(
    phase: Phase,
    currentItemId?: string,
    errorMessage?: string,
  ) {
    const { state, execution, publish } = this.context;
    const snapshot = getBatchSnapshot(
      state,
      execution,
      phase === Phase.Ready || phase === Phase.Executing,
    );
    return publish({
      ...INITIAL_KEYLESS_MIGRATION_PROGRESS,
      phase,
      planId: this.planId,
      currentItemId,
      errorMessage,
      signOnly: execution.signOnly,
      includeNativeGasSweep: execution.includeNativeGasSweep,
      sourceWalletId: state.plan.sourceWalletId,
      targetWalletId: state.plan.targetWalletId,
      targetIndexedAccountId: state.plan.targetIndexedAccountId,
      ...snapshot,
      ...summarizeProgressCounts(snapshot.items),
    });
  }

  private async setStage(item: IAsset, status: Status) {
    item.status = status;
    await this.publish(Phase.Executing, item.id);
    this.check();
  }

  private async authorize(first: IAsset) {
    const started = Date.now();
    try {
      const { password, deviceParams } =
        await this.context.api.servicePassword.promptPasswordVerifyByAccount({
          accountId: first.sourceAccountId,
          reason: EReasonForNeedPassword.CreateTransaction,
        });
      defaultLogger.wallet.keylessMigration.executionAuthResult({
        planId: this.planId,
        status: 'verified',
        durationMs: Date.now() - started,
      });
      return { password, deviceParams };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const cancelled =
        isLocalSignCancellation(error) || /cancel/i.test(message);
      this.context.state.pauseRequested = false;
      defaultLogger.wallet.keylessMigration.executionAuthFailed({
        planId: this.planId,
        status: cancelled ? 'cancelled' : 'failed',
        durationMs: Date.now() - started,
        ...buildKeylessMigrationLogError(error),
      });
      await this.publish(
        cancelled ? Phase.Cancelled : Phase.Failed,
        undefined,
        cancelled ? undefined : message,
      );
      throw error;
    }
  }

  private async refreshToken(item: IAsset, prevNonce?: number) {
    await this.setStage(item, Status.Building);
    const { api, state, execution, quote } = this.context;
    const key = migrationFundingKey(item);
    const subsidy =
      !state.plan.skipSubsidy &&
      (await api.servicePrime.isLoggedIn().catch(() => false));
    this.check();
    item.failureReason = 'quote';
    const latest = await quote(resetMigrationQuote(item), subsidy, this.check, {
      prevNonce,
      refreshNonce: !execution.signOnly || !this.signedSources.has(key),
    });
    this.check();
    item.failureReason = undefined;
    latest.item.estimatedFeeSymbol ||= item.estimatedFeeSymbol;
    await this.checkTokenQuote(item, latest.item);
    this.check();
    return latest;
  }

  private async checkTokenQuote(item: IAsset, priced: IAsset) {
    const change = migrationQuoteChange(item, priced);
    if (change) {
      item.failureReason = change;
      throw new OneKeyLocalError('Review the new network fee.');
    }
    const { state, execution, recheckTokenFunding } = this.context;
    const key = migrationFundingKey(item);
    const selfPay = migrationSelfPay(priced);
    const native = state.sourceAssets.find(
      (a) => a.isNative && migrationFundingKey(a) === key,
    );
    const frozenGas =
      execution.reservedFailedGasByGroup.get(key) ?? new BigNumber(0);
    let available = BigNumber.maximum(
      0,
      this.session
        .available(item, native?.balanceParsed ?? '0')
        .minus(frozenGas),
    );
    if (
      (!selfPay || !available.isFinite() || selfPay.gt(available)) &&
      !execution.signOnly &&
      selfPay?.gt(0) &&
      recheckTokenFunding
    ) {
      const liveAvailable = await recheckTokenFunding(item, native).catch(
        () => undefined,
      );
      this.check();
      if (liveAvailable && liveAvailable.isFinite()) {
        available = BigNumber.maximum(0, liveAvailable.minus(frozenGas));
      }
    }
    if (!selfPay || !available.isFinite() || selfPay.gt(available)) {
      item.failureReason = 'balance';
      throw new OneKeyLocalError('Insufficient balance for the network fee.');
    }
  }

  private async refreshNative(
    item: IAsset,
    previous?: number,
    lastBlock?: BigNumber,
  ): Promise<IMigrationFeeQuote> {
    const { execution, native, api } = this.context;
    const priorSelfPay = migrationSelfPay(item) ?? new BigNumber(0);
    const approvedGross =
      item.approvedGrossBalance !== undefined
        ? new BigNumber(item.approvedGrossBalance)
        : new BigNumber(item.balanceParsed).plus(
            item.isNetAmount ? priorSelfPay : 0,
          );
    const frozenMaxFeeNative = item.approvedMaxFeeNative;
    const frozenMaxFeeFiat = item.approvedMaxFeeFiat;
    let balance: BigNumber | undefined;
    if (!execution.signOnly) {
      // Read a fresh head only when this coin reaches the serial signer.
      const signal = this.sweepSignal;
      if (!signal) throw new MigrationInterrupted();
      balance = await readBeforeDeadline(
        lastBlock
          ? readConfirmedBalance(
              { backgroundApi: api, native: item, signal },
              lastBlock,
            )
          : this.context.readNativeBalance(item),
        signal,
      );
      this.check();
      if (
        !balance ||
        (balance.isZero() && this.session.broadcasts.confirmedSweep(item))
      ) {
        this.retain(item, heldSweep(item, 'nativeBalanceUnavailable', balance));
        throw new MigrationInterrupted();
      }
    }
    await this.setStage(item, Status.Building);
    item.failureReason = 'quote';
    const sweep = await waitForSweepRead(
      native(item, {
        prevNonce: previous,
        confirmedBalance: balance,
        refreshNonce:
          !execution.signOnly ||
          !this.signedSources.has(migrationFundingKey(item)),
        assertCurrent: this.check,
      }),
      this.sweepSignal,
    );
    item.failureReason = undefined;
    this.check();
    if (!new BigNumber(sweep.amount).gt(0)) {
      item.nativeSkipReason = 'nativeBalanceBelowFee';
      item.failureReason = 'balance';
      throw new OneKeyLocalError('Insufficient balance after network fee.');
    }
    const latestGross = new BigNumber(sweep.grossBalance);
    const latest = sweep.item;
    const change = migrationQuoteChange(item, latest);
    // Allow a larger net sweep when the network fee drops, while blocking
    // newly arrived external deposits above the user-approved gross balance.
    if (
      change ||
      !latestGross.isFinite() ||
      (approvedGross.isFinite() && latestGross.gt(approvedGross)) ||
      // The Sui vault checks payment inputs against the refreshed transfer.
      // Never lower that transfer below the net amount the user confirmed.
      (item.isNativeMaxSweep &&
        item.isNetAmount &&
        networkUtils.getNetworkImpl(item) === IMPL_SUI &&
        new BigNumber(sweep.amount).lt(item.balanceParsed))
    ) {
      item.failureReason = change ?? 'amountChanged';
      throw new OneKeyLocalError(
        'Review the available balance and network fee again.',
      );
    }
    Object.assign(item, latest, {
      approvedGrossBalance: approvedGross.isFinite()
        ? approvedGross.toFixed()
        : latest.approvedGrossBalance,
      approvedMaxFeeNative: frozenMaxFeeNative ?? latest.approvedMaxFeeNative,
      approvedMaxFeeFiat: frozenMaxFeeFiat ?? latest.approvedMaxFeeFiat,
    });
    return { ...sweep, item };
  }

  private async reconcileAttempt(item: IAsset) {
    item.failureReason = 'uncertain';
    await this.setStage(item, Status.Confirming);
    const accepted = await waitForSweepRead(
      this.session.reconcile(
        item,
        this.context.api.serviceSend,
        this.sweepSignal ? this.check : undefined,
      ),
      this.sweepSignal,
    );
    item.failureReason = undefined;
    return accepted;
  }

  private async process(
    item: IAsset,
    credentials: ISignTransactionPrefetchedCredentials,
    lastBlock?: BigNumber,
  ) {
    const { state, execution, api, build, watch } = this.context;
    const { signOnly } = execution;
    const networkId = item.networkId;
    const key = migrationFundingKey(item);
    const prevNonce = this.session.previousNonce(item);
    const plannedSelfPay = item.isNative ? undefined : migrationSelfPay(item);
    const isEvm = networkUtils.isEvmNetwork({ networkId });
    const started = Date.now();
    let failedStage: 'nativeRecheck' | 'buildTx' | 'signAndSend' = item.isNative
      ? 'nativeRecheck'
      : 'buildTx';
    try {
      this.check();
      if (this.session.isUncertain(item)) {
        if (await this.reconcileAttempt(item)) return;
        this.check();
        // NotBroadcast clears only this UUID. Another target may have sent
        // from the same address while this attempt was unresolved.
        if (needsSequenceCheck(item)) return 'recheckSequence';
      }
      const fresh = item.isNative
        ? await this.refreshNative(item, prevNonce, lastBlock)
        : await this.refreshToken(item, prevNonce);
      this.check();
      failedStage = 'buildTx';
      const { unsignedTx, finalQuote } = await waitForSweepRead(
        build({
          item,
          assertCurrent: this.check,
          transferAmount: item.balanceParsed,
          quote: fresh,
          prevNonce,
          isEvm,
          refreshNonce: !signOnly || !this.signedSources.has(key),
        }),
        this.sweepSignal,
      );
      this.check();
      if (!item.isNative) {
        // Keep the approval intact until the final transaction passes the
        // same risk and funding checks as its pre-sign estimate.
        if (finalQuote) {
          await this.checkTokenQuote(item, finalQuote);
          this.check();
        }
        const priced = finalQuote ?? fresh.item;
        Object.assign(item, priced, {
          approvedMaxFeeNative:
            item.approvedMaxFeeNative ?? priced.approvedMaxFeeNative,
          approvedMaxFeeFiat:
            item.approvedMaxFeeFiat ?? priced.approvedMaxFeeFiat,
        });
      } else if (item.isNativeMaxSweep && !signOnly) {
        // The quote and final build can both take time. Verify the gross
        // approval against the chain before handing anything to the signer.
        const held = await getPostSweepHold(
          api,
          this.session.broadcasts,
          item,
          new BigNumber(item.approvedGrossBalance ?? ''),
          this.sweepSignal,
          lastBlock,
        );
        this.check();
        if (held) {
          this.retain(item, held);
          throw new MigrationInterrupted();
        }
      }
      const lastUsed = this.session.previousNonce(item);
      const sequence = prepareTransferSequence(
        item,
        unsignedTx,
        signOnly,
        fresh.lockedUserNonce,
        lastUsed,
      );
      if (
        sequence !== undefined &&
        lastUsed !== undefined &&
        sequence <= lastUsed
      ) {
        item.failureReason = 'priorTokenPending';
        throw new OneKeyLocalError(
          'Waiting for the account sequence to advance.',
        );
      }
      const attempt = this.session.attempt(item);
      if (item.isNativeMaxSweep && !signOnly) {
        // Aliases may have been read at different heights in this same scan.
        const balances = this.session
          .nativeAssets(state)
          .filter(
            (asset) => asset.isNative && migrationFundingKey(asset) === key,
          )
          .map((asset) => asset.balanceParsed);
        // The last spendable balance can also be below the approved maximum.
        if (item.approvedGrossBalance) balances.push(item.approvedGrossBalance);
        balances.push(
          new BigNumber(item.balanceParsed)
            .plus(migrationSelfPay(item) ?? 0)
            .toFixed(),
        );
        attempt.coveredBalances = balances;
      }
      attempt.sequence = sequence;
      unsignedTx.uuid = attempt.uuid;
      await this.setStage(item, Status.Signing);
      failedStage = 'signAndSend';
      const signedTx = await withMigrationGuard(
        {
          isStopped: this.stopped,
          expiresAt: subsidyExpiration(item),
          beforeBroadcast: () => this.setStage(item, Status.Broadcasting),
          onUncertain: () => {
            attempt.uncertain = true;
          },
        },
        (migrationRunId) =>
          watch(item, () =>
            api.serviceSend.signAndSendTransaction({
              networkId,
              accountId: item.sourceAccountId,
              unsignedTx,
              signOnly,
              requireBroadcast: !signOnly,
              prefetchedCredentials: credentials,
              gasAccountUiState: signOnly ? undefined : fresh.gasAccountUiState,
              // A direct custom RPC cannot submit the server's quoteId.
              ...(!signOnly && fresh.gasAccountUiState
                ? { useDefaultRpc: true }
                : undefined),
              migrationRunId,
              preserveBatchTxIds: true,
              preserveBroadcastTxIdOnError: true,
            }),
          ),
      );
      // An in-flight transport can finish after a pause. Its accepted outcome
      // must be remembered before we stop the remaining queue.
      item.txid = signOnly ? undefined : signedTx?.txid?.trim() || undefined;
      if (!signOnly && !item.txid) {
        // The transport may have submitted the payload despite the empty ID.
        attempt.uncertain = true;
        throw new OneKeyLocalError('Missing broadcast transaction ID.');
      }
      item.status = signOnly ? Status.Signed : Status.Succeeded;
      this.session.remember(item);
      const nonce =
        sequence ??
        // Some vaults store only a chain-specific field (e.g. TON sequenceNo).
        (!isEvm ? fresh.lockedUserNonce : undefined) ??
        (signedTx?.encodedTx as { nonce?: number } | undefined)?.nonce ??
        unsignedTx.nonce ??
        (unsignedTx.encodedTx as { nonce?: number } | undefined)?.nonce;
      if (typeof nonce === 'number' && Number.isSafeInteger(nonce)) {
        this.signedSources.add(key);
        this.session.lastNonceByGroup.set(key, Math.max(nonce, lastUsed ?? 0));
      }
      defaultLogger.wallet.keylessMigration.executionItemSucceeded({
        planId: this.planId,
        signOnly,
        networkId,
        isNative: item.isNative,
        isNativeMaxSweep: item.isNativeMaxSweep,
        payer: item.payer,
        usesTronSubsidy: !!item.usesTronEnergySubsidy,
        durationMs: Date.now() - started,
        hasTxid: !!item.txid,
      });
    } catch (error) {
      const uncertain = this.session.isUncertain(item);
      if (
        !uncertain &&
        this.stopped() &&
        (error instanceof MigrationInterrupted || failedStage !== 'signAndSend')
      ) {
        item.status = state.cancelRequested ? Status.Skipped : Status.Ready;
        return;
      }
      if (item.status === Status.Skipped) return;
      item.status = Status.Failed;
      if (uncertain) item.failureReason = 'uncertain';
      else if (error instanceof MigrationInterrupted)
        item.failureReason = 'subsidy';
      else if (
        failedStage === 'buildTx' &&
        item.isNativeMaxSweep &&
        error instanceof OneKeyLocalError &&
        error.data?.failureReason === 'amountChanged'
      )
        item.failureReason = 'amountChanged';
      else if (!item.failureReason && isNativeFeeBalanceError(error))
        item.failureReason = 'balance';
      // Reserve the original fee for retry whether the quote or the final
      // transaction revealed the increase.
      if (
        (item.failureReason === 'higher' || item.failureReason === 'quote') &&
        plannedSelfPay?.gt(0)
      ) {
        const reserved =
          execution.reservedFailedGasByGroup.get(key) ?? new BigNumber(0);
        execution.reservedFailedGasByGroup.set(
          key,
          reserved.plus(plannedSelfPay),
        );
      }
      item.errorMessage =
        error instanceof Error ? error.message : String(error);
      this.session.remember(item);
      defaultLogger.wallet.keylessMigration.executionItemFailed({
        planId: this.planId,
        networkId,
        isNative: item.isNative,
        isNativeMaxSweep: item.isNativeMaxSweep,
        payer: item.payer,
        usesTronSubsidy: !!item.usesTronEnergySubsidy,
        failedStage,
        durationMs: Date.now() - started,
        ...buildKeylessMigrationLogError(error),
      });
    }
  }

  private retain(
    item: IAsset,
    hold: IMigrationSweepHold | ReturnType<typeof heldSweep>,
  ) {
    const held = typeof hold === 'string' ? heldSweep(item, hold) : hold;
    Object.assign(item, held);
    this.session.retained.set(item.id, held);
    defaultLogger.wallet.keylessMigration.executionItemSkipped({
      planId: this.planId,
      networkId: item.networkId,
      isNative: item.isNative,
      isNativeMaxSweep: item.isNativeMaxSweep,
      skipReason: held.nativeSkipReason,
    });
  }

  private async runTransfers(
    pending: IAsset[],
    credentials: ISignTransactionPrefetchedCredentials,
  ) {
    const { api, state, execution } = this.context;
    const controller = new AbortController();
    state.confirmationController = controller;
    const checks = execution.signOnly
      ? undefined
      : createSequenceChecks(api, this.session, controller.signal);
    const queue = [...pending];
    try {
      // Poll blocked sources concurrently, but keep a single serial signer.
      while (queue.length && !this.stopped()) {
        const index = checks ? queue.findIndex(checks.canProcess) : 0;
        if (checks && index < 0) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.all([
            checks.waitForChange(),
            this.publish(Phase.Executing, queue[0].id),
          ]);
        } else {
          const [item] = queue.splice(index, 1);
          const failure = checks?.failure(item);
          if (failure) {
            item.status = Status.Failed;
            item.failureReason = 'priorTokenPending';
            item.errorMessage = failure;
            this.session.remember(item);
          } else {
            // eslint-disable-next-line no-await-in-loop
            const outcome = await this.process(item, credentials);
            if (outcome === 'recheckSequence') {
              item.status = Status.Ready;
              queue.splice(index, 0, item);
            }
          }
          // eslint-disable-next-line no-await-in-loop
          await this.publish(Phase.Executing, item.id);
        }
      }
    } finally {
      controller.abort();
      state.confirmationController = undefined;
      for (const item of queue) {
        if (item.status === Status.Confirming) item.status = Status.Ready;
      }
    }
  }

  private async runSweeps(
    pending: IAsset[],
    credentials: ISignTransactionPrefetchedCredentials,
  ) {
    const { state, execution, api } = this.context;
    const controller = new AbortController();
    state.confirmationController = controller;
    this.sweepSignal = controller.signal;
    const sources = new Set(
      this.session.submitted.filter((row) => !row.isNative).map(sweepSourceKey),
    );
    for (const { token } of this.session.broadcasts.forSources(pending)) {
      if (token.txid) sources.add(sweepSourceKey(token));
    }
    try {
      for (const item of pending) {
        if (
          sources.has(sweepSourceKey(item)) ||
          this.session.priorSweeps(item).length
        )
          item.status = Status.Confirming;
      }
      const waiting = pending.find((item) => item.status === Status.Confirming);
      if (waiting) await this.publish(Phase.Executing, waiting.id);
      if (this.stopped()) return;
      await checkNativeSweeps(
        {
          api,
          session: this.session,
          assets: this.session.nativeAssets(state),
          signal: controller.signal,
          planId: this.planId,
          stage: 'execution',
          reviewedFailures: execution.reviewedFailures,
        },
        pending,
        async (coin, { hold, lastBlock }) => {
          if (this.stopped()) return 'held';
          if (this.session.completed(coin)) coin.status = Status.Succeeded;
          else if (hold) this.retain(coin, hold);
          else {
            // This signer may have submitted another row for the same source
            // after receipt collection started, possibly without a txid.
            const prior = this.session.priorSweeps(coin);
            if (prior.length) {
              this.retain(
                coin,
                prior.some((record) => !record.result)
                  ? 'priorNativeUnresolved'
                  : 'priorNativePending',
              );
            } else await this.process(coin, credentials, lastBlock);
          }
          const next = pending.find((row) => row.status === Status.Confirming);
          await this.publish(Phase.Executing, next?.id ?? coin.id);
          return this.session.retained.has(coin.id) ? 'held' : 'proceed';
        },
      );
    } finally {
      if (controller.signal.aborted && !state.pauseRequested)
        state.cancelRequested = true;
      controller.abort();
      state.confirmationController = undefined;
      for (const item of pending) {
        if (item.status === Status.Confirming) item.status = Status.Ready;
      }
    }
  }

  async run() {
    const { state, execution } = this.context;
    const started = Date.now();
    let paused = false;
    let credentials: ISignTransactionPrefetchedCredentials | undefined;
    try {
      const pending = execution.items.filter(
        (row) =>
          !this.session.completed(row) &&
          (row.status === Status.Ready ||
            (!execution.authorized &&
              execution.retry &&
              row.status === Status.Failed)),
      );
      if (!pending.length) throw new OneKeyLocalError('No pending transfers');
      await this.publish(Phase.Ready);
      if (!this.stopped()) {
        credentials = await this.authorize(pending[0]);
        // None of the original failure records are mutated before authorization.
        if (!this.stopped() && !execution.authorized) {
          for (const item of pending) {
            item.status = Status.Ready;
            item.errorMessage = undefined;
            item.failureReason = undefined;
            item.txid = undefined;
          }
          // A retry or another sweep must acknowledge the remaining assets
          // again. Cancelling authentication keeps the current review editable.
          state.nativeScope = undefined;
          execution.authorized = true;
        }
        if (!this.stopped()) await this.publish(Phase.Executing);
        if (
          execution.includeNativeGasSweep &&
          !execution.signOnly &&
          !this.stopped()
        ) {
          await this.runSweeps(pending, credentials);
        } else if (!this.stopped()) {
          await this.runTransfers(pending, credentials);
        }
      }
      const next = pending.find(
        (item) => item.status === Status.Ready || !execution.authorized,
      );
      if (state.pauseRequested && next && !state.cancelRequested) {
        const result = await this.publish(Phase.Paused, next.id);
        paused = true;
        return result;
      }
      state.pauseRequested = false;
      if (state.cancelRequested) {
        for (const item of pending)
          if (item.status === Status.Ready) item.status = Status.Skipped;
      }
      const final = await this.publish(
        state.cancelRequested ? Phase.Cancelled : Phase.Completed,
      );
      const payload = {
        planId: this.planId,
        signOnly: execution.signOnly,
        phase: final.phase,
        durationMs: Date.now() - started,
        succeededCount: final.succeededCount,
        failedCount: final.failedCount,
        skippedCount: final.skippedCount,
      };
      if (final.failedCount || final.phase !== Phase.Completed)
        defaultLogger.wallet.keylessMigration.executionFinishedWithIssues(
          payload,
        );
      else defaultLogger.wallet.keylessMigration.executionFinished(payload);
      return final;
    } finally {
      if (credentials) {
        credentials.password = '';
        credentials.deviceParams = undefined;
        credentials = undefined;
      }
      if (!paused) state.pauseRequested = false;
      state.isExecuting = false;
    }
  }
}
