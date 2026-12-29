/** @jest-environment jsdom */

import { isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { renderHook } from '@testing-library/react';

import { EWatchlistFrom } from '@onekeyhq/shared/src/logger/scopes/dex';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import {
  MARKET_LIST_STAR_SLOT_TO_LOGO_GAP,
  MARKET_LIST_STAR_SLOT_WIDTH,
} from '../../../marketDesktopLayoutConstants';

import { useMarketStockColumns } from './useMarketStockColumns';

// Mirrors the en_US values of the keys this suite asserts on; every other key
// falls through as its own id.
const MOCK_MESSAGES: Record<string, string> = {
  'global.price': 'Price',
  'market.stock_price_underlying_tooltip':
    'This is the price of the underlying security this token tracks, not the on-chain token price. While the market is closed, it shows the last close.',
};

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => MOCK_MESSAGES[id] ?? id,
  }),
}));

// The shared components mock is empty; the market badge reads `Badge.Text`
// while the cell element is built, so it needs a real static member.
jest.mock('@onekeyhq/components', () => {
  function Badge() {
    return null;
  }
  Badge.Text = function BadgeText() {
    return null;
  };
  return {
    ...jest.requireActual<Record<string, unknown>>('@onekeyhq/components'),
    Badge,
  };
});

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock(
  '@onekeyhq/kit/src/views/Market/components/MarketListingStar',
  () => ({
    MarketListingStar: () => null,
  }),
);

jest.mock('./StockSparkline', () => ({
  StockSparkline: () => null,
}));

jest.mock('./MarketStockStar', () => ({
  MarketStockStar: ({ from }: { from: string }) => (
    <span data-testid="stock-favorite" data-from={from} />
  ),
}));

const mockStock: IMarketStockPublicItem = {
  stockId: 'AAPL',
  symbol: 'AAPL',
  name: 'Apple',
  logoUrl: 'https://example.com/aapl.png',
  assetType: 'stock',
  price: '310.34',
  priceChange24hPercent: '0.32',
  marketCap: '4560000000000',
  volume24h: '10670000000',
  peRatio: '31.46',
  currency: 'USD',
  sparkline: [309, 310],
};

// Flattens the visible strings of a rendered cell, including the hover line's
// `resting` and `revealed` slots, in document order.
function collectText(node: ReactNode): string[] {
  if (typeof node === 'string' || typeof node === 'number') {
    return [String(node)];
  }
  if (Array.isArray(node)) {
    return node.flatMap((child: ReactNode) => collectText(child));
  }
  if (isValidElement(node)) {
    const { children, resting, revealed } = node.props as {
      children?: ReactNode;
      resting?: ReactNode;
      revealed?: ReactNode;
    };
    return [resting, revealed, children].flatMap((child) => collectText(child));
  }
  return [];
}

// The first element in a rendered cell whose direct child is `text`.
function findElementByText(
  node: ReactNode,
  text: string,
): ReactElement<Record<string, unknown>> | undefined {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) {
      const found = findElementByText(child, text);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) {
    return undefined;
  }
  const props = node.props as {
    children?: ReactNode;
    resting?: ReactNode;
    revealed?: ReactNode;
  };
  if (props.children === text) {
    return node as ReactElement<Record<string, unknown>>;
  }
  return (
    findElementByText(props.resting, text) ??
    findElementByText(props.revealed, text) ??
    findElementByText(props.children, text)
  );
}

function renderCompanyText(
  columns: ReturnType<typeof useMarketStockColumns>,
  stock: IMarketStockPublicItem,
) {
  return collectText(columns[0]?.render?.(undefined, stock, 0) as ReactNode);
}

