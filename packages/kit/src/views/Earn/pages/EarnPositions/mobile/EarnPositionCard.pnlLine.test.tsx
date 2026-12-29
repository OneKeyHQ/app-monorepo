/** @jest-environment jsdom */

import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { PositionPnlLine } from './EarnPositionCard';
import { PortfolioPositionEarningsContext } from './portfolioPositionEarnings';

import type { IPortfolioPositionEarnings } from './portfolioPositionEarnings';
import type { IEarnPositionTotalEarned } from '../../../hooks/usePortfolioEarnings';

let mockHideValue = false;

jest.mock('@onekeyhq/components', () => ({
  SizableText: ({
    children,
    color,
    textDecorationStyle,
  }: {
    children: ReactNode;
    color?: string;
    textDecorationStyle?: string;
  }) => (
    <span data-color={color} data-decoration={textDecorationStyle}>
      {children}
    </span>
  ),
  Stack: ({
    children,
    onPress,
  }: {
    children: ReactNode;
    onPress?: (event: { stopPropagation: () => void }) => void;
  }) => (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div onClick={onPress}>{children}</div>
  ),
  XStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Total earned' }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text, color }: { text?: { text: string }; color?: string }) =>
      text ? <span data-color={color}>{text.text}</span> : null,
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../components/EarnTotalEarned/EarnTotalEarnedValue', () => ({
  EarnTotalEarnedValue: ({
    value,
    unit,
    syncing,
  }: {
    value: string;
    unit: { tokenSymbol: string };
    syncing?: boolean;
  }) => (
    <span data-testid="position-figure" data-syncing={String(Boolean(syncing))}>
      {`${value} ${unit.tokenSymbol}`}
    </span>
  ),
}));
jest.mock('../../../components/EarnTotalEarned/EarnTotalEarnedWindow', () => ({
  EarnTotalEarnedWindow: ({
    children,
    syncing,
  }: {
    children: ReactNode;
    syncing?: boolean;
  }) => (
    <div data-testid="position-window" data-syncing={String(Boolean(syncing))}>
      {children}
    </div>
  ),
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({}));
jest.mock('../EarnLendingActions', () => ({}));
jest.mock('../EarnPositionHealthFactorRow', () => ({}));
jest.mock('./EarnActivationReveal', () => ({}));
jest.mock('./EarnHoldingSections', () => ({}));

const investment = { totalFiatValue: '1', earnings24hFiatValue: '0' };

function positionOf({
  groupId = 'morpho:evm--8453:0xvault',
  provider = 'morpho',
  totalReward,
  pnl,
  netPnl,
  netPnlFiatValue,
}: {
  groupId?: string;
  provider?: string;
  totalReward?: string;
  pnl?: IEarnPortfolioPosition['earn']['pnl'];
  netPnl?: string;
  netPnlFiatValue?: string;
}) {
  return {
    networkId: 'evm--8453',
    groupId,
    earn: {
      manage: { networkId: 'evm--8453', provider, symbol: 'USDC' },
      investment: {
        ...investment,
        ...(totalReward
          ? {
              totalReward: {
                title: { text: 'Total earned' },
                description: { text: totalReward },
              },
            }
          : {}),
        ...(netPnl === undefined ? {} : { netPnl: { text: netPnl } }),
        ...(netPnlFiatValue === undefined
          ? {}
          : { netPnlFiatValue: { text: netPnlFiatValue } }),
      },
      pnl,
    },
  } as IEarnPortfolioPosition;
}

const periods = (total: string) => ({
  total,
  yield: total,
  rewards: '0',
  loanInterest: '0',
});

function figureOf(
  overrides: Partial<IEarnPositionTotalEarned> = {},
): IEarnPositionTotalEarned {
  return {
    earnings: {} as IEarnPositionTotalEarned['earnings'],
    data: {
      unit: { tokenSymbol: 'USDC' },
      sources: ['yield'],
      periods: {
        '7d': periods('0.1'),
        '30d': periods('0.4'),
        '365d': periods('1.2'),
        all: periods('1.5'),
      },
    },
    value: '1.5',
    syncing: false,
    coverage: 'ok',
    ...overrides,
  };
}

function WithEarnings({
  getPosition,
  children,
}: IPortfolioPositionEarnings & { children: ReactNode }) {
  const value = useMemo(() => ({ getPosition }), [getPosition]);
  return (
    <PortfolioPositionEarningsContext.Provider value={value}>
      {children}
    </PortfolioPositionEarningsContext.Provider>
  );
}

// The page's answer (state B): a figure for the groupIds it covers
function renderWithAnswer(
  node: ReactNode,
  covered: Record<string, IEarnPositionTotalEarned>,
) {
  const getPosition = jest.fn(
    ({ groupId }: { groupId?: string }) => covered[groupId ?? ''],
  );
  const view = render(
    <WithEarnings getPosition={getPosition}>{node}</WithEarnings>,
  );
  return { ...view, getPosition };
}

beforeEach(() => {
  mockHideValue = false;
});

describe('before Total earned has an answer (state A)', () => {
  it.each([
    ['+0 USDC', '$text'],
    ['-0.25 USDC', '$text'],
    ['+3 USDC', '$textSuccess'],
  ])(
    "writes the server's Total earned %s in %s (STAKE-06)",
    (amount, color) => {
      render(
        <PositionPnlLine position={positionOf({ totalReward: amount })} />,
      );
      expect(screen.getByText(amount).dataset.color).toBe(color);
    },
  );

  it.each([
    ['1.25', '+$1.25', '$textSuccess'],
    ['0', '+$0.00', '$text'],
    ['-0.5', '-$0.50', '$text'],
  ])(
    "writes the PnL %s as %s in %s, the earnings formatter's way (PORT-03)",
    (fiatValue, text, color) => {
      render(
        <PositionPnlLine
          position={positionOf({
            pnl: { amount: fiatValue, fiatValue },
          })}
        />,
      );
      expect(screen.getByText(text).dataset.color).toBe(color);
    },
  );
});

// QA 111: a Pendle PT with no cost basis read "-- --" beside its value
describe("the server's own PnL texts", () => {
  it('shows nothing for its dashes, where it has no figure', () => {
    const { container } = render(
      <PositionPnlLine
        position={positionOf({
          provider: 'pendle',
          netPnl: '--',
          netPnlFiatValue: '--',
        })}
      />,
    );
    expect(container.textContent).toBe('');
  });

  it('keeps the one that says something', () => {
    const { container } = render(
      <PositionPnlLine
        position={positionOf({
          provider: 'pendle',
          netPnl: '(+0.86%)',
          netPnlFiatValue: '--',
        })}
      />,
    );
    expect(container.textContent).toBe('(+0.86%)');
  });

  it('shows both when both are figures', () => {
    const { container } = render(
      <PositionPnlLine
        position={positionOf({
          provider: 'pendle',
          netPnl: '(+0.86%)',
          netPnlFiatValue: '+$0.01',
        })}
      />,
    );
    expect(container.textContent).toBe('+$0.01(+0.86%)');
  });

  it("shows no Total earned line for the server's dashes", () => {
    const { container } = render(
      <PositionPnlLine position={positionOf({ totalReward: '--' })} />,
    );
    expect(container.textContent).toBe('');
  });
});

describe('once My portfolio has the answer (state B)', () => {
  it("shows a covered holding's own figure in its token, which opens its periods", () => {
    const holding = positionOf({ totalReward: '+3 USDC' });
    renderWithAnswer(<PositionPnlLine position={holding} />, {
      [holding.groupId]: figureOf(),
    });
    expect(screen.getByTestId('position-figure').textContent).toBe('1.5 USDC');
    expect(screen.getByTestId('position-window')).toBeTruthy();
    expect(screen.getByText('Total earned').dataset.decoration).toBe('dotted');
    // The server's text counts something else: it gives way
    expect(screen.queryByText('+3 USDC')).toBeNull();
  });

  it("finds the figure under any of the card's server positions", () => {
    const main = positionOf({ groupId: 'main' });
    const withdrawal = positionOf({ groupId: 'withdrawal' });
    const { getPosition } = renderWithAnswer(
      <PositionPnlLine position={main} sources={[main, withdrawal]} />,
      { withdrawal: figureOf({ value: '2' }) },
    );
    expect(screen.getByTestId('position-figure').textContent).toBe('2 USDC');
    expect(getPosition).toHaveBeenCalledWith({
      networkId: 'evm--8453',
      groupId: 'main',
    });
  });

  it("drops the server's Total earned for a holding the answer leaves out, and keeps a PnL", () => {
    renderWithAnswer(
      <PositionPnlLine position={positionOf({ totalReward: '+3 USDC' })} />,
      {},
    );
    expect(screen.queryByText('+3 USDC')).toBeNull();
    expect(screen.queryByText('Total earned')).toBeNull();
    renderWithAnswer(
      <PositionPnlLine
        position={positionOf({ pnl: { amount: '1', fiatValue: '1' } })}
      />,
      {},
    );
    expect(screen.getByText('+$1.00')).toBeTruthy();
  });

  it('keeps a Pendle PT on its cost-basis PnL', () => {
    const pendle = positionOf({
      groupId: 'pendle:evm--1:0xusdg',
      provider: 'pendle',
      pnl: { amount: '1.25', fiatValue: '1.25', percent: '2.5' },
    });
    const { getPosition } = renderWithAnswer(
      <PositionPnlLine position={pendle} />,
      { [pendle.groupId]: figureOf() },
    );
    expect(screen.getByText('+$1.25')).toBeTruthy();
    expect(screen.queryByTestId('position-figure')).toBeNull();
    expect(getPosition).not.toHaveBeenCalled();
  });

  it('marks both the Pendle loss and its rate in red', () => {
    const pendle = positionOf({
      provider: 'pendle',
      pnl: { amount: '-0.02', fiatValue: '-0.02', percent: '-2.32' },
    });
    renderWithAnswer(<PositionPnlLine position={pendle} />, {
      [pendle.groupId]: figureOf(),
    });
    expect([
      screen.getByText('-$0.02').dataset.color,
      screen.getByText('(-2.32%)').dataset.color,
    ]).toEqual(['$textCritical', '$textCritical']);
  });

  it('says why a figure still syncing waits, and opens nothing for no history or hidden amounts', () => {
    const holding = positionOf({});
    const { rerender } = renderWithAnswer(
      <PositionPnlLine position={holding} />,
      { [holding.groupId]: figureOf({ value: '0', syncing: true }) },
    );
    expect(screen.getByTestId('position-window').dataset.syncing).toBe('true');
    expect(screen.getByTestId('position-figure').dataset.syncing).toBe('true');
    const zero = figureOf({ value: '0' });
    rerender(
      <WithEarnings
        getPosition={() => ({
          ...zero,
          data: { ...zero.data, sources: [] },
        })}
      >
        <PositionPnlLine position={holding} />
      </WithEarnings>,
    );
    expect(screen.getByTestId('position-figure').textContent).toBe('0 USDC');
    expect(screen.queryByTestId('position-window')).toBeNull();
    expect(screen.getByText('Total earned').dataset.decoration).toBeUndefined();
    mockHideValue = true;
    rerender(
      <WithEarnings getPosition={() => figureOf()}>
        <PositionPnlLine position={holding} />
      </WithEarnings>,
    );
    expect(screen.queryByTestId('position-window')).toBeNull();
  });

  it('keeps a press on the figure off the line that opens the detail page', () => {
    const holding = positionOf({});
    const openDetail = jest.fn();
    renderWithAnswer(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={openDetail}>
        <PositionPnlLine position={holding} />
      </div>,
      { [holding.groupId]: figureOf() },
    );
    fireEvent.click(screen.getByTestId('position-figure'));
    expect(openDetail).not.toHaveBeenCalled();
  });
});
