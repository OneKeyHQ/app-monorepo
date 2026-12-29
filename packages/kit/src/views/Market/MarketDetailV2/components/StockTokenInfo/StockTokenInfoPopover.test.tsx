/** @jest-environment jsdom */
// cspell:words tokenholder

import type { ComponentType, ReactElement, ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { IMarketStockTokenVariant } from '@onekeyhq/shared/types/marketV2';

import { StockTokenInfoPopover } from './StockTokenInfoPopover';

const mockClosePopover = jest.fn();
const mockOpenUrlExternal = jest.fn();
const mockOverlayWidthClass = jest.fn(() => 'compact');
const MOCK_INFO_PAGE_HEIGHT = 320;
const useStockDetailMock = jest.fn<
  { selectedTokenVariant: IMarketStockTokenVariant; stockId: string },
  []
>();

jest.mock('@onekeyhq/components', () => {
  const { runAfterActionListClose } = jest.requireActual<
    typeof import('../../../../../../../components/src/actions/ActionList/runAfterClose')
  >('../../../../../../../components/src/actions/ActionList/runAfterClose');
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = ({
    children,
    testID,
    onPress,
    onLayout,
    height,
    width,
    hotKey,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
    height?: number;
    width?: number | string;
    hotKey?: boolean;
  }) => {
    // jsdom has no layout, so a view reports a fixed height once mounted.
    useEffect(() => {
      onLayout?.({
        nativeEvent: { layout: { height: MOCK_INFO_PAGE_HEIGHT } },
      });
    }, [onLayout]);
    return onPress ? (
      <button
        type="button"
        data-testid={testID}
        data-hot-key={hotKey ? 'true' : undefined}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div
        data-testid={testID}
        data-height={height}
        data-width={width !== undefined ? String(width) : undefined}
        data-hot-key={hotKey ? 'true' : undefined}
      >
        {children}
      </div>
    );
  };
  return {
    Button: Stack,
    Icon: Stack,
    IconButton: Stack,
    InteractiveIcon: Stack,
    SizableText: Stack,
    Stack,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    XStack: Stack,
    YStack: Stack,
    ScrollView: Stack,
    Popover: ({
      title,
      nativeSheetPageHeight,
      renderTrigger,
      renderContent,
    }: {
      title: ReactNode;
      nativeSheetPageHeight?: number;
      renderTrigger?: ReactNode;
      renderContent: ReactElement | ComponentType;
    }) => {
      let content: ReactNode = renderContent as ReactElement;
      if (typeof renderContent === 'function') {
        const Content = renderContent;
        content = <Content />;
      }
      return (
        <>
          {renderTrigger}
          <div
            data-testid="popover-title"
            data-page-height={nativeSheetPageHeight}
          >
            {title}
          </div>
          {content}
        </>
      );
    },
    usePopoverContext: () => ({ closePopover: mockClosePopover }),
    useClipboard: () => ({ copyText: jest.fn() }),
    // Jest maps every @onekeyhq/components path to this mock, so the
    // src/hooks/useOverlayWidthClass import resolves here too.
    useOverlayWidthClass: () => mockOverlayWidthClass(),
    runAfterActionListClose,
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/StockTokenDividend', () => ({
  StockTokenCorporateActionRow: ({
    token,
    onOpen,
  }: {
    token: IMarketStockTokenVariant;
    onOpen?: () => void;
  }) => (
    <button
      type="button"
      data-testid="stocks-corporate-actions-row"
      onClick={onOpen}
    >
      {token.symbol}
    </button>
  ),
  StockCorporateActionContent: ({
    showHeading,
    onBack,
  }: {
    showHeading?: boolean;
    onBack?: () => void;
  }) => (
    <div data-testid="corporate-action-content">
      {showHeading ? (
        <button type="button" data-testid="content-back" onClick={onBack}>
          heading
        </button>
      ) : null}
    </div>
  ),
  getStockCorporateActionSubtitle: ({
    symbol,
    issuer,
  }: {
    symbol?: string;
    issuer: string;
  }) => `${symbol ?? ''} · ${issuer}`,
}));
jest.mock('@onekeyhq/kit/src/components/StockTokenProtections', () => ({
  hasStockTokenholderProtections: (protections?: { type: string }[]) =>
    Boolean(protections?.length),
  StockTokenProtectionsRow: ({
    protections,
    onOpen,
  }: {
    protections?: { type: string }[];
    onOpen?: () => void;
  }) =>
    protections?.length ? (
      <button
        type="button"
        data-testid="stocks-tokenholder-protections-row"
        onClick={onOpen}
      >
        {protections.length} items
      </button>
    ) : null,
  StockTokenProtectionsContent: ({
    showHeading,
    onBack,
  }: {
    showHeading?: boolean;
    onBack?: () => void;
  }) => (
    <div data-testid="tokenholder-protections-content">
      {showHeading ? (
        <button type="button" data-testid="protections-back" onClick={onBack}>
          heading
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { shortenAddress: ({ address }: { address: string }) => address },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => {
    mockOpenUrlExternal(...args);
  },
}));
jest.mock('../../hooks/StockDetailContext', () => ({
  useStockDetail: () => useStockDetailMock(),
}));
jest.mock('../TokenSelector/StockTokenVariantSelector', () => ({
  getIssuerLabel: (issuer: string) => issuer,
}));
jest.mock('../../../components/MarketTooltipLabel', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  return {
    MarketTooltipLabel: ({ children }: { children?: ReactNode }) => {
      const [open, setOpen] = useState(false);
      return (
        <span
          data-testid="shares-tooltip-trigger"
          onMouseEnter={() => setOpen(true)}
        >
          {children}
          {open ? <span role="tooltip">Shares explanation</span> : null}
        </span>
      );
    },
  };
});

const variant: IMarketStockTokenVariant = {
  tokenId: 'apple',
  issuer: 'ondo',
  symbol: 'AAPLon',
  networkId: 'evm--1',
  contractAddress: '0xstock',
  currency: 'USD',
  status: 'active',
  tradingEnabled: true,
};

beforeEach(() => {
  mockClosePopover.mockReset();
  mockOpenUrlExternal.mockReset();
  mockOverlayWidthClass.mockReturnValue('compact');
});

it('shows the selected token corporate actions row', () => {
  useStockDetailMock.mockReturnValue({
    selectedTokenVariant: variant,
    stockId: 'AAPL',
  });
  render(<StockTokenInfoPopover label="$319.97" />);
  expect(screen.getByTestId('stocks-corporate-actions-row').textContent).toBe(
    'AAPLon',
  );
});

describe('StockTokenInfoPopover dividends page', () => {
  it('pushes the dividends page into the sheet and goes back', () => {
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variant,
      stockId: 'AAPL',
    });
    render(<StockTokenInfoPopover label="$319.97" />);
    expect(screen.getByTestId('popover-title').textContent).toBe(
      'trade_stocks.token_details',
    );

    fireEvent.click(screen.getByTestId('stocks-corporate-actions-row'));
    expect(screen.queryByTestId('stock-token-info-content')).toBeNull();
    expect(screen.getByTestId('corporate-action-content')).toBeTruthy();
    // Keep the title and back button in the header, with the token below.
    expect(screen.getByTestId('popover-title').textContent).toBe(
      'stock_dividends_splits__title',
    );
    expect(
      screen.getByTestId('stock-token-info-corporate-actions-subtitle')
        .textContent,
    ).toBe('AAPLon · ondo');
    // Only the transparent frame keeps the details height, not the card.
    expect(
      screen.getByTestId('popover-title').getAttribute('data-page-height'),
    ).toBe(String(MOCK_INFO_PAGE_HEIGHT));
    expect(
      screen
        .getByTestId('stock-token-info-corporate-actions')
        .getAttribute('data-height'),
    ).toBeNull();
    expect(screen.queryByTestId('content-back')).toBeNull();

    const backButton = screen.getByTestId('stock-token-info-back');
    expect(backButton.getAttribute('data-hot-key')).toBe('true');
    fireEvent.click(backButton);
    expect(screen.getByTestId('stock-token-info-content')).toBeTruthy();
    expect(screen.getByTestId('popover-title').textContent).toBe(
      'trade_stocks.token_details',
    );
  });

  it('gives the dividends page its own heading in the anchored panel', () => {
    mockOverlayWidthClass.mockReturnValue('expanded');
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variant,
      stockId: 'AAPL',
    });
    render(<StockTokenInfoPopover label="$319.97" />);

    fireEvent.click(screen.getByTestId('stocks-corporate-actions-row'));
    expect(
      screen.queryByTestId('stock-token-info-corporate-actions-subtitle'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('stock-token-info-corporate-actions')
        .getAttribute('data-height'),
    ).toBeNull();
    fireEvent.click(screen.getByTestId('content-back'));
    expect(screen.getByTestId('stock-token-info-content')).toBeTruthy();
  });
});

