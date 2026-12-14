import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  USD_AI_ARBITRUM_ADDRESSES,
  USD_AI_FUNDING_SWAP_SOURCE,
  getUSDaiSwapTargetTokenAddress,
} from './planner';

import type {
  IUSDaiFundingAdapter,
  IUSDaiFundingRecord,
  IUSDaiFundingStep,
  TUSDaiFundingStepKind,
} from './types';

function cloneRecord(record: IUSDaiFundingRecord): IUSDaiFundingRecord {
  return {
    ...record,
    steps: record.steps.map((step) => ({ ...step })),
  };
}

function updateStep(
  record: IUSDaiFundingRecord,
  kind: TUSDaiFundingStepKind,
  patch: Partial<IUSDaiFundingStep>,
): IUSDaiFundingRecord {
  return {
    ...record,
    updatedAt: Date.now(),
    steps: record.steps.map((step) =>
      step.kind === kind ? { ...step, ...patch } : { ...step },
    ),
  };
}

function getStep(
  record: IUSDaiFundingRecord,
  kind: TUSDaiFundingStepKind,
): IUSDaiFundingStep | undefined {
  return record.steps.find((item) => item.kind === kind);
}

function isStepCompleted(step: IUSDaiFundingStep | undefined): boolean {
  return step?.status === 'confirmed' || step?.status === 'skipped';
}

function assertCurrentAccount(adapter: IUSDaiFundingAdapter): void {
  if (!adapter.isAccountCurrent()) {
    throw new OneKeyLocalError(
      'Active account changed during USD.AI funding flow',
    );
  }
}

function resolveCurrentWorkingAmount({
  record,
  stepKind,
  resumeAmount,
  producedInThisRun,
}: {
  record: IUSDaiFundingRecord;
  stepKind: TUSDaiFundingStepKind;
  resumeAmount?: string;
  producedInThisRun: Set<TUSDaiFundingStepKind>;
}): string {
  const swapStep = getStep(record, 'swap');
  const mintStep = getStep(record, 'mint_usdai');

  if (stepKind === 'swap') {
    return resumeAmount ?? record.initialAmount;
  }
  if (stepKind === 'approve_pyusd' || stepKind === 'mint_usdai') {
    if (!producedInThisRun.has('swap') && resumeAmount) {
      return resumeAmount;
    }
    const amount = swapStep?.receivedAmount ?? resumeAmount;
    if (!amount) {
      throw new OneKeyLocalError(
        'Missing actual received PYUSD amount from prior swap step',
      );
    }
    return amount;
  }
  if (record.route === 'route_c_pyusd_mint') {
    if (!producedInThisRun.has('mint_usdai') && resumeAmount) {
      return resumeAmount;
    }
    const amount = mintStep?.receivedAmount ?? resumeAmount;
    if (!amount) {
      throw new OneKeyLocalError(
        'Missing actual minted USDai amount from prior mint step',
      );
    }
    return amount;
  }
  if (record.route === 'route_b_direct_usdai') {
    if (!producedInThisRun.has('swap') && resumeAmount) {
      return resumeAmount;
    }
    const amount = swapStep?.receivedAmount ?? resumeAmount;
    if (!amount) {
      throw new OneKeyLocalError(
        'Missing actual swapped USDai amount from prior swap step',
      );
    }
    return amount;
  }
  return resumeAmount ?? record.initialAmount;
}

/**
 * Executes or resumes a multi-step USD.AI funding record sequentially.
 * Each onchain step consumes the verified actual received balance of the prior
 * step, skips approvals when allowance is already sufficient, never re-broadcasts
 * a step that already has a pending txId, and persists state before and after
 * every broadcast for crash/exit recovery.
 */
