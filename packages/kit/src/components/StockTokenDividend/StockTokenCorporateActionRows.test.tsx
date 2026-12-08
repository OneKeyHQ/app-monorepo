/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { StockTokenCorporateActionRows } from '@onekeyhq/kit/src/components/StockTokenDividend';
import type { IMarketStockTokenCorporateAction } from '@onekeyhq/shared/types/marketV2';

const mockShowDialog = jest.fn<void, [{ renderContent: ReactNode }]>();
const mockUseActions = jest.fn<
  { items: IMarketStockTokenCorporateAction[]; loading: boolean },
  []
>();

jest.mock('@onekeyhq/components', () => {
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
    Dialog: {
      show: (...args: Parameters<typeof mockShowDialog>) =>
        mockShowDialog(...args),
    },
    Icon: () => null,
    SizableText: Stack,
    XStack: Stack,
    YStack: Stack,
    usePopoverContext: () => ({}),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: (value: string) => value.slice(0, 10) }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/StockTokenVariantSelector',
  () => ({ getIssuerLabel: (issuer: string) => issuer }),
);
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('./useStockTokenDividend', () => ({
  ...jest.requireActual<typeof import('./useStockTokenDividend')>(
    './useStockTokenDividend',
  ),
  useStockTokenCorporateActions: () => mockUseActions(),
}));
jest.mock('./stockSplit', () => ({
  ...jest.requireActual<typeof import('./stockSplit')>('./stockSplit'),
  useStockSplitEvents: () => ({ events: [], loading: false }),
}));

const token = {
  stockId: 'AAPL',
  symbol: 'AAPLon',
  issuer: 'ondo',
  networkId: 'evm--1',
  contractAddress: '0xstock',
};
const dividend: IMarketStockTokenCorporateAction = {
  id: 'dividend',
  type: 'cash_dividend',
  effectiveAt: '2025-11-20T14:30:00Z',
  verificationStatus: 'verified',
  treatment: 'price_adjustment',
  underlyingEvent: { paymentDate: '2025-11-19' },
  before: { sharesMultiplier: '1.0000' },
  after: { sharesMultiplier: '1.0025' },
};

function openAction(action: IMarketStockTokenCorporateAction, row: string) {
  mockUseActions.mockReturnValue({ items: [action], loading: false });
  render(<StockTokenCorporateActionRows token={token} />);
  fireEvent.click(screen.getByTestId(row));
  const dialog = mockShowDialog.mock.lastCall?.[0];
  expect(dialog).toBeDefined();
  render(<>{dialog?.renderContent}</>);
}

beforeEach(() => mockShowDialog.mockClear());

it('shows the shares multiplier changes on a price-adjusted dividend', () => {
  openAction(dividend, 'stocks-dividend-row');
  const adjustment = screen.getByTestId('stock-dividend-adjustment');
  expect(adjustment.textContent).toContain('trade_stocks.token_to_share_ratio');
  expect(adjustment.textContent).toContain('1.0000 → 1.0025');
});

it('shows the treatment when a verified split only reports price adjustment', () => {
  openAction(
    {
      ...dividend,
      type: 'stock_split',
      underlyingEvent: {
        splitDate: '2025-11-19',
        numerator: '4',
        denominator: '1',
      },
      before: undefined,
      after: undefined,
    },
    'stocks-split-row',
  );
  expect(screen.getByTestId('stock-split-adjustment').textContent).toBe(
    'market.token_price',
  );
  expect(screen.queryByTestId('stock-split-token-empty')).toBeNull();
});
