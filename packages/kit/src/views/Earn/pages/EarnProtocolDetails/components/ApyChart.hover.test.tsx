/** @jest-environment jsdom */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ApyChart } from './ApyChart';

import type { IDesktopApyRange } from './ApyChart.utils';

let mockHover: (value: {
  time?: number;
  price?: number;
  secondaryPrice?: number;
  x?: number;
  y?: number;
}) => void;
let mockLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
let mockPopoverLayout: (event: {
  nativeEvent: { layout: { width: number; height: number } };
}) => void;
let mockChartPoints: [number, number][] = [];
let mockClearHoverWhenPrimaryMissing: boolean | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onLayout,
    testID,
    left,
    top,
    transform,
    width,
    gap,
  }: {
    children?: ReactNode;
    onLayout?: typeof mockPopoverLayout;
    testID?: string;
    left?: number;
    top?: number;
    transform?: { translateX: number }[];
    width?: number | string;
    gap?: string;
  }) => {
    if (onLayout && testID === 'earn-apy-chart-container') {
      mockLayout = (event) =>
        onLayout({
          nativeEvent: { layout: { ...event.nativeEvent.layout, height: 200 } },
        });
    }
    if (onLayout && testID === 'earn-apy-hover-card') {
      mockPopoverLayout = onLayout;
    }
    return (
      <div
        data-testid={testID}
        data-left={left}
        data-top={top}
        data-translate-x={transform?.[0]?.translateX}
        data-width={width}
        data-gap={gap}
      >
        {children}
      </div>
    );
  };
  return {
    Button: ({
      children,
      onPress,
    }: {
      children?: ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    Checkbox: Box,
    SegmentControl: ({
      options,
      onChange,
    }: {
      options: { label: string; value: string }[];
      onChange: (value: string) => void;
    }) => (
      <div>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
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
  };
});
jest.mock('@onekeyhq/kit/src/components/LightweightChart', () => ({
  APY_PRICE_SCALE_MARGINS: {},
  LightweightChart: ({
    onHover,
    data,
    clearHoverWhenPrimaryMissing,
  }: {
    onHover: typeof mockHover;
    data: [number, number][];
    clearHoverWhenPrimaryMissing?: boolean;
  }) => {
    mockHover = onHover;
    mockChartPoints = data;
    mockClearHoverWhenPrimaryMissing = clearHoverWhenPrimaryMissing;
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

function DesktopRangeTestChart({ now }: { now: number }) {
  const [range, setRange] = useState<IDesktopApyRange>('1y');
  return (
    <ApyChart
      apyHistory={[
        { timestamp: now - 40 * 24 * 60 * 60 * 1000, apy: '2' },
        { timestamp: now - 50 * 24 * 60 * 60 * 1000, apy: '3' },
      ]}
      desktopRange={range}
      onDesktopRangeChange={setRange}
    />
  );
}

it('shows zero APY on desktop and clears the tooltip on pointer exit', () => {
  platformEnv.isDesktop = true;
  render(
    <ApyChart apyHistory={[{ timestamp: 1_700_000_000_000, apy: '0' }]} />,
  );
  expect(mockClearHoverWhenPrimaryMissing).toBe(true);
  act(() => mockLayout({ nativeEvent: { layout: { width: 400 } } }));
  act(() => mockHover({ time: 1_700_000_000, price: 0, x: 0, y: 0 }));
  expect(screen.getByText('0.00%')).toBeTruthy();
  act(() => mockHover({ time: 1_700_000_000, price: 2.5, x: 30, y: 40 }));
  expect(screen.getByText('2.50%')).toBeTruthy();
  act(() => mockHover({}));
  expect(screen.queryByText('2.50%')).toBeNull();
});

it('clamps the desktop tooltip using its measured size', () => {
  platformEnv.isDesktop = true;
  render(
    <ApyChart
      apyHistory={[{ timestamp: 1_700_000_000_000, apy: '2' }]}
      primaryApyLabel="Bonus de plateforme"
    />,
  );
  act(() => mockLayout({ nativeEvent: { layout: { width: 400 } } }));
  act(() => mockHover({ time: 1_700_000_000, price: 2, x: 380, y: 190 }));
  act(() =>
    mockPopoverLayout({ nativeEvent: { layout: { width: 220, height: 80 } } }),
  );
  const card = screen.getByTestId('earn-apy-hover-card');
  expect(card.getAttribute('data-width')).toBe('auto');
  expect(card.getAttribute('data-left')).toBe('370');
  expect(card.getAttribute('data-translate-x')).toBe('-220');
  expect(card.getAttribute('data-top')).toBe('110');
  expect(
    screen.getByTestId('earn-apy-hover-primary-row').getAttribute('data-gap'),
  ).toBe('$4');

  act(() => mockHover({ time: 1_700_000_000, price: 2, x: 10, y: 20 }));
  expect(card.getAttribute('data-left')).toBe('20');
  expect(card.getAttribute('data-translate-x')).toBe('0');
  expect(card.getAttribute('data-top')).toBe('10');

  act(() => mockLayout({ nativeEvent: { layout: { width: 100 } } }));
  act(() =>
    mockPopoverLayout({ nativeEvent: { layout: { width: 68, height: 80 } } }),
  );
  act(() => mockHover({ time: 1_700_000_000, price: 2, x: 90, y: 190 }));
  expect(card.getAttribute('data-left')).toBe('84');
  expect(card.getAttribute('data-translate-x')).toBe('-68');

  act(() =>
    mockPopoverLayout({ nativeEvent: { layout: { width: 0, height: 0 } } }),
  );
  expect(card.getAttribute('data-translate-x')).toBe('-68');
  expect(card.getAttribute('data-top')).toBe('110');
  act(() =>
    mockPopoverLayout({ nativeEvent: { layout: { width: 60, height: 70 } } }),
  );
  expect(card.getAttribute('data-translate-x')).toBe('-60');
  expect(card.getAttribute('data-top')).toBe('120');
});

it('filters desktop ranges without inventing stale points and keeps the controls usable', () => {
  const now = Date.UTC(2026, 8, 9, 12);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    render(<DesktopRangeTestChart now={now} />);
    expect(screen.getByText('chart')).toBeTruthy();
    expect(mockChartPoints).toHaveLength(2);
    fireEvent.click(screen.getByText('market.1w'));
    expect(screen.queryByText('chart')).toBeNull();
    expect(screen.getByText('global.no_data')).toBeTruthy();
    fireEvent.click(screen.getByText('market.1y'));
    expect(screen.getByText('chart')).toBeTruthy();
  } finally {
    clock.mockRestore();
  }
});

it('refreshes the desktop range when document visibility changes', () => {
  const now = Date.UTC(2026, 8, 9, 12);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    render(
      <ApyChart
        apyHistory={[
          { timestamp: now - 1000, apy: '1' },
          { timestamp: now, apy: '2' },
        ]}
        desktopRange="1w"
        onDesktopRangeChange={jest.fn()}
      />,
    );
    expect(screen.getByText('chart')).toBeTruthy();
    clock.mockReturnValue(now + 8 * 24 * 60 * 60 * 1000);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(screen.queryByText('chart')).toBeNull();
    expect(screen.getByText('global.no_data')).toBeTruthy();
  } finally {
    clock.mockRestore();
  }
});

it('clears the desktop tooltip when the history changes', () => {
  const now = Date.UTC(2026, 8, 9, 12);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const onChange = jest.fn();
  try {
    const { rerender } = render(
      <ApyChart
        apyHistory={[
          { timestamp: now - 1000, apy: '1' },
          { timestamp: now, apy: '2' },
        ]}
        desktopRange="1w"
        onDesktopRangeChange={onChange}
      />,
    );
    act(() => mockLayout({ nativeEvent: { layout: { width: 400 } } }));
    act(() => mockHover({ time: now / 1000, price: 2, x: 30, y: 40 }));
    expect(screen.getByText(/2\.00%/)).toBeTruthy();
    rerender(
      <ApyChart
        apyHistory={[
          { timestamp: now - 1000, apy: '1' },
          { timestamp: now, apy: '3' },
        ]}
        desktopRange="1w"
        onDesktopRangeChange={onChange}
      />,
    );
    expect(screen.queryByText('2.00%')).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

it('shows a single desktop observation without extending it into a curve', () => {
  const now = Date.UTC(2026, 8, 9, 12);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    render(
      <ApyChart
        apyHistory={[{ timestamp: now, apy: '2' }]}
        desktopRange="1w"
        onDesktopRangeChange={jest.fn()}
      />,
    );
    expect(screen.queryByText('chart')).toBeNull();
    expect(screen.getByText(/2\.00%/)).toBeTruthy();
    expect(screen.getByText('date')).toBeTruthy();
  } finally {
    clock.mockRestore();
  }
});

it('only pairs a single-point reward with the same observation time', () => {
  const now = Date.UTC(2026, 8, 9, 12);
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const onChange = jest.fn();
  try {
    const { rerender } = render(
      <ApyChart
        apyHistory={[{ timestamp: now - 100, apy: '2' }]}
        underlyingApyHistory={[{ timestamp: now - 200, apy: '0.5' }]}
        secondaryApyLabel="Reward"
        desktopRange="1w"
        onDesktopRangeChange={onChange}
      />,
    );
    expect(screen.queryByText(/Reward:/)).toBeNull();
    rerender(
      <ApyChart
        apyHistory={[{ timestamp: now - 100, apy: '2' }]}
        underlyingApyHistory={[{ timestamp: now - 100, apy: '0.5' }]}
        secondaryApyLabel="Reward"
        desktopRange="1w"
        onDesktopRangeChange={onChange}
      />,
    );
    expect(screen.getByText(/Reward: 0\.50%/)).toBeTruthy();
  } finally {
    clock.mockRestore();
  }
});

it('offers a retry for a failed desktop history request', () => {
  const retry = jest.fn();
  const { rerender } = render(
    <ApyChart
      desktopRange="1w"
      onDesktopRangeChange={jest.fn()}
      isError
      onRetry={retry}
    />,
  );
  expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
  expect(screen.queryByText('global.no_data')).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(retry).toHaveBeenCalledTimes(1);
  rerender(<ApyChart isError onRetry={retry} />);
  expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
  fireEvent.click(screen.getByText('global.retry'));
  expect(retry).toHaveBeenCalledTimes(2);
});

it('retains the existing non-desktop zero APY behavior', () => {
  platformEnv.isDesktop = false;
  render(
    <ApyChart apyHistory={[{ timestamp: 1_700_000_000_000, apy: '0' }]} />,
  );
  expect(mockClearHoverWhenPrimaryMissing).toBe(false);
  act(() => mockLayout({ nativeEvent: { layout: { width: 400 } } }));
  act(() => mockHover({ time: 1_700_000_000, price: 0, x: 20, y: 20 }));
  expect(screen.queryByText('0.00%')).toBeNull();
  act(() => mockHover({ time: 1_700_000_000, price: 2, x: 380, y: 190 }));
  const card = screen.getByTestId('earn-apy-hover-card');
  expect(card.getAttribute('data-width')).toBe('144');
  expect(card.getAttribute('data-translate-x')).toBe('-144');
  expect(card.getAttribute('data-top')).toBe('120');
  expect(
    screen.getByTestId('earn-apy-hover-primary-row').getAttribute('data-gap'),
  ).toBeNull();
});
