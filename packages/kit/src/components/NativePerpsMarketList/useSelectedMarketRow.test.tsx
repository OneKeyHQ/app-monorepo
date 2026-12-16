/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { renderHook } from '@testing-library/react';

import {
  SelectedMarketRowContext,
  useSelectedMarketRow,
} from './useSelectedMarketRow';

import type { MarketRow } from '@onekeyfe/react-native-native-list';

jest.mock('@onekeyhq/components', () => ({
  useTheme: () => ({ bgActive: { val: 'active' } }),
}));

const rows = [{ key: 'AAPL' }, { key: 'TSLA' }] as MarketRow[];
const getRows = (selectedKey?: string) =>
  renderHook(() => useSelectedMarketRow(rows), {
    wrapper: ({ children }: PropsWithChildren) => (
      <SelectedMarketRowContext.Provider value={selectedKey}>
        {children}
      </SelectedMarketRowContext.Provider>
    ),
  }).result.current;

it('highlights the row that is open beside the list', () => {
  expect(
    getRows('TSLA').map((row) => row.style?.container?.backgroundColor),
  ).toEqual([undefined, 'active']);
});

it.each([undefined, 'a row of another list'])(
  'leaves the rows as they are for %s',
  (selectedKey) => {
    expect(getRows(selectedKey)).toBe(rows);
  },
);
