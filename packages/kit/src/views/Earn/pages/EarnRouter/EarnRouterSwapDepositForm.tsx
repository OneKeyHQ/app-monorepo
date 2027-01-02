import type { ReactElement, ReactNode, SetStateAction } from 'react';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  HeightTransition,
  Notice,
  NumberSizeableText,
  SizableText,
  Stack,
  Toast,
  YStack,
  useDeepCompareEffect,
} from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IAmountInputFormItemProps } from '@onekeyhq/kit/src/components/AmountInput';
import { useIsKeyboardOrKeypadShown } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import { useEarnAmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad/useEarnAmountKeypad';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import {
  fillLeadingZero,
  validateAmountInputForStaking,
} from '@onekeyhq/kit/src/utils/validateAmountInput';
import { getSwapDisplayAmount } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { getSwapQuoteLimitError } from '@onekeyhq/kit/src/views/Swap/utils/swapErrorUtils';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import {
  formatLocalizedNumberString,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { ECheckAmountActionType } from '@onekeyhq/shared/types/staking';
import type {
  IBorrowTransactionConfirmation,
  IEarnTooltip,
  IStakeTransactionConfirmation,
} from '@onekeyhq/shared/types/staking';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { EarnLendingSummary } from '../../../Borrow/components/ManagePosition/modules/InfoDisplaySection/EarnLendingSummary';
import {
  EarnFormActionPlacementContext,
  EarnFormFooter,
  useEarnFootRowInset,
  useIsEarnActionInline,
} from '../../../Staking/components/EarnFormFooter';
import { EarnText } from '../../../Staking/components/ProtocolDetails/EarnText';
import { usePendleTransactionDetails } from '../../../Staking/components/ProtocolDetails/PendleSharedComponents';
import {
  EStakeProgressStep,
  StakeProgress,
} from '../../../Staking/components/StakeProgress';
import {
  StakingAmountInput,
  useEarnAmountBoxCarry,
  useOnBlurAmountValue,
} from '../../../Staking/components/StakingAmountInput';
import { StakingAmountResultLine } from '../../../Staking/components/StakingAmountResultLine';
import StakingFormWrapper from '../../../Staking/components/StakingFormWrapper';
import {
  EARN_BUTTON_LOOK_TRANSITION,
  EarnFormCompactContext,
  EarnFormFold,
  EarnFormOffersInlineContext,
  EarnFormRow,
  EarnFormSummary,
  EarnFormSummaryPart,
  buildOutcomeValueFromText,
  buildRewardNoteRows,
  buildRewardsOutcome,
  buildRowKeys,
  splitPendleRewardRows,
} from '../../../Staking/components/UniversalStake/EarnFormSummary';
import { useEarnRewardTokens } from '../../../Staking/components/UniversalStake/useEarnRewardTokens';
import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import {
  EARN_EMPTIED_HOLD_MS,
  getTypedAmountValue,
} from '../../../Staking/utils/utils';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { buildKeyboardPressProps } from '../../components/desktopHome/earnDesktopPressable';
import {
  EarnFeeShortReason,
  EarnWaysFundingValue,
  EarnWaysRow,
  buildEarnBalanceNeed,
  buildEarnTransferNeed,
  formatEarnWayAmount,
  getEarnWaysSecondaryAction,
  isEarnTransferSent,
  resolveEarnFeeRowState,
  shouldEstimateEarnFee,
  showsEarnFeeRow,
  useEarnFeeShortReason,
  useEarnFeeShortfall,
  useEarnWays,
} from '../../components/EarnWaysRow';
import { useEarnWaysNeed } from '../../components/EarnWaysRow/useEarnWaysNeed';
import { useIsEarnPhoneSheet } from '../../earnPhoneRollout';
import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '../../hooks/useEarnLayout';
import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';

import {
  buildEmptyAmountFirstFrameKey,
  buildSupplyEmptyFirstFrameKey,
  keepFirstFrame,
  readFirstFrame,
} from './earnFirstFrameCache';
import { useReportEarnFormRunning } from './earnFormRunning';
import {
  EarnFundingUnavailableError,
  getEarnFunding,
  isEarnFundingActive,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  useEarnFunding,
} from './earnFundingRegistry';
import { usePublishEarnOfferPreview } from './EarnOfferPreview';
import {
  EARN_ROUTER_SWAP_IDLE,
  buildEarnSwapToken,
  canVerifyEarnBridgeAmounts,
  canVerifyEarnStandaloneSwapOutput,
  canVerifyEarnSwapOutput,
  earnRouterSwapReducer,
  getEarnBridgeStepAmount,
  getEarnSwapDepositAmount,
  getEarnSwapDepositPreviewAmount,
  getEarnSwapFee,
  keepPendleMarketRows,
  resolveEarnSwapPayMax,
} from './earnRouter.utils';
import { type IPickedPayOwner } from './EarnRouterPayWith';
import {
  EarnSwapError,
  confirmEarnSwap,
  fetchEarnSwapQuote,
  finishUnquantifiedEarnSwap,
  prepareEarnSwap,
  readEarnSwapBalance,
  readEarnSwapCredit,
  reconcileEarnSwapFunding,
  waitForEarnSwap,
  waitForEarnSwapBalance,
} from './earnRouterSwap';
import {
  createEarnSwapRecovery,
  persistEarnSwapHistory,
} from './earnRouterSwapHistory';
import { readEarnSwapAccountAddress } from './earnSwapAccountAddress';
import { sendEarnTransfer } from './earnTransferSend';

import type {
  IEarnRouterPayToken,
  IEarnRouterSwapState,
  IEarnVaultQuoteLimits,
} from './earnRouter.utils';
import type {
  IEarnSwapAccount,
  IEarnSwapPrepared,
  IEarnSwapReason,
} from './earnRouterSwap';
import type { IEarnOutcome } from '../../../Staking/components/UniversalStake/EarnFormSummary';
import type { IManagePositionFooterAction } from '../../../Staking/pages/ManagePosition/components/ManagePositionContent';
import type { IEarnWaysSendTransfer } from '../../components/EarnWaysRow';
import type { IntlShape } from 'react-intl';

// The result line rounds down for display, unless this would hide a positive amount.
const DISPLAY_DECIMALS = 6;
// A fill from the percent chips or Max keeps at most this many decimals, so
// the box shows a number that fits; what it leaves out is dust
const FILL_DECIMALS = 8;
// As the deposit forms wait before asking for their card again
const SUMMARY_DEBOUNCE_MS = 350;
// The line under the box grows in this long, as the amount error line does
const DEPOSIT_LINE_MS = 200;
// Typing settles before the swap service is asked
const QUOTE_DEBOUNCE_MS = 500;
// A shown quote goes stale after this long, or sooner if the quote says so
const QUOTE_FRESHNESS_MS = 15_000;
// How long after the box moved off an amount its figures can be taken back
const TAKE_BACK_MS = 3000;

/**
 * What the provider's own deposit form asks the server for its card: a
 * staking provider's summary, a lending market's info, or Pendle's quote for
 * buying with what the swap brings
 */
export type IEarnRouterSummaryRequest =
  | {
      kind: 'staking';
      provider: string;
      symbol: string;
      vault: string;
      accountAddress: string;
      inputTokenAddress?: string;
      outputTokenAddress?: string;
    }
  | {
      // Pendle's buy: the form keeps Pendle's own line (the PT bought) and
      // card (what you get at maturity, the rates)
      kind: 'pendle';
      provider: string;
      symbol: string;
      vault: string;
      accountAddress: string;
      inputTokenAddress: string;
      outputTokenAddress: string;
      // The PT's symbol, for the line under the box
      receiveSymbol: string;
      slippage?: number;
    }
  | {
      kind: 'lending';
      provider: string;
      marketAddress: string;
      reserveAddress: string;
      accountId: string;
    };

type IDepositSummary = {
  staking?: IStakeTransactionConfirmation;
  // The amount the staking summary answers for ("0" for none)
  stakingAmount?: string;
  // The answer for that amount failed: the rows keep the labels they had,
  // with dashes
  isStakingFailed?: boolean;
  lending?: IBorrowTransactionConfirmation;
  // The amount the lending summary answers for
  lendingAmount?: string;
  lendingLoading: boolean;
};

const NO_SUMMARY: IDepositSummary = { lendingLoading: false };

type IPendleRowLabel = { title: string; tooltip?: IEarnTooltip };

// The labels of Pendle's result and rows as last answered, holding their
// places before the next answer
let cachedPendleSwapLabels:
  | {
      key: string;
      labels: { outcome?: IPendleRowLabel; rows: IPendleRowLabel[] };
    }
  | undefined;

// The provider form's rows for what reaches the provider, asked the way that
// form asks: for an empty amount too, so the rows hold their places, and the
// last answer kept while the next one loads
function useDepositSummary({
  networkId,
  request,
  amount,
  isDisabled,
  scopeKey,
  isOwnerCurrent,
  allowSharedCache,
}: {
  networkId: string;
  request?: IEarnRouterSummaryRequest;
  amount: string;
  isDisabled?: boolean;
  scopeKey: string;
  isOwnerCurrent: () => boolean;
  allowSharedCache: boolean;
}) {
  const supportsEmptySummary =
    request?.kind === 'lending' ||
    (request?.kind === 'staking' &&
      earnUtils.supportsEmptyStakeConfirmation(request.provider));
  // The rows for an empty amount, as the provider's own form last read them,
  // so they are in place from the first frame
  const [summaryRecord, setSummaryRecord] = useState<{
    scopeKey: string;
    value: IDepositSummary;
  }>(() => {
    if (
      request?.kind !== 'staking' ||
      isDisabled ||
      !allowSharedCache ||
      !supportsEmptySummary
    ) {
      return { scopeKey, value: NO_SUMMARY };
    }
    const staking = readFirstFrame<IStakeTransactionConfirmation>(
      buildEmptyAmountFirstFrameKey({
        networkId,
        providerName: request.provider,
        symbol: request.symbol,
        vault: request.vault,
      }),
      { orOlder: true },
    );
    const value = staking
      ? { staking, stakingAmount: '0', lendingLoading: false }
      : NO_SUMMARY;
    return { scopeKey, value };
  });
  const summary =
    summaryRecord.scopeKey === scopeKey ? summaryRecord.value : NO_SUMMARY;
  const setSummary = useCallback(
    (update: SetStateAction<IDepositSummary>) => {
      setSummaryRecord((prev) => ({
        scopeKey,
        value:
          typeof update === 'function'
            ? update(prev.scopeKey === scopeKey ? prev.value : NO_SUMMARY)
            : update,
      }));
    },
    [scopeKey],
  );
  const summaryScope = useCommittedEarnScopeGuard(scopeKey);
  const summaryRef = useRef(summary);
  summaryRef.current = summary;
  // The answers on screen as the estimate moved off their amounts (a digit
  // deleted and typed back), each kept a moment: the same estimate again
  // takes its answer back at once, with the quote. No estimate (dashes), or
  // another request, lets them go
  const leftSummariesRef = useRef(
    new Map<string, { summary: IDepositSummary; at: number }>(),
  );
  const requestKey = JSON.stringify([scopeKey, request ?? null]);
  const lastRequestKeyRef = useRef(requestKey);
  if (lastRequestKeyRef.current !== requestKey) {
    lastRequestKeyRef.current = requestKey;
    leftSummariesRef.current.clear();
  }
  useDeepCompareEffect(() => {
    if (!request || isDisabled || !isOwnerCurrent()) {
      setSummary(NO_SUMMARY);
      return;
    }
    const hasAmount = new BigNumber(amount).gt(0);
    const leftSummaries = leftSummariesRef.current;
    if (hasAmount) {
      const now = Date.now();
      leftSummaries.forEach((entry, key) => {
        if (now - entry.at > TAKE_BACK_MS) {
          leftSummaries.delete(key);
        }
      });
      const current = summaryRef.current;
      const currentAmount =
        request.kind === 'lending'
          ? current.lendingAmount
          : current.stakingAmount;
      const hasAnswer =
        request.kind === 'lending'
          ? Boolean(current.lending)
          : Boolean(current.staking) && !current.isStakingFailed;
      if (
        hasAnswer &&
        currentAmount &&
        currentAmount !== '0' &&
        currentAmount !== amount
      ) {
        leftSummaries.set(currentAmount, {
          summary: { ...current, lendingLoading: false },
          at: now,
        });
      }
      const left = leftSummaries.get(amount);
      if (left) {
        leftSummaries.delete(amount);
        setSummary(left.summary);
        return;
      }
    } else {
      leftSummaries.clear();
    }
    if (!supportsEmptySummary && !hasAmount) {
      setSummary(NO_SUMMARY);
      return;
    }
    const requestAmount = hasAmount ? amount : '0';
    if (request.kind === 'lending') {
      setSummary((prev) => ({ ...prev, lendingLoading: true }));
    }
    let isCurrent = true;
    const scopeIsCurrent = summaryScope.capture();
    const canPublish = () => isCurrent && scopeIsCurrent() && isOwnerCurrent();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          if (request.kind === 'lending') {
            const lending =
              await backgroundApiProxy.serviceStaking.getBorrowTransactionConfirmation(
                {
                  networkId,
                  provider: request.provider,
                  marketAddress: request.marketAddress,
                  reserveAddress: request.reserveAddress,
                  accountId: request.accountId,
                  action: 'supply',
                  amount: requestAmount,
                  disableAutoToast: true,
                },
              );
            if (requestAmount === '0' && allowSharedCache && canPublish()) {
              keepFirstFrame(
                buildSupplyEmptyFirstFrameKey({
                  accountId: request.accountId,
                  networkId,
                  provider: request.provider,
                  marketAddress: request.marketAddress,
                  reserveAddress: request.reserveAddress,
                }),
                lending,
              );
            }
            if (canPublish()) {
              setSummary({
                lending,
                lendingAmount: requestAmount,
                lendingLoading: false,
              });
            }
            return;
          }
          const staking =
            await backgroundApiProxy.serviceStaking.getTransactionConfirmation({
              networkId,
              provider: request.provider,
              symbol: request.symbol,
              vault: request.vault,
              accountAddress: request.accountAddress,
              action: ECheckAmountActionType.STAKING,
              amount: requestAmount,
              inputTokenAddress: request.inputTokenAddress,
              outputTokenAddress: request.outputTokenAddress,
              slippage:
                request.kind === 'pendle' ? request.slippage : undefined,
              disableAutoToast: true,
            });
          if (requestAmount === '0' && allowSharedCache && canPublish()) {
            keepFirstFrame(
              buildEmptyAmountFirstFrameKey({
                networkId,
                providerName: request.provider,
                symbol: request.symbol,
                vault: request.vault,
              }),
              staking,
            );
          }
          if (canPublish()) {
            setSummary({
              staking,
              stakingAmount: requestAmount,
              lendingLoading: false,
            });
          }
        } catch {
          // Dashes rather than another amount's figures, as the provider's
          // own form shows: a vault's rows keep the labels they had, the
          // market's and Pendle's keep theirs on their own
          if (canPublish()) {
            setSummary((prev) => ({
              ...prev,
              staking: request.kind === 'pendle' ? undefined : prev.staking,
              stakingAmount: requestAmount,
              isStakingFailed: request.kind === 'staking',
              lending: request.kind === 'lending' ? undefined : prev.lending,
              lendingAmount:
                request.kind === 'lending' ? requestAmount : prev.lendingAmount,
              lendingLoading: false,
            }));
          }
        }
      })();
    }, SUMMARY_DEBOUNCE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [
    networkId,
    request,
    supportsEmptySummary,
    amount,
    isDisabled,
    scopeKey,
    isOwnerCurrent,
    allowSharedCache,
    summaryScope,
    setSummary,
  ]);
  // An answer moved off, taken back from the frame its estimate is in again
  if (request && !isDisabled && new BigNumber(amount).gt(0)) {
    const answeredAmount =
      request.kind === 'lending'
        ? summary.lendingAmount
        : summary.stakingAmount;
    const left = leftSummariesRef.current.get(amount);
    if (
      left &&
      Date.now() - left.at <= TAKE_BACK_MS &&
      (answeredAmount !== amount || summary.lendingLoading)
    ) {
      return left.summary;
    }
  }
  // Before its own answer, the rows for an empty amount as the provider's
  // own form last read them: the request can come a moment after the form,
  // and a form built again for another Pay with token keeps its rows
  if (
    allowSharedCache &&
    supportsEmptySummary &&
    request &&
    !isDisabled &&
    !new BigNumber(amount).gt(0)
  ) {
    if (request.kind === 'lending' && !summary.lending) {
      const lending = readFirstFrame<IBorrowTransactionConfirmation>(
        buildSupplyEmptyFirstFrameKey({
          accountId: request.accountId,
          networkId,
          provider: request.provider,
          marketAddress: request.marketAddress,
          reserveAddress: request.reserveAddress,
        }),
      );
      if (lending) {
        return { ...summary, lending, lendingAmount: '0' };
      }
    }
    if (request.kind === 'staking' && !summary.staking) {
      const staking = readFirstFrame<IStakeTransactionConfirmation>(
        buildEmptyAmountFirstFrameKey({
          networkId,
          providerName: request.provider,
          symbol: request.symbol,
          vault: request.vault,
        }),
        { orOlder: true },
      );
      if (staking) {
        return { ...summary, staking, stakingAmount: '0' };
      }
    }
  }
  return summary;
}

