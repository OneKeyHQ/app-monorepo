import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT } from '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { PriceChangePercentage } from '../../Market/components/PriceChangePercentage';
import { TOKEN_SIMPLE_CHART_RANGES } from '../../Market/MarketDetailV2/components/StockSimpleChart';
import { StockSimpleChartContent } from '../../Market/MarketDetailV2/components/StockSimpleChart/StockSimpleChart';
import {
  getMarketPriceChangeLabelId,
  getMarketSimpleChartRangePriceChange,
} from '../../Market/MarketDetailV2/hooks/MarketSimpleChartRangeChangeContext';
import {
  MARKET_SIMPLE_CHART_RANGE_LABEL_IDS,
  MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH,
} from '../../Market/MarketDetailV2/layouts/components/marketSimpleChartConstants';

import type {
  IStockSimpleChartRange,
  IStockSimpleChartRangeChange,
} from '../../Market/MarketDetailV2/components/StockSimpleChart';

// The fixed height, or the least one where the chart fills a native page.
const CHART_HEIGHT = 320;
// What the line spans in a chart of `CHART_HEIGHT`; a taller one keeps its slope.
const MAX_LINE_HEIGHT = 250;
// The widest phone. A wider chart, as on a tablet, scales the line's height with
// its width, or the same moves would look flat.
const MAX_PHONE_CHART_WIDTH = 440;
// Same pills as the range row of Market detail's mobile simple chart.
const RANGE_BUTTON_HEIGHT = 30;
/** Lets the chart grow to the bottom of the page's ScrollView. */
export const ASSET_MARKET_PAGE_CONTENT_STYLE = { flexGrow: 1 } as const;
const RANGE_ROW_STYLE = { flexGrow: 1, alignItems: 'center' } as const;

/** The change over the charted range, or the 24h one until a line is drawn. */
export function AssetMarketPriceChange({
  change24h,
  rangeChange,
}: {
  change24h?: number | string;
  rangeChange?: IStockSimpleChartRangeChange;
}) {
  const intl = useIntl();
  return (
    <XStack gap="$1.5" alignItems="center">
      <PriceChangePercentage>
        {getMarketSimpleChartRangePriceChange(rangeChange, 'token')
          ?.priceChangePercent ?? change24h}
      </PriceChangePercentage>
      <SizableText size="$bodyMd" color="$textSubdued">
        {intl.formatMessage({
          id: getMarketPriceChangeLabelId(rangeChange, 'token'),
        })}
      </SizableText>
    </XStack>
  );
}

/**
 * Needs a `marketV2` context above it. On native it fills the height left in a
 * page that scrolls with `ASSET_MARKET_PAGE_CONTENT_STYLE`.
 */
export function AssetMarketSimpleChart({
  coinGeckoId,
  networkId = '',
  tokenAddress = '',
  isNative = false,
  livePrice,
  onPriceUpdate,
  onRangeChange,
}: {
  coinGeckoId?: string;
  networkId?: string;
  tokenAddress?: string;
  isNative?: boolean;
  /** The page's own USD quote; the line ends on it so the two agree. */
  livePrice?: number | string;
  onPriceUpdate?: (price: number | undefined) => void;
  onRangeChange: (change: IStockSimpleChartRangeChange | undefined) => void;
}) {
  const intl = useIntl();
  const [range, setRange] = useState<IStockSimpleChartRange>('1D');
  const [isRangePicked, setIsRangePicked] = useState(false);
  const [chartWidth, setChartWidth] = useState(0);
  const tokenDetail = useMemo(
    () =>
      livePrice === undefined || livePrice === null
        ? undefined
        : { price: String(livePrice) },
    [livePrice],
  );
  return (
    <YStack
      width="100%"
      flexGrow={platformEnv.isNative ? 1 : undefined}
      testID="asset-market-simple-chart"
    >
      <XStack
        h={TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT}
        px="$3"
        alignItems="center"
      >
        <ScrollView
          horizontal
          flex={1}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={RANGE_ROW_STYLE}
        >
          {TOKEN_SIMPLE_CHART_RANGES.map((item) => (
            <Button
              key={item}
              testID={`asset-market-chart-range-${item}`}
              minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
              height={RANGE_BUTTON_HEIGHT}
              m="$0"
              px="$2"
              borderWidth={0}
              size="small"
              variant={range === item ? 'secondary' : 'tertiary'}
              borderRadius="$full"
              onPress={() => {
                setIsRangePicked(true);
                setRange(item);
              }}
            >
              {intl.formatMessage({
                id: MARKET_SIMPLE_CHART_RANGE_LABEL_IDS[item],
              })}
            </Button>
          ))}
        </ScrollView>
      </XStack>
      <Stack
        width="100%"
        testID="asset-market-chart-area"
        onLayout={(event) => setChartWidth(event.nativeEvent.layout.width)}
        {...(platformEnv.isNative
          ? { flexGrow: 1, minHeight: CHART_HEIGHT }
          : { height: CHART_HEIGHT })}
      >
        {/* Out of the flow, so the measured chart cannot hold the page open
            when the footer appears or the window shrinks. */}
        <Stack position="absolute" top={0} right={0} bottom={0} left={0}>
          <StockSimpleChartContent
            coinGeckoId={coinGeckoId}
            networkId={networkId}
            tokenAddress={tokenAddress}
            isNative={isNative}
            tokenDetail={tokenDetail}
            range={range}
            priceMode="token"
            priceScaleFormat="full"
            maxLineHeight={
              MAX_LINE_HEIGHT * Math.max(1, chartWidth / MAX_PHONE_CHART_WIDTH)
            }
            retainPreviousRange
            // A quiet token has no trades in the first range, so open on one that
            // has them. A range the user picked stays, even when empty.
            allowAutoFallback={!isRangePicked}
            onRangeFallback={setRange}
            onPriceUpdate={onPriceUpdate}
            onRangeChange={onRangeChange}
          />
        </Stack>
      </Stack>
    </YStack>
  );
}
