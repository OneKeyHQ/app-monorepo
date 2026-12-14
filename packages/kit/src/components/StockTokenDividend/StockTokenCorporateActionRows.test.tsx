/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import {
  StockTokenCorporateActionRow,
  WalletStockDividendPopover,
} from '@onekeyhq/kit/src/components/StockTokenDividend';
import type { IMarketStockLatestMultiplierChange } from '@onekeyhq/shared/types/marketV2';

const mockShowDialog = jest.fn<
  void,
  [
    {
      renderContent: ReactNode;
      onConfirmText?: string;
      showCancelButton?: boolean;
    },
  ]
>();
const mockClosePopover = jest.fn();
const mockCloseDialog = jest.fn();
const mockOpenUrlExternal = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const { runAfterActionListClose } = jest.requireActual<
    typeof import('../../../../components/src/actions/ActionList/runAfterClose')
  >('../../../../components/src/actions/ActionList/runAfterClose');
  function Stack({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) {
    if (onPress) {
      return (
        <button type="button" data-testid={testID} onClick={onPress}>
          {children}
        </button>
      );
    }
    return <div data-testid={testID}>{children}</div>;
  }
  return {
    Button: Stack,
    Dialog: {
      show: (...args: Parameters<typeof mockShowDialog>) =>
        mockShowDialog(...args),
    },
    Icon: () => null,
    IconButton: Stack,
    Popover: ({
      renderContent,
      open,
    }: {
      renderContent: ReactNode;
      open?: boolean;
    }) => (
      <div data-testid="popover" data-open={String(open)}>
        {renderContent}
      </div>
    ),
    SizableText: Stack,
    XStack: Stack,
    YStack: Stack,
    runAfterActionListClose,
    useDialogInstance: () => ({ close: mockCloseDialog }),
    usePopoverContext: () => ({ closePopover: mockClosePopover }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: Record<string, string>,
    ) => {
      if (!values) return id;
      const suffix = Object.entries(values)
        .map(([key, value]) => `${key}=${value}`)
        .join(',');
      return `${id}(${suffix})`;
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: (value: string) => value.slice(0, 10) }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => {
    mockOpenUrlExternal(...args);
  },
}));

const balanceDividend: IMarketStockLatestMultiplierChange = {
  id: 'aapl-x-div',
  kind: 'change',
  timePrecision: 'exact',
  effectiveAt: '2026-11-12T14:30:00Z',
  before: '1.0019',
  after: '1.0027',
  display: {
    type: 'dividend',
    adjustment: 'balance',
    stockPayDate: '2026-11-16',
    cashPaid: false,
    sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
  },
};

const priceDividend: IMarketStockLatestMultiplierChange = {
  ...balanceDividend,
  id: 'aapl-on-div',
  before: '1.0000',
  after: '1.0025',
  display: {
    type: 'dividend',
    adjustment: 'price',
    stockPayDate: '2026-11-16',
    cashPaid: false,
    sourceUrl: 'https://docs.ondo.finance/ondo-stocks/corporate-actions',
  },
};

const forwardSplit: IMarketStockLatestMultiplierChange = {
  id: 'nflx-x-split',
  kind: 'change',
  timePrecision: 'exact',
  effectiveAt: '2026-11-25T14:30:00Z',
  before: '1.0019',
  after: '10.0190',
  display: {
    type: 'split',
    adjustment: 'balance',
    splitRatio: { numerator: 10, denominator: 1 },
    sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
  },
};

const reverseSplit: IMarketStockLatestMultiplierChange = {
  id: 'sqqq-x-reverse',
  kind: 'change',
  timePrecision: 'exact',
  effectiveAt: '2026-11-21T14:30:00Z',
  before: '1',
  after: '0.2',
  display: {
    type: 'reverse_split',
    adjustment: 'balance',
    splitRatio: { numerator: 1, denominator: 5 },
    sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
  },
};

function openDialogFromRow(
  token: Parameters<typeof StockTokenCorporateActionRow>[0]['token'],
) {
  render(<StockTokenCorporateActionRow token={token} />);
  fireEvent.click(screen.getByTestId('stocks-corporate-actions-row'));
  const dialog = mockShowDialog.mock.lastCall?.[0];
  expect(dialog).toBeDefined();
  render(<>{dialog?.renderContent}</>);
}

beforeEach(() => {
  mockShowDialog.mockClear();
  mockClosePopover.mockClear();
  mockCloseDialog.mockClear();
  mockOpenUrlExternal.mockClear();
});

it('shows balance-reflected dividend details and opens source link', () => {
  openDialogFromRow({
    stockId: 'AAPL',
    symbol: 'AAPLx',
    issuer: 'xstock',
    latestMultiplierChange: balanceDividend,
  });

  expect(screen.getByTestId('stock-action-subtitle').textContent).toBe(
    'AAPLx · xStocks',
  );
  expect(
    screen.getByTestId('stock-action-effective-date').textContent,
  ).toContain('2026-11-12');
  expect(screen.getByTestId('stock-action-pay-date').textContent).toContain(
    '2026-11-16',
  );
  expect(screen.getByTestId('stock-action-multiplier').textContent).toContain(
    'market_chart_indicator_multiplier__title',
  );
  expect(screen.getByTestId('stock-action-multiplier').textContent).toContain(
    '1.0019 → 1.0027',
  );
  expect(screen.getByTestId('stock-action-note').textContent).toBe(
    'stock_dividend_in_balance_no_cash__desc',
  );

  fireEvent.click(screen.getByTestId('stock-action-source'));
  expect(mockOpenUrlExternal).toHaveBeenCalledWith(
    'https://docs.xstocks.fi/developers/multipliers',
  );
});

