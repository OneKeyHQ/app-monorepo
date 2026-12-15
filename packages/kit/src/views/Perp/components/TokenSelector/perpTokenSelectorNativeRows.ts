import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import {
  formatLocalizedNumberString,
  numberFormatAsRenderText,
} from '@onekeyhq/shared/src/utils/numberUtils';
import type { INumberFormatProps } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  formatSpotPairDisplayName,
  formatSpotPriceToValid,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  getSpotTokenDisplayName,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';

import type {
  BadgeModel,
  IdentityRow,
  NativeListSnapshot,
  NativeListTheme,
  ValueTextSegment,
} from '@onekeyfe/react-native-native-list';

export const PERP_TOKEN_SELECTOR_NATIVE_ROW_HEIGHT = 60;
export const PERP_TOKEN_SELECTOR_FAVORITE_ACTION = 'favorite';

const TOKEN_IMAGE_SIZE = 40;
const PRICE_FORMAT: INumberFormatProps = { formatter: 'price' };
const CHANGE_FORMAT: INumberFormatProps = {
  formatter: 'priceChange',
  formatterOptions: { showPlusMinusSigns: true },
};
const VOLUME_FORMAT: INumberFormatProps = {
  formatter: 'marketCap',
  formatterOptions: { currency: '$' },
};

// Matches the React row: px $5, py $2.5, $2.5 gaps, 40px logo, 20px star.
const ROW_STYLE: IdentityRow['style'] = {
  horizontalPadding: 20,
  verticalPadding: 10,
  leadingGap: 10,
  lineGap: 4,
  titleBadgeGap: 6,
  trailingGap: 10,
  leadingActionSize: 20,
  image: {
    width: TOKEN_IMAGE_SIZE,
    height: TOKEN_IMAGE_SIZE,
    shape: 'circle',
    cornerRadius: TOKEN_IMAGE_SIZE / 2,
  },
  title: { fontSize: 14, lineHeight: 20, fontWeight: 'medium' },
  subtitle: { fontSize: 12, lineHeight: 16, fontWeight: 'regular' },
  badge: { fontSize: 10, lineHeight: 16, fontWeight: 'regular' },
  value: { fontSize: 14, lineHeight: 20, fontWeight: 'medium' },
  valueSecondary: { fontSize: 12, lineHeight: 16, fontWeight: 'regular' },
};

export type IPerpTokenSelectorNativeQuote = {
  // Already display-ready for spot; a raw mark price for perps.
  price: string;
  isPriceFormatted?: boolean;
  change24hPercent: number;
  volume24h: string;
};

export type IPerpTokenSelectorNativeRowInput =
  | {
      kind: 'perp';
      key: string;
      coin: string;
      maxLeverage: number;
      subtitle?: string;
    }
  | {
      kind: 'spot';
      key: string;
      spotUniverse: ISpotUniverse;
    };

export type IPerpTokenSelectorNativeLabels = {
  spot: string;
  favorite: string;
  unfavorite: string;
};

export type IPerpTokenSelectorNativePresentation = {
  theme: NativeListTheme;
  favoriteActiveColor: string;
  favoriteInactiveColor: string;
  labels: IPerpTokenSelectorNativeLabels;
};

function toText(
  value: string,
  format: INumberFormatProps,
): { text: string; segments?: readonly ValueTextSegment[] } {
  const rendered = numberFormatAsRenderText(value, format);
  if (typeof rendered === 'string') return { text: rendered };
  const segments = rendered.map<ValueTextSegment>((part) =>
    typeof part === 'string'
      ? { text: part }
      : {
          text: String(part.value),
          ...(part.type === 'sub' ? { style: 'subscript' as const } : {}),
        },
  );
  return { text: segments.map((part) => part.text).join(''), segments };
}

export function getSpotTokenSelectorNativeQuote(
  spotUniverse: ISpotUniverse,
  ctx: { markPx?: string; prevDayPx?: string; dayNtlVlm?: string } | undefined,
): IPerpTokenSelectorNativeQuote | undefined {
  if (!ctx) return undefined;
  const markPx = ctx.markPx || '0';
  const markPxNum = Number(markPx);
  const prevDayPx = Number(ctx.prevDayPx || 0);
  return {
    price: formatLocalizedNumberString(
      formatSpotPriceToValid(markPx, spotUniverse.baseSzDecimals ?? 2),
    ),
    isPriceFormatted: true,
    change24hPercent:
      prevDayPx > 0 ? ((markPxNum - prevDayPx) / prevDayPx) * 100 : 0,
    volume24h: ctx.dayNtlVlm || '0',
  };
}

