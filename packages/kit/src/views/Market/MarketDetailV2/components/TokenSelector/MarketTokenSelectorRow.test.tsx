/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { MarketTokenSelectorRow } from './MarketTokenSelectorRow';

import type { IMarketToken } from '../../../MarketHomeV2/components/MarketTokenList/MarketTokenData';

jest.mock('@onekeyhq/components', () => {
  function StackComponent({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) {
    return <div data-testid={testID}>{children}</div>;
  }

  return {
    Badge: Object.assign(StackComponent, { Text: StackComponent }),
    Button: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Icon: ({
      name,
      accessibilityLabel,
    }: {
      name?: string;
      accessibilityLabel?: string;
    }) => <span data-icon-name={name} aria-label={accessibilityLabel} />,
    IconButton: () => <button aria-label="favorite" type="button" />,
    NATIVE_HIT_SLOP: {},
    NumberSizeableText: ({ children }: { children?: ReactNode }) => (
      <span data-testid="number-value">{children}</span>
    ),
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Stack: StackComponent,
    XStack: StackComponent,
    YStack: StackComponent,
    useClipboard: () => ({ copyText: jest.fn() }),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));

jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/hooks/useMarketTokenColumns/tokenAgeLabel',
  () => ({ getTokenAgeLabel: () => undefined }),
);

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock('@onekeyhq/kit/src/hooks/useNetworkLogoUri', () => ({
  useNetworkLogoUri: () => undefined,
}));

jest.mock('@onekeyhq/kit/src/views/Market/testIDs', () => ({
  MarketTestIDs: {
    tokenSelectorRowStarBtn: 'token-selector-star',
    tokenRow: (symbol: string) => `token-row-${symbol}`,
    tokenRowTradeBtn: () => 'trade-btn',
  },
}));

jest.mock('@onekeyhq/shared/src/logger/scopes/dex', () => ({
  EWatchlistFrom: { Search: 'Search' },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { shortenAddress: () => '' },
}));

jest.mock('@onekeyhq/shared/src/utils/tokenUtils', () => ({
  getTokenPriceChangeStyle: () => ({
    changeColor: '$text',
    showPlusMinusSigns: false,
  }),
}));

jest.mock('../../../components/CommunityRecognizedBadge', () => ({
  CommunityRecognizedBadge: () => null,
}));

jest.mock('../../../components/MarketListingStar', () => ({
  MarketListingStar: ({
    kind,
    listingId,
    from,
  }: {
    kind: string;
    listingId: string;
    from: string;
  }) => (
    <button
      type="button"
      aria-label="asset favorite"
      data-testid="listing-star"
      data-kind={kind}
      data-listing-id={listingId}
      data-from={from}
    />
  ),
}));

jest.mock('../../../components/MarketStarV2', () => ({
  usePerpsStarV2Checked: () => ({ checked: false, onPress: jest.fn() }),
  useStarV2Checked: () => ({ checked: false, onPress: jest.fn() }),
}));

jest.mock('../../../components/PerpsBadges', () => ({
  LeverageBadge: ({ leverage }: { leverage: number }) => (
    <span>{`${leverage}x`}</span>
  ),
  PerpDexBadge: ({ dexLabel }: { dexLabel?: string }) =>
    dexLabel ? <span>{dexLabel}</span> : null,
  StockSourceLogo: () => null,
}));

jest.mock('../../utils/marketDetailImagePreload', () => ({
  prewarmMarketTokenImages: jest.fn(),
}));

const baseItem: IMarketToken = {
  id: 'btc',
  name: 'Bitcoin',
  symbol: 'BTC',
  address: '',
  decimals: 8,
  price: 100,
  change24h: 0,
  marketCap: 1000,
  liquidity: 100,
  transactions: 10,
  uniqueTraders: 5,
  holders: 20,
  turnover: 500,
  tokenImageUri: '',
  networkLogoUri: '',
  networkId: 'coingecko',
};

const columns = {
  metrics: ['change'] as const,
  flex: {},
};

describe('MarketTokenSelectorRow', () => {
  it.each([
    ['shows', [{ tokenId: 'bstock', issuer: 'bstock' }], 'stock-1'],
    ['hides', [{ tokenId: 'ondo', issuer: 'Ondo' }], 'stock-1'],
    ['hides', [{ tokenId: 'bstock', issuer: 'bstock' }], undefined],
  ] as const)(
    '%s the 24/7 icon for a favorited stock listing (case %#)',
    (expected, stockVariants, stockId) => {
      render(
        <MarketTokenSelectorRow
          item={{
            ...baseItem,
            symbol: 'AAPL',
            networkId: '',
            stockId,
            assetId: stockId ? undefined : 'apple',
            stockVariants: [...stockVariants],
          }}
          columns={{ ...columns, metrics: [...columns.metrics] }}
          onPress={jest.fn()}
        />,
      );
      const icon = screen.queryByLabelText('24/7');
      if (expected === 'shows') {
        expect(icon?.getAttribute('data-icon-name')).toBe('Clock247Outline');
      } else {
        expect(icon).toBeNull();
      }
    },
  );

  it.each([
    ['a token with liquidity', 100, true, true],
    ['a token without liquidity', 0, true, false],
    ['a list that does not ask for it', 100, undefined, false],
  ] as const)(
    'offers trading in the row for %s',
    (_name, liquidity, showTradeButton, shown) => {
      const onPress = jest.fn();
      const item = { ...baseItem, liquidity };
      render(
        <MarketTokenSelectorRow
          item={item}
          columns={{ ...columns, metrics: [...columns.metrics] }}
          onPress={onPress}
          showTradeButton={showTradeButton}
        />,
      );
      const button = screen.queryByTestId('trade-btn');
      expect(Boolean(button)).toBe(shown);
      if (button) {
        fireEvent.click(button);
        expect(onPress).toHaveBeenCalledWith(item);
      }
    },
  );

  it('uses the asset identity instead of an empty token address for Top Coins', () => {
    render(
      <MarketTokenSelectorRow
        item={{
          ...baseItem,
          marketAssetId: 'bitcoin',
          chainId: '',
          networkId: '',
        }}
        columns={{ ...columns, metrics: [...columns.metrics] }}
        onPress={jest.fn()}
      />,
    );
    const star = screen.getByTestId('listing-star');
    expect(star.getAttribute('data-kind')).toBe('asset');
    expect(star.getAttribute('data-listing-id')).toBe('bitcoin');
    expect(star.getAttribute('data-from')).toBe('Search');
    expect(screen.queryByRole('button', { name: 'favorite' })).toBeNull();
  });
  it('renders missing change data as unavailable', () => {
    render(
      <MarketTokenSelectorRow
        item={baseItem}
        columns={{ ...columns, metrics: [...columns.metrics] }}
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByText('--')).toBeTruthy();
    expect(screen.queryByTestId('number-value')).toBeNull();
  });

  it('keeps a real zero change as numeric data', () => {
    render(
      <MarketTokenSelectorRow
        item={{ ...baseItem, priceChangeRaw: '0' }}
        columns={{ ...columns, metrics: [...columns.metrics] }}
        onPress={jest.fn()}
      />,
    );

    expect(screen.queryByText('--')).toBeNull();
    expect(screen.getByTestId('number-value').textContent).toBe('0');
  });

  it('renders an unresolved price as unavailable instead of NaN', () => {
    render(
      <MarketTokenSelectorRow
        item={{ ...baseItem, price: Number.NaN }}
        columns={{ ...columns, metrics: ['price'] }}
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByText('--')).toBeTruthy();
    expect(screen.queryByTestId('number-value')).toBeNull();
  });

  it('keeps a real price as numeric data', () => {
    render(
      <MarketTokenSelectorRow
        item={baseItem}
        columns={{ ...columns, metrics: ['price'] }}
        onPress={jest.fn()}
      />,
    );

    expect(screen.queryByText('--')).toBeNull();
    expect(screen.getByTestId('number-value').textContent).toBe('100');
  });
});
