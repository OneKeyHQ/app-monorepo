/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type {
  IMarketStockDetailPreview,
  IMarketStockInfo,
  IMarketStockPublicDetail,
} from '@onekeyhq/shared/types/marketV2';

import { StockShareTitleDesktop } from '../StockShareTitle/StockShareTitle';

import { StockMobilePriceHeader } from './StockMobilePriceHeader';

import type { IStockShareTitleQuote } from '../../utils/stockShareTitleQuote';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { time?: string }) =>
      values?.time ? `${id} ${values.time}` : id,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Frame = ({
    children,
    testID,
    minHeight,
    'aria-hidden': ariaHidden,
  }: PropsWithChildren<{
    testID?: string;
    minHeight?: number;
    'aria-hidden'?: boolean;
  }>) => (
    <div data-testid={testID} aria-hidden={ariaHidden} style={{ minHeight }}>
      {children}
    </div>
  );
  return {
    Skeleton: Frame,
    Button: Frame,
    NumberSizeableText: Frame,
    SizableText: Frame,
    Stack: Frame,
    XStack: Frame,
    YStack: Frame,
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
jest.mock('../../../components/PerpsBadges', () => ({
  StockMarketStatusBadge: ({
    stock,
    label,
    timeText,
  }: {
    stock?: IMarketStockInfo;
    label?: ReactNode;
    timeText?: string;
  }) =>
    stock ? (
      <>
        <button type="button">{label ?? 'Market closed'}</button>
        {timeText ? (
          <span data-testid="stock-status-time">{timeText}</span>
        ) : null}
      </>
    ) : null,
  StockSessionLabel: ({ session }: { session: string }) => (
    <span>{session}</span>
  ),
}));
let mockStockDetail: Partial<IMarketStockPublicDetail> | undefined;
let mockStockId = 'AAPL';
let mockPreview: IMarketStockDetailPreview | undefined;
let mockPriceMode: 'share' | 'token' = 'token';
jest.mock('../../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({
    stockId: mockStockId,
    stockPreview: mockPreview,
    stockDetail: mockStockDetail,
  }),
}));
let mockTitleQuote: IStockShareTitleQuote | undefined;
jest.mock('../../hooks/StockShareTitleQuoteContext', () => ({
  useStockShareTitleQuote: () => mockTitleQuote,
}));
let mockPriceSourceReady = true;
jest.mock('../../hooks/useStockPriceSource', () => ({
  useStockPriceSource: () => ({
    priceMode: mockPriceMode,
    isPriceSourceReady: mockPriceSourceReady,
    sharePriceAvailable: true,
    handlePriceModeChange: jest.fn(),
  }),
}));
let mockLoaded = false;
jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({
    tokenDetail: mockLoaded
      ? {
          price: '100',
          priceChange24hPercent: '1',
          stock: { subtitle: 'Apple', sourceLogoUri: '', isOpen: false },
        }
      : undefined,
  }),
}));

beforeEach(() => {
  mockPreview = undefined;
  mockTitleQuote = undefined;
  mockPriceMode = 'token';
  mockStockDetail = undefined;
  mockStockId = 'AAPL';
  mockPriceSourceReady = true;
  mockLoaded = false;
});
afterEach(() => jest.restoreAllMocks());

