import { isEqual } from 'lodash';

import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import { toNativeListText } from '@onekeyhq/kit/src/utils/nativeListText';
import {
  numberFormat,
  numberFormatAsRenderText,
} from '@onekeyhq/shared/src/utils/numberUtils';

import { toMarketRowKey } from './marketRowKey';

import type {
  DataColumn,
  ImageSource,
  MarketBadgeModel,
  MarketChangeModel,
  MarketRow,
  MarketRowStyle,
  NativeListContextMenu,
  NativeListSnapshot,
  NativeListTheme,
  RowModel,
  RowPatch,
} from '@onekeyfe/react-native-native-list';

type IMarketMetric = Pick<
  DataColumn,
  | 'key'
  | 'text'
  | 'textSegments'
  | 'secondaryText'
  | 'secondaryTextSegments'
  | 'weight'
  | 'alignment'
  | 'tone'
  | 'secondaryTone'
>;

export type IResponsiveMarketRow = MarketRow & {
  metrics?: readonly IMarketMetric[];
  volumeSubtitle?: boolean;
  // Subtitle fields for wide layouts, whose column header already names the
  // volume; compact rows keep their own (labeled or name-only) subtitle.
  wideSubtitle?: Pick<MarketRow, 'subtitle' | 'subtitlePrefix'>;
};

export type IMarketNativeListPresentation = Readonly<{
  theme: NativeListTheme;
  communityRecognizedAccessibilityLabel: string;
  leverageAccessibilityLabel: string;
  providerAccessibilityLabel: string;
  positiveBackground: string;
  negativeBackground: string;
  neutralBackground: string;
  infoBackground: string;
  infoText: string;
  tokenBackground: string;
  tokenBorderColor?: string;
  androidPixelRatio?: number;
  webImageSources?: boolean;
  /** `$iconSuccess`, for success-toned badge icons such as the stock 24/7 mark. */
  successIconColor?: string;
  // Labels a volume subtitle (e.g. "Vol $5.06K") for lists without a column
  // header to name it; unset leaves the bare figure.
  volumeSubtitleLabel?: (volume: string) => string;
}>;

export const TOKEN_ROW_STYLE: MarketRowStyle = {
  horizontalPadding: 20,
  verticalPadding: 12,
  leadingGap: 14,
  lineGap: 4,
  titleBadgeGap: 4,
  titleBadgeLayout: 'inline',
  contentTrailingGap: 8,
  trailingGap: 8,
  image: {
    width: 32,
    height: 32,
    shape: 'circle',
    cornerRadius: 16,
    contentFit: 'cover',
  },
  title: {
    fontSize: 16,
    fontWeight: 'medium',
    lineHeight: 24,
    lines: 1,
    alignment: 'start',
  },
  // Every mobile Market row runs its subtitle at 12/16 (the web `$bodySm`),
  // whatever the line holds: a volume, a company name, or both.
  subtitle: {
    fontSize: 12,
    fontWeight: 'regular',
    lineHeight: 16,
    lines: 1,
    alignment: 'start',
  },
  price: {
    fontSize: 16,
    fontWeight: 'medium',
    lineHeight: 24,
    lines: 1,
    alignment: 'end',
  },
  change: {
    fontSize: 14,
    fontWeight: 'medium',
    lineHeight: 20,
    lines: 1,
    alignment: 'center',
  },
  changeWidth: 80,
  changeHeight: 32,
  changeCornerRadius: 8,
};

export function formatNumber(
  value: string | number | undefined,
  formatter: 'price' | 'priceChangeCapped' | 'marketCap',
  formatterOptions?: {
    currency?: string;
    showPlusMinusSigns?: boolean;
  },
) {
  if (value === undefined || value === null || value === '') {
    return toNativeListText('--');
  }
  const rendered = numberFormatAsRenderText(String(value), {
    formatter,
    formatterOptions,
  });
  return toNativeListText(rendered || '--');
}

// The second line of a token or stock row: a capped localized name before the
// volume, matching the web identity cell.
export function buildNameSubtitlePrefix(
  text: string | undefined,
): MarketRow['subtitlePrefix'] {
  return text
    ? {
        text,
        gap: 6,
        maxWidth: 66,
        style: { fontSize: 12, fontWeight: 'regular', lineHeight: 16 },
      }
    : undefined;
}

export function formatVolume(
  volume: string | number | undefined,
  includeZero = false,
) {
  if (volume === undefined || volume === null || volume === '') {
    return undefined;
  }
  const numericVolume = Number(volume);
  return Number.isFinite(numericVolume) && (includeZero || numericVolume !== 0)
    ? numberFormat(String(volume), {
        formatter: 'marketCap',
        formatterOptions: { currency: '$' },
      })
    : undefined;
}

