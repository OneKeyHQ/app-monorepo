import type { ReactNode } from 'react';

import { Skeleton, Stack, XStack, YStack } from '@onekeyhq/components';

import {
  MARKET_DESKTOP_CONTENT_FRAME_PROPS,
  MARKET_DESKTOP_HEADER_INSET,
  MARKET_DESKTOP_TOOLBAR_BAND_STYLE,
  MARKET_DESKTOP_TOOLBAR_INSET,
  MARKET_LIST_HEADER_ROW_HEIGHT,
  MARKET_LIST_METRIC_COLUMN_PROPS,
  MARKET_LIST_NAME_COLUMN_WIDTH,
  MARKET_LIST_ROW_HEIGHT,
  MARKET_LIST_STAR_COLUMN_WIDTH,
  MARKET_LIST_STAR_SLOT_WIDTH,
} from '../../../marketDesktopLayoutConstants';
import { MARKET_CELL_LOGO_GAP } from '../MarketListCell';

type IDesktopMetricSkeleton = {
  width: number;
  height?: number;
};

const FALLBACK_ROW_COUNT = 8;
// The desktop Favorites table's Price / 24h change / 24h volume skeletons.
const DESKTOP_FAVORITES_HEADER_METRIC_SKELETONS: readonly IDesktopMetricSkeleton[] =
  [{ width: 48 }, { width: 48 }, { width: 48 }];
const DESKTOP_METRIC_SKELETONS: readonly IDesktopMetricSkeleton[] = [
  { width: 70 },
  { width: 60 },
  { width: 90 },
];
// The desktop Stocks table's Price / Change / Market cap / Volume / Day range skeletons.
const DESKTOP_STOCK_TOOLBAR_CHIP_WIDTHS = [48, 68, 72, 48, 84, 72] as const;
const DESKTOP_STOCK_HEADER_METRIC_SKELETONS: readonly IDesktopMetricSkeleton[] =
  [{ width: 48 }, { width: 48 }, { width: 48 }, { width: 48 }, { width: 72 }];
const DESKTOP_STOCK_METRIC_SKELETONS: readonly IDesktopMetricSkeleton[] = [
  { width: 72 },
  { width: 64 },
  { width: 72 },
  { width: 72 },
  { width: 132, height: 40 },
];

export function MarketListLoadingFallback() {
  return (
    <YStack width="100%" pt="$4">
      <XStack height={44} alignItems="center" gap="$8" px="$3">
        <Skeleton width={56} height={16} />
        <Skeleton width={120} height={16} />
        <Skeleton flex={1} maxWidth={96} height={16} />
        <Skeleton flex={1} maxWidth={96} height={16} />
        <Skeleton flex={1} maxWidth={96} height={16} />
      </XStack>
      {Array.from({ length: FALLBACK_ROW_COUNT }, (_, index) => (
        <XStack
          key={`market-list-loading-row-${index}`}
          height={60}
          alignItems="center"
          gap="$8"
          px="$3"
        >
          <Skeleton width={24} height={24} borderRadius="$full" />
          <XStack width={152} alignItems="center" gap="$3">
            <Skeleton width={32} height={32} borderRadius="$full" />
            <YStack gap="$1">
              <Skeleton width={72} height={16} />
              <Skeleton width={88} height={12} />
            </YStack>
          </XStack>
          <Skeleton flex={1} maxWidth={96} height={16} />
          <Skeleton flex={1} maxWidth={96} height={16} />
          <Skeleton flex={1} maxWidth={96} height={16} />
        </XStack>
      ))}
    </YStack>
  );
}

function DesktopTableRow({
  height,
  star,
  name,
  metricHeight,
  metrics,
}: {
  height: number;
  star: ReactNode;
  name: ReactNode;
  metricHeight: number;
  metrics: readonly IDesktopMetricSkeleton[];
}) {
  return (
    <XStack height={height} alignItems="center">
      <Stack
        width={MARKET_LIST_STAR_COLUMN_WIDTH}
        flexShrink={0}
        pl="$2"
        alignItems="flex-start"
      >
        {star}
      </Stack>
      <XStack
        width={MARKET_LIST_NAME_COLUMN_WIDTH}
        flexShrink={0}
        pr="$2"
        alignItems="center"
      >
        {name}
      </XStack>
      {metrics.map((metric, index) => (
        <XStack
          key={`metric-${index}`}
          {...MARKET_LIST_METRIC_COLUMN_PROPS}
          minWidth={0}
          alignItems="center"
        >
          <Skeleton
            width="100%"
            maxWidth={metric.width}
            height={metric.height ?? metricHeight}
          />
        </XStack>
      ))}
    </XStack>
  );
}

