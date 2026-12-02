import type { RefObject } from 'react';
import { useImperativeHandle, useMemo, useState } from 'react';

import { SizableText, Tooltip, XStack, YStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import type { ITradingViewNativeLiquidationMapHover } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';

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
} from '../utils/perpLiquidationMap';

export interface IPerpLiquidationMapCardHandle {
  /** The range the chart's pointer is on, or null once it left the map. */
  setHover: (hover: ITradingViewNativeLiquidationMapHover | null) => void;
}

// Placeholder copy in English, word for word the provider's own card: none of
// it has a translation yet, and the map is only offered in dev mode.
const COPY = {
  long: 'Long liquidations',
  short: 'Short liquidations',
  noPositions: 'No positions',
  notional: 'Notional at liq.',
  positions: (count: number) =>
    `${count} ${count === 1 ? 'position' : 'positions'}`,
  cumulative: 'Cum. from mark',
  isolated: 'Isolated',
  mirror: 'Mirror',
  sideTo: (side: IPerpLiquidationMapSide, distance: string) =>
    `${side === 'long' ? 'Longs' : 'Shorts'} to ${distance}`,
  more: (side: IPerpLiquidationMapSide, ratio: string) =>
    `${ratio}× more ${side === 'long' ? 'longs' : 'shorts'}`,
  only: (side: IPerpLiquidationMapSide) =>
    side === 'long' ? 'Only longs' : 'Only shorts',
  balanced: 'Balanced',
  buckets: (size: string) => `${size} buckets`,
};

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
  verdict: NonNullable<IPerpLiquidationMapCardData['mirror']>['verdict'],
) {
  if (verdict.type === 'balanced') return COPY.balanced;
  if (verdict.type === 'only') return COPY.only(verdict.side);
  return COPY.more(
    verdict.side,
    verdict.ratio >= 100
      ? `${Math.round(verdict.ratio)}`
      : verdict.ratio.toFixed(1),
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
        <SizableText {...TEXT.label}>{COPY.mirror}</SizableText>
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
              {COPY.sideTo(part.side, part.distance)}
            </SizableText>
            <SizableText {...TEXT.value}>
              {formatPerpLiquidationMapUsd(part.usd)}
            </SizableText>
          </YStack>
        ))}
      </XStack>
      <SizableText {...TEXT.note} mt={4} textAlign="center">
        {getVerdictText(mirror.verdict)}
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
            {bucket && side ? COPY[side] : COPY.noPositions}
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
                {bucket.positionCount === undefined
                  ? COPY.notional
                  : `${COPY.notional} · ${COPY.positions(bucket.positionCount)}`}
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
                  <SizableText {...TEXT.label}>{COPY.cumulative}</SizableText>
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
                    <SizableText {...TEXT.label}>{COPY.isolated}</SizableText>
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
            <SizableText {...TEXT.note}>{COPY.buckets(sizeLabel)}</SizableText>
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
          })
        : null,
    [group, hover],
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