export function buildPerpTokenSelectorNativeRow({
  input,
  quote,
  isFavorite,
  presentation,
}: {
  input: IPerpTokenSelectorNativeRowInput;
  quote: IPerpTokenSelectorNativeQuote | undefined;
  isFavorite: boolean;
  presentation: IPerpTokenSelectorNativePresentation;
}): IdentityRow {
  const { theme, labels } = presentation;
  let title: string;
  let imageUri: string | undefined;
  let subtitlePrefix: string | undefined;
  const badges: BadgeModel[] = [];
  if (input.kind === 'spot') {
    const baseName = getSpotTokenDisplayName(input.spotUniverse.baseName);
    title = formatSpotPairDisplayName(
      input.spotUniverse.baseName,
      input.spotUniverse.quoteName,
    );
    imageUri = getHyperliquidTokenImageUrl(baseName);
    badges.push({ key: 'spot', text: labels.spot, tone: 'neutral' });
  } else {
    const parsed = parseDexCoin(input.coin);
    title = parsed.displayName;
    imageUri = getHyperliquidTokenImageUris(input.coin)[0];
    subtitlePrefix = input.subtitle;
    if (input.maxLeverage > 0) {
      badges.push({
        key: 'leverage',
        text: `${input.maxLeverage}x`,
        tone: 'info',
      });
    }
    if (parsed.dexLabel) {
      badges.push({ key: 'dex', text: parsed.dexLabel, tone: 'info' });
    }
  }

  const volume = quote ? toText(quote.volume24h, VOLUME_FORMAT).text : '--';
  let price: ReturnType<typeof toText> = { text: '--' };
  if (quote) {
    price = quote.isPriceFormatted
      ? { text: quote.price }
      : toText(quote.price, PRICE_FORMAT);
  }
  const change = quote
    ? toText(quote.change24hPercent.toString(), CHANGE_FORMAT)
    : { text: '' };

  return {
    key: input.key,
    type: 'identity',
    height: PERP_TOKEN_SELECTOR_NATIVE_ROW_HEIGHT,
    heightRounding: 'nearest',
    testID: `perp-token-selector-row-${
      input.kind === 'spot' ? input.spotUniverse.name : input.coin
    }`,
    leadingAction: {
      kind: 'icon',
      name: isFavorite ? 'StarSolid' : 'StarOutline',
      tintColor: isFavorite
        ? presentation.favoriteActiveColor
        : presentation.favoriteInactiveColor,
      buttonStyle: 'tertiary',
      actionKey: PERP_TOKEN_SELECTOR_FAVORITE_ACTION,
      accessibilityLabel: isFavorite ? labels.unfavorite : labels.favorite,
    },
    leading: {
      kind: 'token',
      image: imageUri
        ? {
            uri: imageUri,
            width: TOKEN_IMAGE_SIZE,
            height: TOKEN_IMAGE_SIZE,
            cachePolicy: 'memory-disk',
            // Without a loading strategy a failed logo stays blank.
            loadingStrategy: 'static',
            retryTimes: 2,
          }
        : undefined,
      ...getNativeListTokenFallback({
        symbol: title,
        size: TOKEN_IMAGE_SIZE,
        theme,
        // A missing or failed logo shows the coin glyph on a disc, as the
        // React `Token` does.
        fallbackIcon: {
          name: 'CryptoCoinOutline',
          tintColor: theme.iconSubdued,
          size: 28,
          backgroundColor: theme.strongBackground,
        },
      }),
      shape: 'circle',
    },
    title,
    badges,
    subtitle: subtitlePrefix ? `${subtitlePrefix} ${volume}` : volume,
    trailing: [
      {
        kind: 'valuePair',
        primary: price.text,
        primaryTextSegments: price.segments,
        primaryFontWeight: 'medium',
        secondary: change.text,
        secondaryTone:
          quote && quote.change24hPercent > 0 ? 'positive' : 'negative',
      },
    ],
    style: ROW_STYLE,
  };
}

export function buildPerpTokenSelectorNativeSnapshot({
  rows,
  generation,
  theme,
  contentPaddingBottom,
}: {
  rows: IdentityRow[];
  generation: number;
  theme: NativeListTheme;
  contentPaddingBottom: number;
}): NativeListSnapshot {
  return {
    schemaVersion: 1,
    generation,
    layout: { kind: 'linear', contentPaddingBottom },
    selection: { mode: 'none', selectedKeys: [] },
    theme,
    rows,
  };
}
