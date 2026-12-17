import {
  type IMarketNativeListPresentation,
  type IResponsiveMarketRow,
  TOKEN_ROW_STYLE,
  buildChange,
  buildNameSubtitlePrefix,
  buildQuoteMetrics,
  formatNumber,
  formatVolume,
  labelVolumeSubtitle,
  marketImage,
  marketTokenFallback,
  perpsBadges,
  resolveLongPressActionKey,
  rowStyleForChange,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
import { formatMarketStockListingLines } from '@onekeyhq/kit/src/utils/marketStockListingLines';
import { parseDexCoin } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IMarketAssetListItem } from '@onekeyhq/shared/types/market';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { buildMarketStockAlwaysOpenBadge } from '../MarketStockList/alwaysOpenBadge';
import {
  isMarketStockAlwaysOpen,
  parseMarketStockNumber,
} from '../MarketStockList/utils';
import {
  getMarketWatchlistRowKind,
  getStockListingLines,
} from '../MarketTokenList/utils/marketWatchlistRowKind';
import {
  marketTokenKey,
  toMarketRowKey,
} from '../MarketTokenList/utils/tokenListHelpers';

import type { IMarketToken } from '../MarketTokenList/MarketTokenData';
import type {
  MarketBadgeModel,
  MarketRow,
} from '@onekeyfe/react-native-native-list';

export function firstNativeImageUri(item: IMarketToken) {
  return [item.tokenImageUri, ...(item.tokenImageUris ?? [])].find(
    (uri) => uri && !uri.toLowerCase().includes('svg'),
  );
}

function tokenBadges(
  item: IMarketToken,
  presentation: IMarketNativeListPresentation,
): readonly MarketBadgeModel[] {
  const badges: MarketBadgeModel[] = [];
  if (item.stock?.sourceLogoUri) {
    badges.push({
      key: toMarketRowKey(`${marketTokenKey(item)}:stock-source`),
      icon: marketImage(
        item.stock.sourceLogoUri,
        14,
        presentation.webImageSources,
      ),
      style: { height: 14 },
      tone: 'neutral',
      actionKey: 'token-tags',
      accessibilityLabel: item.stock.title || item.stock.subtitle,
    });
  }
  if (
    getMarketWatchlistRowKind(item) === 'stock' &&
    isMarketStockAlwaysOpen({ variants: item.stockVariants })
  ) {
    badges.push(
      buildMarketStockAlwaysOpenBadge({
        key: toMarketRowKey(`${marketTokenKey(item)}:always-open`),
        tintColor: presentation.successIconColor ?? presentation.theme.positive,
      }),
    );
  }
  if (item.communityRecognized) {
    badges.push({
      key: toMarketRowKey(`${marketTokenKey(item)}:community`),
      iconName: 'verified',
      style: { height: 16 },
      tone: 'success',
      actionKey: 'token-tags',
      accessibilityLabel: `${item.symbol}, ${presentation.communityRecognizedAccessibilityLabel}`,
    });
  }
  return badges;
}

function resolveTokenRowSubtitle(
  item: IMarketToken,
  watchlist: boolean,
  presentation: IMarketNativeListPresentation,
): Pick<MarketRow, 'subtitle' | 'subtitlePrefix'> {
  const volume = labelVolumeSubtitle(formatVolume(item.turnover), presentation);
  const stockLines = getStockListingLines(item);
  if (!watchlist) {
    return {
      subtitle: volume,
      subtitlePrefix: buildNameSubtitlePrefix(
        item.stock?.subtitle ?? item.perpsSubtitle ?? stockLines?.subtitle,
      ),
    };
  }
  if (stockLines) {
    return { subtitle: stockLines.subtitle };
  }
  return { subtitle: volume };
}

