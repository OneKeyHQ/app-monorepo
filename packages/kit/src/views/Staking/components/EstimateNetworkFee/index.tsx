import { useCallback } from 'react';
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { ISizableTextProps } from '@onekeyhq/components';
import {
  Dialog,
  Icon,
  NumberSizeableText,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IOnDialogConfirm } from '@onekeyhq/components/src/composite/Dialog/type';
import { isEarnDesktopDesignPlatform } from '@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnEstimateFeeResp } from '@onekeyhq/shared/types/staking';

import { CalculationListItem } from '../CalculationList';

export const useShowStakeEstimateGasAlert = () => {
  const intl = useIntl();
  const [
    {
      currencyInfo: { symbol: fiatSymbol },
    },
  ] = useSettingsPersistAtom();
  return useCallback(
    ({
      daysConsumed,
      estFiatValue,
      onConfirm,
      onCancel,
      onClose,
    }: {
      estFiatValue: string;
      daysConsumed?: number | string;
      onConfirm?: IOnDialogConfirm;
      onCancel?: () => void;
      onClose?: () => void;
    }) => {
      const description = daysConsumed
        ? (intl.formatMessage(
            {
              id: ETranslations.earn_transaction_loss_when_stake,
            },
            {
              number: (
                <SizableText size="$bodyLgMedium" color="$textCaution">
                  {daysConsumed}
                </SizableText>
              ),
            },
          ) as string)
        : undefined;
      return Dialog.show({
        title: intl.formatMessage({ id: ETranslations.earn_transaction_loss }),
        icon: 'InfoCircleOutline',
        description,
        renderContent: (
          <XStack>
            <SizableText size="$bodyLg" mr="$1">
              {intl.formatMessage({ id: ETranslations.global_est_network_fee })}
              :
            </SizableText>
            <NumberSizeableText
              size="$bodyLgMedium"
              formatter="value"
              formatterOptions={{ currency: fiatSymbol }}
            >
              {estFiatValue}
            </NumberSizeableText>
          </XStack>
        ),
        onConfirm,
        onCancel,
        onClose,
      });
    },
    [intl, fiatSymbol],
  );
};

export function waitForStakeEstimateGasAlert({
  showAlert,
  estFiatValue,
  daysConsumed,
  signal,
}: {
  showAlert: ReturnType<typeof useShowStakeEstimateGasAlert>;
  estFiatValue: string;
  daysConsumed?: number | string;
  signal?: AbortSignal;
}): Promise<boolean> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let confirming = false;
    let dialog: ReturnType<typeof Dialog.show> | undefined;

    const closeAfterAbort = () => {
      if (!dialog || confirming) return;
      void Promise.resolve()
        .then(() => dialog?.close())
        .catch(errorToastUtils.showToastOfError);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
      closeAfterAbort();
    };
    const settle = (result: boolean) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    if (signal?.aborted) {
      settle(false);
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      dialog = showAlert({
        estFiatValue,
        daysConsumed,
        onConfirm: async (instance) => {
          if (settled || confirming) return;
          confirming = true;
          try {
            await instance.close();
            settle(!signal?.aborted);
          } catch (error) {
            if (!settled) {
              settled = true;
              signal?.removeEventListener('abort', onAbort);
              reject(error);
            }
          }
        },
        onCancel: () => settle(false),
        onClose: () => {
          if (!confirming) settle(false);
        },
      });
      if (signal?.aborted) closeAfterAbort();
    } catch (error) {
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    }
  });
}

export const useShowClaimEstimateGasAlert = () => {
  const intl = useIntl();
  const [
    {
      currencyInfo: { symbol: fiatSymbol },
    },
  ] = useSettingsPersistAtom();
  return useCallback(
    ({
      claimTokenFiatValue,
      estFiatValue,
      onConfirm,
    }: {
      estFiatValue: string;
      claimTokenFiatValue: string;
      onConfirm?: () => void;
    }) => {
      const lossValue = BigNumber(claimTokenFiatValue)
        .minus(estFiatValue)
        .absoluteValue()
        .toFixed();
      const description = intl.formatMessage(
        {
          id: ETranslations.earn_transaction_loss_when_claim,
        },
        {
          number: (
            <NumberSizeableText
              size="$bodyLgMedium"
              formatter="value"
              color="$textCaution"
              formatterOptions={{ currency: fiatSymbol }}
            >
              {lossValue}
            </NumberSizeableText>
          ),
        },
      ) as string;
      Dialog.show({
        title: intl.formatMessage({ id: ETranslations.earn_transaction_loss }),
        icon: 'InfoCircleOutline',
        description,
        renderContent: (
          <YStack>
            <XStack>
              <SizableText size="$bodyLg" mr="$1">
                {intl.formatMessage({
                  id: ETranslations.global_est_network_fee,
                })}
                :
              </SizableText>
              <NumberSizeableText
                size="$bodyLgMedium"
                formatter="value"
                formatterOptions={{ currency: fiatSymbol }}
              >
                {estFiatValue}
              </NumberSizeableText>
            </XStack>
            <XStack>
              <SizableText size="$bodyLg" mr="$1">
                {intl.formatMessage({
                  id: ETranslations.earn_reward_value,
                })}
                :
              </SizableText>
              <NumberSizeableText
                size="$bodyLgMedium"
                formatter="value"
                formatterOptions={{ currency: fiatSymbol }}
              >
                {claimTokenFiatValue}
              </NumberSizeableText>
            </XStack>
          </YStack>
        ),
        onConfirm,
      });
    },
    [intl, fiatSymbol],
  );
};