describe('StockTokenInfoPopover tokenholder protections page', () => {
  const variantWithProtections: IMarketStockTokenVariant = {
    ...variant,
    tokenholderProtections: [
      { type: 'real_asset_backing' },
      {
        type: 'proof_of_reserves',
        url: 'https://defi.xstocks.fi/proof-of-reserves',
      },
    ],
  };

  it('hides the protections row when the variant has no protections', () => {
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variant,
      stockId: 'AAPL',
    });
    render(<StockTokenInfoPopover label="$319.97" />);
    expect(
      screen.queryByTestId('stocks-tokenholder-protections-row'),
    ).toBeNull();
  });

  it('pushes the protections page into the compact sheet and goes back', () => {
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variantWithProtections,
      stockId: 'AAPL',
    });
    render(<StockTokenInfoPopover label="$319.97" />);

    expect(
      screen.getByTestId('stocks-tokenholder-protections-row').textContent,
    ).toBe('2 items');
    fireEvent.click(screen.getByTestId('stocks-tokenholder-protections-row'));
    expect(screen.queryByTestId('stock-token-info-content')).toBeNull();
    expect(screen.getByTestId('tokenholder-protections-content')).toBeTruthy();
    expect(screen.getByTestId('popover-title').textContent).toBe(
      'stock_tokenholder_protections__title',
    );
    expect(
      screen
        .getByTestId('stock-token-info-protections')
        .getAttribute('data-height'),
    ).toBe(String(MOCK_INFO_PAGE_HEIGHT));
    expect(
      screen
        .getByTestId('stock-token-info-protections')
        .getAttribute('data-width'),
    ).toBe('100%');
    expect(screen.queryByTestId('protections-back')).toBeNull();

    const backButton = screen.getByTestId('stock-token-info-back');
    expect(backButton.getAttribute('data-hot-key')).toBe('true');
    fireEvent.click(backButton);
    expect(screen.getByTestId('stock-token-info-content')).toBeTruthy();
    expect(screen.getByTestId('popover-title').textContent).toBe(
      'trade_stocks.token_details',
    );
  });

  it('gives the protections page its own heading in the anchored panel', () => {
    mockOverlayWidthClass.mockReturnValue('expanded');
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variantWithProtections,
      stockId: 'AAPL',
    });
    render(<StockTokenInfoPopover label="$319.97" />);

    fireEvent.click(screen.getByTestId('stocks-tokenholder-protections-row'));
    expect(
      screen
        .getByTestId('stock-token-info-protections')
        .getAttribute('data-height'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('stock-token-info-protections')
        .getAttribute('data-width'),
    ).toBe('344');
    fireEvent.click(screen.getByTestId('protections-back'));
    expect(screen.getByTestId('stock-token-info-content')).toBeTruthy();
  });

  it('supports an icon-only trigger when no price label is provided', () => {
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variantWithProtections,
      stockId: 'AAPL',
    });
    const { rerender } = render(<StockTokenInfoPopover />);
    const trigger = screen.getByTestId('stock-token-info-trigger');
    expect(trigger.textContent).toBe('');
    expect(trigger.getAttribute('data-hot-key')).toBe('true');

    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: undefined as unknown as IMarketStockTokenVariant,
      stockId: 'AAPL',
    });
    rerender(<StockTokenInfoPopover />);
    expect(
      screen.getByTestId('stock-token-info-trigger-disabled').textContent,
    ).toBe('');
  });

  it('returns to the info page if the selected variant loses protections', () => {
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variantWithProtections,
      stockId: 'AAPL',
    });
    const { rerender } = render(<StockTokenInfoPopover label="$319.97" />);

    fireEvent.click(screen.getByTestId('stocks-tokenholder-protections-row'));
    expect(screen.getByTestId('tokenholder-protections-content')).toBeTruthy();

    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: variant,
      stockId: 'AAPL',
    });
    rerender(<StockTokenInfoPopover label="$319.97" />);
    expect(screen.getByTestId('stock-token-info-content')).toBeTruthy();
  });
});

