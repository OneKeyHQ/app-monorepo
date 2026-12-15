import type { RefObject } from 'react';
import { useImperativeHandle, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, Tooltip, XStack, YStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import type { ITradingViewNativeLiquidationMapHover } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';
import {
  formatPerpLiquidationMapPercent,
  formatPerpLiquidationMapPrice,
  formatPerpLiquidationMapUsd,
  getPerpLiquidationMapCardData,
} from '../utils/perpLiquidationMap';

import type {
  IPerpLiquidationMapBucketGroup,
  IPerpLiquidationMapCardData,
  IPerpLiquidationMapSide,
  IPerpLiquidationMapTradedPriceRange,
} from '../utils/perpLiquidationMap';
import type { IntlShape } from 'react-intl';

export interface IPerpLiquidationMapCardHandle {
  /** The range the chart's pointer is on, or null once it left the map. */
  setHover: (hover: ITradingViewNativeLiquidationMapHover | null) => void;
}

// The copy that names a side of the map.
const SIDE_COPY = {
  long: {
    title: ETranslations.perp_liquidation_map_long__title,
    to: ETranslations.perp_liquidation_map_longs_to__desc,
    more: ETranslations.perp_liquidation_map_more_longs__desc,
    only: ETranslations.perp_liquidation_map_only_longs__desc,
  },
  short: {
    title: ETranslations.perp_liquidation_map_short__title,
    to: ETranslations.perp_liquidation_map_shorts_to__desc,
    more: ETranslations.perp_liquidation_map_more_shorts__desc,
    only: ETranslations.perp_liquidation_map_only_shorts__desc,
  },
} satisfies Record<IPerpLiquidationMapSide, Record<string, ETranslations>>;

// The layout, sizes and type scale follow the provider's card.
const CARD_WIDTH = 240;
// The card sits beside the pointer and a little under it, or above it where
// there is no room below, so it stays clear of the row it describes.
const CARD_SIDE_OFFSET = 12;
const CARD_ROW_OFFSET = 20;
const TEXT = {
  title: {
    fontFamily: '$monoMedium',
    fontSize: 14,
    lineHeight: 20,
    color: '$text',
  },
  headline: { fontSize: 11, lineHeight: 14, fontWeight: '500' },
  distance: {
    fontFamily: '$monoRegular',
    fontSize: 11,
    lineHeight: 14,
    color: '$textSubdued',
  },
  notional: {
    fontFamily: '$monoMedium',
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
    color: '$text',
  },
  caption: { fontSize: 11, lineHeight: 14, color: '$textSubdued' },
  label: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '500',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: '$textSubdued',
  },
  value: {
    fontFamily: '$monoRegular',
    fontSize: 12,
    lineHeight: 16,
    color: '$text',
  },
  mirrorPrice: {
    fontFamily: '$monoRegular',
    fontSize: 11,
    lineHeight: 14,
    color: '$text',
  },
  note: { fontSize: 10, lineHeight: 12, color: '$textSubdued' },
} satisfies Record<string, ISizableTextProps>;

function getVerdictText(
  intl: IntlShape,
  verdict: NonNullable<IPerpLiquidationMapCardData['mirror']>['verdict'],
) {
  if (verdict.type === 'balanced') {
    return intl.formatMessage({
      id: ETranslations.perp_liquidation_map_balanced__desc,
    });
  }
  if (verdict.type === 'only') {
    return intl.formatMessage({ id: SIDE_COPY[verdict.side].only });
  }
  return intl.formatMessage(
    { id: SIDE_COPY[verdict.side].more },
    {
      ratio:
        verdict.ratio >= 100
          ? `${Math.round(verdict.ratio)}`
          : verdict.ratio.toFixed(1),
    },
  );
}

