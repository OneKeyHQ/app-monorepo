/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { CalendarPanelPopover } from './CalendarPanelPopover';

import type { ICalendarPanelSubmitPayload } from './CalendarPanelPopover';

interface IMockPressableProps {
  children?: ReactNode;
  onPress?: () => void;
  testID?: string;
}

interface IMockPopoverProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  renderTrigger: ReactElement<IMockPressableProps>;
  renderContent: (props: { closePopover: () => void }) => ReactNode;
}

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    locale: 'en-US',
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({
    formatDate: (date: Date) =>
      [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('/'),
    formatMonth: (date: Date) => `${date.getFullYear()}/${date.getMonth() + 1}`,
  }),
}));

// Every `@onekeyhq/components` path resolves to this one mock.
jest.mock('@onekeyhq/components', () => {
  const { cloneElement, useState } =
    jest.requireActual<typeof import('react')>('react');
  const Pressable = ({ children, onPress, testID }: IMockPressableProps) =>
    onPress ? (
      <button data-testid={testID} onClick={onPress} type="button">
        {children}
      </button>
    ) : (
      <span data-testid={testID}>{children}</span>
    );
  function Popover({
    open,
    onOpenChange,
    renderTrigger,
    renderContent,
  }: IMockPopoverProps) {
    const [isOpenInside, setIsOpenInside] = useState(false);
    const setOpen = (nextOpen: boolean) => {
      setIsOpenInside(nextOpen);
      onOpenChange?.(nextOpen);
    };
    return (
      <span>
        {cloneElement(renderTrigger, { onPress: () => setOpen(true) })}
        {(open ?? isOpenInside)
          ? renderContent({ closePopover: () => setOpen(false) })
          : null}
      </span>
    );
  }
  return {
    Button: Pressable,
    Icon: () => null,
    IconButton: Pressable,
    Popover,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Stack: Pressable,
    TabBarItem: Pressable,
    XStack: Pressable,
    YStack: Pressable,
  };
});

const CHART_TIMEZONE = 'Asia/Shanghai';
// 2026-12-03 11:00 in the chart's time zone.
const NOW = Date.UTC(2026, 11, 3, 3) / 1000;
// Daily candles open at 08:00 there.
const CHART_RANGE = {
  from: Date.UTC(2026, 6, 18) / 1000,
  to: Date.UTC(2026, 11, 3) / 1000,
};

function chartTime(day: number, hours = 0, minutes = 0) {
  return Date.UTC(2026, 11, day, hours - 8, minutes) / 1000;
}

function press(testID: string) {
  act(() => {
    fireEvent.click(screen.getByTestId(testID));
  });
}

function openTimeRange(getInitialTimeRange?: () => typeof CHART_RANGE) {
  const onSubmit = jest.fn<void, [ICalendarPanelSubmitPayload]>();
  render(
    <CalendarPanelPopover
      chartTimezone={CHART_TIMEZONE}
      getInitialTimeRange={getInitialTimeRange}
      onSubmit={onSubmit}
    />,
  );
  press('trading-view-native-calendar-trigger');
  press('trading-view-calendar-panel-timeRange');
  return onSubmit;
}

function getRangeDates() {
  return ['start', 'end'].map(
    (field) =>
      screen.getByTestId(`trading-view-calendar-range-${field}-date`)
        .textContent,
  );
}

describe('CalendarPanelPopover time range', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW * 1000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens on the range the chart shows and stays there when nothing is picked', () => {
    const onSubmit = openTimeRange(() => CHART_RANGE);

    expect(getRangeDates()).toEqual(['2026/07/18', '2026/12/03']);
    expect(screen.getAllByText('08:00')).toHaveLength(2);

    // Paging the calendar picks nothing.
    press('trading-view-calendar-previous-month');
    press('trading-view-calendar-submit');

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('trading-view-calendar-submit')).toBeNull();
  });

  it('starts the picked days at midnight', () => {
    const onSubmit = openTimeRange(() => CHART_RANGE);

    press('trading-view-calendar-day-2026-12-01');
    press('trading-view-calendar-day-2026-12-02');
    expect(getRangeDates()).toEqual(['2026/12/01', '2026/12/02']);
    press('trading-view-calendar-submit');

    expect(onSubmit).toHaveBeenCalledWith({
      panel: 'timeRange',
      from: chartTime(1),
      to: chartTime(2),
    });
  });

  it('keeps the end of the chart range when only the start is picked', () => {
    const onSubmit = openTimeRange(() => CHART_RANGE);

    press('trading-view-calendar-day-2026-12-01');
    press('trading-view-calendar-submit');

    expect(onSubmit).toHaveBeenCalledWith({
      panel: 'timeRange',
      from: chartTime(1),
      to: CHART_RANGE.to,
    });
  });

  it('keeps a time set by hand when its day is picked afterwards', () => {
    const onSubmit = openTimeRange(() => CHART_RANGE);

    // The start time opens its own list of times.
    act(() => {
      fireEvent.click(screen.getAllByText('08:00')[0]);
    });
    act(() => {
      fireEvent.click(screen.getByText('09:30'));
    });
    press('trading-view-calendar-range-start-date');
    press('trading-view-calendar-day-2026-12-01');
    press('trading-view-calendar-submit');

    expect(onSubmit).toHaveBeenCalledWith({
      panel: 'timeRange',
      from: chartTime(1, 9, 30),
      to: CHART_RANGE.to,
    });
  });

  it('opens on today without a chart range and goes to that day', () => {
    const onSubmit = openTimeRange();

    expect(getRangeDates()).toEqual(['2026/12/03', '2026/12/03']);
    press('trading-view-calendar-submit');

    expect(onSubmit).toHaveBeenCalledWith({
      panel: 'timeRange',
      from: chartTime(3),
      to: chartTime(4),
    });
  });
});