// Long press opens the Favorites menu (move to top / remove) on watchlist
// rows, and the add/remove favorite menu on every other list.
export function buildTokenMarketRow({
  item,
  presentation,
  watchlist = false,
  favoriteMenu = false,
  responsive = false,
}: {
  item: IMarketToken;
  presentation: IMarketNativeListPresentation;
  watchlist?: boolean;
  favoriteMenu?: boolean;
  responsive?: boolean;
}): IResponsiveMarketRow {
  const key = marketTokenKey(item);
  const isPerp = Boolean(item.perpsCoin);
  const price = formatNumber(
    Number.isFinite(item.price) ? item.price : undefined,
    'price',
    { currency: '$' },
  );
  const rawChange = item.priceChangeRaw === '-' ? '-' : item.change24h;
  const change = buildChange(rawChange, presentation);
  const dexLabel = item.perpsCoin
    ? parseDexCoin(item.perpsCoin).dexLabel
    : undefined;
  let imageUri: string | undefined;
  if (presentation.webImageSources) {
    imageUri = item.tokenImageUris?.length
      ? item.tokenImageUris[0]
      : item.tokenImageUri;
  } else {
    imageUri = firstNativeImageUri(item);
  }
  return {
    key,
    type: 'market',
    variant: isPerp ? 'perp' : 'token',
    height: 72,
    testID: `market-token-item-${item.symbol}`,
    accessibilityLabel: `${item.symbol}, ${price.text}, ${change.text}`,
    leading: {
      kind: 'token',
      image: marketImage(
        imageUri,
        32,
        presentation.webImageSources,
        item.tokenImageUris?.slice(1),
      ),
      networkImage: isPerp
        ? undefined
        : marketImage(item.networkLogoUri, 16, presentation.webImageSources),
      ...marketTokenFallback(item.symbol, presentation),
      shape: 'circle',
      backgroundColor: presentation.tokenBackground,
      borderColor: presentation.tokenBorderColor,
    },
    // Stock listings lead with the company name, like the Stocks list rows.
    title: getStockListingLines(item)?.title ?? item.symbol,
    ...resolveTokenRowSubtitle(item, watchlist, presentation),
    price: price.text,
    priceSegments: price.textSegments,
    change,
    ...(responsive
      ? {
          metrics: buildQuoteMetrics(
            price,
            change,
            formatVolume(item.turnover),
          ),
          volumeSubtitle:
            !watchlist || getMarketWatchlistRowKind(item) !== 'stock',
          wideSubtitle:
            !watchlist || getMarketWatchlistRowKind(item) !== 'stock'
              ? { subtitle: formatVolume(item.turnover) }
              : undefined,
        }
      : {}),
    badges: isPerp
      ? perpsBadges({
          key,
          maxLeverage: item.maxLeverage,
          dexLabel,
          presentation,
        })
      : tokenBadges(item, presentation),
    pressActionKey: 'open-detail',
    pressInActionKey: isPerp ? undefined : 'prewarm-detail',
    longPressActionKey: resolveLongPressActionKey({ watchlist, favoriteMenu }),
    style: rowStyleForChange(TOKEN_ROW_STYLE, Number(rawChange)),
  };
}

export function buildStockMarketRow({
  item,
  presentation,
  favorite,
  favoriteMenu = false,
  responsive = false,
}: {
  item: IMarketStockPublicItem;
  presentation: IMarketNativeListPresentation;
  favoriteMenu?: boolean;
  responsive?: boolean;
  favorite?: {
    checked: boolean;
    disabled: boolean;
    accessibilityLabel: string;
    testID: string;
  };
}): IResponsiveMarketRow {
  const priceValue = parseMarketStockNumber(item.price);
  const changeValue = parseMarketStockNumber(item.priceChange24hPercent);
  const price = formatNumber(priceValue, 'price', { currency: '$' });
  const change = buildChange(changeValue, presentation);
  const lines = formatMarketStockListingLines({
    name: item.name,
    ticker: item.symbol,
  });
  return {
    key: item.stockId,
    type: 'market',
    variant: 'stock',
    height: 72,
    testID: `market-stock-row-${item.stockId}`,
    accessibilityLabel: `${item.symbol}, ${price.text}, ${change.text}`,
    leadingAction: favorite
      ? {
          kind: 'icon',
          name: favorite.checked ? 'StarSolid' : 'StarOutline',
          tintColor: favorite.checked
            ? presentation.theme.accent
            : presentation.theme.iconSubdued,
          disabled: favorite.disabled,
          actionKey: 'toggle-favorite',
          accessibilityLabel: favorite.accessibilityLabel,
          testID: favorite.testID,
        }
      : undefined,
    leading: {
      kind: 'token',
      image: marketImage(item.logoUrl, 32, presentation.webImageSources),
      ...marketTokenFallback(item.symbol, presentation),
      shape: 'circle',
      backgroundColor: presentation.tokenBackground,
      borderColor: presentation.tokenBorderColor,
    },
    // Stock rows lead with the company name and put the ticker under it.
    // Compact rows show no volume: it is the shares' own trading, not the
    // tokenized variants traded in the app.
    title: lines.title,
    // The 24/7 mark follows the name; a long name truncates before it.
    badges: isMarketStockAlwaysOpen(item)
      ? [
          buildMarketStockAlwaysOpenBadge({
            key: toMarketRowKey(`${item.stockId}:always-open`),
            tintColor:
              presentation.successIconColor ?? presentation.theme.positive,
          }),
        ]
      : undefined,
    subtitle: lines.subtitle,
    price: price.text,
    priceSegments: price.textSegments,
    change,
    ...(responsive
      ? {
          metrics: buildQuoteMetrics(
            price,
            change,
            formatVolume(item.volume24h),
          ),
          volumeSubtitle: true,
          // Wide rows sit under a Name / Volume header: ticker, then volume.
          wideSubtitle: {
            subtitle: formatVolume(item.volume24h),
            subtitlePrefix: buildNameSubtitlePrefix(lines.subtitle),
          },
        }
      : {}),
    pressActionKey: 'open-detail',
    pressInActionKey: 'prewarm-stock-detail',
    longPressActionKey: resolveLongPressActionKey({ favoriteMenu }),
    // Stock rows share the token row frame (32px logo, 4px line gap).
    style: rowStyleForChange(TOKEN_ROW_STYLE, changeValue),
  };
}

