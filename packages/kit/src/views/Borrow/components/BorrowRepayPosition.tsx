import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import {
  Dialog,
  Divider,
  Icon,
  IconButton,
  Image,
  Notice,
  NoticeGroup,
  NumberSizeableText,
  Popover,
  SegmentControl,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useEarnAmountKeypad } from '@onekeyhq/kit/src/components/AmountKeypad/useEarnAmountKeypad';
import {
  EarnText,
  getCheckAmountAlertProps,
} from '@onekeyhq/kit/src/components/EarnAlertContent';
import SlippageSettingDialog from '@onekeyhq/kit/src/components/SlippageSettingDialog';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import {
  EarnFormFooter,
  useIsEarnActionInline,
} from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import { EarnTooltip } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip';
import { StakeProgress } from '@onekeyhq/kit/src/views/Staking/components/StakeProgress';
import { StakingAmountInput } from '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput';
import StakingFormWrapper from '@onekeyhq/kit/src/views/Staking/components/StakingFormWrapper';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import { readEarnCheckAmountResponse } from '@onekeyhq/kit/src/views/Staking/utils/utils';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { getServerApiErrorMessage } from '@onekeyhq/shared/src/errors/utils/serverApiErrorMessage';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IBorrowTransactionConfirmation,
  ICheckAmountAlert,
  IEarnText,
  IEarnTooltip,
  IRepayWithCollateralQuote,
} from '@onekeyhq/shared/types/staking';
import { swapSlippageAutoValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapSlippageSegmentItem } from '@onekeyhq/shared/types/swap/types';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import { hasPositiveDebtBalance } from './borrowBalance.utils';
import { BorrowInfoItem } from './BorrowInfoItem';
import {
  appendBorrowRepaySetupState,
  buildBorrowRepayPositionKey,
  buildBorrowRepayWithCollateralConfirmationParams,
  getBorrowRepayProgressStep,
  getEffectiveBorrowRepayNeedsSetupLut,
  isBorrowRepayAllAmount,
  isCollateralRepayEnabled,
} from './borrowRepayPosition.utils';
import { ManagePosition } from './ManagePosition';
import { useAmountInput } from './ManagePosition/hooks/useAmountInput';
import { useTokenSelector } from './ManagePosition/hooks/useTokenSelector';
import { HealthFactorInfo } from './ManagePosition/modules/InfoDisplaySection/HealthFactorInfo';
import { PositionInfo } from './ManagePosition/modules/InfoDisplaySection/PositionInfo';

import type { IManagePositionProps } from './ManagePosition';

export type IRepayCollateralAsset = {
  reserveAddress: string;
  token: {
    address: string;
    name: string;
    symbol: string;
    decimals: number;
    logoURI: string;
  };
  supplied: {
    title: IEarnText;
    description: IEarnText;
  };
};

export type IRepayWithCollateralConfirmParams = {
  amount: string;
  collateralReserveAddress: string;
  repayAll?: boolean;
  slippageBps: number;
  routeKey?: string;
  collateralAmount?: string;
  collateralAsset: IRepayCollateralAsset;
  // Required: the repay tx's LUT-setup decision is driven entirely by this
  // value (the form's effectiveNeedsSetupLut). Keeping it required prevents a
  // future caller from silently omitting it and skipping required setup.
  needsSetupLut: boolean;
  onSetupReadyForRepay?: () => void;
  isActionCurrent?: () => boolean;
};

type IBorrowRepayPositionProps = Omit<
  IManagePositionProps,
  'action' | 'onConfirm'
> & {
  accountAddress?: string;
  onWalletConfirm?: IManagePositionProps['onConfirm'];
  onRepayWithCollateralConfirm: (
    params: IRepayWithCollateralConfirmParams,
  ) => Promise<boolean>;
  collateralAssets: IRepayCollateralAsset[];
  collateralLoading?: boolean;
  defaultCollateralReserveAddress?: string;
  debtBalance?: string;
  needsSetupLut?: boolean;
  repayWithCollateralSetupReadyProgressKey?: string;
  onRepayWithCollateralSetupReadyProgressKeyChange?: (
    progressKey: string,
  ) => void;
};

type IRepayMode = 'wallet' | 'collateral';

const ARROW_OVERLAY_OFFSET = -13;
const ENABLE_COLLATERAL_REPAY_ENTRY = true;

function BorrowInfoTitle({
  title,
  tooltip,
}: {
  title: IEarnText;
  tooltip?: IEarnTooltip;
}) {
  return (
    <XStack ai="center" gap="$1.5">
      <EarnText text={title} color="$textSubdued" size="$bodyMd" />
      <EarnTooltip tooltip={tooltip} />
    </XStack>
  );
}

function CollateralSelectContent({
  assets,
  selectedReserveAddress,
  onSelect,
  closePopover,
}: {
  assets: IRepayCollateralAsset[];
  selectedReserveAddress?: string;
  onSelect: (asset: IRepayCollateralAsset) => void;
  closePopover: () => void;
}) {
  const intl = useIntl();

  return (
    <YStack p="$2">
      <XStack px="$3" pb="$1" justifyContent="space-between">
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_asset })}
        </SizableText>
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_available })}
        </SizableText>
      </XStack>
      {assets.map((item) => {
        const isSelected = item.reserveAddress === selectedReserveAddress;
        return (
          <XStack
            key={item.reserveAddress}
            py="$2"
            px="$3"
            gap="$3"
            alignItems="center"
            justifyContent="space-between"
            hoverStyle={isSelected ? undefined : { bg: '$bgHover' }}
            pressStyle={isSelected ? undefined : { bg: '$bgActive' }}
            bg={isSelected ? '$bgHover' : undefined}
            borderRadius="$2"
            cursor={isSelected ? 'default' : 'pointer'}
            onPress={
              isSelected
                ? undefined
                : () => {
                    onSelect(item);
                    closePopover();
                  }
            }
          >
            <XStack alignItems="center" gap="$2.5">
              <Image
                size="$8"
                borderRadius="$full"
                source={{ uri: item.token.logoURI }}
              />
              <SizableText size="$bodyMdMedium">
                {item.token.symbol}
              </SizableText>
            </XStack>
            <YStack alignItems="flex-end">
              <EarnText text={item.supplied.title} size="$bodyMd" />
              <EarnText
                text={item.supplied.description}
                size="$bodySm"
                color="$textSubdued"
              />
            </YStack>
          </XStack>
        );
      })}
    </YStack>
  );
}

