/** @jest-environment jsdom */
import { createContext, useContext, useMemo } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import { TradingHoursTrigger } from '.';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { US_MARKET_23X5_CONFIG } from '@onekeyhq/shared/src/utils/tradingHoursUtils.testFixtures';
import type { IMarketStockTradingHours } from '@onekeyhq/shared/types/marketV2';

let mockTradingHoursConfig: IMarketStockTradingHours | undefined =
  US_MARKET_23X5_CONFIG;
let mockMediaMd = false;
let mockDialogContent: ReactNode;

const legacyConfig: IMarketStockTradingHours = {
  ...US_MARKET_23X5_CONFIG,
  sessions: [
    ...US_MARKET_23X5_CONFIG.sessions.slice(0, 3),
    { ...US_MARKET_23X5_CONFIG.sessions[4], key: 'legacyOvernight' },
    US_MARKET_23X5_CONFIG.sessions[3],
    US_MARKET_23X5_CONFIG.sessions[5],
  ],
};

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en',
}));

jest.mock('react-intl', () => {
  // The redesign's own keys render their English source so assertions read
  // like the UI; every other key keeps rendering as its id.
  const enUS: Record<string, string> = jest.requireActual(
    '@onekeyhq/shared/src/locale/json/en_US.json',
  );
  return {
    useIntl: () => ({
      formatMessage: (
        { id }: { id: string },
        values?: Record<string, string | number>,
      ) => {
        if (!id.startsWith('market_trading_hours_')) {
          return id;
        }
        return (enUS[id] ?? id).replace(/\{(\w+)\}/g, (match, name: string) =>
          values && name in values ? String(values[name]) : match,
        );
      },
      formatDate: () => 'time',
    }),
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 1280, height: 800 }),
}));
let mockIntervalTick: (() => void) | undefined;
jest.mock('@onekeyhq/kit/src/hooks/useInterval', () => ({
  useInterval: (tick: () => void) => {
    mockIntervalTick = tick;
  },
}));
jest.mock('@onekeyhq/kit/src/views/Market/hooks/useMarketBasicConfig', () => ({
  useMarketBasicConfig: () => ({
    basicConfig: { stockTradingHours: { US: mockTradingHoursConfig } },
  }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isDesktop: true },
}));
jest.mock('@onekeyhq/components', () => {
  // A frame faded to opacity 0 is on screen for layout only, so the mock
  // leaves its content out and text queries see what a user would.
  const Frame = ({
    children: frameChildren,
    bg,
    left,
    opacity,
    testID,
    onPress,
    role,
    accessible,
    'aria-label': ariaLabel,
    'aria-valuenow': ariaValueNow,
  }: PropsWithChildren<{
    bg?: string;
    left?: string | number;
    role?: string;
    accessible?: boolean;
    'aria-label'?: string;
    'aria-valuenow'?: number;
    opacity?: number;
    testID?: string;
    onPress?: (event: unknown) => void;
  }>) => {
    const children = opacity === 0 ? null : frameChildren;
    return onPress ? (
      <button type="button" data-bg={bg} data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div
        data-bg={bg}
        data-left={left}
        data-testid={testID}
        role={role}
        data-accessible={accessible}
        aria-label={ariaLabel}
        aria-valuenow={ariaValueNow}
      >
        {children}
      </div>
    );
  };
  // Minimal stand-in for the disclosure: one item, a trigger that toggles
  // it, and content that stays mounted.
  const AccordionContext = createContext<{
    value?: string;
    onValueChange?: (value: string) => void;
  }>({});
  const Accordion = ({
    children,
    value,
    onValueChange,
  }: PropsWithChildren<{
    value?: string;
    onValueChange?: (value: string) => void;
  }>) => {
    const context = useMemo(
      () => ({ value, onValueChange }),
      [value, onValueChange],
    );
    return (
      <AccordionContext.Provider value={context}>
        {children}
      </AccordionContext.Provider>
    );
  };
  const AccordionItem = ({ children }: PropsWithChildren) => <>{children}</>;
  const AccordionTrigger = ({
    children,
    testID,
  }: PropsWithChildren<{ testID?: string }>) => {
    const { value, onValueChange } = useContext(AccordionContext);
    return (
      <button
        type="button"
        data-testid={testID}
        aria-expanded={Boolean(value)}
        onClick={() => onValueChange?.(value ? '' : 'schedule')}
      >
        {children}
      </button>
    );
  };
  Accordion.Item = AccordionItem;
  Accordion.Trigger = AccordionTrigger;
  Accordion.Content = Frame;
  return {
    Accordion,
    Stack: Frame,
    XStack: Frame,
    YStack: Frame,
    SizableText: Frame,
    Badge: Frame,
    Divider: () => null,
    Spinner: () => <span data-testid="trading-hours-loading" />,
    HeightTransition: ({
      children,
      hide,
    }: PropsWithChildren<{ hide?: boolean }>) => (hide ? null : children),
    Icon: () => null,
    Popover: ({
      renderContent,
      open,
    }: {
      renderContent: ReactNode;
      open?: boolean;
    }) => (
      <div data-testid="trading-hours-popover" data-open={open}>
        {renderContent}
      </div>
    ),
    Dialog: {
      show: ({ renderContent }: { renderContent: ReactNode }) => {
        mockDialogContent = renderContent;
      },
      Header: ({ children }: PropsWithChildren) => <>{children}</>,
    },
    ScrollView: Frame,
    useMedia: () => ({ md: mockMediaMd }),
  };
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-07T15:00:00Z'));
  mockTradingHoursConfig = US_MARKET_23X5_CONFIG;
});
afterEach(() => {
  jest.useRealTimers();
  mockMediaMd = false;
  mockDialogContent = undefined;
});

