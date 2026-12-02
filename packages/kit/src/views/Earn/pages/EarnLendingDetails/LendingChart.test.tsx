/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { LendingChart } from './LendingChart';

let mockHistory: { timestamp: number; apy: string }[] = [];
let mockLoading = false;
let mockChartPoints: [number, number][] = [];
const mockHistoryRequest = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: Box,
    Checkbox: Box,
    SegmentControl: ({
      options,
      value,
      onChange,
    }: {
      options: { label: string; value: string }[];
      value: string;
      onChange: (value: string) => void;
    }) => (
      <div>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    ),
    SizableText: Box,
    Skeleton: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock(
  '../../../Borrow/pages/ReserveDetails/hooks/useBorrowChartData',
  () => ({
    useBorrowApyHistory: (params: unknown) => {
      mockHistoryRequest(params);
      return { history: mockHistory, isLoading: mockLoading };
    },
  }),
);
jest.mock('@onekeyhq/kit/src/components/LightweightChart', () => ({
  APY_PRICE_SCALE_MARGINS: {},
  LightweightChart: ({ data }: { data: [number, number][] }) => {
    mockChartPoints = data;
    return <div>chart</div>;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useDeviceTimeZone', () => ({
  useDeviceTimeZone: () => 'UTC',
}));
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: () => 'date' }),
}));

const chartProps = {
  networkId: 'network',
  provider: 'provider',
  marketAddress: 'market',
  reserveAddress: 'reserve',
};

afterEach(() => {
  jest.restoreAllMocks();
  mockHistoryRequest.mockClear();
  platformEnv.isDesktop = true;
  mockLoading = false;
});

it('defaults to one year and filters lending history for each desktop range', () => {
  const now = Date.UTC(2026, 10, 28);
  jest.spyOn(Date, 'now').mockReturnValue(now);
  const day = 24 * 60 * 60 * 1000;
  mockHistory = [1, 2, 10, 20, 40, 60, 120, 200].map((days) => ({
    timestamp: now - days * day,
    apy: '2',
  }));

  render(<LendingChart {...chartProps} />);
  expect(mockHistoryRequest).toHaveBeenLastCalledWith({
    ...chartProps,
    action: 'supply',
    timePeriod: 'year',
  });
  expect(screen.getByText('market.1y').getAttribute('aria-pressed')).toBe(
    'true',
  );
  expect(mockChartPoints).toHaveLength(8);
  expect(mockChartPoints[0][0]).toBe((now - 200 * day) / 1000);

  for (const [label, count] of [
    ['market.1w', 2],
    ['market.1m', 4],
    ['market.3m', 6],
    ['market.1y', 8],
  ] as const) {
    fireEvent.click(screen.getByText(label));
    expect(screen.getByText(label).getAttribute('aria-pressed')).toBe('true');
    expect(mockChartPoints).toHaveLength(count);
  }
});

it('preserves the chart without desktop range controls on other platforms', () => {
  platformEnv.isDesktop = false;
  const now = Date.now();
  mockHistory = [
    { timestamp: now - 1000, apy: '1' },
    { timestamp: now, apy: '2' },
  ];
  render(<LendingChart {...chartProps} />);
  expect(screen.getByText('chart')).toBeTruthy();
  expect(screen.queryByText('market.1y')).toBeNull();
});

it('keeps the existing empty-history behavior', () => {
  mockHistory = [];
  const { container } = render(<LendingChart {...chartProps} />);
  expect(container.childElementCount).toBe(0);
});
