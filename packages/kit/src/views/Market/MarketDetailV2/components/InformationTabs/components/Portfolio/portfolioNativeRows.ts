import BigNumber from 'bignumber.js';

import { fs, s } from '@onekeyhq/components/src/utils/scale';
import { toMarketRowKey } from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketRowKey';
import { getNativeListTokenFallback } from '@onekeyhq/kit/src/components/Token/nativeListTokenFallback';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import { toNativeListText } from '@onekeyhq/kit/src/utils/nativeListText';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { numberFormatAsRenderText } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  UNAVAILABLE_DISPLAY,
  isValidNumberValue,
} from '@onekeyhq/shared/src/utils/tokenValueUtils';
import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

import {
  PORTFOLIO_BALANCE_COLUMN_WIDTH,
  PORTFOLIO_TOKEN_COLUMN_WIDTH,
  PORTFOLIO_TOTAL_PNL_COLUMN_WIDTH,
} from './layout/portfolioColumnConstants';
import { portfolioItemKey } from './portfolioItemKey';

import type { IPortfolioListProps } from './Portfolio';
import type {
  DataColumn,
  DataRow,
  IdentityRow,
  LeadingVisual,
  NativeListTheme,
  TextTone,
  TrailingAccessory,
} from '@onekeyfe/react-native-native-list';

type IRowOptions = Pick<
  IPortfolioListProps,
  'currencyMap' | 'isStock' | 'wide' | 'tokenLogoUrl'
> & {
  currency: string;
  hideValue: boolean;
  theme: NativeListTheme;
  pressable: boolean;
  labels: { balance: string; unrealized: string; total: string };
};

const MASK = '****';
const image = { width: s(32), height: s(32), shape: 'circle' } as const;
const small = {
  fontSize: fs(12),
  lineHeight: fs(16),
  tabularNumbers: true,
} as const;
const medium = {
  fontSize: fs(14),
  lineHeight: fs(20),
  tabularNumbers: true,
} as const;
const large = {
  fontSize: fs(16),
  lineHeight: fs(24),
  fontWeight: 'medium',
  tabularNumbers: true,
} as const;

function tokenVisual(
  item: IMarketAccountPortfolioDisplayItem,
  { theme, tokenLogoUrl }: IRowOptions,
): LeadingVisual {
  const uri = item.tokenLogoUrl ?? tokenLogoUrl;
  const network =
    item.networkId &&
    (item.networkLogoUrl ||
      networkUtils.getLocalNetworkInfo(item.networkId)?.logoURI);
  return {
    kind: 'token',
    image: uri
      ? {
          uri,
          width: image.width,
          height: image.height,
          loadingStrategy: 'skeleton',
        }
      : undefined,
    networkImage: network
      ? { uri: network, width: s(16), height: s(16) }
      : undefined,
    ...getNativeListTokenFallback({
      symbol: item.symbol,
      size: image.width,
      theme,
      fallbackIcon: {
        name: 'CryptoCoinOutline',
        size: s(24),
        tintColor: theme.iconSubdued,
      },
    }),
  };
}

function compactFormatter(value: string) {
  return new BigNumber(value).gte(1000) ? 'marketCap' : 'price';
}

function formatAmount(
  value: string,
  formatter: 'compact' | 'balance' | 'value' | 'priceChange',
  currency?: string,
): ReturnType<typeof toNativeListText> {
  if (!isValidNumberValue(value)) return { text: UNAVAILABLE_DISPLAY };
  return toNativeListText(
    numberFormatAsRenderText(value, {
      formatter: formatter === 'compact' ? compactFormatter(value) : formatter,
      formatterOptions: {
        currency,
        showPlusMinusSigns: formatter === 'priceChange',
      },
    }),
    true,
  );
}

function fiat(
  value: string,
  sourceCurrency: string,
  options: IRowOptions,
  prefix = '',
): ReturnType<typeof toNativeListText> {
  if (options.hideValue) return { text: MASK };
  if (!isValidNumberValue(value)) return { text: UNAVAILABLE_DISPLAY };
  const { currencyMap, currency } = options;
  const converted = convertFiat({
    value,
    sourceCurrency,
    targetCurrency: currency,
    currencyMap,
  });
  const unit = currencyMap[currency]?.unit ?? currencyMap[sourceCurrency]?.unit;
  return formatAmount(
    converted,
    options.isStock ? 'value' : 'compact',
    prefix + (unit ?? ''),
  );
}

function pnlTone(value: BigNumber): TextTone {
  if (value.gt(0)) return 'positive';
  if (value.lt(0)) return 'negative';
  return 'secondary';
}

function pnlColumn(
  key: string,
  usd: string | undefined,
  percent: string | undefined,
  options: IRowOptions,
): DataColumn {
  const column = { key, alignment: 'end', tone: 'secondary' } as const;
  if (options.hideValue) return { ...column, text: MASK, secondaryText: MASK };
  if (!isValidNumberValue(usd)) {
    return {
      ...column,
      text: UNAVAILABLE_DISPLAY,
      secondaryText: UNAVAILABLE_DISPLAY,
    };
  }
  const value = new BigNumber(usd);
  const tone = pnlTone(value);
  let prefix = '';
  if (value.gt(0)) prefix = '+';
  if (value.lt(0)) prefix = '-';
  return {
    ...column,
    ...fiat(value.abs().toFixed(), USD_CURRENCY_ID, options, prefix),
    secondaryText: isValidNumberValue(percent)
      ? `${percent}%`
      : UNAVAILABLE_DISPLAY,
    tone,
    secondaryTone: tone,
  };
}

