import type { PropsWithChildren } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import {
  Image,
  Notice,
  NoticeGroup,
  Page,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  PercentageStageOnKeyboard,
  calcPercentBalance,
} from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard';
import { useAmountInputFocus } from '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useBrowserAction } from '@onekeyhq/kit/src/states/jotai/contexts/discovery';
import { validateAmountInputForStaking } from '@onekeyhq/kit/src/utils/validateAmountInput';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getEarnProviderDisplayName } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import {
  ECheckAmountActionType,
  type ICheckAmountAlert,
  type IEarnEstimateFeeResp,
} from '@onekeyhq/shared/types/staking';

import {
  countDecimalPlaces,
  getTypedAmountValue,
  readEarnCheckAmountResponse,
} from '../../utils/utils';
import { CalculationList, CalculationListItem } from '../CalculationList';
import { EARN_FULL_WIDTH_BUTTONS, EARN_HALF_BUTTON } from '../EarnFormFooter';
import { EstimateNetworkFee } from '../EstimateNetworkFee';
import { getCheckAmountAlertProps } from '../ProtocolDetails/EarnText';
import {
  StakingAmountInput,
  useOnBlurAmountValue,
} from '../StakingAmountInput';
import StakingFormWrapper from '../StakingFormWrapper';
import { ValuePriceListItem } from '../ValuePriceListItem';

type IClaimCheckAmountResult = {
  key: string;
  message: string;
  alerts: ICheckAmountAlert[];
  fetchFailed: boolean;
};

type IUniversalClaimProps = {
  accountId: string;
  networkId: string;

  balance: string;
  price: string;

  tokenImageUri?: string;
  tokenSymbol?: string;
  providerLogo?: string;
  providerName?: string;
  providerLabel?: string;
  initialAmount?: string;
  rate?: string;
  minAmount?: string;
  decimals?: number;

  estimateFeeResp?: IEarnEstimateFeeResp;

  onConfirm?: (amount: string) => Promise<void>;
};

