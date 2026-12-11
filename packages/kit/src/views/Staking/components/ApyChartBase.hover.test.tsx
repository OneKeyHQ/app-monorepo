/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ApyChartBase } from './ApyChartBase';

let mockHover: (value: {
  time?: number;
  price?: number;
  x?: number;
  y?: number;
}) => void;
let mockLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;

jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'en' }) }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: typeof mockLayout;
  }) => {
    if (onLayout) mockLayout = onLayout;
    return <div>{children}</div>;
  };
  return {
    Divider: Box,
    SizableText: Box,
    Skeleton: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/LightweightChart', () => ({
  APY_PRICE_SCALE_MARGINS: {},
  LightweightChart: ({ onHover }: { onHover: typeof mockHover }) => {
    mockHover = onHover;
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

const history = [{ timestamp: 1_700_000_000_000, apy: '0' }];

it('shows zero APY and clears it when the pointer leaves', () => {
  render(<ApyChartBase data={history} />);
  act(() => mockLayout({ nativeEvent: { layout: { width: 400 } } }));
  act(() => mockHover({ time: 1_700_000_000, price: 0, x: 0, y: 0 }));
  expect(screen.getByText('0.00%')).toBeTruthy();
  act(() => mockHover({ time: 1_700_000_000, price: 2.5, x: 30, y: 40 }));
  expect(screen.getByText('2.50%')).toBeTruthy();
  act(() => mockHover({}));
  expect(screen.queryByText('2.50%')).toBeNull();
});

it.each(['web', 'native'] as const)('shows zero APY on %s', (platform) => {
  platformEnv.isNative = platform === 'native';
  try {
    render(<ApyChartBase data={history} />);
    act(() => mockLayout({ nativeEvent: { layout: { width: 400 } } }));
    act(() => mockHover({ time: 1_700_000_000, price: 0, x: 20, y: 20 }));
    expect(screen.getByText('0.00%')).toBeTruthy();
  } finally {
    platformEnv.isNative = false;
  }
});