// Where the path is, in the deposit form's own two-step indicator: the swap
// until its tokens are in, then the deposit
const getProgressStep = (flow: IEarnRouterSwapState) =>
  flow.status === 'swapped'
    ? EStakeProgressStep.deposit
    : EStakeProgressStep.approve;

type IQuoteState = {
  scope?: string;
  amount: string;
  quote?: IFetchQuoteResult;
  expiresAt?: number;
  attempt?: number;
  isLoading: boolean;
  reason?: IEarnSwapReason;
  quoteIssue?: import('./earnRouter.utils').IEarnSwapQuoteIssue;
};

function logFundingRecoveryFailure(
  step: string,
  networkId: string,
  error?: unknown,
) {
  defaultLogger.staking.page.workflowDiagnostic(
    { flow: 'funding', step, reason: 'recoveryFailed', networkId },
    error,
  );
}

function getQuoteDeadline(quote: IFetchQuoteResult) {
  const seconds = quote.expiredTime;
  let duration = QUOTE_FRESHNESS_MS;
  if (seconds !== undefined) {
    duration =
      Number.isFinite(seconds) && seconds > 0
        ? Math.min(seconds * 1000, QUOTE_FRESHNESS_MS)
        : 0;
  }
  return Date.now() + duration;
}

const NO_QUOTE: IQuoteState = { amount: '', isLoading: false };

const SWAP_ERROR_MESSAGE: Record<IEarnSwapReason, ETranslations | undefined> = {
  noRoute: ETranslations.swap_page_alert_no_provider_supports_trade,
  unsupported: ETranslations.swap_page_alert_no_provider_supports_trade,
  expired: ETranslations.global_try_again,
  failed: ETranslations.swap_page_toast_swap_failed,
  cancelled: undefined,
  unknown: ETranslations.global_an_error_occurred,
};

export function getEarnSwapQuoteIssueMessage({
  intl,
  issue,
  fromToken,
  amount,
  action,
}: {
  intl: IntlShape;
  issue: import('./earnRouter.utils').IEarnSwapQuoteIssue;
  fromToken: ISwapToken;
  amount: string;
  action: string;
}): string | undefined {
  if (issue.kind === 'limit') {
    const limit =
      issue.side === 'min' ? { min: issue.raw } : { max: issue.raw };
    const error = getSwapQuoteLimitError({
      limit,
      fromTokenAmount: amount,
      fromTokenSymbol: fromToken.symbol,
      fromTokenBalanceMultiplier: fromToken.balanceMultiplier,
    });
    if (!error) return undefined;
    const display = getSwapDisplayAmount(
      issue.value,
      fromToken.balanceMultiplier,
    );
    if (!display) return undefined;
    return intl.formatMessage(
      { id: error.key },
      {
        amount: formatLocalizedNumberString(display),
        token: fromToken.symbol,
      },
    );
  }
  const orderType =
    issue.kind === 'signedOrderUnsupported'
      ? ETranslations.dapp_connect_security_checks_order_signature_request__title
      : ETranslations.swap_page_button_wrap;
  return [
    action,
    intl.formatMessage({ id: orderType }),
    intl.formatMessage({ id: ETranslations.provider_unavailable }),
  ].join(' · ');
}

export type IEarnRouterSwapDepositToken = {
  symbol: string;
  name?: string;
  logoURI?: string;
  priceUsd: string;
  address: string;
  decimals: number;
  isNative?: boolean;
  balanceMultiplier?: string;
  /** The decimals the provider takes, where they differ from the token's */
  inputDecimals?: number;
};

