import BigNumber from 'bignumber.js';

import { fs, s } from '@onekeyhq/components/src/utils/scale';
import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import { toNativeListText } from '@onekeyhq/kit/src/utils/nativeListText';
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
  getPerpPriceChangePercent,
  getSpotTokenDisplayName,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { PerpTestIDs } from '../../testIDs';

import type {
  BadgeModel,
  IdentityRow,
  NativeListSnapshot,
  NativeListTheme,
} from '@onekeyfe/react-native-native-list';

export const PERP_TOKEN_SELECTOR_NATIVE_ROW_HEIGHT = s(60);
export const PERP_TOKEN_SELECTOR_FAVORITE_ACTION = 'favorite';

const TOKEN_IMAGE_SIZE = s(40);
const FALLBACK_ICON_SIZE = s(28);
const ALIAS_WIDTH_EM = s(120) / fs(12);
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
  horizontalPadding: s(20),
  verticalPadding: s(10),
  leadingGap: s(10),
  lineGap: s(4),
  titleBadgeGap: s(6),
  trailingGap: s(10),
  leadingActionSize: s(20),
  image: {
    width: TOKEN_IMAGE_SIZE,
    height: TOKEN_IMAGE_SIZE,
    shape: 'circle',
    cornerRadius: TOKEN_IMAGE_SIZE / 2,
  },
  title: { fontSize: fs(14), lineHeight: fs(20), fontWeight: 'medium' },
  subtitle: { fontSize: fs(12), lineHeight: fs(16), fontWeight: 'regular' },
  badge: { fontSize: fs(10), lineHeight: fs(16), fontWeight: 'regular' },
  value: { fontSize: fs(14), lineHeight: fs(20), fontWeight: 'medium' },
  valueSecondary: {
    fontSize: fs(12),
    lineHeight: fs(16),
    fontWeight: 'regular',
  },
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
      spotUniverse: Pick<
        ISpotUniverse,
        'name' | 'baseName' | 'quoteName' | 'baseSzDecimals'
      >;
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

function toText(value: string, format: INumberFormatProps) {
  return toNativeListText(numberFormatAsRenderText(value, format));
}

export type IPerpTokenSelectorQuoteSource =
  | { markPx?: string; prevDayPx?: string; dayNtlVlm?: string }
  | undefined;

export function getPerpTokenSelectorNativeQuote(
  source: IPerpTokenSelectorQuoteSource,
): IPerpTokenSelectorNativeQuote | undefined {
  if (!source?.markPx) return undefined;
  const previousPrice = new BigNumber(source.prevDayPx || '0');
  return {
    price: source.markPx,
    change24hPercent: previousPrice.gt(0)
      ? getPerpPriceChangePercent(
          new BigNumber(source.markPx).minus(previousPrice),
          previousPrice,
        )
      : 0,
    volume24h: source.dayNtlVlm || '0',
  };
}

function isSameRowInput(
  previous: IPerpTokenSelectorNativeRowInput,
  next: IPerpTokenSelectorNativeRowInput,
) {
  if (previous.kind === 'spot' && next.kind === 'spot') {
    const a = previous.spotUniverse;
    const b = next.spotUniverse;
    return (
      a.name === b.name &&
      a.baseName === b.baseName &&
      a.quoteName === b.quoteName &&
      a.baseSzDecimals === b.baseSzDecimals
    );
  }
  return (
    previous.kind === 'perp' &&
    next.kind === 'perp' &&
    previous.coin === next.coin &&
    previous.maxLeverage === next.maxLeverage &&
    previous.subtitle === next.subtitle
  );
}

export function createPerpTokenSelectorRowCache(
  presentation: IPerpTokenSelectorNativePresentation,
) {
  const cache = new Map<
    string,
    {
      input: IPerpTokenSelectorNativeRowInput;
      source: IPerpTokenSelectorQuoteSource;
      isFavorite: boolean;
      row: IdentityRow;
    }
  >();
  return (
    input: IPerpTokenSelectorNativeRowInput,
    source: IPerpTokenSelectorQuoteSource,
    isFavorite: boolean,
  ) => {
    const cached = cache.get(input.key);
    if (
      cached?.isFavorite === isFavorite &&
      isSameRowInput(cached.input, input) &&
      cached.source?.markPx === source?.markPx &&
      cached.source?.prevDayPx === source?.prevDayPx &&
      cached.source?.dayNtlVlm === source?.dayNtlVlm
    ) {
      return cached.row;
    }
    const row = buildPerpTokenSelectorNativeRow({
      input,
      quote:
        input.kind === 'spot'
          ? getSpotTokenSelectorNativeQuote(input.spotUniverse, source)
          : getPerpTokenSelectorNativeQuote(source),
      isFavorite,
      presentation,
    });
    cache.set(input.key, { input, source, isFavorite, row });
    return row;
  };
}

export function getSpotTokenSelectorNativeQuote(
  spotUniverse: Pick<ISpotUniverse, 'baseSzDecimals'>,
  ctx: IPerpTokenSelectorQuoteSource,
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

// Identity subtitle segments have independent native labels but no maxWidth.
// Approximate the React alias's 120dp cap in ems, reserving a final ellipsis
// for long names. Count wide glyphs as a full em and never split a surrogate.
function boundTokenAlias(alias: string) {
  let width = 0;
  let end = 0;
  for (const char of alias) {
    width += /^[a-zA-Z0-9 .-]$/.test(char) && !/[MWmw]/.test(char) ? 0.65 : 1;
    if (width > ALIAS_WIDTH_EM) return `${alias.slice(0, end)}…`;
    if (width <= ALIAS_WIDTH_EM - 1) end += char.length;
  }
  return alias;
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
    testID: PerpTestIDs.TokenSelectorRow(
      input.kind === 'spot'
        ? getSpotTokenDisplayName(input.spotUniverse.baseName)
        : input.coin,
    ),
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
          size: FALLBACK_ICON_SIZE,
          backgroundColor: theme.strongBackground,
        },
      }),
      shape: 'circle',
    },
    title,
    badges,
    subtitle: subtitlePrefix ? `${subtitlePrefix} ${volume}` : volume,
    subtitleSegments: subtitlePrefix
      ? [{ text: boundTokenAlias(subtitlePrefix) }, { text: ` ${volume}` }]
      : undefined,
    trailing: [
      {
        kind: 'valuePair',
        primary: price.text,
        primaryTextSegments: price.textSegments,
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