function MirrorComparison({
  data,
  side,
  distancePercent,
  mirror,
  getSideColor,
}: {
  data: IPerpLiquidationMapCardData;
  side: IPerpLiquidationMapSide;
  distancePercent: number;
  mirror: NonNullable<IPerpLiquidationMapCardData['mirror']>;
  getSideColor: (side: IPerpLiquidationMapSide) => string;
}) {
  const intl = useIntl();
  // The hovered side comes first, the mirrored one second.
  const parts = [
    {
      side,
      usd: data.cumulativeUsd,
      distance: formatPerpLiquidationMapPercent(distancePercent),
    },
    {
      side: mirror.side,
      usd: mirror.cumulativeUsd,
      distance: formatPerpLiquidationMapPercent(-distancePercent),
    },
  ];
  return (
    <YStack>
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <SizableText {...TEXT.label}>
          {intl.formatMessage({
            id: ETranslations.perp_liquidation_map_opposite_side__title,
          })}
        </SizableText>
        <SizableText {...TEXT.mirrorPrice}>
          {`${formatPerpLiquidationMapPrice(mirror.price)} · ${parts[1].distance}`}
        </SizableText>
      </XStack>
      <XStack mt={6} height={6} gap={2}>
        {parts.map((part) =>
          part.usd > 0 ? (
            <YStack
              key={part.side}
              flexGrow={part.usd}
              flexShrink={1}
              flexBasis={0}
              minWidth={2}
              borderRadius="$full"
              bg={getSideColor(part.side)}
            />
          ) : null,
        )}
      </XStack>
      <XStack mt={4} justifyContent="space-between" gap="$2">
        {parts.map((part, index) => (
          <YStack
            key={part.side}
            alignItems={index === 0 ? 'flex-start' : 'flex-end'}
          >
            <SizableText {...TEXT.note} color={getSideColor(part.side)}>
              {intl.formatMessage(
                { id: SIDE_COPY[part.side].to },
                { distance: part.distance },
              )}
            </SizableText>
            <SizableText {...TEXT.value}>
              {formatPerpLiquidationMapUsd(part.usd)}
            </SizableText>
          </YStack>
        ))}
      </XStack>
      <SizableText {...TEXT.note} mt={4} textAlign="center">
        {getVerdictText(intl, mirror.verdict)}
      </SizableText>
    </YStack>
  );
}

