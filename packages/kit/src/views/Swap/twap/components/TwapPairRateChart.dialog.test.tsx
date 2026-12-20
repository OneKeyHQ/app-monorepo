/** @jest-environment jsdom */

import type { PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  TwapRateChartDialogContent,
  showTwapRateChartDialog,
} from './TwapPairRateChart';

let mockGtSm = false;
let mockInverted = false;
const mockDialogShow = jest.fn<void, [unknown]>();
const mockSetInverted = jest.fn((updater: (prev: boolean) => boolean) => {
  mockInverted = updater(mockInverted);
});
let mockRerenderListeners: Array<() => void> = [];

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    onPress,
  }: PropsWithChildren<{ testID?: string; onPress?: () => void }>) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Button: Box,
    Dialog: { show: (args: unknown) => mockDialogShow(args) },
    Icon: () => null,
    ScrollView: Box,
    SizableText: Box,
    Skeleton: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtSm: mockGtSm }),
    useTheme: () => ({
      gray9: { val: '#888' },
      gray11: { val: '#666' },
      textInverse: { val: '#fff' },
    }),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);

jest.mock('@onekeyhq/kit/src/components/StockPriceLineChart', () => ({
  StockPriceLineChart: ({
    height,
    referenceLine,
  }: {
    height: number;
    referenceLine?: { price?: number };
  }) => (
    <div
      data-testid="mock-stock-chart"
      data-height={height}
      data-limit={referenceLine?.price}
    />
  ),
}));

jest.mock('../../pages/SwapProviderMirror', () => ({
  SwapProviderMirror: ({
    children,
    storeName,
  }: {
    children?: ReactNode;
    storeName: string;
  }) => <div data-store={storeName}>{children}</div>,
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => {
  const { useState, useEffect } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useSwapTwapRateInvertedAtom: () => {
      const [, setTick] = useState(0);
      useEffect(() => {
        const listener = () => setTick((t: number) => t + 1);
        mockRerenderListeners.push(listener);
        return () => {
          mockRerenderListeners = mockRerenderListeners.filter(
            (l) => l !== listener,
          );
        };
      }, []);
      const set = (updater: (prev: boolean) => boolean) => {
        mockSetInverted(updater);
        mockRerenderListeners.forEach((l) => l());
      };
      return [mockInverted, set] as const;
    },
  };
});

jest.mock(
  '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage',
  () => ({
    PriceChangePercentage: ({ children }: PropsWithChildren) => (
      <span>{children}</span>
    ),
  }),
);

jest.mock('../hooks/useTwapPairRateChart', () => ({
  useTwapDesktopRates: () => ({
    points: [
      [1_700_000_000, 1950],
      [1_700_003_600, 2000],
    ],
    pending: false,
    failed: false,
    retry: jest.fn(),
  }),
}));

describe('TwapRateChartDialog', () => {
  const weth = {
    networkId: 'evm--1',
    symbol: 'WETH',
    price: '2000',
    decimals: 18,
  } as ISwapToken;
  const usdc = {
    networkId: 'evm--1',
    symbol: 'USDC',
    price: '1',
    decimals: 6,
  } as ISwapToken;

  beforeEach(() => {
    mockGtSm = false;
    mockInverted = false;
    mockRerenderListeners = [];
    jest.clearAllMocks();
  });

  it('opens Dialog.show with disableDrag enabled and mirrors the swap Jotai store', () => {
    showTwapRateChartDialog({
      title: 'Rate',
      snapshot: {
        storeName: EJotaiContextStoreNames.swap,
        fromToken: weth,
        toToken: usdc,
        fromAmount: '',
        priceProtectionPercent: 5,
        invalidProtection: false,
      },
    });

    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Rate',
        disableDrag: true,
        showFooter: false,
        showCancelButton: false,
        showConfirmButton: false,
      }),
    );
  });

  it('uses compact height on phones vs tablets and live-syncs rate direction & protection line on flip', () => {
    const snapshot = {
      storeName: EJotaiContextStoreNames.swap,
      fromToken: weth,
      toToken: usdc,
      fromAmount: '',
      priceProtectionPercent: 5,
      invalidProtection: false,
    };

    const view = render(<TwapRateChartDialogContent snapshot={snapshot} />);
    expect(
      screen.getByTestId('mock-stock-chart').getAttribute('data-height'),
    ).toBe('280');
    expect(screen.getByTestId('twap-rate-direction').textContent).toContain(
      '1 WETH = 2,000 USDC',
    );
    expect(
      Number(screen.getByTestId('mock-stock-chart').getAttribute('data-limit')),
    ).toBeCloseTo(1900, 6);

    // Flipping direction inside the modal updates the shared atom and chart live
    fireEvent.click(screen.getByTestId('twap-rate-direction'));
    expect(mockSetInverted).toHaveBeenCalledTimes(1);
    expect(mockInverted).toBe(true);
    expect(screen.getByTestId('twap-rate-direction').textContent).toContain(
      '1 USDC = 0.0005 WETH',
    );
    expect(
      Number(screen.getByTestId('mock-stock-chart').getAttribute('data-limit')),
    ).toBeCloseTo(1 / 1900, 8);

    // Tablet portrait uses taller 320pt chart height
    mockGtSm = true;
    view.rerender(<TwapRateChartDialogContent snapshot={snapshot} />);
    expect(
      screen.getByTestId('mock-stock-chart').getAttribute('data-height'),
    ).toBe('320');
  });
});