function createCollateralSelectPopoverContent({
  assets,
  selectedReserveAddress,
  onSelect,
}: {
  assets: IRepayCollateralAsset[];
  selectedReserveAddress?: string;
  onSelect: (asset: IRepayCollateralAsset) => void;
}) {
  return function CollateralPopoverContent({
    closePopover,
  }: {
    isOpen?: boolean;
    closePopover: () => void;
  }) {
    return (
      <CollateralSelectContent
        assets={assets}
        selectedReserveAddress={selectedReserveAddress}
        onSelect={onSelect}
        closePopover={closePopover}
      />
    );
  };
}

function hasRemainingCollateralContent(
  data: IBorrowTransactionConfirmation['remainingCollateral'],
): data is NonNullable<IBorrowTransactionConfirmation['remainingCollateral']> {
  return Boolean(data?.title?.text && data?.description?.text);
}

function RemainingCollateralInfo({
  data,
}: {
  data: NonNullable<IBorrowTransactionConfirmation['remainingCollateral']>;
}) {
  if (!hasRemainingCollateralContent(data)) {
    return null;
  }

  return (
    <BorrowInfoItem title={data.title.text}>
      <YStack alignItems="flex-end">
        <SizableText size="$bodyMdMedium">{data.description.text}</SizableText>
      </YStack>
    </BorrowInfoItem>
  );
}

// Native IPC keeps the localized message but strips the response body.
// Empty business messages (e.g. 70018) get an internal interceptor fallback.
function takeRepayBusinessMessage(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'className' in error &&
    error.className === EOneKeyErrorClassNames.OneKeyLocalError &&
    'key' in error &&
    error.key === ETranslations.buy_error_no_quote__msg &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  if (
    !error ||
    typeof error !== 'object' ||
    !('className' in error) ||
    error.className !== EOneKeyErrorClassNames.OneKeyServerApiError ||
    !('httpStatusCode' in error) ||
    error.httpStatusCode !== 200 ||
    !('code' in error) ||
    typeof error.code !== 'number' ||
    error.code <= 0 ||
    !('message' in error) ||
    typeof error.message !== 'string'
  ) {
    return undefined;
  }
  // The form handles business errors, including late responses. Preserve
  // separate transport notices, such as the regional restriction on HTTP 403.
  errorToastUtils.toastIfErrorDisable(error);
  const message = error.message.trim();
  return message === getServerApiErrorMessage({}) ? undefined : message;
}

type IRepayPreviewResult<T> =
  | { data: T; errorMessage?: never }
  | { data?: never; errorMessage: string | undefined };

function repayAlertTexts(alert: ICheckAmountAlert) {
  return [alert?.title, alert?.text, alert?.description]
    .map((item) => (typeof item?.text === 'string' ? item.text.trim() : ''))
    .filter(Boolean);
}