export function labelVolumeSubtitle(
  volume: string | undefined,
  presentation: IMarketNativeListPresentation,
) {
  return volume && presentation.volumeSubtitleLabel
    ? presentation.volumeSubtitleLabel(volume)
    : volume;
}

export function buildQuoteMetrics(
  price: ReturnType<typeof formatNumber>,
  change: MarketChangeModel,
  volume: string | undefined,
): readonly IMarketMetric[] {
  return [
    { key: 'price', ...price, alignment: 'end' },
    {
      key: 'change',
      text: change.text,
      textSegments: change.textSegments,
      alignment: 'end',
      tone: change.tone === 'neutral' ? 'secondary' : change.tone,
    },
    { key: 'volume', text: volume ?? '--', alignment: 'end' },
  ];
}

export function marketImage(
  uri: string | undefined,
  size: number,
  webImageSources = false,
  fallbackUris?: readonly string[],
): ImageSource | undefined {
  if (!uri || (!webImageSources && uri.toLowerCase().includes('svg')))
    return undefined;
  return {
    uri,
    width: size,
    height: size,
    contentFit: 'cover' as const,
    cachePolicy: 'memory-disk' as const,
    ...(webImageSources
      ? { loadingStrategy: 'static' as const, fallbackUris: fallbackUris ?? [] }
      : {}),
    retryTimes: webImageSources ? 1 : 2,
  };
}

// Market rows draw a 32px logo.
export function marketTokenFallback(
  symbol: string | undefined,
  presentation: IMarketNativeListPresentation,
) {
  return getNativeListTokenFallback({
    symbol,
    size: 32,
    theme: presentation.theme,
    fallbackIcon: {
      name: 'CryptoCoinOutline',
      ...(presentation.webImageSources
        ? { tintColor: presentation.theme.iconSubdued }
        : {}),
    },
  });
}

export function perpsBadges({
  key,
  maxLeverage,
  dexLabel,
  presentation,
  compact = false,
}: {
  key: string;
  maxLeverage?: number;
  dexLabel?: string;
  presentation: IMarketNativeListPresentation;
  compact?: boolean;
}): readonly MarketBadgeModel[] {
  const badges: MarketBadgeModel[] = [];
  const style: MarketBadgeModel['style'] = {
    fontSize: 10,
    fontWeight: 'regular',
    lineHeight: 16,
    height: 16,
    horizontalPadding: compact ? 4 : 6,
  };
  if (maxLeverage) {
    badges.push({
      key: toMarketRowKey(`${key}:leverage`),
      style,
      text: `${maxLeverage}x`,
      tone: 'info',
      textColor: presentation.infoText,
      backgroundColor: presentation.infoBackground,
      accessibilityLabel: `${maxLeverage}x, ${presentation.leverageAccessibilityLabel}`,
    });
  }
  const normalizedDexLabel = dexLabel?.toLowerCase();
  if (
    normalizedDexLabel === 'xyz' ||
    normalizedDexLabel === 'para' ||
    normalizedDexLabel === 'io'
  ) {
    badges.push({
      key: toMarketRowKey(`${key}:dex`),
      style,
      text: normalizedDexLabel,
      tone: 'info',
      textColor: presentation.infoText,
      backgroundColor: presentation.infoBackground,
      actionKey: 'perps-dex-info',
      accessibilityLabel: `${normalizedDexLabel}, ${presentation.providerAccessibilityLabel}`,
    });
  }
  return badges;
}

export function buildChange(
  value: string | number | undefined,
  presentation: IMarketNativeListPresentation,
  placeholder = '--',
): MarketChangeModel {
  const isPlaceholder = value === '-';
  const numericValue = isPlaceholder ? Number.NaN : Number(value);
  let tone: MarketChangeModel['tone'] = 'neutral';
  if (Number.isFinite(numericValue) && numericValue !== 0) {
    tone = numericValue > 0 ? 'positive' : 'negative';
  }
  const formatted =
    isPlaceholder || !Number.isFinite(numericValue)
      ? { text: placeholder }
      : formatNumber(numericValue, 'priceChangeCapped', {
          showPlusMinusSigns: true,
        });
  let backgroundColor = presentation.neutralBackground;
  if (tone === 'positive') {
    backgroundColor = presentation.positiveBackground;
  } else if (tone === 'negative') {
    backgroundColor = presentation.negativeBackground;
  }
  return {
    ...formatted,
    tone,
    textColor: tone === 'positive' ? presentation.theme.inverseText : '#ffffff',
    backgroundColor,
  };
}

