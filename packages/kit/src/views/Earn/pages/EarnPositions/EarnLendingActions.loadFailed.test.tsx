/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  LendingMarketLoadFailed,
  LendingMarketLoadFailedCard,
  PortfolioLendingActionsProvider,
} from './EarnLendingActions';

import type { IPortfolioLendingActions } from './EarnLendingActions';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
    testID,
  }: {
    children: ReactNode;
    onPress: () => void;
    testID?: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  Stack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  XStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
// The card's other controls, not drawn here
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowMarketDisplayName', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowUtils', () => ({}));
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
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowEModeStatus',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewards', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewardsClaimDialog',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/useManagePage',
  () => ({ EManagePositionType: {} }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({}));
jest.mock('./EarnPositionHealthFactorRow', () => ({}));
jest.mock('./mobile/earnLendingPositions', () => ({}));
jest.mock('./mobile/myPortfolio.utils', () => ({}));

function actionsWith(refresh: () => Promise<void>): IPortfolioLendingActions {
  return {
    pendingTxs: [],
    isPendingHistoryAvailable: () => true,
    refresh,
    settledCount: 0,
    onOpenWindow: () => undefined,
  };
}

it('names the market whose read failed and reads the markets again from its own Retry', () => {
  const refresh = jest.fn(async () => {});
  render(
    <PortfolioLendingActionsProvider value={actionsWith(refresh)}>
      <LendingMarketLoadFailed name="Aave Core" />
    </PortfolioLendingActionsProvider>,
  );
  expect(
    screen.getByText('referral_perks_load_failed__msg · Aave Core'),
  ).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-portfolio-market-retry'));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('draws nothing where no page reads the markets again', () => {
  const { container } = render(<LendingMarketLoadFailed name="Aave Core" />);
  expect(container.textContent).toBe('');
});

it('says a failed card in one line under its name and reads the markets again from Retry (P190)', () => {
  const refresh = jest.fn(async () => {});
  const { container } = render(
    <PortfolioLendingActionsProvider value={actionsWith(refresh)}>
      <LendingMarketLoadFailedCard />
    </PortfolioLendingActionsProvider>,
  );
  // The line every failed read has, and nothing drawn beside it: the card's
  // own cards as outlines read as a card still loading
  expect(container.textContent).toBe(
    'referral_perks_load_failed__msgglobal.retry',
  );
  fireEvent.click(screen.getByTestId('earn-portfolio-market-retry'));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('draws no failed card where no page reads the markets again', () => {
  const { container } = render(<LendingMarketLoadFailedCard />);
  expect(container.textContent).toBe('');
});