const stock = {
  title: 'AAPL',
  subtitle: 'Apple',
  source: 'ondo',
  sourceLogoUri: '',
  isUSListing: true,
  isOpen: true,
};
const renderPanel = (overrides = {}) =>
  render(
    <TradingHoursTrigger
      stock={{ ...stock, ...overrides }}
      renderTrigger={<span>status</span>}
    />,
  );
const FOOTNOTE =
  'Hours shown are for the underlying stock market. Stock tokens may trade 24/7 or on a different schedule.';
const sessionRowBg = () =>
  screen
    .getByTestId('trading-hours-session-row-content')
    .getAttribute('data-bg');

it('shows the server session, localized range, and regular-close countdown', () => {
  renderPanel();
  expect(
    screen.getByText(ETranslations.trading_hours_regular_market),
  ).toBeTruthy();
  expect(screen.getByText('22:30 – 04:59')).toBeTruthy();
  expect(screen.getByText('Regular trading ends in')).toBeTruthy();
  expect(screen.getByText('6h')).toBeTruthy();
  expect(screen.getByTestId('trading-hours-now-line')).toBeTruthy();
  expect(sessionRowBg()).toBe('$bgSuccess');
});

it('preserves the legacy schedule, including closure and halt descriptions', () => {
  mockTradingHoursConfig = legacyConfig;
  renderPanel();
  const trigger = screen.getByTestId('trading-hours-session-row');
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(trigger);
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText('All trading hours')).toBeTruthy();
  const list = within(screen.getByTestId('trading-hours-session-list'));
  US_MARKET_23X5_CONFIG.sessions.forEach(({ description }) => {
    expect(list.getByText(description)).toBeTruthy();
  });
  const closed = list.getByText(ETranslations.trading_hours_market_closed);
  const overnight = list.getByText(ETranslations.trading_hours_overnight);
  expect(
    overnight.compareDocumentPosition(closed) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    list.getByText(ETranslations.trading_hours_trading_halts),
  ).toBeTruthy();
  expect(screen.queryByTestId('trading-hours-daily-closure')).toBeNull();
});

