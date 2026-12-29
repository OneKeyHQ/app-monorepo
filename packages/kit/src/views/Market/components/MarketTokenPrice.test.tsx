/** @jest-environment jsdom */
import { Suspense } from 'react';

import { render, renderHook } from '@testing-library/react';

import { useTokenPrice } from './MarketTokenPrice';

describe('useTokenPrice', () => {
  it('isolates prices and timestamps by cache key', () => {
    const { result, rerender } = renderHook(
      (props: { cacheKey: string; price: string; lastUpdated: number }) =>
        useTokenPrice({
          name: 'Apple Inc.',
          symbol: 'AAPL',
          ...props,
        }),
      {
        initialProps: {
          cacheKey: 'stock-AAPL-share',
          price: '100',
          lastUpdated: 200,
        },
      },
    );

    expect(result.current).toBe('100');

    rerender({
      cacheKey: 'stock-AAPL-token',
      price: '101',
      lastUpdated: 100,
    });
    expect(result.current).toBe('101');

    rerender({
      cacheKey: 'stock-AAPL-token',
      price: '102',
      lastUpdated: 90,
    });
    expect(result.current).toBe('101');

    rerender({
      cacheKey: 'stock-AAPL-share',
      price: '100',
      lastUpdated: 200,
    });
    expect(result.current).toBe('100');
  });

  it('does not publish a price from a suspended render', () => {
    const token = {
      name: 'Apple Inc.',
      symbol: 'AAPL',
      cacheKey: 'stock-AAPL-suspended-render',
    };
    const { result } = renderHook(() =>
      useTokenPrice({ ...token, price: '100', lastUpdated: 100 }),
    );
    const pending = new Promise<void>(() => {});

    function PriceUpdate({ suspend }: { suspend: boolean }) {
      useTokenPrice({ ...token, price: '200', lastUpdated: 200 });
      if (suspend) {
        throw pending;
      }
      return null;
    }

    expect(result.current).toBe('100');
    const { rerender } = render(
      <Suspense fallback={null}>
        <PriceUpdate suspend />
      </Suspense>,
    );
    expect(result.current).toBe('100');

    rerender(
      <Suspense fallback={null}>
        <PriceUpdate suspend={false} />
      </Suspense>,
    );
    expect(result.current).toBe('200');
  });
});
