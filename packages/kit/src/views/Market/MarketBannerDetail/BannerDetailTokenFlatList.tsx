import { prewarmMarketTokenImages } from '../MarketDetailV2/utils/marketDetailImagePreload';
import { resolveMarketStockId } from '../MarketDetailV2/utils/resolveIsStockToken';
import { buildTokenMarketRow } from '../MarketHomeV2/components/MarketNativeList/marketNativeListRows';
import { TokenListItem } from '../MarketHomeV2/components/MarketTokenList/components/TokenListItem';

import { BannerDetailMobileList } from './BannerDetailMobileList';
import { preloadBannerItemDetail } from './BannerDetailNativeList';

import type {
  IBannerDetailMobileListKind,
  IBannerDetailMobileListProps,
} from './BannerDetailMobileList';
import type { IMarketToken } from '../MarketHomeV2/components/MarketTokenList/MarketTokenData';

const TOKEN_LIST: IBannerDetailMobileListKind<IMarketToken> = {
  changeField: 'change24h',
  keyExtractor: (item) => item.id,
  renderRow: ({ onPress, ...props }) => (
    <TokenListItem {...props} onPress={() => onPress(props.item)} />
  ),
  buildRow: buildTokenMarketRow,
  getBadgeInfo: (token) => ({ token }),
  onItemPressIn: (item) => {
    preloadBannerItemDetail(Boolean(resolveMarketStockId(item)));
    prewarmMarketTokenImages(item);
  },
};

// The mobile list for token banners: the mobile Trending tab's rows.
export function BannerDetailTokenFlatList({
  data,
  ...props
}: Omit<IBannerDetailMobileListProps<IMarketToken>, 'items'> & {
  data: IMarketToken[];
}) {
  return <BannerDetailMobileList {...props} items={data} kind={TOKEN_LIST} />;
}
