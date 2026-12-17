/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';

import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { MobileMarketStockListItem } from './MobileMarketStockListItem';

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    // The price shares this component; the volume is the `marketCap` one.
    NumberSizeableText: ({
      children,
      formatter,
    }: PropsWithChildren<{ formatter?: string }>) => (
      <span
        data-testid={formatter === 'marketCap' ? 'stock-volume' : 'stock-price'}
      >
        {children}
      </span>
    ),
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    XStack: Container,
    YStack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock('../../../components/PerpsBadges', () => ({
  SubtitleText: ({
    subtitle,
    maxWidth,
  }: {
    subtitle: string;
    maxWidth?: number;
  }) => (
    <span data-testid="stock-ticker" data-max-width={maxWidth}>
      {subtitle}
    </span>
  ),
}));

jest.mock('../PriceChangeBadge', () => ({
  PriceChangeBadge: ({ change }: { change: number | string }) => (
    <span data-testid="stock-change">{String(change)}</span>
  ),
}));

const stock: IMarketStockPublicItem = {
  stockId: 'NVDA',
  symbol: 'NVDA',
  name: 'NVIDIA',
  logoUrl: '',
  assetType: 'stock',
  currency: 'USD',
  price: '210.96',
  priceChange24hPercent: '-3.36',
  volume24h: '38000000000',
};

describe('MobileMarketStockListItem', () => {
  it('shows the company name and only the uncapped ticker on a compact row', () => {
    render(<MobileMarketStockListItem item={stock} onPress={jest.fn()} />);

    expect(screen.getByText('NVIDIA')).toBeTruthy();
    expect(screen.getByTestId('stock-ticker').textContent).toBe('NVDA');
    expect(
      screen.getByTestId('stock-ticker').getAttribute('data-max-width'),
    ).toBeNull();
    expect(screen.queryByTestId('stock-volume')).toBeNull();
  });

  it('shows the capped ticker and the volume in two-column mode', () => {
    render(
      <MobileMarketStockListItem
        item={stock}
        onPress={jest.fn()}
        bannerColumnMode="two"
      />,
    );

    expect(screen.getByText('NVIDIA')).toBeTruthy();
    expect(screen.getByTestId('stock-ticker').textContent).toBe('NVDA');
    expect(
      screen.getByTestId('stock-ticker').getAttribute('data-max-width'),
    ).toBe('66');
    expect(screen.getByTestId('stock-volume').textContent).toBe('38000000000');
  });

  it.each([undefined, '0', 'not-a-number'])(
    'leaves the volume out when it is %s',
    (volume24h) => {
      render(
        <MobileMarketStockListItem
          item={{ ...stock, volume24h }}
          onPress={jest.fn()}
          bannerColumnMode="two"
        />,
      );

      expect(screen.getByTestId('stock-ticker').textContent).toBe('NVDA');
      expect(screen.queryByTestId('stock-volume')).toBeNull();
    },
  );

  it('renders a banner fallback row without a company name by its ticker', () => {
    // The banner keeps its raw rows when the batch enrichment fails; those
    // carry no name despite the item type.
    render(
      <MobileMarketStockListItem
        item={
          { ...stock, name: undefined } as unknown as IMarketStockPublicItem
        }
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByText('NVDA')).toBeTruthy();
    expect(screen.queryByTestId('stock-ticker')).toBeNull();
  });

  it('keeps missing wide quote values as plain placeholders', () => {
    render(
      <MobileMarketStockListItem
        item={{ ...stock, price: '', volume24h: undefined }}
        onPress={jest.fn()}
        bannerColumnMode="three"
      />,
    );
    expect(screen.queryByTestId('stock-price')).toBeNull();
    expect(screen.queryByTestId('stock-volume')).toBeNull();
    expect(screen.getAllByText('--')).toHaveLength(2);
  });

  it('keeps the ticker, shows volume once, and places change last in three-column mode', () => {
    const { container } = render(
      <MobileMarketStockListItem
        item={stock}
        onPress={jest.fn()}
        bannerColumnMode="three"
      />,
    );
    expect(screen.getByTestId('stock-ticker').textContent).toBe('NVDA');
    expect(screen.getAllByTestId('stock-volume')).toHaveLength(1);

    const rowColumns = Array.from(
      container.firstElementChild?.children ?? [],
    ).map((child) => child.textContent);
    expect(rowColumns).toEqual([
      'NVIDIANVDA',
      '210.96',
      '38000000000',
      '-3.36',
    ]);
  });
});
