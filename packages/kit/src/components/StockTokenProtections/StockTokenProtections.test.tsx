/** @jest-environment jsdom */
// cspell:words tokenholder

import type { ReactNode } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import {
  StockTokenProtectionsContent,
  StockTokenProtectionsRow,
} from '@onekeyhq/kit/src/components/StockTokenProtections';
import type { IMarketStockTokenholderProtection } from '@onekeyhq/shared/types/marketV2';

const mockShowDialog = jest.fn<
  void,
  [
    {
      title?: string;
      showFooter?: boolean;
      floatingPanelProps?: { width?: number };
      renderContent: ReactNode;
    },
  ]
>();
const mockOpenUrlExternal = jest.fn();

jest.mock('@onekeyhq/components', () => {
  function Stack({
    children,
    testID,
    onPress,
    onKeyDown,
    tabIndex,
    hotKey,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    onKeyDown?: (event: unknown) => void;
    tabIndex?: number;
    hotKey?: boolean;
  }) {
    if (onPress) {
      return (
        <div
          role="button"
          tabIndex={tabIndex}
          data-testid={testID}
          data-hot-key={hotKey ? 'true' : undefined}
          onClick={onPress}
          onKeyDown={onKeyDown}
        >
          {children}
        </div>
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
    IconButton: Stack,
    SizableText: Stack,
    XStack: Stack,
    YStack: Stack,
  };
});
// Format through the bundled en_US catalog so assertions cover the real
// copy, including ICU plurals.
function mockFormatMessage(
  { id }: { id: string },
  values?: Record<string, string | number>,
) {
  /* eslint-disable @typescript-eslint/no-unsafe-assignment */
  const { default: IntlMessageFormat } =
    require('intl-messageformat') as typeof import('intl-messageformat');
  const messages: Record<
    string,
    string
  > = require('@onekeyhq/shared/src/locale/json/en_US.json');
  /* eslint-enable @typescript-eslint/no-unsafe-assignment */
  return String(new IntlMessageFormat(messages[id], 'en-US').format(values));
}
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: mockFormatMessage }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => {
    mockOpenUrlExternal(...args);
  },
}));

const ondoProtections: IMarketStockTokenholderProtection[] = [
  { type: 'real_asset_backing' },
  { type: 'dividend_reinvestment' },
  { type: 'security_interest_in_collateral' },
  { type: 'bankruptcy_remote' },
  { type: 'daily_attestation_reports' },
  { type: 'monthly_attestation_reports' },
];

const xStocksProtections: IMarketStockTokenholderProtection[] = [
  { type: 'real_asset_backing' },
  { type: 'dividend_reinvestment' },
  { type: 'security_interest_in_collateral' },
  { type: 'bankruptcy_remote' },
  {
    type: 'proof_of_reserves',
    url: 'https://defi.xstocks.fi/proof-of-reserves',
  },
];

beforeEach(() => {
  mockShowDialog.mockReset();
  mockOpenUrlExternal.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('StockTokenProtectionsRow', () => {
  it('renders nothing when protections are missing or contain only unknown types', () => {
    const { container, rerender } = render(
      <StockTokenProtectionsRow protections={undefined} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <StockTokenProtectionsRow protections={[{ type: 'unknown_type' }]} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('displays normalized count and calls onOpen when provided', () => {
    const onOpen = jest.fn();
    render(
      <StockTokenProtectionsRow
        protections={[...ondoProtections, { type: 'unknown_type' }]}
        inPopover
        onOpen={onOpen}
      />,
    );

    expect(
      screen.getByTestId('stocks-tokenholder-protections-count').textContent,
    ).toBe('6 items');
    const row = screen.getByTestId('stocks-tokenholder-protections-row');
    expect(row.getAttribute('tabindex')).toBe('0');
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(mockShowDialog).not.toHaveBeenCalled();
  });

  it('opens a dialog when onOpen is not provided', () => {
    render(<StockTokenProtectionsRow protections={xStocksProtections} />);

    expect(
      screen.getByTestId('stocks-tokenholder-protections-count').textContent,
    ).toBe('5 items');
    fireEvent.click(screen.getByTestId('stocks-tokenholder-protections-row'));
    expect(mockShowDialog).toHaveBeenCalledTimes(1);
    const [dialogArgs] = mockShowDialog.mock.calls[0];
    expect(dialogArgs.title).toBe('Tokenholder protections');
    expect(dialogArgs.showFooter).toBe(false);
    expect(dialogArgs.floatingPanelProps).toEqual({ width: 400 });
  });
});

describe('StockTokenProtectionsContent', () => {
  it('renders Yes status for items without url and View report link for items with valid url', () => {
    render(
      <StockTokenProtectionsContent
        protections={[
          { type: 'real_asset_backing' },
          { type: 'daily_attestation_reports' },
          {
            type: 'proof_of_reserves',
            url: 'https://defi.xstocks.fi/proof-of-reserves',
          },
          {
            type: 'proof_of_collateral',
            url: 'https://www.binance.com/en/proof-of-collateral/bstocks',
          },
        ]}
      />,
    );

    expect(
      screen.getByTestId('stock-protection-status-real_asset_backing')
        .textContent,
    ).toBe('Yes');
    // Report items without a backend URL degrade gracefully to Yes.
    expect(
      screen.getByTestId('stock-protection-status-daily_attestation_reports')
        .textContent,
    ).toBe('Yes');

    const reservesLink = screen.getByTestId(
      'stock-protection-report-proof_of_reserves',
    );
    expect(reservesLink.textContent).toBe('View report');
    expect(reservesLink.getAttribute('tabindex')).toBe('0');
    fireEvent.click(reservesLink);
    fireEvent.keyDown(reservesLink, { key: 'Enter' });
    expect(mockOpenUrlExternal).toHaveBeenCalledTimes(2);
    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://defi.xstocks.fi/proof-of-reserves',
    );

    const collateralLink = screen.getByTestId(
      'stock-protection-report-proof_of_collateral',
    );
    fireEvent.click(collateralLink);
    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://www.binance.com/en/proof-of-collateral/bstocks',
    );
  });

  it('supports heading with back button and heading-less sheet mode', () => {
    const onBack = jest.fn();
    const { rerender } = render(
      <StockTokenProtectionsContent
        protections={ondoProtections}
        showHeading
        onBack={onBack}
      />,
    );

    const backButton = screen.getByTestId('stock-protections-back');
    expect(backButton.getAttribute('data-hot-key')).toBe('true');
    fireEvent.click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);

    rerender(
      <StockTokenProtectionsContent
        protections={ondoProtections}
        showHeading={false}
        onBack={onBack}
      />,
    );
    expect(screen.queryByTestId('stock-protections-back')).toBeNull();
  });
});
