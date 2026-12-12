/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnAccountTotalEarnedLine } from './EarnAccountTotalEarned';
import { EarnTotalEarnedTestIDs } from './EarnTotalEarnedWindow';

import type { IEarnTotalEarnedData } from './earnTotalEarned.utils';
import type { IEarnAccountTotalEarned } from '../../hooks/usePortfolioEarnings';

let mockHideValue = false;

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    role,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
  }) => (
    <div data-testid={testID} role={role}>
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
      textDecorationLine,
    }: {
      children?: ReactNode;
      testID?: string;
      color?: string;
      textDecorationLine?: string;
    }) => (
      <span
        data-testid={testID}
        data-color={color}
        data-decoration={textDecorationLine}
      >
        {children}
      </span>
    ),
    IconButton: () => null,
    SegmentControl: () => null,
    Tooltip: () => null,
    Popover: ({
      open,
      onOpenChange,
      renderTrigger,
      renderContent,
    }: {
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <>
        <button
          type="button"
          data-testid="popover-trigger"
          onClick={() => onOpenChange?.(!open)}
        >
          {renderTrigger}
        </button>
        {open ? <div data-testid="popover-panel">{renderContent}</div> : null}
      </>
    ),
    getFontSize: () => 14,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => true,
}));
jest.mock('../desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));

const LABEL = 'earn.referral_total_earned';

const period = (total: string) => ({
  total,
  yield: total,
  rewards: '0',
  loanInterest: '0',
});

function account(
  overrides: Partial<IEarnAccountTotalEarned> = {},
): IEarnAccountTotalEarned {
  const data: IEarnTotalEarnedData = {
    unit: { currency: '$' },
    sources: ['yield'],
    periods: {
      '7d': period('0.07'),
      '30d': period('0.31'),
      '365d': period('1.21'),
      all: period('1.553180214377'),
    },
  };
  return {
    data,
    value: '1.553180214377',
    ratePerDay: '0',
    asOf: Date.now(),
    ...overrides,
  };
}

// Never earned and not earning: no source, a zero total, no rate
const neverEarned = () =>
  account({
    data: {
      unit: { currency: '$' },
      sources: [],
      periods: {
        '7d': period('0'),
        '30d': period('0'),
        '365d': period('0'),
        all: period('0'),
      },
    },
    value: '0',
    ratePerDay: '0',
  });

const trigger = () => screen.getByTestId(EarnTotalEarnedTestIDs.trigger);

beforeEach(() => {
  mockHideValue = false;
});

describe('EarnAccountTotalEarnedLine', () => {
  it('writes the figure beside a dotted label that opens its window', () => {
    render(<EarnAccountTotalEarnedLine totalEarned={account()} currency="$" />);
    expect(trigger().getAttribute('role')).toBe('button');
    expect(trigger().textContent).toBe(`+$1.55${LABEL}`);
    expect(screen.getByText(LABEL).dataset.decoration).toBe('underline');
    expect(screen.getByText('+$1.55').dataset.color).toBe('$textSuccess');

    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(screen.getByTestId(EarnTotalEarnedTestIDs.figure).textContent).toBe(
      '+$1.55',
    );
  });

  it('masks the figure and opens nothing while amounts are hidden', () => {
    mockHideValue = true;
    render(
      <EarnAccountTotalEarnedLine
        totalEarned={account()}
        currency="$"
        hiddenColor="$textSubdued"
      />,
    );
    expect(screen.getByText('****').dataset.color).toBe('$textSubdued');
    expect(screen.queryByText(/1\.55/)).toBeNull();
    expect(trigger().getAttribute('role')).toBeNull();
    expect(screen.queryByTestId('popover-trigger')).toBeNull();
    expect(screen.getByText(LABEL).dataset.decoration).toBeUndefined();
  });

  it('reads a plain $0.00 with nothing to open for an account that never earned (D120)', () => {
    const view = render(
      <EarnAccountTotalEarnedLine totalEarned={neverEarned()} currency="$" />,
    );
    expect(screen.getByText('$0.00').dataset.color).toBe('$text');
    expect(screen.queryByText('+$0.00')).toBeNull();
    expect(trigger().getAttribute('role')).toBeNull();
    expect(screen.queryByTestId('popover-trigger')).toBeNull();
    expect(screen.getByText(LABEL).dataset.decoration).toBeUndefined();

    mockHideValue = true;
    view.rerender(
      <EarnAccountTotalEarnedLine totalEarned={neverEarned()} currency="$" />,
    );
    expect(screen.getByText('****')).toBeTruthy();
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it('counts on from zero once a first deposit earns, and opens', () => {
    render(
      <EarnAccountTotalEarnedLine
        totalEarned={{ ...neverEarned(), ratePerDay: '0.01' }}
        currency="$"
      />,
    );
    expect(trigger().getAttribute('role')).toBe('button');
    expect(trigger().textContent).toMatch(/^\+\$0\.0/);
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it("keeps a withdrawn account's cumulative figure still and openable", () => {
    render(
      <EarnAccountTotalEarnedLine
        totalEarned={account({ ratePerDay: '0' })}
        currency="$"
      />,
    );
    expect(trigger().getAttribute('role')).toBe('button');
    expect(screen.getByText('+$1.55')).toBeTruthy();
  });
});

describe('EarnAccountTotalEarnedLine footnote', () => {
  it("passes the footnote to its window, under the window's figures", () => {
    const view = render(
      <EarnAccountTotalEarnedLine totalEarned={account()} currency="$" />,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(screen.queryByTestId(EarnTotalEarnedTestIDs.footnote)).toBeNull();
    view.unmount();
    render(
      <EarnAccountTotalEarnedLine
        totalEarned={account()}
        currency="$"
        footnote="Excluding Pendle"
      />,
    );
    fireEvent.click(screen.getByTestId('popover-trigger'));
    expect(
      screen.getByTestId(EarnTotalEarnedTestIDs.footnote).textContent,
    ).toBe('Excluding Pendle');
  });
});
