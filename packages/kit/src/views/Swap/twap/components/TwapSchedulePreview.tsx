import { memo, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Divider,
  ScrollView,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../../utils/swapDesktopCardShadow';
import { buildTwapSchedulePreviewRows } from '../utils/twapDisplayUtils';

import type { ITwapSchedulePreviewRow } from '../utils/twapDisplayUtils';

interface ITwapSchedulePreviewProps {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount?: string;
  toAmount?: string;
  instantRate?: string;
  quote?: ISwapTwapQuoteResult;
  numberOfParts: number;
  intervalSeconds: number;
}

function TwapSchedulePreviewList({
  rows,
}: {
  rows: ITwapSchedulePreviewRow[];
}) {
  const intl = useIntl();
  return (
    <YStack>
      {rows.map((row, index) => (
        <YStack key={row.partNumber}>
          <XStack
            py="$3"
            alignItems="center"
            justifyContent="space-between"
            gap="$3"
          >
            <YStack gap="$0.5">
              <SizableText size="$bodyMdMedium" color="$text">
                {intl.formatMessage(
                  { id: ETranslations.swap_twap_part_number__title },
                  { number: row.partNumber },
                )}
              </SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {row.offsetLabel ??
                  intl.formatMessage({
                    id: ETranslations.swap_twap_right_after_setup__desc,
                  })}
              </SizableText>
            </YStack>
            <YStack gap="$0.5" alignItems="flex-end" flexShrink={1}>
              <SizableText size="$bodyMd" color="$text" numberOfLines={1}>
                {row.sellAmountText}
              </SizableText>
              {row.buyEstimateText ? (
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                >
                  {intl.formatMessage(
                    { id: ETranslations.swap_twap_part_estimate__desc },
                    { amount: row.buyEstimateText },
                  )}
                </SizableText>
              ) : null}
            </YStack>
          </XStack>
          {index < rows.length - 1 ? <Divider /> : null}
        </YStack>
      ))}
    </YStack>
  );
}

export const TwapSchedulePreviewCard = memo(function TwapSchedulePreviewCard(
  props: ITwapSchedulePreviewProps,
) {
  const intl = useIntl();
  const rows = useMemo(
    () =>
      buildTwapSchedulePreviewRows({
        fromToken: props.fromToken,
        toToken: props.toToken,
        fromAmount: props.fromAmount,
        toAmount: props.toAmount,
        instantRate: props.instantRate,
        quote: props.quote,
        numberOfParts: props.numberOfParts,
        intervalSeconds: props.intervalSeconds,
      }),
    [
      props.fromAmount,
      props.fromToken,
      props.instantRate,
      props.intervalSeconds,
      props.numberOfParts,
      props.quote,
      props.toAmount,
      props.toToken,
    ],
  );

  return (
    <YStack
      borderRadius="$5"
      borderWidth={1}
      borderColor="$borderSubdued"
      maxHeight={654}
      overflow="hidden"
      elevationAndroid="$1"
      $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
    >
      <XStack px="$5" pt="$5" pb="$3" alignItems="center">
        <SizableText size="$headingMd" color="$text">
          {intl.formatMessage({
            id: ETranslations.swap_twap_schedule_preview__title,
          })}
        </SizableText>
      </XStack>
      <Divider />
      <ScrollView px="$5" pt="$1" pb="$3" showsVerticalScrollIndicator={false}>
        <TwapSchedulePreviewList rows={rows} />
      </ScrollView>
    </YStack>
  );
});

export function showTwapSchedulePreviewSheet(
  props: ITwapSchedulePreviewProps & { title: string },
) {
  const rows = buildTwapSchedulePreviewRows(props);
  return Dialog.show({
    title: props.title,
    // Internal ScrollView requires disableDrag on iOS sheets to avoid gesture conflicts.
    disableDrag: true,
    showFooter: false,
    showConfirmButton: false,
    showCancelButton: false,
    renderContent: (
      <ScrollView maxHeight={440} showsVerticalScrollIndicator={false}>
        <TwapSchedulePreviewList rows={rows} />
      </ScrollView>
    ),
  });
}
