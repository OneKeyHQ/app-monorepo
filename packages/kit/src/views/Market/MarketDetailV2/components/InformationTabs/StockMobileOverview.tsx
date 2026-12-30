import { memo } from 'react';

import { YStack } from '@onekeyhq/components';

import { StockEventsSection } from '../../layouts/components/StockEventsSection';
import { StockNewsSection } from '../../layouts/components/StockNewsSection';
import {
  StockAbout,
  StockAnalystRatings,
  StockOverviewGrid,
} from '../../layouts/StockDesktopLayout';
import { STOCK_DETAIL_HORIZONTAL_GUTTER } from '../../layouts/stockDesktopLayoutConstants';

function StockMobileOverviewBase() {
  return (
    <YStack>
      <YStack px={STOCK_DETAIL_HORIZONTAL_GUTTER} pt="$8" pb="$6">
        <StockOverviewGrid columns={2} />
      </YStack>
      <StockEventsSection variant="mobile" />
      <StockAnalystRatings variant="compact" />
      <StockNewsSection variant="mobile" />
      <StockAbout columns={2} />
    </YStack>
  );
}

export const StockMobileOverview = memo(StockMobileOverviewBase);