it('keeps header geometry while waiting for the initial price mode', () => {
  mockLoaded = true;
  mockPriceSourceReady = false;
  const { rerender } = render(<StockMobilePriceHeader />);
  const header = screen.getByTestId('stock-mobile-price-header');
  const statusRow = screen.getByTestId('stock-mobile-market-status-row');
  expect(statusRow.style.minHeight).toBe('16px');
  expect(screen.queryByText('100')).toBeNull();
  expect(screen.queryByText('Market closed')).toBeNull();

  mockPriceSourceReady = true;
  rerender(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-mobile-price-header')).toBe(header);
  expect(screen.getByTestId('stock-mobile-market-status-row')).toBe(statusRow);
  expect(statusRow.style.minHeight).toBe('16px');
  expect(screen.getByText('100')).toBeTruthy();
  expect(screen.getByText('Market closed')).toBeTruthy();
});

it('uses a share preview only for the share price mode', () => {
  mockLoaded = false;
  mockPriceSourceReady = true;
  mockPriceMode = 'share';
  mockPreview = {
    stockId: 'AAPL',
    symbol: 'AAPL',
    name: 'Apple',
    logoUrl: '',
    quote: { source: 'share', price: '123.45' },
  };
  const { rerender } = render(<StockMobilePriceHeader />);
  expect(screen.getByText('123.45').textContent).toBe('123.45');
  mockPriceMode = 'token';
  rerender(<StockMobilePriceHeader />);
  expect(screen.queryByText('123.45')).toBeNull();
});

it.each(['share', 'token'] as const)(
  'replaces the pending preview with the resolved %s price in the same header',
  (resolvedMode) => {
    mockPriceSourceReady = false;
    mockLoaded = true;
    mockPreview = {
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple',
      logoUrl: '',
      quote: { source: 'share', price: '123.45', priceChange24hPercent: '1.5' },
    };
    const { rerender } = render(<StockMobilePriceHeader />);
    const header = screen.getByTestId('stock-mobile-price-header');
    const statusRow = screen.getByTestId('stock-mobile-market-status-row');
    expect(screen.getByText('123.45')).toBeTruthy();
    expect(screen.getByText('1.5')).toBeTruthy();
    expect(
      screen.getByTestId('stock-mobile-share-price-preview-label').textContent,
    ).toBe('market.share_price · preview__action');
    expect(screen.queryByText('100')).toBeNull();
    expect(screen.queryByText('Market closed')).toBeNull();
    mockPriceSourceReady = true;
    mockPriceMode = resolvedMode;
    mockStockDetail = {
      price: '200',
      marketStatus: { isOpen: resolvedMode === 'share' },
    };
    rerender(<StockMobilePriceHeader />);
    expect(screen.getByTestId('stock-mobile-price-header')).toBe(header);
    expect(screen.getByTestId('stock-mobile-market-status-row')).toBe(
      statusRow,
    );
    expect(
      screen.getByText(resolvedMode === 'share' ? '200' : '100'),
    ).toBeTruthy();
    expect(screen.queryByText('123.45')).toBeNull();
    expect(
      screen.queryByTestId('stock-mobile-share-price-preview-label'),
    ).toBeNull();
  },
);

it.each([undefined, '2030-01-01T00:00:00Z'])(
  'lets an authoritative quote replace a preview regardless of its timestamp (%s)',
  (quoteUpdatedAt) => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2031-01-01T00:00:00Z'));
    mockPriceMode = 'share';
    mockStockId = `PREVIEW-${quoteUpdatedAt ?? 'missing'}`;
    mockPreview = {
      stockId: mockStockId,
      symbol: 'AAPL',
      name: 'Apple',
      logoUrl: '',
      quote: { source: 'share', price: '123.45', quoteUpdatedAt },
    };
    const { rerender, unmount } = render(<StockMobilePriceHeader />);
    expect(screen.getByText('123.45')).toBeTruthy();
    mockStockDetail = { price: '200', quoteUpdatedAt: '2029-01-01T00:00:00Z' };
    rerender(<StockMobilePriceHeader />);
    expect(screen.getByText('200')).toBeTruthy();
    expect(screen.queryByText('123.45')).toBeNull();
    unmount();
    render(<StockMobilePriceHeader />);
    expect(screen.getByText('200')).toBeTruthy();
  },
);

const SPLIT_QUOTE: IStockShareTitleQuote = {
  main: {
    price: '141.44',
    priceChangeValue: '0.22',
    priceChangePercent: '0.16',
    time: Date.parse('2026-12-21T21:00:00Z') / 1000,
  },
  latest: {
    price: '136.64',
    priceChangeValue: '-4.8',
    priceChangePercent: '-3.39',
    session: 'overnight',
    time: Date.parse('2026-12-22T06:52:00Z') / 1000,
    isCurrent: true,
  },
  isRegular: false,
  isClosed: false,
  isHalted: false,
  isCloseConfirmed: true,
  isMainPending: false,
  isLatestPending: false,
};

