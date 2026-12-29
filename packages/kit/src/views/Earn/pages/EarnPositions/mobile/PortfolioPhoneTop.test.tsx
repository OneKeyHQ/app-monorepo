/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen, within } from '@testing-library/react';

import { buildValueShares } from '../../../components/desktopHome/earnDesktopHome.utils';

import {
  PortfolioPhoneRewardsFigure,
  PortfolioPhoneShares,
  PortfolioPhoneSharesBar,
} from './PortfolioPhoneTop';

import type { IEarnProtocolView } from './earnPositionModel';
import type { IEarnDesktopShares } from '../../../components/desktopHome/earnDesktopHome.utils';

let mockShares: IEarnDesktopShares = { top: [], total: 0 };
let mockHidden = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: Record<string, string | number>,
    ) => (values ? `${id}:${Object.values(values).join(',')}` : id),
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    flexGrow,
  }: {
    children?: ReactNode;
    testID?: string;
    flexGrow?: number;
  }) => (
    <div
      data-testid={flexGrow === undefined ? testID : 'bar-segment'}
      style={{ flexGrow }}
    >
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    IconButton: ({
      testID,
      'aria-label': label,
    }: {
      testID?: string;
      'aria-label': string;
    }) => (
      <button type="button" data-testid={testID}>
        {label}
      </button>
    ),
    // The trigger and the sheet's content side by side
    Popover: ({
      title,
      renderTrigger,
      renderContent,
    }: {
      title: string;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <div>
        {renderTrigger}
        <div data-testid="sheet">
          <span>{title}</span>
          {renderContent}
        </div>
      </div>
    ),
  };
});
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({
    children,
    hideValue,
  }: {
    children?: ReactNode;
    hideValue?: boolean;
  }) => <span>{hideValue && mockHidden ? '****' : children}</span>,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('../desktop/EarnPortfolioOverview', () => ({
  usePortfolioValueShares: () => mockShares,
}));

const NO_PROTOCOLS: IEarnProtocolView[] = [];

function share(key: string, value: number, percent: number) {
  return { key, name: key.toUpperCase(), value, percent };
}

beforeEach(() => {
  mockHidden = false;
  mockShares = { top: [], total: 0 };
});

describe('PortfolioPhoneShares', () => {
  it('fills the track for a single position worth less than a cent', () => {
    const shares = buildValueShares({
      items: [{ key: 'lista', name: 'Lista', value: 0.005 }],
    });
    render(<PortfolioPhoneSharesBar shares={shares} />);
    const bar = screen.getByTestId('earn-my-portfolio-shares');
    expect(within(bar).getByText('100%')).toBeTruthy();
    expect(within(bar).getByTestId('bar-segment').style.flexGrow).toBe('1');
  });

  it('keeps the relative widths of small shares, including the rest', () => {
    const shares = buildValueShares({
      items: [
        { key: 'lista', name: 'Lista', value: 0.004 },
        { key: 'aave', name: 'Aave', value: 0.002 },
        { key: 'lido', name: 'Lido', value: 0.001 },
        { key: 'spark', name: 'Spark', value: 0.001 },
      ],
    });
    render(
      <PortfolioPhoneSharesBar shares={shares} testIDPrefix="earn-phone" />,
    );
    const segments = screen.getAllByTestId('bar-segment');
    expect(segments.map((segment) => Number(segment.style.flexGrow))).toEqual([
      0.5, 0.25, 0.125, 0.125,
    ]);
  });

  it('names the biggest three under the bar and the rest as N more, every one in its sheet (P150, P163)', () => {
    mockShares = {
      top: [
        share('aave', 50, 50),
        share('morpho', 30, 30),
        share('lido', 10, 10),
      ],
      rest: {
        count: 2,
        percent: 10,
        items: [share('pendle', 6, 6), share('spark', 4, 4)],
      },
      total: 100,
    };
    render(<PortfolioPhoneShares protocols={NO_PROTOCOLS} />);
    const legend = screen.getByTestId('earn-my-portfolio-shares');
    expect(within(legend).getByText('AAVE')).toBeTruthy();
    expect(within(legend).getByText('50%')).toBeTruthy();
    expect(within(legend).getByText('earn_more__desc:2')).toBeTruthy();
    expect(within(legend).queryByText('PENDLE')).toBeNull();
    const sheet = screen.getByTestId('sheet');
    expect(within(sheet).getByText('earn_protocols')).toBeTruthy();
    ['AAVE', 'MORPHO', 'LIDO', 'PENDLE', 'SPARK'].forEach((name) => {
      expect(within(sheet).getByText(name)).toBeTruthy();
    });
    expect(within(sheet).getByText('6')).toBeTruthy();
  });

  it('hides the values with the eye and keeps the shares (P161)', () => {
    mockHidden = true;
    mockShares = {
      top: [share('aave', 60, 60), share('morpho', 40, 40)],
      total: 100,
    };
    render(<PortfolioPhoneShares protocols={NO_PROTOCOLS} />);
    const sheet = screen.getByTestId('sheet');
    expect(within(sheet).getAllByText('****')).toHaveLength(2);
    expect(within(sheet).getByText('60%')).toBeTruthy();
    expect(within(sheet).queryByText('60')).toBeNull();
  });

  it('keeps the bar, empty, while nothing is valued (P157, P406)', () => {
    render(<PortfolioPhoneShares protocols={NO_PROTOCOLS} />);
    expect(screen.getByTestId('earn-my-portfolio-shares-empty')).toBeTruthy();
    expect(screen.queryByTestId('earn-my-portfolio-shares')).toBeNull();
  });
});

describe('PortfolioPhoneRewardsFigure', () => {
  it('states Rewards in its tab, says what it counts on its own tab, and waits for a read (P159)', () => {
    const view = render(
      <PortfolioPhoneRewardsFigure
        value="0.14"
        isLoading={false}
        showInfo={false}
      />,
    );
    expect(screen.getByText('0.14')).toBeTruthy();
    expect(screen.queryByTestId('earn-my-portfolio-rewards-info')).toBeNull();
    view.rerender(
      <PortfolioPhoneRewardsFigure value="0.14" isLoading={false} showInfo />,
    );
    expect(screen.getByTestId('earn-my-portfolio-rewards-info')).toBeTruthy();
    expect(screen.getByText('defi.claimable_rewards')).toBeTruthy();
    // No false zero while the figure is unknown
    view.rerender(<PortfolioPhoneRewardsFigure value="0" isLoading showInfo />);
    expect(
      screen.queryByTestId('earn-my-portfolio-tab-rewards-figure'),
    ).toBeNull();
    mockHidden = true;
    view.rerender(
      <PortfolioPhoneRewardsFigure value="0.14" isLoading={false} showInfo />,
    );
    expect(screen.getByText('****')).toBeTruthy();
  });
});