export function rowStyleForChange(
  style: MarketRowStyle,
  change: number | undefined,
): MarketRowStyle {
  return {
    ...style,
    change: {
      ...style.change,
      fontSize: Math.abs(change ?? 0) >= 10_000 ? 13 : 14,
    },
  };
}

// The second line of a token-shaped row. Favorites rows show only the 24h
// volume, as the detail page's favorites sidebar does, except a stock listing:
// its volume is the shares' own trading, not the tokenized variants traded
// here, so it reads by company name alone. Other lists lead the volume with a
// tokenized stock's company or a perp's alias.
export function resolveLongPressActionKey({
  watchlist,
  favoriteMenu,
}: {
  watchlist?: boolean;
  favoriteMenu?: boolean;
}) {
  if (watchlist) return 'watchlist-menu';
  if (favoriteMenu) return 'favorite-menu';
  return undefined;
}

export const WATCHLIST_MOVE_TO_TOP_ACTION = 'watchlist-move-to-top';
export const WATCHLIST_ADD_ACTION = 'watchlist-add';
export const WATCHLIST_REMOVE_ACTION = 'watchlist-remove';

const WATCHLIST_MENU_ACTIONS = {
  moveToTop: {
    actionKey: WATCHLIST_MOVE_TO_TOP_ACTION,
    iosSystemImage: 'arrow.up.to.line',
    icon: 'AlignTopOutline',
  },
  add: {
    actionKey: WATCHLIST_ADD_ACTION,
    iosSystemImage: 'star',
    icon: 'StarOutline',
  },
  remove: {
    actionKey: WATCHLIST_REMOVE_ACTION,
    iosSystemImage: 'star.slash',
    icon: 'DeleteOutline',
    destructive: true,
  },
} as const;

export type IWatchlistMenuEntry = keyof typeof WATCHLIST_MENU_ACTIONS;

// The Market long-press menus as native menus. Where NativeList presents one
// (iOS 16+ and Android) it replaces the row's `longPressActionKey`; otherwise
// that key keeps opening the inline action bar.
export function buildWatchlistContextMenu(
  entries: readonly IWatchlistMenuEntry[],
  titles: Readonly<Record<IWatchlistMenuEntry, string>>,
): NativeListContextMenu {
  return {
    actions: entries.map((entry) => ({
      ...WATCHLIST_MENU_ACTIONS[entry],
      title: titles[entry],
    })),
  };
}

export type IPerpsMarketRowItem = {
  name: string;
  displayName: string;
  dexLabel?: string;
  maxLeverage: number;
  subtitle?: string;
  tokenImageUrl: string;
  markPrice?: string | null;
  change24hPercent?: number | null;
  volume24h?: string | null;
  testID?: string;
};

export function buildPerpsMarketRow({
  item,
  presentation,
  favoriteMenu = false,
  responsive = false,
  pendingQuoteText,
}: {
  item: IPerpsMarketRowItem;
  presentation: IMarketNativeListPresentation;
  favoriteMenu?: boolean;
  responsive?: boolean;
  pendingQuoteText?: string;
}): IResponsiveMarketRow {
  const { markPrice, change24hPercent, volume24h } = item;
  // Only absent fields can still arrive; null means the exchange supplied no usable value.
  const price =
    markPrice === undefined && pendingQuoteText
      ? toNativeListText(pendingQuoteText)
      : formatNumber(markPrice ?? undefined, 'price', { currency: '$' });
  const change = buildChange(
    change24hPercent ?? undefined,
    presentation,
    change24hPercent === undefined ? pendingQuoteText : undefined,
  );
  const volume =
    formatVolume(volume24h ?? undefined, true) ??
    (volume24h === undefined ? pendingQuoteText : undefined) ??
    '--';
  return {
    key: item.name,
    type: 'market',
    variant: 'perp',
    height: 72,
    testID: item.testID ?? `market-perps-row-${item.name}`,
    accessibilityLabel: `${item.displayName}, ${price.text}, ${change.text}`,
    leading: {
      kind: 'token',
      image: marketImage(item.tokenImageUrl, 32, presentation.webImageSources),
      ...marketTokenFallback(item.displayName, presentation),
      shape: 'circle',
      backgroundColor: presentation.tokenBackground,
      borderColor: presentation.tokenBorderColor,
    },
    title: item.displayName,
    subtitle: volume,
    subtitlePrefix: item.subtitle
      ? {
          text: item.subtitle,
          gap: 4,
          style: { fontSize: 12, fontWeight: 'regular', lineHeight: 16 },
        }
      : undefined,
    price: price.text,
    priceSegments: price.textSegments,
    change,
    ...(responsive
      ? {
          metrics: buildQuoteMetrics(price, change, volume),
          volumeSubtitle: true,
        }
      : {}),
    badges: perpsBadges({
      key: item.name,
      maxLeverage: item.maxLeverage,
      dexLabel: item.dexLabel,
      presentation,
      compact: true,
    }),
    pressActionKey: 'open-detail',
    longPressActionKey: resolveLongPressActionKey({ favoriteMenu }),
    // Perps rows share the token row frame (72dp, 20dp padding, 4dp line gap).
    style: rowStyleForChange(TOKEN_ROW_STYLE, change24hPercent ?? undefined),
  };
}