function EstimateNetworkFeeListItem({
  estFiatValue,
  value,
  isSponsored,
  onPress,
  labelTextProps,
  valueTextProps,
}: {
  estFiatValue: string;
  value?: ReactNode;
  isSponsored?: boolean;
  onPress?: () => void;
  labelTextProps?: ISizableTextProps;
  valueTextProps?: ISizableTextProps;
}) {
  const intl = useIntl();
  const [
    {
      currencyInfo: { symbol: fiatSymbol },
    },
  ] = useSettingsPersistAtom();

  let content: ReactNode;
  if (value !== undefined) {
    content = value;
  } else if (isSponsored) {
    content = (
      <SizableText size="$bodyMdMedium" color="$textSuccess">
        {intl.formatMessage({
          id: ETranslations.wallet_onekey_sponsored__title,
        })}
      </SizableText>
    );
  } else if (Number(estFiatValue) > 0) {
    content = (
      <NumberSizeableText
        size="$bodyMdMedium"
        formatter="value"
        formatterOptions={{ currency: fiatSymbol }}
        {...valueTextProps}
      >
        {estFiatValue}
      </NumberSizeableText>
    );
  } else {
    return null;
  }
  // The wide desktop design's fee is plain text (WAYS-08); narrow (< 768 px)
  // and native screens keep the fee explanation dialog
  const isWideDesktopFee =
    isEarnDesktopDesignPlatform() &&
    !globalThis.matchMedia?.('(max-width: 767px)')?.matches;
  const handlePress =
    isWideDesktopFee || value !== undefined || isSponsored
      ? undefined
      : onPress;
  return (
    <CalculationListItem onPress={handlePress}>
      <CalculationListItem.Label size="$bodyMd" {...labelTextProps}>
        {intl.formatMessage({
          id: ETranslations.global_est_network_fee,
        })}
      </CalculationListItem.Label>
      <XStack
        alignItems="center"
        cursor={!platformEnv.isNative && handlePress ? 'pointer' : undefined}
        mr={handlePress ? -6 : undefined}
      >
        {content}
        {handlePress ? (
          <Icon
            name="ChevronRightSmallOutline"
            size="$5"
            color="$iconSubdued"
          />
        ) : null}
      </XStack>
    </CalculationListItem>
  );
}

export const calcDaysSpent = (
  annualRewardFiatValue: string,
  currentFeeFiatValue: string,
) => {
  const daysBN = BigNumber(currentFeeFiatValue)
    .div(annualRewardFiatValue)
    .multipliedBy(365);
  return daysBN.isNaN() ? undefined : Math.ceil(daysBN.toNumber());
};

export const EstimateNetworkFee = ({
  estimateFeeResp,
  value,
  isSponsored,
  onPress,
  isVisible,
  labelTextProps,
  valueTextProps,
  loading,
}: {
  estimateFeeResp?: IEarnEstimateFeeResp;
  // Stands in for the fee: why it can't be paid, the way bringing its coin,
  // or a dash for an amount that won't be sent
  value?: ReactNode;
  // "OneKey Sponsored" in place of the fee, even one of 0 (WAYS-05)
  isSponsored?: boolean;
  isVisible?: boolean;
  onPress?: () => void;
  labelTextProps?: ISizableTextProps;
  valueTextProps?: ISizableTextProps;
  loading?: boolean;
}) => {
  if (isVisible && loading) {
    return (
      <CalculationListItem>
        <XStack h="$5" ai="center">
          <Skeleton h="$3.5" w="$20" />
        </XStack>
        <XStack h="$5" ai="center">
          <Skeleton h="$3.5" w="$16" />
        </XStack>
      </CalculationListItem>
    );
  }
  if (!estimateFeeResp || !isVisible) return null;
  return (
    <EstimateNetworkFeeListItem
      estFiatValue={estimateFeeResp.feeFiatValue}
      value={value}
      isSponsored={isSponsored}
      onPress={onPress}
      labelTextProps={labelTextProps}
      valueTextProps={valueTextProps}
    />
  );
};
