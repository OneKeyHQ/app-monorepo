/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import { US_MARKET_23X5_CONFIG } from '@onekeyhq/shared/src/utils/tradingHoursUtils.testFixtures';
import type { IMarketStockTradingHours } from '@onekeyhq/shared/types/marketV2';

import {
  StockSimpleChartTimeRangeSelect,
  useStockSimpleChartSelection,
} from './StockSimpleChartTimeRangeSelect';

let mockTradingHours: IMarketStockTradingHours | undefined;
const messages = jest.requireActual<
  NonNullable<ComponentProps<typeof IntlProvider>['messages']>
>('@onekeyhq/shared/src/locale/json/en_US.json');

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/components', () => ({
  Button: () => null,
  Icon: () => null,
  Select: ({
    items,
  }: {
    items: { value: string; labelComponent: ReactNode }[];
  }) =>
    items.map(({ value, labelComponent }) => (
      <div key={value}>{labelComponent}</div>
    )),
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock('../../../hooks/useMarketBasicConfig', () => ({
  useMarketBasicConfig: () => ({
    basicConfig: { stockTradingHours: { US: mockTradingHours } },
  }),
}));

describe('StockSimpleChartTimeRangeSelect', () => {
  it.each([0, 86_400])(
    'shows all session hours when the first overnight window is shifted by %s seconds',
    (overnightShift) => {
      const tradingHours = {
        ...US_MARKET_23X5_CONFIG,
        sessions: US_MARKET_23X5_CONFIG.sessions.map((session) =>
          session.key === 'overnight'
            ? {
                ...session,
                start: session.start + overnightShift,
                end: session.end + overnightShift,
              }
            : session,
        ),
      };
      render(
        <IntlProvider locale="en" messages={messages}>
          <StockSimpleChartTimeRangeSelect
            capsuleSession="overnight"
            height={32}
            onSessionChange={jest.fn()}
            session="overnight"
            testID="stock-chart-time-range"
            tradingHours={tradingHours}
          />
        </IntlProvider>,
      );

      expect(screen.getByText('Overnight').parentElement?.textContent).toBe(
        'Overnight21:00 – 04:00 ET',
      );
      expect(
        screen
          .getByText('21:00 – 04:00 ET')
          .compareDocumentPosition(screen.getByText('04:00 – 09:30 ET')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.getByText('Prev. 21:00 – 20:00 ET')).toBeTruthy();
    },
  );

  it('shows the previous-day label in simplified Chinese', () => {
    const chineseMessages = jest.requireActual<typeof messages>(
      '@onekeyhq/shared/src/locale/json/zh_CN.json',
    );
    render(
      <IntlProvider locale="zh-CN" messages={chineseMessages}>
        <StockSimpleChartTimeRangeSelect
          capsuleSession="fullHours"
          height={32}
          onSessionChange={jest.fn()}
          session="fullHours"
          testID="stock-chart-time-range"
          tradingHours={US_MARKET_23X5_CONFIG}
        />
      </IntlProvider>,
    );

    expect(screen.getByText('全部时段').parentElement?.textContent).toContain(
      '前日 21:00 – 20:00 ET',
    );
  });
});

function useStockSelection(
  ...args: Parameters<typeof useStockSimpleChartSelection>
) {
  const [
    priceMode,
    marketSession,
    sessionsSupported,
    stockId,
    quoteRequestedAt = Date.now(),
    stockEnteredAt,
    chartSelectionRef,
    tokenScopeKey,
  ] = args;
  return useStockSimpleChartSelection(
    priceMode,
    marketSession,
    sessionsSupported,
    stockId,
    quoteRequestedAt,
    stockEnteredAt,
    chartSelectionRef,
    tokenScopeKey,
  );
}

describe('useStockSimpleChartSelection', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-07T02:00:00Z'));
  });

  afterEach(() => {
    mockTradingHours = undefined;
    jest.restoreAllMocks();
  });

  it('opens a share on the full trading day', () => {
    const { result } = renderHook(() => useStockSelection('share'));
    expect(result.current).toMatchObject({
      range: '1D',
      session: 'fullHours',
      capsuleSession: 'fullHours',
      selectedRange: undefined,
    });
  });

  it('keeps naming the last session after a range is picked', () => {
    const { result } = renderHook(() => useStockSelection('share'));
    act(() => result.current.selectSession('preMarket'));
    expect(result.current).toMatchObject({
      range: '1D',
      session: 'preMarket',
      capsuleSession: 'preMarket',
    });

    act(() => result.current.selectRange('1M'));
    expect(result.current).toMatchObject({
      range: '1M',
      session: undefined,
      capsuleSession: 'preMarket',
      selectedRange: '1M',
    });

    // Returning to the capsule restores that session, not the default.
    act(() => result.current.selectSession(result.current.capsuleSession));
    expect(result.current).toMatchObject({
      range: '1D',
      session: 'preMarket',
      selectedRange: undefined,
    });
  });

  it('opens on overnight while the market is in overnight', () => {
    const { result } = renderHook(() =>
      useStockSelection('share', 'OVERNIGHT'),
    );
    expect(result.current).toMatchObject({
      range: '1D',
      session: 'overnight',
      capsuleSession: 'overnight',
    });
  });

  it('keeps the entry default after the market moves on', () => {
    const { result, rerender } = renderHook(
      ({ marketSession }: { marketSession?: string }) =>
        useStockSelection('share', marketSession),
      { initialProps: { marketSession: 'OVERNIGHT' } },
    );
    rerender({ marketSession: 'PRE_MARKET' });
    expect(result.current).toMatchObject({
      session: 'overnight',
      capsuleSession: 'overnight',
    });
  });

  it('uses the first loaded market session when the quote is pending on entry', () => {
    const { result, rerender } = renderHook(
      ({ marketSession }: { marketSession?: string }) =>
        useStockSelection('share', marketSession),
      { initialProps: {} as { marketSession?: string } },
    );
    rerender({ marketSession: 'OVERNIGHT' });
    expect(result.current.session).toBe('overnight');
    rerender({ marketSession: 'PRE_MARKET' });
    expect(result.current.session).toBe('overnight');
  });

  it.each([
    ['2026-12-07T02:00:00Z', 'REGULAR', 'overnight'],
    ['2026-12-07T09:00:00Z', 'OVERNIGHT', 'fullHours'],
  ] as const)(
    'uses the entry schedule at %s even after a cached %s quote',
    (entryTime, cachedSession, expectedSession) => {
      const enteredAt = Date.parse(entryTime);
      jest.spyOn(Date, 'now').mockReturnValue(enteredAt);
      const { result, rerender } = renderHook(() =>
        useStockSelection(
          'share',
          cachedSession,
          true,
          'NVDA',
          enteredAt - 60_000,
        ),
      );
      mockTradingHours = US_MARKET_23X5_CONFIG;
      rerender();
      expect(result.current.session).toBe(expectedSession);
    },
  );

  it('recomputes the entry default when switching tickers in place', () => {
    const now = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-12-07T08:59:00Z'));
    mockTradingHours = US_MARKET_23X5_CONFIG;
    const { result, rerender } = renderHook(
      ({ stockId }) => useStockSelection('share', undefined, true, stockId),
      { initialProps: { stockId: 'META' } },
    );
    expect(result.current.session).toBe('overnight');
    now.mockReturnValue(Date.parse('2026-12-07T09:01:00Z'));
    rerender({ stockId: 'META' });
    expect(result.current.session).toBe('overnight');
    rerender({ stockId: 'GOOG' });
    expect(result.current.session).toBe('fullHours');
  });

  it.each([
    ['2026-12-07T02:00:00Z', 'overnight'],
    ['2026-12-07T09:00:00Z', 'fullHours'],
    ['2026-12-08T01:00:00Z', 'fullHours'],
  ] as const)(
    'uses the exchange session at entry when the schedule loads after %s',
    (enteredAt, expected) => {
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue(Date.parse(enteredAt));
      const { result, rerender } = renderHook(() => useStockSelection('share'));
      now.mockReturnValue(Date.parse(enteredAt) + 60_000);
      mockTradingHours = US_MARKET_23X5_CONFIG;
      rerender();
      expect(result.current.session).toBe(expected);
    },
  );

  it('keeps a picked selection when the market moves on', () => {
    const { result, rerender } = renderHook(
      ({ marketSession }: { marketSession?: string }) =>
        useStockSelection('share', marketSession),
      { initialProps: { marketSession: 'OVERNIGHT' } },
    );
    // A range picked from the default still names the default's session.
    act(() => result.current.selectRange('1W'));
    expect(result.current).toMatchObject({
      range: '1W',
      session: undefined,
      capsuleSession: 'overnight',
    });
    rerender({ marketSession: 'REGULAR' });
    expect(result.current).toMatchObject({
      range: '1W',
      capsuleSession: 'overnight',
    });
  });

  it('restores a manual selection within the same visit, but resets on re-entry', () => {
    const firstVisitRef = {};
    const first = renderHook(() =>
      useStockSelection(
        'share',
        'PRE_MARKET',
        true,
        'GOOGL',
        Date.now(),
        Date.now(),
        firstVisitRef,
      ),
    );
    expect(first.result.current.session).toBe('fullHours');
    act(() => first.result.current.selectSession('overnight'));
    expect(first.result.current.session).toBe('overnight');
    first.unmount();

    // Switching Simple <-> Pro remounts the chart within the same page visit.
    const sameVisit = renderHook(() =>
      useStockSelection(
        'share',
        'PRE_MARKET',
        true,
        'GOOGL',
        Date.now(),
        Date.now(),
        firstVisitRef,
      ),
    );
    expect(sameVisit.result.current.session).toBe('overnight');
    sameVisit.unmount();

    // Leaving and re-entering the stock page starts a new visit and uses the
    // default rule for the current session instead of the previous manual pick.
    const nextVisitRef = {};
    const nextVisit = renderHook(() =>
      useStockSelection(
        'share',
        'PRE_MARKET',
        true,
        'GOOGL',
        Date.now(),
        Date.now(),
        nextVisitRef,
      ),
    );
    expect(nextVisit.result.current.session).toBe('fullHours');
  });

  it('resets a manual selection when switching to a new visit ref during pre-market', () => {
    const preMarketTime = Date.parse('2026-12-07T09:00:00Z');
    jest.spyOn(Date, 'now').mockReturnValue(preMarketTime);
    mockTradingHours = US_MARKET_23X5_CONFIG;
    const visitOneRef = {};
    const { result, rerender } = renderHook(
      ({ selectionRef }: { selectionRef: Record<string, never> }) =>
        useStockSelection(
          'share',
          'PRE_MARKET',
          true,
          'GOOGL',
          preMarketTime,
          preMarketTime,
          selectionRef,
        ),
      { initialProps: { selectionRef: visitOneRef } },
    );
    expect(result.current.session).toBe('fullHours');
    act(() => result.current.selectSession('overnight'));
    expect(result.current.session).toBe('overnight');

    rerender({ selectionRef: {} });
    expect(result.current.session).toBe('fullHours');
  });

  it.each(['PRE_MARKET', 'REGULAR', 'POST_MARKET', 'CLOSED', undefined])(
    'opens on all sessions while the market is %s',
    (marketSession) => {
      const { result } = renderHook(() =>
        useStockSelection('share', marketSession),
      );
      expect(result.current.session).toBe('fullHours');
    },
  );

  it('returns a token 1H to the capsule session on the share price', () => {
    const { result, rerender } = renderHook(
      ({ priceMode }: { priceMode: 'share' | 'token' }) =>
        useStockSelection(priceMode, 'REGULAR'),
      { initialProps: { priceMode: 'token' } },
    );
    act(() => result.current.selectRange('1H'));
    expect(result.current).toMatchObject({ range: '1H', selectedRange: '1H' });
    rerender({ priceMode: 'share' });
    expect(result.current).toMatchObject({
      range: '1D',
      session: 'fullHours',
      selectedRange: undefined,
    });
    // The token price still has its 1H.
    rerender({ priceMode: 'token' });
    expect(result.current).toMatchObject({ range: '1H', selectedRange: '1H' });
  });

  it('returns a token 1H to the share default session of the market', () => {
    const { result, rerender } = renderHook(
      ({ priceMode }: { priceMode: 'share' | 'token' }) =>
        useStockSelection(priceMode, 'OVERNIGHT'),
      { initialProps: { priceMode: 'token' } },
    );
    act(() => result.current.selectRange('1H'));
    rerender({ priceMode: 'share' });
    expect(result.current).toMatchObject({
      range: '1D',
      session: 'overnight',
    });
  });

  it('maps a token All to the share 5Y rather than a session', () => {
    const { result, rerender } = renderHook(
      ({ priceMode }: { priceMode: 'share' | 'token' }) =>
        useStockSelection(priceMode, 'REGULAR'),
      { initialProps: { priceMode: 'token' } },
    );
    act(() => result.current.selectRange('All'));
    rerender({ priceMode: 'share' });
    expect(result.current).toMatchObject({
      range: '5Y',
      session: undefined,
      selectedRange: '5Y',
    });
  });

  it('keeps a listing without sessions on its trading-day ranges', () => {
    // A Hong Kong share still reports the US market session.
    const { result } = renderHook(() =>
      useStockSelection('share', 'PRE_MARKET', false),
    );
    expect(result.current).toMatchObject({
      range: '1D',
      session: undefined,
      selectedRange: '1D',
      showsSessions: false,
      chartRanges: ['1H', '1D', '1W', '1M', '1Y', '5Y'],
    });
    act(() => result.current.selectRange('1H'));
    expect(result.current).toMatchObject({ range: '1H', session: undefined });
  });

  it('reads a session as the plain 1D range on the token price', () => {
    const { result } = renderHook(() => useStockSelection('token'));
    expect(result.current).toMatchObject({
      range: '1D',
      session: undefined,
      selectedRange: '1D',
    });
  });

  it('scopes auto-fallback and non-stock manual selections to tokenScopeKey', () => {
    const visitRef: {
      current?: {
        range: '1H' | '1D' | '1W' | '1M' | '1Y' | '5Y' | 'All';
        lastSession:
          | 'overnight'
          | 'preMarket'
          | 'regular'
          | 'postMarket'
          | 'fullHours';
        tokenScopeKey?: string;
        isAutoFallback?: boolean;
      };
    } = {};

    // Stock variant auto-fallback does not block another variant of the same stock.
    const stockHook = renderHook(
      ({ tokenScopeKey }: { tokenScopeKey: string }) =>
        useStockSelection(
          'token',
          'REGULAR',
          true,
          'AAPL',
          undefined,
          undefined,
          visitRef,
          tokenScopeKey,
        ),
      { initialProps: { tokenScopeKey: 'sol--101|0xvarA|false' } },
    );
    act(() => stockHook.result.current.selectAutoFallbackRange('1W'));
    expect(stockHook.result.current.hasExplicitSelection).toBe(true);
    stockHook.rerender({ tokenScopeKey: 'evm--1|0xvarB|false' });
    expect(stockHook.result.current.hasExplicitSelection).toBe(false);
    expect(stockHook.result.current.range).toBe('1D');

    // Non-stock DEX token preserves manual selection across remount via ref,
    // and resets when tokenScopeKey changes.
    const dexRef: typeof visitRef = {};
    const dexFirst = renderHook(() =>
      useStockSelection(
        'token',
        undefined,
        false,
        undefined,
        undefined,
        undefined,
        dexRef,
        'sol--101|0xdexA|false',
      ),
    );
    act(() => dexFirst.result.current.selectRange('1H'));
    dexFirst.unmount();

    const dexRemount = renderHook(
      ({ tokenScopeKey }: { tokenScopeKey: string }) =>
        useStockSelection(
          'token',
          undefined,
          false,
          undefined,
          undefined,
          undefined,
          dexRef,
          tokenScopeKey,
        ),
      { initialProps: { tokenScopeKey: 'sol--101|0xdexA|false' } },
    );
    expect(dexRemount.result.current.range).toBe('1H');
    expect(dexRemount.result.current.hasExplicitSelection).toBe(true);

    dexRemount.rerender({ tokenScopeKey: 'sol--101|0xdexB|false' });
    expect(dexRemount.result.current.range).toBe('1D');
    expect(dexRemount.result.current.hasExplicitSelection).toBe(false);
  });
});
