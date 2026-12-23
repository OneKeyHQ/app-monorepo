/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/RewardCenter/pages/SubsidyCenter/SubsidyRecords.test.tsx
*/
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { INoticeProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  SubsidyRecentRecords,
  SubsidyRecordsPaged,
  SubsidySummaryIssue,
} from './SubsidyRecords';
import { SubsidyTotalAmount } from './SubsidySummary';

import type {
  ISubsidyRecordRow,
  ISubsidySummaryView,
} from './subsidyRecordUtils';
import type { ISubsidyHistoryView, ISubsidyQuery } from './useSubsidyRecords';

const mockUseSubsidyHistoryPage: jest.Mock<
  ISubsidyQuery<ISubsidyHistoryView>,
  []
> = jest.fn();

const mockLoadMore = jest.fn();
const mockSetPageRows: jest.Mock<void, [ISubsidyRecordRow[] | undefined]> =
  jest.fn();
let mockPanelHeight = 400;
let mockLocale = 'en';
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => `${mockLocale}:${id}`,
  }),
}));
beforeEach(() => {
  mockLoadMore.mockClear();
  mockSetPageRows.mockClear();
  mockPanelHeight = 400;
  mockLocale = 'en';
});

jest.mock('@onekeyhq/components', () => {
  const Passthrough = ({ children }: { children?: ReactNode }) =>
    children ?? null;
  const Null = () => null;
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Container = ({
    testID,
    children,
    onLayout,
  }: {
    testID?: string;
    children?: ReactNode;
    onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void;
  }) => {
    const height = mockPanelHeight;
    useEffect(() => {
      onLayout?.({ nativeEvent: { layout: { height } } });
    }, [height, onLayout]);
    return <div data-testid={testID}>{children}</div>;
  };
  const Text = ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  );
  return {
    Button: ({
      testID,
      disabled,
      loading,
      onPress,
      children,
    }: {
      testID?: string;
      disabled?: boolean;
      loading?: boolean;
      onPress?: () => void;
      children?: ReactNode;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={Boolean(disabled || loading)}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Empty: Null,
    Icon: Null,
    IconButton: Null,
    Notice: ({ testID, title, action }: INoticeProps) => (
      <div data-testid={testID}>
        {title}
        <button
          type="button"
          data-testid={action?.primaryTestID}
          disabled={action?.isPrimaryLoading || action?.isPrimaryDisabled}
          onClick={action?.onPrimaryPress}
        >
          {action?.primary}
        </button>
      </div>
    ),
    // The symbol the formatter is given, then the raw amount.
    NumberSizeableText: ({
      children,
      formatterOptions,
    }: {
      children?: ReactNode;
      formatterOptions?: { currency?: string };
    }) => (
      <span data-testid="subsidy-amount">
        {formatterOptions?.currency}
        {children}
      </span>
    ),
    Page: Object.assign(Passthrough, {
      Header: Null,
      Body: Passthrough,
      Footer: Passthrough,
    }),
    Pagination: ({
      testID,
      total,
      onChange,
    }: {
      testID: string;
      total: number;
      onChange: (page: number) => void;
    }) => (
      <button type="button" data-testid={testID} onClick={() => onChange(2)}>
        {total}
      </button>
    ),
    ScrollView: ({ children }: { children: ReactNode }) => (
      <div data-testid="scroll-view">{children}</div>
    ),
    SizableText: Text,
    Skeleton: Object.assign(Null, {
      HeadingSm: Null,
      BodySm: Null,
    }),
    Stack: Container,
    XStack: Container,
    YStack: Container,
  };
});

// The user's display currency is CNY throughout.
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [
    { currencyMap: { usd: { unit: '$' }, cny: { unit: '¥' } } },
  ],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'cny', symbol: '¥' } }],
}));

jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));

jest.mock('./useSubsidyRecords', () => ({
  useBufferedSubsidyHistory: () => {
    const query = mockUseSubsidyHistoryPage();
    return {
      ...query,
      restart: query.reload,
      loadMore: mockLoadMore,
      needsManualLoad: false,
      setPageRows: mockSetPageRows,
    };
  },
  useSubsidyRecordsRefresh: () => undefined,
}));

const record: ISubsidyRecordRow = {
  id: 'tron_energy:attempt-1',
  icon: 'FlashOutline',
  titleId: ETranslations.subsidy_free_claim__title,
  networkId: 'tron--0x2b6653dc',
  createdAt: '2026-11-09T01:41:00.000Z',
  statusId: ETranslations.subsidy_claimed__title,
};

