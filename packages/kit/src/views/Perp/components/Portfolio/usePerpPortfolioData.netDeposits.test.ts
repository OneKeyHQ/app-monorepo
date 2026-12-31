import { act, renderHook } from '@testing-library/react-native';

import {
  type IPortfolioTimePeriod,
  usePerpPortfolioData,
} from './usePerpPortfolioData';

const deposits = (usdc: string) => [{ delta: { type: 'deposit', usdc } }];
const mockNetDeposits = jest.fn<Promise<ReturnType<typeof deposits>>, []>();
let mockAddress = '0xA';

jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useDeferredPromise: jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockAddress }],
  usePerpsActiveAccountSummaryAtom: () => [null],
  usePerpsTradesHistoryDataAtom: () => [null],
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getPortfolioHistory: async () => [
        ['day', { pnlHistory: [[1, '12']], accountValueHistory: [] }],
        ['week', { pnlHistory: [[1, '36']], accountValueHistory: [] }],
      ],
      loadTradesHistory: jest.fn(),
      getPortfolioNetDeposits: () => mockNetDeposits(),
    },
  },
}));

beforeEach(() => {
  mockAddress = '0xA';
  mockNetDeposits.mockReset().mockResolvedValueOnce(deposits('45'));
});

it('clears the daily amount on the first weekly render without blocking PnL', async () => {
  const week = Promise.withResolvers<ReturnType<typeof deposits>>();
  mockNetDeposits.mockReturnValueOnce(week.promise);
  const weeklyAmounts: (number | null)[] = [];
  const { result, rerender } = renderHook(
    (period: IPortfolioTimePeriod) => {
      const data = usePerpPortfolioData(period);
      if (period === 'week') weeklyAmounts.push(data.netDeposits);
      return data;
    },
    { initialProps: 'day' },
  );
  await act(async () => {});
  expect(result.current.netDeposits).toBe(45);

  rerender('week');
  expect(weeklyAmounts[0]).toBeNull();
  expect(result.current).toMatchObject({
    pnlTotals: { all: 36 },
    netDeposits: null,
    isLoading: false,
  });
  await act(async () => week.resolve(deposits('300')));
  expect(result.current.netDeposits).toBe(300);
});

it('keeps a failed period unavailable until switching back fetches fresh data', async () => {
  mockNetDeposits
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(deposits('87'));
  const { result, rerender } = renderHook(
    (period: IPortfolioTimePeriod) => usePerpPortfolioData(period),
    { initialProps: 'day' },
  );
  await act(async () => {});
  expect(result.current.netDeposits).toBe(45);
  await act(async () => rerender('week'));
  expect(result.current.netDeposits).toBeNull();
  await act(async () => rerender('day'));
  expect(result.current.netDeposits).toBe(87);
});

it('ignores a late response after switching accounts and treats an empty ledger as zero', async () => {
  const other = Promise.withResolvers<ReturnType<typeof deposits>>();
  mockNetDeposits.mockReturnValueOnce(other.promise).mockResolvedValueOnce([]);
  const { result, rerender } = renderHook(() =>
    usePerpPortfolioData('allTime'),
  );
  await act(async () => {});
  expect(result.current.netDeposits).toBe(45);

  mockAddress = '0xB';
  rerender(undefined);
  expect(result.current.netDeposits).toBeNull();
  mockAddress = '0xA';
  rerender(undefined);
  expect(result.current.netDeposits).toBeNull();
  await act(async () => {});
  expect(result.current.netDeposits).toBe(0);
  await act(async () => other.resolve(deposits('300')));
  expect(result.current.netDeposits).toBe(0);
});
