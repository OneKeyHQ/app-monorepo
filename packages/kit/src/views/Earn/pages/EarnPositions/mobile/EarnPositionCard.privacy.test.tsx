/** @jest-environment jsdom */

import { render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { PositionPnlLine } from './EarnPositionCard';

let mockHideValue = false;

jest.mock('@onekeyhq/components', () => ({
  SizableText: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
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
    EarnText: ({ text }: { text?: { text: string } }) =>
      text ? <span>{text.text}</span> : null,
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({}));
jest.mock('../EarnLendingActions', () => ({}));
jest.mock('../EarnPositionHealthFactorRow', () => ({}));
jest.mock('./EarnActivationReveal', () => ({}));
jest.mock('./EarnHoldingSections', () => ({}));

function position(
  investment: IEarnPortfolioPosition['earn']['investment'],
  pnl?: IEarnPortfolioPosition['earn']['pnl'],
) {
  const manage = { networkId: 'evm--1', provider: 'pendle', symbol: 'USDC' };
  return { earn: { manage, investment, pnl } } as IEarnPortfolioPosition;
}

const investment = { totalFiatValue: '1', earnings24hFiatValue: '0' };

beforeEach(() => {
  mockHideValue = false;
  platformEnv.isNative = false;
});

it('hides both legacy PnL amounts on every platform while retaining them when shown', () => {
  const value = position({
    ...investment,
    netPnl: { text: '+1.25 USDC' },
    netPnlFiatValue: { text: '+$1.25' },
  });
  const { rerender } = render(<PositionPnlLine position={value} />);
  expect(screen.getByText('+1.25 USDC')).toBeTruthy();
  expect(screen.getByText('+$1.25')).toBeTruthy();
  mockHideValue = true;
  rerender(<PositionPnlLine position={value} />);
  expect(screen.queryByText('+1.25 USDC')).toBeNull();
  expect(screen.queryByText('+$1.25')).toBeNull();
  expect(screen.getAllByText('****')).toHaveLength(2);
  platformEnv.isNative = true;
  rerender(<PositionPnlLine position={value} />);
  expect(screen.queryByText('+1.25 USDC')).toBeNull();
  expect(screen.queryByText('+$1.25')).toBeNull();
  expect(screen.getAllByText('****')).toHaveLength(2);
  mockHideValue = false;
  rerender(<PositionPnlLine position={value} />);
  expect(screen.getByText('+1.25 USDC')).toBeTruthy();
  expect(screen.getByText('+$1.25')).toBeTruthy();
});

it('hides the reward amount but keeps its label on every platform', () => {
  const value = position({
    ...investment,
    totalReward: {
      title: { text: 'Reward' },
      description: { text: '+3 USDT' },
    },
  });
  mockHideValue = true;
  const { rerender } = render(<PositionPnlLine position={value} />);
  expect(screen.getByText('Total earned')).toBeTruthy();
  expect(screen.queryByText('+3 USDT')).toBeNull();
  expect(screen.getByText('****')).toBeTruthy();
  platformEnv.isNative = true;
  rerender(<PositionPnlLine position={value} />);
  expect(screen.getByText('Total earned')).toBeTruthy();
  expect(screen.queryByText('+3 USDT')).toBeNull();
  expect(screen.getByText('****')).toBeTruthy();
});

it('keeps the percentage visible for the structured PnL when hidden', () => {
  mockHideValue = true;
  render(
    <PositionPnlLine
      position={position(investment, {
        amount: '1.25',
        fiatValue: '1.25',
        percent: '2.5',
      })}
    />,
  );
  expect(screen.getByText('****')).toBeTruthy();
  expect(screen.getByText('(+2.50%)')).toBeTruthy();
});