it('shows the last close and the newest trade of a share outside regular hours', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '141.44', marketStatus: { isOpen: true } };
  mockTitleQuote = SPLIT_QUOTE;
  const { rerender } = render(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-share-main-price').textContent).toBe(
    '141.44',
  );
  const row = screen.getByTestId('stock-share-latest-row');
  expect(row.textContent).toContain('136.64');
  expect(row.textContent).toContain('-4.8');
  // Both times are the viewer's own, so neither spells out the offset.
  expect(screen.getByTestId('stock-share-closed-at').textContent).toMatch(
    /\d{2}\/\d{2} \d{2}:\d{2}$/,
  );
  expect(screen.getByTestId('stock-share-latest-time').textContent).toMatch(
    /^\d{2}:\d{2}$/,
  );
  expect(screen.queryByTestId('stock-mobile-price-change-label')).toBeNull();

  // A settled trade is named by its own session and dated.
  const settled = {
    ...SPLIT_QUOTE.latest!,
    session: 'postMarket' as const,
    isCurrent: false,
  };
  mockTitleQuote = { ...SPLIT_QUOTE, latest: settled };
  rerender(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-share-latest-row').textContent).toContain(
    'postMarket',
  );
  // It still opens the trading hours.
  expect(screen.getByText('postMarket').closest('button')).toBeTruthy();
  expect(
    screen.getByTestId('stock-share-latest-time').textContent?.length,
  ).toBeGreaterThan(5);

  // A halt takes the session's place on the same line.
  mockTitleQuote = { ...SPLIT_QUOTE, latest: settled, isHalted: true };
  rerender(<StockMobilePriceHeader />);
  const haltedRow = screen.getByTestId('stock-share-latest-row').textContent;
  expect(haltedRow).toContain('Market closed');
  expect(haltedRow).not.toContain('postMarket');
  expect(screen.getAllByText('Market closed')).toHaveLength(1);
});

it('says on desktop only that the time of the newest trade is its last update', () => {
  const stock: IMarketStockInfo = {
    subtitle: 'NVIDIA',
    sourceLogoUri: '',
    isOpen: true,
  };
  render(
    <StockShareTitleDesktop
      quote={SPLIT_QUOTE}
      stock={stock}
      renderMainPrice={(price) => price}
    />,
  );
  expect(screen.getByTestId('stock-status-time').textContent).toMatch(
    /^market\.last_updated \d{2}:\d{2} /,
  );
  // The close says what its own time is.
  expect(screen.getByTestId('stock-share-closed-at').textContent).not.toContain(
    'market.last_updated',
  );
});

it('shows only the last close of a share while the market is closed', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '141.44', marketStatus: { isOpen: false } };
  mockTitleQuote = { ...SPLIT_QUOTE, isClosed: true };
  render(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-share-main-price').textContent).toBe(
    '141.44',
  );
  expect(screen.queryByTestId('stock-share-latest-row')).toBeNull();
  expect(screen.getByText('Market closed')).toBeTruthy();
});

it('holds the line of the newest trade while it loads', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '141.44', marketStatus: { isOpen: true } };
  mockTitleQuote = {
    ...SPLIT_QUOTE,
    latest: undefined,
    isLatestPending: true,
  };
  render(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-share-latest-row-pending')).toBeTruthy();
  expect(screen.queryByText('Market closed')).toBeNull();
});

