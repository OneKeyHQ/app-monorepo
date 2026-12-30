export interface IMarketToken {
  assetId?: string;
  id: string;
  name: string;
  symbol: string;
  address: string;
  quoteAddress?: string;
  decimals?: number;
  price: number;
  change24h: number;
  priceChangeRaw?: string;
  marketCap: number;
  liquidity: number;
  transactions: number;
  uniqueTraders: number;
  holders: number;
  turnover: number;
  tokenImageUri: string;
  tokenImageUris?: string[];
  networkLogoUri: string;
  networkId: string;
  priceChangeBasePrice?: number;
  // The list's time range. `change24h`, `turnover`, `transactions`,
  // `uniqueTraders` and `priceChangeBasePrice` follow it, so under any other
  // range than 24h they are not 24h figures. Unset on rows built outside the
  // token list transform, whose figures are 24h ones.
  metricsTimeRange?: import('../../types').IMarketTimeRangeValue;
  // The 24h quote, kept apart from the range metrics for the detail preview.
  priceChange24hPercent?: number;
  price24hAgo?: number;
  volume24h?: number;
  firstTradeTime?: number;
  walletInfo?: import('./components/Txns').ITxnsWalletInfo;
  chainId?: string;
  sortIndex?: number;
  isNative?: boolean;
  communityRecognized?: boolean;
  stockId?: string;
  stock?: import('@onekeyhq/shared/types/marketV2').IMarketStockInfo;
  // Stock listings: listing market badges (e.g. US / HK).
  stockTags?: string[];
  // Stock listings: tokens issued against the stock, shown on hover.
  stockVariants?: import('@onekeyhq/shared/types/marketV2').IMarketStockListVariant[];
  // Perps watchlist: coin name (e.g. "BTC"). When set, this is a perps token.
  perpsCoin?: string;
  // Perps: max leverage (e.g. 40)
  maxLeverage?: number;
  // Perps: subtitle (e.g. "Tech", "Pre-IPO")
  perpsSubtitle?: string;
}
