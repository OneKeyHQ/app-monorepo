/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { EarnPositionCard } from './EarnPositionCard';
import { PortfolioPhoneDesignContext } from './portfolioPhoneDesign';

import type { IEarnPositionView } from './earnPositionModel';

let mockIsLoan = true;

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Icon: ({ name }: { name: string }) => <i data-testid={name} />,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => <span>value cell</span>,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({ EarnText: () => null }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../../components/EarnTotalEarned/EarnTotalEarnedValue', () => ({
  EarnTotalEarnedValue: () => null,
}));
jest.mock('../../../components/EarnTotalEarned/EarnTotalEarnedWindow', () => ({
  EarnTotalEarnedWindow: () => null,
}));
jest.mock('../EarnLendingActions', () => ({
  LendingAlerts: () => null,
  LendingCardScope: ({ children }: { children?: ReactNode }) => <>{children}</>,
  LendingHealthLine: () => null,
  LendingHistoryButton: () => null,
  LendingMarketLoadFailed: ({ name }: { name?: string }) => (
    <div>failed line {name}</div>
  ),
  LendingMarketLoadFailedCard: () => <div>failed card with retry</div>,
}));
jest.mock('../EarnPositionHealthFactorRow', () => ({
  EarnPositionHealthFactorRow: () => null,
}));
jest.mock('./EarnActivationReveal', () => ({
  useActivationReveal: () => undefined,
}));
jest.mock('./EarnHoldingSections', () => ({
  EarnHoldingSections: () => <div>holding rows</div>,
  LendingRewardsPanel: () => null,
}));
jest.mock('./myPortfolio.utils', () => ({
  ...jest.requireActual<typeof import('./myPortfolio.utils')>(
    './myPortfolio.utils',
  ),
  canRedeemFromCard: () => false,
  hasPositionDetailPage: () => true,
  isLoanPositionCard: () => mockIsLoan,
  lendingMarketOf: () => undefined,
}));

const target = {
  networkId: 'evm--1',
  provider: 'aave',
  symbol: 'USDC',
};
const source = {
  protocolName: 'Aave',
  earn: { manage: target },
} as unknown as IEarnPortfolioPosition;

function loanCard(
  overrides: Partial<IEarnPositionView> = {},
): IEarnPositionView {
  return {
    key: 'aave-core',
    name: 'Aave Core',
    value: { value: 10, hasAvailableValue: true, hasUnavailableValue: false },
    sections: [],
    action: { kind: 'manage', target },
    principalClaims: [],
    claimableRewards: [],
    hasDeposit: false,
    hasRewards: false,
    hasPendingWithdrawal: false,
    hasClaimable: false,
    source,
    sources: [source],
    ...overrides,
  };
}

function renderCard(
  position: IEarnPositionView,
  isPhoneDesign: boolean,
  onManage = jest.fn(),
) {
  render(
    <PortfolioPhoneDesignContext.Provider value={isPhoneDesign}>
      <EarnPositionCard position={position} onManage={onManage} />
    </PortfolioPhoneDesignContext.Provider>,
  );
  return onManage;
}

beforeEach(() => {
  mockIsLoan = true;
  platformEnv.isNative = true;
});

it("keeps a loan's card in place in the phone design, its rows acting there (P152, §5 Q10)", () => {
  const onManage = renderCard(loanCard(), true);
  expect(screen.queryByTestId('ChevronRightSmallOutline')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(onManage).not.toHaveBeenCalled();
  expect(screen.getByText('holding rows')).toBeTruthy();
});

it("opens a loan's own page from the apps' earlier layout, as before", () => {
  const onManage = renderCard(loanCard(), false);
  expect(screen.getByTestId('ChevronRightSmallOutline')).toBeTruthy();
  fireEvent.click(screen.getByRole('button'));
  expect(onManage).toHaveBeenCalledWith(target);
});

it('opens a deposit card from the phone design as everywhere', () => {
  mockIsLoan = false;
  const onManage = renderCard(loanCard(), true);
  fireEvent.click(screen.getByRole('button'));
  expect(onManage).toHaveBeenCalledWith(target);
});

it('draws a failed loan card alone in the phone design: its name, no value, its shapes and Retry (P190)', () => {
  renderCard(loanCard({ isLoadFailed: true }), true);
  expect(screen.getByText('Aave Core')).toBeTruthy();
  expect(screen.getByText('–')).toBeTruthy();
  expect(screen.queryByText('value cell')).toBeNull();
  expect(screen.getByText('failed card with retry')).toBeTruthy();
  expect(screen.queryByText(/^failed line/)).toBeNull();
  expect(screen.queryByText('holding rows')).toBeNull();
});

it('keeps the last rows read under the failure line outside the phone design', () => {
  platformEnv.isNative = false;
  renderCard(loanCard({ isLoadFailed: true }), false);
  expect(screen.getByText('value cell')).toBeTruthy();
  expect(screen.getByText('failed line Aave Core')).toBeTruthy();
  expect(screen.getByText('holding rows')).toBeTruthy();
  expect(screen.queryByText('failed card with retry')).toBeNull();
});