export async function runUSDaiFundingFlow({
  initialRecord,
  adapter,
  resumeAmount,
}: {
  initialRecord: IUSDaiFundingRecord;
  adapter: IUSDaiFundingAdapter;
  resumeAmount?: string;
}): Promise<IUSDaiFundingRecord> {
  let record = cloneRecord(initialRecord);
  const producedInThisRun = new Set<TUSDaiFundingStepKind>();

  const persist = async (next: IUSDaiFundingRecord) => {
    record = next;
    await adapter.onPersist?.(cloneRecord(record));
  };

  const requireBalance = async (tokenAddress: string, amount = '0') => {
    const value = new BigNumber(
      await adapter.readTokenBalance({
        accountId: record.accountId,
        networkId: record.networkId,
        tokenAddress,
      }),
    );
    if (!value.isFinite() || value.lt(amount))
      throw new OneKeyLocalError('Token balance unavailable or insufficient');
  };
  const receiptCredit = async (txId: string, tokenAddress: string) => {
    const credit = new BigNumber(
      (await adapter.readReceiptCredit({ txId, tokenAddress })) ?? '',
    );
    if (!credit.isFinite() || credit.lte(0))
      throw new OneKeyLocalError('Unverified transaction output');
    return credit.toFixed();
  };

  const executeSingleStep = async (
    stepKind: TUSDaiFundingStepKind,
  ): Promise<void> => {
    const latestStep = getStep(record, stepKind);
    if (isStepCompleted(latestStep)) {
      return;
    }

    assertCurrentAccount(adapter);

    try {
      if (stepKind === 'swap') {
        const targetToken = getUSDaiSwapTargetTokenAddress(record.route);
        if (!targetToken) {
          throw new OneKeyLocalError('Swap step is invalid for direct USDai');
        }
        let txId =
          latestStep?.status === 'pending' ? latestStep.txId : undefined;

        if (!txId) {
          const stepAmount = resolveCurrentWorkingAmount({
            record,
            stepKind: 'swap',
            resumeAmount,
            producedInThisRun,
          });
          await requireBalance(targetToken);
          assertCurrentAccount(adapter);
          await persist(
            updateStep(record, 'swap', {
              status: 'signing',
              inputAmount: stepAmount,
              errorMessage: undefined,
            }),
          );
          if (!adapter.executeSwap) {
            throw new OneKeyLocalError(
              'Missing executeSwap handler for USD.AI swap route',
            );
          }
          const sent = await adapter.executeSwap({
            accountId: record.accountId,
            networkId: record.networkId,
            fromTokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdc,
            toTokenAddress: targetToken,
            amount: stepAmount,
            swapSource: USD_AI_FUNDING_SWAP_SOURCE,
          });
          txId = sent.txId;
          await persist(
            updateStep(record, 'swap', { status: 'pending', txId }),
          );
        }

        await adapter.waitForTxConfirmed({
          accountId: record.accountId,
          networkId: record.networkId,
          txId,
        });
        const receivedAmount = await receiptCredit(txId, targetToken);
        producedInThisRun.add('swap');
        await persist(
          updateStep(record, 'swap', {
            status: 'confirmed',
            txId,
            receivedAmount,
            errorMessage: undefined,
          }),
        );
        return;
      }

      if (stepKind === 'approve_pyusd' || stepKind === 'approve_usdai') {
        let txId =
          latestStep?.status === 'pending' ? latestStep.txId : undefined;

        if (!txId) {
          const stepAmount = resolveCurrentWorkingAmount({
            record,
            stepKind,
            resumeAmount,
            producedInThisRun,
          });
          const tokenAddress =
            stepKind === 'approve_pyusd'
              ? USD_AI_ARBITRUM_ADDRESSES.pyusd
              : USD_AI_ARBITRUM_ADDRESSES.usdAi;
          const spenderAddress =
            stepKind === 'approve_pyusd'
              ? USD_AI_ARBITRUM_ADDRESSES.usdAi
              : USD_AI_ARBITRUM_ADDRESSES.sUSDai;
          if (!adapter.readTokenAllowance || !adapter.executeApprove) {
            throw new OneKeyLocalError(
              'Missing approval handlers for USD.AI multi-step route',
            );
          }
          if (record.route !== 'direct_usdai')
            await requireBalance(tokenAddress, stepAmount);
          assertCurrentAccount(adapter);
          await adapter.assertStakeAmount(stepAmount, {
            stakeType: stepKind === 'approve_pyusd' ? 'mint' : 'normal',
            inputTokenAddress: tokenAddress,
          });
          assertCurrentAccount(adapter);
          const allowance = await adapter.readTokenAllowance({
            accountId: record.accountId,
            networkId: record.networkId,
            tokenAddress,
            spenderAddress,
          });
          const allowanceBN = new BigNumber(allowance);
          const requiredBN = new BigNumber(stepAmount);
          if (!allowanceBN.isFinite() || allowanceBN.lt(0)) {
            throw new OneKeyLocalError('Invalid token allowance read');
          }
          if (allowanceBN.gte(requiredBN)) {
            await persist(
              updateStep(record, stepKind, {
                status: 'skipped',
                inputAmount: stepAmount,
                errorMessage: undefined,
              }),
            );
            return;
          }
          assertCurrentAccount(adapter);
          await persist(
            updateStep(record, stepKind, {
              status: 'signing',
              inputAmount: stepAmount,
              errorMessage: undefined,
            }),
          );
          const sent = await adapter.executeApprove({
            accountId: record.accountId,
            networkId: record.networkId,
            tokenAddress,
            spenderAddress,
            amount: stepAmount,
          });
          txId = sent.txId;
          await persist(
            updateStep(record, stepKind, { status: 'pending', txId }),
          );
        }

        await adapter.waitForTxConfirmed({
          accountId: record.accountId,
          networkId: record.networkId,
          txId,
        });
        await persist(
          updateStep(record, stepKind, {
            status: 'confirmed',
            txId,
            errorMessage: undefined,
          }),
        );
        return;
      }

      if (stepKind === 'mint_usdai') {
        let txId =
          latestStep?.status === 'pending' ? latestStep.txId : undefined;

        if (!txId) {
          const stepAmount = resolveCurrentWorkingAmount({
            record,
            stepKind: 'mint_usdai',
            resumeAmount,
            producedInThisRun,
          });
          await requireBalance(USD_AI_ARBITRUM_ADDRESSES.usdAi);
          await requireBalance(USD_AI_ARBITRUM_ADDRESSES.pyusd, stepAmount);
          assertCurrentAccount(adapter);
          await persist(
            updateStep(record, 'mint_usdai', {
              status: 'signing',
              inputAmount: stepAmount,
              errorMessage: undefined,
            }),
          );
          if (!adapter.executeMintUSDai) {
            throw new OneKeyLocalError(
              'Missing executeMintUSDai handler for Route C mint step',
            );
          }
          const sent = await adapter.executeMintUSDai({
            accountId: record.accountId,
            networkId: record.networkId,
            vault: record.vault,
            pyusdAmount: stepAmount,
            inputTokenAddress: USD_AI_ARBITRUM_ADDRESSES.pyusd,
            stakeType: 'mint',
          });
          txId = sent.txId;
          await persist(
            updateStep(record, 'mint_usdai', { status: 'pending', txId }),
          );
        }

        await adapter.waitForTxConfirmed({
          accountId: record.accountId,
          networkId: record.networkId,
          txId,
        });
        const receivedAmount = await receiptCredit(
          txId,
          USD_AI_ARBITRUM_ADDRESSES.usdAi,
        );
        producedInThisRun.add('mint_usdai');
        await persist(
          updateStep(record, 'mint_usdai', {
            status: 'confirmed',
            txId,
            receivedAmount,
            errorMessage: undefined,
          }),
        );
        return;
      }

      let txId = latestStep?.status === 'pending' ? latestStep.txId : undefined;
      let orderId = latestStep?.orderId;

      if (!txId) {
        const stepAmount = resolveCurrentWorkingAmount({
          record,
          stepKind: 'stake',
          resumeAmount,
          producedInThisRun,
        });
        assertCurrentAccount(adapter);
        await persist(
          updateStep(record, 'stake', {
            status: 'signing',
            inputAmount: stepAmount,
            errorMessage: undefined,
          }),
        );
        if (record.route !== 'direct_usdai')
          await requireBalance(USD_AI_ARBITRUM_ADDRESSES.usdAi, stepAmount);
        assertCurrentAccount(adapter);
        if (!adapter.executeStakeUSDai) {
          throw new OneKeyLocalError(
            'Missing executeStakeUSDai handler for USD.AI stake step',
          );
        }
        const sent = await adapter.executeStakeUSDai({
          accountId: record.accountId,
          networkId: record.networkId,
          vault: record.vault,
          usdAiAmount: stepAmount,
          inputTokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
          stakeType: 'normal',
        });
        txId = sent.txId;
        orderId = sent.orderId;
        await persist(
          updateStep(record, 'stake', {
            status: 'pending',
            txId,
            orderId,
          }),
        );
      }

      await adapter.waitForTxConfirmed({
        accountId: record.accountId,
        networkId: record.networkId,
        txId,
      });
      await persist(
        updateStep(record, 'stake', {
          status: 'confirmed',
          txId,
          orderId,
          errorMessage: undefined,
        }),
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const currentStep = getStep(record, stepKind);
      // Preserve pending status when a txId was already broadcast so retries
      // reconcile confirmation instead of broadcasting a duplicate transaction.
      const nextStatus =
        currentStep?.status === 'pending' && currentStep.txId
          ? 'pending'
          : 'failed';
      await persist(
        updateStep(record, stepKind, {
          status: nextStatus,
          errorMessage,
        }),
      );
      throw error;
    }
  };

  for (const step of record.steps) {
    await executeSingleStep(step.kind);
  }

  return record;
}