function CardContent({
  data,
  longColor,
  shortColor,
  sizeLabel,
  snapshotLabel,
}: {
  data: IPerpLiquidationMapCardData;
  longColor: string;
  shortColor: string;
  sizeLabel?: string;
  snapshotLabel?: string;
}) {
  const intl = useIntl();
  const { bucket, distancePercent, mirror, side } = data;
  const getSideColor = (target: IPerpLiquidationMapSide) =>
    target === 'long' ? longColor : shortColor;
  const comparison =
    mirror && side && distancePercent !== undefined ? (
      <MirrorComparison
        data={data}
        side={side}
        distancePercent={distancePercent}
        mirror={mirror}
        getSideColor={getSideColor}
      />
    ) : null;
  return (
    <YStack
      testID={PerpTestIDs.LiquidationMapCard}
      width={CARD_WIDTH}
      p={2}
      borderRadius={8}
      bg="$bgSubdued"
      outlineWidth={1}
      outlineStyle="solid"
      outlineColor="$neutral4"
      elevation={10}
      pointerEvents="none"
    >
      <YStack px={8} py={6}>
        <SizableText {...TEXT.title}>
          {`${formatPerpLiquidationMapPrice(data.priceLow)}–${formatPerpLiquidationMapPrice(data.priceHigh)}`}
        </SizableText>
        <XStack alignItems="center" gap={4}>
          <SizableText
            {...TEXT.headline}
            color={bucket && side ? getSideColor(side) : '$textSubdued'}
          >
            {intl.formatMessage({
              id:
                bucket && side
                  ? SIDE_COPY[side].title
                  : ETranslations.market_no_positions,
            })}
          </SizableText>
          {distancePercent !== undefined ? (
            <>
              <SizableText {...TEXT.caption} opacity={0.6}>
                ·
              </SizableText>
              <SizableText {...TEXT.distance}>
                {formatPerpLiquidationMapPercent(distancePercent)}
              </SizableText>
            </>
          ) : null}
        </XStack>
      </YStack>
      {bucket || comparison ? (
        <YStack pt={6} px={8} pb={8} borderRadius={6} bg="$bgApp">
          {bucket ? (
            <>
              <SizableText {...TEXT.notional}>
                {formatPerpLiquidationMapUsd(bucket.notionalUsd)}
              </SizableText>
              <SizableText {...TEXT.caption}>
                {[
                  intl.formatMessage({
                    id: ETranslations.perp_liquidation_map_notional__title,
                  }),
                  bucket.positionCount === undefined
                    ? undefined
                    : intl.formatMessage(
                        {
                          id: ETranslations.perp_liquidation_map_positions__desc,
                        },
                        { count: bucket.positionCount },
                      ),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </SizableText>
              <XStack
                mt={8}
                mx={-8}
                px={8}
                pt={8}
                borderTopWidth={1}
                borderTopColor="$borderSubdued"
              >
                <YStack flex={1} pr={8} gap={2}>
                  <SizableText {...TEXT.label}>
                    {intl.formatMessage({
                      id: ETranslations.perp_liquidation_map_cumulative__title,
                    })}
                  </SizableText>
                  <SizableText {...TEXT.value}>
                    {formatPerpLiquidationMapUsd(data.cumulativeUsd)}
                  </SizableText>
                </YStack>
                {bucket.isolatedShare === undefined ? null : (
                  <YStack
                    flex={1}
                    pl={8}
                    gap={2}
                    borderLeftWidth={1}
                    borderLeftColor="$borderSubdued"
                  >
                    <SizableText {...TEXT.label}>
                      {intl.formatMessage({
                        id: ETranslations.perp_trade_isolated,
                      })}
                    </SizableText>
                    <SizableText {...TEXT.value}>
                      {`${Math.round(bucket.isolatedShare * 100)}%`}
                    </SizableText>
                  </YStack>
                )}
              </XStack>
            </>
          ) : null}
          {comparison && bucket ? (
            <YStack
              mt={8}
              mx={-8}
              px={8}
              pt={8}
              borderTopWidth={1}
              borderTopColor="$borderSubdued"
            >
              {comparison}
            </YStack>
          ) : (
            comparison
          )}
        </YStack>
      ) : null}
      {snapshotLabel || sizeLabel ? (
        <YStack mt={6} px={8} pb={6} gap={2}>
          {snapshotLabel ? (
            <SizableText {...TEXT.note}>{snapshotLabel}</SizableText>
          ) : null}
          {sizeLabel ? (
            <SizableText {...TEXT.note}>
              {intl.formatMessage(
                { id: ETranslations.perp_liquidation_map_grouped_by__desc },
                { size: sizeLabel },
              )}
            </SizableText>
          ) : null}
        </YStack>
      ) : null}
    </YStack>
  );
}

/**
 * The card beside the liquidation map: it describes the price range under the
 * chart's pointer. Web only, where the chart reports that range.
 *
 * The range arrives through the handle rather than props, so a pointer move
 * renders this card alone and not the chart around it.
 */
export function PerpLiquidationMapCard({
  ref,
  groups,
  isEnabled = true,
  longColor,
  shortColor,
  snapshotLabel,
  tradedPriceRange,
}: {
  ref: RefObject<IPerpLiquidationMapCardHandle | null>;
  /** The groups the chart draws, as given to its liquidation map. */
  groups: readonly IPerpLiquidationMapBucketGroup[];
  /** Off, the chart still marks the range under the pointer, without a card. */
  isEnabled?: boolean;
  longColor: string;
  shortColor: string;
  /** When the map was taken and when the next one is due. */
  snapshotLabel?: string;
  /** The lowest and highest price since the snapshot, as the chart has it. */
  tradedPriceRange?: IPerpLiquidationMapTradedPriceRange;
}) {
  const [hover, setHover] =
    useState<ITradingViewNativeLiquidationMapHover | null>(null);
  useImperativeHandle(ref, () => ({ setHover }), []);
  const group = hover ? groups[hover.groupIndex] : undefined;
  const data = useMemo(
    () =>
      hover && group
        ? getPerpLiquidationMapCardData({
            buckets: group.buckets,
            range: hover,
            referencePrice: hover.referencePrice,
            tradedPriceRange,
          })
        : null,
    [group, hover, tradedPriceRange],
  );
  if (!isEnabled || !hover || !data) return null;
  // The card opens away from the map's edge, over the chart.
  const opensLeft = hover.side === 'right';
  return (
    <Tooltip
      open
      placement={opensLeft ? 'bottom-end' : 'bottom-start'}
      offset={CARD_ROW_OFFSET}
      triggerAsChild
      renderTrigger={
        // The chart reports the anchor in viewport coordinates. The trigger
        // keeps a size: the tooltip only follows one it can observe.
        <YStack
          position="fixed"
          left={
            opensLeft
              ? hover.anchor.x - CARD_SIDE_OFFSET
              : hover.anchor.x + CARD_SIDE_OFFSET
          }
          top={hover.anchor.y}
          width={1}
          height={1}
          pointerEvents="none"
        />
      }
      contentProps={{ p: 0, outlineWidth: 0, bg: 'transparent' }}
      renderContent={
        <CardContent
          data={data}
          longColor={longColor}
          shortColor={shortColor}
          sizeLabel={group?.sizeLabel}
          snapshotLabel={snapshotLabel}
        />
      }
    />
  );
}
