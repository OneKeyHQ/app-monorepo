import type { RefObject } from 'react';
import {
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Icon,
  SizableText,
  TABULAR_NUMS,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import type { ITradingViewNativeLiquidationMapHover } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';
import {
  formatPerpLiquidationMapPercent,
  formatPerpLiquidationMapPrice,
  formatPerpLiquidationMapUsd,
  getPerpLiquidationMapCardData,
  getPerpLiquidationMapSnapshotMinutes,
} from '../utils/perpLiquidationMap';

import { SideRatioSegments } from './OrderBook/AnimatedDepthBlock';

import type {
  IHydromancerLiquidationMapSnapshot,
  IPerpLiquidationMapBucketGroup,
  IPerpLiquidationMapCardData,
  IPerpLiquidationMapTradedPriceRange,
} from '../utils/perpLiquidationMap';

export interface IPerpLiquidationMapCardHandle {
  /** The bar under the pointer, or null when the pointer leaves. */
  setHover: (hover: ITradingViewNativeLiquidationMapHover | null) => void;
}

const CARD_WIDTH = 264;
// The four lines of the dense card fit in this width in every language.
const DENSE_CARD_MIN_WIDTH = 204;
// Its height with the time on a line of its own, where the title fills one.
const DENSE_CARD_MAX_HEIGHT = 110;
const EDGE_INSET = 8;
const PRICE_GAP = 40;

function getCardPosition(
  hover: ITradingViewNativeLiquidationMapHover,
  height: number,
  minWidth: number,
) {
  const { pane, chart = pane, anchor, side } = hover;
  const width =
    pane && chart
      ? Math.min(
          CARD_WIDTH,
          Math.max(minWidth, pane.right - pane.left - 2 * EDGE_INSET),
          chart.right - chart.left - 2 * EDGE_INSET,
        )
      : CARD_WIDTH;
  const left = side === 'right' ? anchor.x - width - 16 : anchor.x + 16;
  let top = anchor.y - height / 2;
  if (!pane || !chart) return { left, top, width };

  // Over the other panes where the price pane alone is too low for the card.
  const rows = pane.bottom - pane.top < height + 2 * EDGE_INSET ? chart : pane;
  const min = rows.top + EDGE_INSET;
  const max = rows.bottom - EDGE_INSET - height;
  top = Math.max(min, Math.min(top, max));
  // Leave room for the latest candle and its trade markers when possible.
  const price = pane.priceY;
  if (
    price !== undefined &&
    top < price + PRICE_GAP &&
    top + height > price - PRICE_GAP
  ) {
    const above = price - PRICE_GAP - height;
    const below = price + PRICE_GAP;
    if (above >= min && (anchor.y <= price || below > max)) top = above;
    else if (below <= max) top = below;
  }
  return {
    width,
    left: Math.max(
      chart.left + EDGE_INSET,
      Math.min(
        Math.max(left, pane.left + EDGE_INSET),
        pane.right - width - EDGE_INSET,
      ),
    ),
    top,
  };
}

function SnapshotTime({
  snapshot,
}: {
  snapshot: IHydromancerLiquidationMapSnapshot;
}) {
  const intl = useIntl();
  const [now, setNow] = useState(Date.now);
  useInterval(() => setNow(Date.now()), 15_000);
  if (snapshot.nextAtEstimate <= now) return null;
  const { untilNext } = getPerpLiquidationMapSnapshotMinutes(snapshot, now);
  return (
    <XStack alignItems="center" gap="$1" flexShrink={1}>
      <Icon name="ClockTimeHistoryOutline" size="$3" color="$iconSubdued" />
      <SizableText
        size="$bodyXs"
        color="$textSubdued"
        flexShrink={1}
        fontVariant={TABULAR_NUMS}
      >
        {intl.formatMessage({ id: ETranslations.global_update })}
        {' · '}
        {intl.formatRelativeTime(untilNext, 'minute', { style: 'short' })}
      </SizableText>
    </XStack>
  );
}

function SideComparison({
  data,
  isDense,
}: {
  data: IPerpLiquidationMapCardData;
  isDense: boolean;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const { mirror, cumulativeUsd, side } = data;
  if (!mirror || !side) return null;

  // Short liquidations are buys, so they use the green side of the book.
  const shorts = side === 'short' ? cumulativeUsd : mirror.cumulativeUsd;
  const longs = side === 'long' ? cumulativeUsd : mirror.cumulativeUsd;
  const shortShare = (shorts / (shorts + longs)) * 100;
  const roundedShortShare = Math.round(shortShare);
  return (
    <YStack gap="$2">
      <XStack
        alignItems="center"
        gap="$1.5"
        display={isDense ? 'none' : 'flex'}
      >
        <SizableText
          size="$bodySmMedium"
          color="$bgAccent"
          fontVariant={TABULAR_NUMS}
        >
          {roundedShortShare}%
        </SizableText>
        <XStack flex={1} gap="$1" alignItems="center">
          <SideRatioSegments
            animated={false}
            bidPercentage={shortShare}
            askPercentage={100 - shortShare}
            longColor={theme.bgAccent.val}
            shortColor={theme.bgCriticalStrong.val}
            segmentStyle={{ height: 4 }}
            startSegmentStyle={{
              borderTopLeftRadius: 999,
              borderBottomLeftRadius: 999,
            }}
            endSegmentStyle={{
              borderTopRightRadius: 999,
              borderBottomRightRadius: 999,
            }}
          />
        </XStack>
        <SizableText
          size="$bodySmMedium"
          color="$bgCriticalStrong"
          fontVariant={TABULAR_NUMS}
        >
          {100 - roundedShortShare}%
        </SizableText>
      </XStack>
      <XStack
        alignItems="center"
        justifyContent="space-between"
        gap={isDense ? '$1' : '$2'}
        flexWrap="wrap"
      >
        <SizableText size="$bodySmMedium" fontVariant={TABULAR_NUMS}>
          {intl.formatMessage({
            id: ETranslations.perp_liquidation_map_shorts__title,
          })}{' '}
          {formatPerpLiquidationMapUsd(shorts)}
        </SizableText>
        <SizableText size="$bodySmMedium" fontVariant={TABULAR_NUMS}>
          {intl.formatMessage({
            id: ETranslations.perp_liquidation_map_longs__title,
          })}{' '}
          {formatPerpLiquidationMapUsd(longs)}
        </SizableText>
      </XStack>
    </YStack>
  );
}

function CardContent({
  hover,
  data,
  snapshot,
  longColor,
  shortColor,
}: {
  hover: ITradingViewNativeLiquidationMapHover;
  data: IPerpLiquidationMapCardData;
  snapshot?: IHydromancerLiquidationMapSnapshot;
  longColor: string;
  shortColor: string;
}) {
  const intl = useIntl();
  const { bucket, distancePercent, side } = data;
  const cardRef = useRef<IElement>(null);
  const [height, setHeight] = useState(196);
  // Its height with all labels, which differs by language, bar and width.
  const [full, setFull] = useState({ data, height: 0 });
  const area = hover.chart ?? hover.pane;
  const room = area ? area.bottom - area.top - 2 * EDGE_INSET : Infinity;
  const isDense = full.data === data && room < full.height;
  // As many whole lines as fit, 18 px each, in the lowest charts of all.
  const lines = isDense ? Math.floor((room - 12) / 18) : Infinity;
  // Before paint, so a card too tall for its chart never shows.
  useLayoutEffect(() => {
    const measured = (cardRef.current as HTMLElement | null)?.offsetHeight;
    if (!measured) return;
    setHeight(measured);
    if (!isDense) setFull({ data, height: measured });
  }, [data, hover, isDense]);
  const [distanceWrapped, setDistanceWrapped] = useState(false);
  // The amount is on the second line.
  if (!bucket || !side || lines < 2) return null;
  const isLong = side === 'long';
  const color = isLong ? longColor : shortColor;
  const position = getCardPosition(
    hover,
    height,
    isDense ? DENSE_CARD_MIN_WIDTH : 0,
  );
  const compact =
    position.width < CARD_WIDTH ||
    (hover.pane && hover.pane.bottom - hover.pane.top < 260);
  const amountSize = compact ? '$headingMd' : '$headingLg';
  const renderLabel = (id: ETranslations) =>
    isDense ? null : (
      <SizableText size="$bodyXs" color="$textSubdued">
        {intl.formatMessage({ id })}
      </SizableText>
    );
  return (
    <YStack
      ref={cardRef}
      testID={PerpTestIDs.LiquidationMapCard}
      position="fixed"
      {...position}
      zIndex={10}
      px={compact ? '$3' : '$5'}
      py={compact ? '$3' : '$4'}
      gap={compact ? '$2' : '$4'}
      borderRadius="$4"
      borderCurve="continuous"
      bg="$bgApp"
      borderWidth={1}
      borderColor="$borderSubdued"
      elevation={10}
      pointerEvents="none"
      {...(isDense
        ? {
            gap: '$0.5',
            maxHeight: room,
            overflow: 'hidden',
            px: '$2.5',
            py: '$1.5',
          }
        : null)}
    >
      <YStack gap={compact ? '$1' : '$2'}>
        <XStack
          alignItems="center"
          justifyContent="space-between"
          gap="$2"
          flexWrap="wrap"
          // One line, so a second one with the time is left out.
          {...(isDense && room < DENSE_CARD_MAX_HEIGHT
            ? { height: '$4', overflow: 'hidden' }
            : null)}
        >
          <XStack alignItems="center" gap="$1.5">
            <YStack width={6} height={6} borderRadius="$full" bg={color} />
            <SizableText size="$headingXs" textTransform="none">
              {intl.formatMessage({
                id: isLong
                  ? ETranslations.perp_liquidation_map_long__title
                  : ETranslations.perp_liquidation_map_short__title,
              })}
            </SizableText>
          </XStack>
          {snapshot ? (
            // A new snapshot starts with the time now, not that of a last tick.
            <SnapshotTime key={snapshot.snapshotId} snapshot={snapshot} />
          ) : null}
        </XStack>
        <XStack alignItems="baseline" gap="$2.5" flexWrap="wrap">
          <SizableText
            size={isDense ? '$bodySmMedium' : amountSize}
            fontVariant={TABULAR_NUMS}
          >
            {formatPerpLiquidationMapUsd(bucket.notionalUsd)}
          </SizableText>
          {bucket.positionCount === undefined ? null : (
            <SizableText
              size="$bodyXs"
              color="$textSubdued"
              fontVariant={TABULAR_NUMS}
            >
              {intl.formatMessage(
                { id: ETranslations.perp_liquidation_map_positions__desc },
                { count: bucket.positionCount },
              )}
            </SizableText>
          )}
        </XStack>
      </YStack>
      <XStack
        justifyContent="space-between"
        alignItems="flex-end"
        gap="$2"
        flexWrap="wrap"
        display={lines < 3 ? 'none' : 'flex'}
      >
        <YStack gap="$1">
          {renderLabel(ETranslations.market_drawing_tool_price_range__title)}
          <SizableText size="$bodySmMedium" fontVariant={TABULAR_NUMS}>
            {`${formatPerpLiquidationMapPrice(data.priceLow)} – ${formatPerpLiquidationMapPrice(data.priceHigh)}`}
          </SizableText>
        </YStack>
        {distancePercent === undefined ? null : (
          <YStack
            gap="$1"
            alignItems={distanceWrapped ? 'flex-start' : 'flex-end'}
            onLayout={({ nativeEvent: { layout } }) => {
              // With space-between, the second column starts at x=0 only on its own line.
              setDistanceWrapped(layout.x === 0);
            }}
          >
            {renderLabel(ETranslations.limit_price_trigger)}
            <SizableText
              size="$bodySmMedium"
              fontVariant={TABULAR_NUMS}
              color={color}
            >
              {formatPerpLiquidationMapPercent(distancePercent)}
            </SizableText>
          </YStack>
        )}
      </XStack>
      {lines < 4 ? null : <SideComparison data={data} isDense={isDense} />}
    </YStack>
  );
}

export function PerpLiquidationMapCard({
  ref,
  groups,
  isEnabled = true,
  snapshot,
  longColor,
  shortColor,
  tradedPriceRange,
}: {
  ref: RefObject<IPerpLiquidationMapCardHandle | null>;
  groups: readonly IPerpLiquidationMapBucketGroup[];
  isEnabled?: boolean;
  snapshot?: IHydromancerLiquidationMapSnapshot;
  longColor: string;
  shortColor: string;
  tradedPriceRange?: IPerpLiquidationMapTradedPriceRange;
}) {
  const [hover, setHover] =
    useState<ITradingViewNativeLiquidationMapHover | null>(null);
  useImperativeHandle(ref, () => ({ setHover }), []);
  const group = hover ? groups[hover.groupIndex] : undefined;
  const data = useMemo(
    () =>
      isEnabled && hover?.bucket && group
        ? getPerpLiquidationMapCardData({
            buckets: group.buckets,
            range: hover,
            referencePrice: hover.referencePrice,
            tradedPriceRange,
          })
        : null,
    [group, hover, isEnabled, tradedPriceRange],
  );
  if (!hover || !data) return null;
  return (
    <CardContent
      hover={hover}
      data={data}
      snapshot={snapshot}
      longColor={longColor}
      shortColor={shortColor}
    />
  );
}