export function buildMarketNativeSnapshot({
  rows: marketRows,
  generation,
  presentation,
  loading,
  refreshing,
  loadingMore,
  loadMoreError,
  errorMessage,
  noDataMessage,
  retryMessage,
  canLoadMore,
  canRefresh,
  showEnd = true,
  contentPaddingBottom,
  emptyContentHeight,
  emptyContentTopSpacing,
}: {
  rows: readonly MarketRow[];
  generation: number;
  presentation: IMarketNativeListPresentation;
  loading: boolean;
  refreshing?: boolean;
  loadingMore?: boolean;
  loadMoreError?: boolean;
  errorMessage?: string;
  noDataMessage: string;
  retryMessage: string;
  canLoadMore?: boolean;
  canRefresh?: boolean;
  showEnd?: boolean;
  contentPaddingBottom: number;
  emptyContentHeight?: number;
  emptyContentTopSpacing?: number;
}): NativeListSnapshot {
  let rows: RowModel[] = [...marketRows];
  const pixelRatio = presentation.androidPixelRatio;
  if (pixelRatio && pixelRatio > 0) {
    let bottom = 0;
    rows = marketRows.map((row) => {
      const style = row.style;
      const titleHeight = style?.title?.lineHeight ?? 24;
      const subtitleHeight = style?.subtitle?.lineHeight ?? 20;
      // Android text measures whole pixels before Yoga adds fractional gaps/padding.
      const textHeight =
        Math.ceil(titleHeight * pixelRatio) / pixelRatio +
        (row.subtitle || row.subtitlePrefix
          ? Math.ceil(subtitleHeight * pixelRatio) / pixelRatio +
            (style?.lineGap ?? 0)
          : 0) +
        (style?.verticalPadding ?? 12) * 2;
      const height = Math.fround(Math.max(row.height ?? 0, textHeight));
      const top = bottom;
      // Round cumulative edges once; rounding each addition introduces drift.
      bottom += height;
      const snappedHeight =
        (Math.round(bottom * pixelRatio) - Math.round(top * pixelRatio)) /
        pixelRatio;
      return snappedHeight === row.height
        ? row
        : { ...row, height: snappedHeight };
    });
  }
  if (loading && rows.length === 0) {
    rows = Array.from({ length: 10 }, (_, index) => ({
      key: `market-loading-${index}`,
      height: 56,
      type: 'system' as const,
      variant: 'loading' as const,
      presentation: 'market' as const,
      loadingStyle: 'skeleton' as const,
    }));
  } else if (errorMessage && rows.length === 0) {
    rows = [
      {
        key: 'market-retry',
        height: Math.max(120, emptyContentHeight ?? 0),
        type: 'system',
        variant: 'retry',
        presentation: 'market',
        message: errorMessage,
        actionKey: 'retry',
        actionText: retryMessage,
      },
    ];
  } else if (loadingMore) {
    rows.push({
      key: 'market-loading-more',
      height: 52,
      type: 'system',
      variant: 'loading',
      presentation: 'market',
      loadingStyle: 'spinner',
    });
  } else if (loadMoreError) {
    rows.push({
      key: 'market-load-more-retry',
      height: 52,
      type: 'system',
      variant: 'retry',
      presentation: 'market',
      message: '',
      actionKey: 'load-more-retry',
      actionText: retryMessage,
    });
  } else if (showEnd && !canLoadMore && rows.length > 0) {
    rows.push({
      key: 'market-end',
      height: 36,
      type: 'system',
      variant: 'end',
      presentation: 'market',
    });
  }

  const emptyState: NativeListSnapshot['emptyState'] = {
    key: 'market-empty',
    height: Math.max(88, emptyContentHeight ?? 0),
    type: 'system',
    variant: 'noMatch',
    presentation: 'market',
    message: noDataMessage,
  };
  if (rows.length === 0 && emptyContentTopSpacing) {
    rows = [
      {
        key: 'market-empty-spacing',
        height: emptyContentTopSpacing,
        type: 'system',
        variant: 'spacer',
      },
      emptyState,
    ];
  }

  return {
    schemaVersion: 1,
    generation,
    theme: presentation.theme,
    layout: {
      kind: 'linear',
      contentPaddingTop: 0,
      contentPaddingBottom,
      contentPaddingHorizontal: 0,
      itemSpacing: 0,
    },
    rows,
    selection: { mode: 'none', selectedKeys: [] },
    capabilities: {
      pullToRefresh: Boolean(canRefresh),
      refreshing: Boolean(canRefresh && refreshing),
      loadMore: Boolean(canLoadMore),
      endReachedThreshold: 0.2,
    },
    emptyState,
  };
}