// Paying with a token the provider doesn't take, with no one-transaction
// route for it: swap, then deposit. It is the deposit form with a second box
// for what reaches the provider, the way the Pendle form shows a swap. One
// press runs the swap through the wallet's confirm and the chain; once its
// tokens are in the wallet the provider's own deposit form takes over with
// them (`onSwapped`) and carries on
export function EarnRouterSwapDepositForm({
  accountId,
  networkId,
  payAccountId,
  payNetworkId,
  actionLabel,
  depositLineLabel,
  supportsSwapFunding = true,
  isDisabled,
  isPaymentIntentCurrent,
  fundingAssetGuard,
  isPaymentSelectionBlocked,
  apr,
  payToken,
  depositToken,
  onOpenPayWith,
  onOpenPayWithFromKeyboard,
  onSwapped,
  beforeSwap,
  beforeTransfer,
  transferLimits,
  footerActionOverride,
  isInModalContext,
  protocolSwitch,
  offerSwitch,
  initialAmount,
  onAmountChange,
  summaryRequest,
  payWithTrigger,
  amountBoxBottom,
  amountBoxTestID,
  onRefreshBalance,
  revealsDepositLine,
  externalOwner,
  requiresExternalOwner,
  payTokens,
  onBridgeLanded,
  onTransferHold,
  onSwapHold,
}: {
  // The deposit's account and network: where the swap's tokens land
  accountId: string;
  externalOwner?: IPickedPayOwner;
  requiresExternalOwner?: boolean;
  networkId: string;
  // Where Pay with's token is, when that is another network: the swap is a
  // bridge from there (11-05). Unset, the deposit's own
  payAccountId?: string;
  payNetworkId?: string;
  /** What the deposit form calls the action: Deposit, or Supply */
  actionLabel: string;
  /** The line under the Pay with box, in the same word: "You deposit", or
   * "You supply" */
  depositLineLabel: string;
  supportsSwapFunding?: boolean;
  /** The provider takes no deposits now (paused, capped) */
  isDisabled?: boolean;
  isPaymentIntentCurrent?: () => boolean;
  // Only governs new sends. A broadcast swap must still be tracked.
  fundingAssetGuard?: { available: boolean; isCurrent: () => boolean };
  isPaymentSelectionBlocked?: boolean;
  /** The provider's rate, in percent, when known */
  apr?: number;
  payToken: IEarnRouterPayToken;
  depositToken: IEarnRouterSwapDepositToken;
  onOpenPayWith: () => void;
  // The same from the keyboard, which also focuses the list's first token
  onOpenPayWithFromKeyboard?: () => void;
  /** The swap's tokens are in the wallet: what to deposit, and the balance
   * read on chain */
  onSwapped: (result: {
    amount: string;
    balance?: string;
    fundingKey: string;
    fundingTxId: string;
    funding: { kind: 'bridge' | 'swap'; actionLabel: string };
  }) => void;
  /**
   * Before anything is sent: the provider's risk notice and its check of the
   * amount that will reach it, so a swap never strands its tokens. False
   * stops the press
   */
  beforeSwap?: (
    expectedAmount: string,
    quotedAmount?: string,
  ) => Promise<boolean>;
  /**
   * The same before a whole payment across (or a swap of its own) is sent
   * from this form: the money is checked against the provider before it
   * moves (12-11)
   */
  beforeTransfer?: (
    expectedAmount: string,
    quotedAmount?: string,
  ) => Promise<boolean>;
  transferLimits?: IEarnVaultQuoteLimits;
  /** The guide's preview: the press goes there and nothing is sent */
  footerActionOverride?: IManagePositionFooterAction;
  // In a modal the action goes in the page footer, as the deposit form's does
  isInModalContext?: boolean;
  // The deposit form's protocol switcher, where that form has one
  protocolSwitch?: ReactNode;
  // The caller's own selector (the Earn deposit modal's offers) in the same
  // place. Unlike the switcher it keeps the whole card under it
  offerSwitch?: ReactNode;
  // An amount of the pay token to start on (one carried from another offer)
  initialAmount?: string;
  onAmountChange?: (amount: string) => void;
  /**
   * Asked for the provider form's own card, for what reaches the provider.
   * Without it the card estimates the year at the provider's rate
   */
  summaryRequest?: IEarnRouterSummaryRequest;
  // Shown because another token was just picked in Pay with: the line
  // under the box grows in rather than appearing at once
  revealsDepositLine?: boolean;
  // Pay with's chip as the caller has it: the token just picked while its
  // list folds, the chevron turned while the list is open
  payWithTrigger?: Partial<
    NonNullable<IAmountInputFormItemProps['tokenSelectorTriggerProps']>
  >;
  // Inside the amount box under its balance line: Pay with's token list
  amountBoxBottom?: ReactNode;
  amountBoxTestID?: string;
  // The paying token's balance read again: Swap's refresh at a zero balance
  onRefreshBalance?: () => Promise<unknown> | void;
  // Pay with's held balances: what the ways row can bring a short amount or
  // fee in from (a bridge of the same token, a swap of another)
  payTokens?: IEarnRouterPayToken[];
  /**
   * Pay with is on another network: the whole amount went across first (two
   * steps, #312; 12-10) and landed. Pay with should take the money there,
   * where the offer's own form deposits what came
   */
  onBridgeLanded?: (landedAmount: string) => void;
  /**
   * The token a whole payment across pays with while it is out, then
   * undefined: Pay with holds it, whatever its balance or the default now,
   * so the form stays to hand over what lands (12-10)
   */
  onTransferHold?: (payToken: IEarnRouterPayToken | undefined) => void;
  onSwapHold?: (isHeld: boolean) => void;
}) {
  const isFundingAssetCurrent = fundingAssetGuard?.isCurrent;
  const intl = useIntl();
  const copy = useEarnDesktopHomeCopy();
  const isWide = useIsEarnDesktopDesign();
  const isPhoneSheet = useIsEarnPhoneSheet();
  // The phone panel's Details give way to the keyboard (P491)
  const isKeyboardShown = useIsKeyboardOrKeypadShown();
  const [{ currencyInfo, useGasAccountByDefault }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  // The paying side: Pay with's token's network and account, else the
  // deposit's
  const fromNetworkId = payNetworkId || networkId;
  const fromAccountId = payAccountId || accountId;
  const isBridge = fromNetworkId !== networkId;
  const ownerReady =
    !requiresExternalOwner || Boolean(externalOwner?.isCurrent());
  const ownerScope = requiresExternalOwner
    ? JSON.stringify([externalOwner?.token, externalOwner?.revision])
    : 'legacy';
  const fromAddressKey = JSON.stringify([
    ownerScope,
    fromAccountId,
    fromNetworkId,
  ]);
  const toAddressKey = JSON.stringify([
    ownerScope,
    accountId,
    networkId,
    isBridge,
  ]);
  const { result: network } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetwork({
        networkId: fromNetworkId,
      }),
    [fromNetworkId],
  );
  const { result: fromAddressResult } = usePromiseResult(async () => {
    if (!fromAccountId || !ownerReady) return undefined;
    const resolvedAddress = await readEarnSwapAccountAddress({
      accountId: fromAccountId,
      networkId: fromNetworkId,
      requiresExternalOwner,
      owner: externalOwner,
    });
    return { key: fromAddressKey, address: resolvedAddress };
  }, [
    fromAccountId,
    fromNetworkId,
    fromAddressKey,
    ownerReady,
    requiresExternalOwner,
    externalOwner,
  ]);
  const address =
    ownerReady && fromAddressResult?.key === fromAddressKey
      ? fromAddressResult.address
      : undefined;
  const account = useMemo<IEarnSwapAccount | undefined>(
    () =>
      fromAccountId && address
        ? { accountId: fromAccountId, networkId: fromNetworkId, address }
        : undefined,
    [address, fromAccountId, fromNetworkId],
  );
  // Where a bridge's tokens land: the deposit's account there
  const { result: toAddressResult } = usePromiseResult(async () => {
    if (!isBridge || !accountId || !ownerReady) return undefined;
    const resolvedAddress = await readEarnSwapAccountAddress({
      accountId,
      networkId,
      requiresExternalOwner,
      owner: externalOwner,
    });
    return { key: toAddressKey, address: resolvedAddress };
  }, [
    accountId,
    isBridge,
    networkId,
    toAddressKey,
    ownerReady,
    requiresExternalOwner,
    externalOwner,
  ]);
  const toAddress =
    ownerReady && toAddressResult?.key === toAddressKey
      ? toAddressResult.address
      : undefined;
  const toAccount = useMemo<IEarnSwapAccount | undefined>(
    () =>
      isBridge && accountId && toAddress
        ? { accountId, networkId, address: toAddress }
        : undefined,
    [accountId, isBridge, networkId, toAddress],
  );
  // The account the deposit token's balance is read on
  const landingAccount = isBridge ? toAccount : account;
  // What the network's coin keeps back for fees, as the Swap page's Max does
  const { result: nativeConfigResult } = usePromiseResult(
    async () =>
      payToken.token.isNative
        ? {
            networkId: fromNetworkId,
            config:
              await backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
                networkId: fromNetworkId,
                throwOnError: true,
              }),
          }
        : undefined,
    [fromNetworkId, payToken.token.isNative],
  );
  const nativeConfig =
    nativeConfigResult?.networkId === fromNetworkId &&
    nativeConfigResult.config.networkId === fromNetworkId
      ? nativeConfigResult.config
      : undefined;
  const canUseMax =
    !payToken.token.isNative ||
    Boolean(
      nativeConfig &&
      Number.isFinite(nativeConfig.reserveGas) &&
      nativeConfig.reserveGas >= 0,
    );
  const [typedAmount, setAmount] = useState(initialAmount ?? '');
  // "1." and "1.0" on the way to "1.05" are the amount 1: quoted, checked
  // and swapped as 1, while the box keeps what was typed
  const amount = getTypedAmountValue(typedAmount);
  // Told when the amount changes, not when the caller's callback does (the
  // guide passes a new one each render, which would undo a reported amount)
  const onAmountChangeRef = useRef(onAmountChange);
  onAmountChangeRef.current = onAmountChange;
  useEffect(() => {
    onAmountChangeRef.current?.(amount);
  }, [amount]);
  const onBlurAmount = useOnBlurAmountValue(amount, setAmount);
  // Typed as the deposit form takes it: digits and one dot, no more decimals
  // than the pay token has
  const onChangeAmount = useCallback(
    (text: string) => {
      const value = fillLeadingZero(text);
      if (!validateAmountInputForStaking(value, payToken.token.decimals)) {
        return false;
      }
      setAmount(value);
      return true;
    },
    [payToken.token.decimals],
  );
  const [flow, dispatch] = useReducer(
    earnRouterSwapReducer,
    EARN_ROUTER_SWAP_IDLE,
  );

  const fromToken = useMemo(
    () =>
      buildEarnSwapToken({
        networkId: fromNetworkId,
        token: payToken.token,
        priceUsd: payToken.priceUsd,
      }),
    [fromNetworkId, payToken.priceUsd, payToken.token],
  );
  const toToken = useMemo(
    () =>
      buildEarnSwapToken({
        networkId,
        token: depositToken,
        priceUsd: depositToken.priceUsd,
      }),
    [depositToken, networkId],
  );
  const fundingKey = useMemo(() => {
    if (
      !account ||
      !landingAccount ||
      landingAccount.networkId !== networkId ||
      toToken.networkId !== networkId ||
      !summaryRequest?.provider.trim()
    )
      return '';
    if (summaryRequest.kind === 'lending') {
      if (
        !summaryRequest.marketAddress ||
        !summaryRequest.reserveAddress ||
        summaryRequest.accountId !== landingAccount.accountId
      )
        return '';
    } else if (
      !summaryRequest.accountAddress ||
      normalizeTaskAccountAddress(networkId, summaryRequest.accountAddress) !==
        normalizeTaskAccountAddress(networkId, landingAccount.address)
    )
      return '';
    const target =
      summaryRequest?.kind === 'lending'
        ? [summaryRequest.marketAddress, summaryRequest.reserveAddress]
        : [summaryRequest?.vault];
    return JSON.stringify([
      account.accountId,
      account.networkId,
      normalizeTaskAccountAddress(account.networkId, account.address),
      landingAccount.accountId,
      landingAccount.networkId,
      normalizeTaskAccountAddress(
        landingAccount.networkId,
        landingAccount.address,
      ),
      normalizeTaskAccountAddress(
        fromToken.networkId,
        fromToken.contractAddress,
      ),
      normalizeTaskAccountAddress(toToken.networkId, toToken.contractAddress),
      summaryRequest?.provider.toLowerCase(),
      ...target.map((value) => normalizeTaskAccountAddress(networkId, value)),
    ]);
  }, [
    account,
    fromToken.contractAddress,
    fromToken.networkId,
    landingAccount,
    networkId,
    summaryRequest,
    toToken.contractAddress,
    toToken.networkId,
  ]);
  const fundingScope = useCommittedEarnScopeGuard(
    JSON.stringify([fundingKey, ownerScope]),
  );
  const retainedFunding = useEarnFunding(fundingKey);
  // Recovery can run after the local confirmation closes without unlocking the scope.
  const staleClaimUuid =
    retainedFunding?.status === 'unknown' &&
    fundingKey &&
    !isEarnFundingActive(fundingKey)
      ? retainedFunding.swapTxUuid
      : undefined;
  useEffect(() => {
    if (!fundingKey || !staleClaimUuid) return;
    void backgroundApiProxy.serviceStaking
      .recoverEarnSwapFunding(fundingKey)
      .catch((error: unknown) =>
        logFundingRecoveryFailure('recoverEarnSwapFunding', networkId, error),
      );
  }, [fundingKey, networkId, staleClaimUuid]);
  // New combined orders only where the swap's own receipt proves what it
  // delivered: no bridge, and an ERC-20 output on an EVM network. Any other
  // would end after the swap with an unknown amount, before the deposit
  const isFundingRouteAvailable =
    !isBridge &&
    canVerifyEarnSwapOutput({ payNetworkId: fromNetworkId, token: toToken });
  const canRunStandaloneSwap =
    !isBridge &&
    !tokenRebaseUtils.isScalingBalanceMultiplier(
      payToken.token.balanceMultiplier,
    ) &&
    canVerifyEarnStandaloneSwapOutput({
      payNetworkId: fromNetworkId,
      token: toToken,
    });
  const isSwappable =
    supportsSwapFunding &&
    isFundingRouteAvailable &&
    !tokenRebaseUtils.isScalingBalanceMultiplier(
      payToken.token.balanceMultiplier,
    );
  // With no combined order across networks, the bridge is a step of its own:
  // the ways row runs it for what the offer's network lacks, then the offer's
  // own form deposits (PHONE-BUILD-PLAN Phase 1, the two-step table). Where
  // the protocol runs the deposit itself (Unitas), or on a non-EVM network
  // whose receipt can't prove the delivered amount (Solana Kamino), Swap
  // brings its token in the same way first, and the deposit is the next press
  const isBridgeStep =
    (isBridge && canVerifyEarnBridgeAmounts(fromToken, toToken)) ||
    (!isSwappable &&
      canRunStandaloneSwap &&
      (isEarnDesktopDesignPlatform() || isPhoneSheet));

  // USD to the currency the app shows
  const toFiat = useCallback(
    (valueUsd: string) =>
      convertFiat({
        value: valueUsd,
        sourceCurrency: USD_CURRENCY_ID,
        targetCurrency: currencyInfo.id,
        currencyMap,
      }),
    [currencyInfo.id, currencyMap],
  );

  const amountValue = new BigNumber(amount);
  const hasAmount = amountValue.isFinite() && amountValue.gt(0);
  // A whole payment on its way across (12-10) took Pay with's balance down
  // itself: what was sent isn't short
  const [isTransferHeld, setTransferHeld] = useState(false);
  const isInsufficient =
    hasAmount && amountValue.gt(payToken.amount) && !isTransferHeld;
  const isIdle = flow.status === 'idle';
  const [isStartPending, setIsStartPending] = useState(false);
  const activeStartHoldRef = useRef<AbortController | undefined>(undefined);
  const releaseStartHold = useCallback((candidate?: AbortController) => {
    if (
      activeStartHoldRef.current &&
      (!candidate || activeStartHoldRef.current === candidate)
    ) {
      activeStartHoldRef.current = undefined;
      setIsStartPending(false);
    }
  }, []);
  const isSwapHeld = isStartPending || !isIdle || Boolean(retainedFunding);
  useLayoutEffect(() => {
    onSwapHold?.(isSwapHeld);
    return () => {
      onSwapHold?.(false);
    };
  }, [isSwapHeld, onSwapHold]);

  // What the swap service quotes for the amount, asked again as it changes.
  // More than the balance is quoted too, as the Swap page and the Pendle
  // form do: the line says what it would bring, the alert why it can't, and
  // a dash keeps meaning no route
  const [rawQuoteState, setQuoteState] = useState<IQuoteState>(NO_QUOTE);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const quoteStateRef = useRef(rawQuoteState);
  quoteStateRef.current = rawQuoteState;
  // The quotes on screen as the box moved off their amounts (emptied, or a
  // digit deleted), each kept a moment: the same amount typed again takes
  // its quote back as it was, so every figure returns at once, also through
  // the amounts typed on the way ("1" before "1.5"). Once an emptied box has
  // gone to dashes they go. The press asks for a fresh quote anyway
  const leftQuotesRef = useRef(
    new Map<
      string,
      { quote: IFetchQuoteResult; at: number; expiresAt?: number }
    >(),
  );
  // The bridge step is quoted for its line, what lands (12-10); its press
  // opens Swap, which quotes the route it runs
  const canQuote =
    hasAmount &&
    (isSwappable || (isBridgeStep && (!isBridge || Boolean(toAccount)))) &&
    ownerReady &&
    (!requiresExternalOwner || Boolean(account && landingAccount));
  // Asked for the tokens and the amount, not for the token objects: a
  // refresh of the market's data (a new price) builds them again but asks
  // nothing new, so the figures don't dim on their own (the press asks for
  // a fresh quote anyway)
  const quoteTokensRef = useRef({
    fromToken,
    toToken,
    depositQuoteIntl: intl,
  });
  quoteTokensRef.current = {
    fromToken,
    toToken,
    depositQuoteIntl: intl,
  };
  const quoteTokensKey = [fromToken, toToken]
    .map((token) =>
      [
        token.networkId,
        token.contractAddress,
        token.isNative ? 'native' : '',
        token.decimals,
        token.balanceMultiplier ?? '1',
        token.symbol,
      ].join(':'),
    )
    .join('>');
  const quoteScope = JSON.stringify([
    ownerScope,
    account,
    toAccount,
    quoteTokensKey,
    intl.locale ?? '',
    isBridgeStep,
    isSwappable,
    transferLimits,
  ]);
  const quoteScopeGuard = useCommittedEarnScopeGuard(quoteScope);
  const quoteState =
    rawQuoteState.scope === quoteScope && ownerReady ? rawQuoteState : NO_QUOTE;
  const quoteCacheKey = useCallback(
    (quoteAmount: string) => JSON.stringify([quoteScope, quoteAmount]),
    [quoteScope],
  );
  useEffect(() => {
    // While the swap runs the estimate stays as it went to the wallet
    if (!isIdle) {
      return;
    }
    const now = Date.now();
    const leftQuotes = leftQuotesRef.current;
    leftQuotes.forEach((entry, key) => {
      if (now - entry.at > TAKE_BACK_MS) {
        leftQuotes.delete(key);
      }
    });
    const shown = quoteStateRef.current;
    if (
      shown.scope === quoteScope &&
      shown.quote &&
      shown.amount &&
      shown.amount !== amount
    ) {
      leftQuotes.set(quoteCacheKey(shown.amount), {
        quote: shown.quote,
        at: now,
        expiresAt: shown.expiresAt,
      });
    }
    if (!canQuote) {
      setQuoteState(NO_QUOTE);
      return;
    }
    if (
      shown.scope === quoteScope &&
      shown.amount === amount &&
      shown.attempt === previewAttempt &&
      !shown.isLoading
    ) {
      return;
    }
    const left = leftQuotes.get(quoteCacheKey(amount));
    if (left) {
      leftQuotes.delete(quoteCacheKey(amount));
      setQuoteState({
        scope: quoteScope,
        amount,
        quote: left.quote,
        expiresAt: left.expiresAt,
        attempt: previewAttempt,
        isLoading: false,
      });
      return;
    }
    const controller = new AbortController();
    const scopeIsCurrent = quoteScopeGuard.capture();
    const isCurrent = () =>
      !controller.signal.aborted &&
      scopeIsCurrent() &&
      (!requiresExternalOwner || Boolean(externalOwner?.isCurrent()));
    const previous =
      shown.scope === quoteScope && shown.amount === amount ? shown : undefined;
    setQuoteState({
      scope: quoteScope,
      amount,
      quote: previous?.quote,
      expiresAt: previous?.expiresAt,
      reason: previous?.reason === 'unknown' ? 'unknown' : undefined,
      quoteIssue: undefined,
      isLoading: true,
    });
    const timer = setTimeout(() => {
      fetchEarnSwapQuote({
        ...quoteTokensRef.current,
        amount,
        account,
        toAccount,
        signal: controller.signal,
        distinguishQuoteErrors: true,
        standalone: isBridgeStep,
        transferLimits: isBridgeStep ? transferLimits : undefined,
      })
        .then((quote) => {
          if (!isCurrent()) return;
          setQuoteState({
            scope: quoteScope,
            amount,
            quote,
            expiresAt: getQuoteDeadline(quote),
            attempt: previewAttempt,
            isLoading: false,
          });
        })
        .catch((error: unknown) => {
          if (!isCurrent()) return;
          const swapError = error instanceof EarnSwapError ? error : undefined;
          if (swapError?.reason === 'cancelled') return;
          setQuoteState({
            scope: quoteScope,
            amount,
            attempt: previewAttempt,
            isLoading: false,
            reason: swapError?.reason ?? 'unknown',
            quoteIssue: swapError?.quoteIssue,
          });
        });
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    account,
    amount,
    canQuote,
    externalOwner,
    isBridgeStep,
    isIdle,
    previewAttempt,
    quoteScope,
    quoteCacheKey,
    quoteScopeGuard,
    requiresExternalOwner,
    toAccount,
    transferLimits,
  ]);
  // A quote moved off, taken back from the frame its amount is typed again
  const leftQuote = ownerReady
    ? leftQuotesRef.current.get(quoteCacheKey(amount))
    : undefined;
  const takenBackQuote =
    hasAmount && leftQuote && Date.now() - leftQuote.at <= TAKE_BACK_MS
      ? leftQuote.quote
      : undefined;
  const quote =
    quoteState.amount === amount ? quoteState.quote : takenBackQuote;
  const quoteDeadline =
    quoteState.amount === amount ? quoteState.expiresAt : leftQuote?.expiresAt;
  const [, setQuoteExpiryTick] = useState(0);
  useEffect(() => {
    if (!isIdle || quoteDeadline === undefined) return undefined;
    const remaining = quoteDeadline - Date.now();
    if (remaining <= 0) return undefined;
    const timer = setTimeout(
      () => setQuoteExpiryTick((tick) => tick + 1),
      remaining,
    );
    return () => clearTimeout(timer);
  }, [isIdle, quoteDeadline]);
  const isQuoteExpired =
    quoteDeadline !== undefined && Date.now() >= quoteDeadline;
  const isRefreshingQuote = Boolean(
    quoteState.amount === amount &&
    quoteState.isLoading &&
    (quoteState.expiresAt !== undefined || quoteState.reason === 'unknown'),
  );
  const isQuoting =
    isIdle &&
    canQuote &&
    !quote &&
    (quoteState.amount !== amount || quoteState.reason === undefined);
  const hasNoRoute =
    isIdle &&
    canQuote &&
    quoteState.amount === amount &&
    !quoteState.isLoading &&
    quoteState.reason !== undefined;
  const activeQuoteIssue =
    hasNoRoute && !quote && quoteState.attempt === previewAttempt
      ? quoteState.quoteIssue
      : undefined;

  const depositDecimals = Math.min(
    depositToken.decimals,
    depositToken.inputDecimals ?? depositToken.decimals,
  );
  const depositAmount = useMemo(
    () => getEarnSwapDepositPreviewAmount(quote?.toAmount, depositDecimals),
    [depositDecimals, quote?.toAmount],
  );
  // The last estimate stays (dimmed) while the next amount is quoted, and the
  // rows keep its figures until the new ones are in
  const lastDepositRef = useRef('');
  // What was last on screen: the estimate on the line under the box, the
  // estimate the provider's figures were for (Pendle's line, as the red
  // line can stand in its place, and the rows), the market's answer
  const lineShownDepositRef = useRef('');
  const lineShownSummaryAmountRef = useRef<string | undefined>(undefined);
  const shownSummaryAmountRef = useRef<string | undefined>(undefined);
  const shownLendingAmountRef = useRef<string | undefined>(undefined);
  // The provider's answer whose figures are on screen
  const shownSummaryRef = useRef<IDepositSummary | undefined>(undefined);
  const summarySettledRef = useRef(false);
  const lendingShowedDashesRef = useRef(false);
  // Emptied: what was on screen stays a moment (the figures dimmed, or the
  // placeholders of an estimate on its way), so a digit deleted and typed
  // again is a change rather than a blink or a restart; left empty, dashes
  // together, and the next amount starts from placeholders. A route's
  // dashes have nothing to keep
  const wasAmountRef = useRef(hasAmount);
  const wasNoRouteRef = useRef(false);
  const isEmptiedRef = useRef(false);
  const depositScope = JSON.stringify([quoteScope, depositDecimals]);
  const displayedScopeRef = useRef(depositScope);
  if (displayedScopeRef.current !== depositScope) {
    displayedScopeRef.current = depositScope;
    lastDepositRef.current = '';
    lineShownDepositRef.current = '';
    wasAmountRef.current = hasAmount;
    wasNoRouteRef.current = false;
    isEmptiedRef.current = false;
  }
  const summaryScopeKey = JSON.stringify([
    depositScope,
    summaryRequest ?? null,
  ]);
  const displayedSummaryScopeRef = useRef(summaryScopeKey);
  if (displayedSummaryScopeRef.current !== summaryScopeKey) {
    displayedSummaryScopeRef.current = summaryScopeKey;
    lineShownSummaryAmountRef.current = undefined;
    shownSummaryAmountRef.current = undefined;
    shownLendingAmountRef.current = undefined;
    shownSummaryRef.current = undefined;
    summarySettledRef.current = false;
    lendingShowedDashesRef.current = false;
  }
  if (wasAmountRef.current !== hasAmount) {
    wasAmountRef.current = hasAmount;
    isEmptiedRef.current = !hasAmount && !wasNoRouteRef.current;
  }
  wasNoRouteRef.current = hasNoRoute;
  const [, setSettleTick] = useState(0);
  // Each key typed into it while it still has no amount (the zeros of
  // "0.0003") keeps what was on screen a moment more: dashes come with a
  // pause, not mid-word
  useEffect(() => {
    if (hasAmount) {
      return undefined;
    }
    if (!isEmptiedRef.current) {
      leftQuotesRef.current.clear();
      return undefined;
    }
    const timer = setTimeout(() => {
      isEmptiedRef.current = false;
      leftQuotesRef.current.clear();
      setSettleTick((tick) => tick + 1);
    }, EARN_EMPTIED_HOLD_MS);
    return () => clearTimeout(timer);
  }, [hasAmount, typedAmount]);
  const isEmptySettling = !hasAmount && isEmptiedRef.current;
  if (depositAmount) {
    lastDepositRef.current = depositAmount;
  } else if (!isQuoting && !isEmptySettling) {
    lastDepositRef.current = '';
  }
  const shownDeposit = depositAmount || lastDepositRef.current;
  // The line's figure: an estimate made while the red line stood in its
  // place (over the balance) was never on screen, so coming back the line
  // waits for the next one with a placeholder rather than showing that one,
  // dimmed, as the last
  const lineDeposit =
    (Boolean(depositAmount) && !isQuoting) ||
    shownDeposit === lineShownDepositRef.current
      ? shownDeposit
      : '';
  if (lineDeposit && !isInsufficient) {
    lineShownDepositRef.current = lineDeposit;
  }
  const payFiat = hasAmount
    ? toFiat(amountValue.times(payToken.priceUsd).toFixed())
    : '';
  const isQuoteOwnerCurrent = useCallback(
    () => !requiresExternalOwner || Boolean(externalOwner?.isCurrent()),
    [externalOwner, requiresExternalOwner],
  );
  const answeredSummary = useDepositSummary({
    networkId,
    request: summaryRequest,
    amount: shownDeposit,
    isDisabled,
    scopeKey: summaryScopeKey,
    isOwnerCurrent: isQuoteOwnerCurrent,
    allowSharedCache: !requiresExternalOwner,
  });
  // An answer shows when it is for this amount's estimate, or is the one on
  // screen (dimmed while the next is worked out). One for an earlier
  // estimate that was never on screen (it came in after the amount
  // changed, or under the red line) doesn't take that one's place: the
  // figures on screen stay, dimmed, until this amount's replace them, as
  // the market's rows do. With none on screen, placeholders
  const answeredAmount = answeredSummary.stakingAmount;
  const keptSummary = shownSummaryRef.current;
  const canShowAnswered =
    (Boolean(depositAmount) && answeredAmount === depositAmount) ||
    (answeredAmount !== undefined &&
      answeredAmount === shownSummaryAmountRef.current);
  const depositSummary =
    !canShowAnswered &&
    keptSummary?.stakingAmount !== undefined &&
    keptSummary.stakingAmount === shownSummaryAmountRef.current
      ? {
          ...answeredSummary,
          staking: keptSummary.staking,
          stakingAmount: keptSummary.stakingAmount,
          isStakingFailed: keptSummary.isStakingFailed,
        }
      : answeredSummary;
  const summaryAmount = depositSummary.stakingAmount;
  const isSummaryCurrent =
    Boolean(depositAmount) && summaryAmount === depositAmount;
  const canShowSummary =
    isSummaryCurrent ||
    (summaryAmount !== undefined &&
      summaryAmount === shownSummaryAmountRef.current);
  const canShowLineSummary =
    isSummaryCurrent ||
    (summaryAmount !== undefined &&
      summaryAmount === lineShownSummaryAmountRef.current);
  const lendingAmount = depositSummary.lendingAmount;
  // Left empty, dashes: nothing of the last amount's is on screen any more,
  // so its answer can't come back as the one shown
  if (!hasAmount && !isEmptySettling) {
    shownLendingAmountRef.current = undefined;
  }
  const canShowLending =
    lendingAmount !== undefined &&
    (lendingAmount === shownLendingAmountRef.current ||
      (shownDeposit
        ? Boolean(depositAmount) && lendingAmount === depositAmount
        : lendingAmount === '0'));
  if (canShowLending) {
    shownLendingAmountRef.current = lendingAmount;
  }

  // With no card to ask for: a year at the provider's rate, in the token
  // deposited and in money. For the estimate shown, so the last one's stays
  // (dimmed) while the next amount is quoted, as the other figures do
  const rewards = useMemo(() => {
    if (summaryRequest || !shownDeposit || !apr || apr <= 0) {
      return undefined;
    }
    const tokens = new BigNumber(shownDeposit).times(apr).div(100);
    return {
      amount: tokens.toFixed(),
      fiat: toFiat(tokens.times(depositToken.priceUsd).toFixed()),
    };
  }, [apr, depositToken.priceUsd, shownDeposit, summaryRequest, toFiat]);

  // The wallet's confirm for the swap, as the Swap page sends one (with an
  // approval in the same confirm): what went out, nothing when rejected
  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId: fromAccountId,
    networkId: fromNetworkId,
  });
  // In the Swap history, as any swap: the in-app notice follows it to the end
  const recordSwap = useCallback(
    async (
      txId: string,
      prepared: IEarnSwapPrepared,
      sent?: ISendTxOnSuccessData,
    ) => {
      await persistEarnSwapHistory({
        txId,
        swapInfo: prepared.execution.swapInfo,
        sent,
        currencyInfo,
      });
    },
    [currencyInfo],
  );

  const runRef = useRef<AbortController | undefined>(undefined);
  // A run belongs to the funding scope it started in (accounts, tokens,
  // provider, external owner). Once that changes it stops and the form is
  // idle again: its own later steps keep to the scope they captured
  const runScope = JSON.stringify([fundingKey, ownerScope]);
  useEffect(
    () => () => {
      const run = runRef.current;
      if (!run) return;
      // A press in the next scope starts its own run; the registry keeps a
      // funding still held by this one from starting twice
      runRef.current = undefined;
      run.abort();
      releaseStartHold(run);
      dispatch({ type: 'stop' });
    },
    [releaseStartHold, runScope],
  );
  useEffect(() => {
    if (runRef.current && isPaymentIntentCurrent?.() === false) {
      const activeRun = runRef.current;
      activeRun.abort();
      releaseStartHold(activeRun);
      dispatch({ type: 'stop' });
    }
  }, [isPaymentIntentCurrent, releaseStartHold]);
  const onSwappedRef = useRef(onSwapped);
  useLayoutEffect(() => {
    onSwappedRef.current = onSwapped;
  }, [onSwapped]);
  const handleStart = useCallback(async () => {
    if (
      !account ||
      !landingAccount ||
      !fundingKey ||
      runRef.current ||
      isPaymentIntentCurrent?.() === false
    ) {
      return;
    }
    const run = new AbortController();
    runRef.current = run;
    activeStartHoldRef.current = run;
    setIsStartPending(true);
    const finishAttempt = () => {
      if (runRef.current === run) runRef.current = undefined;
      releaseStartHold(run);
    };
    try {
      const fundingIsCurrent = fundingScope.capture();
      const isCurrent = () =>
        fundingIsCurrent() &&
        (isPaymentIntentCurrent?.() ?? true) &&
        (!requiresExternalOwner || Boolean(externalOwner?.isCurrent()));
      // The claim before the send reads storage again, so a read that fails
      // here goes on with what is on screen
      let existing = await refreshEarnFunding(fundingKey).catch(
        (error: unknown) => {
          logFundingRecoveryFailure('refreshEarnFunding', networkId, error);
          return getEarnFunding(fundingKey);
        },
      );
      if (
        existing?.status === 'unknown' &&
        existing.swapTxUuid &&
        !isEarnFundingActive(fundingKey)
      ) {
        // A send whose result was lost: found by its uuid, it is the pending
        // swap it is, and nothing new is sent
        existing = await backgroundApiProxy.serviceStaking
          .recoverEarnSwapFunding(fundingKey)
          .then(() => refreshEarnFunding(fundingKey))
          .catch((error: unknown) => {
            logFundingRecoveryFailure(
              'recoverEarnSwapFunding',
              networkId,
              error,
            );
            return existing;
          });
      }
      if (!isCurrent() || run.signal.aborted) {
        return;
      }
      if (existing?.status === 'funded') {
        let step = 'readEarnSwapCredit';
        try {
          const canContinue = () => {
            const current = getEarnFunding(fundingKey);
            return (
              isCurrent() &&
              current?.status === 'funded' &&
              current.txId === existing.txId &&
              current.receivedAmount === existing.receivedAmount
            );
          };

          // Do not resume an old service-only amount without verifying the credit.
          const evidence = await readEarnSwapCredit({
            txId: existing.txId,
            sender: account,
            receiver: landingAccount,
            token: toToken,
          });
          if (!canContinue()) return;
          if (!evidence && isFundingRouteAvailable)
            throw new EarnSwapError('unknown');
          step = 'readEarnSwapBalance';
          const available = await readEarnSwapBalance({
            token: toToken,
            account: landingAccount,
          });
          if (!canContinue()) return;
          let receivedAmount = '0';
          if (evidence?.type === 'credit')
            receivedAmount = BigNumber.min(
              existing.receivedAmount,
              evidence.amount,
            ).toFixed();

          const deposit = getEarnSwapDepositAmount({
            receivedAmount,
            balanceAfter: available,
            decimals: depositToken.inputDecimals ?? depositToken.decimals,
          });
          if (new BigNumber(deposit).gt(0)) {
            step = 'onSwapped';
            onSwappedRef.current({
              amount: deposit,
              balance: available,
              fundingKey,
              fundingTxId: existing.txId,
              funding: { kind: isBridge ? 'bridge' : 'swap', actionLabel },
            });
          } else if (available !== undefined) {
            // Nothing to carry on with: the swap's tokens have left the wallet, or
            // its receipt shows it brought none
            step = 'finishUnquantifiedEarnSwap';
            await finishUnquantifiedEarnSwap({
              scope: fundingKey,
              txId: existing.txId,
              account,
              receiver: landingAccount,
              expectedStatus: 'funded',
              isCurrent: canContinue,
            });
          }
        } catch (error) {
          logFundingRecoveryFailure(step, networkId, error);
          if (isCurrent()) {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
            });
          }
        }
        return;
      }
      // A destination transaction can batch multiple orders, and some outputs
      // can't be proven. Existing records can still be reconciled above
      // without starting another such order.
      if (existing || !supportsSwapFunding || !isFundingRouteAvailable) {
        return;
      }
      const reservation = reserveEarnFunding(fundingKey, { amount });
      if (!reservation) {
        return;
      }
      const { signal } = run;
      const assertCurrent = () => {
        if (
          !isCurrent() ||
          signal.aborted ||
          isFundingAssetCurrent?.() === false
        )
          throw new EarnSwapError('cancelled');
      };
      let confirmationOwnsReservation = false;
      dispatch({ type: 'prepare' });
      try {
        // A fresh quote: the one on screen may be a while old
        const freshQuote = await fetchEarnSwapQuote({
          fromToken,
          toToken,
          amount,
          account,
          toAccount,
          signal,
          distinguishQuoteErrors: true,
          depositQuoteIntl: intl,
        });
        assertCurrent();
        const freshPreview = {
          scope: quoteScope,
          amount,
          quote: freshQuote,
          expiresAt: getQuoteDeadline(freshQuote),
          attempt: previewAttempt,
          isLoading: false,
        };
        const quoteExpectedAmount =
          freshQuote.minToAmount || freshQuote.toAmount || '0';
        const mayProceed =
          !beforeSwap ||
          (await beforeSwap(quoteExpectedAmount, freshQuote.toAmount));
        assertCurrent();
        if (!mayProceed) {
          await reservation.release();
          dispatch({ type: 'stop' });
          return;
        }
        const prepared = await prepareEarnSwap({
          quote: freshQuote,
          fromToken,
          toToken,
          amount,
          account,
          toAccount,
        });
        assertCurrent();
        const builtResult = prepared.buildRes?.result;
        if (beforeSwap && builtResult) {
          const builtToAmount = builtResult.toAmount || freshQuote.toAmount;
          const builtExpectedAmount =
            builtResult.minToAmount || builtToAmount || '0';
          if (
            builtExpectedAmount !== quoteExpectedAmount ||
            builtToAmount !== freshQuote.toAmount
          ) {
            const mayUseBuilt = await beforeSwap(
              builtExpectedAmount,
              builtToAmount,
            );
            assertCurrent();
            if (!mayUseBuilt) {
              await reservation.release();
              dispatch({ type: 'stop' });
              return;
            }
          }
        }
        setQuoteState(freshPreview);
        dispatch({ type: 'confirm' });
        let activePrepared = prepared;
        let monitor: Promise<void> | undefined;
        let resolveConfirmClosed!: () => void;
        const confirmClosed = new Promise<void>((resolve) => {
          resolveConfirmClosed = resolve;
        });
        const swapRecovery = createEarnSwapRecovery({
          prepared: activePrepared,
          currencyInfo,
        });
        confirmationOwnsReservation = true;
        let sent: Awaited<ReturnType<typeof confirmEarnSwap>>;
        try {
          sent = await confirmEarnSwap({
            prepared: activePrepared,
            fundingKey,
            reservation,
            isCurrent,
            isSendCurrent: isFundingAssetCurrent,
            signal,
            navigateToConfirm: navigationToTxConfirm,
            swapRecovery,
            onPreparedChange: (nextPrepared) => {
              activePrepared = nextPrepared;
            },
            reviewDialog: {
              intl,
              currencyInfo,
              currencyMap,
              useGasAccountByDefault,
              rebuildPrepared: async (slippagePercentage) => {
                assertCurrent();
                const rebuiltPrepared = await prepareEarnSwap({
                  quote: freshQuote,
                  fromToken,
                  toToken,
                  amount,
                  account,
                  toAccount,
                  slippageOverride: slippagePercentage,
                });
                assertCurrent();
                const rebuiltResult = rebuiltPrepared.buildRes.result;
                const mayUseRebuilt =
                  !beforeSwap ||
                  (await beforeSwap(
                    rebuiltResult.minToAmount ||
                      rebuiltResult.toAmount ||
                      freshQuote.toAmount ||
                      '0',
                    rebuiltResult.toAmount || freshQuote.toAmount,
                  ));
                assertCurrent();
                if (!mayUseRebuilt) {
                  const blockedError = new EarnSwapError('unsupported');
                  blockedError.autoToast = false;
                  throw blockedError;
                }
                return {
                  prepared: rebuiltPrepared,
                  swapRecovery: createEarnSwapRecovery({
                    prepared: rebuiltPrepared,
                    currencyInfo,
                  }),
                };
              },
            },
            onAccepted: async (txId, accepted) => {
              // Persist history even if this view has already been abandoned.
              await recordSwap(txId, activePrepared, accepted).catch(() => {
                throw new EarnSwapError('unknown');
              });
              if (!accepted || !isCurrent() || signal.aborted) return;
              dispatch({ type: 'sent' });
              monitor = (async () => {
                const { receivedAmount } = await waitForEarnSwap({
                  txId,
                  prepared: activePrepared,
                  toToken,
                  account,
                  toAccount,
                  signal,
                });
                if (!receivedAmount) {
                  // Landed with no amount to carry on with: its tokens are in
                  // the wallet, for the deposit form to take as any balance
                  await finishUnquantifiedEarnSwap({
                    scope: fundingKey,
                    txId,
                    account,
                    receiver: landingAccount,
                    isCurrent,
                  });
                  await confirmClosed;
                  if (isCurrent()) dispatch({ type: 'stop' });
                  return;
                }
                const balanceAfter = await waitForEarnSwapBalance({
                  token: toToken,
                  atLeast: receivedAmount,
                  account: landingAccount,
                  signal,
                });
                const deposit = getEarnSwapDepositAmount({
                  receivedAmount,
                  balanceAfter,
                  decimals: depositToken.inputDecimals ?? depositToken.decimals,
                });
                if (!new BigNumber(deposit).gt(0))
                  throw new EarnSwapError('unknown');
                await reservation.markFunded(deposit);
                const funded = getEarnFunding(fundingKey);
                if (funded?.status !== 'funded' || funded.txId !== txId) {
                  throw new EarnSwapError('unknown');
                }
                await confirmClosed;
                if (isCurrent()) {
                  dispatch({
                    type: 'landed',
                    amount: deposit,
                    balance: balanceAfter,
                  });
                  onSwappedRef.current({
                    amount: deposit,
                    balance: balanceAfter,
                    fundingKey,
                    fundingTxId: txId,
                    funding: {
                      kind: isBridge ? 'bridge' : 'swap',
                      actionLabel,
                    },
                  });
                }
              })().catch(async (error: unknown) => {
                let reason =
                  error instanceof EarnSwapError ? error.reason : 'unknown';
                if (
                  error instanceof EarnSwapError &&
                  error.reason === 'failed'
                ) {
                  try {
                    await releaseEarnFunding(fundingKey, txId);
                  } catch {
                    reason = 'unknown';
                  }
                }
                await confirmClosed;
                if (!isCurrent()) return;
                dispatch({ type: 'stop' });
                const messageId = SWAP_ERROR_MESSAGE[reason];
                if (messageId)
                  Toast.error({ title: intl.formatMessage({ id: messageId }) });
              });
            },
          });
        } finally {
          resolveConfirmClosed();
        }
        if (!sent) {
          if (isCurrent()) dispatch({ type: 'stop' });
          return;
        }
        await monitor;
      } catch (error: unknown) {
        if (!confirmationOwnsReservation) {
          try {
            await reservation.release();
          } catch {
            if (isCurrent()) {
              dispatch({ type: 'stop' });
              Toast.error({
                title: intl.formatMessage({
                  id: ETranslations.global_an_error_occurred,
                }),
              });
            }
            return;
          }
        }
        if (!isCurrent() || signal.aborted) {
          return;
        }
        dispatch({ type: 'stop' });
        // Errors the swap service raised have shown their own toast
        if ((error as IOneKeyError | undefined)?.autoToast) {
          return;
        }
        if (error instanceof EarnFundingUnavailableError) {
          // A swap of this deposit is already on its way: the form shows it
          void refreshEarnFunding(fundingKey).catch((refreshError: unknown) =>
            logFundingRecoveryFailure(
              'refreshEarnFunding',
              networkId,
              refreshError,
            ),
          );
          return;
        }
        if (
          error instanceof EarnSwapError &&
          error.quoteIssue &&
          quoteScopeGuard.isCurrent()
        ) {
          const issue = error.quoteIssue;
          const issueReason = error.reason;
          setQuoteState((current) => {
            if (
              current.scope !== quoteScope ||
              current.amount !== amount ||
              current.attempt !== previewAttempt
            ) {
              return current;
            }
            return {
              scope: quoteScope,
              amount,
              attempt: previewAttempt,
              isLoading: false,
              reason: issueReason,
              quoteIssue: issue,
            };
          });
          return;
        }
        const reason: IEarnSwapReason =
          error instanceof EarnSwapError ? error.reason : 'failed';
        if (reason === 'expired') {
          // The route lapsed while the wallet held it (a slow hardware
          // confirm): its quote with it, so the button asks for a fresh one
          const expiresAt = Date.now();
          setQuoteState((state) =>
            state.scope === quoteScope && state.amount === amount
              ? { ...state, expiresAt }
              : state,
          );
        }
        const messageId = SWAP_ERROR_MESSAGE[reason];
        if (messageId) {
          Toast.error({
            title: intl.formatMessage({ id: messageId }),
            message:
              error instanceof EarnSwapError && error.message !== reason
                ? error.message
                : undefined,
          });
        }
      }
    } finally {
      finishAttempt();
    }
  }, [
    account,
    actionLabel,
    amount,
    beforeSwap,
    supportsSwapFunding,
    currencyInfo,
    currencyMap,
    navigationToTxConfirm,
    networkId,
    depositToken.decimals,
    depositToken.inputDecimals,
    fromToken,
    fundingKey,
    fundingScope,
    isBridge,
    isFundingRouteAvailable,
    isFundingAssetCurrent,
    isPaymentIntentCurrent,
    externalOwner,
    requiresExternalOwner,
    intl,
    landingAccount,
    recordSwap,
    releaseStartHold,
    previewAttempt,
    quoteScope,
    quoteScopeGuard,
    toAccount,
    toToken,
    useGasAccountByDefault,
  ]);

  const [isReconciling, setIsReconciling] = useState(false);
  const reconcileRef = useRef(new Set<string>());
  const currentFundingKeyRef = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    currentFundingKeyRef.current = fundingKey;
    return () => {
      if (currentFundingKeyRef.current === fundingKey) {
        currentFundingKeyRef.current = undefined;
      }
    };
  }, [fundingKey]);
  useEffect(() => {
    setIsReconciling(reconcileRef.current.has(fundingKey));
  }, [fundingKey]);
  const handleReconcile = useCallback(async () => {
    if (
      !fundingKey ||
      !account ||
      reconcileRef.current.has(fundingKey) ||
      isPaymentIntentCurrent?.() === false
    )
      return;
    reconcileRef.current.add(fundingKey);
    const fundingIsCurrent = fundingScope.capture();
    const isCurrent = () =>
      fundingIsCurrent() && (isPaymentIntentCurrent?.() ?? true);
    setIsReconciling(true);
    try {
      const current = await refreshEarnFunding(fundingKey);
      if (
        !isCurrent() ||
        (current?.status !== 'submitted' &&
          !(
            current?.status === 'unknown' &&
            current.swapTxUuid &&
            current.swapRecovery
          ))
      )
        return;
      await reconcileEarnSwapFunding({
        scope: fundingKey,
        fromToken,
        toToken,
        account,
        toAccount,
      });
    } catch {
      if (isCurrent())
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
    } finally {
      reconcileRef.current.delete(fundingKey);
      if (currentFundingKeyRef.current === fundingKey) setIsReconciling(false);
    }
  }, [
    account,
    fromToken,
    fundingKey,
    fundingScope,
    intl,
    isPaymentIntentCurrent,
    toAccount,
    toToken,
  ]);
  // Short of the amount, or of the swap's network fee: the ways to bring the
  // rest in, over the button that runs them (WAYS-01, WAYS-02). Every
  // non-native layout has them; the phone's come with its own forms
  const formActionPlacement = useContext(EarnFormActionPlacementContext);
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  const footRowInset = useEarnFootRowInset(Boolean(isInModalContext));
  // The fee of the step the button runs (the swap), as the window's supply
  // form shows its own over the button (D233)
  const showsFeeRow = isWide && typeof formActionPlacement === 'number';
  const canFundAsset = fundingAssetGuard?.available !== false;
  const supportsWays =
    (isEarnDesktopDesignPlatform() || isPhoneSheet) &&
    isIdle &&
    (isSwappable || isBridgeStep) &&
    !isDisabled &&
    !retainedFunding &&
    !footerActionOverride;
  const swapFee = quote ? getEarnSwapFee(quote) : undefined;
  const swapFeeValue = swapFee === undefined ? undefined : String(swapFee);
  // A swap the service marks gas-free costs a OneKey wallet nothing, as the
  // Swap page shows it; never short then
  const isSwapFeeFree =
    Boolean(quote?.fee?.isFreeNetworkFee) &&
    !accountUtils.isExternalAccount({ accountId: fromAccountId });
  const canEstimateFee =
    isSwappable &&
    shouldEstimateEarnFee({
      amount: hasAmount ? amount : undefined,
      isInsufficientBalance: isInsufficient,
    });
  // Read only where the fee row shows: the payer's coin balance is asked
  // for nowhere else
  const checksFee = supportsWays && canFundAsset && showsFeeRow;
  const feeShortfall = useEarnFeeShortfall({
    accountId: checksFee ? account?.accountId : undefined,
    networkId: checksFee ? account?.networkId : undefined,
    feePayerAddress: checksFee ? account?.address : undefined,
    feeFiatValue: swapFeeValue,
    // Paid in the network's coin, the amount comes out of it too
    reservedNativeAmount: payToken.token.isNative ? amount : undefined,
    isSponsored: isSwapFeeFree,
    enabled: checksFee && canEstimateFee,
  });
  const feeShortReason = useEarnFeeShortReason(feeShortfall.feeShortfall);
  // Pay with on another network pays the whole amount (12-10): all of it
  // goes across to the offer's token there, whatever that network holds
  // already, then the offer's own form deposits what landed. The need is
  // on the offer's network, the typed amount in its token's units
  const landingToken = useMemo<IToken>(
    () => ({
      address: depositToken.address,
      decimals: depositToken.decimals,
      isNative: depositToken.isNative,
      symbol: depositToken.symbol,
      name: depositToken.name ?? depositToken.symbol,
      logoURI: depositToken.logoURI,
    }),
    [
      depositToken.address,
      depositToken.decimals,
      depositToken.isNative,
      depositToken.logoURI,
      depositToken.name,
      depositToken.symbol,
    ],
  );
  const landedBalance =
    payTokens?.find((item) => item.isDepositToken)?.amount ?? '0';
  const priceBridgeStepAmount = isBridgeStep
    ? getEarnBridgeStepAmount({
        amount,
        paySymbol: payToken.token.symbol,
        payPriceUsd: payToken.priceUsd,
        depositSymbol: depositToken.symbol,
        depositPriceUsd: depositToken.priceUsd,
      })
    : undefined;
  const liveQuotedDeposit = depositAmount || undefined;
  const transferCapAmount =
    priceBridgeStepAmount && liveQuotedDeposit
      ? BigNumber.maximum(priceBridgeStepAmount, liveQuotedDeposit).toFixed()
      : (priceBridgeStepAmount ?? liveQuotedDeposit);
  // Keep a positive need amount once a transfer is sent or resumed, even when
  // the paying balance drops to 0 or USD prices are unavailable in another
  // display currency (CNY/EUR)
  const bridgeStepAmount =
    transferCapAmount ?? (isBridgeStep && hasAmount ? amount : undefined);
  // Pay with's token holds the amount: the payment goes across. Short of
  // it, that token comes in first, on its own network (P443). Short by this
  // very payment, sent before the window closed, it stays on it (12-10)
  const isTransfer =
    isBridgeStep &&
    (!isInsufficient ||
      (hasAmount &&
        isEarnTransferSent({
          need: { networkId, accountId, token: landingToken },
          source: payToken,
          fromAmount: amount,
        })));
  // A pending transfer must remain observable even if the vault no longer
  // accepts the token. Only an eligible asset can start another payment.
  const canUseWays = supportsWays && (canFundAsset || isTransfer);
  const balanceNeed = useMemo(() => {
    if (isTransfer) {
      return bridgeStepAmount
        ? buildEarnTransferNeed({
            token: landingToken,
            networkId,
            accountId,
            walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
            priceUsd: depositToken.priceUsd,
            amount: bridgeStepAmount,
            balance: landedBalance,
          })
        : undefined;
    }
    return account
      ? buildEarnBalanceNeed({
          token: payToken.token,
          networkId: account.networkId,
          accountId: account.accountId,
          walletId: accountUtils.getWalletIdFromAccountId({
            accountId: account.accountId,
          }),
          priceUsd: payToken.priceUsd,
          amount: hasAmount ? amount : '0',
          balance: payToken.amount,
        })
      : undefined;
  }, [
    account,
    accountId,
    amount,
    bridgeStepAmount,
    depositToken.priceUsd,
    hasAmount,
    isTransfer,
    landedBalance,
    landingToken,
    networkId,
    payToken.amount,
    payToken.priceUsd,
    payToken.token,
  ]);
  // Not the deposit token: Pay with pays with it directly, where a swap to
  // the paying token would only be swapped back. The payment across brings
  // in what Pay with picked
  const waySources = useMemo(
    () =>
      isTransfer
        ? [payToken]
        : (payTokens ?? [payToken]).filter((item) => !item.isDepositToken),
    [isTransfer, payToken, payTokens],
  );
  const wayPick = useEarnWaysNeed({
    balanceNeed,
    feeNeed: feeShortfall.need,
    isFeeShort: feeShortfall.isFeeShort,
  });
  // Exactly what was typed, from what Pay with picked
  const transfer = useMemo(
    () =>
      isTransfer && hasAmount
        ? { source: payToken, fromAmount: amount }
        : undefined,
    [amount, hasAmount, isTransfer, payToken],
  );
  // The whole payment, sent from this form (12-11, sendEarnTransfer): the
  // press goes to the wallet's own confirmation, with no Swap page between
  const beforeTransferRef = useRef(beforeTransfer);
  beforeTransferRef.current = beforeTransfer;
  const sendTransfer = useCallback<IEarnWaysSendTransfer>(
    async (way, { onBroadcast }) => {
      const sendAmount = way.fromAmount;
      if (!account || !sendAmount || (isBridge && !toAccount)) return false;
      const quoteIsCurrent = quoteScopeGuard.capture();
      const isSendCurrent = () =>
        isBridgeStep &&
        quoteIsCurrent() &&
        (isFundingAssetCurrent?.() ?? true) &&
        (isPaymentIntentCurrent?.() ?? true) &&
        (!requiresExternalOwner || Boolean(externalOwner?.isCurrent()));
      try {
        return await sendEarnTransfer({
          amount: sendAmount,
          fromToken,
          toToken,
          account,
          toAccount,
          currencyInfo,
          navigateToConfirm: navigationToTxConfirm,
          isCurrent: isSendCurrent,
          beforeSend: beforeTransferRef.current,
          transferLimits,
          // What the wallet is asked to confirm is what the form shows: the
          // fresh quote takes the place of the one on screen, which may be
          // a while old
          onQuote: (freshQuote) => {
            if (sendAmount === amount)
              setQuoteState({
                scope: quoteScope,
                amount: sendAmount,
                quote: freshQuote,
                expiresAt: getQuoteDeadline(freshQuote),
                attempt: previewAttempt,
                isLoading: false,
              });
          },
          onBroadcast,
          reviewDialog: {
            intl,
            currencyInfo,
            currencyMap,
            useGasAccountByDefault,
          },
        });
      } catch (error: unknown) {
        if (!isSendCurrent()) return false;
        // Errors the swap service raised have shown their own toast
        if ((error as IOneKeyError | undefined)?.autoToast) return false;
        const reason =
          error instanceof EarnSwapError ? error.reason : 'unknown';
        const messageId = SWAP_ERROR_MESSAGE[reason];
        if (messageId)
          Toast.error({ title: intl.formatMessage({ id: messageId }) });
        return false;
      }
    },
    [
      account,
      amount,
      externalOwner,
      fromToken,
      intl,
      isBridge,
      isPaymentIntentCurrent,
      isFundingAssetCurrent,
      currencyInfo,
      currencyMap,
      navigationToTxConfirm,
      previewAttempt,
      isBridgeStep,
      quoteScope,
      quoteScopeGuard,
      requiresExternalOwner,
      toAccount,
      toToken,
      transferLimits,
      useGasAccountByDefault,
    ],
  );
  const ways = useEarnWays({
    need: canUseWays ? wayPick.need : undefined,
    purpose: wayPick.purpose,
    sources: waySources,
    pairOutsideWays: true,
    transfer: wayPick.purpose === 'balance' ? transfer : undefined,
    sendTransfer,
    refresh:
      wayPick.purpose === 'balance' ? onRefreshBalance : feeShortfall.refresh,
    isCurrent: () =>
      (isPaymentIntentCurrent?.() ?? true) &&
      (!requiresExternalOwner || Boolean(externalOwner?.isCurrent())),
    verifyCurrent: requiresExternalOwner
      ? externalOwner?.verifyCurrent
      : undefined,
    enabled: canUseWays,
  });
  // While the ways have the button it runs the way picked, and says so
  const waysButton = canUseWays && ways.active ? ways.button : undefined;
  const isFeeShort = checksFee && feeShortfall.isFeeShort;
  // The payment on its way, or landed: Pay with and the amount hold still
  const isTransferRunning =
    isTransfer && (ways.phase === 'funding' || ways.phase === 'added');
  const isPaySourceHeld =
    isTransferRunning ||
    isStartPending ||
    !isIdle ||
    isReconciling ||
    retainedFunding?.status === 'funded';
  const onTransferHoldRef = useRef(onTransferHold);
  onTransferHoldRef.current = onTransferHold;
  const heldPayTokenRef = useRef(payToken);
  heldPayTokenRef.current = payToken;
  useLayoutEffect(() => {
    setTransferHeld(isPaySourceHeld);
    onTransferHoldRef.current?.(
      isPaySourceHeld ? heldPayTokenRef.current : undefined,
    );
  }, [isPaySourceHeld]);
  // A form gone (another offer, the window closed) lets go of it
  useLayoutEffect(() => () => onTransferHoldRef.current?.(undefined), []);
  const onBridgeLandedRef = useRef(onBridgeLanded);
  onBridgeLandedRef.current = onBridgeLanded;
  // What the payment brought, from its landing until Pay with takes it
  const [landedTransfer, setLandedTransfer] = useState<{
    amount: string;
    cap?: string;
  }>();
  useEffect(() => {
    if (isTransfer && ways.phase === 'added' && ways.landed)
      setLandedTransfer({
        amount: ways.landed,
        cap: isBridge
          ? transferCapAmount
          : (ways.landedOrderAmount ?? transferCapAmount),
      });
  }, [
    isBridge,
    isTransfer,
    transferCapAmount,
    ways.landed,
    ways.landedOrderAmount,
    ways.phase,
  ]);
  // Once it has shown as added, Pay with takes the money on the offer's
  // network with what came: no more than was sent, in the deposit's
  // decimals (the two-step table)
  useEffect(() => {
    if (!landedTransfer || ways.phase === 'added') return;
    setLandedTransfer(undefined);
    if (isPaymentIntentCurrent?.() === false) return;
    const sent = new BigNumber(landedTransfer.cap ?? '');
    let next = new BigNumber(landedTransfer.amount);
    if (sent.isFinite() && sent.gt(0) && next.gt(sent)) next = sent;
    next = next.decimalPlaces(depositDecimals, BigNumber.ROUND_DOWN);
    if (next.gt(0)) onBridgeLandedRef.current?.(next.toFixed());
  }, [depositDecimals, isPaymentIntentCurrent, landedTransfer, ways.phase]);
  // Landed, until Pay with takes it: the button stays as added
  const isHandingOver = Boolean(landedTransfer) && ways.phase !== 'added';
  const isBusy = !isIdle || isReconciling;
  // The window around the form holds still meanwhile
  useReportEarnFormRunning(isBusy);
  // Nothing to change while the swap runs, or while the provider is off
  const isLocked =
    isBusy || Boolean(isDisabled) || Boolean(retainedFunding) || isTransferHeld;
  // The Earn window keeps what the box shows for the next protocol's loading
  // form (QA 054)
  const payBoxTitle = intl.formatMessage({ id: ETranslations.global_pay });
  useEarnAmountBoxCarry(
    isLocked
      ? undefined
      : {
          title: payBoxTitle,
          tokenSymbol: payToken.token.symbol,
          tokenImageUri: payToken.token.logoURI,
          networkImageUri: network?.logoURI,
          hasTokenPicker: true,
          fiatValue: payFiat,
          currency: currencyInfo.symbol,
          balance: payToken.amount,
        },
  );
  // Pendle's line (the PT bought) comes with its own quote, after the swap's:
  // the button waits for it, as a vault's waits for its line, so it never
  // lights up beside a placeholder. An answer without a figure (an amount
  // too small for the market, or a failed quote) leaves the line a dash and
  // the button off: the buy after the swap would have nothing to go on
  const isPendleLineComing =
    summaryRequest?.kind === 'pendle' &&
    Boolean(depositAmount) &&
    depositSummary.stakingAmount !== depositAmount;
  const isPendleLineMissing =
    summaryRequest?.kind === 'pendle' &&
    !new BigNumber(
      earnUtils.extractAmountFromText(
        depositSummary.staking?.receive?.description,
      ),
    ).gt(0);
  // Nor beside a vault's or a market's figures still on their way for this
  // estimate; an answer that fails lets it go, its rows going to dashes
  const isSummaryComing =
    Boolean(depositAmount) &&
    ((summaryRequest?.kind === 'staking' &&
      answeredSummary.stakingAmount !== depositAmount) ||
      (summaryRequest?.kind === 'lending' &&
        (answeredSummary.lendingLoading ||
          answeredSummary.lendingAmount !== depositAmount)));
  const canStart =
    canFundAsset &&
    isSwappable &&
    !isDisabled &&
    !retainedFunding &&
    hasAmount &&
    !isInsufficient &&
    Boolean(depositAmount) &&
    !isPendleLineComing &&
    !isPendleLineMissing &&
    !isSummaryComing &&
    Boolean(fundingKey) &&
    Boolean(account) &&
    Boolean(landingAccount);

  const showPayMaxNotice = useCallback(
    (result: ReturnType<typeof resolveEarnSwapPayMax>) => {
      if (result.notice === 'reserveExceedsBalance') {
        Toast.message({
          title: intl.formatMessage(
            { id: ETranslations.swap_max_insufficient_for_network_fees__msg },
            {
              token: payToken.token.symbol,
              amount: numberFormat(result.requiredGas, {
                formatter: 'balance',
              }),
            },
          ),
        });
      } else if (result.notice === 'reserveUnknown') {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.swap_native_token_max_tip,
          }),
        });
      }
    },
    [intl, payToken.token.symbol],
  );
  const handleSelectPercentage = useCallback(
    (percent: number) => {
      if (percent >= 100 && !canUseMax) return;
      const resolved = resolveEarnSwapPayMax({
        balance: payToken.amount,
        isNative: payToken.token.isNative,
        reserveGas: nativeConfig?.reserveGas,
        decimals: Math.min(payToken.token.decimals, FILL_DECIMALS),
      });
      if (percent >= 100) {
        showPayMaxNotice(resolved);
      }
      setAmount(
        new BigNumber(percent >= 100 ? resolved.max : payToken.amount)
          .times(percent >= 100 ? 1 : percent / 100)
          .decimalPlaces(
            Math.min(payToken.token.decimals, FILL_DECIMALS),
            BigNumber.ROUND_DOWN,
          )
          .toFixed(),
      );
    },
    [
      canUseMax,
      nativeConfig?.reserveGas,
      payToken.amount,
      payToken.token.decimals,
      payToken.token.isNative,
      showPayMaxNotice,
    ],
  );
  const handleMax = useCallback(
    () => handleSelectPercentage(100),
    [handleSelectPercentage],
  );
  // Typed as the deposit form's amount (UniversalStake): Pay with changes the
  // token, not the keypad
  const amountKeypad = useEarnAmountKeypad({
    isInAppKeypad: platformEnv.isNative && !isActionInline,
    testIDPrefix: 'earn-swap-deposit-amount',
    value: typedAmount,
    onChange: onChangeAmount,
    maxDecimals: payToken.token.decimals,
    balance: payToken.amount,
    onSelectStage: handleSelectPercentage,
    tokenSymbol: payToken.token.symbol,
    disabled: isLocked,
  });

  // One press runs the swap, as "Approve and Deposit" runs both of its
  // steps; the deposit form carries on from there. The guide's preview takes
  // the press itself and sends nothing, as the deposit form's override does
  const effectiveFooterOverride =
    retainedFunding || isBusy ? undefined : footerActionOverride;
  const overridesState =
    effectiveFooterOverride && !effectiveFooterOverride.isPressOnly;
  // What goes in is what the swap brings, as a landed swap hands it over
  const handleOverridePress = useCallback(() => {
    if (depositAmount) {
      onAmountChange?.(depositAmount);
    }
    effectiveFooterOverride?.onPress();
  }, [depositAmount, effectiveFooterOverride, onAmountChange]);
  const listsOffersInline = useContext(EarnFormOffersInlineContext);
  const isCompact = useContext(EarnFormCompactContext);
  const canResume =
    isIdle && retainedFunding?.status === 'funded' && !isDisabled;
  const canReconcile =
    isIdle &&
    (retainedFunding?.status === 'submitted' || Boolean(staleClaimUuid));
  // The whole payment asks for its own quote as it goes (sendEarnTransfer),
  // and the wallet's confirmation shows that one: a preview run out (15 s)
  // doesn't hold its press for a refresh that changes nothing it confirms
  // (12-11). A preview that failed is still asked for again
  const sendsOwnQuote = isTransfer && ways.phase === 'idle';
  const showsRefreshQuote =
    isIdle &&
    canQuote &&
    !retainedFunding &&
    !overridesState &&
    ((isQuoteExpired && !sendsOwnQuote) ||
      isRefreshingQuote ||
      (quoteState.amount === amount && quoteState.reason === 'unknown'));
  const canRefreshQuote =
    showsRefreshQuote && !isInsufficient && !isDisabled && !isRefreshingQuote;
  const retryPreview = () => {
    if (
      !quoteScopeGuard.isCurrent() ||
      quoteStateRef.current !== quoteState ||
      (requiresExternalOwner && !externalOwner?.isCurrent())
    )
      return;
    const pending = { ...quoteState, isLoading: true };
    quoteStateRef.current = pending;
    setQuoteState(pending);
    setPreviewAttempt((previous) => previous + 1);
  };
  let handlePress: () => void | Promise<void> = handleStart;
  if (canReconcile) handlePress = handleReconcile;
  if (effectiveFooterOverride) handlePress = handleOverridePress;
  const onConfirmPress = () => {
    if (isPaymentIntentCurrent?.() === false) return;
    if (showsRefreshQuote) {
      if (canRefreshQuote) retryPreview();
      return;
    }
    if (
      !overridesState &&
      isIdle &&
      !retainedFunding &&
      quoteDeadline !== undefined &&
      Date.now() >= quoteDeadline
    ) {
      setQuoteExpiryTick((tick) => tick + 1);
      return;
    }
    return handlePress();
  };
  let isConfirmDisabled =
    isPaymentSelectionBlocked ||
    (overridesState
      ? Boolean(effectiveFooterOverride.disabled) || isBusy
      : isBusy ||
        // The swap's own fee can't be paid: the fee's ways, or nothing
        isFeeShort ||
        (showsRefreshQuote
          ? !canRefreshQuote
          : !canStart && !canResume && !canReconcile));
  // The whole payment goes from the ways once what it brings is quoted and
  // its figures are in, as a swap's press waits for them; a quote run out,
  // or failed, is asked for again first
  const isTransferIdle =
    isTransfer && ways.phase === 'idle' && Boolean(waysButton);
  const runsWays =
    Boolean(waysButton) && !(isTransferIdle && showsRefreshQuote);
  const canTransfer =
    canFundAsset &&
    hasAmount &&
    Boolean(depositAmount) &&
    !isPendleLineComing &&
    !isPendleLineMissing &&
    !isSummaryComing;
  if (runsWays && waysButton) {
    isConfirmDisabled =
      Boolean(isPaymentSelectionBlocked) ||
      waysButton.disabled ||
      (isTransferIdle && !canTransfer);
  }
  if (isHandingOver) isConfirmDisabled = true;
  let confirmIcon: IKeyOfIcons | undefined;
  if (isHandingOver) confirmIcon = 'CheckLargeOutline';
  else if (runsWays) confirmIcon = waysButton?.icon;
  const confirmButtonProps = {
    testID: 'earn-router-swap-deposit',
    onPress: runsWays
      ? () => {
          void ways.run();
        }
      : onConfirmPress,
    loading:
      (runsWays ? waysButton?.loading : undefined) ??
      (effectiveFooterOverride
        ? Boolean(effectiveFooterOverride.loading)
        : isBusy || isRefreshingQuote),
    disabled: isConfirmDisabled,
    ...(confirmIcon ? { icon: confirmIcon } : null),
    ...EARN_BUTTON_LOOK_TRANSITION,
  };
  // While another protocol loads, the button waits under its own words. A
  // route Earn can't run says so. The bridge step names both its steps, as
  // a swap's press does
  let confirmText = copy.swapAnd(actionLabel);
  if (isBridgeStep) {
    confirmText = isBridge
      ? copy.bridgeAnd(actionLabel)
      : copy.swapAnd(actionLabel);
  } else if (!isSwappable) {
    confirmText = intl.formatMessage({
      id: ETranslations.global_not_available,
    });
  }
  if (overridesState && !effectiveFooterOverride.isSwitchWait) {
    confirmText = effectiveFooterOverride.text;
  }
  if (canReconcile || (canResume && !isFundingRouteAvailable)) {
    confirmText = intl.formatMessage({ id: ETranslations.global_refresh });
  } else if (canResume) {
    confirmText = actionLabel;
  }
  if (showsRefreshQuote) {
    confirmText = intl.formatMessage({
      id: ETranslations.swap_page_button_refresh_quotes,
    });
  }
  // While the payment runs or lands the ways say where it is
  if (runsWays && waysButton && !isTransferIdle) {
    confirmText = waysButton.label;
  }
  if (isHandingOver) {
    confirmText = intl.formatMessage({ id: ETranslations.added });
  }
  // The steps the press runs, from the start: the swap (or the bridge)
  // marked as the one it begins with, then spinning while it runs. The
  // payment across is done once it lands
  const isTransferLanded =
    isHandingOver || (isTransfer && ways.phase === 'added');
  const progress = (
    <StakeProgress
      currentStep={
        canResume || isTransferLanded
          ? EStakeProgressStep.deposit
          : getProgressStep(flow)
      }
      step1Label={intl.formatMessage({
        id: isBridge
          ? ETranslations.swap_page_bridge
          : ETranslations.global_swap,
      })}
      step2Label={actionLabel}
      isRunning={isBusy || (isTransfer && ways.phase === 'funding')}
    />
  );

  // What it gets you, as the provider's own form shows it: the server's
  // rewards for a vault, a year at the supply rate for a lending market,
  // what Pendle pays at maturity and its rates, else a year at the
  // provider's rate. With nothing typed the rows keep their places with a
  // dash
  const stakingSummary = depositSummary.staking;
  const activePreview =
    isWide && !isDisabled && !depositSummary.isStakingFailed && isSummaryCurrent
      ? stakingSummary
      : undefined;
  usePublishEarnOfferPreview(activePreview);
  const isPendle = summaryRequest?.kind === 'pendle';
  // The tokens a vault's rewards come in, a line each from the first frame
  const offerRewardTokens = useEarnRewardTokens({
    preview: isWide ? (activePreview ?? null) : undefined,
    networkId,
    providerName: summaryRequest?.provider ?? '',
    symbol: summaryRequest?.kind === 'staking' ? summaryRequest.symbol : '',
    vault:
      summaryRequest?.kind === 'staking' ? summaryRequest.vault : undefined,
    enabled: summaryRequest?.kind === 'staking',
  });
  // No figures yet: nothing typed, no route, the rows still the empty
  // amount's (the first estimate's are on their way), no Pendle quote, or
  // an answer that never was on screen
  const isSummaryPlaceholder =
    (!hasAmount && !isEmptySettling) ||
    hasNoRoute ||
    !shownDeposit ||
    (summaryRequest?.kind === 'staking' &&
      (depositSummary.stakingAmount === '0' ||
        Boolean(depositSummary.isStakingFailed))) ||
    (isPendle && !stakingSummary) ||
    ((summaryRequest?.kind === 'staking' || isPendle) && !canShowSummary);
  // From the swap's new estimate until the provider's answer for it
  const isSummaryUpdating =
    (summaryRequest?.kind === 'staking' || isPendle) &&
    Boolean(shownDeposit) &&
    depositSummary.stakingAmount !== shownDeposit;
  // The provider's rows had settled for this estimate (its answer in, with
  // figures or without): through an emptied box's moment they stay as they
  // were, the figures dimmed and the dashes dashes, nothing being on its way.
  // Rows still waiting for their answer keep their placeholders
  const isHoldingSettledSummary = isEmptySettling && summarySettledRef.current;
  const isSummaryLoading =
    isQuoting ||
    isSummaryUpdating ||
    (isEmptySettling && !isHoldingSettledSummary);
  if (hasAmount) {
    summarySettledRef.current = !isSummaryLoading;
  }
  if (!isSummaryPlaceholder) {
    shownSummaryAmountRef.current = summaryAmount;
    shownSummaryRef.current = depositSummary;
  } else if (!isSummaryLoading) {
    // Dashes: nothing of the last amount's is on screen any more
    shownSummaryAmountRef.current = undefined;
    lineShownSummaryAmountRef.current = undefined;
    shownSummaryRef.current = undefined;
  }
  // Pendle's quote split as its own form splits it: what you get at
  // maturity is the result, the rates are rows
  const pendleQuote = isPendle ? stakingSummary : undefined;
  const pendleRewardRows = useMemo(
    () =>
      splitPendleRewardRows(
        (pendleQuote?.rewards ?? []).filter(
          (reward) =>
            !!reward?.title?.text?.trim() &&
            !!reward?.description?.text?.trim(),
        ),
      ),
    [pendleQuote?.rewards],
  );
  const pendleMarketQuote = useMemo(
    () => keepPendleMarketRows(pendleQuote),
    [pendleQuote],
  );
  const pendleMarketRows = usePendleTransactionDetails({
    transactionConfirmation: pendleMarketQuote,
    amountValue: depositSummary.stakingAmount ?? '',
    isPendleLikeLayout: isPendle,
    placeholder: isSummaryPlaceholder,
  });
  const pendleLabelsKey =
    summaryRequest?.kind === 'pendle'
      ? JSON.stringify([
          networkId,
          summaryRequest.provider,
          summaryRequest.symbol,
          summaryRequest.vault,
          summaryRequest.inputTokenAddress,
          summaryRequest.outputTokenAddress,
        ])
      : undefined;
  let lastPendleSwapLabels =
    cachedPendleSwapLabels && cachedPendleSwapLabels.key === pendleLabelsKey
      ? cachedPendleSwapLabels.labels
      : undefined;
  if (pendleQuote) {
    const { outcomeRow, detailRows } = pendleRewardRows;
    lastPendleSwapLabels = {
      outcome: outcomeRow
        ? { title: outcomeRow.title.text.trim(), tooltip: outcomeRow.tooltip }
        : lastPendleSwapLabels?.outcome,
      rows: [
        ...detailRows.map((row) => ({
          title: row.title.text,
          tooltip: row.tooltip,
        })),
        ...(
          pendleMarketQuote?.transactionDetails?.data?.transactionDetails ?? []
        ).map((row) => ({ title: row.title.text, tooltip: row.tooltip })),
      ],
    };
    if (pendleLabelsKey)
      cachedPendleSwapLabels = {
        key: pendleLabelsKey,
        labels: lastPendleSwapLabels,
      };
  }
  // From the swap's new estimate until the market's answer for it
  const isLendingLoading =
    depositSummary.lendingLoading ||
    (Boolean(shownDeposit) && depositSummary.lendingAmount !== shownDeposit);
  // The market's answer for this estimate failed: through an emptied box's
  // moment its dashes stay, and the figures there dim
  if (hasAmount) {
    lendingShowedDashesRef.current =
      !isQuoting &&
      canShowLending &&
      !depositSummary.lending &&
      !isLendingLoading;
  }
  const isHoldingLendingDashes =
    isEmptySettling && lendingShowedDashesRef.current;
  const renderFormSummary = (outcome: IEarnOutcome, rows: ReactElement[]) =>
    isDisabled ? null : (
      <EarnFormSummary
        outcome={outcome}
        isLoading={isSummaryLoading}
        isDimmed={isHoldingSettledSummary}
        rows={rows}
        detailsReady={!isSummaryPlaceholder}
      />
    );
  let summary: ReactNode;
  if (summaryRequest?.kind === 'lending') {
    summary = isDisabled ? null : (
      <EarnLendingSummary
        amountValue={shownDeposit}
        tokenSymbol={depositToken.symbol}
        price={depositToken.priceUsd}
        currencySymbol={currencyInfo.symbol}
        transactionConfirmation={
          canShowLending ? depositSummary.lending : undefined
        }
        // Until the market's first answer here (it comes after the swap's
        // estimate): its rows for an empty amount, as last read, so the
        // rows are in place from the first frame
        rowsStandIn={
          !requiresExternalOwner
            ? readFirstFrame<IBorrowTransactionConfirmation>(
                buildSupplyEmptyFirstFrameKey({
                  accountId: summaryRequest.accountId,
                  networkId,
                  provider: summaryRequest.provider,
                  marketAddress: summaryRequest.marketAddress,
                  reserveAddress: summaryRequest.reserveAddress,
                }),
              )
            : undefined
        }
        transactionConfirmationLoading={isLendingLoading}
        // The amount supplied comes with the swap's estimate: until then
        // the figures wait (dimmed, or placeholders), as the line does
        isAmountComing={
          isQuoting || (isEmptySettling && !isHoldingLendingDashes)
        }
        isDimmed={isHoldingLendingDashes}
        // The estimate itself stays a moment through an emptied box
        keepsFiguresWhenEmptied={false}
      />
    );
  } else if (isPendle) {
    const { outcomeRow, detailRows } = pendleRewardRows;
    const outcomeValue = isSummaryPlaceholder
      ? undefined
      : buildOutcomeValueFromText(outcomeRow?.description);
    const outcome: IEarnOutcome = {
      label:
        outcomeRow?.title.text.trim() ||
        lastPendleSwapLabels?.outcome?.title ||
        copy.atMaturityYouGet,
      tooltip: outcomeRow?.tooltip ?? lastPendleSwapLabels?.outcome?.tooltip,
      values: outcomeValue ? [outcomeValue] : [],
      isEarning: true,
      // Under the amount at maturity, the gain
      hasNoteLine: true,
    };
    const reservedRows: IPendleRowLabel[] =
      lastPendleSwapLabels?.rows ??
      copy.pendleRateRowTitles.map((title) => ({ title }));
    // Keyed by label, as Pendle's market rows are: the rows holding their
    // places become the rows with their figures, which fade in there
    const rateRowKeys = buildRowKeys(detailRows.map((row) => row.title.text));
    const reservedRowKeys = buildRowKeys(reservedRows.map((row) => row.title));
    const rows = pendleQuote
      ? [
          ...detailRows.map((row, index) => (
            <EarnFormRow
              key={rateRowKeys[index]}
              label={row.title.text}
              tooltip={row.tooltip}
              value={
                isSummaryPlaceholder ? undefined : (
                  <EarnText
                    text={row.description}
                    size="$bodyMdMedium"
                    textAlign="right"
                  />
                )
              }
            />
          )),
          ...pendleMarketRows,
        ]
      : reservedRows.map((row, index) => (
          <EarnFormRow
            key={reservedRowKeys[index]}
            label={row.title}
            tooltip={row.tooltip}
          />
        ));
    summary = renderFormSummary(outcome, rows);
  } else if (hasAmount || isCompact) {
    const outcome: IEarnOutcome =
      summaryRequest?.kind === 'staking'
        ? buildRewardsOutcome({
            transactionConfirmation: stakingSummary,
            placeholderLabel: copy.estAnnualRewards,
            withoutValues: isSummaryPlaceholder,
            offerTokens: offerRewardTokens,
          })
        : {
            label: copy.estAnnualRewards,
            values: rewards
              ? [
                  {
                    main: `${numberFormat(rewards.amount, {
                      formatter: 'balance',
                    })} ${depositToken.symbol}`,
                    suffix: numberFormat(rewards.fiat, {
                      formatter: 'value',
                      formatterOptions: { currency: currencyInfo.symbol },
                    }),
                  },
                ]
              : [],
            isEarning: true,
          };
    const receive =
      summaryRequest?.kind === 'staking' ? stakingSummary?.receive : undefined;
    const rows = [
      ...(summaryRequest?.kind === 'staking'
        ? buildRewardNoteRows({
            transactionConfirmation: stakingSummary,
            withoutValues: isSummaryPlaceholder,
          })
        : []),
      ...(receive
        ? [
            <EarnFormRow
              key="receive"
              label={receive.title.text}
              tooltip={receive.tooltip}
              value={
                isSummaryPlaceholder ? undefined : (
                  <EarnText
                    text={receive.description}
                    size="$bodyMdMedium"
                    textAlign="right"
                  />
                )
              }
            />,
          ]
        : []),
    ];
    summary = renderFormSummary(outcome, rows);
  }

  // The line under the box: the swap's estimate once quoted (the last one,
  // dimmed, while the next is), or for Pendle the PT its buy gets for that,
  // as Pendle's own form's line. A dash before an amount or with no route
  let depositLine = '–';
  if (summaryRequest?.kind === 'pendle') {
    const bought =
      isSummaryPlaceholder || !canShowLineSummary
        ? ''
        : earnUtils.extractAmountFromText(pendleQuote?.receive?.description);
    if (new BigNumber(bought).gt(0)) {
      depositLine = `≈ ${numberFormat(bought, {
        formatter: 'balance',
      })} ${summaryRequest.receiveSymbol}`;
    }
  } else if (lineDeposit) {
    const displayAmount = new BigNumber(lineDeposit).decimalPlaces(
      DISPLAY_DECIMALS,
      BigNumber.ROUND_DOWN,
    );
    depositLine = `≈ ${numberFormat(
      displayAmount.isZero() ? lineDeposit : displayAmount.toFixed(),
      { formatter: 'balance' },
    )} ${depositToken.symbol}`;
  }
  const isDepositLinePlaceholder = !depositLine.startsWith('≈');
  if (isPendle && !isDepositLinePlaceholder && !isInsufficient) {
    lineShownSummaryAmountRef.current = summaryAmount;
  }

  // A route problem is not the amount's: it stays a notice under the
  // protocol. It opens and closes over the line's time, as everything under
  // the box does, and fades with it. It stays while the next amount's quote
  // is on its way (a second failure leaves it in place rather than closing
  // and opening it again) and closes once a quote comes; emptied, it stays
  // its moment as figures do (keys while the box has no amount keep it)
  const routeAlertShownRef = useRef(false);
  const routeAlertMessageRef = useRef<ETranslations>(
    ETranslations.swap_page_alert_no_provider_supports_trade,
  );
  const isRouteAlertEmptiedRef = useRef(false);
  const routeAlertHadAmountRef = useRef(hasAmount);
  const routeAlertScopeRef = useRef(quoteScope);
  if (routeAlertScopeRef.current !== quoteScope) {
    routeAlertScopeRef.current = quoteScope;
    routeAlertShownRef.current = false;
    routeAlertMessageRef.current =
      ETranslations.swap_page_alert_no_provider_supports_trade;
    isRouteAlertEmptiedRef.current = false;
    routeAlertHadAmountRef.current = hasAmount;
  }
  if (routeAlertHadAmountRef.current !== hasAmount) {
    routeAlertHadAmountRef.current = hasAmount;
    isRouteAlertEmptiedRef.current = !hasAmount && routeAlertShownRef.current;
  }
  const [, setRouteAlertTick] = useState(0);
  useEffect(() => {
    if (hasAmount || !isRouteAlertEmptiedRef.current) {
      return undefined;
    }
    const timer = setTimeout(() => {
      isRouteAlertEmptiedRef.current = false;
      setRouteAlertTick((tick) => tick + 1);
    }, EARN_EMPTIED_HOLD_MS);
    return () => clearTimeout(timer);
  }, [hasAmount, typedAmount]);
  // From the frame the amount is typed: the quote shown is another
  // amount's (or none) until this one's is asked for
  const isNextQuoteComing =
    hasAmount &&
    canQuote &&
    !quoteState.quote &&
    (quoteState.isLoading || quoteState.amount !== amount);
  // The bridge step's quote is for its line: without one there is no route
  // to run either
  const routeIssueMessage = activeQuoteIssue
    ? getEarnSwapQuoteIssueMessage({
        intl,
        issue: activeQuoteIssue,
        fromToken,
        amount,
        action: isBridge
          ? copy.bridgeAnd(actionLabel)
          : copy.swapAnd(actionLabel),
      })
    : undefined;
  const isRouteUnavailable = hasAmount && !isSwappable && !isBridgeStep;
  const showsGenericRouteAlert =
    !isInsufficient &&
    !activeQuoteIssue &&
    ((hasNoRoute && !quote) ||
      isRouteUnavailable ||
      (routeAlertShownRef.current &&
        (isNextQuoteComing || isRouteAlertEmptiedRef.current)));
  if (
    hasAmount &&
    !isBridgeStep &&
    (!supportsSwapFunding || !isFundingRouteAvailable)
  ) {
    routeAlertMessageRef.current = ETranslations.global_not_available;
  } else if (hasNoRoute || isRouteUnavailable) {
    routeAlertMessageRef.current =
      quoteState.reason === 'unknown'
        ? ETranslations.global_an_error_occurred
        : ETranslations.swap_page_alert_no_provider_supports_trade;
  }
  routeAlertShownRef.current = showsGenericRouteAlert;
  const showsRouteAlert =
    !isInsufficient && (Boolean(activeQuoteIssue) || showsGenericRouteAlert);
  // There as the form mounts, it shows at once (decided once: the height
  // transition lays its content out by it)
  const [routeAlertFromStart] = useState(showsRouteAlert);
  const routeAlertTitle =
    routeIssueMessage ??
    intl.formatMessage({
      id: activeQuoteIssue
        ? ETranslations.global_not_available
        : routeAlertMessageRef.current,
    });
  const routeAlert = <Notice type="warning" title={routeAlertTitle} />;

  // What goes into the vault, under what pays for it; more than the
  // balance says so in its place, in red. Brought in by a pick in Pay with,
  // it grows in under the box (decided once, as the alert's is)
  const [depositLineFromStart] = useState(!revealsDepositLine);
  const amountLines = (
    <HeightTransition
      duration={DEPOSIT_LINE_MS}
      skipInitialAnimation={depositLineFromStart}
    >
      <YStack pt="$2">
        {isInsufficient ? (
          <SizableText
            testID="earn-amount-error"
            // In line with the amount box's words (its 14 px inset)
            px="$3.5"
            size="$bodyMd"
            color="$textCritical"
          >
            {/* How much is missing, which says the balance is short too,
                rounded up as the ways' button says it */}
            {intl.formatMessage(
              { id: ETranslations.defi_emode_amount_short__desc },
              {
                short: formatEarnWayAmount(
                  amountValue.minus(payToken.amount),
                  payToken.token,
                ),
              },
            )}
          </SizableText>
        ) : (
          <StakingAmountResultLine
            testID={
              isPendle
                ? 'earn-pendle-receive-amount'
                : 'earn-router-swap-deposit-amount'
            }
            label={depositLineLabel}
            value={depositLine}
            isPlaceholder={isDepositLinePlaceholder}
            loading={
              isQuoting || isEmptySettling || (isPendle && isSummaryUpdating)
            }
          />
        )}
      </YStack>
    </HeightTransition>
  );

  // The swap's fee over the button: a dash until there is an amount to send,
  // why it can't be paid, or the balance a way is bringing its coin from
  let feeRow: ReactNode;
  // The row is there while it has something to show
  let showsFootFee = false;
  const isTransferOut = isTransfer && ways.phase === 'funding';
  if (showsFeeRow) {
    // The payment across shows its quote's fee; Swap, which sends it, checks
    // the coin for it (12-10)
    const showsTransferFee =
      isTransfer &&
      shouldEstimateEarnFee({
        amount: hasAmount ? amount : undefined,
        isInsufficientBalance: isInsufficient,
      });
    const feeRowState = resolveEarnFeeRowState({
      canEstimate: canEstimateFee || showsTransferFee,
      isLoading: isQuoting || isRefreshingQuote,
      feeFiatValue: swapFeeValue,
      isSponsored: isSwapFeeFree,
      isFunding: ways.phase === 'funding' && ways.purpose === 'fee',
      isFeeShort,
    });
    let feeValue: ReactNode;
    if (feeRowState === 'amount' && swapFeeValue) {
      feeValue = (
        <NumberSizeableText
          size="$bodyMdMedium"
          formatter="value"
          formatterOptions={{ currency: currencyInfo.symbol }}
        >
          {swapFeeValue}
        </NumberSizeableText>
      );
    } else if (feeRowState === 'sponsored') {
      feeValue = (
        <SizableText size="$bodyMdMedium" color="$textSuccess">
          {intl.formatMessage({ id: ETranslations.prime_status_free })}
        </SizableText>
      );
    } else if (feeRowState === 'short') {
      feeValue = <EarnFeeShortReason>{feeShortReason}</EarnFeeShortReason>;
    } else if (feeRowState === 'funding') {
      feeValue = <EarnWaysFundingValue ways={ways} />;
    }
    showsFootFee =
      isTransferOut ||
      showsEarnFeeRow({ state: feeRowState, feeFiatValue: swapFeeValue });
    feeRow = (
      // In line with the rows over it and the words in the amount box (their
      // 14 px inset), as every Earn form's fee row
      <EarnFormFold shows={showsFootFee}>
        <Stack px={footRowInset} testID="earn-swap-network-fee">
          {isTransferOut ? (
            // The payment is out: its row says where it comes from and how
            // long its order gives it, in the fee's place until it lands
            <EarnFormRow
              testID="earn-transfer-wait"
              label={intl.formatMessage({
                id: isBridge
                  ? ETranslations.swap_page_bridge
                  : ETranslations.global_swap,
              })}
              // Include the network badge's bottom offset in the fold's height.
              value={<EarnWaysFundingValue ways={ways} pb="$1" />}
            />
          ) : (
            <EarnFormRow
              label={intl.formatMessage({
                id: ETranslations.global_est_network_fee,
              })}
              isLoading={feeRowState === 'loading'}
              value={feeValue}
            />
          )}
        </Stack>
      </EarnFormFold>
    );
  }
  // The payment across has its one way, Pay with's pick: no row to pick in
  const showsWaysRow = canUseWays && ways.visible && !isTransfer;
  // Pending: a swap on its way, or one this runtime still has in the wallet
  const showFundingNotice =
    isIdle &&
    (retainedFunding?.status === 'submitted' ||
      retainedFunding?.status === 'unknown');
  return (
    <StakingFormWrapper onTouchStart={amountKeypad.onFormTouchStart}>
      <YStack>
        {showFundingNotice ? (
          <Notice
            testID="earn-router-funding-notice"
            mb={isWide ? '$3' : undefined}
            type="warning"
            title={intl.formatMessage({ id: ETranslations.global_pending })}
          />
        ) : null}
        {amountKeypad.renderAmountBox(
          <StakingAmountInput
            // What is paid: the deposit is the line under it (12-10)
            title={payBoxTitle}
            disabled={isLocked}
            keepControlsVisible={isWide && isBusy}
            hasError={isInsufficient}
            value={typedAmount}
            onChange={onChangeAmount}
            onBlur={onBlurAmount}
            tokenSelectorTriggerProps={{
              selectedTokenImageUri: payToken.token.logoURI,
              selectedTokenSymbol: payToken.token.symbol,
              selectedNetworkImageUri: network?.logoURI,
              disabled: isLocked,
              showDisabledChevron: isWide && isBusy,
              onPress: onOpenPayWith,
              ...buildKeyboardPressProps(
                isLocked
                  ? undefined
                  : (onOpenPayWithFromKeyboard ?? onOpenPayWith),
              ),
              ...payWithTrigger,
            }}
            balanceProps={{
              value: payToken.amount,
              onPress: isLocked || !canUseMax ? undefined : handleMax,
            }}
            inputProps={{ placeholder: '0', autoFocus: !isLocked }}
            valueProps={{
              value: payFiat,
              // "$0.00" before an amount, as on the Swap page
              currency: currencyInfo.symbol,
            }}
            enableMaxAmount={canUseMax}
            onSelectPercentageStage={handleSelectPercentage}
            bottomContent={amountBoxBottom}
            boxTestID={amountBoxTestID}
            onRefreshBalance={onRefreshBalance}
            {...amountKeypad.inputProps}
          />,
        )}
        {listsOffersInline ? null : amountLines}
      </YStack>
      {/* The protocol stays under the amount; what typing brings up goes
          below it */}
      {protocolSwitch ?? offerSwitch}
      {/* Under a list of every offer, with the rest of what the amount
          brings up: over the list they were a screen away from it (11-10).
          Their own space over them is the box's; the form's gap stands in */}
      {listsOffersInline ? <YStack mt="$-2">{amountLines}</YStack> : null}
      {/* Always there, so the alert can open and close: its margin takes
          back the form's gap while it is closed */}
      <YStack mb="$-4">
        <HeightTransition
          duration={DEPOSIT_LINE_MS}
          hide={!showsRouteAlert}
          skipInitialAnimation={routeAlertFromStart}
        >
          <YStack pb="$4" aria-hidden={!showsRouteAlert}>
            {routeAlert}
          </YStack>
        </HeightTransition>
      </YStack>
      {/* Compact, the result stands over the button and the rows fold
          under it, so the button keeps its place */}
      {isCompact && summary ? (
        <EarnFormSummaryPart part="result">{summary}</EarnFormSummaryPart>
      ) : (
        summary
      )}
      <EarnFormFooter
        isInModalContext={Boolean(isInModalContext)}
        secondaryAction={
          waysButton
            ? getEarnWaysSecondaryAction(ways, {
                disabled: Boolean(isPaymentSelectionBlocked),
              })
            : undefined
        }
        extraContent={
          feeRow || showsWaysRow ? (
            <YStack>
              {feeRow}
              {showsWaysRow ? (
                <EarnWaysRow
                  ways={ways}
                  pt={feeRow && showsFootFee ? '$4' : undefined}
                  pb={isActionInline ? '$3' : undefined}
                  px={footRowInset === '$3.5' ? undefined : '$5'}
                />
              ) : null}
            </YStack>
          ) : undefined
        }
        animateProgress={!(isWide && isCompact)}
        // Compact, the button names the steps; the tracker comes with the
        // press, and stays where a step after the first is still to run.
        // While the ways have the button it runs a way, not these steps;
        // the payment across is those steps' first (12-10)
        progress={
          (isTransfer
            ? Boolean(waysButton) || isHandingOver
            : !waysButton && (isFundingRouteAvailable || isBusy)) &&
          (!isCompact ||
            isBusy ||
            isTransferRunning ||
            isHandingOver ||
            getProgressStep(flow) > 1)
            ? progress
            : undefined
        }
        confirmText={confirmText}
        confirmButtonProps={confirmButtonProps}
        keypad={amountKeypad.keypad}
        keypadRaised={amountKeypad.keypadRaised}
      />
      {isCompact && summary && !(isPhoneSheet && isKeyboardShown) ? (
        <EarnFormSummaryPart part="details">{summary}</EarnFormSummaryPart>
      ) : null}
    </StakingFormWrapper>
  );
}