function buildPortfolioRow(
  item: IMarketAccountPortfolioDisplayItem,
  options: IRowOptions,
  key: string,
): DataRow | IdentityRow {
  const { hideValue, isStock, wide, labels } = options;
  const row = {
    key,
    heightRounding: 'nearest',
    separator: false,
    pressDisabled: !options.pressable,
  } as const;
  const value = fiat(
    item.totalPrice,
    item.currency ?? USD_CURRENCY_ID,
    options,
  );
  const amount: ReturnType<typeof toNativeListText> = hideValue
    ? { text: MASK }
    : formatAmount(item.amount, isStock ? 'balance' : 'compact');
  const pnl = item.pnl?.isPnlSupported ? item.pnl : undefined;

  if (isStock) {
    const change = new BigNumber(pnl?.unrealizedPnlUsd ?? NaN);
    let secondary: string | undefined;
    if (hideValue) secondary = MASK;
    else if (
      change.isFinite() &&
      pnl &&
      isValidNumberValue(pnl.unrealizedPnlPercent)
    ) {
      secondary = formatAmount(pnl.unrealizedPnlPercent, 'priceChange').text;
    }
    // Separate value slots keep the return in the smaller secondary type.
    const trailing: TrailingAccessory[] = [{ kind: 'value', ...value }];
    if (secondary) {
      trailing.push({ kind: 'value', text: secondary, secondary: true });
    }
    const tone = hideValue ? 'secondary' : pnlTone(change);
    return {
      ...row,
      type: 'identity',
      height: fs(24) + s(2) + fs(20) + 2 * s(8),
      leading: tokenVisual(item, options),
      title: item.symbol,
      subtitle: amount.text,
      subtitleSegments: amount.textSegments ? [amount] : undefined,
      trailing,
      accessibilityLabel: [item.symbol, amount.text, value.text, secondary]
        .filter(Boolean)
        .join(', '),
      style: {
        image,
        horizontalPadding: s(20),
        verticalPadding: s(4),
        leadingGap: s(12),
        lineGap: s(2),
        trailingDirection: 'vertical',
        trailingGap: 0,
        title: large,
        subtitle: { ...medium, lines: 1, truncate: 'tail' },
        value: { ...large, lines: 1, truncate: 'tail' },
        valueSecondary: {
          ...small,
          fontWeight: 'regular',
          color:
            tone === 'positive' || tone === 'negative'
              ? options.theme[tone]
              : options.theme.secondaryText,
        },
      },
    };
  }

  const balance: DataColumn = {
    key: 'balance',
    ...value,
    secondaryText: amount.text,
    secondaryTextSegments: amount.textSegments,
    alignment: wide ? 'end' : 'start',
  };
  const unrealized = pnlColumn(
    'unrealized',
    pnl?.unrealizedPnlUsd,
    pnl?.unrealizedPnlPercent,
    options,
  );
  const total = pnlColumn(
    'total',
    pnl?.totalPnlUsd,
    pnl?.totalPnlPercent,
    options,
  );
  const token = { key: 'token', text: item.symbol };
  const leading = wide ? tokenVisual(item, options) : undefined;
  const columns = [balance, unrealized, total];
  return {
    ...row,
    type: 'dataRow',
    height: (wide ? fs(20) + s(2) : fs(16)) + fs(16) + 2 * s(10),
    // Legacy rows read the top-level leading and columns. Bounded tables use
    // only tableColumns, including the icon in the fixed token cell.
    leading,
    columns: wide ? [token, ...columns] : columns,
    tableColumns: wide
      ? [
          {
            ...token,
            leading,
            width: PORTFOLIO_TOKEN_COLUMN_WIDTH,
          },
          ...columns,
        ]
      : [
          { ...balance, width: PORTFOLIO_BALANCE_COLUMN_WIDTH },
          unrealized,
          { ...total, width: PORTFOLIO_TOTAL_PNL_COLUMN_WIDTH },
        ],
    accessibilityLabel: [
      item.symbol,
      labels.balance,
      value.text,
      amount.text,
      labels.unrealized,
      unrealized.text,
      unrealized.secondaryText,
      labels.total,
      total.text,
      total.secondaryText,
    ].join(', '),
    style: {
      image,
      horizontalPadding: s(20),
      verticalPadding: 0,
      leadingGap: s(10),
      columnGap: wide ? s(24) : 0,
      lineGap: wide ? s(2) : 0,
      columns: {
        ...(wide ? medium : small),
        fontWeight: 'medium',
        lines: 2,
        truncate: 'tail',
      },
      columnSecondary: { ...small, fontWeight: 'regular' },
    },
  };
}

export function buildPortfolioRows(
  items: IMarketAccountPortfolioDisplayItem[],
  options: IRowOptions,
) {
  // NativeList rejects an entire snapshot when two records have the same key.
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const id = portfolioItemKey(item);
    const count = occurrences.get(id) ?? 0;
    occurrences.set(id, count + 1);
    return buildPortfolioRow(item, options, toMarketRowKey(`${id}:${count}`));
  });
}
