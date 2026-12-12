import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { createEarnConfirmationTaskAdapter } from '@onekeyhq/kit/src/views/Earn/tasks/confirmationTaskAdapter';
import type { IEarnTaskScope } from '@onekeyhq/kit/src/views/Earn/tasks/earnTaskPlan';
import type { IEarnWorkflowTaskStep } from '@onekeyhq/kit/src/views/Earn/tasks/earnWorkflowTaskState';
import { createLateEarnOrderObserver } from '@onekeyhq/kit/src/views/Earn/tasks/lateEarnOrderRecorder';
import { createEarnSingleTransactionTaskState } from '@onekeyhq/kit/src/views/Earn/tasks/singleTransactionTaskState';
import type { IEarnSingleTransactionStep } from '@onekeyhq/kit/src/views/Earn/tasks/singleTransactionTaskState';
import { isTaskAccountCurrent } from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import { createEarnTransactionTaskController } from '@onekeyhq/kit/src/views/Earn/tasks/transactionTaskController';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IModalSendParamList } from '@onekeyhq/shared/src/routes';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  attachBorrowOrderId,
  handleBorrowSuccess,
  parseBorrowEncodedTx,
} from './borrowTransactionUtils';

import type { IBorrowSettleResult } from './borrowTransactionUtils';

export type IBorrowConfirmationIdentity<TIntent> = {
  accountId: string;
  networkId: string;
  provider: string;
  accountAddress?: string;
  action:
    | 'supply'
    | 'borrow'
    | 'claim'
    | 'withdraw'
    | 'repay'
    | 'setCollateral';
  intent: TIntent;
};

export type IBorrowConfirmationPrepared = {
  encodedTx: ReturnType<typeof parseBorrowEncodedTx>;
  stakingInfo: IStakingInfo | undefined;
  orderId?: string;
};

export type IBorrowWorkflowTransactionStep = Exclude<
  IEarnWorkflowTaskStep,
  { kind: 'sign' | 'external' | 'wait' }
>;

function getBorrowTxid(data: ISendTxOnSuccessData[]) {
  for (let index = data.length - 1; index >= 0; index -= 1) {
    const tx = data[index];
    const txid = tx?.signedTx?.txid || tx?.decodedTx?.txid;
    if (txid) return txid;
  }
  return undefined;
}

export type IBorrowWorkflowHandoff = {
  register: (
    identity: IBorrowConfirmationIdentity<unknown>,
    confirmation: ReturnType<
      typeof createBorrowConfirmationAdapter<
        unknown,
        IBorrowWorkflowTransactionStep,
        IEarnTaskScope
      >
    >,
  ) => Promise<boolean>;
};

export type IBorrowFundingGuard = {
  beforeSend: (params?: {
    unsignedTxs?: readonly IUnsignedTxPro[];
  }) => Promise<void>;
  onAccepted: (txid: string) => Promise<void>;
  // Nothing was sent: what funds this is free again
  onSafeCancel: () => Promise<void>;
  // A send may be out with no result: its record stays, holding nothing
  onUncertain?: () => Promise<void>;
};

type IBorrowConfirmationTaskParams<TIntent> = {
  identity: IBorrowConfirmationIdentity<TIntent>;
  build: () => Promise<{ tx: string; orderId?: string }>;
  stakingInfo?: IStakingInfo;
  navigationToTxConfirm: ReturnType<
    typeof useSignatureConfirm
  >['navigationToTxConfirm'];
  isCurrent: () => boolean;
  isActionCurrent?: () => boolean;
  verifyActionCurrent?: () => Promise<boolean>;
  onBeforeNavigate?: () => void | Promise<void>;
  ignoreOrderTrackingError?: boolean;
  waitForFinalStatus?: boolean;
  verifyAccountBeforeBuild?: boolean;
  onSettleResult?: (
    result: IBorrowSettleResult,
  ) => boolean | void | Promise<boolean | void>;
  onSuccess?: IModalSendParamList['SendConfirm']['onSuccess'];
  onFail?: IModalSendParamList['SendConfirm']['onFail'];
  onCancel?: IModalSendParamList['SendConfirm']['onCancel'];
  workflowHandoff?: IBorrowWorkflowHandoff;
  fundingGuard?: IBorrowFundingGuard;
};

export function createBorrowConfirmationAdapter<
  TIntent,
  TStep = IEarnSingleTransactionStep<'protocol'>,
  TTaskIdentity = IBorrowConfirmationIdentity<TIntent>,
