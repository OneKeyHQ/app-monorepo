import type { RefObject } from 'react';
import { useImperativeHandle, useMemo, useState } from 'react';

import Svg, { Path } from 'react-native-svg';

import {
  SizableText,
  Tooltip,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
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
  poweredBy: 'Powered by',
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
  poweredBy: {
    fontSize: 8,
    lineHeight: 8,
    fontWeight: '600',
    letterSpacing: 0.96,
    textTransform: 'uppercase',
    color: '$textSubdued',
  },
} satisfies Record<string, ISizableTextProps>;

// Hydromancer's mark and wordmark, as its card draws them.
const SOURCE_MARK_COLOR = '#729cb5';
const SOURCE_MARK_DROP_PATH =
  'M62 0l-3 4l-7 16l-5 7l0 2l-1 0l-4 8l-11 16l-10 12l-10 18l-1 0l-2 6l-1 0l-6 18l-1 8l1 19l5 14l8 12l9 9l12 7l17 5l19 0l14-4l11-6q-28 5-54-8l-13-9l-8-9l0-2l-4-7l-2-9l0-13l4-15l6-11l1-4l26-36l9-17l6 11l1 0l1 3l3 3l2 5l13 16l10 16c12 19 22 35 22 58l4-15l0-13l-2-12l-4-11l-13-24l-1 0l-3-6l-2-1l0-2l-3-2l-6-8l-13-20l-13-25z';
const SOURCE_MARK_SPARK_PATH =
  'M103 139l3-11l2-3l10 25l6 3l20 5l-22 6q-4 2-7 6l-7 22l-2-3l-4-17l-6-7l-24-7l17-4l9-4q4-4 5-11z';
const SOURCE_WORDMARK_PATH =
  'M266 152l-16 0l0-10l27-1l1-1l0-13l-2 0l-1 3l-8 4l-12-1l0-1l-3-1l-4-4l-3-8l0-31l12 0l0 31l5 5l9 0l4-3l2-4l1-29l11 0l0 57l-1 0l0 2l-4 4l-3 0l0 1zM323 135l-10-2l-8-7l-3-7l0-17l5-9l3-3l6-3l4 0l1-1l8 1l4 2l3 4l2 0l0-24l11 0l0 64l-11 0l0-5l-2 0l-4 5l-8 2zM326 124l5 0l0-1l5-3l1-4l1 0l0-10l-1-3l-3-4l-4-2l-9 0l-2 1l-5 5l-1 4l0 7l3 7l5 3l3 0zM423 135l-9-1l-6-3l-7-7l-3-10l0-7l3-10l9-8l11-3l8 1l8 3l6 6l3 8l0 14l-4 8l-5 5l-7 3l-5 0l-1 1zM422 124l4 0l4-2l3-3l1-6l1 0l0-5l-2-6l-6-5l-9 0l-2 1l-5 5l-1 3l0 8l2 6l4 3l2 0l0 1l3 0zM557 135l-6-1l-6-3l-4-4l-4-8l0-17l3-7l5-5l11-4l11 2l4 5l2 0l0-5l11 0l1 35l1 1l5 0l0 9l-13 0l-4-4l0-3l-2 0l0 2l-4 4l-9 3zM561 124l4 0l4-2l2-2l1-4l1 0l0-11l-1 0l-1-4l-6-4l-9 0l0 1l-2 0l-5 5l-1 4l0 7l2 5l4 4l5 1zM681 135l-10-2l-6-4l-3-5l-1 0l-3-10l1-12l3-6l6-6l7-3l5 0l1-1l8 1l7 3l7 8l2 6l-12 2l-2-6l-5-3l-8 0l-5 3l-3 6l0 10l1 0l1 4l4 3l2 1l9 0l5-4l2-6l11 3l-4 9l-4 4l-5 3l-8 2zM737 135l-8-1l-8-4l-6-7l-2-6l0-13l4-9l9-7l11-2l12 4l7 9l2 7l0 8l-33 0l1 5l3 4l3 1l9 0l6-6l9 5l-5 7l-7 4l-5 0l-1 1zM735 105l11 0l-1-4l-5-4l-9 0l-2 1l-3 3l-1 4zM189 133l-6 0l0-64l12 0l0 27l24 0l0-27l12 0l0 64l-12 0l0-26l-24 0l0 26zM370 133l-6 0l0-45l11 0l1 5l6-5l10 0l0 10l-10 0l-6 6l0 29zM464 133l-5 0l0-45l11 0l0 5l2 0l1-3l6-3l8 0l4 2l4 5l2 0l4-5l4-2l11 1l6 5l2 4l0 36l-11 0l0-31l-1-3l-3-2l-7 0l-4 4l-1 4l0 28l-11 0l0-31l-1 0l0-3l-3-2l-7 0l-2 1l-3 6l0 29zM607 133l-6 0l0-45l12 0l0 6l1 0l3-4l6-3l9 0l5 2l5 5l3 6l0 33l-11 0l0-28l-1-4l-5-4l-8 0l-6 5l-1 3l0 28zM776 133l-6 0l0-45l11 0l0 5l2 0l1-3l3-2l10 0l0 10l-9 0l0 1l-5 2l0 2l-1 0l-1 4l0 26z';

function SourceAttribution() {
  const theme = useTheme();
  const textColor = theme.text.val;
  return (
    <XStack alignItems="center" gap={5}>
      <Svg width={15} height={20} viewBox="0 0 144 192">
        <Path d={SOURCE_MARK_DROP_PATH} fill={SOURCE_MARK_COLOR} />
        <Path d={SOURCE_MARK_SPARK_PATH} fill={textColor} />
      </Svg>
      <YStack gap={2}>
        <SizableText {...TEXT.poweredBy}>{COPY.poweredBy}</SizableText>
        <Svg
          width={74}
          height={10}
          viewBox="183 69 614 83"
          accessibilityLabel="Hydromancer"
        >
          <Path d={SOURCE_WORDMARK_PATH} fill={textColor} />
        </Svg>
      </YStack>
    </XStack>
  );
}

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
      {snapshotLabel ? (
        <SizableText {...TEXT.note} mt={6} px={8}>
          {snapshotLabel}
        </SizableText>
      ) : null}
      <XStack
        mt={8}
        px={8}
        pb={6}
        alignItems="center"
        justifyContent="space-between"
        gap="$2"
      >
        <SourceAttribution />
        {sizeLabel ? (
          <SizableText {...TEXT.note}>{COPY.buckets(sizeLabel)}</SizableText>
        ) : null}
      </XStack>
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
  longColor,
  shortColor,
  snapshotLabel,
}: {
  ref: RefObject<IPerpLiquidationMapCardHandle | null>;
  /** The groups the chart draws, as given to its liquidation map. */
  groups: readonly IPerpLiquidationMapBucketGroup[];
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
  if (!hover || !data) return null;
  return (
    <Tooltip
      open
      placement="bottom-start"
      offset={CARD_ROW_OFFSET}
      triggerAsChild
      renderTrigger={
        // The chart reports the anchor in viewport coordinates. The trigger
        // keeps a size: the tooltip only follows one it can observe.
        <YStack
          position="fixed"
          left={hover.anchor.x + CARD_SIDE_OFFSET}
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