describe('StockTokenInfoPopover shares', () => {
  it('preserves the hovered explanation across quote and variant refreshes', () => {
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: { ...variant, tokenToAssetRatio: '1' },
      stockId: 'AAPL',
    });
    const { rerender } = render(<StockTokenInfoPopover label="$319.97" />);
    fireEvent.mouseEnter(screen.getByTestId('shares-tooltip-trigger'));
    expect(screen.getByRole('tooltip')).toBeTruthy();

    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: { ...variant, tokenToAssetRatio: '0.9985' },
      stockId: 'AAPL',
    });
    rerender(<StockTokenInfoPopover label="$320.01" />);

    expect(screen.getByRole('tooltip')).toBeTruthy();
    expect(screen.getByTestId('stock-token-info-shares').textContent).toContain(
      '0.9985 AAPL',
    );
  });

  it.each([undefined, '', '  ', '0', '-1', 'NaN', 'Infinity', 'invalid'])(
    'hides unavailable conversion ratio %p while retaining other token details',
    (ratio) => {
      useStockDetailMock.mockReturnValue({
        selectedTokenVariant: { ...variant, tokenToAssetRatio: ratio },
        stockId: 'AAPL',
      });
      render(<StockTokenInfoPopover label="$319.97" />);
      expect(screen.queryByTestId('stock-token-info-shares')).toBeNull();
      expect(
        screen.getByTestId('stock-token-info-underlying').textContent,
      ).toContain('AAPL');
      expect(
        screen.getByTestId('stock-token-info-contract').textContent,
      ).toContain('0xstock');
    },
  );

  it.each([
    ['1', '1'],
    ['0.9985', '0.9985'],
    ['1.001135424170860199', '1.001135'],
    [' 0.12345678901234567890123456789 ', '0.123457'],
    ['2.5000004', '2.5'],
    ['0.0000005', '0.000001'],
    // A positive ratio below six decimals is not shown as zero.
    ['0.0000004', '<0.000001'],
  ])(
    'displays conversion ratio %p rounded to at most 6 decimals as %p',
    (ratio, shown) => {
      useStockDetailMock.mockReturnValue({
        selectedTokenVariant: { ...variant, tokenToAssetRatio: ratio },
        stockId: 'AAPL',
      });
      render(<StockTokenInfoPopover label="$319.97" />);
      expect(screen.getByTestId('stock-token-info-shares').textContent).toBe(
        `market.shares_per_token${shown} AAPL`,
      );
    },
  );
});