function RepayWithCollateralForm({
  accountId,
  accountAddress,
  networkId,
  providerName,
  borrowMarketAddress,
  borrowReserveAddress,
  balance: _walletBalance,
  maxBalance: _walletMaxBalance,
  debtBalance,
  decimals,
  price,
  tokenSymbol,
  tokenImageUri,
  selectableAssets,
  selectableAssetsLoading,
  onTokenSelect,
  isDisabled,
  beforeFooter,
  isInModalContext = true,
  collateralAssets,
  collateralLoading,
  defaultCollateralReserveAddress,
  needsSetupLut,
  setupReadyProgressKey,
  onSetupReadyProgressKeyChange,
  onRepayWithCollateralConfirm,
  inputTitle,
}: Omit<
  IBorrowRepayPositionProps,
  | 'onWalletConfirm'
  | 'repayWithCollateralSetupReadyProgressKey'
  | 'onRepayWithCollateralSetupReadyProgressKeyChange'
> & {
  setupReadyProgressKey: string;
  onSetupReadyProgressKeyChange: (progressKey: string) => void;
  inputTitle: string;
}) {
  // For collateral repay, use debt balance (how much user owes)
  // Fall back to wallet maxBalance (which is also debt) for backward compatibility
  const balance = debtBalance ?? _walletMaxBalance ?? _walletBalance;
  const maxBalance = debtBalance;
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { handleOpenWebSite } = useBrowserAction().current;
  const [amountValue, setAmountValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [storedQuoteResult, setQuoteResult] =
    useState<IRepayPreviewResult<IRepayWithCollateralQuote>>();
  const [storedConfirmationResult, setConfirmationResult] =
    useState<IRepayPreviewResult<IBorrowTransactionConfirmation>>();
  const [storedCheckAmountMessage, setCheckAmountMessage] = useState('');
  const [storedCheckAmountAlerts, setCheckAmountAlerts] = useState<
    ICheckAmountAlert[]
  >([]);
  const [storedCheckAmountLoading, setCheckAmountLoading] = useState(false);
  const [storedCheckAmountResult, setCheckAmountResult] = useState<
    boolean | undefined
  >();
  const [selectedCollateralState, setSelectedCollateral] = useState<
    IRepayCollateralAsset | undefined
  >();
  const [slippage, setSlippage] = useState<ISwapSlippageSegmentItem>({
    key: ESwapSlippageSegmentKey.AUTO,
    value: swapSlippageAutoValue,
  });
  const repayRequestKeyRef = useRef('');
  const checkAmountRequestKeyRef = useRef('');
  const [
    {
      currencyInfo: { symbol: currencySymbol },
    },
  ] = useSettingsPersistAtom();

  const selectedCollateral = useMemo(
    () =>
      collateralAssets.find(
        (item) =>
          item.reserveAddress === selectedCollateralState?.reserveAddress,
      ),
    [collateralAssets, selectedCollateralState?.reserveAddress],
  );

  useEffect(() => {
    if (!collateralAssets.length) {
      setSelectedCollateral(undefined);
      return;
    }

    setSelectedCollateral((prev) => {
      const preferred =
        prev?.reserveAddress ||
        defaultCollateralReserveAddress ||
        collateralAssets[0].reserveAddress;
      return (
        collateralAssets.find((item) => item.reserveAddress === preferred) ??
        collateralAssets[0]
      );
    });
  }, [collateralAssets, defaultCollateralReserveAddress]);

  const {
    onChangeAmountValue,
    onMax,
    onSelectPercentageStage,
    onBlurAmountValue,
  } = useAmountInput({
    action: 'repay',
    decimals,
    balance,
    maxBalance,
    amountValue,
    setAmountValue,
  });
  // Typed as the repay from the wallet beside it (ManagePosition), so the
  // keypad stays the same as the two are switched. 100% is Max
  const isActionInline = useIsEarnActionInline(Boolean(isInModalContext));
  const amountKeypad = useEarnAmountKeypad({
    isInAppKeypad: platformEnv.isNative && !isActionInline,
    testIDPrefix: 'borrow-collateral-repay-amount',
    value: amountValue,
    onChange: onChangeAmountValue,
    maxDecimals: decimals ?? 6,
    balance,
    onSelectStage: (stage) =>
      stage === 100 ? onMax() : onSelectPercentageStage(stage),
    tokenSymbol,
    disabled: Boolean(isDisabled) || submitting,
  });

  const { tokenSelectorTriggerProps } = useTokenSelector({
    action: 'repay',
    accountId,
    networkId,
    providerName,
    borrowMarketAddress,
    borrowReserveAddress,
    tokenSymbol,
    tokenImageUri,
    selectableAssets,
    selectableAssetsLoading,
    onTokenSelect,
    setAmountValue,
  });

  const normalizedAmount = useMemo(() => {
    if (!amountValue) {
      return '0';
    }
    const amountBN = new BigNumber(amountValue);
    if (amountBN.isNaN() || amountValue.endsWith('.')) {
      return '0';
    }
    return amountBN.toFixed();
  }, [amountValue]);

  const currentValue = useMemo(() => {
    const amountBN = new BigNumber(amountValue || '0');
    const priceBN = new BigNumber(price || '0');
    if (
      amountBN.isNaN() ||
      priceBN.isNaN() ||
      amountBN.lte(0) ||
      priceBN.lte(0)
    ) {
      return undefined;
    }
    return amountBN.multipliedBy(priceBN).toFixed();
  }, [amountValue, price]);

  const isRepayAll = useMemo(() => {
    return isBorrowRepayAllAmount({
      amount: normalizedAmount,
      debtBalance: balance,
    });
  }, [balance, normalizedAmount]);

  const hasDebtPosition = useMemo(() => {
    return hasPositiveDebtBalance(balance);
  }, [balance]);

  const slippageBps = useMemo(
    () =>
      new BigNumber(slippage.value || 0)
        .times(100)
        .integerValue(BigNumber.ROUND_HALF_UP)
        .toNumber(),
    [slippage.value],
  );
  const repayScopeKey = useMemo(
    () =>
      JSON.stringify([
        accountId,
        networkId,
        accountAddress
          ? normalizeTaskAccountAddress(networkId, accountAddress)
          : undefined,
        providerName,
        borrowMarketAddress,
        borrowReserveAddress,
      ]),
    [
      accountId,
      accountAddress,
      borrowMarketAddress,
      borrowReserveAddress,
      networkId,
      providerName,
    ],
  );

  const repayProgressKey = useMemo(() => {
    // Once the debt is cleared, stop auto re-quoting with the stale input value.
    return buildBorrowRepayPositionKey({
      amount: normalizedAmount,
      collateralReserveAddress: selectedCollateral?.reserveAddress,
      repayAll: isRepayAll,
      slippageBps,
      hasDebtPosition,
      scopeKey: repayScopeKey,
    });
  }, [
    hasDebtPosition,
    isRepayAll,
    normalizedAmount,
    repayScopeKey,
    selectedCollateral?.reserveAddress,
    slippageBps,
  ]);
  const repayActionScope = useCommittedEarnScopeGuard(repayProgressKey);

  const effectiveNeedsSetupLut = useMemo(
    () =>
      getEffectiveBorrowRepayNeedsSetupLut({
        progressKey: repayProgressKey,
        needsSetupLut,
        setupReadyProgressKey,
      }),
    [needsSetupLut, repayProgressKey, setupReadyProgressKey],
  );

  const repayRequestKey = useMemo(
    () =>
      appendBorrowRepaySetupState({
        requestKey: repayProgressKey,
        needsSetupLut: effectiveNeedsSetupLut,
      }),
    [effectiveNeedsSetupLut, repayProgressKey],
  );

  const checkAmountRequestKey = useMemo(() => {
    const requestKey = buildBorrowRepayPositionKey({
      amount: normalizedAmount,
      collateralReserveAddress: selectedCollateral?.reserveAddress,
      repayAll: isRepayAll,
      hasDebtPosition,
      scopeKey: repayScopeKey,
    });
    return appendBorrowRepaySetupState({
      requestKey,
      needsSetupLut: effectiveNeedsSetupLut,
    });
  }, [
    effectiveNeedsSetupLut,
    hasDebtPosition,
    isRepayAll,
    normalizedAmount,
    repayScopeKey,
    selectedCollateral?.reserveAddress,
  ]);
  const repayRequestScope = useCommittedEarnScopeGuard(repayRequestKey);
  const checkAmountRequestScope = useCommittedEarnScopeGuard(
    checkAmountRequestKey,
  );

  const setupProgressStep = useMemo(
    () =>
      getBorrowRepayProgressStep({
        progressKey: repayProgressKey,
        needsSetupLut: effectiveNeedsSetupLut,
        setupReadyProgressKey,
      }),
    [effectiveNeedsSetupLut, repayProgressKey, setupReadyProgressKey],
  );

  const displaySlippageText = useMemo(() => {
    if (slippage.key === ESwapSlippageSegmentKey.AUTO) {
      return `${intl.formatMessage({
        id: ETranslations.slippage_tolerance_switch_auto,
      })} (${slippage.value}%)`;
    }

    return `${slippage.value}%`;
  }, [intl, slippage]);

  const handleOpenSlippage = useCallback(() => {
    Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.slippage_tolerance_title,
      }),
      renderContent: (
        <SlippageSettingDialog
          swapSlippage={slippage}
          autoValue={swapSlippageAutoValue}
          onSave={(item, close) => {
            setSlippage(item);
            void close({ flag: 'save' });
          }}
          isMEV={false}
        />
      ),
    });
  }, [intl, slippage]);

  const debouncedFetchQuote = useDebouncedCallback(
    async (
      value: string,
      collateralReserveAddress: string,
      repayAll: boolean,
      currentSlippageBps: number,
      requestKey: string,
      isCurrent: () => boolean,
    ) => {
      if (repayRequestKeyRef.current !== requestKey || !isCurrent()) {
        return;
      }

      const amountBN = new BigNumber(value || '0');
      if (amountBN.isNaN() || amountBN.lte(0)) {
        return;
      }

      try {
        const resp =
          await backgroundApiProxy.serviceStaking.getBorrowRepayWithCollateralQuote(
            {
              accountId,
              networkId,
              expectedAccountAddress: accountAddress,
              provider: providerName,
              marketAddress: borrowMarketAddress,
              reserveAddress: borrowReserveAddress,
              collateralReserveAddress,
              amount: value,
              repayAll,
              slippageBps: currentSlippageBps,
            },
          );
        if (repayRequestKeyRef.current === requestKey && isCurrent()) {
          setQuoteResult({ data: resp });
        }
      } catch (error) {
        const message = takeRepayBusinessMessage(error);
        if (repayRequestKeyRef.current === requestKey && isCurrent()) {
          setQuoteResult({ errorMessage: message });
        }
      }
    },
    350,
  );

  useEffect(() => {
    debouncedFetchQuote.cancel();
    repayRequestKeyRef.current = repayRequestKey;
    setQuoteResult(undefined);

    if (!repayRequestKey || !selectedCollateral) {
      return;
    }

    let active = true;
    const isScopeCurrent = repayRequestScope.capture();
    void debouncedFetchQuote(
      normalizedAmount,
      selectedCollateral.reserveAddress,
      isRepayAll,
      slippageBps,
      repayRequestKey,
      () => active && isScopeCurrent(),
    );
    return () => {
      active = false;
      debouncedFetchQuote.cancel();
    };
  }, [
    debouncedFetchQuote,
    isRepayAll,
    normalizedAmount,
    repayRequestKey,
    repayRequestScope,
    selectedCollateral,
    slippageBps,
  ]);

  const debouncedFetchConfirmation = useDebouncedCallback(
    async (
      value: string,
      collateralReserveAddress: string,
      repayAll: boolean,
      currentSlippageBps: number,
      requestKey: string,
      isCurrent: () => boolean,
    ) => {
      if (repayRequestKeyRef.current !== requestKey || !isCurrent()) {
        return;
      }

      try {
        const resp =
          await backgroundApiProxy.serviceStaking.getBorrowTransactionConfirmation(
            {
              ...buildBorrowRepayWithCollateralConfirmationParams({
                accountId,
                networkId,
                provider: providerName,
                marketAddress: borrowMarketAddress,
                reserveAddress: borrowReserveAddress,
                amount: value,
                collateralReserveAddress,
                repayAll,
                slippageBps: currentSlippageBps,
              }),
              expectedAccountAddress: accountAddress,
            },
          );
        if (repayRequestKeyRef.current === requestKey && isCurrent()) {
          setConfirmationResult({ data: resp });
        }
      } catch (error) {
        const message = takeRepayBusinessMessage(error);
        if (repayRequestKeyRef.current === requestKey && isCurrent()) {
          setConfirmationResult({ errorMessage: message });
        }
      }
    },
    350,
  );

  useEffect(() => {
    debouncedFetchConfirmation.cancel();
    repayRequestKeyRef.current = repayRequestKey;
    setConfirmationResult(undefined);

    if (!repayRequestKey || !selectedCollateral) {
      return;
    }

    let active = true;
    const isScopeCurrent = repayRequestScope.capture();
    void debouncedFetchConfirmation(
      normalizedAmount,
      selectedCollateral.reserveAddress,
      isRepayAll,
      slippageBps,
      repayRequestKey,
      () => active && isScopeCurrent(),
    );
    return () => {
      active = false;
      debouncedFetchConfirmation.cancel();
    };
  }, [
    debouncedFetchConfirmation,
    isRepayAll,
    normalizedAmount,
    repayRequestKey,
    repayRequestScope,
    selectedCollateral,
    slippageBps,
  ]);

  const debouncedCheckAmount = useDebouncedCallback(
    async (
      value: string,
      collateralReserveAddress: string,
      repayAll: boolean,
      requestKey: string,
      isCurrent: () => boolean,
    ) => {
      if (checkAmountRequestKeyRef.current !== requestKey || !isCurrent()) {
        return;
      }

      setCheckAmountLoading(true);
      try {
        const resp =
          await backgroundApiProxy.serviceStaking.getBorrowCheckAmount({
            accountId,
            networkId,
            expectedAccountAddress: accountAddress,
            provider: providerName,
            marketAddress: borrowMarketAddress,
            reserveAddress: borrowReserveAddress,
            action: 'repayWithCollateral',
            amount: value,
            repayAll,
            collateralReserveAddress,
          });

        if (checkAmountRequestKeyRef.current !== requestKey || !isCurrent()) {
          return;
        }

        const verdict = readEarnCheckAmountResponse(resp);
        const result: unknown = resp.data?.result;
        if (verdict.passed && typeof result === 'boolean') {
          const alerts = verdict.alerts.filter((alert) => {
            const label = alert?.button?.text?.text;
            return (
              repayAlertTexts(alert).length ||
              (typeof label === 'string' && label.trim())
            );
          });
          setCheckAmountMessage(
            !result && !alerts.some((alert) => repayAlertTexts(alert).length)
              ? intl.formatMessage({
                  id: ETranslations.defi_action_invalid_amount__msg,
                })
              : '',
          );
          setCheckAmountAlerts(alerts);
          setCheckAmountResult(result);
        } else {
          // A success that says neither yes nor no holds the repay as a
          // failure does
          setCheckAmountMessage(
            (!verdict.passed && verdict.message) ||
              intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
          );
          setCheckAmountAlerts([]);
          setCheckAmountResult(false);
        }
      } catch (error) {
        const message = takeRepayBusinessMessage(error);
        if (checkAmountRequestKeyRef.current === requestKey && isCurrent()) {
          setCheckAmountMessage(
            message ||
              intl.formatMessage({ id: ETranslations.global_network_error }),
          );
          setCheckAmountAlerts([]);
          setCheckAmountResult(false);
        }
      } finally {
        if (checkAmountRequestKeyRef.current === requestKey && isCurrent()) {
          setCheckAmountLoading(false);
        }
      }
    },
    300,
  );

  useEffect(() => {
    debouncedCheckAmount.cancel();
    checkAmountRequestKeyRef.current = checkAmountRequestKey;
    setCheckAmountMessage('');
    setCheckAmountAlerts([]);
    setCheckAmountResult(undefined);
    setCheckAmountLoading(false);

    if (!checkAmountRequestKey || !selectedCollateral) {
      return;
    }

    let active = true;
    const isScopeCurrent = checkAmountRequestScope.capture();
    void debouncedCheckAmount(
      normalizedAmount,
      selectedCollateral.reserveAddress,
      isRepayAll,
      checkAmountRequestKey,
      () => active && isScopeCurrent(),
    );
    return () => {
      active = false;
      debouncedCheckAmount.cancel();
    };
  }, [
    checkAmountRequestKey,
    checkAmountRequestScope,
    debouncedCheckAmount,
    isRepayAll,
    normalizedAmount,
    selectedCollateral,
  ]);

  const isRepayRequestCurrent = repayRequestKeyRef.current === repayRequestKey;
  const quoteResult = isRepayRequestCurrent ? storedQuoteResult : undefined;
  const quote = quoteResult?.data;
  const confirmationResult = isRepayRequestCurrent
    ? storedConfirmationResult
    : undefined;
  const transactionConfirmation = confirmationResult?.data;
  const previewLoading =
    !!repayRequestKey && (!quoteResult || !confirmationResult);
  const isCheckAmountRequestCurrent =
    checkAmountRequestKeyRef.current === checkAmountRequestKey;
  const checkAmountMessage = isCheckAmountRequestCurrent
    ? storedCheckAmountMessage
    : '';
  const checkAmountAlerts = isCheckAmountRequestCurrent
    ? storedCheckAmountAlerts
    : [];
  const checkAmountResult = isCheckAmountRequestCurrent
    ? storedCheckAmountResult
    : undefined;
  const checkAmountLoading = isCheckAmountRequestCurrent
    ? storedCheckAmountLoading
    : Boolean(checkAmountRequestKey);

  const isCheckAmountMessageError = useMemo(
    () => amountValue.length > 0 && !!checkAmountMessage,
    [amountValue.length, checkAmountMessage],
  );
  // Parallel checks may report the same reason or different adjustments.
  const previewErrors = new Set(
    [quoteResult?.errorMessage, confirmationResult?.errorMessage].filter(
      (message): message is string => !!message,
    ),
  );
  if (
    !previewErrors.size &&
    ((quoteResult && !quote) ||
      (confirmationResult && !transactionConfirmation))
  ) {
    previewErrors.add(
      intl.formatMessage({ id: ETranslations.defi_action_unavailable__msg }),
    );
  }
  previewErrors.delete(checkAmountMessage);
  for (const text of checkAmountAlerts.flatMap(repayAlertTexts)) {
    previewErrors.delete(text);
  }

  const isAmountInvalid = useMemo(
    () =>
      BigNumber(amountValue || '0').isNaN() ||
      (typeof amountValue === 'string' && amountValue.endsWith('.')),
    [amountValue],
  );

  const isRepayBlocked = useMemo(
    () => Boolean(transactionConfirmation?.blockRepay),
    [transactionConfirmation?.blockRepay],
  );

  const isButtonDisabled = useMemo(() => {
    const amountBN = new BigNumber(normalizedAmount);
    return (
      !!isDisabled ||
      !hasDebtPosition ||
      isAmountInvalid ||
      amountBN.lte(0) ||
      !selectedCollateral ||
      !quote?.swapIn ||
      !transactionConfirmation ||
      isRepayBlocked ||
      isCheckAmountMessageError ||
      // Only a check that answered yes for this amount lets the repay through
      checkAmountResult !== true ||
      checkAmountLoading
    );
  }, [
    checkAmountLoading,
    checkAmountResult,
    hasDebtPosition,
    isCheckAmountMessageError,
    isAmountInvalid,
    isDisabled,
    isRepayBlocked,
    normalizedAmount,
    quote?.swapIn,
    selectedCollateral,
    transactionConfirmation,
  ]);

  const collateralPopoverTitle = useMemo(
    () => intl.formatMessage({ id: ETranslations.token_selector_title }),
    [intl],
  );

  const collateralTrigger = useMemo(() => {
    if (!selectedCollateral) {
      if (collateralLoading) {
        return (
          <XStack
            alignItems="center"
            m="$1.5"
            mb="$0"
            p="$2"
            borderRadius="$2"
            maxWidth="$44"
          >
            <Skeleton w="$7" h="$7" mr="$2" radius="round" />
            <Skeleton w="$16" h="$6" />
          </XStack>
        );
      }
      return null;
    }

    const content = (
      <XStack
        alignItems="center"
        m="$1.5"
        mb="$0"
        p="$2"
        borderRadius="$2"
        userSelect="none"
        maxWidth="$44"
      >
        <Image
          mr="$2"
          size="$7"
          borderRadius="$full"
          source={{ uri: selectedCollateral.token.logoURI }}
        />
        <SizableText size="$headingXl" numberOfLines={1} flexShrink={1}>
          {selectedCollateral.token.symbol}
        </SizableText>
        {collateralAssets.length > 1 ? (
          <Icon
            flexShrink={0}
            name="ChevronDownSmallOutline"
            size="$5"
            mr="$-1"
            color="$iconSubdued"
          />
        ) : null}
      </XStack>
    );

    if (collateralAssets.length <= 1) {
      return content;
    }

    return (
      <Popover
        title={collateralPopoverTitle}
        renderTrigger={content}
        floatingPanelProps={{ w: '$72' }}
        renderContent={createCollateralSelectPopoverContent({
          assets: collateralAssets,
          selectedReserveAddress: selectedCollateral.reserveAddress,
          onSelect: setSelectedCollateral,
        })}
      />
    );
  }, [
    collateralAssets,
    collateralLoading,
    collateralPopoverTitle,
    selectedCollateral,
  ]);

  const usingAmountText = quote?.swapIn ?? (repayRequestKey ? '-' : '0');

  const priceImpactInfo = useMemo(() => {
    if (!quote?.maxPriceImpact) {
      return undefined;
    }
    const impactPct = new BigNumber(quote.maxPriceImpact);
    if (impactPct.isNaN()) {
      return undefined;
    }
    const pctFormatted = `${impactPct.toFixed(2)}%`;
    // Debt repayment fiat value = swapIn (collateral) × fillPrice (debt per collateral) × debtTokenPrice
    const swapInBN = new BigNumber(quote.swapIn || '0');
    const fillPriceBN = new BigNumber(quote.fillPrice || '0');
    const priceBN = new BigNumber(price || '0');
    if (swapInBN.lte(0) || fillPriceBN.lte(0) || priceBN.lte(0)) {
      return { pctFormatted };
    }
    const fiatValue = swapInBN
      .multipliedBy(fillPriceBN)
      .multipliedBy(priceBN)
      .toFixed();
    return { fiatValue, pctFormatted };
  }, [quote?.maxPriceImpact, quote?.swapIn, quote?.fillPrice, price]);

  const quoteSummary = useMemo(() => {
    if (
      !quote?.fillPrice ||
      !selectedCollateral?.token.symbol ||
      !tokenSymbol
    ) {
      return undefined;
    }
    return `1 ${selectedCollateral.token.symbol} = ${quote.fillPrice} ${tokenSymbol}`;
  }, [quote?.fillPrice, selectedCollateral?.token.symbol, tokenSymbol]);

  const handleSubmit = async () => {
    if (!selectedCollateral || isButtonDisabled || submitting) {
      return;
    }
    try {
      const isActionCurrent = repayActionScope.capture();
      if (!isActionCurrent()) return;
      setSubmitting(true);
      const submittedSuccessfully = await onRepayWithCollateralConfirm({
        amount: normalizedAmount,
        collateralReserveAddress: selectedCollateral.reserveAddress,
        repayAll: isRepayAll,
        slippageBps,
        routeKey: quote?.routeKey,
        collateralAmount: quote?.swapIn,
        collateralAsset: selectedCollateral,
        needsSetupLut: effectiveNeedsSetupLut,
        isActionCurrent,
        onSetupReadyForRepay: repayProgressKey
          ? () => {
              onSetupReadyProgressKeyChange(repayProgressKey);
            }
          : undefined,
      });
      if (submittedSuccessfully) {
        onSetupReadyProgressKeyChange('');
        setAmountValue('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const arrowOverlayStyle = useMemo(() => {
    if (!platformEnv.isNative) {
      return { transform: 'translate(-50%, -50%)' as const };
    }

    return {
      transform: [
        { translateX: ARROW_OVERLAY_OFFSET },
        { translateY: ARROW_OVERLAY_OFFSET },
      ] as const,
    };
  }, []);

  return (
    <>
      <StakingFormWrapper onTouchStart={amountKeypad.onFormTouchStart}>
        <YStack gap="$3">
          <Stack
            position="relative"
            collapsable={platformEnv.isNativeAndroid ? false : undefined}
            opacity={isDisabled ? 0.7 : 1}
          >
            {amountKeypad.renderAmountBox(
              <StakingAmountInput
                title={inputTitle}
                disabled={!!isDisabled}
                hasError={isCheckAmountMessageError}
                value={amountValue}
                onChange={onChangeAmountValue}
                onBlur={onBlurAmountValue}
                tokenSelectorTriggerProps={tokenSelectorTriggerProps}
                inputProps={{
                  placeholder: '0',
                  autoFocus: !isDisabled,
                }}
                balanceProps={{
                  value: balance,
                  iconText: intl.formatMessage({
                    id: ETranslations.defi_borrow_repay_remaining_debt,
                  }),
                  onPress: isDisabled ? undefined : onMax,
                }}
                valueProps={{
                  value: currentValue,
                  currency: currentValue ? currencySymbol : undefined,
                }}
                enableMaxAmount
                maxAmountText={intl.formatMessage({
                  id: ETranslations.global_max,
                })}
                onSelectPercentageStage={onSelectPercentageStage}
                {...amountKeypad.inputProps}
              />,
            )}
            <Stack mt="$2">
              <YStack borderRadius="$3" bg="$bgSubdued">
                <XStack justifyContent="space-between" pt="$2.5" px="$3.5">
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.global_pay,
                    })}
                  </SizableText>
                </XStack>
                <XStack alignItems="center" justifyContent="space-between">
                  <Stack flex={1} px="$3.5" pt="$3" pb="$2.5">
                    <SizableText size="$heading3xl">
                      {usingAmountText}
                    </SizableText>
                  </Stack>
                  {collateralTrigger}
                </XStack>
                <XStack
                  px="$3.5"
                  pb="$2"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  {priceImpactInfo?.fiatValue ? (
                    <SizableText size="$bodySm" color="$textSubdued">
                      <NumberSizeableText
                        size="$bodySm"
                        color="$textSubdued"
                        formatter="value"
                        formatterOptions={{
                          currency: currencySymbol,
                        }}
                      >
                        {priceImpactInfo.fiatValue}
                      </NumberSizeableText>
                      {` (${priceImpactInfo.pctFormatted})`}
                    </SizableText>
                  ) : (
                    <SizableText size="$bodySm" color="$textSubdued">
                      {priceImpactInfo?.pctFormatted ?? '-'}
                    </SizableText>
                  )}
                  {selectedCollateral ? (
                    <EarnText
                      text={{
                        ...selectedCollateral.supplied.title,
                        text: `${intl.formatMessage({
                          id: ETranslations.global_available,
                        })} ${selectedCollateral.supplied.title.text ?? ''}`,
                      }}
                      size="$bodySm"
                      color="$textSubdued"
                    />
                  ) : null}
                </XStack>
              </YStack>
            </Stack>

            <Stack
              ai="center"
              position="absolute"
              top="50%"
              left="50%"
              zIndex={2}
              pointerEvents="none"
              style={arrowOverlayStyle}
            >
              <IconButton
                testID="borrow-icon-btn"
                alignSelf="center"
                bg="$bgApp"
                variant="tertiary"
                icon="ArrowTopOutline"
                iconProps={{
                  color: '$icon',
                }}
                size="small"
                disabled
                opacity={1}
              />
            </Stack>
          </Stack>

          <NoticeGroup>
            {isCheckAmountMessageError ? (
              <Notice type="critical" announce title={checkAmountMessage} />
            ) : null}
            {Array.from(previewErrors, (message) => (
              <Notice key={message} type="critical" announce title={message} />
            ))}

            {isRepayBlocked ? (
              <Notice
                type="critical"
                announce
                title={intl.formatMessage({
                  id: ETranslations.defi_liquidation_reminder,
                })}
                description={intl.formatMessage({
                  id: ETranslations.defi_liquidation_withdraw_desc,
                })}
              />
            ) : null}

            {effectiveNeedsSetupLut ? (
              <Notice
                type="info"
                title={intl.formatMessage({
                  id: ETranslations.defi_account_activation_fee_notice,
                })}
              />
            ) : null}

            {checkAmountAlerts.length > 0
              ? checkAmountAlerts.map((alert, index) => (
                  <Notice
                    key={`${alert.type}-${index}`}
                    {...getCheckAmountAlertProps(alert)}
                    action={
                      alert.button
                        ? {
                            primary: alert.button.text.text,
                            onPrimaryPress: () => {
                              if (alert.button?.data?.link) {
                                handleOpenWebSite({
                                  navigation,
                                  useCurrentWindow: false,
                                  webSite: {
                                    url: alert.button.data.link,
                                    title: alert.button.data.link,
                                    logo: undefined,
                                    sortIndex: undefined,
                                  },
                                });
                              }
                            },
                          }
                        : undefined
                    }
                  />
                ))
              : null}
          </NoticeGroup>

          <YStack
            p="$3.5"
            pt="$5"
            borderRadius="$3"
            borderWidth={1}
            borderColor="$borderSubdued"
            gap="$5"
          >
            {quoteSummary ? (
              <>
                <BorrowInfoItem
                  title={
                    <EarnText
                      text={{ text: quoteSummary }}
                      color="$text"
                      size="$bodyMdMedium"
                    />
                  }
                />
                <Divider />
              </>
            ) : null}

            {transactionConfirmation?.healthFactor ? (
              <HealthFactorInfo
                data={transactionConfirmation.healthFactor}
                liquidationAt={transactionConfirmation.liquidationAt}
              />
            ) : null}

            {transactionConfirmation?.myBorrow ? (
              <PositionInfo
                type="borrow"
                data={transactionConfirmation.myBorrow}
              />
            ) : null}

            {transactionConfirmation?.healthFactor ||
            transactionConfirmation?.myBorrow ? (
              <Divider />
            ) : null}

            {hasRemainingCollateralContent(
              transactionConfirmation?.remainingCollateral,
            ) ? (
              <RemainingCollateralInfo
                data={transactionConfirmation.remainingCollateral}
              />
            ) : null}

            <BorrowInfoItem
              title={
                <BorrowInfoTitle
                  title={
                    transactionConfirmation?.slippage?.title ?? {
                      text: intl.formatMessage({
                        id: ETranslations.slippage_tolerance_title,
                      }),
                    }
                  }
                  tooltip={transactionConfirmation?.slippage?.tooltip}
                />
              }
            >
              <XStack
                alignItems="center"
                gap="$1"
                userSelect="none"
                onPress={handleOpenSlippage}
              >
                <SizableText size="$bodyMdMedium">
                  {displaySlippageText}
                </SizableText>
                <Icon
                  name="ChevronRightSmallOutline"
                  size="$5"
                  color="$iconSubdued"
                />
              </XStack>
            </BorrowInfoItem>

            {transactionConfirmation?.fee?.description?.text ? (
              <BorrowInfoItem
                title={
                  <BorrowInfoTitle
                    title={transactionConfirmation.fee.title}
                    tooltip={transactionConfirmation.fee.tooltip}
                  />
                }
              >
                <SizableText size="$bodyMdMedium">
                  {transactionConfirmation.fee.description.text}
                </SizableText>
              </BorrowInfoItem>
            ) : null}
          </YStack>
        </YStack>
      </StakingFormWrapper>

      {beforeFooter}
      {/* As every Earn form's: one button the form's full width, in the
          modal's footer or under the form, the steps above it */}
      <EarnFormFooter
        isInModalContext={Boolean(isInModalContext)}
        progress={
          setupProgressStep ? (
            <StakeProgress
              currentStep={setupProgressStep}
              step1LabelId={ETranslations.defi_refundable_setup_fee}
              step2LabelId={ETranslations.defi_repay}
            />
          ) : null
        }
        confirmText={intl.formatMessage({ id: ETranslations.defi_repay })}
        confirmButtonProps={{
          onPress: handleSubmit,
          loading: submitting || checkAmountLoading || previewLoading,
          disabled: isButtonDisabled,
        }}
        keypad={amountKeypad.keypad}
        keypadRaised={amountKeypad.keypadRaised}
      />
    </>
  );
}

