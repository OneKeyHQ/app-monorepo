/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { LendingAlerts, LendingCardScope } from './EarnLendingActions';

import type { IEarnLendingMarketRef } from './mobile/earnLendingPositions';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({ children }: { children: ReactNode }) => (
    <button type="button">{children}</button>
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
  () => ({ EManagePositionType: {} }),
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
  } as IBorrowMarketItem,
  accountId: 'acc',
  summary: {
    hasHistory: false,
    alerts: [
      {
        title: { text: 'Your position is close to liquidation' },
        badge: 'critical',
        buttons: [{ type: 'receive', text: { text: 'Receive' } }],
      },
      {
        title: { text: '' },
        description: { text: 'This reserve is frozen' },
        badge: 'warning',
        buttons: [{ type: 'bridge', text: { text: 'Swap' } }],
      },
      { title: { text: '' }, badge: 'info' },
    ],
  },
};

it("puts each of the market's warnings on one line of the card in its severity's color, with none of the old box's buttons (PORT-16)", () => {
  render(
    <LendingCardScope market={market}>
      <LendingAlerts />
    </LendingCardScope>,
  );
  const lines = screen.getAllByTestId('earn-portfolio-lending-alert');
  // A warning with no words draws no line
  expect(lines).toHaveLength(2);
  const liquidation = screen.getByText('Your position is close to liquidation');
  expect(liquidation.dataset.color).toBe('$textCritical');
  // Without a title, the line reads the description
  expect(screen.getByText('This reserve is frozen').dataset.color).toBe(
    '$textCaution',
  );
  expect(
    screen.getAllByTestId('alert-icon').map((icon) => icon.dataset.name),
  ).toEqual(['ErrorSolid', 'ErrorOutline']);
  expect(screen.queryByRole('button')).toBeNull();
});

it('shows one line per visible message and severity within a position', () => {
  const warning = { title: { text: 'Risk' }, badge: 'warning' } as const;
  const position: IEarnLendingMarketRef = {
    ...market,
    summary: {
      hasHistory: false,
      alerts: [
        warning,
        { ...warning, description: { text: 'More details' } },
        { title: { text: '' }, description: warning.title, badge: 'warning' },
        { ...warning, badge: 'critical' },
      ],
    },
  };
  render(
    <LendingCardScope market={position}>
      <LendingAlerts />
    </LendingCardScope>,
  );
  expect(screen.getAllByText('Risk').map((line) => line.dataset.color)).toEqual(
    ['$textCaution', '$textCritical'],
  );
});

it('draws nothing for a market with no warnings', () => {
  const { container } = render(
    <LendingCardScope
      market={{ ...market, summary: { hasHistory: false, alerts: [] } }}
    >
      <LendingAlerts />
    </LendingCardScope>,
  );
  expect(container.textContent).toBe('');
});
