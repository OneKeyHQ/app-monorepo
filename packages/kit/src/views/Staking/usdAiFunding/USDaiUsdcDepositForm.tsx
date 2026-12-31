import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Divider,
  Icon,
  Notice,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IAmountInputFormItemProps } from '@onekeyhq/kit/src/components/AmountInput';
import { useEarnAmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad/useEarnAmountKeypad';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUserWalletProfile } from '@onekeyhq/kit/src/hooks/useUserWalletProfile';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import { validateAmountInputForStaking } from '@onekeyhq/kit/src/utils/validateAmountInput';
import { openFiatCryptoWidget } from '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/ActionBuy';
import type { IEarnRouterPayToken } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ArbitrumSUSDai } from '@onekeyhq/shared/src/consts/addresses';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IToken } from '@onekeyhq/shared/types/token';

import { useReportEarnFormRunning } from '../../Earn/pages/EarnRouter/earnFormRunning';
import {
  EarnFormFooter,
  useIsEarnActionInline,
} from '../components/EarnFormFooter';
import {
  type IManagePageV2ReceiveInputConfig,
  ManagePageV2ReceiveInput,
} from '../components/ManagePageV2ReceiveInput';
import { EarnSwapRoute } from '../components/ProtocolDetails/EarnSwapRoute';
import {
  StakingAmountInput,
  useEarnAmountBoxCarry,
  useOnBlurAmountValue,
} from '../components/StakingAmountInput';
import StakingFormWrapper from '../components/StakingFormWrapper';
import {
  EarnFormCompactContext,
  EarnFormFold,
  EarnOutcomeHero,
  type IEarnOutcome,
} from '../components/UniversalStake/EarnFormSummary';
import { useHandleSwap } from '../hooks/useHandleSwap';
import { getTypedAmountValue } from '../utils/utils';

import {
  USD_AI_ARBITRUM_ADDRESSES,
  evaluateUSDaiSwapLiquidityRisk,
} from './planner';
import {
  type IUSDaiApprovalPreview,
  type TUSDaiApprovalRequirement,
  buildUSDaiProgressSteps,
  buildUSDaiRewardDisplayValues,
  buildUSDaiSwapRouteNodes,
  deriveUSDaiFeeSummary,
  isUSDaiRouteCProjectionDeterminate,
} from './usdAiFundingStore';
import { USDaiNetworkFees, USDaiStepProgress } from './USDaiNetworkFees';
import {
  type IUSDaiFundingSuccess,
  type TUSDaiRoutePreference,
  useUSDaiFundingExecution,
  useUSDaiResumeApprovals,
  useUSDaiTokenMetadata,
  useUSDaiUsdcQuote,
} from './useUSDaiFundingExecution';

import type { IUSDaiFundingChecks } from './types';

type IUSDaiUsdcDepositFormProps = IUSDaiFundingChecks & {
  accountId: string;
  networkId: string;
  vault?: string;
  protocolLogoURI?: string;
  depositTokenLogoURI?: string;
  payToken: IEarnRouterPayToken;
  onOpenPayWith?: () => void;
  payWithTrigger?: Partial<
    NonNullable<IAmountInputFormItemProps['tokenSelectorTriggerProps']>
  >;
  initialAmount?: string;
  onAmountChange?: (amount: string) => void;
  onRefreshBalance?: () => void;
  isDisabled?: boolean;
  offerSwitch?: ReactNode;
  isPaymentIntentCurrent: () => boolean;
  isInModalContext?: boolean;
  onSuccess?: (result: IUSDaiFundingSuccess) => void;
};

