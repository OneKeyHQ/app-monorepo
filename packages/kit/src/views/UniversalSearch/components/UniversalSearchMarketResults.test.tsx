/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import type { IUniversalSearchV2MarketToken } from '@onekeyhq/shared/types/search';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import { useUniversalSearchSelectorTokens } from './UniversalSearchMarketResults';

jest.mock('@onekeyhq/components', () => ({ YStack: () => null }));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MarketStockSelectorList',
  () => ({ MarketStockSelectorTable: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MarketTokenSelectorSearchResults',
  () => ({ TokenTabList: () => null }),
);

it.each([
  ['0.5', 0.5],
  ['0', 0],
  ['--', NaN],
  ['', NaN],
  [undefined, NaN],
])('reads the price %j as %d', (price, expected) => {
  const items = [
    {
      type: EUniversalSearchType.V2MarketToken,
      payload: { network: 'evm--1', address: '0x1', symbol: 'A', price },
    } as unknown as IUniversalSearchV2MarketToken,
  ];
  const { result } = renderHook(() => useUniversalSearchSelectorTokens(items));
  expect(result.current.tokens[0].price).toBe(expected);
});
