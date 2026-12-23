import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  ButtonFrame,
  Icon,
  Popover,
  Progress,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';

import {
  formatTwapAveragePrice,
  formatTwapPriceBound,
  formatTwapSurplusPercent,
  getTwapOrderStatusBadgeConfig,
} from '../utils/twapDisplayUtils';

import { TwapOpenOrderProgress } from './TwapOpenOrderProgress';

import type { getTwapDisplayProgress } from '../utils/twapDisplayUtils';

function TwapAveragePriceCell({
  order,
  state,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
}) {
  const intl = useIntl();
  const [inverted, setInverted] = useState(false);
  const label = intl.formatMessage({
    id: ETranslations.swap_twap_avg_price__title,
  });
  const value = formatTwapAveragePrice({
    state,
    fromToken: order.fromToken,
    toToken: order.toToken,
    inverted,
  });

  return (
    <YStack gap="$0.5">
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      {value ? (
        <ButtonFrame
          testID="swap-twap-detail-average-direction"
          focusable
          bg="$transparent"
          borderWidth={0}
          borderRadius="$1"
          p="$0"
          gap="$1"
          alignSelf="flex-start"
          maxWidth="100%"
          cursor="pointer"
          userSelect="none"
          accessibilityLabel={`${value}. ${intl.formatMessage({ id: ETranslations.global_switch })} ${label}`}
          onPress={() => setInverted((prev) => !prev)}
        >
          <SizableText
            size="$bodyMdMedium"
            color="$text"
            flexShrink={1}
            numberOfLines={1}
            adjustsFontSizeToFit
            textAlign="left"
          >
            {value}
          </SizableText>
          <Icon name="RepeatOutline" size="$4" color="$iconSubdued" />
        </ButtonFrame>
      ) : (
        <SizableText size="$bodyMdMedium" color="$text">
          –
        </SizableText>
      )}
    </YStack>
  );
}

export function TwapOrderStatsCard({
  order,
  state,
  progress,
  isEnded,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
  progress: ReturnType<typeof getTwapDisplayProgress>;
  isEnded: boolean;
}) {
  const intl = useIntl();
  const orderBadge = getTwapOrderStatusBadgeConfig(state.status, order);
  const surplus = formatTwapSurplusPercent(state);
  const surplusTitle = intl.formatMessage({
    id: ETranslations.swap_twap_surplus__title,
  });

  return (
    <YStack px="$4" py="$3.5" gap="$3" bg="$bgSubdued" borderRadius="$3">
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <SizableText flex={1} size="$bodyMdMedium" color="$text">
          {isEnded || order.manualCancel
            ? intl.formatMessage(
                { id: ETranslations.swap_twap_parts_filled__desc },
                {
                  filled: state.filledParts,
                  total: state.numberOfParts,
                },
              )
            : intl.formatMessage(
                { id: ETranslations.swap_twap_part_progress__desc },
                {
                  current: progress.currentPartIndex,
                  total: state.numberOfParts,
                },
              )}
        </SizableText>
        {orderBadge ? (
          <Badge badgeSize="sm" badgeType={orderBadge.badgeType}>
            {intl.formatMessage({ id: orderBadge.labelKey })}
          </Badge>
        ) : null}
      </XStack>

      {isEnded ? (
        <Progress
          value={progress.progressPercent}
          size="small"
          animated={false}
        />
      ) : (
        <TwapOpenOrderProgress value={progress.progressPercent} />
      )}

      <XStack flexWrap="wrap" columnGap="$5" rowGap="$3">
        <YStack flexBasis={244} flexGrow={1} minWidth={0} gap="$3">
          <TwapAveragePriceCell order={order} state={state} />
          <YStack gap="$0.5">
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.swap_twap_price_protection__title,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {formatTwapPriceBound({
                part: state,
                fromToken: order.fromToken,
                toToken: order.toToken,
              }) ?? '–'}
            </SizableText>
          </YStack>
        </YStack>
        <YStack
          flexBasis={180}
          flexGrow={1}
          minWidth={0}
          gap="$3"
          $md={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
          }}
        >
          <YStack gap="$0.5">
            <XStack alignItems="center" gap="$1">
              <SizableText size="$bodySm" color="$textSubdued" flexShrink={1}>
                {surplusTitle}
              </SizableText>
              <Popover.Tooltip
                title={surplusTitle}
                renderContent={
                  <YStack p="$5">
                    <SizableText size="$bodyMd">
                      {intl.formatMessage({
                        id: ETranslations.swap_twap_surplus__desc,
                      })}
                    </SizableText>
                  </YStack>
                }
                placement="top"
                iconSize="$3.5"
                triggerProps={{
                  testID: 'swap-twap-detail-surplus-info',
                  accessibilityLabel: surplusTitle,
                  size: 'small',
                  hotKey: true,
                }}
              />
            </XStack>
            <SizableText
              size="$bodyMdMedium"
              color={surplus && surplus !== '0%' ? '$textSuccess' : '$text'}
            >
              {surplus ?? '–'}
            </SizableText>
          </YStack>
          <YStack gap="$0.5">
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.tx_confirm_order_valid_until__title,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color="$text">
              {state.endTime > 0
                ? formatDate(new Date(state.endTime * 1000), {
                    hideSeconds: true,
                  })
                : '–'}
            </SizableText>
          </YStack>
        </YStack>
      </XStack>
    </YStack>
  );
}