export function buildTopCoinMarketRow({
  item,
  presentation,
  favorite,
  favoriteMenu = false,
  responsive = false,
}: {
  item: IMarketAssetListItem;
  presentation: IMarketNativeListPresentation;
  favoriteMenu?: boolean;
  responsive?: boolean;
  favorite?: {
    checked: boolean;
    disabled: boolean;
    accessibilityLabel: string;
    testID: string;
  };
}): IResponsiveMarketRow {
  const price = formatNumber(item.price, 'price', { currency: '$' });
  const change = buildChange(item.priceChange24hPercent, presentation);
  const symbol = item.symbol.toUpperCase();
  return {
    key: item.assetId,
    type: 'market',
    variant: 'token',
    height: 72,
    testID: `market-token-item-${symbol}`,
    accessibilityLabel: `${symbol}, ${price.text}, ${change.text}`,
    leadingAction: favorite
      ? {
          kind: 'icon',
          name: favorite.checked ? 'StarSolid' : 'StarOutline',
          tintColor: favorite.checked
            ? presentation.theme.accent
            : presentation.theme.iconSubdued,
          disabled: favorite.disabled,
          actionKey: 'toggle-favorite',
          accessibilityLabel: favorite.accessibilityLabel,
          testID: favorite.testID,
        }
      : undefined,
    leading: {
      kind: 'token',
      image: marketImage(item.logoUrl, 32, presentation.webImageSources),
      ...marketTokenFallback(symbol, presentation),
      shape: 'circle',
      backgroundColor: presentation.tokenBackground,
      borderColor: presentation.tokenBorderColor,
    },
    title: symbol,
    subtitle: labelVolumeSubtitle(formatVolume(item.volume24h), presentation),
    price: price.text,
    priceSegments: price.textSegments,
    change,
    ...(responsive
      ? {
          metrics: buildQuoteMetrics(
            price,
            change,
            formatVolume(item.volume24h),
          ),
          volumeSubtitle: true,
          wideSubtitle: { subtitle: formatVolume(item.volume24h) },
        }
      : {}),
    pressActionKey: 'open-detail',
    longPressActionKey: resolveLongPressActionKey({ favoriteMenu }),
    style: rowStyleForChange(
      TOKEN_ROW_STYLE,
      Number(item.priceChange24hPercent),
    ),
  };
}
export {
  type IResponsiveMarketRow,
  type IMarketNativeListPresentation,
  marketImage,
  WATCHLIST_MOVE_TO_TOP_ACTION,
  WATCHLIST_ADD_ACTION,
  WATCHLIST_REMOVE_ACTION,
  type IWatchlistMenuEntry,
  buildWatchlistContextMenu,
  type IPerpsMarketRowItem,
  buildPerpsMarketRow,
  buildMarketNativeSnapshot,
  buildMarketNativeRowPatches,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