it('shows the daily closure range before overnight and hides the inactive halt row', () => {
  jest.setSystemTime(new Date('2026-12-08T01:30:00Z'));
  renderPanel();
  fireEvent.click(screen.getByTestId('trading-hours-session-row'));

  const list = within(screen.getByTestId('trading-hours-session-list'));
  const titles: string[] = [
    ETranslations.trading_hours_pre_market,
    ETranslations.trading_hours_regular_market,
    ETranslations.trading_hours_post_market,
    ETranslations.trading_hours_market_closed,
    ETranslations.trading_hours_overnight,
  ];
  expect(
    list
      .getAllByText((text) => titles.includes(text))
      .map((row) => row.textContent),
  ).toEqual(titles);
  const closedRow = list
    .getByText(ETranslations.trading_hours_market_closed)
    .closest<HTMLElement>('[data-bg]');
  expect(closedRow?.getAttribute('data-bg')).toBe('$bgSubdued');
  const localTime = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  expect(closedRow?.textContent).toContain(
    `${localTime.format(new Date('2026-12-08T01:00:00Z'))} – ${localTime.format(new Date('2026-12-08T01:59:00Z'))}`,
  );
  expect(
    list.queryByText(ETranslations.trading_hours_trading_halts),
  ).toBeNull();
  expect(screen.getByText('30m')).toBeTruthy();
});

it('shows the current marker in the gray daily closure segment without a label or note', () => {
  jest.setSystemTime(new Date('2026-12-08T01:30:00Z'));
  renderPanel();
  expect(
    screen.getByText(ETranslations.trading_hours_market_closed),
  ).toBeTruthy();
  expect(
    screen.queryByText(ETranslations.label_market_awaiting_open),
  ).toBeNull();
  expect(screen.getByText('30m')).toBeTruthy();
  expect(
    screen.queryByText(US_MARKET_23X5_CONFIG.sessions[3].description),
  ).toBeNull();
  expect(sessionRowBg()).toBe('$bgSubdued');
  const closure = screen.getByTestId('trading-hours-daily-closure');
  expect(closure.getAttribute('data-bg')).toBe('$bgStrong');
  const markerPosition = () =>
    within(closure)
      .getByTestId('trading-hours-now-line')
      .closest('[data-left]')
      ?.getAttribute('data-left');
  expect(markerPosition()).toBe('50%');
  act(() => {
    jest.setSystemTime(new Date('2026-12-08T01:45:00Z'));
    mockIntervalTick?.();
  });
  expect(markerPosition()).toBe('75%');
  expect(
    within(screen.getByTestId('trading-hours-timeline')).queryByText(
      ETranslations.market_status_closed,
    ),
  ).toBeNull();
  expect(screen.getByText(FOOTNOTE)).toBeTruthy();
});

it.each(['ondo', 'xstock', 'bstock'])(
  'preserves the 24/7 explanation for %s during a closure',
  (source) => {
    mockTradingHoursConfig = legacyConfig;
    jest.setSystemTime(new Date('2026-12-08T01:30:00Z'));
    renderPanel({ source, isUSListing: undefined });
    expect(
      screen.getByText(ETranslations.trading_hours_closed_tradable_description),
    ).toBeTruthy();
    expect(screen.queryByText(FOOTNOTE)).toBeNull();
  },
);

it('shows a per-stock halt without losing the underlying session timeline', () => {
  renderPanel({ isPaused: true });
  expect(
    screen.getByText(ETranslations.trading_hours_trading_halts),
  ).toBeTruthy();
  expect(
    screen.getByText(US_MARKET_23X5_CONFIG.sessions[5].description),
  ).toBeTruthy();
  expect(screen.queryByTestId('trading-hours-countdown')).toBeNull();
  expect(sessionRowBg()).toBe('$bgSuccess');
  fireEvent.click(screen.getByTestId('trading-hours-session-row'));
  expect(
    within(screen.getByTestId('trading-hours-session-list')).getByText(
      ETranslations.trading_hours_trading_halts,
    ),
  ).toBeTruthy();
});

