import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { buildStockMarketRow } from '../MarketHomeV2/components/MarketNativeList/marketNativeListRows';
import { MobileMarketStockListItem } from '../MarketHomeV2/components/MarketStockList/MobileMarketStockListItem';

import { BannerDetailMobileList } from './BannerDetailMobileList';
import { preloadBannerItemDetail } from './BannerDetailNativeList';

import type {
  IBannerDetailMobileListKind,
  IBannerDetailMobileListProps,
} from './BannerDetailMobileList';

const STOCK_LIST: IBannerDetailMobileListKind<IMarketStockPublicItem> = {
  changeField: 'priceChange24hPercent',
  // Compact rows show only the company name under the ticker; the two-column
  // rows add the volume after it.
  hidesCompactVolume: true,
  keyExtractor: (item) => item.stockId,
  renderRow: (props) => <MobileMarketStockListItem {...props} />,
  buildRow: buildStockMarketRow,
  onItemPressIn: () => preloadBannerItemDetail(true),
};

// The mobile list for stock banners: the mobile Stocks tab's rows. The change
// column takes the Stocks tab's label: a stock quote's move is per session, not
// per 24 hours.
export function BannerDetailStockFlatList(
  props: Omit<
    IBannerDetailMobileListProps<IMarketStockPublicItem>,
    'change24hColumnTitle'
  >,
) {
  const intl = useIntl();
  return (
    <BannerDetailMobileList
      {...props}
      change24hColumnTitle={intl.formatMessage({
        id: ETranslations.market_stock_change__title,
      })}
      kind={STOCK_LIST}
    />
  );
}