export function BorrowRepayPosition({
  onWalletConfirm,
  onRepayWithCollateralConfirm,
  collateralAssets,
  collateralLoading,
  defaultCollateralReserveAddress,
  needsSetupLut,
  repayWithCollateralSetupReadyProgressKey,
  onRepayWithCollateralSetupReadyProgressKeyChange,
  debtBalance,
  ...props
}: IBorrowRepayPositionProps) {
  const intl = useIntl();
  const [mode, setMode] = useState<IRepayMode>('wallet');
  // Both repay modes label the box "Amount" (D470, P273), not the action
  const amountTitle =
    props.inputTitle ??
    intl.formatMessage({ id: ETranslations.content__amount });
  const [
    internalRepayWithCollateralSetupReadyProgressKey,
    setInternalRepayWithCollateralSetupReadyProgressKey,
  ] = useState('');
  const setupReadyProgressKey =
    repayWithCollateralSetupReadyProgressKey ??
    internalRepayWithCollateralSetupReadyProgressKey;
  const handleSetupReadyProgressKeyChange = useCallback(
    (progressKey: string) => {
      if (onRepayWithCollateralSetupReadyProgressKeyChange) {
        onRepayWithCollateralSetupReadyProgressKeyChange(progressKey);
        return;
      }
      setInternalRepayWithCollateralSetupReadyProgressKey(progressKey);
    },
    [onRepayWithCollateralSetupReadyProgressKeyChange],
  );
  const modeOptions = [
    {
      label: intl.formatMessage({
        id: ETranslations.defi_from_wallet_balance,
      }),
      value: 'wallet' as const,
    },
    {
      label: intl.formatMessage({
        id: ETranslations.defi_with_collateral,
      }),
      value: 'collateral' as const,
    },
  ];

  // Hide the entry for this release while keeping the collateral repay flow
  // implemented behind the flag.
  const shouldEnableCollateralRepay =
    ENABLE_COLLATERAL_REPAY_ENTRY &&
    isCollateralRepayEnabled({
      providerName: props.providerName,
      debtBalance,
      collateralLoading,
      collateralAssetCount: collateralAssets.length,
    });

  if (!shouldEnableCollateralRepay) {
    return (
      <ManagePosition
        {...props}
        inputTitle={amountTitle}
        action="repay"
        debtBalance={debtBalance}
        onConfirm={onWalletConfirm}
      />
    );
  }

  return (
    <YStack>
      <XStack px="$5" pt="$4" pb="$4">
        <SegmentControl
          fullWidth
          h={32}
          p="$0.5"
          gap="$0.5"
          borderRadius="$2.5"
          borderCurve="continuous"
          value={mode}
          options={modeOptions}
          onChange={(value) => {
            setMode(value as IRepayMode);
          }}
          slotBackgroundColor="$bgStrong"
          activeBackgroundColor="$whiteA12"
          activeTextColor="$textOnBrightColor"
          inactiveTextColor="$textSubdued"
          segmentControlItemStyleProps={{
            h: 28,
            py: '$1',
            px: '$2',
            borderRadius: '$2',
            borderCurve: 'continuous',
          }}
        />
      </XStack>

      {mode === 'wallet' ? (
        <ManagePosition
          {...props}
          inputTitle={amountTitle}
          action="repay"
          debtBalance={debtBalance}
          onConfirm={onWalletConfirm}
        />
      ) : (
        <RepayWithCollateralForm
          {...props}
          inputTitle={amountTitle}
          onRepayWithCollateralConfirm={onRepayWithCollateralConfirm}
          collateralAssets={collateralAssets}
          collateralLoading={collateralLoading}
          defaultCollateralReserveAddress={defaultCollateralReserveAddress}
          needsSetupLut={needsSetupLut}
          setupReadyProgressKey={setupReadyProgressKey}
          onSetupReadyProgressKeyChange={handleSetupReadyProgressKeyChange}
          debtBalance={debtBalance}
        />
      )}
    </YStack>
  );
}