it('switches at the exact server boundary while the panel stays open', () => {
  jest.setSystemTime(new Date('2026-12-08T00:59:50Z'));
  renderPanel();
  expect(
    screen.getByText(ETranslations.trading_hours_post_market),
  ).toBeTruthy();
  act(() => jest.advanceTimersByTime(10_000));
  expect(
    screen.getByText(ETranslations.trading_hours_market_closed),
  ).toBeTruthy();
  expect(screen.getByText('1h')).toBeTruthy();
});

it('uses a fixed closure start across midnight and subsequent clock ticks', () => {
  mockTradingHoursConfig = {
    ...US_MARKET_23X5_CONFIG,
    validUntil: Date.parse('2026-12-07T09:00:00Z') / 1000,
    sessions: [
      {
        key: 'closed',
        description: 'Weekend',
        start: Date.parse('2026-12-05T01:00:00Z') / 1000,
        end: Date.parse('2026-12-07T02:00:00Z') / 1000,
      },
      {
        key: 'overnight',
        description: '10:00 – 16:59',
        start: Date.parse('2026-12-07T02:00:00Z') / 1000,
        end: Date.parse('2026-12-07T09:00:00Z') / 1000,
      },
    ],
  };
  jest.setSystemTime(new Date('2026-12-06T01:00:00Z'));
  renderPanel();
  expect(screen.getByText('Weekend')).toBeTruthy();
  expect(screen.queryByTestId('trading-hours-daily-closure')).toBeNull();
  const progress = () =>
    Number(
      screen
        .getByRole('progressbar', { name: ETranslations.market_status_closed })
        .getAttribute('aria-valuenow'),
    );
  expect(progress()).toBe(49);
  act(() => {
    jest.setSystemTime(new Date('2026-12-06T13:00:00Z'));
    mockIntervalTick?.();
  });
  expect(progress()).toBe(73);
});

it('does not display an invented schedule while config is missing or expired', () => {
  mockTradingHoursConfig = undefined;
  const { rerender } = renderPanel();
  expect(screen.getByTestId('trading-hours-loading')).toBeTruthy();
  mockTradingHoursConfig = {
    ...US_MARKET_23X5_CONFIG,
    validUntil: Date.now() / 1000,
  };
  rerender(
    <TradingHoursTrigger stock={stock} renderTrigger={<span>status</span>} />,
  );
  expect(screen.queryByTestId('trading-hours-panel')).toBeNull();
});

it('expires the schedule on its deadline even between minute ticks', () => {
  jest.setSystemTime(new Date('2026-12-08T01:59:50Z'));
  renderPanel();
  expect(screen.getByTestId('trading-hours-panel')).toBeTruthy();
  act(() => jest.advanceTimersByTime(10_000));
  expect(screen.getByTestId('trading-hours-loading')).toBeTruthy();
});

it('updates stock halt signals in an already-open mobile sheet', () => {
  mockMediaMd = true;
  const { rerender } = renderPanel();
  fireEvent.click(screen.getByRole('button'));
  render(<>{mockDialogContent}</>);
  expect(
    screen.getByText(ETranslations.trading_hours_regular_market),
  ).toBeTruthy();
  act(() =>
    rerender(
      <TradingHoursTrigger
        stock={{ ...stock, isPaused: true }}
        renderTrigger={<span>status</span>}
      />,
    ),
  );
  expect(
    screen.getByText(ETranslations.trading_hours_trading_halts),
  ).toBeTruthy();
  expect(screen.queryByTestId('trading-hours-countdown')).toBeNull();
});

it('opens no US trading hours for a non-US listing', () => {
  renderPanel({ isUSListing: false });
  expect(screen.getByText('status')).toBeTruthy();
  expect(screen.queryByTestId('trading-hours-panel')).toBeNull();
});

it('opens the desktop popover for a press received while loading', () => {
  render(
    <TradingHoursTrigger
      stock={stock}
      renderTrigger={<span>status</span>}
      defaultOpen
    />,
  );
  expect(
    screen.getByTestId('trading-hours-popover').getAttribute('data-open'),
  ).toBe('true');
});
