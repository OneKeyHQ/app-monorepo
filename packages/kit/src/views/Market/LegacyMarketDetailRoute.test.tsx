/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useIOSBootRecoveryMainUIVisibility } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';

import LegacyMarketDetailRoute from './LegacyMarketDetailRoute';
import { getLegacyMarketDetailV2RouteParams } from './utils/legacyMarketNetwork';

const mockRetry = jest.fn();
const mockUsePromiseResult = jest.mocked(usePromiseResult);
let lastPageReportIOSBootRecoveryReady: boolean | undefined;
let lastPageBootRecoveryVisible: boolean | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Page = ({
    children,
    reportIOSBootRecoveryReady,
  }: {
    children?: ReactNode;
    reportIOSBootRecoveryReady?: boolean;
  }) => {
    lastPageReportIOSBootRecoveryReady = reportIOSBootRecoveryReady;
    lastPageBootRecoveryVisible = useIOSBootRecoveryMainUIVisibility();
    return <div>{children}</div>;
  };
  Page.Header = () => <div />;
  Page.Body = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

  return {
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Page,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Spinner: () => <div data-testid="spinner" />,
    Stack: React.forwardRef<HTMLDivElement, { children?: ReactNode }>(
      ({ children }, ref) => <div ref={ref}>{children}</div>,
    ),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      fetchMarketTokenDetail: jest.fn(),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));

jest.mock('./MarketDetailV2', () => ({
  MarketDetailV2: () => <div data-testid="market-detail-v2" />,
}));

jest.mock('./utils/legacyMarketNetwork', () => ({
  getLegacyMarketDetailV2RouteParams: jest.fn(),
}));

describe('LegacyMarketDetailRoute', () => {
  beforeEach(() => {
    mockRetry.mockReset();
    lastPageReportIOSBootRecoveryReady = undefined;
    lastPageBootRecoveryVisible = undefined;
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: false,
      run: mockRetry,
    } as never);
  });

  it('forwards the caller identity when converting the legacy route to V2', () => {
    const preferredToken = {
      networkId: 'evm--747474',
      tokenAddress: '0xKatana',
    };
    const legacyDetail = { symbol: 'vbUSDC' };
    mockUsePromiseResult.mockReturnValue({
      result: {
        status: 'success',
        data: legacyDetail,
        marketTokenId: 'vault-bridge-usdc',
      },
      isLoading: false,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });
    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'vault-bridge-usdc', preferredToken },
      },
      navigation: {},
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;
    render(<LegacyMarketDetailRoute {...props} />);
    expect(getLegacyMarketDetailV2RouteParams).toHaveBeenCalledWith({
      marketTokenId: 'vault-bridge-usdc',
      token: legacyDetail,
      preferredToken,
    });
  });

  it('waits for the requested token instead of showing the previous one', () => {
    jest.mocked(getLegacyMarketDetailV2RouteParams).mockClear();
    // `usePromiseResult` still holds the previous token while the new loads.
    mockUsePromiseResult.mockReturnValue({
      result: {
        status: 'success',
        data: { symbol: 'BTC' },
        marketTokenId: 'bitcoin',
      },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });
    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'ethereum' },
      },
      navigation: {},
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;
    render(<LegacyMarketDetailRoute {...props} />);
    expect(getLegacyMarketDetailV2RouteParams).not.toHaveBeenCalled();
    expect(screen.queryByTestId('market-detail-v2')).toBeNull();
    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(lastPageReportIOSBootRecoveryReady).toBeUndefined();
    expect(lastPageBootRecoveryVisible).toBe(false);
  });

  it('keeps layout tracking enabled and gates reporting via visibility provider on the pending spinner-only shell', () => {
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'pending' },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });
    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'bitcoin' },
      },
      navigation: {},
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;

    render(<LegacyMarketDetailRoute {...props} />);

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(lastPageReportIOSBootRecoveryReady).toBeUndefined();
    expect(lastPageBootRecoveryVisible).toBe(false);
  });

  it('shows a retry action and enables boot recovery visibility when the legacy detail request fails', () => {
    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'bitcoin' },
      },
      navigation: {},
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;

    render(<LegacyMarketDetailRoute {...props} />);

    fireEvent.click(screen.getByTestId('legacy-market-detail-retry'));

    expect(mockRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('spinner')).toBeNull();
    expect(lastPageReportIOSBootRecoveryReady).toBeUndefined();
    expect(lastPageBootRecoveryVisible).toBe(true);
  });

  it('disables boot recovery visibility while Retry is loading with a retained error result', () => {
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });
    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'bitcoin' },
      },
      navigation: {},
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;

    render(<LegacyMarketDetailRoute {...props} />);

    expect(screen.getByTestId('legacy-market-detail-retry')).toBeTruthy();
    expect(screen.queryByTestId('spinner')).toBeNull();
    expect(lastPageReportIOSBootRecoveryReady).toBeUndefined();
    expect(lastPageBootRecoveryVisible).toBe(false);
  });
});
