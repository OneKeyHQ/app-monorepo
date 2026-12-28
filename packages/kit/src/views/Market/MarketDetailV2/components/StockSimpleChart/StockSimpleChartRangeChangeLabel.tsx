import { useIntl } from 'react-intl';

import { SizableText, XStack, useMedia } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getMarketPriceChangeLabelId,
  getMarketSimpleChartRangePriceChange,
} from '../../hooks/MarketSimpleChartRangeChangeContext';
import { StockPriceChangeFigures } from '../StockShareTitle/StockPriceChangeFigures';

import type { IStockSimpleChartRangeChange } from './stockSimpleChartData';

/** The range's move, beside the line it measures rather than in the title. */
export function StockSimpleChartRangeChangeLabel({
  change,
  isFlush = false,
}: {
  change: IStockSimpleChartRangeChange;
  // The chart already sits on the content's own edge instead of the screen's.
  isFlush?: boolean;
}) {
  const intl = useIntl();
  const media = useMedia();
  const isCompact = platformEnv.isNative || media.md;
  const priceChange = getMarketSimpleChartRangePriceChange(
    change,
    change.priceMode,
  );
  return (
    <XStack
      testID="stock-simple-chart-range-change"
      position="absolute"
      top={0}
      left={isCompact && !isFlush ? '$5' : 0}
      zIndex={1}
      gap="$1.5"
      alignItems="center"
      pointerEvents="none"
    >
      <SizableText
        size={isCompact ? '$bodySm' : '$bodyMd'}
        color="$textSubdued"
      >
        {intl.formatMessage({
          id: getMarketPriceChangeLabelId(change, change.priceMode),
        })}
      </SizableText>
      <StockPriceChangeFigures
        size={isCompact ? '$bodySmMedium' : '$bodyMdMedium'}
        {...priceChange}
      />
    </XStack>
  );
}