export function USDaiUsdcDepositForm({
  accountId,
  networkId,
  vault = USD_AI_ARBITRUM_ADDRESSES.sUSDai,
  protocolLogoURI,
  depositTokenLogoURI,
  payToken,
  onOpenPayWith,
  payWithTrigger,
  initialAmount,
  onAmountChange,
  onRefreshBalance,
  isDisabled: actionsDisabled,
  beforeSwap,
  validateStakeAmount,
  offerSwitch,
  isPaymentIntentCurrent,
  isInModalContext,
  onSuccess,
}: IUSDaiUsdcDepositFormProps) {
  const intl = useIntl();
  const [{ currencyInfo }] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const isDisabled =
    actionsDisabled || vault.toLowerCase() !== USD_AI_ARBITRUM_ADDRESSES.sUSDai;
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { isSoftwareWalletOnlyUser } = useUserWalletProfile();
  const { handleSwap } = useHandleSwap();

  const sanitizedInitialAmount =
    initialAmount && validateAmountInputForStaking(initialAmount, 6)
      ? initialAmount
      : '';
  const [typedAmount, setTypedAmount] = useState(sanitizedInitialAmount);
  const clearedIncompatibleInitialRef = useRef(false);
  useEffect(() => {
    if (
      !clearedIncompatibleInitialRef.current &&
      initialAmount &&
      !sanitizedInitialAmount
    ) {
      clearedIncompatibleInitialRef.current = true;
      onAmountChange?.('');
    }
  }, [initialAmount, onAmountChange, sanitizedInitialAmount]);
  const [preferredRoute, setPreferredRoute] =
    useState<TUSDaiRoutePreference>('auto');
  const [detailsExpanded, setDetailsExpanded] = useState(true);

  const { result: accountAddress = '' } = usePromiseResult(
    async () => {
      if (!accountId || !networkId) return '';
      return (
        (await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        })) || ''
      );
    },
    [accountId, networkId],
    { initResult: '' },
  );

  const { result: network } = usePromiseResult(
    () =>
      networkId
        ? backgroundApiProxy.serviceNetwork.getNetwork({ networkId })
        : Promise.resolve(undefined),
    [networkId],
  );

  const tokenMeta = useUSDaiTokenMetadata({
    accountId,
    accountAddress,
    networkId,
    usdcLogoURI: payToken.token.logoURI,
    usdAiLogoURI: depositTokenLogoURI,
  });

  const handleFundingSuccess = useCallback(
    (result: IUSDaiFundingSuccess) => {
      if (!isPaymentIntentCurrent()) return;
      setTypedAmount('');
      onSuccess?.(result);
    },
    [isPaymentIntentCurrent, onSuccess],
  );

  const execution = useUSDaiFundingExecution({
    accountId,
    accountAddress,
    networkId,
    vault,
    logos: tokenMeta.logos,
    protocolLogoURI,
    isPaymentIntentCurrent,
    currencyInfo,
    beforeSwap,
    validateStakeAmount,
    isDisabled,
    onSuccess: handleFundingSuccess,
  });

  useReportEarnFormRunning(execution.isRunning);
  const { progress, resumeAmount } = execution;
  const checkingBalance =
    progress?.kind === 'resume' && resumeAmount === undefined;
  const hasRecovery =
    progress?.kind === 'resume' || progress?.kind === 'recheck';
  const displayAmount = hasRecovery
    ? progress.record.initialAmount
    : typedAmount;
  const amount = getTypedAmountValue(displayAmount);
  const amountBN = useMemo(() => new BigNumber(amount || '0'), [amount]);
  const hasAmount = amountBN.isFinite() && amountBN.gt(0);
  const exceedsUsdcPrecision = (amountBN.decimalPlaces() ?? 0) > 6;
  const showSwapDetails =
    (hasAmount && !exceedsUsdcPrecision) || hasRecovery || execution.isRunning;
  const balanceBN = useMemo(
    () => new BigNumber(payToken.amount || '0'),
    [payToken.amount],
  );
  const isInsufficient =
    !hasRecovery &&
    hasAmount &&
    (!balanceBN.isFinite() || amountBN.gt(balanceBN));

  const quote = useUSDaiUsdcQuote({
    accountId,
    accountAddress,
    networkId,
    vault,
    amount,
    preferredRoute,
    logos: tokenMeta.logos,
    currencyId: currencyInfo.id,
    locale: intl.locale ?? '',
    quoteRevision: execution.quoteRevision,
    enabled:
      !isDisabled &&
      !hasRecovery &&
      Boolean(accountId && accountAddress && networkId),
  });

  const resumeApprovals = useUSDaiResumeApprovals({
    accountId,
    accountAddress,
    networkId,
    progress,
    resumeAmount,
    enabled:
      !isDisabled &&
      !execution.isRunning &&
      hasRecovery &&
      Boolean(accountId && accountAddress && networkId),
  });

  const effectiveRoute = hasRecovery
    ? progress.record.route
    : quote.activeRoute;
  const isCheckingRecoveryApprovals =
    hasRecovery &&
    !execution.isRunning &&
    effectiveRoute === 'route_c_pyusd_mint' &&
    resumeApprovals === undefined;
  const isCheckingRecovery = checkingBalance || isCheckingRecoveryApprovals;
  const locked = execution.isRunning || Boolean(isDisabled) || !accountAddress;
  const isLocked = locked || hasRecovery;
  const { clearError: clearExecutionError } = execution;
  const onChangeAmount = useCallback(
    (next: string) => {
      if (isLocked || (next !== '' && !validateAmountInputForStaking(next, 6)))
        return false;
      clearExecutionError?.();
      setTypedAmount(next);
      onAmountChange?.(next);
      return true;
    },
    [clearExecutionError, isLocked, onAmountChange],
  );

  const onBlurAmount = useOnBlurAmountValue(typedAmount, onChangeAmount);

  const handleSelectPercentage = useCallback(
    (percentage: number) => {
      if (isLocked || !balanceBN.isFinite() || balanceBN.lte(0)) return;
      const next = balanceBN
        .times(percentage)
        .dividedBy(100)
        .decimalPlaces(6, BigNumber.ROUND_DOWN)
        .toFixed();
      clearExecutionError?.();
      setTypedAmount(next);
      onAmountChange?.(next);
    },
    [balanceBN, clearExecutionError, isLocked, onAmountChange],
  );

  const handleMax = useCallback(() => {
    handleSelectPercentage(100);
  }, [handleSelectPercentage]);

  // Typed as every deposit form's amount (UniversalStake)
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  const amountKeypad = useEarnAmountKeypad({
    isInAppKeypad: platformEnv.isNative && !isActionInline,
    testIDPrefix: 'usdai-usdc-amount',
    value: displayAmount,
    onChange: onChangeAmount,
    maxDecimals: 6,
    balance: payToken.amount,
    onSelectStage: handleSelectPercentage,
    tokenSymbol: payToken.token.symbol || 'USDC',
    disabled: isLocked,
  });

  const payFiatUsd = useMemo(() => {
    if (!hasAmount) return '0';
    const price = new BigNumber(payToken.priceUsd || '1');
    if (!price.isFinite() || price.lte(0)) return '0';
    return amountBN.times(price).toFixed();
  }, [amountBN, hasAmount, payToken.priceUsd]);

  const payFiat = useMemo(
    () =>
      convertFiat({
        value: payFiatUsd,
        sourceCurrency: USD_CURRENCY_ID,
        targetCurrency: currencyInfo.id,
        currencyMap,
      }),
    [currencyInfo.id, currencyMap, payFiatUsd],
  );

  const receiveInputConfig = useMemo<IManagePageV2ReceiveInputConfig>(
    () => ({
      enabled: true,
      title: intl.formatMessage({ id: ETranslations.swap_review_you_receive }),
      tokenImageUri: tokenMeta.logos.sUSDai,
      tokenSymbol: 'sUSDai',
      tokenAddress: ArbitrumSUSDai,
      networkImageUri: network?.logoURI,
      price: convertFiat({
        value: tokenMeta.sUSDaiPriceUsd,
        sourceCurrency: USD_CURRENCY_ID,
        targetCurrency: currencyInfo.id,
        currencyMap,
      }),
    }),
    [
      currencyInfo.id,
      currencyMap,
      intl,
      network?.logoURI,
      tokenMeta.logos.sUSDai,
      tokenMeta.sUSDaiPriceUsd,
    ],
  );

  const receivePreview = useMemo(
    () =>
      quote.receiveShareAmount
        ? {
            title: {
              text: intl.formatMessage({
                id: ETranslations.swap_review_you_receive,
              }),
            },
            description: {
              text: `${quote.receiveShareAmount} sUSDai`,
            },
          }
        : undefined,
    [intl, quote.receiveShareAmount],
  );

  const mintLabel = 'Mint';
  const depositLabel = intl.formatMessage({ id: ETranslations.earn_deposit });
  const swapRouteNodes = useMemo(
    () =>
      buildUSDaiSwapRouteNodes({
        route: effectiveRoute,
        swapProviderLabel: quote.swapProviderLabel,
        logos: tokenMeta.logos,
        mintLabel,
        depositLabel,
      }),
    [
      effectiveRoute,
      quote.swapProviderLabel,
      tokenMeta.logos,
      mintLabel,
      depositLabel,
    ],
  );

  const isKnownApproval = (
    value: TUSDaiApprovalRequirement | undefined,
  ): value is 'required' | 'satisfied' =>
    value === 'required' || value === 'satisfied';
  const approvalScopeKey = `${accountId}|${networkId}|${accountAddress}|${vault}`;
  const liveApprovals = hasRecovery ? resumeApprovals : quote.approvals;
  const liveNeedsSwapApproval = !hasRecovery && quote.needsSwapApproval;
  const runningProjectionSnapshotRef = useRef<{
    scopeKey: string;
    approvals: IUSDaiApprovalPreview | undefined;
    needsSwapApproval: boolean;
  }>({
    scopeKey: '',
    approvals: undefined,
    needsSwapApproval: false,
  });
  if (
    !execution.isRunning ||
    runningProjectionSnapshotRef.current.scopeKey !== approvalScopeKey
  ) {
    runningProjectionSnapshotRef.current = {
      scopeKey: approvalScopeKey,
      approvals: liveApprovals,
      needsSwapApproval: liveNeedsSwapApproval,
    };
  } else {
    const prevApprovals = runningProjectionSnapshotRef.current.approvals;
    const runningQuoteApprovals = !hasRecovery ? quote.approvals : undefined;
    const nextPyusd = isKnownApproval(runningQuoteApprovals?.pyusd)
      ? runningQuoteApprovals.pyusd
      : prevApprovals?.pyusd;
    const nextUsdAi = isKnownApproval(runningQuoteApprovals?.usdAi)
      ? runningQuoteApprovals.usdAi
      : prevApprovals?.usdAi;
    const mergedApprovals =
      prevApprovals &&
      prevApprovals.pyusd === nextPyusd &&
      prevApprovals.usdAi === nextUsdAi
        ? prevApprovals
        : { pyusd: nextPyusd, usdAi: nextUsdAi };
    runningProjectionSnapshotRef.current = {
      scopeKey: approvalScopeKey,
      approvals: mergedApprovals,
      needsSwapApproval:
        liveNeedsSwapApproval ||
        runningProjectionSnapshotRef.current.needsSwapApproval,
    };
  }
  const runningSnapshot = runningProjectionSnapshotRef.current;
  const effectiveApprovals = execution.isRunning
    ? runningSnapshot.approvals
    : liveApprovals;
  const effectiveNeedsSwapApproval = execution.isRunning
    ? runningSnapshot.needsSwapApproval
    : liveNeedsSwapApproval;
  const isRouteCDeterminate = isUSDaiRouteCProjectionDeterminate({
    route: effectiveRoute,
    record: execution.persistedRecord,
    approvals: effectiveApprovals,
  });
  let isProjectionReady = isRouteCDeterminate;
  if (!execution.isRunning) {
    if (hasRecovery) {
      isProjectionReady = !isCheckingRecovery && isRouteCDeterminate;
    } else if (effectiveRoute === 'route_c_pyusd_mint') {
      isProjectionReady = !quote.isQuoting && isRouteCDeterminate;
    }
  }
  const feeStage = useMemo(
    () =>
      deriveUSDaiFeeSummary({
        route: effectiveRoute,
        record: execution.persistedRecord,
        approvals: effectiveApprovals,
      }),
    [effectiveApprovals, effectiveRoute, execution.persistedRecord],
  );
  const approveAndSwapLabel = intl.formatMessage({
    id: ETranslations.swap_page_approve_and_swap,
  });
  const progressSteps = useMemo(
    () =>
      buildUSDaiProgressSteps({
        route: effectiveRoute,
        record: execution.persistedRecord,
        isRunning: execution.isRunning,
        needsSwapApproval: effectiveNeedsSwapApproval,
        approvals: effectiveApprovals,
        labels: {
          approve: intl.formatMessage({ id: ETranslations.global_approve }),
          approveSwap: approveAndSwapLabel,
          swap: intl.formatMessage({ id: ETranslations.global_swap }),
          mint: mintLabel,
          deposit: depositLabel,
        },
      }),
    [
      approveAndSwapLabel,
      depositLabel,
      effectiveApprovals,
      effectiveNeedsSwapApproval,
      effectiveRoute,
      execution.isRunning,
      execution.persistedRecord,
      intl,
      mintLabel,
    ],
  );

  const liquidityRisk = useMemo(
    () =>
      evaluateUSDaiSwapLiquidityRisk({
        route: effectiveRoute,
        amountUsdc: hasAmount ? amount : '0',
      }),
    [amount, effectiveRoute, hasAmount],
  );

  const handleOpenTrade = useCallback(() => {
    const token: IToken = {
      name: payToken.token.name || 'USD Coin',
      symbol: payToken.token.symbol || 'USDC',
      address: payToken.token.address,
      decimals: payToken.token.decimals,
      logoURI: payToken.token.logoURI,
      isNative: false,
    };
    void handleSwap({
      token,
      networkId,
      isCurrent: isPaymentIntentCurrent,
    });
  }, [
    handleSwap,
    isPaymentIntentCurrent,
    networkId,
    payToken.token.address,
    payToken.token.decimals,
    payToken.token.logoURI,
    payToken.token.name,
    payToken.token.symbol,
  ]);

  const handleOpenBuy = useCallback(() => {
    if (!accountId) return;
    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
    void openFiatCryptoWidget({
      type: 'buy',
      networkId,
      tokenAddress: payToken.token.address,
      tokenSymbol: payToken.token.symbol || 'USDC',
      accountId,
      walletId,
      walletType: activeAccount.wallet?.type,
      source: 'earn',
      isSoftwareWalletOnlyUser,
    });
  }, [
    accountId,
    activeAccount.wallet?.type,
    isSoftwareWalletOnlyUser,
    networkId,
    payToken.token.address,
    payToken.token.symbol,
  ]);

  const handleToggleRoute = useCallback(() => {
    if (isLocked) return;
    clearExecutionError?.();
    setPreferredRoute((prev) => {
      const current = prev === 'auto' ? quote.activeRoute : prev;
      return current === 'route_a_direct_susdai'
        ? 'route_c_pyusd_mint'
        : 'route_a_direct_susdai';
    });
  }, [clearExecutionError, isLocked, quote.activeRoute]);

  const prevInitialAmountRef = useRef(initialAmount);
  useEffect(() => {
    if (prevInitialAmountRef.current !== initialAmount) {
      prevInitialAmountRef.current = initialAmount;
      clearExecutionError?.();
      if (initialAmount !== undefined) setTypedAmount(initialAmount);
    }
  }, [clearExecutionError, initialAmount]);

  const isCompact = useContext(EarnFormCompactContext);
  const isRewardsPending =
    hasAmount && (quote.isQuoting || Boolean(quote.isRewardsQuoting));
  const rewardValues = useMemo(
    () =>
      buildUSDaiRewardDisplayValues(quote.confirmation?.rewards, !hasAmount),
    [hasAmount, quote.confirmation?.rewards],
  );
  useEarnAmountBoxCarry({
    title: intl.formatMessage({ id: ETranslations.send_amount }),
    balance: payToken.amount,
    tokenSymbol: payToken.token.symbol || 'USDC',
    tokenImageUri: tokenMeta.logos.usdc,
    networkImageUri: network?.logoURI,
    hasTokenPicker: Boolean(payWithTrigger && !payWithTrigger.disabled),
    fiatValue: payFiat,
    currency: currencyInfo.symbol,
  });
  const rewardLabel = useMemo(() => {
    const serverLabel = quote.confirmation?.title?.text?.trim();
    if (serverLabel && !/annual rewards/i.test(serverLabel)) {
      return serverLabel;
    }
    return intl.formatMessage({
      id: ETranslations.earn_est_annual_rewards__title,
    });
  }, [intl, quote.confirmation?.title?.text]);
  const rewardOutcome = useMemo<IEarnOutcome>(
    () => ({
      label: rewardLabel,
      tooltip: quote.confirmation?.tooltip,
      values: rewardValues,
      isEarning: true,
    }),
    [quote.confirmation?.tooltip, rewardLabel, rewardValues],
  );

  const awaitingFunding = !progress && !execution.fundingReadFailed;
  const isConfirmDisabled =
    locked ||
    awaitingFunding ||
    isCheckingRecovery ||
    progress?.kind === 'blocked' ||
    (progress?.kind === 'new' &&
      (!hasAmount ||
        isInsufficient ||
        quote.isQuoting ||
        !quote.activeSwapQuote ||
        exceedsUsdcPrecision));
  const handleConfirm = () => {
    if (!isConfirmDisabled)
      void execution.execute({
        route: effectiveRoute,
        amount,
        previewToAmount: !hasRecovery
          ? quote.activeSwapQuote?.toAmount
          : undefined,
      });
  };
  const requiresCombinedApproveSwap =
    progress?.kind === 'new' &&
    effectiveRoute === 'route_a_direct_susdai' &&
    hasAmount &&
    !isInsufficient &&
    !exceedsUsdcPrecision &&
    Boolean(quote.activeSwapQuote) &&
    quote.needsSwapApproval;
  let confirmLabelId = ETranslations.global_retry;
  if (progress?.kind === 'resume' && resumeAmount) {
    confirmLabelId = ETranslations.global_resume;
  } else if (requiresCombinedApproveSwap) {
    confirmLabelId = ETranslations.swap_page_approve_and_swap;
  } else if (awaitingFunding || progress?.kind === 'new') {
    confirmLabelId = ETranslations.earn_deposit;
  }
  const confirmText = intl.formatMessage({ id: confirmLabelId });
  const normalizedAmount = hasAmount ? amountBN.toFixed() : '';
  let isExecutionErrorCurrent = false;
  if (execution.errorCode || execution.errorMessage) {
    if (!execution.errorScope) {
      isExecutionErrorCurrent = hasRecovery || hasAmount;
    } else if (execution.errorScope.mode === 'recovery') {
      if (hasRecovery) {
        const recoveryInitial = new BigNumber(
          progress.record.initialAmount || '0',
        );
        const normalizedRecoveryAmount =
          recoveryInitial.isFinite() && recoveryInitial.gt(0)
            ? recoveryInitial.toFixed()
            : '';
        const currentRecoveryTxId =
          'row' in progress && 'txId' in progress.row.funding
            ? progress.row.funding.txId
            : undefined;
        const matchesRecoveryTxId =
          !execution.errorScope.txId ||
          currentRecoveryTxId === execution.errorScope.txId;
        isExecutionErrorCurrent =
          matchesRecoveryTxId &&
          progress.record.route === execution.errorScope.route &&
          (!execution.errorScope.amount ||
            normalizedRecoveryAmount === execution.errorScope.amount);
      } else if (execution.errorScope.fromRecheck) {
        isExecutionErrorCurrent = progress?.kind !== 'blocked';
      } else if (execution.errorScope.transitionedFromNew) {
        isExecutionErrorCurrent =
          hasAmount &&
          execution.errorScope.amount === normalizedAmount &&
          effectiveRoute === execution.errorScope.route;
      }
    } else if (
      !hasRecovery &&
      hasAmount &&
      execution.errorScope.amount === normalizedAmount
    ) {
      if (preferredRoute === 'auto') {
        isExecutionErrorCurrent =
          quote.isQuoting || effectiveRoute === execution.errorScope.route;
      } else {
        isExecutionErrorCurrent = preferredRoute === execution.errorScope.route;
      }
    }
  }
  let executionNoticeTitle: string | undefined;
  if (isExecutionErrorCurrent) {
    executionNoticeTitle = execution.errorMessage;
    if (execution.errorCode === 'expired') {
      executionNoticeTitle = intl.formatMessage({
        id: ETranslations.buy_error_quote_expired__msg,
      });
    } else if (execution.errorCode === 'noRoute') {
      executionNoticeTitle = intl.formatMessage({
        id: ETranslations.swap_page_alert_no_provider_supports_trade,
      });
    }
  }

  const recoveryTitle = () => {
    if (progress?.kind !== 'resume' || resumeAmount === undefined)
      return intl.formatMessage({
        id: ETranslations.earn_guide_verification_pending__msg,
      });
    if (resumeAmount === null)
      return intl.formatMessage({ id: ETranslations.global_network_error });
    if (!resumeAmount)
      return `${intl.formatMessage({ id: ETranslations.earn_insufficient_balance })} · ${progress.symbol}`;
    return `${intl.formatMessage({ id: ETranslations.global_resume })} · ${resumeAmount} ${progress.symbol}`;
  };

  return (
    <StakingFormWrapper onTouchStart={amountKeypad.onFormTouchStart}>
      <YStack testID="usdai-usdc-deposit-form" gap="$4">
        {offerSwitch}
        <YStack gap="$2" position="relative">
          {amountKeypad.renderAmountBox(
            <StakingAmountInput
              title={intl.formatMessage({ id: ETranslations.send_amount })}
              disabled={isLocked}
              hasError={isInsufficient}
              value={displayAmount}
              onChange={onChangeAmount}
              onBlur={onBlurAmount}
              tokenSelectorTriggerProps={{
                selectedTokenImageUri: tokenMeta.logos.usdc,
                selectedTokenSymbol: payToken.token.symbol || 'USDC',
                selectedNetworkImageUri: network?.logoURI,
                ...payWithTrigger,
                disabled:
                  isLocked || payWithTrigger?.disabled || !onOpenPayWith,
                onPress: isLocked ? undefined : onOpenPayWith,
              }}
              balanceProps={{
                value: payToken.amount,
                onPress: isLocked || balanceBN.lte(0) ? undefined : handleMax,
              }}
              inputProps={{
                testID: 'usdai-usdc-amount',
                placeholder: '0',
                autoFocus: !isLocked,
              }}
              valueProps={{
                value: payFiat,
                currency: currencyInfo.symbol,
              }}
              enableMaxAmount={!isLocked && balanceBN.gt(0)}
              onSelectPercentageStage={handleSelectPercentage}
              onRefreshBalance={onRefreshBalance}
              {...amountKeypad.inputProps}
            />,
          )}

          <Stack
            alignSelf="center"
            my="$-4"
            zIndex={1}
            bg="$bgApp"
            p="$1.5"
            borderRadius="$full"
            pointerEvents="none"
          >
            <Icon name="ArrowBottomOutline" size="$5" color="$iconSubdued" />
          </Stack>

          <ManagePageV2ReceiveInput
            receive={receivePreview}
            config={receiveInputConfig}
            fiatSymbol={currencyInfo.symbol}
            payFiatValue={payFiat}
            loading={hasAmount && quote.isQuoting}
          />
        </YStack>

        {isInsufficient ? (
          <SizableText
            testID="usdai-usdc-insufficient-error"
            px="$3.5"
            size="$bodyMd"
            color="$textCritical"
          >
            {intl.formatMessage({
              id: ETranslations.earn_insufficient_balance,
            })}
          </SizableText>
        ) : null}

        {!isInsufficient && quote.hasNoRoute ? (
          <Notice
            testID="usdai-usdc-no-route"
            type="warning"
            title={intl.formatMessage({
              id: ETranslations.swap_page_alert_no_provider_supports_trade,
            })}
          />
        ) : null}

        {!hasRecovery && !isInsufficient && liquidityRisk.level !== 'ok' ? (
          <Notice
            testID="usdai-usdc-liquidity-warning"
            type={
              liquidityRisk.level === 'exceeds_pool_depth'
                ? 'critical'
                : 'warning'
            }
            title={`${intl.formatMessage({ id: ETranslations.defi_pendle_double_check_title })} (> ${intl.formatNumber(Number(liquidityRisk.recommendedMaxSingleUsdc))} USDC)`}
          />
        ) : null}
        {hasRecovery && !execution.isRunning ? (
          <Notice
            testID="usdai-usdc-recovery-notice"
            type="info"
            title={recoveryTitle()}
            action={
              progress.kind === 'resume' && !locked
                ? {
                    primary: intl.formatMessage({
                      id: ETranslations.global_cancel,
                    }),
                    onPrimaryPress: () => {
                      void execution.execute({
                        route: effectiveRoute,
                        amount,
                        dismiss: true,
                      });
                    },
                  }
                : undefined
            }
          />
        ) : null}
        {progress?.kind === 'blocked' ? (
          <Notice
            type="warning"
            title={intl.formatMessage({
              id: ETranslations.earn_pending_transactions_data_out_of_sync,
            })}
          />
        ) : null}

        {executionNoticeTitle ? (
          <Notice
            testID="usdai-usdc-execution-error"
            type="critical"
            title={executionNoticeTitle}
          />
        ) : null}

        {isCompact ? (
          <YStack mb="$-4">
            <EarnFormFold
              shows={hasAmount && (rewardValues.length > 0 || isRewardsPending)}
            >
              <YStack px="$3.5" pb="$4">
                <EarnOutcomeHero
                  testID="usdai-annual-rewards"
                  outcome={rewardOutcome}
                  isPending={isRewardsPending && rewardValues.length === 0}
                  isDimmed={isRewardsPending && rewardValues.length > 0}
                  isUnavailable={
                    hasAmount && !isRewardsPending && rewardValues.length === 0
                  }
                />
              </YStack>
            </EarnFormFold>
          </YStack>
        ) : (
          <YStack px="$3.5">
            <EarnOutcomeHero
              testID="usdai-annual-rewards"
              outcome={rewardOutcome}
              isPending={isRewardsPending && rewardValues.length === 0}
              isDimmed={isRewardsPending && rewardValues.length > 0}
              isUnavailable={
                hasAmount && !isRewardsPending && rewardValues.length === 0
              }
            />
          </YStack>
        )}

        <YStack
          borderWidth={1}
          borderColor="$borderSubdued"
          borderRadius="$3"
          px="$3.5"
          py="$5"
          gap="$4"
        >
          <YStack gap="$3.5">
            {showSwapDetails ? (
              <XStack
                role="button"
                cursor="pointer"
                ai="center"
                jc="space-between"
                onPress={() => setDetailsExpanded((prev) => !prev)}
                testID="usdai-usdc-details-toggle"
              >
                <XStack ai="center" gap="$1.5">
                  <Token
                    size="xs"
                    borderRadius="$1"
                    tokenImageUri={protocolLogoURI || tokenMeta.logos.usdAi}
                  />
                  <SizableText size="$bodyMdMedium" color="$text">
                    USD.AI
                  </SizableText>
                </XStack>
                <XStack ai="center" gap="$1">
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({ id: ETranslations.global_details })}
                  </SizableText>
                  <Icon
                    name={
                      detailsExpanded
                        ? 'ChevronTopSmallSolid'
                        : 'ChevronDownSmallSolid'
                    }
                    size="$5"
                    color="$iconSubdued"
                  />
                </XStack>
              </XStack>
            ) : null}

            {showSwapDetails && detailsExpanded ? (
              <YStack gap="$2.5">
                {isProjectionReady ? (
                  <USDaiNetworkFees
                    swapFee={quote.estimatedFeeFiat}
                    currency={currencyInfo.symbol}
                    route={effectiveRoute}
                    needsSwapApproval={effectiveNeedsSwapApproval}
                    needsContinuationApproval={
                      feeStage.needsContinuationApproval
                    }
                    resumeFrom={feeStage.resumeFrom}
                    mintLabel={mintLabel}
                  />
                ) : null}

                <XStack ai="center" jc="space-between">
                  <SizableText size="$bodySm" color="$textSubdued">
                    {effectiveRoute === 'route_a_direct_susdai'
                      ? intl.formatMessage({ id: ETranslations.global_swap })
                      : [
                          intl.formatMessage({ id: ETranslations.global_swap }),
                          mintLabel,
                          depositLabel,
                        ].join(' · ')}
                  </SizableText>
                  <Stack
                    role="button"
                    cursor="pointer"
                    onPress={isLocked ? undefined : handleToggleRoute}
                    disabled={isLocked}
                    testID="usdai-usdc-route-toggle"
                  >
                    <SizableText size="$bodySmMedium" color="$textInteractive">
                      {intl.formatMessage({ id: ETranslations.global_switch })}
                    </SizableText>
                  </Stack>
                </XStack>

                <Divider />

                <EarnSwapRoute
                  routes={swapRouteNodes}
                  isPlaceholder={!hasAmount}
                />
              </YStack>
            ) : null}

            <XStack ai="center" jc="space-between" gap="$2">
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage(
                  { id: ETranslations.earn_not_enough_token },
                  { token: 'USDC' },
                )}
              </SizableText>
              <XStack ai="center" gap="$2">
                <Button
                  size="small"
                  variant="secondary"
                  borderRadius="$full"
                  disabled={isLocked}
                  onPress={handleOpenTrade}
                  testID="usdai-usdc-trade-btn"
                >
                  {intl.formatMessage({ id: ETranslations.global_trade })}
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  borderRadius="$full"
                  disabled={isLocked}
                  onPress={handleOpenBuy}
                  testID="usdai-usdc-buy-btn"
                >
                  {intl.formatMessage({ id: ETranslations.global_buy })}
                </Button>
              </XStack>
            </XStack>
          </YStack>
        </YStack>
      </YStack>

      <EarnFormFooter
        isInModalContext={Boolean(isInModalContext)}
        animateProgress={false}
        progress={
          showSwapDetails && isProjectionReady && progressSteps.length > 1 ? (
            <USDaiStepProgress steps={progressSteps} />
          ) : undefined
        }
        confirmText={confirmText}
        confirmButtonProps={{
          testID: 'usdai-usdc-deposit-submit',
          onPress: handleConfirm,
          loading:
            execution.isRunning ||
            isCheckingRecovery ||
            (hasAmount && quote.isQuoting),
          disabled: isConfirmDisabled,
        }}
        keypad={amountKeypad.keypad}
        keypadRaised={amountKeypad.keypadRaised}
      />
    </StakingFormWrapper>
  );
}