function historyQuery(
  data: Partial<ISubsidyHistoryView>,
  overrides: Partial<ISubsidyQuery<ISubsidyHistoryView>> = {},
): ISubsidyQuery<ISubsidyHistoryView> {
  return {
    data: {
      items: [record],
      isPartial: false,
      hasMore: false,
      total: 1,
      ...data,
    },
    isLoading: false,
    isError: false,
    isPreviousData: false,
    isFetching: false,
    isRefreshError: false,
    reload: jest.fn(),
    ...overrides,
  };
}

const PARTIAL_RETRY = 'subsidy-records-partial-retry';
const STALE_RETRY = 'subsidy-records-stale-retry';

const SUMMARY_RETRY = 'subsidy-summary-error-retry';

function summaryQuery(
  overrides: Partial<ISubsidyQuery<unknown>> = {},
): ISubsidyQuery<unknown> {
  return {
    data: { sponsorCost: { value: '1.2', currency: 'usd' } },
    isLoading: false,
    isError: false,
    isPreviousData: false,
    isFetching: false,
    isRefreshError: false,
    reload: jest.fn(),
    ...overrides,
  };
}

describe('SubsidySummaryIssue', () => {
  it('shows nothing while the totals are current', () => {
    render(<SubsidySummaryIssue query={summaryQuery()} />);
    expect(screen.queryByTestId(SUMMARY_RETRY)).toBeNull();
  });

  it('offers a retry when the totals failed to load', () => {
    const query = summaryQuery({ data: undefined, isError: true });
    render(<SubsidySummaryIssue query={query} />);
    fireEvent.click(screen.getByTestId(SUMMARY_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  // The totals on screen are from an earlier request: after a claim they do
  // not count it yet, so the failed refresh must not pass silently.
  it.each([false, true])(
    'offers a retry when the totals on screen could not be refreshed (compact: %s)',
    (compact) => {
      const query = summaryQuery({ isRefreshError: true });
      render(<SubsidySummaryIssue query={query} compact={compact} />);
      fireEvent.click(screen.getByTestId(SUMMARY_RETRY));
      expect(query.reload).toHaveBeenCalledTimes(1);
    },
  );

  it('holds the retry while the totals are being refreshed again', () => {
    const query = summaryQuery({ isRefreshError: true, isFetching: true });
    render(<SubsidySummaryIssue query={query} compact />);
    const retry = screen.getByTestId(SUMMARY_RETRY);
    expect(retry).toHaveProperty('disabled', true);
    fireEvent.click(retry);
    expect(query.reload).not.toHaveBeenCalled();
  });
});

describe('SubsidyTotalAmount', () => {
  function totalQuery(
    sponsorCost: ISubsidySummaryView['sponsorCost'],
  ): ISubsidyQuery<ISubsidySummaryView> {
    return summaryQuery({
      data: { sponsorCost, gaSettledCount: 1, tronAcceptedCount: 0 },
    }) as ISubsidyQuery<ISubsidySummaryView>;
  }

  it('shows the total with the symbol of the currency it was converted to', () => {
    render(
      <SubsidyTotalAmount
        query={totalQuery({ value: '91.63', currency: 'cny' })}
      />,
    );
    expect(screen.getByTestId('subsidy-amount').textContent).toBe('¥91.63');
  });

  // The server could not convert: the total is USD and must say so, not be
  // read as that many of the user's currency.
  it('shows a total the server left in USD with the dollar sign', () => {
    render(
      <SubsidyTotalAmount
        query={totalQuery({ value: '12.86', currency: 'usd' })}
      />,
    );
    expect(screen.getByTestId('subsidy-amount').textContent).toBe('$12.86');
  });

  it('shows the zero of a user without sponsored fees in their own currency', () => {
    render(<SubsidyTotalAmount query={totalQuery({ value: '0' })} />);
    expect(screen.getByTestId('subsidy-amount').textContent).toBe('¥0');
  });

  it('shows no amount while the total is unknown', () => {
    render(<SubsidyTotalAmount query={totalQuery(undefined)} />);
    expect(screen.queryByTestId('subsidy-amount')).toBeNull();
  });
});

describe('SubsidyRecentRecords', () => {
  // Rows can be in different currencies: a request the server could not
  // convert answers in USD next to rows an earlier one converted.
  it('shows each amount with the symbol of its own currency', () => {
    render(
      <SubsidyRecentRecords
        query={historyQuery({
          items: [
            {
              ...record,
              id: 'converted',
              statusId: undefined,
              amount: { value: '0.57', currency: 'cny' },
            },
            {
              ...record,
              id: 'fallback',
              statusId: undefined,
              amount: { value: '0.08', currency: 'usd' },
            },
          ],
        })}
      />,
    );
    expect(
      screen.getAllByTestId('subsidy-amount').map((node) => node.textContent),
    ).toEqual(['¥0.57', '$0.08']);
  });

  it('shows the wallet and account subtitle alongside the status', () => {
    render(
      <SubsidyRecentRecords
        query={historyQuery({
          items: [{ ...record, accountLabel: 'Vault · Savings' }],
        })}
      />,
    );
    expect(screen.getByText('Vault · Savings')).toBeTruthy();

    expect(screen.getByText(`en:${record.statusId}`)).toBeTruthy();
  });

  it('shows one date per local calendar day and keeps records in server order', () => {
    const first = new Date(2026, 10, 23, 23, 59);
    const second = new Date(2026, 10, 23, 0, 1);
    const third = new Date(2026, 10, 22, 23, 59);
    render(
      <SubsidyRecentRecords
        query={historyQuery({
          items: [first, second, third].map((date, i) => ({
            ...record,
            id: String(i),
            createdAt: date.toISOString(),
            accountLabel: `Wallet · Account ${i}`,
          })),
        })}
      />,
    );
    const labels = screen.getAllByText(/11\/(22|23)\/2026|Wallet · Account/);
    expect(labels.map((label) => label.textContent)).toEqual([
      '11/23/2026',
      'Wallet · Account 0',
      'Wallet · Account 1',
      '11/22/2026',
      'Wallet · Account 2',
    ]);
  });

  it('updates cached record titles and statuses when the locale changes', () => {
    const query = historyQuery({});
    const { rerender } = render(<SubsidyRecentRecords query={query} />);
    expect(
      screen.getByText(`en:${ETranslations.subsidy_free_claim__title}`),
    ).toBeTruthy();
    expect(
      screen.getByText(`en:${ETranslations.subsidy_claimed__title}`),
    ).toBeTruthy();
    mockLocale = 'zh';
    rerender(<SubsidyRecentRecords query={query} />);
    expect(
      screen.getByText(`zh:${ETranslations.subsidy_free_claim__title}`),
    ).toBeTruthy();
    expect(
      screen.getByText(`zh:${ETranslations.subsidy_claimed__title}`),
    ).toBeTruthy();
    expect(
      screen.queryByText(`en:${ETranslations.subsidy_free_claim__title}`),
    ).toBeNull();
  });
  it('offers no retry for a complete result', () => {
    render(<SubsidyRecentRecords query={historyQuery({})} />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    expect(screen.queryByTestId(PARTIAL_RETRY)).toBeNull();
  });

  it('keeps the loaded records and offers a retry for a partial result', () => {
    const query = historyQuery({ isPartial: true });
    render(<SubsidyRecentRecords query={query} />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    fireEvent.click(screen.getByTestId(PARTIAL_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  it('offers a retry for a partial result without records', () => {
    const query = historyQuery({ isPartial: true, items: [] });
    render(<SubsidyRecentRecords query={query} />);
    expect(screen.queryByTestId('subsidy-record-row')).toBeNull();
    fireEvent.click(screen.getByTestId(PARTIAL_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  it('holds the retry while a request is in flight', () => {
    const query = historyQuery({ isPartial: true }, { isFetching: true });
    render(<SubsidyRecentRecords query={query} />);
    const retry = screen.getByTestId(PARTIAL_RETRY);
    expect(retry).toHaveProperty('disabled', true);
    fireEvent.click(retry);
    expect(query.reload).not.toHaveBeenCalled();
  });

  it('keeps the records and offers a retry when their refresh failed', () => {
    const query = historyQuery({}, { isRefreshError: true });
    render(<SubsidyRecentRecords query={query} />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    fireEvent.click(screen.getByTestId(STALE_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  // An empty history, a claim, and a refresh that failed: the claim's record
  // exists, so "no history" would be wrong.
  it('does not report an empty result as no history when its refresh failed', () => {
    const query = historyQuery({ items: [] }, { isRefreshError: true });
    render(<SubsidyRecentRecords query={query} />);
    expect(
      screen.queryByText(`en:${ETranslations.subsidy_records_empty__msg}`),
    ).toBeNull();
    expect(
      screen.getByText(`en:${ETranslations.subsidy_records_failed__msg}`),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId(STALE_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });
});

describe('SubsidyRecordsPaged', () => {
  it('shows a retry notice above mobile records and reclaims its space after recovery', () => {
    const items = Array.from({ length: 3 }, (_, index) => ({
      ...record,
      id: String(index),
    }));
    const query = historyQuery({ items, total: 3 }, { isRefreshError: true });
    mockUseSubsidyHistoryPage.mockReturnValue(query);
    mockPanelHeight = 180;
    const { rerender } = render(<SubsidyRecordsPaged identity="user-1" />);
    const panel = screen.getByTestId('subsidy-records-panel');
    expect(panel.firstElementChild).toBe(
      screen.getByTestId('subsidy-records-stale'),
    );
    expect(
      screen.getByText(`en:${ETranslations.subsidy_records_failed__msg}`),
    ).toBeTruthy();
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(2);
    fireEvent.click(screen.getByTestId(STALE_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);

    mockUseSubsidyHistoryPage.mockReturnValue(
      historyQuery({ items, total: 3 }),
    );
    // Simulate the layout change when the retry row and its gap disappear.
    mockPanelHeight = 212;
    rerender(<SubsidyRecordsPaged identity="user-1" />);
    expect(screen.queryByTestId(STALE_RETRY)).toBeNull();
    expect(panel.children).toHaveLength(1);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(3);
    expect(screen.queryByTestId('subsidy-history-pagination')).toBeNull();
  });

  it.each([false, true])(
    'keeps the partial notice above records and prevents a second retry (compact: %s)',
    (compact) => {
      const query = historyQuery({ isPartial: true }, { isFetching: true });
      mockUseSubsidyHistoryPage.mockReturnValue(query);
      render(<SubsidyRecordsPaged compact={compact} identity="user-1" />);
      expect(
        screen.getByTestId('subsidy-records-panel').firstElementChild,
      ).toBe(screen.getByTestId('subsidy-records-partial'));
      const retry = screen.getByTestId(PARTIAL_RETRY);
      expect(retry).toHaveProperty('disabled', true);
      fireEvent.click(retry);
      expect(query.reload).not.toHaveBeenCalled();
    },
  );

  it('fills a mobile page across dates and repeats the split date on the next page', () => {
    // Two headings, one gap and three rows fit exactly.
    mockPanelHeight = 248;
    const items = [7, 6, 6, 6, 6].map((day, index) => ({
      ...record,
      id: String(index),
      accountLabel: `Account ${index}`,
      createdAt: new Date(2026, 11, day, 12).toISOString(),
    }));
    mockUseSubsidyHistoryPage.mockReturnValue(
      historyQuery({ items, total: items.length }),
    );
    render(<SubsidyRecordsPaged identity="user-1" />);
    const pager = screen.getByTestId('subsidy-history-pagination');
    expect(pager.textContent).toBe('2');
    expect(screen.queryByTestId('scroll-view')).toBeNull();
    expect(screen.getByText('12/07/2026')).toBeTruthy();
    expect(screen.getByText('12/06/2026')).toBeTruthy();
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(3);
    expect(screen.getByText('Account 2')).toBeTruthy();
    fireEvent.click(pager);
    expect(screen.queryByText('12/07/2026')).toBeNull();
    expect(screen.getByText('12/06/2026')).toBeTruthy();
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(2);
    expect(screen.getByText('Account 3')).toBeTruthy();
    expect(screen.getByText('Account 4')).toBeTruthy();
    expect(screen.queryByTestId('scroll-view')).toBeNull();
  });

  it('fills the last mobile page from the next batch before starting another page', () => {
    mockPanelHeight = 212;
    const items = Array.from({ length: 4 }, (_, index) => ({
      ...record,
      id: String(index),
      accountLabel: `Account ${index}`,
    }));
    mockUseSubsidyHistoryPage.mockReturnValue(
      historyQuery({
        items: items.slice(0, 2),
        hasMore: true,
        nextCursor: 'a',
      }),
    );
    const { rerender } = render(<SubsidyRecordsPaged identity="user-1" />);
    expect(mockLoadMore).toHaveBeenCalledTimes(1);
    mockUseSubsidyHistoryPage.mockReturnValue(
      historyQuery({ items, total: 4 }),
    );
    rerender(<SubsidyRecordsPaged identity="user-1" />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(3);
    expect(screen.getByText('Account 2')).toBeTruthy();
    fireEvent.click(screen.getByTestId('subsidy-history-pagination'));
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    expect(screen.getByText('Account 3')).toBeTruthy();
    expect(mockSetPageRows.mock.lastCall?.[0]).toEqual([items[3]]);
  });

  it('requests the next cursor when the first desktop batch is empty', () => {
    mockUseSubsidyHistoryPage.mockReturnValue(
      historyQuery({ items: [], hasMore: true, nextCursor: 'a' }),
    );
    render(<SubsidyRecordsPaged identity="user-a" compact />);
    expect(mockLoadMore).toHaveBeenCalledTimes(1);
  });

  it('fits all five desktop records without a pager or scrolling, then repaginates on resize', () => {
    const items = [7, 7, 7, 6, 6].map((day, index) => ({
      ...record,
      id: String(index),
      accountLabel: `Account ${index}`,
      createdAt: new Date(2026, 11, day, 12).toISOString(),
    }));
    mockUseSubsidyHistoryPage.mockReturnValue(
      historyQuery({ items, total: 5 }),
    );
    mockPanelHeight = 316;
    const panel = <SubsidyRecordsPaged compact identity="user-1" />;
    const { rerender } = render(panel);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(5);
    expect(
      screen.queryByTestId('subsidy-desktop-history-pagination'),
    ).toBeNull();
    expect(screen.queryByTestId('scroll-view')).toBeNull();
    // The poll is told which rows are on screen, page by page.
    const lastPageRowIds = () =>
      mockSetPageRows.mock.lastCall?.[0]?.map((row) => row.id);
    expect(lastPageRowIds()).toEqual(['0', '1', '2', '3', '4']);

    mockPanelHeight = 315;
    rerender(<SubsidyRecordsPaged compact identity="user-1" />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(4);
    expect(lastPageRowIds()).toEqual(['0', '1', '2', '3']);
    fireEvent.click(screen.getByTestId('subsidy-desktop-history-pagination'));
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    expect(lastPageRowIds()).toEqual(['4']);
    expect(screen.getByText('Account 4')).toBeTruthy();
    expect(screen.getByText('12/06/2026')).toBeTruthy();
    expect(screen.queryByTestId('scroll-view')).toBeNull();
  });

  it('offers no retry for a complete page', () => {
    mockUseSubsidyHistoryPage.mockReturnValue(historyQuery({}));
    render(<SubsidyRecordsPaged compact identity="user-1" />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    expect(screen.queryByTestId(PARTIAL_RETRY)).toBeNull();
  });

  it('keeps the loaded page and offers a retry for a partial page', () => {
    const query = historyQuery({ isPartial: true });
    mockUseSubsidyHistoryPage.mockReturnValue(query);
    render(<SubsidyRecordsPaged compact identity="user-1" />);
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    fireEvent.click(screen.getByTestId(PARTIAL_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  it('offers a single retry for a partial page without records', () => {
    const query = historyQuery({ isPartial: true, items: [] });
    mockUseSubsidyHistoryPage.mockReturnValue(query);
    render(<SubsidyRecordsPaged compact identity="user-1" />);
    expect(screen.getAllByTestId(PARTIAL_RETRY)).toHaveLength(1);
    fireEvent.click(screen.getByTestId(PARTIAL_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  // A second press would send the same page again, and the answer of the
  // later request replaces the earlier one even when it is the worse one.
  it('holds the retry of an empty partial page while a request is in flight', () => {
    const query = historyQuery(
      { isPartial: true, items: [] },
      { isFetching: true },
    );
    mockUseSubsidyHistoryPage.mockReturnValue(query);
    render(<SubsidyRecordsPaged compact identity="user-1" />);
    const retry = screen.getByTestId(PARTIAL_RETRY);
    expect(retry).toHaveProperty('disabled', true);
    fireEvent.click(retry);
    expect(query.reload).not.toHaveBeenCalled();
  });

  it('keeps the page and offers a retry when its refresh failed', () => {
    const query = historyQuery({}, { isRefreshError: true });
    mockUseSubsidyHistoryPage.mockReturnValue(query);
    render(<SubsidyRecordsPaged compact identity="user-1" />);
    expect(screen.getByTestId('subsidy-records-panel').firstElementChild).toBe(
      screen.getByTestId('subsidy-records-stale'),
    );
    expect(screen.getAllByTestId('subsidy-record-row')).toHaveLength(1);
    fireEvent.click(screen.getByTestId(STALE_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });

  it('offers a single retry instead of the empty state when the refresh of an empty page failed', () => {
    const query = historyQuery({ items: [] }, { isRefreshError: true });
    mockUseSubsidyHistoryPage.mockReturnValue(query);
    render(<SubsidyRecordsPaged compact identity="user-1" />);
    expect(screen.getAllByTestId(STALE_RETRY)).toHaveLength(1);
    fireEvent.click(screen.getByTestId(STALE_RETRY));
    expect(query.reload).toHaveBeenCalledTimes(1);
  });
});
