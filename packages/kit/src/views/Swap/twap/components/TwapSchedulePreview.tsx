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
import {
  buildTwapSchedulePreviewRows,
  formatTwapDuration,
} from '../utils/twapDisplayUtils';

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
  // No border or side padding: the title and rows line up with the page's
  // columns and the title sits level with the page's tabs (a tablet in
  // landscape).
  borderless?: boolean;
}

function hasMarketEstimate(rows: ITwapSchedulePreviewRow[]) {
  return rows.some((row) => Boolean(row.buyEstimateText));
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
              <SizableText size="$bodyLgMedium" color="$text">
                {intl.formatMessage(
                  { id: ETranslations.swap_twap_part_number__title },
                  { number: row.partNumber },
                )}
              </SizableText>
              <SizableText size="$bodyMd" color="$textSubdued">
                {row.offsetSeconds === undefined
                  ? intl.formatMessage({
                      id: ETranslations.swap_twap_right_after_setup__desc,
                    })
                  : `+${formatTwapDuration(intl, row.offsetSeconds)}`}
              </SizableText>
            </YStack>
            <YStack gap="$0.5" alignItems="flex-end" flexShrink={1}>
              <SizableText size="$bodyLgMedium" color="$text" numberOfLines={1}>
                {row.sellAmountText}
              </SizableText>
              {row.buyEstimateText ? (
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  numberOfLines={1}
                >
                  {/* "Estimated at market rate" is stated once above the list. */}
                  {`≈ ${row.buyEstimateText}`}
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
      // The flush title would lose its corner to a rounded clip
      borderRadius={props.borderless ? '$0' : '$5'}
      borderWidth={props.borderless ? 0 : 1}
      borderColor="$borderSubdued"
      maxHeight={654}
      overflow="hidden"
      elevationAndroid={props.borderless ? undefined : '$1'}
      $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={
        props.borderless ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE
      }
    >
      <XStack
        px={props.borderless ? '$0' : '$5'}
        pt={props.borderless ? '$0' : '$5'}
        pb="$3"
        alignItems="center"
        justifyContent="space-between"
        gap="$3"
      >
        <SizableText size="$headingMd" color="$text">
          {intl.formatMessage({
            id: ETranslations.swap_twap_schedule_preview__title,
          })}
        </SizableText>
        {hasMarketEstimate(rows) ? (
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={1}
          >
            {intl.formatMessage({
              id: ETranslations.swap_twap_estimated_at_market__desc,
            })}
          </SizableText>
        ) : null}
      </XStack>
      <Divider />
      <ScrollView
        px={props.borderless ? '$0' : '$5'}
        pt="$1"
        pb="$3"
        // The page around it scrolls as well
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
      >
        <TwapSchedulePreviewList rows={rows} />
      </ScrollView>
    </YStack>
  );
});

export function showTwapSchedulePreviewSheet(
  props: ITwapSchedulePreviewProps & {
    title: string;
    marketEstimateNote: string;
  },
) {
  const rows = buildTwapSchedulePreviewRows(props);
  return Dialog.show({
    title: props.title,
    description: hasMarketEstimate(rows) ? props.marketEstimateNote : undefined,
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