it('switches multiplier label and note for price-adjusted dividends', () => {
  openDialogFromRow({
    stockId: 'AAPL',
    symbol: 'AAPLon',
    issuer: 'ondo',
    latestMultiplierChange: priceDividend,
  });

  expect(screen.getByTestId('stock-action-subtitle').textContent).toBe(
    'AAPLon · Ondo',
  );
  expect(screen.getByTestId('stock-action-multiplier').textContent).toContain(
    'trade_stocks.token_to_share_ratio',
  );
  expect(screen.getByTestId('stock-action-multiplier').textContent).toContain(
    '1.0000 → 1.0025',
  );
  expect(screen.getByTestId('stock-action-note').textContent).toBe(
    'stock_dividend_in_token_price_no_cash__desc',
  );
});

it('renders split and reverse split dialogs with ratio and impact notes', () => {
  openDialogFromRow({
    stockId: 'NFLX',
    symbol: 'NFLXx',
    issuer: 'xstock',
    latestMultiplierChange: forwardSplit,
  });

  expect(screen.getByTestId('stock-action-card-title').textContent).toBe(
    'stock_split_ratio__title(numerator=10,denominator=1)',
  );
  expect(screen.getByTestId('stock-action-note').textContent).toBe(
    'stock_split_amount_change__desc(factor=10)',
  );

  cleanup();
  openDialogFromRow({
    stockId: 'SQQQ',
    symbol: 'SQQQx',
    issuer: 'xstock',
    latestMultiplierChange: reverseSplit,
  });

  expect(screen.getByTestId('stock-action-card-title').textContent).toBe(
    'stock_reverse_split_ratio__title(numerator=1,denominator=5)',
  );
  expect(screen.getByTestId('stock-action-note').textContent).toBe(
    'stock_reverse_split_amount_change__desc(factor=5)',
  );
});

it('shows empty dialog state when latestMultiplierChange is missing', () => {
  openDialogFromRow({
    stockId: 'AAPL',
    symbol: 'AAPLB',
    issuer: 'bstock',
  });

  expect(screen.getByTestId('stocks-corporate-actions-row').textContent).toBe(
    'stock_dividends_splits__titlestock_dividend_no_verified_info__desc',
  );
  expect(screen.getByTestId('stock-action-empty').textContent).toBe(
    'stock_dividend_no_verified_info__desc',
  );
  expect(screen.queryByTestId('stock-action-source')).toBeNull();
  // Opened outside a popover, there is nothing to go back to.
  expect(screen.queryByTestId('stock-action-back')).toBeNull();
  expect(mockShowDialog.mock.lastCall?.[0]).toMatchObject({
    onConfirmText: 'global.got_it',
    showCancelButton: false,
  });
});

it('shows verified dividend summary and empty state in Wallet popover', () => {
  const { rerender } = render(
    <WalletStockDividendPopover
      token={{
        stockId: 'AAPL',
        symbol: 'AAPLx',
        issuer: 'xstock',
        latestMultiplierChange: balanceDividend,
      }}
    />,
  );

  expect(screen.getByTestId('wallet-stock-dividend-date').textContent).toBe(
    '2026-11-12',
  );
  expect(
    screen.getByTestId('wallet-stock-dividend-treatment').textContent,
  ).toBe('stock_corporate_action_in_balance__desc');
  expect(screen.getByTestId('wallet-stock-dividend-details')).toBeTruthy();

  rerender(
    <WalletStockDividendPopover
      token={{
        stockId: 'AAPL',
        symbol: 'AAPLB',
        issuer: 'bstock',
      }}
    />,
  );
  expect(
    screen.getByTestId('wallet-stock-dividend-empty').textContent,
  ).toContain('stock_dividend_no_verified_info__desc');

  rerender(
    <WalletStockDividendPopover
      token={{
        stockId: 'NFLX',
        symbol: 'NFLXx',
        issuer: 'xstock',
        latestMultiplierChange: forwardSplit,
      }}
    />,
  );
  expect(screen.queryByTestId('wallet-stock-dividend-summary')).toBeNull();
  expect(screen.queryByTestId('wallet-stock-dividend-empty')).toBeNull();
});

it('goes back from the dialog to the token details popover', async () => {
  const reopenPopover = jest.fn();
  render(
    <StockTokenCorporateActionRow
      token={{ stockId: 'AAPL', symbol: 'AAPLB', issuer: 'bstock' }}
      inPopover
      reopenPopover={reopenPopover}
    />,
  );
  fireEvent.click(screen.getByTestId('stocks-corporate-actions-row'));
  expect(mockClosePopover).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(mockShowDialog).toHaveBeenCalledTimes(1));
  render(<>{mockShowDialog.mock.lastCall?.[0].renderContent}</>);

  fireEvent.click(screen.getByTestId('stock-action-back'));
  expect(mockCloseDialog).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(reopenPopover).toHaveBeenCalledTimes(1));
});

it('goes back from the dialog to the Wallet dividend popover', async () => {
  render(
    <WalletStockDividendPopover
      token={{
        stockId: 'AAPL',
        symbol: 'AAPLx',
        issuer: 'xstock',
        latestMultiplierChange: balanceDividend,
      }}
    />,
  );
  expect(screen.getByTestId('popover').dataset.open).toBe('false');

  fireEvent.click(screen.getByTestId('wallet-stock-dividend-details'));
  await waitFor(() => expect(mockShowDialog).toHaveBeenCalledTimes(1));
  render(<>{mockShowDialog.mock.lastCall?.[0].renderContent}</>);

  fireEvent.click(screen.getByTestId('stock-action-back'));
  await waitFor(() =>
    expect(screen.getByTestId('popover').dataset.open).toBe('true'),
  );
});
