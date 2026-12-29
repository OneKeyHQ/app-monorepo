/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { LendingRowButton } from './EarnLendingActions';

import type {
  IEarnLendingBorrowedReserve,
  IEarnLendingMarketRef,
  IEarnLendingReserveRef,
  IEarnLendingSuppliedReserve,
} from './mobile/earnLendingPositions';

const mockNavigation = { pushModal: jest.fn() };
const mockPushToBorrowManagePosition = jest.fn<void, [unknown, unknown]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    testID,
    onPress,
  }: {
    children: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
  Icon: ({ name, color }: { name: string; color: string }) => (
    <i data-testid="alert-icon" data-name={name} data-color={color} />
  ),
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  Stack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  XStack: ({ children, testID }: { children: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  YStack: ({ children, testID }: { children: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowMarketDisplayName', () => ({
  getBorrowMarketLabel: () => 'Aave Core',
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowUtils', () => ({
  BorrowNavigation: {
    pushToBorrowManagePosition: (navigation: unknown, params: unknown) =>
      mockPushToBorrowManagePosition(navigation, params),
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowBonusTooltip',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/borrowOverview.utils',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowTableList/CollateralBadge',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/CollateralSwitchCell',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowEModeStatus', () => ({
  useBorrowEModeStatus: () => ({
    eModeStatus: null,
    isError: false,
    refresh: async () => undefined,
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewards', () => ({
  useBorrowRewards: () => ({
    borrowRewards: null,
    isError: false,
    refresh: async () => undefined,
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewardsClaimDialog',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text, color }: { text: { text: string }; color?: string }) => (
      <span data-color={color}>{text.text}</span>
    ),
    resolveEarnAlertType: (badge: string, fallback: string) =>
      ['critical', 'warning', 'info', 'success'].includes(badge)
        ? badge
        : fallback,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/useManagePage',
  () => ({ EManagePositionType: { Repay: 'repay', Withdraw: 'withdraw' } }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../components/desktopHome/EarnAccountMarketsError', () => ({}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({}));
jest.mock('./EarnPositionHealthFactorRow', () => ({}));
jest.mock('./mobile/earnLendingPositions', () => ({}));
jest.mock('./mobile/myPortfolio.utils', () => ({}));

const market: IEarnLendingMarketRef = {
  market: {
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: '0xmarket',
    logoURI: 'aave.png',
  } as IBorrowMarketItem,
  accountId: 'acc',
  indexedAccountId: 'indexed',
  summary: { hasHistory: false, alerts: [] },
};
const token = { symbol: 'ETH', logoURI: 'eth.png' };

beforeEach(() => {
  jest.clearAllMocks();
});

// P2-LOAN-ENTRIES (P271, P273): a loan card's Repay and Withdraw open the
// market's one-action sheet, that side alone
it.each([
  [
    'Repay',
    {
      side: 'borrowed',
      market,
      reserve: {
        token,
        reserveAddress: '0xeth',
      } as IEarnLendingBorrowedReserve,
    },
    'earn-portfolio-lending-repay-ETH',
    'repay',
  ],
  [
    'Withdraw',
    {
      side: 'supplied',
      market,
      reserve: {
        token,
        reserveAddress: '0xeth',
      } as IEarnLendingSuppliedReserve,
    },
    'earn-portfolio-lending-withdraw-ETH',
    'withdraw',
  ],
] as const)('opens %s as its own sheet', (_, lending, testID, type) => {
  render(
    <LendingRowButton
      lending={lending as IEarnLendingReserveRef}
      disabled={false}
    />,
  );
  fireEvent.click(screen.getByTestId(testID));
  expect(mockPushToBorrowManagePosition).toHaveBeenCalledWith(mockNavigation, {
    accountId: 'acc',
    indexedAccountId: 'indexed',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: '0xmarket',
    reserveAddress: '0xeth',
    symbol: 'ETH',
    logoURI: 'eth.png',
    providerDisplayName: 'Aave Core',
    providerLogoURI: 'aave.png',
    type,
    withdrawOnly: true,
  });
});