export const UniversalClaim = ({
  accountId,
  networkId,
  balance,
  price: inputPrice,
  tokenImageUri,
  tokenSymbol,
  providerLogo,
  providerName,
  providerLabel,
  initialAmount,
  minAmount = '0',
  rate = '1',
  decimals,
  estimateFeeResp,
  onConfirm,
}: PropsWithChildren<IUniversalClaimProps>) => {
  const intl = useIntl();
  const { isAmountFocused, onAmountFocusChange } = useAmountInputFocus();
  const navigation = useAppNavigation();
  const { handleOpenWebSite } = useBrowserAction().current;
  const price = Number(inputPrice) > 0 ? inputPrice : '0';
  const [loading, setLoading] = useState<boolean>(false);
  const [amountValue, setAmountValue] = useState(initialAmount ?? '');
  const [
    {
      currencyInfo: { symbol },
    },
  ] = useSettingsPersistAtom();

  const network = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getNetwork({
        networkId,
      }),
    [networkId],
  ).result;

  const onPress = useCallback(async () => {
    try {
      setLoading(true);
      await onConfirm?.(amountValue);
    } finally {
      setLoading(false);
    }
  }, [amountValue, onConfirm]);

  // Claim waits for the check of the amount on screen, and only a check that
  // passed lets it through
  const checkAmountValue = getTypedAmountValue(amountValue);
  const isCheckableAmount = new BigNumber(checkAmountValue).gt(0);
  const [checkAmountRetry, setCheckAmountRetry] = useState(0);
  const checkAmountKey = JSON.stringify([
    accountId,
    networkId,
    providerName,
    tokenSymbol,
    checkAmountValue,
    checkAmountRetry,
  ]);
  const [checkAmountResult, setCheckAmountResult] =
    useState<IClaimCheckAmountResult>();
  // A result is dropped once its key moves on, so an amount typed again waits
  // for a fresh check instead of reusing the earlier verdict
  if (checkAmountResult && checkAmountResult.key !== checkAmountKey) {
    setCheckAmountResult(undefined);
  }
  const checkAmountRequestIdRef = useRef(0);
  const checkAmount = useDebouncedCallback(
    async ({
      amount,
      key,
      requestId,
    }: {
      amount: string;
      key: string;
      requestId: number;
    }) => {
      const failure = intl.formatMessage({
        id: ETranslations.global_an_error_occurred,
      });
      let result: IClaimCheckAmountResult;
      try {
        const response = await backgroundApiProxy.serviceStaking.checkAmount({
          accountId,
          networkId,
          symbol: tokenSymbol,
          provider: providerName,
          action: ECheckAmountActionType.CLAIM,
          amount,
          withdrawAll: false,
        });
        const verdict = readEarnCheckAmountResponse(response);
        result = verdict.passed
          ? { key, message: '', alerts: verdict.alerts, fetchFailed: false }
          : {
              key,
              message: verdict.message ?? failure,
              alerts: [],
              fetchFailed: false,
            };
      } catch {
        result = { key, message: failure, alerts: [], fetchFailed: true };
      }
      if (requestId === checkAmountRequestIdRef.current) {
        setCheckAmountResult(result);
      }
    },
    300,
  );

  useEffect(() => {
    if (!isCheckableAmount) return undefined;
    checkAmountRequestIdRef.current += 1;
    void checkAmount({
      amount: checkAmountValue,
      key: checkAmountKey,
      requestId: checkAmountRequestIdRef.current,
    });
    return () => {
      checkAmount.cancel();
      checkAmountRequestIdRef.current += 1;
    };
  }, [checkAmount, checkAmountKey, checkAmountValue, isCheckableAmount]);

  const currentCheckAmountResult =
    checkAmountResult?.key === checkAmountKey ? checkAmountResult : undefined;
  const isCheckAmountPending = isCheckableAmount && !currentCheckAmountResult;
  const checkAmountMessage = currentCheckAmountResult?.message ?? '';
  const checkAmountAlerts = currentCheckAmountResult?.alerts ?? [];

  const onChangeAmountValue = useCallback(
    (value: string) => {
      if (!validateAmountInputForStaking(value, decimals)) {
        return;
      }
      const valueBN = new BigNumber(value);
      if (valueBN.isNaN()) {
        if (value === '') {
          setAmountValue('');
        }
        return;
      }
      const isOverflowDecimals = Boolean(
        decimals &&
        Number(decimals) > 0 &&
        countDecimalPlaces(value) > decimals,
      );
      if (isOverflowDecimals) {
        setAmountValue((oldValue) => oldValue);
      } else {
        setAmountValue(value);
      }
    },
    [decimals],
  );

  const currentValue = useMemo<string | undefined>(() => {
    const amountValueBn = new BigNumber(amountValue);
    if (amountValueBn.isNaN()) return undefined;
    return amountValueBn.multipliedBy(price).toFixed();
  }, [amountValue, price]);

  const isInsufficientBalance = useMemo<boolean>(
    () => new BigNumber(amountValue).gt(balance),
    [amountValue, balance],
  );

  const isLessThanMinAmount = useMemo<boolean>(() => {
    const minAmountBn = new BigNumber(minAmount);
    const amountValueBn = new BigNumber(amountValue);
    if (minAmountBn.isGreaterThan(0) && amountValueBn.isGreaterThan(0)) {
      return amountValueBn.isLessThan(minAmountBn);
    }
    return false;
  }, [minAmount, amountValue]);

  const onBlurAmountValue = useOnBlurAmountValue(amountValue, setAmountValue);

  const onMax = useCallback(() => {
    onChangeAmountValue(balance);
  }, [onChangeAmountValue, balance]);

  const onSelectPercentageStage = useCallback(
    (percent: number) => {
      onChangeAmountValue(
        calcPercentBalance({
          balance,
          percent,
          decimals,
        }),
      );
    },
    [balance, decimals, onChangeAmountValue],
  );

  const isCheckAmountMessageError =
    amountValue?.length > 0 && !!checkAmountMessage;

  const isDisable = useMemo(
    () =>
      BigNumber(amountValue).isNaN() ||
      BigNumber(amountValue).isLessThanOrEqualTo(0) ||
      isInsufficientBalance ||
      isLessThanMinAmount ||
      isCheckAmountMessageError ||
      isCheckAmountPending,
    [
      amountValue,
      isCheckAmountMessageError,
      isCheckAmountPending,
      isInsufficientBalance,
      isLessThanMinAmount,
    ],
  );

  const receiving = useMemo(() => {
    if (Number(amountValue) > 0) {
      const receivingAmount = BigNumber(amountValue).dividedBy(rate);
      return (
        <ValuePriceListItem
          amount={receivingAmount.toFixed()}
          fiatSymbol={symbol}
          fiatValue={
            Number(price) > 0
              ? receivingAmount.multipliedBy(price).dividedBy(rate).toFixed()
              : undefined
          }
          tokenSymbol={tokenSymbol ?? ''}
        />
      );
    }
    return null;
  }, [amountValue, price, tokenSymbol, rate, symbol]);

  const editable = initialAmount === undefined;

  return (
    <StakingFormWrapper>
      <Stack position="relative" opacity={editable ? 1 : 0.7}>
        <StakingAmountInput
          title={intl.formatMessage({ id: ETranslations.earn_claim })}
          disabled={!editable}
          hasError={
            isInsufficientBalance ||
            isLessThanMinAmount ||
            isCheckAmountMessageError
          }
          value={amountValue}
          onChange={onChangeAmountValue}
          onBlur={onBlurAmountValue}
          tokenSelectorTriggerProps={{
            selectedTokenImageUri: tokenImageUri,
            selectedTokenSymbol: tokenSymbol,
            selectedNetworkImageUri: network?.logoURI,
          }}
          inputProps={{
            placeholder: '0',
            autoFocus: editable,
          }}
          balanceProps={{
            value: balance,
            onPress: onMax,
          }}
          valueProps={{
            value: currentValue,
            currency: currentValue ? symbol : undefined,
          }}
          usePercentageKeyboardAccessory
          onAmountFocusChange={onAmountFocusChange}
          onSelectPercentageStage={onSelectPercentageStage}
        />
        {!editable ? (
          <Stack position="absolute" w="100%" h="100%" zIndex={1} />
        ) : null}
      </Stack>
      <NoticeGroup>
        {isCheckAmountMessageError ? (
          <Notice
            type="critical"
            announce
            title={checkAmountMessage}
            action={
              currentCheckAmountResult?.fetchFailed
                ? {
                    primary: intl.formatMessage({
                      id: ETranslations.global_retry,
                    }),
                    onPrimaryPress: () => setCheckAmountRetry((n) => n + 1),
                  }
                : undefined
            }
          />
        ) : null}
        {checkAmountAlerts.map((alert, index) => (
          <Notice
            key={index}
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
        ))}
      </NoticeGroup>
      <CalculationList>
        {receiving ? (
          <CalculationListItem>
            {platformEnv.isNative ? (
              <SizableText color="$textSubdued">
                {intl.formatMessage({ id: ETranslations.earn_receive })}
              </SizableText>
            ) : (
              <CalculationListItem.Label>
                {intl.formatMessage({ id: ETranslations.earn_receive })}
              </CalculationListItem.Label>
            )}
            {platformEnv.isNative ? (
              <XStack flex={1}>{receiving}</XStack>
            ) : (
              <CalculationListItem.Value>{receiving}</CalculationListItem.Value>
            )}
          </CalculationListItem>
        ) : null}
        {providerName && providerLogo ? (
          <CalculationListItem>
            <CalculationListItem.Label>
              {providerLabel ??
                intl.formatMessage({ id: ETranslations.global_protocol })}
            </CalculationListItem.Label>
            <XStack>
              <XStack gap="$2" alignItems="center">
                <Image
                  width="$5"
                  height="$5"
                  src={providerLogo}
                  borderRadius="$2"
                />
                <SizableText size="$bodyLgMedium">
                  {getEarnProviderDisplayName(providerName)}
                </SizableText>
              </XStack>
            </XStack>
          </CalculationListItem>
        ) : null}
        {estimateFeeResp ? (
          <EstimateNetworkFee
            estimateFeeResp={estimateFeeResp}
            isVisible={Number(amountValue) > 0}
          />
        ) : null}
      </CalculationList>
      <Page.Footer
        // As the other Earn forms' (OK-70031)
        coveredByKeyboard
        keyboardAccessory={
          platformEnv.isNativeIOSPhone ? null : (
            <PercentageStageOnKeyboard
              isAmountFocused={isAmountFocused && editable}
              onSelectPercentageStage={onSelectPercentageStage}
            />
          )
        }
      >
        <Page.FooterActions
          onConfirmText={intl.formatMessage({
            id: ETranslations.earn_claim,
          })}
          buttonContainerProps={EARN_FULL_WIDTH_BUTTONS}
          confirmButtonProps={{
            ...EARN_HALF_BUTTON,
            onPress,
            loading: loading || isCheckAmountPending,
            disabled: isDisable,
          }}
        />
      </Page.Footer>
    </StakingFormWrapper>
  );
};
