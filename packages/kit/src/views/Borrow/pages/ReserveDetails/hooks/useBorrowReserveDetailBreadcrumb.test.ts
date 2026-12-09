/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useBorrowReserveDetailBreadcrumb } from './useBorrowReserveDetailBreadcrumb';

const mockNavigation = { id: 'navigation' };
const mockPopToEarnHome = jest.fn<Promise<void>, unknown[]>(async () => {});

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/views/Earn/earnUtils', () => ({
  EarnNavigation: {
    popToEarnHome: (...args: unknown[]) => mockPopToEarnHome(...args),
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => `t:${id}` }),
}));

beforeEach(() => {
  mockPopToEarnHome.mockClear();
});

it('reads DeFi › token › market, the market going to the Loans tab', () => {
  const { result } = renderHook(() =>
    useBorrowReserveDetailBreadcrumb({
      symbol: 'USDC',
      provider: 'aave',
      marketLabel: 'Aave Core',
    }),
  );
  const { items } = result.current.breadcrumbProps;
  expect(items.map((item) => item.label)).toEqual([
    `t:${ETranslations.global_earn}`,
    'USDC',
    'Aave Core',
  ]);
  items[0].onClick?.();
  expect(mockPopToEarnHome).toHaveBeenLastCalledWith(mockNavigation);
  items[1].onClick?.();
  expect(mockPopToEarnHome).toHaveBeenLastCalledWith(mockNavigation, {
    openSymbol: 'USDC',
  });
  // Its own page is retired: the Loans tab, where loans start
  items[2].onClick?.();
  expect(mockPopToEarnHome).toHaveBeenLastCalledWith(mockNavigation, {
    mode: 'borrow',
  });
  expect(mockPopToEarnHome).toHaveBeenCalledTimes(3);
});

it('names the market by its provider until the market list is in', () => {
  const { result } = renderHook(() =>
    useBorrowReserveDetailBreadcrumb({ symbol: 'USDC', provider: 'aave' }),
  );
  expect(result.current.breadcrumbProps.items[2].label).toBeTruthy();
  expect(result.current.breadcrumbProps.items[2].label).not.toBe('USDC');
});
