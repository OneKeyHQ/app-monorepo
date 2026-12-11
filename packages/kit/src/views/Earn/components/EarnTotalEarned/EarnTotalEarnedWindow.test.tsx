/** @jest-environment jsdom */
/* cspell:ignore hoverable */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IEarnEarningsPeriod } from '@onekeyhq/shared/types/earn/portfolioEarnings';

import { EarnEarningsPeriodProvider } from './EarnEarningsPeriodContext';
import { EarnTotalEarnedValue } from './EarnTotalEarnedValue';
import {
  EarnTotalEarnedTestIDs,
  EarnTotalEarnedWindow,
} from './EarnTotalEarnedWindow';

import type { IEarnTotalEarnedData } from './earnTotalEarned.utils';

let mockHideValue = false;
let mockIsDesktopDesign = true;
let mockIsFocused = true;
const mockPopoverProps: Array<Record<string, unknown>> = [];

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
    ...props
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    'aria-expanded'?: boolean;
  }) => (
    <div
      data-testid={testID}
      role={role}
      aria-expanded={props['aria-expanded']}
    >
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({
      children,
      testID,
      color,
      size,
    }: {
      children?: ReactNode;
      testID?: string;
      color?: string;
      size?: string;
    }) => (
      <span data-testid={testID} data-color={color} data-size={size}>
        {children}
      </span>
    ),
    IconButton: ({
      onPress,
      testID,
      'aria-label': label,
    }: {
      onPress?: () => void;
      testID?: string;
      'aria-label'?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        aria-label={label}
        onClick={onPress}
      />
    ),
    SegmentControl: ({
      value,
      options,
      onChange,
      size,
    }: {
      value: string;
      options: { label: string; value: string; testID?: string }[];
      onChange: (value: string) => void;
      size?: string;
    }) => (
      <div data-testid="period-switch" data-size={size}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            data-testid={option.testID}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    ),
    Tooltip: ({
      renderTrigger,
      renderContent,
      placement,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
      placement?: string;
    }) => (
      <div data-testid="tooltip" data-placement={placement}>
        {renderTrigger}
        <div data-testid="tooltip-content">{renderContent}</div>
      </div>
    ),
    Popover: (props: {
      title?: string;
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => {
      mockPopoverProps.push(props);
      const { open, onOpenChange, renderTrigger, renderContent } = props;
      return (
        <>
          <button
            type="button"
            data-testid="popover-trigger"
            onClick={() => onOpenChange?.(!open)}
          >
            {renderTrigger}
          </button>
          {open ? (
            <div data-testid="popover-panel">
              {renderContent}
              <button
                type="button"
                aria-label="outside"
                data-testid="popover-outside"
                onClick={() => onOpenChange?.(false)}
              />
            </div>
          ) : null}
        </>
      );
    },
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => mockIsDesktopDesign,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
jest.mock('../desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));

function accountData(
  overrides: Partial<IEarnTotalEarnedData> = {},
): IEarnTotalEarnedData {
  return {
    unit: { currency: '$' },
    sources: ['yield', 'rewards'],
    periods: {
      '7d': { total: '0.07', yield: '0.07', rewards: '0', loanInterest: '0' },
      '30d': {
        total: '0.31',
        yield: '0.28',
        rewards: '0.03',
        loanInterest: '0',
      },
      '365d': {
        total: '1.21',
        yield: '1.09',
        rewards: '0.12',
        loanInterest: '0',
      },
      all: {
        total: '1.553180214377',
        yield: '1.40125043119',
        rewards: '0.170613902554',
        loanInterest: '0',
      },
    },
    ...overrides,
  };
}

function positionData(): IEarnTotalEarnedData {
  return {
    unit: { tokenSymbol: 'U' },
    sources: ['yield', 'rewards'],
    periods: {
      '7d': {
        total: '0.00343021311',
        yield: '0.00294021311',
        rewards: '0.00049',
        loanInterest: '0',
      },
      '30d': {
        total: '0.0147',
        yield: '0.0126',
        rewards: '0.0021',
        loanInterest: '0',
      },
      '365d': {
        total: '0.0398',
        yield: '0.03449',
        rewards: '0.00531',
        loanInterest: '0',
      },
      all: {
        total: '0.040550118302',
        yield: '0.035240118302',
        rewards: '0.00531',
        loanInterest: '0',
      },
    },
  };
}

const lastPopoverProps = () => mockPopoverProps[mockPopoverProps.length - 1];
const figure = () => screen.getByTestId(EarnTotalEarnedTestIDs.figure);
const pressedPeriod = (period: IEarnEarningsPeriod) =>
  screen
    .getByTestId(EarnTotalEarnedTestIDs.period(period))
    .getAttribute('aria-pressed');

beforeEach(() => {
  mockHideValue = false;
  mockIsDesktopDesign = true;
  mockIsFocused = true;
  mockPopoverProps.length = 0;
});

describe('EarnTotalEarnedWindow', () => {
  it('opens on a press at All, anchored under the figure, and closes on a press outside (D)', () => {
    render(
      <EarnTotalEarnedWindow data={accountData()}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    expect(screen.queryByTestId('popover-panel')).toBeNull();
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.trigger).getAttribute('role'),
    ).toBe('button');

    fireEvent.click(screen.getByTestId('popover-trigger'));

    expect(figure().textContent).toBe('+$1.55');
    expect(figure().getAttribute('data-color')).toBe('$textSuccess');
    expect(figure().getAttribute('data-size')).toBe('$headingXl');
    expect(screen.getByTestId('period-switch').getAttribute('data-size')).toBe(
      'medium',
    );
    expect(pressedPeriod('all')).toBe('true');
    expect(pressedPeriod('7d')).toBe('false');
    expect(screen.queryByTestId(EarnTotalEarnedTestIDs.close)).toBeNull();
    expect(lastPopoverProps()).toMatchObject({
      placement: 'bottom-start',
      nativePresentation: 'sheet',
      showHeader: false,
      floatingPanelProps: { w: 240 },
    });
    // Opened by a press, not by hovering
    expect(lastPopoverProps().hoverable).toBeUndefined();

    fireEvent.click(screen.getByTestId('popover-outside'));
    expect(screen.queryByTestId('popover-panel')).toBeNull();
  });

  it('names the periods 1W, 1M, 1Y and All', () => {
    render(
      <EarnTotalEarnedWindow data={accountData()}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(
      screen
        .getAllByRole('button', { pressed: false })
        .map((button) => button.textContent)
        .filter(Boolean),
    ).toEqual(['market.1w', 'market.1m', 'market.1y']);
    expect(screen.getByRole('button', { pressed: true }).textContent).toBe(
      'global.all',
    );
  });

  it('lists Yield and Rewards for a figure with both, a source at zero as a plain +$0.00', () => {
    render(
      <EarnTotalEarnedWindow data={accountData()}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));

    const yieldRow = screen.getByTestId(EarnTotalEarnedTestIDs.row('yield'));
    const rewardsRow = screen.getByTestId(
      EarnTotalEarnedTestIDs.row('rewards'),
    );
    expect(yieldRow.textContent).toBe('earn.yield+$1.40');
    expect(rewardsRow.textContent).toBe('referral_earnings__title+$0.17');
    expect(
      screen.queryByTestId(EarnTotalEarnedTestIDs.row('loanInterest')),
    ).toBeNull();

    fireEvent.click(screen.getByTestId(EarnTotalEarnedTestIDs.period('7d')));

    expect(figure().textContent).toBe('+$0.07');
    expect(pressedPeriod('7d')).toBe('true');
    expect(rewardsRow.textContent).toBe('referral_earnings__title+$0.00');
    const rewardsValue = rewardsRow.querySelectorAll('span')[1];
    expect(rewardsValue.getAttribute('data-color')).toBe('$text');
  });

  it('shows the figure alone for a single source', () => {
    render(
      <EarnTotalEarnedWindow data={accountData({ sources: ['yield'] })}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(figure().textContent).toBe('+$1.55');
    expect(
      screen.queryByTestId(EarnTotalEarnedTestIDs.row('yield')),
    ).toBeNull();
  });

  it('shows the figure alone while a source has no name to list it under', () => {
    render(
      <EarnTotalEarnedWindow
        data={accountData({ sources: ['yield', 'rewards', 'loanInterest'] })}
      >
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(figure().textContent).toBe('+$1.55');
    expect(
      screen.queryByTestId(EarnTotalEarnedTestIDs.row('yield')),
    ).toBeNull();
    expect(
      screen.queryByTestId(EarnTotalEarnedTestIDs.row('rewards')),
    ).toBeNull();
  });

  it('writes a loss with a minus sign in the plain color', () => {
    const data = accountData({ sources: ['yield'] });
    data.periods.all.total = '-0.42';
    render(
      <EarnTotalEarnedWindow data={data}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(figure().textContent).toBe('-$0.42');
    expect(figure().getAttribute('data-color')).toBe('$text');
  });

  it("writes a position's figures in its token", () => {
    render(
      <EarnTotalEarnedWindow data={positionData()}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(figure().textContent).toBe('+0.04055 U');
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.row('rewards')).textContent,
    ).toBe('referral_earnings__title+0.00531 U');
    fireEvent.click(screen.getByTestId(EarnTotalEarnedTestIDs.period('7d')));
    expect(figure().textContent).toBe('+0.00343 U');
  });

  it('shares the period between the windows of one page, and the next page starts on All', () => {
    const page = (
      <EarnEarningsPeriodProvider>
        <EarnTotalEarnedWindow data={accountData()} testID="account">
          <span>account</span>
        </EarnTotalEarnedWindow>
        <EarnTotalEarnedWindow data={positionData()} testID="position">
          <span>position</span>
        </EarnTotalEarnedWindow>
      </EarnEarningsPeriodProvider>
    );
    const { unmount } = render(page);
    const [accountTrigger, positionTrigger] =
      screen.getAllByTestId('popover-trigger');

    fireEvent.click(accountTrigger);
    fireEvent.click(screen.getByTestId(EarnTotalEarnedTestIDs.period('30d')));
    expect(figure().textContent).toBe('+$0.31');
    fireEvent.click(screen.getByTestId('popover-outside'));

    fireEvent.click(positionTrigger);
    expect(figure().textContent).toBe('+0.0147 U');
    expect(pressedPeriod('30d')).toBe('true');
    unmount();

    render(page);
    fireEvent.click(screen.getAllByTestId('popover-trigger')[1]);
    expect(figure().textContent).toBe('+0.04055 U');
    expect(pressedPeriod('all')).toBe('true');
  });

  it('goes back to All once the page loses focus, and keeps the pick while it stays', () => {
    // A new element each time, as a focus change re-renders the page
    const page = () => (
      <EarnEarningsPeriodProvider>
        <EarnTotalEarnedWindow data={accountData()}>
          <span>trigger</span>
        </EarnTotalEarnedWindow>
      </EarnEarningsPeriodProvider>
    );
    const { rerender } = render(page());
    fireEvent.click(screen.getByTestId('popover-trigger'));
    fireEvent.click(screen.getByTestId(EarnTotalEarnedTestIDs.period('365d')));
    fireEvent.click(screen.getByTestId('popover-outside'));

    rerender(page());
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(pressedPeriod('365d')).toBe('true');
    expect(figure().textContent).toBe('+$1.21');
    fireEvent.click(screen.getByTestId('popover-outside'));

    // A page pushed over it, or another tab, then back: still mounted
    mockIsFocused = false;
    rerender(page());
    mockIsFocused = true;
    rerender(page());
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(pressedPeriod('all')).toBe('true');
    expect(figure().textContent).toBe('+$1.55');
  });

  it('keeps a period per window outside a page provider', () => {
    render(
      <>
        <EarnTotalEarnedWindow data={accountData()} testID="first">
          <span>first</span>
        </EarnTotalEarnedWindow>
        <EarnTotalEarnedWindow data={accountData()} testID="second">
          <span>second</span>
        </EarnTotalEarnedWindow>
      </>,
    );
    const [first, second] = screen.getAllByTestId('popover-trigger');
    fireEvent.click(first);
    fireEvent.click(screen.getByTestId(EarnTotalEarnedTestIDs.period('7d')));
    fireEvent.click(screen.getByTestId('popover-outside'));
    fireEvent.click(second);
    expect(pressedPeriod('all')).toBe('true');
  });

  it('opens as a sheet with its own close on the phone design (P)', () => {
    mockIsDesktopDesign = false;
    render(
      <EarnTotalEarnedWindow data={accountData()}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));

    expect(lastPopoverProps()).toMatchObject({
      nativePresentation: 'sheet',
      showHeader: false,
    });
    expect(figure().getAttribute('data-size')).toBe('$heading2xl');
    expect(screen.getByTestId('period-switch').getAttribute('data-size')).toBe(
      'large',
    );
    const close = screen.getByTestId(EarnTotalEarnedTestIDs.close);
    expect(close.getAttribute('aria-label')).toBe('global.close');

    fireEvent.click(close);
    expect(screen.queryByTestId('popover-panel')).toBeNull();
  });

  it('shows the footnote only when given', () => {
    const { rerender } = render(
      <EarnTotalEarnedWindow data={accountData()}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(screen.queryByTestId(EarnTotalEarnedTestIDs.footnote)).toBeNull();

    rerender(
      <EarnTotalEarnedWindow data={accountData()} footnote="Excluding Pendle">
        <span>trigger</span>
      </EarnTotalEarnedWindow>,
    );
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.footnote).textContent,
    ).toBe('Excluding Pendle');
  });

  it('does not open while amounts are hidden, and masks the figure', () => {
    mockHideValue = true;
    render(
      <EarnTotalEarnedWindow data={accountData()}>
        <EarnTotalEarnedValue
          value="1.553"
          unit={{ currency: '$' }}
          testID="total-earned-value"
        />
      </EarnTotalEarnedWindow>,
    );
    expect(screen.queryByTestId('popover-trigger')).toBeNull();
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.trigger).getAttribute('role'),
    ).toBeNull();
    const value = screen.getByTestId('total-earned-value');
    expect(value.textContent).toBe('****');
    expect(value.getAttribute('data-color')).toBe('$text');
  });

  it('closes when amounts are hidden while it is open, and stays closed once shown again', () => {
    const data = accountData();
    // A new element each time, as a change of the setting re-renders it
    const tree = () => (
      <EarnTotalEarnedWindow data={data}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>
    );
    const { rerender } = render(tree());
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(screen.getByTestId('popover-panel')).toBeTruthy();

    mockHideValue = true;
    rerender(tree());
    expect(screen.queryByTestId('popover-panel')).toBeNull();

    mockHideValue = false;
    rerender(tree());
    expect(screen.getByTestId('popover-trigger')).toBeTruthy();
    expect(screen.queryByTestId('popover-panel')).toBeNull();
  });

  it('does not open without data, or with a figure it cannot write', () => {
    const broken = accountData();
    broken.periods['365d'].total = 'n/a';
    const { rerender } = render(
      <EarnTotalEarnedWindow>
        <span>$0.00</span>
      </EarnTotalEarnedWindow>,
    );
    expect(screen.queryByTestId('popover-trigger')).toBeNull();
    expect(screen.getByText('$0.00')).toBeTruthy();

    rerender(
      <EarnTotalEarnedWindow data={broken}>
        <span>$0.00</span>
      </EarnTotalEarnedWindow>,
    );
    expect(screen.queryByTestId('popover-trigger')).toBeNull();
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.trigger).getAttribute('role'),
    ).toBeNull();
  });

  it('says why a syncing figure stands still on a pointer over it, instead of opening its periods (D)', () => {
    render(
      <EarnTotalEarnedWindow data={positionData()} syncing testID="position">
        <EarnTotalEarnedValue
          value="0"
          unit={{ tokenSymbol: 'U' }}
          syncing
          testID="position-figure"
        />
      </EarnTotalEarnedWindow>,
    );
    expect(screen.getByTestId('tooltip').getAttribute('data-placement')).toBe(
      'bottom-start',
    );
    expect(screen.getByTestId('tooltip-content').textContent).toBe(
      'global.syncing',
    );
    const syncingFigure = screen.getByTestId('position-figure');
    expect(syncingFigure.textContent).toBe('0.00 U');
    expect(syncingFigure.getAttribute('data-color')).toBe('$textSubdued');
    expect(screen.getByTestId('position').textContent).toBe('0.00 U');
    expect(mockPopoverProps).toHaveLength(0);
    expect(screen.queryByTestId('period-switch')).toBeNull();
  });

  it('says why a syncing figure stands still in a sheet on a press (P)', () => {
    mockIsDesktopDesign = false;
    render(
      <EarnTotalEarnedWindow data={positionData()} syncing testID="position">
        <EarnTotalEarnedValue
          value="0"
          unit={{ tokenSymbol: 'U' }}
          syncing
          testID="position-figure"
        />
      </EarnTotalEarnedWindow>,
    );
    expect(screen.getByTestId('position-figure').textContent).toBe('0.00 U');
    expect(screen.queryByTestId('tooltip')).toBeNull();
    expect(screen.queryByTestId(EarnTotalEarnedTestIDs.syncingHint)).toBeNull();

    fireEvent.click(screen.getByTestId('popover-trigger'));

    expect(lastPopoverProps()).toMatchObject({
      title: 'earn.referral_total_earned',
      nativePresentation: 'sheet',
    });
    expect(lastPopoverProps().showHeader).toBeUndefined();
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.syncingHint).textContent,
    ).toBe('global.syncing');
    expect(screen.queryByTestId('period-switch')).toBeNull();
    expect(screen.queryByTestId(EarnTotalEarnedTestIDs.figure)).toBeNull();

    fireEvent.click(screen.getByTestId('popover-outside'));
    expect(screen.queryByTestId(EarnTotalEarnedTestIDs.syncingHint)).toBeNull();
  });

  it('says it is syncing without data and while amounts are hidden', () => {
    mockHideValue = true;
    render(
      <EarnTotalEarnedWindow syncing>
        <span>****</span>
      </EarnTotalEarnedWindow>,
    );
    expect(screen.getByTestId('tooltip-content').textContent).toBe(
      'global.syncing',
    );
    expect(screen.getByText('****')).toBeTruthy();
  });

  it('closes when its position starts syncing, and stays closed once synced', () => {
    const data = positionData();
    const tree = (syncing: boolean) => (
      <EarnTotalEarnedWindow data={data} syncing={syncing}>
        <span>trigger</span>
      </EarnTotalEarnedWindow>
    );
    const { rerender } = render(tree(false));
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(screen.getByTestId('popover-panel')).toBeTruthy();

    rerender(tree(true));
    expect(screen.queryByTestId('popover-panel')).toBeNull();
    expect(screen.getByTestId('tooltip')).toBeTruthy();

    rerender(tree(false));
    expect(screen.getByTestId('popover-trigger')).toBeTruthy();
    expect(screen.queryByTestId('popover-panel')).toBeNull();
  });
});