>({
  identity,
  build,
  stakingInfo,
  navigationToTxConfirm,
  isCurrent,
  isActionCurrent,
  verifyActionCurrent,
  onBeforeNavigate,
  ignoreOrderTrackingError,
  waitForFinalStatus,
  verifyAccountBeforeBuild,
  onSettleResult,
  onSuccess,
  onFail,
  onCancel,
  workflowHandoff,
  fundingGuard,
}: IBorrowConfirmationTaskParams<TIntent>) {
  // The confirmation was closed, or never opened
  let cancelled = false;
  // A send of this confirmation is under way
  let sending = false;
  // A send ended without a result
  let uncertainSend = false;
  let fundingEnded = false;
  // The funding claim of the send that is starting
  let claiming: Promise<void> | undefined;
  let acceptedLateTxid: string | undefined;
  let successTxid: string | undefined;
  let lateRecord: Promise<void> | undefined;
  const pendingFundingFacts = new Map<string, Promise<void>>();
  const reportFundingAccepted = (txid: string) => {
    const id = txid.trim();
    if (!id || !fundingGuard || pendingFundingFacts.has(id)) return;
    const pending = fundingGuard.onAccepted(id).catch(() => {
      pendingFundingFacts.delete(id);
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'borrow',
        step: 'recordAcceptedFunding',
      });
    });
    pendingFundingFacts.set(id, pending);
  };
  // The confirmation is over with no accepted send
  const endFunding = () => {
    if (!fundingGuard || fundingEnded || pendingFundingFacts.size > 0) return;
    fundingEnded = true;
    void (async () => {
      // A claim under way is stored before it is freed
      await claiming?.catch(() => undefined);
      if (sending || uncertainSend) await fundingGuard.onUncertain?.();
      else await fundingGuard.onSafeCancel();
    })().catch(() => {
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'borrow',
        step: 'releaseUnsubmittedFunding',
      });
    });
  };
  // The form this confirmation belongs to has moved on
  const isStale = () =>
    !isCurrent() || Boolean(isActionCurrent && !isActionCurrent());
  const isOwnerCurrent = async () => {
    if (!isCurrent() || (isActionCurrent && !isActionCurrent())) return false;
    if (verifyActionCurrent && !(await verifyActionCurrent())) return false;
    if (!isCurrent() || (isActionCurrent && !isActionCurrent())) return false;
    if (identity.accountAddress) {
      try {
        if (
          !(await isTaskAccountCurrent({
            accountId: identity.accountId,
            networkId: identity.networkId,
            accountAddress: identity.accountAddress,
          }))
        )
          return false;
      } catch {
        return false;
      }
    }
    return isCurrent() && (isActionCurrent?.() ?? true);
  };
  const verifyAccount = async () => {
    if (!isCurrent() || (isActionCurrent && !isActionCurrent())) {
      throw new OneKeyLocalError('Borrow transaction confirmation expired');
    }
    if (verifyActionCurrent && !(await verifyActionCurrent())) {
      throw new OneKeyLocalError('Borrow transaction confirmation expired');
    }
    if (!isCurrent() || (isActionCurrent && !isActionCurrent())) {
      throw new OneKeyLocalError('Borrow transaction confirmation expired');
    }
    if (
      identity.accountAddress &&
      !(await isTaskAccountCurrent({
        accountId: identity.accountId,
        networkId: identity.networkId,
        accountAddress: identity.accountAddress,
      }))
    ) {
      throw new OneKeyLocalError('Borrow transaction confirmation expired');
    }
    if (!isCurrent() || (isActionCurrent && !isActionCurrent())) {
      throw new OneKeyLocalError('Borrow transaction confirmation expired');
    }
  };
  const observeLateOrder = createLateEarnOrderObserver({
    accountId: identity.accountId,
    networkId: identity.networkId,
    onError: (error) => {
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'borrow',
          step: 'recordLateOrder',
          networkId: identity.networkId,
        },
        error,
      );
    },
  });
  const confirmation = createEarnConfirmationTaskAdapter<
    TTaskIdentity,
    TStep,
    IBorrowConfirmationPrepared,
    ISendTxOnSuccessData[],
    Error
  >({
    prepare: async () => {
      if (
        (identity.accountAddress && verifyAccountBeforeBuild) ||
        isActionCurrent ||
        verifyActionCurrent
      )
        await verifyAccount();
      const result = await build();
      if (isActionCurrent && !isActionCurrent())
        throw new OneKeyLocalError('Borrow transaction confirmation expired');
      if (isCurrent() && identity.accountAddress) await verifyAccount();
      if (isCurrent() && onBeforeNavigate) {
        await onBeforeNavigate();
        if (isCurrent() && identity.accountAddress) await verifyAccount();
      }
      return {
        encodedTx: parseBorrowEncodedTx(result.tx),
        stakingInfo: attachBorrowOrderId({
          stakingInfo,
          orderId: result.orderId,
        }),
        orderId: result.orderId,
      };
    },
    navigate: async (prepared, callbacks) =>
      navigationToTxConfirm({
        encodedTx: prepared.encodedTx,
        stakingInfo: prepared.stakingInfo,
        ...(fundingGuard ? { preserveBatchTxIds: true } : {}),
        onSuccess: (data) => {
          const txid = getBorrowTxid(data);
          if (txid) reportFundingAccepted(txid);
          return callbacks.onSuccess(data);
        },
        onLateBroadcastAccepted: async (fact) => {
          if (workflowHandoff && successTxid === fact.txid) return;
          const recording = observeLateOrder({
            fact,
            stakeInfo: prepared.stakingInfo,
            orderId: prepared.orderId,
            onAccepted: (txid) => {
              const accepted = callbacks.onLateBroadcastAccepted(txid);
              if (accepted) {
                acceptedLateTxid = txid;
                reportFundingAccepted(txid);
              }
              return accepted;
            },
          });
          lateRecord = recording;
          await recording;
        },
        onFail: onFail
          ? (error) => {
              cancelled = true;
              endFunding();
              callbacks.onFail(error);
            }
          : undefined,
        // As any send's, a failed attempt leaves the page open for another;
        // closing the page ends the step
        onConfirmationFail: (error) => {
          if (sending) {
            sending = false;
            uncertainSend = true;
          }
          callbacks.onSendFailed(error);
        },
        onSafePreSendFail: (error) => {
          sending = false;
          callbacks.onSendFailed(error);
        },
        onCancel: callbacks.onCancel,
        onBeforeSend: async (sendParams) => {
          if (cancelled || isStale()) throw callbacks.close();
          try {
            await verifyAccount();
            // A page closed meanwhile claims nothing more
            if (fundingGuard && !cancelled) {
              claiming = fundingGuard.beforeSend(sendParams);
              await claiming;
            }
            await verifyAccount();
          } catch (error) {
            throw cancelled || isStale() ? callbacks.close() : error;
          }
          callbacks.onSendObserved();
          sending = true;
        },
        isNavigationCurrent: isCurrent,
      }),
    onSuccess: async (data, prepared) => {
      if (workflowHandoff) {
        successTxid = getBorrowTxid(data);
        if (lateRecord) await lateRecord;
        if (successTxid && successTxid === acceptedLateTxid) return;
        const ownerCurrent = await isOwnerCurrent();
        if (cancelled || !ownerCurrent) {
          if (prepared.orderId && successTxid) {
            await backgroundApiProxy.serviceStaking.addEarnOrder(
              {
                orderId: prepared.orderId,
                networkId: identity.networkId,
                txId: successTxid,
                status: data[data.length - 1]?.decodedTx.status,
                stakingLabel: prepared.stakingInfo?.label,
                stakingProtocol: prepared.stakingInfo?.protocol,
                stakingTags: prepared.stakingInfo?.tags,
              },
              { remoteSync: 'once', preserveExistingTx: true },
            );
          }
          return;
        }
      }
      return handleBorrowSuccess({
        data,
        orderId: prepared.orderId,
        networkId: identity.networkId,
        accountId: identity.accountId,
        expectedAccountAddress: identity.accountAddress,
        stakingInfo: prepared.stakingInfo,
        ignoreOrderTrackingError,
        waitForFinalStatus,
        onSettleResult,
        onSuccess,
        canNotify:
          workflowHandoff || isActionCurrent || verifyActionCurrent
            ? isOwnerCurrent
            : undefined,
      });
    },
    onFail: onFail ? (error) => onFail(error) : undefined,
    onCancel: () => {
      cancelled = true;
      endFunding();
      onCancel?.();
    },
    onObserverError: (error) => {
      defaultLogger.staking.page.workflowDiagnostic(
        { flow: 'borrow', step: 'updateTask', networkId: identity.networkId },
        error,
      );
    },
    getTxid: getBorrowTxid,
  });
  return confirmation;
}

export async function runBorrowConfirmationTask<TIntent>(
  params: IBorrowConfirmationTaskParams<TIntent>,
): Promise<boolean> {
  const { identity, isCurrent } = params;
  if (params.workflowHandoff) {
    const confirmation = createBorrowConfirmationAdapter<
      TIntent,
      IBorrowWorkflowTransactionStep,
      IEarnTaskScope
    >(params);
    return params.workflowHandoff.register(identity, confirmation);
  }
  const confirmation = createBorrowConfirmationAdapter(params);
  const taskState = createEarnSingleTransactionTaskState({
    taskId: generateUUID(),
    identity,
    step: { id: identity.action, kind: 'protocol' as const },
    lateSubmitted: 'confirming',
  });
  const controller = createEarnTransactionTaskController({
    state: taskState,
    adapter: confirmation.adapter,
    normalizePreparation: (preparation) => preparation,
    shouldHandoffOnSubmit: () => true,
    isCurrent,
    onChange: () => undefined,
    expiredMessage: 'Borrow transaction confirmation expired',
  });
  return (
    (await confirmation.start(controller.run)) === 'finished' && isCurrent()
  );
}
