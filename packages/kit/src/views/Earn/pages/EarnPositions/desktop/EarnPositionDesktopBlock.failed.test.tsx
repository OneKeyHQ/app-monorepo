/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type { IEarnPortfolioPosition } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { EarnPositionDesktopBlock } from './EarnPositionDesktopBlock';

import type { IEarnPositionView } from '../mobile/earnPositionModel';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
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
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
  getTokenImageResizeWidth: () => 0,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/ProtocolAssetBalanceText',
  () => ({ ProtocolAssetBalanceText: () => null }),
);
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
jest.mock('../EarnLendingActions', () => ({
  LendingAlerts: () => null,
  LendingCardScope: ({ children }: { children?: ReactNode }) => <>{children}</>,
  LendingHealthLine: () => null,
  LendingHistoryButton: () => <i data-testid="lending-history" />,
  LendingMarketLoadFailedCard: () => <div>failed card with retry</div>,
}));
jest.mock('../EarnPositionHealthFactorRow', () => ({
  EarnPositionHealthFactorRow: () => null,
}));
jest.mock('../mobile/EarnActivationReveal', () => ({
  useActivationReveal: () => undefined,
}));
jest.mock('../mobile/EarnHoldingSections', () => ({}));
jest.mock('../mobile/EarnPositionCard', () => ({
  PositionPnlLine: () => <span>pnl line</span>,
  useHoldingRedeem: () => undefined,
}));
jest.mock('../mobile/myPortfolio.utils', () => ({
  ...jest.requireActual<typeof import('../mobile/myPortfolio.utils')>(
    '../mobile/myPortfolio.utils',
  ),
  hasPositionDetailPage: () => true,
  isLoanPositionCard: () => true,
  lendingMarketOf: () => ({ provider: 'aave', networkId: 'evm--1' }),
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

const failedCard: IEarnPositionView = {
  key: 'aave-core',
  name: 'Aave Core',
  value: { value: 10, hasAvailableValue: true, hasUnavailableValue: false },
  sections: [],
  action: { kind: 'manage', target },
  principalClaims: [],
  claimableRewards: [],
  hasDeposit: true,
  hasRewards: false,
  hasPendingWithdrawal: false,
  hasClaimable: false,
  source,
  sources: [source],
  isLoadFailed: true,
};

it('draws a market whose read failed as the phone does: its name and clock, no value, its shapes and Retry (P190)', () => {
  render(
    <EarnPositionDesktopBlock position={failedCard} onManage={jest.fn()} />,
  );
  expect(screen.getByText('Aave Core')).toBeTruthy();
  expect(screen.getByTestId('lending-history')).toBeTruthy();
  expect(screen.getByText('–')).toBeTruthy();
  expect(screen.queryByText('value cell')).toBeNull();
  expect(screen.queryByText('pnl line')).toBeNull();
  expect(screen.getByText('failed card with retry')).toBeTruthy();
});
