import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import type { IEncodedTx } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { getEarnPlainText } from '@onekeyhq/kit/src/components/EarnAlertContent';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { resolveEarnFundingTxOutcome } from '@onekeyhq/kit/src/views/Earn/tasks/earnFundingTxOutcome';
import { createLateEarnOrderRecorder } from '@onekeyhq/kit/src/views/Earn/tasks/lateEarnOrderRecorder';
import {
  getTaskAccountAddress,
  isTaskAccountAddress,
  isTaskAccountCurrent,
  normalizeTaskAccountAddress,
} from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { isKnownTranslationKey } from '@onekeyhq/shared/src/locale/translationKeys';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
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

import { MORPHO_MARKET_PROVIDER } from '../../../Borrow/borrowMarketDisplayName';
import {
  isAaveBorrowProvider,
  shouldUseAaveNativeGateway,
} from '../../../Borrow/components/borrowNativeReserve.utils';
import { resolveBorrowTokenApproveSpenderAddress } from '../../../Borrow/components/borrowReserve.utils';
import {
  attachBorrowOrderId,
  handleBorrowSuccess,
  parseBorrowEncodedTx,
} from '../../../Borrow/hooks/useUniversalBorrowWithdrawRepayHooks';
import { useEarnRiskWarningGate } from '../../../Staking/components/EarnRiskWarningDialog';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import {
  buildBorrowTag,
  readEarnCheckAmountResponse,
} from '../../../Staking/utils/utils';
import { showEarnErrorToast } from '../../components/EarnWaysRow/earnErrorToast';
import {
  EarnFundingUnavailableError,
  completeEarnFunding,
  getEarnFunding,
  isEarnFundingActive,
  isEarnFundingHeld,
  readHeldEarnFunding,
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

import {
  getLoanRunAfterSupply,
  hasLoanSupplySettled,
  loanOperationKey,
  loanOperationKeys,
  toLoanTxOutcome,
} from './loanRouter.utils';
import { isValidLoanWrappedFundingToken } from './loanWrappedFunding';
import {
  canSupplyForLoan,
  createLoanReads,
  readLoanRoutePosition,
} from './useLoanRouterFacts';

import type {
  ILoanRoute,
  ILoanRouterToken,
  ILoanStep,
  ILoanSupplyOutcome,
  ILoanTxOutcome,
} from './loanRouter.utils';

// One press: the collateral's approval when it needs one, the supply, a wait
// for the supply to land, then the loan (after the delegation an ETH loan on
// Aave or a loan on Morpho needs). Each step is a confirm of the wallet's
// own. Rejecting the supply, or its failing on chain, leaves everything as it
// was; rejecting the loan leaves the collateral supplied, and the form offers
// the loan alone. A plan without a loan ends once its supply has gone out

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

function useCollateralFunding(
  owner: ILoanRunPlan | undefined,
  step: 'approval' | 'supply',
) {
  const [key, legacyKey] = owner ? loanOperationKeys(owner, step) : [];
  const current = useEarnFunding(key);
  const legacy = useEarnFunding(legacyKey);
  // A pending send blocks another supply even if the other scope is funded.
  if (
    legacy &&
    (!current || (current.status === 'funded' && legacy.status !== 'funded'))
  ) {
    return [legacyKey, legacy] as const;
  }
  return [key, current] as const;
}

async function readLoanStep(
  plan: ILoanRunPlan,
  step: (typeof LOAN_STEPS)[number],
  read = readHeldEarnFunding,
) {
  const [key, legacyKey] = loanOperationKeys(plan, step);
  const [current, legacy] = await Promise.all([
    read(key),
    legacyKey ? read(legacyKey) : undefined,
  ]);
  // Two distinct receipts cannot be attributed to one new borrow.
  if (current && legacy) throw LOAN_UNKNOWN;
  return legacyKey && legacy
    ? { key: legacyKey, record: legacy }
    : { key, record: current, legacyKey };
}

async function reserveLoanStep(
  plan: ILoanExecutionPlan,
  step: 'approval' | 'supply' | 'delegation' | 'borrow',
  options: { positionBefore?: string; source?: IEarnFundingReceipt } = {},
) {
  const { key, record, legacyKey } = await readLoanStep(plan, step);
  // No collateral send started here. Let the existing receipt drive the UI.
  const occupied =
    step === 'supply' || step === 'approval' ? LOAN_STOPPED : LOAN_UNKNOWN;
  if (record) throw occupied;
  const amount =
    step === 'borrow' || step === 'delegation'
      ? plan.borrowAmount
      : plan.collateralAmount;
  const reservation = reserveEarnFunding(key, {
    amount,
    ...(legacyKey ? { conflictScopes: [legacyKey] } : {}),
    positionBefore: options.positionBefore,
    source: step === 'supply' ? plan.fundingSource : options.source,
  });
  if (!reservation) throw occupied;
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

// Some loans are taken on the account's behalf, by a contract allowed to: ETH
// on Aave by its gateway, any loan on Morpho by its router. The transaction
// that allows it, or nothing when none is needed. Aave's loan is checked
// before its contract is allowed to take it
async function buildLoanDelegation({
  plan,
  marketParams,
  isNativeLoan,
  checkLoanAmount,
}: {
  plan: ILoanExecutionPlan;
  marketParams: Parameters<
    typeof backgroundApiProxy.serviceStaking.borrowBuildApproveDelegationTransaction
  >[0];
  isNativeLoan: boolean;
  checkLoanAmount: () => Promise<boolean>;
}) {
  const { serviceStaking } = backgroundApiProxy;
  if (isNativeLoan) {
    const page = await serviceStaking.getBorrowManagePage({
      ...marketParams,
      type: 'borrow',
    });
    if (new BigNumber(page.borrowAllowance ?? 0).gte(plan.borrowAmount)) {
      return undefined;
    }
    if (!(await checkLoanAmount())) return 'rejected' as const;
    return serviceStaking.borrowBuildApproveDelegationTransaction(marketParams);
  }
  if (marketParams.provider === MORPHO_MARKET_PROVIDER) {
    if (!(await checkLoanAmount())) return 'rejected' as const;
    return serviceStaking.borrowBuildMorphoAuthorizationTransaction({
      ...marketParams,
      action: 'borrow',
      amount: plan.borrowAmount,
    });
  }
  return undefined;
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
  const [approvalKey, approvalFunding] = useCollateralFunding(
    ownerPlan,
    'approval',
  );
  const [supplyKey, supplyFunding] = useCollateralFunding(ownerPlan, 'supply');
  const delegationKey = ownerPlan
    ? loanOperationKey(ownerPlan, 'delegation')
    : undefined;
  const borrowKey = ownerPlan
    ? loanOperationKey(ownerPlan, 'borrow')
    : undefined;
  const delegationFunding = useEarnFunding(delegationKey);
  const borrowFunding = useEarnFunding(borrowKey);
  // Recovery can still look up a send after its local confirmation ends.
  const staleClaims = [
    [approvalKey, approvalFunding] as const,
    [supplyKey, supplyFunding] as const,
    [delegationKey, delegationFunding] as const,
    [borrowKey, borrowFunding] as const,
  ]
    .map(([key, saved]) =>
      key && !isEarnFundingActive(key) && saved?.status === 'unknown'
        ? [key, saved.destinationRecovery?.uuid]
        : undefined,
    )
    .filter((item): item is [string, string] => Boolean(item?.[1]));
  const staleClaimsKey = JSON.stringify(staleClaims);
  useEffect(() => {
    for (const [key] of JSON.parse(staleClaimsKey) as [string, string][]) {
      void recoverEarnFundingDestination(key).catch(() => undefined);
    }
  }, [staleClaimsKey]);
  const [isRechecking, setIsRechecking] = useState(false);
  const [isClosingSupply, setIsClosingSupply] = useState(false);
  useEffect(() => {
    abortRef.current?.abort();
    reconcileAbortRef.current?.abort();
    closingSupplyRef.current = undefined;
    pendingPlanRef.current = undefined;
    setHasApprovalStep(false);
    setPhase('idle');
    setIsRechecking(false);
    setIsClosingSupply(false);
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
  const confirm = useCallback(
    ({
      plan,
      encodedTx,
      approvesInfo,
      stakingInfo,
      orderId,
      reservation,
      source,
    }: {
      plan: ILoanExecutionPlan;
      encodedTx?: IEncodedTx;
      approvesInfo?: IApproveInfo[];
      stakingInfo?: IStakingInfo;
      orderId?: string;
      reservation: ILoanReservation;
      source?: IEarnFundingReceipt;
    }) =>
      // A failed attempt leaves the confirmation open, as any send's does:
      // the user tries again there or closes it, and only then does this
      // settle. The hash of what went out, or nothing when nothing did
      new Promise<string | undefined>((resolve, reject) => {
        const recordLateOrder = createLateEarnOrderRecorder();
        let isSettled = false;
        // A send of this confirmation is under way
        let sendObserved = false;
        // A send ended without a result
        let uncertain = false;
        let accepted = false;
        let destinationUuid: string | undefined;
        let claimInFlight: Promise<void> | undefined;
        let ending: Promise<void> | undefined;
        const recoverableInternal = !accountUtils.isExternalAccount({
          accountId: plan.networkAccountId,
        });
        const settle = (txid?: string) => {
          if (!isSettled) {
            isSettled = true;
            resolve(txid);
          }
        };
        const fail = (error: unknown) => {
          if (!isSettled) {
            isSettled = true;
            reject(error);
          }
        };
        // Nothing was sent: the claim goes. A send that may be out leaves the
        // stored claim with its uuid for later recovery
        const close = (error?: unknown) => {
          if (accepted) return;
          if (sendObserved) uncertain = true;
          ending ??= (async () => {
            let claimed = Boolean(claimInFlight);
            try {
              await claimInFlight;
            } catch {
              claimed = false;
            }
            if (uncertain && claimed) reservation.abandon();
            else await reservation.release();
          })();
          void ending.then(
            () => (error === undefined ? settle(undefined) : fail(error)),
            fail,
          );
        };
        // This confirmation can no longer send (the account or the form
        // moved on, or its claim was turned down): it closes with the reason
        const closeWith = (error?: unknown) =>
          new BeforeSendAbortError('Loan operation stopped', () => {
            close(error);
            return true;
          });
        const assertSendable = async () => {
          try {
            if (isSettled || ending) throw LOAN_STOPPED;
            assertLoanSendCurrent(plan);
            await assertLoanAccount(plan);
            assertLoanSendCurrent(plan);
            // Closed while the account was read
            if (isSettled || ending) throw LOAN_STOPPED;
          } catch {
            throw closeWith();
          }
        };
        void navigationToTxConfirm({
          encodedTx,
          approvesInfo,
          stakingInfo,
          preserveBatchTxIds: recoverableInternal,
          isNavigationCurrent: () =>
            plan.isCurrent() && (plan.isSendCurrent?.() ?? true),
          onBeforePreActions: assertSendable,
          onBeforeSend: async (params) => {
            await assertSendable();
            const txs = params?.unsignedTxs ?? [];
            const tx = txs.length === 1 ? txs[0] : undefined;
            const uuid = recoverableInternal ? tx?.uuid?.trim() : undefined;
            if (
              (recoverableInternal && source && (!uuid || tx?.approveInfo)) ||
              txs.some(
                (item) =>
                  (item.accountId &&
                    item.accountId !== plan.networkAccountId) ||
                  (item.networkId &&
                    item.networkId !== plan.route.market.networkId),
              )
            )
              throw closeWith(LOAN_STOPPED);
            if (!claimInFlight) {
              const order = uuid
                ? toEarnFundingOrder(
                    orderId ?? stakingInfo?.orderId,
                    stakingInfo,
                  )
                : undefined;
              destinationUuid = uuid;
              claimInFlight = reservation.markUnknown(
                undefined,
                undefined,
                uuid
                  ? {
                      uuid,
                      accountId: plan.networkAccountId,
                      networkId: plan.route.market.networkId,
                      accountAddress: plan.accountAddress,
                      ...(order ? { order } : {}),
                    }
                  : undefined,
              );
            }
            try {
              await claimInFlight;
            } catch (error) {
              if (
                error instanceof EarnFundingUnavailableError &&
                (approvesInfo || stakingInfo?.label === EEarnLabels.Supply)
              ) {
                // The store refused our claim before signing. A competing
                // send may already have settled or been safely cancelled.
                const keys = loanOperationKeys(
                  plan,
                  approvesInfo ? 'approval' : 'supply',
                );
                try {
                  await Promise.all(keys.map((key) => refreshEarnFunding(key)));
                } catch (readError) {
                  throw closeWith(readError);
                }
                throw closeWith();
              }
              throw closeWith(LOAN_UNKNOWN);
            }
            await assertSendable();
            sendObserved = true;
          },
          onSuccess: (data) => {
            const txid = getSentTxid(data);
            if (txid) {
              accepted = true;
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
              ).then(() => settle(txid), fail);
            } else {
              // Sent with no hash to follow
              uncertain = true;
              close();
            }
            if (encodedTx && stakingInfo) {
              void handleBorrowSuccess({
                data,
                orderId,
                networkId: plan.route.market.networkId,
                accountId: plan.networkAccountId,
                expectedAccountAddress: plan.accountAddress,
                stakingInfo,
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
            accepted = true;
            try {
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
              settle(fact.txid);
            } catch (error) {
              fail(error);
              throw error;
            }
          },
          // The confirmation never opened
          onFail: (error) => close(error),
          onConfirmationFail: () => {
            if (accepted || !sendObserved) return;
            sendObserved = false;
            uncertain = true;
          },
          onSafePreSendFail: () => {
            if (!accepted) sendObserved = false;
          },
          onCancel: () => close(),
        })
          .then(() => {
            if (
              (!plan.isCurrent() || !(plan.isSendCurrent?.() ?? true)) &&
              !sendObserved
            )
              close();
          })
          .catch((error: unknown) => close(error));
      }),
    [navigationToTxConfirm],
  );
  // How the send came out, as History and its own receipt report it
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
      const outcome = toLoanTxOutcome(status);
      const sendNetworkId = plan.route.market.networkId;
      if (
        outcome === 'failed' &&
        networkUtils.isEvmNetwork({ networkId: sendNetworkId })
      ) {
        const read = await createEarnFundingTxReaders({
          networkId: sendNetworkId,
          address: plan.accountAddress,
        })
          .readTx(txid)
          .catch((error: unknown) => {
            defaultLogger.staking.page.workflowDiagnostic(
              {
                flow: 'funding',
                step: 'waitLoanTxOutcome',
                reason: 'readFailedRevertCheckFailed',
                networkId: sendNetworkId,
              },
              error,
            );
            return 'unreadable' as const;
          });
        if (signal.aborted) throw LOAN_STOPPED;
        if (read !== 'reverted') return 'pending';
      }
      return outcome;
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
      if (token.isNative) return 'done';
      const spenderAddress =
        resolveBorrowTokenApproveSpenderAddress({
          providerName: planRoute.market.provider,
          marketAddress: planRoute.market.marketAddress,
          tokenIsNative: token.isNative,
        }) ||
        // Aave's market takes the token itself, Morpho's router does there
        (
          await backgroundApiProxy.serviceStaking.getBorrowManagePage({
            networkId: planRoute.market.networkId,
            provider: planRoute.market.provider,
            marketAddress: planRoute.market.marketAddress,
            reserveAddress: planRoute.collateral.reserveAddress,
            accountId: plan.networkAccountId,
            expectedAccountAddress: plan.accountAddress,
            type: 'supply',
          })
        ).approveTarget;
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
      // The preview includes the proposed collateral. Once the supply lands,
      // only a fresh check of the exact loan can authorize the next step.
      const checkLoanAmount = async () => {
        if (signal.aborted || !plan.isCurrent()) throw LOAN_STOPPED;
        assertLoanSendCurrent(plan);
        const response =
          await backgroundApiProxy.serviceStaking.getBorrowCheckAmount({
            ...marketParams,
            action: 'borrow',
            amount: plan.borrowAmount,
          });
        await assertLoanAccount(plan);
        if (signal.aborted) throw LOAN_STOPPED;
        assertLoanSendCurrent(plan);
        const verdict = readEarnCheckAmountResponse(response);
        if (verdict.passed && response.data?.result === true) return true;

        if (!verdict.passed || response.data?.result !== false) {
          throw new OneKeyLocalError({
            key: ETranslations.global_an_error_occurred,
          });
        }
        const reason = verdict.alerts
          .flatMap((alert) => [alert?.description, alert?.text, alert?.title])
          .find((item) => typeof item?.text === 'string' && item.text.trim());
        Toast.error({
          title:
            getEarnPlainText(reason)?.trim() ||
            intl.formatMessage({
              id: ETranslations.defi_action_invalid_amount__msg,
            }),
        });
        return false;
      };
      const isNativeLoan = shouldUseAaveNativeGateway({
        networkId: market.networkId,
        providerName: market.provider,
        reserveAddress: planRoute.borrow.reserveAddress,
      });
      const allow = await buildLoanDelegation({
        plan,
        marketParams,
        isNativeLoan,
        checkLoanAmount,
      });
      if (allow === 'rejected') return allow;
      if (allow) {
        const allowTx = parseBorrowEncodedTx(allow.tx);
        const delegation = await reserveLoanStep(plan, 'delegation');
        const txid = await confirm({
          plan,
          encodedTx: allowTx,
          reservation: delegation,
        });
        if (!txid) return 'rejected';
        const outcome = await waitForFinal(plan, txid, signal);
        if (outcome === 'pending') throw LOAN_UNKNOWN;
        await releaseEarnFunding(loanOperationKey(plan, 'delegation'), txid);
        if (outcome !== 'landed') return 'failed';
      }
      const reservation = await reserveLoanStep(plan, 'borrow', { source });
      let resp;
      let encodedTx;
      try {
        // Hold the borrow step during the check. A delegation or Morpho router
        // authorization may have taken long enough for borrowing power to change.
        if (
          (isAaveBorrowProvider({ providerName: market.provider }) ||
            (market.provider === MORPHO_MARKET_PROVIDER && Boolean(allow))) &&
          !(await checkLoanAmount())
        ) {
          await reservation.release();
          return 'rejected';
        }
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
    [buildStakingInfo, confirm, intl, waitForFinal],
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
      const { record: existing } = await readLoanStep(plan, 'supply');
      if (existing?.status === 'funded') {
        throw new OneKeyLocalError(
          'Retained supply requires a borrow-only plan',
        );
      }
      if (existing) return 'rejected';
      // One preflight must convert the position and oracle prices at the
      // same exchange rate. The post-supply poll reads a fresh position.
      const reads = createLoanReads();
      const before = await readLoanRoutePosition({
        reads,
        route: planRoute,
        networkAccountId: plan.networkAccountId,
        expectedAccountAddress: plan.accountAddress,
      });
      if (before?.collateralSupplied === undefined) {
        throw new OneKeyLocalError('Unable to verify the collateral position');
      }
      if (new BigNumber(plan.borrowAmount).gt(0)) {
        const canSupply = await canSupplyForLoan({
          reads,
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
      // Give the position time to reflect the confirmed supply. sendLoan
      // checks borrowing power independently even if these figures lag.
      for (let attempt = 0; attempt < POSITION_SETTLE_ATTEMPTS; attempt += 1) {
        const position = await readLoanRoutePosition({
          route: planRoute,
          networkAccountId: plan.networkAccountId,
          expectedAccountAddress: plan.accountAddress,
        }).catch(() => undefined);
        if (
          hasLoanSupplySettled({
            before: before.collateralSupplied,
            amount: plan.collateralAmount,
            current: position?.collateralSupplied,
          })
        )
          break;
        await wait(POSITION_SETTLE_INTERVAL_MS, signal);
        if (signal.aborted) {
          throw LOAN_STOPPED;
        }
      }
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
      // An outcome not known is no success to report
      if (error === LOAN_UNKNOWN) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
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

  // Lets go of the receipt kept so a reopen shows the Done of a loan that
  // landed unseen. A Done shows once: Close, X and Back never bring it back.
  // Best effort: a receipt storage keeps shows its Done once more on a reopen
  const acknowledgeDone = useCallback(async () => {
    const completed = completedRef.current;
    if (!completed) return;
    try {
      const consumed = completed.hasSource
        ? await completeEarnFunding(completed.scope, completed.txId)
        : false;
      if (!consumed)
        await releaseEarnFunding(completed.scope, completed.txId, 'funded');
      if (completedRef.current === completed) completedRef.current = undefined;
    } catch (error) {
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'borrow',
          step: 'acknowledgeLoanDone',
          reason: 'releaseFailed',
        },
        error,
      );
    }
  }, []);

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
      void acknowledgeDone();
    },
    [acknowledgeDone],
  );

  const restoreBorrow = useCallback(
    async (
      plan: ILoanExecutionPlan,
      borrow: Extract<IEarnFundingState, { status: 'funded' }>,
    ) => {
      const sourceScope = borrow.source?.scope;
      const supply =
        sourceScope && loanOperationKeys(plan, 'supply').includes(sourceScope)
          ? await refreshEarnFunding(sourceScope)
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
        const { key: supplyScope, record: supply } = supplied
          ? await readLoanStep(plan, 'supply', refreshEarnFunding)
          : { key: loanOperationKey(plan, 'supply'), record: undefined };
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
        const pendingBorrow = isEarnFundingHeld(
          loanOperationKey(plan, 'borrow'),
        );
        const pendingDelegation = isEarnFundingHeld(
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
          steps.map(
            async (step) => (await readLoanStep(securedPlan, step)).record,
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
          // Another window owns the collateral send. Its live record locks
          // the form only until that window settles or clears it.
          if (states[2] || states[3]) setPhase('landing');
          return;
        }
      } catch (error) {
        if (isCurrent()) showError(error);
        return;
      }
      if (!hasCollateral) {
        setHasApprovalStep(false);
        try {
          const { key: priorScope, record: priorSupply } = await readLoanStep(
            securedPlan,
            'supply',
          );
          assertLoanSendCurrent(securedPlan);
          if (priorSupply && priorSupply.status !== 'funded') {
            pendingPlanRef.current = securedPlan;
            return;
          }
          if (priorSupply?.status === 'funded') {
            await completeEarnFunding(priorScope, priorSupply.txId, {
              keepDestination: true,
            });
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
        const { record: existingSupply } = await readLoanStep(
          securedPlan,
          'supply',
        );
        if (existingSupply && existingSupply.status !== 'funded') {
          if (isCurrent()) {
            pendingPlanRef.current = securedPlan;
            setPhase('idle');
          }
          return;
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
        key: string,
      ) => {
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
            // History's status of a replaced hash says nothing of the one that
            // runs. An unreplaced send falls through to waitForFinal, which
            // lets a failure go only on the send's own reverted receipt.
            const latest = await refreshEarnFunding(key);
            await assertLoanAccount(plan);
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
        // The chain ran the supply: it is in, whatever the market's figures
        // show yet
        if (step !== 'supply' || !record.intentAmount) return;
        await settleEarnFunding(key, ranTxId, record.intentAmount);
        await completeEarnFunding(key, ranTxId, {
          keepDestination: true,
        });
      };
      for (const step of LOAN_STEPS) {
        for (const key of loanOperationKeys(plan, step)) {
          if (await reconcileStep(step, key)) return;
        }
      }
      if (isCurrent()) setPhase('idle');
    } catch (error) {
      if (isCurrent()) showError(error);
    } finally {
      if (reconcileAbortRef.current === controller)
        reconcileAbortRef.current = undefined;
      if (isCurrent()) setIsRechecking(false);
    }
  }, [ownerPlan, restoreBorrow, scope, showError, showTxFailed, waitForFinal]);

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
      !supplyKey ||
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
    const key = supplyKey;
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
    supplyKey,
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
      (staleClaims.length > 0 ||
        (phase === 'landing' && borrowFunding?.status === 'funded') ||
        [approvalFunding, supplyFunding, delegationFunding, borrowFunding].some(
          (item) => item?.status === 'submitted',
        )),
    isRechecking,
    isClosingSupply,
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
      phase === 'landing' ||
      (canExposeOwner && borrowFunding?.status === 'funded') ||
      records.some((item) => item && item.status !== 'funded'),
    start,
    borrowPending,
    reset,
  };
}