it('holds the room of the move and the time of a close while they load', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '136.64', marketStatus: { isOpen: true } };
  mockTitleQuote = {
    ...SPLIT_QUOTE,
    main: { price: '141.44' },
    isMainPending: true,
  };
  const { rerender } = render(<StockMobilePriceHeader />);
  const pendingIds = [
    'stock-share-main-price-change-pending',
    'stock-share-closed-at-pending',
  ];
  pendingIds.forEach((id) => {
    // Screen readers skip the stand-in figures.
    const standIn = screen.getByTestId(id).firstElementChild;
    expect(standIn?.textContent).toBeTruthy();
    expect(standIn?.getAttribute('aria-hidden')).toBe('true');
  });
  // The stand-ins are as long as the text that replaces them.
  const standInLength = screen.getByTestId(pendingIds[1]).textContent?.length;
  expect(screen.queryByTestId('stock-share-closed-at')).toBeNull();
  expect(screen.getByTestId('stock-share-latest-row').textContent).toContain(
    '136.64',
  );

  mockTitleQuote = SPLIT_QUOTE;
  rerender(<StockMobilePriceHeader />);
  pendingIds.forEach((id) => expect(screen.queryByTestId(id)).toBeNull());
  expect(screen.getByTestId('stock-share-closed-at').textContent).toHaveLength(
    standInLength ?? 0,
  );

  // Nothing is held once the closes turn out not to have them.
  mockTitleQuote = { ...SPLIT_QUOTE, main: { price: '141.44' } };
  rerender(<StockMobilePriceHeader />);
  pendingIds.forEach((id) => expect(screen.queryByTestId(id)).toBeNull());
  expect(screen.queryByTestId('stock-share-closed-at')).toBeNull();
});

it('covers a price that is not known to be the close until the closes load', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '139.9', marketStatus: { isOpen: true } };
  const unconfirmed = {
    ...SPLIT_QUOTE,
    main: { price: '139.9', priceChangeValue: '-1.3' },
    isCloseConfirmed: false,
  };
  mockTitleQuote = { ...unconfirmed, isMainPending: true };
  const { rerender } = render(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-share-main-price-pending')).toBeTruthy();
  expect(
    screen.getByTestId('stock-share-main-price-change-pending'),
  ).toBeTruthy();
  expect(screen.queryByTestId('stock-share-main-price')).toBeNull();

  mockTitleQuote = SPLIT_QUOTE;
  rerender(<StockMobilePriceHeader />);
  expect(screen.queryByTestId('stock-share-main-price-pending')).toBeNull();
  expect(screen.getByTestId('stock-share-main-price').textContent).toBe(
    '141.44',
  );

  // Without closes to wait for, the quote's own price is the best there is.
  mockTitleQuote = { ...unconfirmed, isMainPending: false };
  rerender(<StockMobilePriceHeader />);
  expect(screen.getByTestId('stock-share-main-price').textContent).toBe(
    '139.9',
  );
});

it('names the session while nothing has traded in it', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '141.44', marketStatus: { isOpen: true } };
  mockTitleQuote = { ...SPLIT_QUOTE, latest: undefined };
  render(<StockMobilePriceHeader />);
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.queryByTestId('stock-share-latest-row-pending')).toBeNull();
});

it('works out the amount of a move reported only as a percentage', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '100', marketStatus: { isOpen: true } };
  mockTitleQuote = {
    ...SPLIT_QUOTE,
    main: { price: '100', priceChangePercent: '10' },
    latest: undefined,
    isRegular: true,
  };
  render(<StockMobilePriceHeader />);
  expect(
    screen.getByTestId('stock-share-main-price-change').textContent,
  ).toContain('9.09');
});

it('shows a move reported only as an amount', () => {
  mockPriceMode = 'share';
  mockStockDetail = { price: '100', marketStatus: { isOpen: true } };
  mockTitleQuote = {
    ...SPLIT_QUOTE,
    main: { price: '100', priceChangeValue: '-1.25' },
    latest: undefined,
    isRegular: true,
  };
  render(<StockMobilePriceHeader />);
  const { textContent } = screen.getByTestId('stock-share-main-price-change');
  expect(textContent).toContain('1.25');
  expect(textContent).not.toContain('(');
});

it('keeps the token price title when a share quote is also available', () => {
  mockLoaded = true;
  mockTitleQuote = SPLIT_QUOTE;
  render(<StockMobilePriceHeader />);
  expect(screen.getByText('100')).toBeTruthy();
  expect(screen.queryByTestId('stock-share-latest-row')).toBeNull();
});