describe('StockTokenInfoPopover issuer link', () => {
  it('closes the popover before opening the issuer website', async () => {
    const interactionOrder: string[] = [];
    mockClosePopover.mockImplementation(async () => {
      interactionOrder.push('close');
    });
    mockOpenUrlExternal.mockImplementation(() => {
      interactionOrder.push('open');
    });
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: {
        ...variant,
        website: 'https://ondo.finance',
      },
      stockId: 'AAPL',
    });

    render(<StockTokenInfoPopover label="$319.97" />);
    fireEvent.click(screen.getByTestId('stock-token-info-issuer-link'));

    await waitFor(() => {
      expect(mockOpenUrlExternal).toHaveBeenCalledWith('https://ondo.finance');
    });
    expect(interactionOrder).toEqual(['close', 'open']);
  });

  it('does not open the issuer website when closing is cancelled', async () => {
    const { OverlayCloseCancelledError } = jest.requireActual<
      typeof import('../../../../../../../components/src/shared/overlayCloseCancellation')
    >('../../../../../../../components/src/shared/overlayCloseCancellation');
    mockClosePopover.mockRejectedValue(new OverlayCloseCancelledError());
    useStockDetailMock.mockReturnValue({
      selectedTokenVariant: {
        ...variant,
        website: 'https://ondo.finance',
      },
      stockId: 'AAPL',
    });

    render(<StockTokenInfoPopover label="$319.97" />);
    fireEvent.click(screen.getByTestId('stock-token-info-issuer-link'));

    await waitFor(() => expect(mockClosePopover).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockOpenUrlExternal).not.toHaveBeenCalled());
  });
});
