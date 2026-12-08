import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import type { IEncodedTx } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { resolveEarnFundingTxOutcome } from '@onekeyhq/kit/src/views/Earn/tasks/earnFundingTxOutcome';
import { createEarnPreActionTracker } from '@onekeyhq/kit/src/views/Earn/tasks/earnPreActionTracker';
import { createLateEarnOrderRecorder } from '@onekeyhq/kit/src/views/Earn/tasks/lateEarnOrderRecorder';
import {
  getTaskAccountAddress,
  isTaskAccountAddress,
  isTaskAccountCurrent,
  normalizeTaskAccountAddress,
} from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { isKnownTranslationKey } from '@onekeyhq/shared/src/locale/translationKeys';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';
import type {
  IEarnFundingReceipt,
  IEarnFundingState,
} from '@onekeyhq/shared/types/earn/funding';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { shouldUseAaveNativeGateway } from '../../../Borrow/components/borrowNativeReserve.utils';
import { resolveBorrowTokenApproveSpenderAddress } from '../../../Borrow/components/borrowReserve.utils';
import {
  attachBorrowOrderId,
  handleBorrowSuccess,
  parseBorrowEncodedTx,
} from '../../../Borrow/hooks/useUniversalBorrowWithdrawRepayHooks';
import { useEarnRiskWarningGate } from '../../../Staking/components/EarnRiskWarningDialog';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { buildBorrowTag } from '../../../Staking/utils/utils';
import { showEarnErrorToast } from '../../components/EarnWaysRow/earnErrorToast';
import {
  abandonEarnFunding,
  completeEarnFunding,
  getEarnFunding,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  settleEarnFunding,
  useEarnFunding,
} from '../EarnRouter/earnFundingRegistry';
import {
  createEarnFundingTxReaders,
  getEarnFundingNonce,
  toEarnFundingOrder,
} from '../EarnRouter/earnFundingTxReaders';

import { holdLoanSend, isLoanSendLive } from './loanLiveSends';
import {
  getLoanRunAfterSupply,
  hasLoanSupplySettled,
  loanFundingGroup,
  loanOperationKey,
  toLoanTxOutcome,
} from './loanRouter.utils';
import { isValidLoanWrappedFundingToken } from './loanWrappedFunding';
import { canSupplyForLoan, readLoanRoutePosition } from './useLoanRouterFacts';

import type {
  ILoanRoute,
  ILoanRouterToken,
  ILoanStep,
  ILoanSupplyOutcome,
  ILoanTxOutcome,
} from './loanRouter.utils';

// One press: the collateral's approval when it needs one, the supply, a wait
// for the supply to land, then the loan (after the delegation an ETH loan
// needs on Aave). Each step is a confirm of the wallet's own. Rejecting the
// supply, or its failing on chain, leaves everything as it was; rejecting
// the loan leaves the collateral supplied, and the form offers the loan
// alone. A plan without a loan ends once its supply has gone out

export type ILoanRunPhase =
  | 'idle'
  // Pressed: the allowance is read before any step shows
  | 'preparing'
  | 'approving'
  | 'supplying'
  | 'landing'
  | 'borrowing'
  // The collateral is in; the loan wasn't sent (rejected, or the supply took
  // longer than the wait)
  | 'borrowReady'
  | 'done';

export type ILoanRunPlan = {
  route: ILoanRoute;
  // The ERC20 backing a native Aave reserve, when supplied without wrapping.
  // The route stays native for position accounting and recovery.
  supplyToken?: ILoanRouterToken;
  networkAccountId: string;
  accountAddress: string;
  collateralAmount: string;
  borrowAmount: string;
  // The market's logo, for the confirm screens
  marketLogoURI?: string;
  fundingSource?: IEarnFundingReceipt;
};

export type ILoanRunDone = {
  plan: ILoanRunPlan;
  // Collateral went in on this press (none when only borrowing)
  supplied: boolean;
};

type ILoanExecutionPlan = ILoanRunPlan & {
  isCurrent: () => boolean;
  isSendCurrent?: () => boolean;
};

type ILoanReservation = NonNullable<ReturnType<typeof reserveEarnFunding>>;

const LOAN_STOPPED = new OneKeyLocalError('Loan operation stopped');
const alwaysVerified = () => true;
function assertLoanSendCurrent(plan: ILoanExecutionPlan) {
  if (plan.isSendCurrent && !plan.isSendCurrent()) throw LOAN_STOPPED;
}
const LOAN_UNKNOWN = new OneKeyLocalError(
  'Loan transaction outcome is unknown',
);

// A step's own transaction: through, turned down before anything was sent,
// or sent and failed on chain
type ILoanStepResult = 'done' | 'rejected' | 'failed';

const LOAN_STEPS = ['approval', 'supply', 'delegation', 'borrow'] as const;
type ILoanStepKey = (typeof LOAN_STEPS)[number];

// The unknown sends a recheck left as they were, with the press they came
// from: what a confirmed Dismiss lets go, and nothing newer in their place
type ILoanDismissible = {
  plan: ILoanExecutionPlan;
  attempts: { key: string; attemptId: string }[];
};

async function readLoanDismissible(plan: ILoanExecutionPlan) {
  const attempts = await Promise.all(
    LOAN_STEPS.map(async (step) => {
      const key = loanOperationKey(plan, step);
      const candidate =
        await backgroundApiProxy.serviceStaking.getEarnFundingAbandonCandidate(
          key,
        );
      // A send another window still has under way is not let go
      if (!candidate || (await isLoanSendLive(key))) return [];
      return [{ key, attemptId: candidate.attemptId }];
    }),
  );
  return attempts.flat();
}

async function reserveLoanStep(
  plan: ILoanExecutionPlan,
  step: 'approval' | 'supply' | 'delegation' | 'borrow',
  options: { positionBefore?: string; source?: IEarnFundingReceipt } = {},
) {
  const key = loanOperationKey(plan, step);
  await refreshEarnFunding(key);
  const amount =
    step === 'borrow' || step === 'delegation'
      ? plan.borrowAmount
      : plan.collateralAmount;
  const group = loanFundingGroup({
    accountId: plan.networkAccountId,
    networkId: plan.route.market.networkId,
    address: plan.accountAddress,
    provider: plan.route.market.provider,
    marketAddress: plan.route.market.marketAddress,
  });
  const reservation = reserveEarnFunding(key, {
    amount,
    positionBefore: options.positionBefore,
    group,
    source: step === 'supply' ? plan.fundingSource : options.source,
  });
  if (!reservation) throw LOAN_UNKNOWN;
  return reservation;
}

// After the supply is final, the market's own figures can lag a moment
const POSITION_SETTLE_ATTEMPTS = 6;
const POSITION_SETTLE_INTERVAL_MS = 2500;

const toIToken = (token: ILoanRouterToken): IToken =>
  ({
    address: token.address,
    decimals: token.decimals,
    symbol: token.symbol,
    name: token.name || token.symbol,
    logoURI: token.logoURI,
    networkId: token.networkId,
    isNative: !token.address,
  }) as IToken;

// The last transaction sent: an approval's own, or the action after it
const getSentTxid = (data: { signedTx?: { txid?: string } }[] | undefined) => {
  for (let index = (data?.length ?? 0) - 1; index >= 0; index -= 1) {
    const txid = data?.[index]?.signedTx?.txid;
    if (txid) {
      return txid;
    }
  }
  return '';
};

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });

async function assertLoanAccount(plan: ILoanExecutionPlan) {
  if (!plan.isCurrent()) {
    throw LOAN_STOPPED;
  }
  const matches = await isTaskAccountCurrent({
    accountId: plan.networkAccountId,
    networkId: plan.route.market.networkId,
    accountAddress: plan.accountAddress,
  });
  if (!matches || !plan.isCurrent()) {
    throw new OneKeyLocalError('Borrow transaction account changed');
  }
}

export function useLoanRouterRun({
  route,
  networkAccountId,
  expectedAccountAddress,
  isOwnerVerified = alwaysVerified,
  onDone,
}: {
  route?: ILoanRoute;
  networkAccountId?: string;
  expectedAccountAddress?: string;
  isOwnerVerified?: () => boolean;
  onDone: (done: ILoanRunDone) => void;
}) {
  const intl = useIntl();
  const [phase, setPhase] = useState<ILoanRunPhase>('idle');
  // Shown as a step of its own once the press finds the collateral needs it
  const [hasApprovalStep, setHasApprovalStep] = useState(false);
  // The press the loan is waiting on, kept to send the loan alone
  const pendingPlanRef = useRef<ILoanExecutionPlan | undefined>(undefined);
  const completedRef = useRef<
    (IEarnFundingReceipt & { hasSource?: true }) | undefined
  >(undefined);
  const startingRef = useRef(false);
  const [isStarting, setIsStarting] = useState(false);
  const closingSupplyRef = useRef<symbol | undefined>(undefined);
  const abortRef = useRef<AbortController | undefined>(undefined);
  // A recheck's own: it may wait on the chain for long after the page left
  const reconcileAbortRef = useRef<AbortController | undefined>(undefined);
  useEffect(
    () => () => {
      abortRef.current?.abort();
      reconcileAbortRef.current?.abort();
    },
    [],
  );
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const isOwnerVerifiedRef = useRef(isOwnerVerified);
  isOwnerVerifiedRef.current = isOwnerVerified;

  const networkId = route?.market.networkId ?? '';
  const expectedOwnerKey = expectedAccountAddress
    ? normalizeTaskAccountAddress(networkId, expectedAccountAddress)
    : undefined;
  const scope = useCommittedEarnScopeGuard(
    JSON.stringify([
      networkAccountId,
      networkId,
      expectedOwnerKey,
      route?.market.provider,
      route?.market.marketAddress,
      route?.collateral.reserveAddress,
      route?.borrow.reserveAddress,
    ]),
  );
  const { result: resolvedOwner } = usePromiseResult(async () => {
    if (!networkAccountId || !networkId) return undefined;
    const address = await getTaskAccountAddress({
      accountId: networkAccountId,
      networkId,
    });
    if (
      expectedAccountAddress &&
      !isTaskAccountAddress(
        { networkId, accountAddress: expectedAccountAddress },
        address,
      )
    )
      return undefined;
    return { accountId: networkAccountId, networkId, address };
  }, [networkAccountId, networkId, expectedAccountAddress]);
  const ownerMatches =
    resolvedOwner?.accountId === networkAccountId &&
    resolvedOwner?.networkId === networkId &&
    (!expectedAccountAddress ||
      isTaskAccountAddress(
        { networkId, accountAddress: expectedAccountAddress },
        resolvedOwner.address,
      ));
  const ownerPlan = useMemo(
    () =>
      route && networkAccountId && ownerMatches && resolvedOwner
        ? {
            route,
            networkAccountId,
            accountAddress: resolvedOwner.address,
            collateralAmount: '',
            borrowAmount: '',
            isCurrent: () => true,
          }
        : undefined,
    [route, networkAccountId, ownerMatches, resolvedOwner],
  );
  const approvalKey = ownerPlan
    ? loanOperationKey(ownerPlan, 'approval')
    : undefined;
  const supplyKey = ownerPlan
    ? loanOperationKey(ownerPlan, 'supply')
    : undefined;
  const delegationKey = ownerPlan
    ? loanOperationKey(ownerPlan, 'delegation')
    : undefined;
  const borrowKey = ownerPlan
    ? loanOperationKey(ownerPlan, 'borrow')
    : undefined;
  const approvalFunding = useEarnFunding(approvalKey);
  const supplyFunding = useEarnFunding(supplyKey);
  const delegationFunding = useEarnFunding(delegationKey);
  const borrowFunding = useEarnFunding(borrowKey);
  const [isRechecking, setIsRechecking] = useState(false);
  const [isClosingSupply, setIsClosingSupply] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [dismissible, setDismissible] = useState<ILoanDismissible>();
  useEffect(() => {
    abortRef.current?.abort();
    reconcileAbortRef.current?.abort();
    closingSupplyRef.current = undefined;
    pendingPlanRef.current = undefined;
    setHasApprovalStep(false);
    setPhase('idle');
    setIsRechecking(false);
    setIsClosingSupply(false);
    setIsDismissing(false);
    setDismissible(undefined);
  }, [
    networkAccountId,
    networkId,
    expectedOwnerKey,
    route?.market.provider,
    route?.market.marketAddress,
    route?.collateral.reserveAddress,
    route?.borrow.reserveAddress,
  ]);
  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId: networkAccountId ?? '',
    networkId,
  });
  const ensureRiskAccepted = useEarnRiskWarningGate();

  // The wallet's confirm: whether it went out; a rejection or a failed send
  // reads as not sent. A lending transaction is tracked as the Borrow
  // page's are
  const confirmSend = useCallback(
    ({
      plan,
      encodedTx,
      approvesInfo,
      stakingInfo,
      orderId,
      reservation,
      source,
      onConfirmationEnd,
    }: {
      plan: ILoanExecutionPlan;
      encodedTx?: IEncodedTx;
      approvesInfo?: IApproveInfo[];
      stakingInfo?: IStakingInfo;
      orderId?: string;
      reservation: ILoanReservation;
      source?: IEarnFundingReceipt;
      // Once no send of this confirm can start or is still out, which can be
      // after the promise settles: the confirm closed while the wallet signs
      onConfirmationEnd?: () => void;
    }) =>
      new Promise<string | undefined>((resolve, reject) => {
        const recordLateOrder = createLateEarnOrderRecorder();
        let isSettled = false;
        let sendObserved = false;
        let confirmationClosed = false;
        let confirmationOutcomeObserved = false;
        const preActions = createEarnPreActionTracker();
        let cancelledDuringPreActions = false;
        let preActionGuardAttempts = 0;
        let firstPreActionGuardFailed = false;
        let preActionGuardPending = false;
        let duplicatePreActionGuard = false;
        let destinationUuid: string | undefined;
        let destinationGuardPending = false;
        let duplicateDestinationGuard = false;
        let claimInFlight: Promise<void> | undefined;
        let releaseInFlight: Promise<void> | undefined;
        const retainUnknown = () => {
          claimInFlight ??= reservation.markUnknown();
          return claimInFlight;
        };
        const releaseBeforeSend = (retrySafeCancel = false) => {
          releaseInFlight ??= (async () => {
            try {
              await claimInFlight;
            } finally {
              if (retrySafeCancel)
                await reservation.release({ retrySafeCancel: true });
              else await reservation.release();
            }
          })();
          return releaseInFlight;
        };
        const recoverableInternal = !accountUtils.isExternalAccount({
          accountId: plan.networkAccountId,
        });
        const settle = (txid?: string) => {
          if (!isSettled) {
            isSettled = true;
            resolve(txid);
          }
        };
        const uncertain = () => {
          if (!isSettled) {
            isSettled = true;
            reject(LOAN_UNKNOWN);
          }
        };
        let hasEnded = false;
        const end = () => {
          if (hasEnded) return;
          hasEnded = true;
          onConfirmationEnd?.();
        };
        const failBeforeSend = (error: unknown) => {
          confirmationClosed = true;
          // The claim stays, but no send of this confirm can start any more
          if (duplicateDestinationGuard) {
            uncertain();
            end();
            return;
          }
          void releaseBeforeSend()
            .then(() => {
              if (!isSettled) {
                isSettled = true;
                reject(error);
              }
            }, uncertain)
            .finally(end);
        };
        void navigationToTxConfirm({
          encodedTx,
          approvesInfo,
          stakingInfo,
          preserveBatchTxIds: recoverableInternal,
          isNavigationCurrent: () =>
            plan.isCurrent() && (plan.isSendCurrent?.() ?? true),
          onBeforePreActions: async () => {
            preActionGuardAttempts += 1;
            if (preActionGuardPending) {
              duplicatePreActionGuard = true;
              throw LOAN_UNKNOWN;
            }
            preActionGuardPending = true;
            try {
              if (
                confirmationClosed ||
                isSettled ||
                confirmationOutcomeObserved ||
                sendObserved
              )
                throw LOAN_STOPPED;
              assertLoanSendCurrent(plan);
              await assertLoanAccount(plan);
              assertLoanSendCurrent(plan);
              if (duplicatePreActionGuard) throw LOAN_UNKNOWN;
              if (duplicateDestinationGuard) throw LOAN_UNKNOWN;
              if (
                confirmationClosed ||
                isSettled ||
                confirmationOutcomeObserved ||
                sendObserved
              )
                throw LOAN_STOPPED;
            } catch (error) {
              if (
                preActionGuardAttempts === 1 &&
                !preActions.mayHaveSideEffects &&
                !sendObserved
              )
                firstPreActionGuardFailed = true;
              throw error;
            } finally {
              preActionGuardPending = false;
            }
            preActions.guardPassed();
          },
          onPreActionsLifecycle: (event) => {
            if (
              preActions.record(event) &&
              cancelledDuringPreActions &&
              !sendObserved &&
              !confirmationOutcomeObserved &&
              !duplicateDestinationGuard &&
              !preActions.mayHaveSideEffects
            )
              void releaseBeforeSend(true).then(
                () => settle(undefined),
                uncertain,
              );
          },
          onBeforeSend: async (params) => {
            if (isSettled || confirmationOutcomeObserved || sendObserved) {
              duplicateDestinationGuard = true;
              throw LOAN_UNKNOWN;
            }
            if (destinationGuardPending) {
              duplicateDestinationGuard = true;
              throw LOAN_UNKNOWN;
            }
            destinationGuardPending = true;
            preActions.beforeSend(params);
            try {
              assertLoanSendCurrent(plan);
              await assertLoanAccount(plan);
              assertLoanSendCurrent(plan);
              if (duplicateDestinationGuard) throw LOAN_UNKNOWN;
              if (confirmationClosed) throw LOAN_STOPPED;
              if (isSettled || confirmationOutcomeObserved || sendObserved) {
                duplicateDestinationGuard = true;
                throw LOAN_UNKNOWN;
              }
              if (recoverableInternal) {
                const tx =
                  params?.unsignedTxs?.length === 1
                    ? params.unsignedTxs[0]
                    : undefined;
                if (
                  (source && (!tx?.uuid?.trim() || tx.approveInfo)) ||
                  params?.unsignedTxs?.some(
                    (item) =>
                      (item.accountId &&
                        item.accountId !== plan.networkAccountId) ||
                      (item.networkId &&
                        item.networkId !== plan.route.market.networkId),
                  )
                )
                  throw LOAN_UNKNOWN;
                if (
                  tx?.uuid &&
                  destinationUuid &&
                  destinationUuid !== tx.uuid
                ) {
                  duplicateDestinationGuard = true;
                  throw LOAN_UNKNOWN;
                }
                if (tx?.uuid?.trim()) {
                  const order = toEarnFundingOrder(
                    orderId ?? stakingInfo?.orderId,
                    stakingInfo,
                  );
                  claimInFlight = reservation.markUnknown(
                    undefined,
                    undefined,
                    {
                      uuid: tx.uuid,
                      accountId: plan.networkAccountId,
                      networkId: plan.route.market.networkId,
                      accountAddress: plan.accountAddress,
                      ...(order ? { order } : {}),
                    },
                  );
                  await claimInFlight;
                  destinationUuid = tx.uuid;
                } else {
                  claimInFlight = reservation.markUnknown();
                  await claimInFlight;
                }
              } else {
                claimInFlight = reservation.markUnknown();
                await claimInFlight;
              }
              assertLoanSendCurrent(plan);
              await assertLoanAccount(plan);
              assertLoanSendCurrent(plan);
              if (
                !confirmationClosed &&
                (isSettled || confirmationOutcomeObserved || sendObserved)
              ) {
                duplicateDestinationGuard = true;
                throw LOAN_UNKNOWN;
              }
              if (confirmationClosed) {
                if (
                  !sendObserved &&
                  !duplicateDestinationGuard &&
                  !preActions.mayHaveSideEffects
                )
                  await releaseBeforeSend();
                throw LOAN_STOPPED;
              }
              sendObserved = true;
            } finally {
              destinationGuardPending = false;
            }
          },
          onSuccess: (data) => {
            confirmationOutcomeObserved = true;
            const txid = getSentTxid(data);
            if (txid) {
              const nonce = getEarnFundingNonce(
                {
                  accountId: plan.networkAccountId,
                  networkId: plan.route.market.networkId,
                },
                data.find((item) => item.signedTx.txid === txid),
              );
              void (
                nonce === undefined
                  ? reservation.markSubmitted(txid)
                  : reservation.markSubmitted(txid, { nonce })
              )
                .then(() => settle(txid), uncertain)
                .finally(end);
            } else {
              void retainUnknown().then(uncertain, uncertain).finally(end);
            }
            if (encodedTx && stakingInfo) {
              void handleBorrowSuccess({
                data,
                orderId,
                networkId: plan.route.market.networkId,
                accountId: plan.networkAccountId,
                expectedAccountAddress: plan.accountAddress,
                stakingInfo,
                canNotify: async () => {
                  try {
                    await assertLoanAccount(plan);
                    return true;
                  } catch {
                    return false;
                  }
                },
              }).catch(() => undefined);
            }
          },
          onLateBroadcastAccepted: async (fact) => {
            if (
              fact.accountId !== plan.networkAccountId ||
              fact.networkId !== plan.route.market.networkId ||
              (recoverableInternal &&
                (!destinationUuid || fact.uuid !== destinationUuid)) ||
              !fact.txid
            ) {
              return;
            }
            confirmationOutcomeObserved = true;
            await reservation.markSubmitted(fact.txid);
            if (stakingInfo) {
              await recordLateOrder({
                fact,
                accountId: plan.networkAccountId,
                networkId: plan.route.market.networkId,
                stakeInfo: stakingInfo,
                orderId,
              });
            }
          },
          onFail: failBeforeSend,
          onConfirmationFail: () => {
            if (
              firstPreActionGuardFailed &&
              preActionGuardAttempts === 1 &&
              !preActions.mayHaveSideEffects &&
              !sendObserved
            ) {
              failBeforeSend(LOAN_STOPPED);
              return;
            }
            confirmationOutcomeObserved = true;
            sendObserved = true;
            void retainUnknown().then(uncertain, uncertain).finally(end);
          },
          onSafePreSendFail: () => {
            confirmationClosed = true;
            if (duplicateDestinationGuard) {
              uncertain();
              end();
              return;
            }
            void releaseBeforeSend()
              .then(() => settle(undefined), uncertain)
              .finally(end);
          },
          onCancel: () => {
            confirmationClosed = true;
            // A send under way still reports how it ended
            if (sendObserved || duplicateDestinationGuard) uncertain();
            else if (preActions.mayHaveSideEffects) {
              cancelledDuringPreActions = preActions.hasRunningAttempt;
              void retainUnknown()
                .then(() => {
                  if (releaseInFlight) return;
                  // The stored claim keeps the form locked until a late safe
                  // outcome releases it, even though this workflow has stopped.
                  if (cancelledDuringPreActions) settle(undefined);
                  else uncertain();
                }, uncertain)
                .finally(end);
            } else
              void releaseBeforeSend()
                .then(() => settle(undefined), uncertain)
                .finally(end);
          },
        })
          .then(() => {
            if (
              (!plan.isCurrent() || !(plan.isSendCurrent?.() ?? true)) &&
              !sendObserved &&
              !preActions.mayHaveSideEffects &&
              !destinationGuardPending
            ) {
              confirmationClosed = true;
              void releaseBeforeSend()
                .then(() => settle(undefined), uncertain)
                .finally(end);
            }
          })
          .catch((error: unknown) => {
            if (sendObserved) uncertain();
            else failBeforeSend(error);
          });
      }),
    [navigationToTxConfirm],
  );
  // The claim a confirm writes is this window's until no send of the confirm
  // can start or is still out: no other window dismisses it while the wallet
  // may still sign it, also after the confirm closed
  const confirm = useCallback(
    async ({
      step,
      ...params
    }: Parameters<typeof confirmSend>[0] & { step: ILoanStepKey }) => {
      const release = await holdLoanSend(loanOperationKey(params.plan, step));
      return confirmSend({ ...params, onConfirmationEnd: release });
    },
    [confirmSend],
  );

  // Without a transaction ID, finality cannot be established.
  const waitForFinal = useCallback(
    async (
      plan: ILoanExecutionPlan,
      txid: string,
      signal: AbortSignal,
    ): Promise<ILoanTxOutcome> => {
      if (!txid) return 'pending';
      const status = await waitForTxFinalStatus({
        accountId: plan.networkAccountId,
        networkId: plan.route.market.networkId,
        expectedAccountAddress: plan.accountAddress,
        txid,
        signal,
      });
      if (signal.aborted) {
        throw LOAN_STOPPED;
      }
      return toLoanTxOutcome(status);
    },
    [],
  );

  const buildStakingInfo = useCallback(
    (plan: ILoanRunPlan, action: 'supply' | 'borrow'): IStakingInfo => {
      const { route: planRoute } = plan;
      const isLoan = action === 'borrow';
      const token = toIToken(
        isLoan ? planRoute.borrow : (plan.supplyToken ?? planRoute.collateral),
      );
      const amount = isLoan ? plan.borrowAmount : plan.collateralAmount;
      return {
        label: isLoan ? EEarnLabels.Borrow : EEarnLabels.Supply,
        protocol: planRoute.marketLabel,
        protocolLogoURI: plan.marketLogoURI,
        ...(isLoan
          ? { receive: { token, amount } }
          : { send: { token, amount } }),
        tags: [
          EEarnLabels.Borrow,
          buildBorrowTag({ provider: planRoute.market.provider, action }),
        ],
      };
    },
    [],
  );

  // The collateral's approval when the allowance doesn't cover the amount;
  // USDT on Ethereum is set to zero first, as the Borrow form does
  const approveCollateral = useCallback(
    async (
      plan: ILoanExecutionPlan,
      signal: AbortSignal,
    ): Promise<ILoanStepResult> => {
      const { route: planRoute } = plan;
      const token = toIToken(plan.supplyToken ?? planRoute.collateral);
      if (
        networkUtils.isSolanaNetworkByNetworkId(planRoute.market.networkId) &&
        planRoute.market.provider.toLowerCase() ===
          EEarnProviderEnum.Kamino.toLowerCase()
      )
        return 'done';
      const spenderAddress = resolveBorrowTokenApproveSpenderAddress({
        providerName: planRoute.market.provider,
        marketAddress: planRoute.market.marketAddress,
        tokenIsNative: token.isNative,
      });
      if (token.isNative) return 'done';
      if (!spenderAddress)
        throw new OneKeyLocalError('Missing approval target');
      await assertLoanAccount(plan);
      const { allowanceParsed } =
        await backgroundApiProxy.serviceStaking.fetchTokenAllowance({
          accountId: plan.networkAccountId,
          networkId: planRoute.market.networkId,
          spenderAddress,
          tokenAddress: token.address,
          expectedAccountAddress: plan.accountAddress,
        });
      await assertLoanAccount(plan);
      const allowance = new BigNumber(allowanceParsed ?? '');
      if (!allowance.isFinite() || allowance.lt(0)) {
        throw new OneKeyLocalError('Unable to verify the token allowance');
      }
      if (allowance.gte(plan.collateralAmount)) {
        return 'done';
      }
      setHasApprovalStep(true);
      setPhase('approving');
      const account = await backgroundApiProxy.serviceAccount.getAccount({
        accountId: plan.networkAccountId,
        networkId: planRoute.market.networkId,
      });
      await assertLoanAccount(plan);
      if (
        !isTaskAccountAddress(
          {
            networkId: planRoute.market.networkId,
            accountAddress: plan.accountAddress,
          },
          account.address,
        )
      ) {
        throw new OneKeyLocalError('Borrow transaction account changed');
      }
      const approveInfo = (amount: string): IApproveInfo => ({
        owner: account.address,
        spender: spenderAddress,
        amount,
        tokenInfo: { ...token, isNative: false },
      });
      const needsReset =
        allowance.gt(0) &&
        earnUtils.isUSDTonETHNetwork({
          networkId: planRoute.market.networkId,
          symbol: token.symbol,
        });
      const amounts = needsReset
        ? ['0', plan.collateralAmount]
        : [plan.collateralAmount];
      for (const amount of amounts) {
        await assertLoanAccount(plan);
        const reservation = await reserveLoanStep(plan, 'approval');
        const txid = await confirm({
          step: 'approval',
          plan,
          reservation,
          approvesInfo: [approveInfo(amount)],
        });
        if (!txid) return 'rejected';
        const outcome = await waitForFinal(plan, txid, signal);
        if (outcome === 'pending') throw LOAN_UNKNOWN;
        await releaseEarnFunding(loanOperationKey(plan, 'approval'), txid);
        if (outcome !== 'landed') return 'failed';
      }
      return 'done';
    },
    [confirm, waitForFinal],
  );

  const sendLoan = useCallback(
    async (
      plan: ILoanExecutionPlan,
      signal: AbortSignal,
      source?: IEarnFundingReceipt,
    ): Promise<ILoanStepResult> => {
      const { route: planRoute } = plan;
      const { market } = planRoute;
      const marketParams = {
        networkId: market.networkId,
        provider: market.provider,
        marketAddress: market.marketAddress,
        reserveAddress: planRoute.borrow.reserveAddress,
        accountId: plan.networkAccountId,
        expectedAccountAddress: plan.accountAddress,
      };
      await assertLoanAccount(plan);
      setPhase('borrowing');
      // An ETH loan on Aave comes through its gateway, which borrows on the
      // account's behalf once allowed to
      const isNativeLoan = shouldUseAaveNativeGateway({
        networkId: market.networkId,
        providerName: market.provider,
        reserveAddress: planRoute.borrow.reserveAddress,
      });
      if (isNativeLoan) {
        const page =
          await backgroundApiProxy.serviceStaking.getBorrowManagePage({
            ...marketParams,
            type: 'borrow',
          });
        if (new BigNumber(page.borrowAllowance ?? 0).lt(plan.borrowAmount)) {
          const resp =
            await backgroundApiProxy.serviceStaking.borrowBuildApproveDelegationTransaction(
              marketParams,
            );
          const encodedTx = parseBorrowEncodedTx(resp.tx);
          const delegation = await reserveLoanStep(plan, 'delegation');
          const txid = await confirm({
            step: 'delegation',
            plan,
            encodedTx,
            reservation: delegation,
          });
          if (!txid) return 'rejected';
          const outcome = await waitForFinal(plan, txid, signal);
          if (outcome === 'pending') throw LOAN_UNKNOWN;
          await releaseEarnFunding(loanOperationKey(plan, 'delegation'), txid);
          if (outcome !== 'landed') return 'failed';
        }
      }
      const reservation = await reserveLoanStep(plan, 'borrow', { source });
      let resp;
      let encodedTx;
      try {
        resp =
          await backgroundApiProxy.serviceStaking.borrowBuildBorrowTransaction({
            ...marketParams,
            amount: plan.borrowAmount,
            ...(isNativeLoan ? { unwrap: true } : {}),
          });
        encodedTx = parseBorrowEncodedTx(resp.tx);
      } catch (error) {
        await reservation.release();
        throw error;
      }
      const stakingInfo = attachBorrowOrderId({
        stakingInfo: buildStakingInfo(plan, 'borrow'),
        orderId: resp.orderId,
      });
      const txid = await confirm({
        step: 'borrow',
        plan,
        encodedTx,
        stakingInfo,
        orderId: resp.orderId,
        reservation,
        source,
      });
      if (!txid) return 'rejected';
      const outcome = await waitForFinal(plan, txid, signal);
      if (outcome === 'pending') throw LOAN_UNKNOWN;
      if (outcome === 'failed') {
        await releaseEarnFunding(loanOperationKey(plan, 'borrow'), txid);
        return 'failed';
      }
      await reservation.markFunded(plan.borrowAmount);
      return 'done';
    },
    [buildStakingInfo, confirm, waitForFinal],
  );

  // The supply out and final, then the market's figures caught up with it
  const supplyCollateral = useCallback(
    async (
      plan: ILoanExecutionPlan,
      signal: AbortSignal,
    ): Promise<ILoanSupplyOutcome> => {
      const { route: planRoute } = plan;
      const { market } = planRoute;
      await assertLoanAccount(plan);
      const existing = await refreshEarnFunding(
        loanOperationKey(plan, 'supply'),
      );
      if (existing?.status === 'funded') {
        throw new OneKeyLocalError(
          'Retained supply requires a borrow-only plan',
        );
      }
      if (existing) return 'pending';
      const before = await readLoanRoutePosition({
        route: planRoute,
        networkAccountId: plan.networkAccountId,
        expectedAccountAddress: plan.accountAddress,
      });
      if (before?.collateralSupplied === undefined) {
        throw new OneKeyLocalError('Unable to verify the collateral position');
      }
      if (new BigNumber(plan.borrowAmount).gt(0)) {
        const canSupply = await canSupplyForLoan({
          route: planRoute,
          accountId: plan.networkAccountId,
          expectedAccountAddress: plan.accountAddress,
          position: before,
          collateralAmount: plan.collateralAmount,
          borrowAmount: plan.borrowAmount,
        });
        if (!canSupply) {
          throw new OneKeyLocalError({
            key: ETranslations.global_not_available,
          });
        }
        await assertLoanAccount(plan);
        assertLoanSendCurrent(plan);
      }
      setPhase('supplying');
      const reservation = await reserveLoanStep(plan, 'supply', {
        positionBefore: before.collateralSupplied,
      });
      let resp;
      let encodedTx;
      try {
        resp =
          await backgroundApiProxy.serviceStaking.borrowBuildSupplyTransaction({
            networkId: market.networkId,
            provider: market.provider,
            marketAddress: market.marketAddress,
            reserveAddress:
              plan.supplyToken?.reserveAddress ??
              planRoute.collateral.reserveAddress,
            accountId: plan.networkAccountId,
            expectedAccountAddress: plan.accountAddress,
            amount: plan.collateralAmount,
          });
        encodedTx = parseBorrowEncodedTx(resp.tx);
      } catch (error) {
        await reservation.release();
        throw error;
      }
      const stakingInfo = attachBorrowOrderId({
        stakingInfo: buildStakingInfo(plan, 'supply'),
        orderId: resp.orderId,
      });
      const txid = await confirm({
        step: 'supply',
        plan,
        encodedTx,
        stakingInfo,
        orderId: resp.orderId,
        reservation,
        source: plan.fundingSource,
      });
      if (!txid) {
        return 'rejected';
      }
      // From here the collateral is on its way: unless it fails on chain,
      // the loan is what's left, never a second supply
      pendingPlanRef.current = plan;
      setPhase('landing');
      const outcome = await waitForFinal(plan, txid, signal);
      if (outcome !== 'landed') {
        if (outcome === 'failed') {
          await releaseEarnFunding(loanOperationKey(plan, 'supply'), txid);
        }
        return outcome;
      }
      let positionSettled = false;
      for (let attempt = 0; attempt < POSITION_SETTLE_ATTEMPTS; attempt += 1) {
        const position = await readLoanRoutePosition({
          route: planRoute,
          networkAccountId: plan.networkAccountId,
          expectedAccountAddress: plan.accountAddress,
        });
        if (
          hasLoanSupplySettled({
            before: before.collateralSupplied,
            amount: plan.collateralAmount,
            current: position?.collateralSupplied,
          })
        ) {
          positionSettled = true;
          break;
        }
        await wait(POSITION_SETTLE_INTERVAL_MS, signal);
        if (signal.aborted) {
          throw LOAN_STOPPED;
        }
      }
      if (!positionSettled) return 'pending';
      await reservation.markFunded(plan.collateralAmount);
      if (
        getEarnFunding(loanOperationKey(plan, 'supply'))?.status !== 'funded'
      ) {
        throw LOAN_UNKNOWN;
      }
      await completeEarnFunding(loanOperationKey(plan, 'supply'), txid, {
        keepDestination: true,
      });
      return 'landed';
    },
    [buildStakingInfo, confirm, waitForFinal],
  );

  const showError = useCallback(
    (error: unknown) => {
      if (
        error === LOAN_STOPPED ||
        errorToastUtils.isUserCancelStyleError(error) ||
        errorToastUtils.wasAutoToastShown(error)
      ) {
        return;
      }
      if (error === LOAN_UNKNOWN) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.earn_pending_transactions_data_out_of_sync,
          }),
        });
        return;
      }
      const oneKeyError = error as IOneKeyError | undefined;
      const failed = intl.formatMessage({ id: ETranslations.global_failed });
      // A server error with its request id goes through the app's error
      // toast, which adds Support and Copy
      if (oneKeyError?.requestId) {
        showEarnErrorToast(error, failed);
        return;
      }
      // The app's error handler shows an autoToast error already
      if (oneKeyError?.autoToast) return;
      // Only an error written for the user names itself: any other message
      // is an internal one, in English
      Toast.error({
        title:
          oneKeyError?.key && isKnownTranslationKey(oneKeyError.key)
            ? intl.formatMessage({ id: oneKeyError.key }, oneKeyError.info)
            : failed,
      });
    },
    [intl],
  );

  // A transaction that went out and failed on chain
  const showTxFailed = useCallback(() => {
    Toast.error({
      title: intl.formatMessage({
        id: ETranslations.swap_review_transaction_failed,
      }),
    });
  }, [intl]);

  const finish = useCallback(
    async (plan: ILoanExecutionPlan, supplied: boolean) => {
      const supplyScope = loanOperationKey(plan, 'supply');
      const borrowScope = loanOperationKey(plan, 'borrow');
      const borrowed = new BigNumber(plan.borrowAmount).gt(0);
      const operationScope = borrowed ? borrowScope : supplyScope;
      const record = await refreshEarnFunding(operationScope);
      if (
        record?.status !== 'funded' ||
        !new BigNumber(record.receivedAmount).eq(
          borrowed ? plan.borrowAmount : plan.collateralAmount,
        )
      )
        throw LOAN_UNKNOWN;
      if (!plan.isCurrent()) return;
      if (!isOwnerVerifiedRef.current()) {
        setPhase('idle');
        return;
      }
      completedRef.current = {
        scope: operationScope,
        txId: record.txId,
        hasSource: record.source ? true : undefined,
      };
      pendingPlanRef.current = undefined;
      setPhase('done');
      onDoneRef.current({ plan, supplied });
    },
    [],
  );

  const restoreBorrow = useCallback(
    async (
      plan: ILoanExecutionPlan,
      borrow: Extract<IEarnFundingState, { status: 'funded' }>,
    ) => {
      const selectedSupplyScope = loanOperationKey(plan, 'supply');
      const supply =
        borrow.source?.scope === selectedSupplyScope
          ? await refreshEarnFunding(selectedSupplyScope)
          : undefined;
      const supplied =
        supply?.status === 'funded' && supply.txId === borrow.source?.txId;
      await finish(
        {
          ...plan,
          collateralAmount: supplied ? supply.receivedAmount : '0',
          borrowAmount: borrow.receivedAmount,
        },
        supplied,
      );
    },
    [finish],
  );

  const acknowledgeDone = useCallback(async () => {
    const completed = completedRef.current;
    if (!completed) return true;
    try {
      if (completed.hasSource) {
        const cleared = await completeEarnFunding(
          completed.scope,
          completed.txId,
        );
        if (!cleared) {
          const current = await refreshEarnFunding(completed.scope);
          if (current?.status === 'funded' && current.txId === completed.txId)
            throw LOAN_UNKNOWN;
        }
      } else {
        await releaseEarnFunding(completed.scope, completed.txId, 'funded');
      }
      if (completedRef.current === completed) completedRef.current = undefined;
      return true;
    } catch (error) {
      showError(error);
      return false;
    }
  }, [showError]);

  useEffect(() => {
    if (
      !ownerPlan ||
      !isOwnerVerified() ||
      phase !== 'idle' ||
      startingRef.current ||
      completedRef.current ||
      borrowFunding?.status !== 'funded'
    )
      return;
    const isScopeCurrent = scope.capture();
    const isCurrent = () => isScopeCurrent() && isOwnerVerifiedRef.current();
    void restoreBorrow({ ...ownerPlan, isCurrent }, borrowFunding).catch(
      (error: unknown) => {
        if (isCurrent()) showError(error);
      },
    );
  }, [
    borrowFunding,
    isOwnerVerified,
    ownerPlan,
    phase,
    restoreBorrow,
    scope,
    showError,
  ]);

  const borrowAlone = useCallback(
    async (plan: ILoanExecutionPlan, supplied: boolean) => {
      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      let retryPlan = plan;
      try {
        const supplyScope = loanOperationKey(plan, 'supply');
        const supply = supplied
          ? await refreshEarnFunding(supplyScope)
          : undefined;
        assertLoanSendCurrent(plan);
        if (supplied && supply?.status !== 'funded') throw LOAN_UNKNOWN;
        if (supply?.status === 'funded' && supply.source) {
          await completeEarnFunding(supplyScope, supply.txId, {
            keepDestination: true,
          });
          assertLoanSendCurrent(plan);
        }
        const source =
          supply?.status === 'funded'
            ? { scope: supplyScope, txId: supply.txId }
            : undefined;
        if (supply?.status === 'funded') {
          retryPlan = { ...plan, collateralAmount: supply.receivedAmount };
        }
        const result = await sendLoan(plan, controller.signal, source);
        if (result === 'done') {
          await finish(retryPlan, supplied);
          return;
        }
        if (!plan.isCurrent()) return;
        pendingPlanRef.current = retryPlan;
        setPhase(supplied ? 'borrowReady' : 'idle');
        if (result === 'failed') showTxFailed();
      } catch (error) {
        if (!plan.isCurrent()) return;
        pendingPlanRef.current = retryPlan;
        const pendingBorrow = getEarnFunding(loanOperationKey(plan, 'borrow'));
        const pendingDelegation = getEarnFunding(
          loanOperationKey(plan, 'delegation'),
        );
        if (error === LOAN_UNKNOWN || pendingBorrow || pendingDelegation) {
          setPhase('landing');
        } else {
          setPhase(supplied ? 'borrowReady' : 'idle');
        }
        // An outcome nothing can tell yet is shown in place, not as an error
        if (error !== LOAN_UNKNOWN) showError(error);
      }
    },
    [finish, sendLoan, showError, showTxFailed],
  );

  const startPlan = useCallback(
    async (plan: ILoanRunPlan, isSendCurrent: () => boolean) => {
      const isCurrent = scope.capture();
      let securedPlan: ILoanExecutionPlan;
      try {
        const canonicalAmount = (value: string, decimals: number) => {
          if (!value) return value;
          if (!/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(value))
            throw new OneKeyLocalError('Invalid loan amount');
          const parsed = new BigNumber(value);
          if (!parsed.isFinite() || (parsed.decimalPlaces() ?? 0) > decimals)
            throw new OneKeyLocalError('Invalid loan amount');
          return parsed.toFixed();
        };
        securedPlan = {
          ...plan,
          collateralAmount: canonicalAmount(
            plan.collateralAmount,
            (plan.supplyToken ?? plan.route.collateral).decimals,
          ),
          borrowAmount: canonicalAmount(
            plan.borrowAmount,
            plan.route.borrow.decimals,
          ),
          isCurrent,
          isSendCurrent,
        };
        assertLoanSendCurrent(securedPlan);
        if (
          securedPlan.supplyToken &&
          (securedPlan.fundingSource ||
            !isValidLoanWrappedFundingToken({
              route: securedPlan.route,
              token: securedPlan.supplyToken,
            }))
        ) {
          throw new OneKeyLocalError('Invalid wrapped supply token');
        }
        await assertLoanAccount(securedPlan);
        assertLoanSendCurrent(securedPlan);
      } catch (error) {
        if (isCurrent()) showError(error);
        return;
      }
      const hasCollateral = new BigNumber(securedPlan.collateralAmount).gt(0);
      const hasLoan = new BigNumber(securedPlan.borrowAmount).gt(0);
      let riskAccepted: boolean;
      try {
        riskAccepted = await ensureRiskAccepted({
          provider: securedPlan.route.market.provider,
          symbol: hasCollateral
            ? securedPlan.route.collateral.symbol
            : securedPlan.route.borrow.symbol,
          networkId: securedPlan.route.market.networkId,
        });
        await assertLoanAccount(securedPlan);
        assertLoanSendCurrent(securedPlan);
      } catch (error) {
        if (isCurrent()) showError(error);
        return;
      }
      if (!riskAccepted) {
        return;
      }
      try {
        const steps = ['approval', 'supply', 'delegation', 'borrow'] as const;
        const states = await Promise.all(
          steps.map((step) =>
            refreshEarnFunding(loanOperationKey(securedPlan, step)),
          ),
        );
        await assertLoanAccount(securedPlan);
        assertLoanSendCurrent(securedPlan);
        if (states[3]?.status === 'funded') {
          await restoreBorrow(securedPlan, states[3]);
          return;
        }
        if (hasCollateral && states[1]?.status === 'funded') {
          throw new OneKeyLocalError(
            'Retained supply requires a borrow-only plan',
          );
        }
        if (states.some((state) => state && state.status !== 'funded')) {
          pendingPlanRef.current = securedPlan;
          setPhase('landing');
          return;
        }
      } catch (error) {
        if (isCurrent()) showError(error);
        return;
      }
      if (!hasCollateral) {
        setHasApprovalStep(false);
        try {
          const priorSupply = await refreshEarnFunding(
            loanOperationKey(securedPlan, 'supply'),
          );
          assertLoanSendCurrent(securedPlan);
          if (priorSupply && priorSupply.status !== 'funded') {
            pendingPlanRef.current = securedPlan;
            setPhase('landing');
            return;
          }
          if (priorSupply?.status === 'funded') {
            await completeEarnFunding(
              loanOperationKey(securedPlan, 'supply'),
              priorSupply.txId,
              { keepDestination: true },
            );
            assertLoanSendCurrent(securedPlan);
          }
          await borrowAlone(securedPlan, priorSupply?.status === 'funded');
        } catch (error) {
          if (isCurrent()) showError(error);
        }
        return;
      }
      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      const { signal } = controller;
      setHasApprovalStep(false);
      pendingPlanRef.current = undefined;
      setPhase('preparing');
      try {
        const existingSupply = await refreshEarnFunding(
          loanOperationKey(securedPlan, 'supply'),
        );
        if (existingSupply && existingSupply.status !== 'funded') {
          throw LOAN_UNKNOWN;
        }
        if (existingSupply?.status === 'funded') {
          throw new OneKeyLocalError(
            'Retained supply requires a borrow-only plan',
          );
        }
        const approval = await approveCollateral(securedPlan, signal);
        if (approval !== 'done') {
          if (isCurrent()) {
            setPhase('idle');
            if (approval === 'failed') showTxFailed();
          }
          return;
        }
        const supply = await supplyCollateral(securedPlan, signal);
        if (!isCurrent()) return;
        const next = getLoanRunAfterSupply({ outcome: supply, hasLoan });
        if (next === 'idle') {
          setPhase('idle');
          return;
        }
        if (next === 'failed') {
          pendingPlanRef.current = undefined;
          setPhase('idle');
          showTxFailed();
          return;
        }
        if (next === 'pending') {
          setPhase('landing');
          return;
        }
        if (next === 'done') {
          await finish(securedPlan, true);
          return;
        }
        if (next === 'borrowReady') {
          setPhase('borrowReady');
          return;
        }
        await borrowAlone(securedPlan, true);
      } catch (error) {
        if (!isCurrent()) return;
        if (error === LOAN_UNKNOWN) {
          pendingPlanRef.current = securedPlan;
          setPhase('landing');
          return;
        }
        // Once the supply was sent, an interrupted observation cannot prove
        // it landed; retain it instead of advancing to borrowing or success.
        const isOut = pendingPlanRef.current === securedPlan;
        setPhase(isOut ? 'landing' : 'idle');
        showError(error);
      }
    },
    [
      approveCollateral,
      borrowAlone,
      ensureRiskAccepted,
      finish,
      restoreBorrow,
      scope,
      showError,
      showTxFailed,
      supplyCollateral,
    ],
  );
  const start = useCallback(
    async (
      plan: ILoanRunPlan,
      isSendCurrent: () => boolean = alwaysVerified,
    ) => {
      if (phase !== 'idle' || startingRef.current || closingSupplyRef.current) {
        return;
      }
      startingRef.current = true;
      // The press runs from here: the checks and the risk dialog before the
      // first step count as running, so the window locks at once
      setIsStarting(true);
      try {
        await startPlan(plan, isSendCurrent);
      } finally {
        startingRef.current = false;
        setIsStarting(false);
      }
    },
    [phase, startPlan],
  );

  const reconcile = useCallback(async () => {
    if (!ownerPlan || reconcileAbortRef.current) return;
    const isCurrent = scope.capture();
    const plan = { ...ownerPlan, isCurrent };
    const controller = new AbortController();
    reconcileAbortRef.current = controller;
    let hasFailedTx = false;
    setIsRechecking(true);
    try {
      await assertLoanAccount(plan);
      const existingBorrow = await refreshEarnFunding(
        loanOperationKey(plan, 'borrow'),
      );
      await assertLoanAccount(plan);
      if (existingBorrow?.status === 'funded') {
        await restoreBorrow(plan, existingBorrow);
        return;
      }
      const reconcileStep = async (
        step: 'approval' | 'supply' | 'delegation' | 'borrow',
      ) => {
        const key = loanOperationKey(plan, step);
        let record = await refreshEarnFunding(key);
        await assertLoanAccount(plan);
        if (record?.status === 'unknown' && record.destinationRecovery) {
          const recovery = record.destinationRecovery;
          if (
            recovery.accountId !== plan.networkAccountId ||
            recovery.networkId !== plan.route.market.networkId ||
            !isTaskAccountAddress(
              {
                accountAddress: plan.accountAddress,
                networkId: recovery.networkId,
              },
              recovery.accountAddress,
            )
          )
            return;
          record = (await recoverEarnFundingDestination(key)) ?? undefined;
          await assertLoanAccount(plan);
        }
        if (record?.status !== 'submitted') return;
        // The hash the chain ran: the record's own, or a speed-up of it
        let ranTxId = record.txId;
        let outcome: ILoanTxOutcome | undefined;
        if (record.replacements?.length || record.nonce !== undefined) {
          // History's speed-ups and cancels share the send's nonce and the
          // chain runs at most one of them: that one decides the record
          // (PR-30, G3.7)
          const resolved = await resolveEarnFundingTxOutcome({
            state: record,
            ...createEarnFundingTxReaders({
              networkId: plan.route.market.networkId,
              address: plan.accountAddress,
            }),
            syncReplacements: () =>
              backgroundApiProxy.serviceStaking.syncEarnFundingReplacements(
                key,
              ),
          });
          await assertLoanAccount(plan);
          if (resolved.type === 'executed') {
            ranTxId = resolved.txId;
            outcome = 'landed';
          } else if (resolved.type !== 'pending') {
            // None of them can move the funds any more
            outcome = 'failed';
          } else {
            // History's status of a replaced hash says nothing of the one
            // that runs
            const latest = await refreshEarnFunding(key);
            if (
              latest?.status !== 'submitted' ||
              latest.txId !== record.txId ||
              latest.replacements?.length
            )
              return;
          }
        }
        outcome ??= await waitForFinal(plan, record.txId, controller.signal);
        await assertLoanAccount(plan);
        if (outcome === 'pending') return;
        if (outcome === 'landed' && step === 'borrow' && record.intentAmount) {
          await settleEarnFunding(key, ranTxId, record.intentAmount);
          const borrow = await refreshEarnFunding(key);
          if (borrow?.status !== 'funded') throw LOAN_UNKNOWN;
          await restoreBorrow(plan, borrow);
          return true;
        }
        if (
          outcome === 'failed' ||
          step === 'approval' ||
          step === 'delegation'
        ) {
          await releaseEarnFunding(key, record.txId);
          // A recheck that finds a sent transaction failed says so, once
          if (outcome === 'failed' && !hasFailedTx && isCurrent()) {
            hasFailedTx = true;
            showTxFailed();
          }
          return;
        }
        if (step !== 'supply') return;
        const position = await readLoanRoutePosition({
          route: plan.route,
          networkAccountId: plan.networkAccountId,
          expectedAccountAddress: plan.accountAddress,
        });
        await assertLoanAccount(plan);
        if (
          hasLoanSupplySettled({
            before: record.positionBefore,
            amount: record.intentAmount,
            current: position?.collateralSupplied,
          }) &&
          record.intentAmount
        ) {
          await settleEarnFunding(key, ranTxId, record.intentAmount);
          await completeEarnFunding(key, ranTxId, {
            keepDestination: true,
          });
        }
      };
      for (const step of LOAN_STEPS) {
        if (await reconcileStep(step)) return;
      }
      // What the recheck could not settle may be dismissed once the user
      // confirms (T5)
      const attempts = await readLoanDismissible(plan);
      if (isCurrent()) {
        setDismissible(attempts.length ? { plan, attempts } : undefined);
        setPhase('idle');
      }
    } catch (error) {
      if (isCurrent()) showError(error);
    } finally {
      if (reconcileAbortRef.current === controller)
        reconcileAbortRef.current = undefined;
      if (isCurrent()) setIsRechecking(false);
    }
  }, [ownerPlan, restoreBorrow, scope, showError, showTxFailed, waitForFinal]);

  // Lets go, once the user confirmed, of the sends the last recheck left as
  // they were: those attempts only, never a newer send in their place
  const dismissingRef = useRef(false);
  const dismiss = useCallback(async () => {
    const target = dismissible;
    if (!target?.plan.isCurrent() || dismissingRef.current) return false;
    const { plan } = target;
    dismissingRef.current = true;
    setIsDismissing(true);
    try {
      await assertLoanAccount(plan);
      // A window that started signing one since the recheck keeps them all
      for (const { key } of target.attempts) {
        if (await isLoanSendLive(key)) return false;
      }
      for (const { key, attemptId } of target.attempts) {
        // Through the registry, so no read already on its way brings the
        // dismissed send back; a record that changed since stays
        const result = await abandonEarnFunding(key, attemptId);
        await refreshEarnFunding(key);
        if (!result.applied) return false;
      }
      if (plan.isCurrent()) {
        pendingPlanRef.current = undefined;
        setPhase('idle');
      }
      return true;
    } catch (error) {
      if (plan.isCurrent()) showError(error);
      return false;
    } finally {
      dismissingRef.current = false;
      if (plan.isCurrent()) {
        setDismissible((current) => (current === target ? undefined : current));
        setIsDismissing(false);
      }
    }
  }, [dismissible, showError]);

  // The loan left over from a press whose supply went in
  const borrowPending = useCallback(
    async (isSendCurrent?: () => boolean) => {
      const plan = pendingPlanRef.current;
      if (!plan || phase !== 'borrowReady' || !isSendCurrent?.()) {
        return;
      }
      await borrowAlone({ ...plan, isSendCurrent }, true);
    },
    [borrowAlone, phase],
  );

  const acknowledgeFundedSupply = useCallback(async () => {
    if (
      !ownerPlan ||
      phase !== 'idle' ||
      startingRef.current ||
      closingSupplyRef.current ||
      supplyFunding?.status !== 'funded' ||
      approvalFunding ||
      delegationFunding ||
      borrowFunding
    )
      return false;
    const token = Symbol('close-funded-supply');
    closingSupplyRef.current = token;
    setIsClosingSupply(true);
    const isCurrent = scope.capture();
    const plan = { ...ownerPlan, isCurrent };
    const key = loanOperationKey(plan, 'supply');
    const txId = supplyFunding.txId;
    try {
      await assertLoanAccount(plan);
      let current = await refreshEarnFunding(key);
      await assertLoanAccount(plan);
      if (current?.status !== 'funded' || current.txId !== txId)
        throw LOAN_UNKNOWN;
      if (current.source) {
        await completeEarnFunding(key, txId, { keepDestination: true });
        await assertLoanAccount(plan);
        current = await refreshEarnFunding(key);
        await assertLoanAccount(plan);
        if (
          current?.status !== 'funded' ||
          current.txId !== txId ||
          current.source
        )
          throw LOAN_UNKNOWN;
      }
      await releaseEarnFunding(key, txId, 'funded');
      await assertLoanAccount(plan);
      if (await refreshEarnFunding(key)) throw LOAN_UNKNOWN;
      await assertLoanAccount(plan);
      return true;
    } catch (error) {
      if (isCurrent()) showError(error);
      return false;
    } finally {
      if (closingSupplyRef.current === token) {
        closingSupplyRef.current = undefined;
        if (isCurrent()) setIsClosingSupply(false);
      }
    }
  }, [
    approvalFunding,
    borrowFunding,
    delegationFunding,
    ownerPlan,
    phase,
    scope,
    showError,
    supplyFunding,
  ]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    pendingPlanRef.current = undefined;
    setHasApprovalStep(false);
    setPhase('idle');
  }, []);

  const canExposeOwner = isOwnerVerified();
  const records = [
    approvalFunding,
    supplyFunding,
    delegationFunding,
    borrowFunding,
  ];
  const isStepActive =
    phase === 'preparing' ||
    phase === 'approving' ||
    phase === 'supplying' ||
    phase === 'borrowing';
  // A send whose outcome is unknown once no step runs any more: unknown is
  // not running (T5). The form stays as it was until a recheck settles it
  // or the user dismisses it
  const isBlocked =
    canExposeOwner &&
    !isStepActive &&
    !isClosingSupply &&
    records.some((item) => item?.status === 'unknown');
  useEffect(() => {
    if (!isBlocked) setDismissible(undefined);
  }, [isBlocked]);
  // Where a send the window found on opening stands: the earliest step not
  // yet in, for the step bar while nothing runs here (K1)
  let pendingStep: ILoanStep | undefined;
  if (approvalFunding && approvalFunding.status !== 'funded') {
    pendingStep = 'approve';
  } else if (supplyFunding && supplyFunding.status !== 'funded') {
    pendingStep = 'supply';
  } else if (delegationFunding || borrowFunding) {
    pendingStep = 'borrow';
  }
  return {
    phase,
    hasApprovalStep,
    fundedSupplyAmount:
      canExposeOwner && supplyFunding?.status === 'funded'
        ? supplyFunding.receivedAmount
        : undefined,
    canReconcile:
      canExposeOwner &&
      ((phase === 'landing' && borrowFunding?.status === 'funded') ||
        [approvalFunding, supplyFunding, delegationFunding, borrowFunding].some(
          (item) =>
            item?.status === 'submitted' ||
            (item?.status === 'unknown' && Boolean(item.destinationRecovery)),
        )),
    isRechecking,
    isClosingSupply,
    isBlocked,
    isDismissing,
    // Only after a recheck left the send unknown, and none of it is live
    canDismiss: isBlocked && Boolean(dismissible),
    dismiss,
    canAcknowledgeSupply: Boolean(
      canExposeOwner &&
      ownerPlan &&
      phase === 'idle' &&
      supplyFunding?.status === 'funded' &&
      !approvalFunding &&
      !delegationFunding &&
      !borrowFunding,
    ),
    acknowledgeFundedSupply,
    acknowledgeDone,
    reconcile,
    pendingPlan:
      canExposeOwner && phase === 'borrowReady'
        ? pendingPlanRef.current
        : undefined,
    pendingStep: canExposeOwner ? pendingStep : undefined,
    isRunning:
      isStarting ||
      isClosingSupply ||
      isStepActive ||
      (phase === 'landing' && !isBlocked) ||
      (canExposeOwner && borrowFunding?.status === 'funded') ||
      records.some(
        (item) =>
          item &&
          item.status !== 'funded' &&
          !(isBlocked && item.status === 'unknown'),
      ),
    start,
    borrowPending,
    reset,
  };
}
