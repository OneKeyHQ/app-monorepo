/** @jest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';

import {
  EMarketBannerType,
  type IMarketBannerItem,
  type IMarketBannerTokenPreview,
} from '@onekeyhq/shared/types/marketV2';

import { MarketBannerItem } from './MarketBannerItem';

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  type IProps = import('react').PropsWithChildren<{
    testID?: string;
    onPress?: () => void;
    role?: string;
    'aria-label'?: string;
    color?: string;
    name?: string;
    fallback?: import('react').ReactNode;
    $gtMd?: { h?: number | string };
  }>;
  const Component = ({
    children,
    testID,
    onPress,
    role,
    'aria-label': accessibilityLabel,
    color,
    fallback,
    $gtMd,
  }: IProps) =>
    React.createElement(
      'div',
      {
        'data-testid': testID,
        'data-color': color,
        onClick: onPress,
        role,
        'aria-label': accessibilityLabel,
        'data-gt-md-height': $gtMd?.h,
      },
      fallback ?? children,
    );
  return {
    s: (value: number) => value,
    Stack: Component,
    XStack: Component,
    YStack: Component,
    SizableText: Component,
    NumberSizeableText: Component,
    Image: ({ fallback }: { fallback?: import('react').ReactNode }) =>
      fallback ?? null,
    Icon: ({ name }: { name?: string }) =>
      React.createElement('span', { 'data-icon-name': name }),
  };
});

jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  LeverageBadge: () => null,
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/components/Token', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Token: ({
      tokenImageUri,
      fallbackIcon,
    }: {
      tokenImageUri?: string;
      fallbackIcon?: string;
    }) =>
      React.createElement('span', {
        'data-token-uri': tokenImageUri,
        'data-token-fallback': fallbackIcon,
      }),
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));

const makeToken = (
  symbol: string,
  change?: string | null,
  price?: string | null,
): IMarketBannerTokenPreview => ({
  symbol,
  name: symbol,
  logo: '',
  price,
  priceChange24hPercent: change,
});

const makeBanner = (
  tokens?: IMarketBannerTokenPreview[],
): IMarketBannerItem => ({
  _id: 'banner',
  title: 'Robinhood Meme',
  rank: 1,
  mode: 4,
  payload: '',
  miniBundlerVersion: '',
  backgroundColor: 'bg/subdued',
  tokenListId: 'theme-list',
  type: EMarketBannerType.Ticker,
  tokens,
});

describe('Market theme banner', () => {
  it('renders index quotes with the Figma labels, order, icons, and unitless prices', () => {
    render(
      <MarketBannerItem
        item={{
          ...makeBanner([
            makeToken('^DJI', '1', '52573.29'),
            makeToken('^GSPC', '0.8', '7656.98'),
            makeToken('^IXIC', '0.9', '26333.04'),
          ]),
          type: EMarketBannerType.StockIndex,
        }}
      />,
    );

    const rows = screen.getAllByTestId('market-banner-token-row');
    expect(rows.map((row) => row.textContent)).toEqual([
      'market.index_sp500__title7656.980.8',
      'market.index_nasdaq__title26333.040.9',
      'market.index_dow30__title52573.291',
    ]);
    expect(
      rows.map((row) =>
        row.querySelector('[data-token-uri]')?.getAttribute('data-token-uri'),
      ),
    ).toEqual([
      'https://uni.onekey-asset.com/static/stock/s-and-p-500.png',
      'https://uni.onekey-asset.com/static/stock/nasdaq-composite.png',
      'https://uni.onekey-asset.com/static/stock/dow-30.png',
    ]);
    expect(screen.queryByText('global.more')).toBeNull();
  });

  it.each([EMarketBannerType.Index, EMarketBannerType.StockIndex])(
    'keeps the %s quote card non-interactive',
    (type) => {
      const onPress = jest.fn();
      render(
        <MarketBannerItem
          item={{
            ...makeBanner([makeToken('^GSPC', '0.8', '7656.98')]),
            type,
          }}
          onPress={onPress}
        />,
      );

      const banner = screen.getByTestId('market-banner-item');
      fireEvent.click(banner);
      expect(onPress).not.toHaveBeenCalled();
      expect(banner.getAttribute('role')).toBeNull();
      expect(
        banner.querySelector('[data-icon-name="ChevronRightSmallOutline"]'),
      ).toBeNull();
    },
  );

  it('sorts the top three without mutating the response or remounting retained rows', () => {
    const tokens = [
      { ...makeToken('SAME', '2'), stockId: 'low' },
      { ...makeToken('SAME', '10'), stockId: 'top' },
      makeToken('LOSS', '-1'),
      makeToken('SECOND', '3'),
    ];
    const { rerender } = render(<MarketBannerItem item={makeBanner(tokens)} />);
    const rows = screen.getAllByTestId('market-banner-token-row');
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.textContent)).toEqual([
      'SAME--10',
      'SECOND--3',
      'SAME--2',
    ]);
    expect(tokens.map((token) => token.symbol)).toEqual([
      'SAME',
      'SAME',
      'LOSS',
      'SECOND',
    ]);
    const refreshed = tokens.map((token) =>
      token.stockId === 'top'
        ? { ...token, priceChange24hPercent: '0' }
        : token,
    );
    rerender(<MarketBannerItem item={makeBanner(refreshed)} />);
    const reordered = screen.getAllByTestId('market-banner-token-row');
    expect(reordered[0]).toBe(rows[1]);
    expect(reordered[1]).toBe(rows[2]);
    expect(reordered[2]).toBe(rows[0]);
  });

  it('keeps missing quotes behind losses and preserves actual zero values', () => {
    render(
      <MarketBannerItem
        item={makeBanner([
          makeToken('MISSING', '--', ''),
          makeToken('LOSS', '-2.5', '0.12655'),
          makeToken('ZERO', '0', '0'),
        ])}
      />,
    );
    const rows = screen.getAllByTestId('market-banner-token-row');
    expect(rows.map((row) => row.textContent)).toEqual([
      'ZERO00',
      'LOSS0.12655-2.5',
      'MISSING----',
    ]);
    expect(
      within(rows[0])
        .getByTestId('market-banner-token-change')
        .getAttribute('data-color'),
    ).toBe('$text');
    expect(
      within(rows[1])
        .getByTestId('market-banner-token-change')
        .getAttribute('data-color'),
    ).toBe('$textCritical');
    expect(
      within(rows[2])
        .getByTestId('market-banner-token-change')
        .getAttribute('data-color'),
    ).toBe('$textSubdued');
  });

  it.each([undefined, null, '', ' ', '--', 'NaN', 'Infinity'])(
    'renders unavailable quotes as -- (%s)',
    (value) => {
      render(
        <MarketBannerItem
          item={makeBanner([makeToken('TOKEN', value, value)])}
        />,
      );
      expect(screen.getByTestId('market-banner-token-price').textContent).toBe(
        '--',
      );
      expect(screen.getByTestId('market-banner-token-change').textContent).toBe(
        '--',
      );
    },
  );

  it('shows the More affordance on pressable theme cards', () => {
    render(<MarketBannerItem item={makeBanner([makeToken('TOKEN', '1')])} />);
    const title = screen.getByTestId('market-banner-title');
    expect(within(title).getByText('global.more')).toBeTruthy();
    expect(
      title.querySelector('[data-icon-name="ChevronRightSmallOutline"]'),
    ).toBeTruthy();
  });

  it.each([EMarketBannerType.Ticker, EMarketBannerType.Perps])(
    'opens the original %s list from anywhere in the card',
    (type) => {
      const onPress = jest.fn();
      const item = { ...makeBanner([makeToken('TOKEN', '1', '2')]), type };
      render(<MarketBannerItem item={item} onPress={onPress} />);
      fireEvent.click(screen.getByTestId('market-banner-token-row'));
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(onPress).toHaveBeenCalledWith(item);
    },
  );

  it('keeps empty themes reachable without inventing token rows', () => {
    const onPress = jest.fn();
    const item = makeBanner([]);
    render(<MarketBannerItem item={item} onPress={onPress} />);
    expect(screen.queryAllByTestId('market-banner-token-row')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: item.title }));
    expect(onPress).toHaveBeenCalledWith(item);
  });

  it('retains the legacy banner for API responses without token previews', () => {
    const item = {
      ...makeBanner(),
      description: { text: '+1%', fontColor: 'text/success' },
    };
    render(<MarketBannerItem item={item} />);
    expect(screen.getByText('+1%')).toBeTruthy();
    expect(screen.queryAllByTestId('market-banner-token-row')).toHaveLength(0);
    expect(
      screen
        .getByTestId('market-banner-item')
        .parentElement?.getAttribute('data-gt-md-height'),
    ).toBe('118');
  });
});

it.each(['指数报价', 'Index Quotes'])(
  'classifies untyped index payloads independently of title: %s',
  (title) => {
    const onPress = jest.fn();
    render(
      <MarketBannerItem
        item={{
          ...makeBanner([makeToken('^GSPC', '1', '100')]),
          title,
          type: undefined,
          indices: [makeToken('^GSPC', '1', '100')],
        }}
        onPress={onPress}
      />,
    );
    fireEvent.click(screen.getByTestId('market-banner-item'));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByText('market.index_sp500__title')).toBeTruthy();
  },
);
it('does not infer index semantics from a translated title alone', () => {
  const onPress = jest.fn();
  render(
    <MarketBannerItem
      item={{ ...makeBanner([]), title: '指数主题', type: undefined }}
      onPress={onPress}
    />,
  );
  fireEvent.click(screen.getByTestId('market-banner-item'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

describe('Market banner row labels', () => {
  const getRowLabels = () =>
    screen
      .getAllByTestId('market-banner-token-row')
      .map((row) => row.textContent);

  it('shows the company name instead of the ticker on stock rows', () => {
    render(
      <MarketBannerItem
        item={makeBanner([
          {
            ...makeToken('AAPL', '1', '200'),
            name: '  Apple Inc.  ',
            stockId: 'apple',
          },
        ])}
      />,
    );
    expect(getRowLabels()).toEqual(['Apple Inc.2001']);
    expect(screen.queryByText('AAPL')).toBeNull();
  });

  it.each([undefined, '', '   '])(
    'falls back to the ticker when a stock name is unusable (%p)',
    (name) => {
      render(
        <MarketBannerItem
          item={makeBanner([
            {
              ...makeToken('TSLA', '1', '300'),
              name: name as string,
              stockId: 'tesla',
            },
          ])}
        />,
      );
      expect(getRowLabels()).toEqual(['TSLA3001']);
    },
  );

  it('keeps the symbol on crypto rows', () => {
    render(
      <MarketBannerItem
        item={makeBanner([
          { ...makeToken('BTC', '1', '90000'), name: 'Bitcoin' },
        ])}
      />,
    );
    expect(getRowLabels()).toEqual(['BTC900001']);
  });

  it('keeps index labels unchanged even when the quote has a stock ID', () => {
    render(
      <MarketBannerItem
        item={{
          ...makeBanner([
            {
              ...makeToken('^GSPC', '0.8', '7656.98'),
              name: 'S&P 500 Index',
              stockId: 'stock-index',
            },
          ]),
          type: EMarketBannerType.StockIndex,
        }}
      />,
    );
    expect(getRowLabels()).toEqual(['market.index_sp500__title7656.980.8']);
  });
});