/**
 * Loading state for the desktop Favorites table. It follows the table's own
 * frame (fixed star and name columns, metric columns sharing the rest) so the
 * skeleton spans the page and the real rows land in the same columns.
 */
export function MarketDesktopTableLoadingFallback() {
  return (
    <YStack width="100%">
      <DesktopTableRow
        height={MARKET_LIST_HEADER_ROW_HEIGHT}
        star={<Skeleton width={MARKET_LIST_STAR_SLOT_WIDTH} height={12} />}
        name={<Skeleton width={48} height={12} />}
        metricHeight={12}
        metrics={DESKTOP_FAVORITES_HEADER_METRIC_SKELETONS}
      />
      {Array.from({ length: FALLBACK_ROW_COUNT }, (_, index) => (
        <DesktopTableRow
          key={`market-desktop-table-loading-row-${index}`}
          height={MARKET_LIST_ROW_HEIGHT}
          star={
            <Skeleton
              width={MARKET_LIST_STAR_SLOT_WIDTH}
              height={MARKET_LIST_STAR_SLOT_WIDTH}
              borderRadius="$full"
            />
          }
          name={
            <XStack alignItems="center" gap={MARKET_CELL_LOGO_GAP}>
              <Skeleton width={40} height={40} borderRadius="$full" />
              <YStack gap="$1">
                <Skeleton width={80} height={16} />
                <Skeleton width={60} height={12} />
              </YStack>
            </XStack>
          }
          metricHeight={16}
          metrics={DESKTOP_METRIC_SKELETONS}
        />
      ))}
    </YStack>
  );
}

/**
 * Loading state for the desktop Stocks tab while `LazyMarketStockList` loads.
 * The Stocks tab opts out of `DesktopLayout`'s shared content frame so the
 * loaded list can own its horizontal scroller, so this fallback applies the
 * same centered frame, toolbar band, and 6-column table geometry itself.
 */
export function MarketDesktopStockTableLoadingFallback({
  showToolbarChips = true,
}: {
  showToolbarChips?: boolean;
}) {
  return (
    <YStack
      {...MARKET_DESKTOP_CONTENT_FRAME_PROPS}
      flex={1}
      testID="market-stock-loading-fallback"
    >
      <XStack
        {...MARKET_DESKTOP_TOOLBAR_BAND_STYLE}
        px={MARKET_DESKTOP_TOOLBAR_INSET}
        alignItems="flex-start"
        gap="$2"
        overflow="hidden"
      >
        {showToolbarChips
          ? DESKTOP_STOCK_TOOLBAR_CHIP_WIDTHS.map((width, index) => (
              <Skeleton
                key={`stock-toolbar-chip-${index}`}
                width={width}
                height={32}
                borderRadius="$2.5"
                flexShrink={0}
              />
            ))
          : null}
      </XStack>
      <YStack width="100%" px={MARKET_DESKTOP_HEADER_INSET} overflow="hidden">
        <DesktopTableRow
          height={MARKET_LIST_HEADER_ROW_HEIGHT}
          star={<Skeleton width={MARKET_LIST_STAR_SLOT_WIDTH} height={12} />}
          name={<Skeleton width={48} height={12} />}
          metricHeight={12}
          metrics={DESKTOP_STOCK_HEADER_METRIC_SKELETONS}
        />
        {Array.from({ length: FALLBACK_ROW_COUNT }, (_, index) => (
          <DesktopTableRow
            key={`market-desktop-stock-loading-row-${index}`}
            height={MARKET_LIST_ROW_HEIGHT}
            star={<Skeleton width={MARKET_LIST_STAR_SLOT_WIDTH} height={16} />}
            name={
              <XStack alignItems="center" gap={MARKET_CELL_LOGO_GAP}>
                <Skeleton width={40} height={40} borderRadius="$full" />
                <YStack gap="$1">
                  <Skeleton width={64} height={16} />
                  <Skeleton width={96} height={14} />
                </YStack>
              </XStack>
            }
            metricHeight={16}
            metrics={DESKTOP_STOCK_METRIC_SKELETONS}
          />
        ))}
      </YStack>
    </YStack>
  );
}