describe('useMarketStockColumns', () => {
  it.each([EWatchlistFrom.Homepage, EWatchlistFrom.Search])(
    'passes the %s source to the interactive stock favorite',
    (from) => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ showWatchlist: true, watchlistFrom: from }),
      );
      const cell = result.current[0].render?.(
        undefined,
        mockStock,
        0,
      ) as ReactElement<{
        children: ReactElement<{
          children: ReactElement<{
            from: EWatchlistFrom;
            stock: IMarketStockPublicItem;
          }>;
        }>[];
      }>;
      expect(cell.props.children[0].props.children.props).toMatchObject({
        from,
        stock: mockStock,
      });
    },
  );

  it('uses the stock selector layout and Perps tooltip pattern', () => {
    const { result } = renderHook(() =>
      useMarketStockColumns({
        compact: true,
        showSparkline: false,
      }),
    );

    const columns = result.current;
    expect(columns).toHaveLength(5);
    expect(columns[0]?.columnWidth).toBe(256);
    expect(columns.slice(1).map((column) => column.columnWidth)).toEqual([
      '25%',
      '25%',
      '25%',
      '25%',
    ]);
    const companyValue = columns[0]?.render?.(
      undefined,
      mockStock,
      0,
    ) as ReactElement<{ overflow?: string; width?: string }>;
    expect(companyValue.props).toMatchObject({
      overflow: 'hidden',
      width: '100%',
    });

    columns.slice(1).forEach((column) => {
      const value = column.render?.(undefined, mockStock, 0) as ReactElement<{
        size?: string;
      }>;
      expect(value.props.size).toBe('$bodyMdMedium');
    });

    // The header sorts, so the tooltip belongs to the table's own header
    // rather than to a trigger nested in the title.
    expect(columns[1]?.title).toBe('Price');
    expect(columns[1]?.titleTooltip).toBe(
      MOCK_MESSAGES['market.stock_price_underlying_tooltip'],
    );
  });

  it('keeps the full Stocks table presentation unchanged by default', () => {
    const { result } = renderHook(() =>
      useMarketStockColumns({ showSparkline: false }),
    );
    const priceColumn = result.current[1];
    const priceValue = priceColumn?.render?.(
      undefined,
      mockStock,
      0,
    ) as ReactElement<{ size?: string }>;

    expect(priceColumn?.title).toBe('Price');
    expect(priceColumn?.titleTooltip).toBe(
      MOCK_MESSAGES['market.stock_price_underlying_tooltip'],
    );
    expect(priceColumn?.titleProps).toBeUndefined();
    expect(priceValue.props.size).toBe('$bodyLgMedium');
  });

  describe('market tags', () => {
    const hkStock: IMarketStockPublicItem = {
      ...mockStock,
      stockId: 'XIAO',
      symbol: 'XIAO',
      name: 'Xiaomi',
      tags: ['HK'],
    };

    it('puts the market badge before the ticker when enabled', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ showMarketTags: true }),
      );

      expect(renderCompanyText(result.current, hkStock)).toEqual([
        'Xiaomi',
        'HK',
        'XIAO',
      ]);
    });

    it('shows the badge in the compact stock selector layout', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({
          compact: true,
          showSparkline: false,
          showMarketTags: true,
        }),
      );

      expect(renderCompanyText(result.current, hkStock)).toEqual([
        'Xiaomi',
        'HK',
        'XIAO',
      ]);
    });

    it('centers the compact ticker on the badge row', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ compact: true, showMarketTags: true }),
      );
      const cell = result.current[0]?.render?.(undefined, hkStock, 0);
      const row = findElementByText(cell as ReactNode, 'XIAO');

      // The compact ticker is 12/16 inside a 20px row; a fixed row height on
      // the text would keep it from centering beside the 16px badge.
      expect(row?.props.height).toBeUndefined();
      expect(row?.props.size).toBe('$bodySm');
    });

    it('keeps the untagged ticker on its fixed line height', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ compact: true, showMarketTags: true }),
      );
      const cell = result.current[0]?.render?.(
        undefined,
        { ...hkStock, tags: undefined },
        0,
      );

      expect(findElementByText(cell as ReactNode, 'XIAO')?.props.height).toBe(
        16,
      );
    });

    it('keeps the badge on the resting line so it slides away on hover', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ showMarketTags: true }),
      );

      expect(
        renderCompanyText(result.current, {
          ...hkStock,
          variants: [{ tokenId: 'xiao-token', issuer: 'xstock' }],
        }),
      ).toEqual(['Xiaomi', 'HK', 'XIAO', 'market.number_tokens']);
    });

    it('hides the badge on surfaces that do not opt in', () => {
      const { result } = renderHook(() => useMarketStockColumns());

      expect(renderCompanyText(result.current, hkStock)).toEqual([
        'Xiaomi',
        'XIAO',
      ]);
    });

    it('shows only the name and ticker when the feed sends no tags', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ showMarketTags: true }),
      );

      expect(
        renderCompanyText(result.current, { ...hkStock, tags: [] }),
      ).toEqual(['Xiaomi', 'XIAO']);
    });

    it('renders a banner fallback row without a company name by its ticker', () => {
      const { result } = renderHook(() =>
        useMarketStockColumns({ showMarketTags: true }),
      );
      // The banner keeps its raw rows when the batch enrichment fails; those
      // carry no name despite the item type.
      const nameless = {
        ...hkStock,
        name: undefined,
      } as unknown as IMarketStockPublicItem;

      // Title, badge, then the empty ticker line.
      expect(renderCompanyText(result.current, nameless)).toEqual([
        'XIAO',
        'HK',
        '',
      ]);
    });
  });

  it('aligns the company column skeleton star-to-logo spacing with live rows', () => {
    const { result: fullResult } = renderHook(() => useMarketStockColumns());
    const fullSkeleton = fullResult.current[0]?.renderSkeleton?.();
    expect(isValidElement(fullSkeleton)).toBe(true);
    if (
      !isValidElement<{ gap?: unknown; children?: ReactNode[] }>(fullSkeleton)
    ) {
      return;
    }
    expect(fullSkeleton.props.gap).toBe(MARKET_LIST_STAR_SLOT_TO_LOGO_GAP);
    const [starSkeleton, logoGroup] = fullSkeleton.props.children ?? [];
    expect(isValidElement(starSkeleton)).toBe(true);
    if (isValidElement<{ width?: unknown }>(starSkeleton)) {
      expect(starSkeleton.props.width).toBe(MARKET_LIST_STAR_SLOT_WIDTH);
    }
    expect(isValidElement(logoGroup)).toBe(true);
    if (isValidElement<{ gap?: unknown }>(logoGroup)) {
      expect(logoGroup.props.gap).toBe(14);
    }

    const { result: compactResult } = renderHook(() =>
      useMarketStockColumns({ compact: true }),
    );
    const compactSkeleton = compactResult.current[0]?.renderSkeleton?.();
    expect(isValidElement(compactSkeleton)).toBe(true);
    if (
      !isValidElement<{ gap?: unknown; children?: ReactNode[] }>(
        compactSkeleton,
      )
    ) {
      return;
    }
    expect(compactSkeleton.props.gap).toBe(MARKET_LIST_STAR_SLOT_TO_LOGO_GAP);
    const [, compactLogoGroup] = compactSkeleton.props.children ?? [];
    expect(isValidElement(compactLogoGroup)).toBe(true);
    if (isValidElement<{ gap?: unknown }>(compactLogoGroup)) {
      expect(compactLogoGroup.props.gap).toBe('$3');
    }
  });
});
