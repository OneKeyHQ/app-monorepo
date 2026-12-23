/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render, screen, waitFor } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketTokenTopLiquidityResponse } from '@onekeyhq/shared/types/marketV2';

import { TokenLiquidityPools } from './TokenLiquidityPools';

const mockFetchMarketTokenTopLiquidity = jest.fn<
  Promise<IMarketTokenTopLiquidityResponse>,
  [unknown]
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    gap,
    w,
    flexShrink,
  }: PropsWithChildren<{
    testID?: string;
    gap?: string;
    w?: string;
    flexShrink?: number;
  }>) => (
    <div
      data-testid={testID}
      data-gap={gap}
      data-width={w}
      data-flex-shrink={flexShrink}
    >
      {children}
    </div>
  );
  const Text = ({
    children,
    textAlign,
    flexShrink,
    minWidth,
  }: PropsWithChildren<{
    textAlign?: string;
    flexShrink?: number;
    minWidth?: number;
  }>) => (
    <span
      data-text-align={textAlign}
      data-flex-shrink={flexShrink}
      data-min-width={minWidth}
    >
      {children}
    </span>
  );
  const Icon = ({ name, size }: { name: string; size?: string }) => (
    <span data-testid={`icon-${name}`} data-size={size} />
  );
  const Image = Object.assign(
    ({ source }: { source?: { uri?: string } }) => (
      <img alt="" src={source?.uri} />
    ),
    {
      Fallback: ({ children }: PropsWithChildren) => <>{children}</>,
    },
  );
  return {
    Dialog: { show: jest.fn() },
    Divider: () => <hr />,
    Icon,
    IconButton: () => <button type="button" aria-label="icon-button" />,
    Image,
    InteractiveIcon: () => (
      <button type="button" aria-label="interactive-icon" />
    ),
    NumberSizeableText: Text,
    ScrollView: Box,
    SizableText: Text,
    Skeleton: () => <div data-testid="skeleton" />,
    Tooltip: ({ renderTrigger }: { renderTrigger: React.ReactNode }) => (
      <>{renderTrigger}</>
    ),
    XStack: Box,
    YStack: Box,
    useClipboard: () => ({ copyText: jest.fn() }),
    useMedia: () => ({ gtMd: false }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketTokenTopLiquidity: (arg: unknown) =>
        mockFetchMarketTokenTopLiquidity(arg),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: <T,>(fn: () => Promise<T>, deps: unknown[]) => {
      const [result, setResult] = React.useState<T | undefined>(undefined);
      const [isLoading, setIsLoading] = React.useState(true);
      const depsKey = JSON.stringify(deps);
      const fnRef = React.useRef(fn);
      fnRef.current = fn;
      React.useEffect(() => {
        let active = true;
        setIsLoading(true);
        void fnRef.current().then((data) => {
          if (active) {
            setResult(data);
            setIsLoading(false);
          }
        });
        return () => {
          active = false;
        };
      }, [depsKey]);
      return { result, isLoading };
    },
  };
});

jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openExplorerAddressUrl: jest.fn(),
}));

jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({
    tokenAddress: '0x000a556a',
    networkId: 'evm--56',
    tokenDetail: { address: '0x000a556a', networkId: 'evm--56' },
    isLoading: false,
  }),
}));

describe('TokenLiquidityPools mobile header alignment (OK-54877)', () => {
  beforeEach(() => {
    mockFetchMarketTokenTopLiquidity.mockReset();
    mockFetchMarketTokenTopLiquidity.mockResolvedValue({
      list: [
        {
          pairName: 'BNB/ASTER',
          dexName: 'PancakeSwap',
          liquidityUsd: '758660',
          taxRate: '0.0001',
          pairAddress: '0x1234567890abcdef',
          networkId: 'evm--56',
        },
      ],
    });
  });

  it('reserves the same trailing chevron width and gap in the mobile feeRate header as in data rows', async () => {
    render(<TokenLiquidityPools variant="mobile" showTitle={false} />);

    const spacer = await waitFor(() =>
      screen.getByTestId('liquidity-pool-mobile-header-fee-spacer'),
    );
    const chevron = screen.getByTestId('icon-ChevronRightSmallOutline');
    const feeRateTitle = screen.getByText(ETranslations.dexmarket_tax_rate);

    expect(mockFetchMarketTokenTopLiquidity).toHaveBeenCalledTimes(1);
    expect(spacer.getAttribute('data-width')).toBe(
      chevron.getAttribute('data-size'),
    );
    expect(feeRateTitle.parentElement?.getAttribute('data-gap')).toBe(
      chevron.parentElement?.getAttribute('data-gap'),
    );
    expect(feeRateTitle.getAttribute('data-flex-shrink')).toBe('1');
    expect(feeRateTitle.getAttribute('data-min-width')).toBe('0');
  });
});