const MARKET_PATCH_FIELDS = new Set<keyof IResponsiveMarketRow>([
  'webTable',
  'subtitle',
  'price',
  'priceSegments',
  'change',
  'metrics',
  'style',
  'accessibilityLabel',
  'contextMenu',
]);

// Quote fields emitted by this planner that NativeList on iOS cross-fades
// via marketQuoteFields in RNCNativeListView.swift.
const MARKET_QUOTE_PATCH_FIELDS = new Set<keyof IResponsiveMarketRow>([
  'price',
  'priceSegments',
  'change',
  'accessibilityLabel',
  'metrics',
]);

export function buildMarketNativeRowPatches(
  previous: NativeListSnapshot,
  next: NativeListSnapshot,
  options?: { reconfigureQuotes?: boolean },
): RowPatch[] | undefined {
  if (previous === next) return [];
  const { rows: previousRows, ...previousMetadata } = previous;
  const { rows: nextRows, ...nextMetadata } = next;
  if (
    previousRows.length !== nextRows.length ||
    !isEqual(previousMetadata, nextMetadata)
  ) {
    return undefined;
  }
  const patches: RowPatch[] = [];
  for (let index = 0; index < nextRows.length; index += 1) {
    const row = nextRows[index];
    const previousRow = previousRows[index];
    if (!isEqual(row, previousRow)) {
      if (
        !previousRow ||
        row.key !== previousRow.key ||
        row.type !== 'market' ||
        previousRow.type !== 'market'
      ) {
        return undefined;
      }
      const nextMarketRow = row as IResponsiveMarketRow;
      const previousMarketRow = previousRow as IResponsiveMarketRow;
      if (
        !isEqual(
          nextMarketRow.metrics?.map((metric) => metric.key),
          previousMarketRow.metrics?.map((metric) => metric.key),
        )
      ) {
        return undefined;
      }
      const fields = new Set([
        ...Object.keys(previousMarketRow),
        ...Object.keys(nextMarketRow),
      ] as (keyof IResponsiveMarketRow)[]);
      const changes: Record<string, unknown> = {};
      for (const field of fields) {
        if (!isEqual(nextMarketRow[field], previousMarketRow[field])) {
          if (field === 'style') {
            const quoteStyleFields = new Set([
              'price',
              'change',
              'changeWidth',
              'changeHeight',
              'changeCornerRadius',
            ]);
            const layoutStyle = (style: MarketRowStyle | undefined) =>
              Object.fromEntries(
                Object.entries(style ?? {}).filter(
                  ([key]) => !quoteStyleFields.has(key),
                ),
              );
            if (
              !isEqual(layoutStyle(row.style), layoutStyle(previousRow.style))
            ) {
              return undefined;
            }
          }
          if (
            !MARKET_PATCH_FIELDS.has(field) ||
            nextMarketRow[field] === undefined
          ) {
            return undefined;
          }
          changes[field] = nextMarketRow[field];
        }
      }
      if (Object.keys(changes).length) {
        if (
          row.webTable &&
          (changes.price !== undefined ||
            changes.priceSegments !== undefined ||
            changes.change !== undefined)
        ) {
          changes.webTable = row.webTable;
        }
        if (
          options?.reconfigureQuotes &&
          Object.keys(changes).every((field) =>
            MARKET_QUOTE_PATCH_FIELDS.has(field as keyof IResponsiveMarketRow),
          )
        ) {
          // The unchanged title routes this patch through a non-animated
          // row reconfigure.
          // TODO: Remove the title workaround once the SDK stops fading
          // unchanged titles.
          changes.title = row.title;
        }
        patches.push({
          type: 'market',
          key: row.key,
          changes: changes as Extract<RowPatch, { type: 'market' }>['changes'],
        });
      }
    }
  }
  return patches;
}
