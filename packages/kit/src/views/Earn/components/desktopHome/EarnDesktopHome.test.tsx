/** @jest-environment jsdom */
import type { ComponentProps } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import BigNumber from 'bignumber.js';

import { useEarnHomeSelectionRequest } from '../../hooks/useEarnHomeSelectionRequest';

import { EarnDesktopHome } from './EarnDesktopHome';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtensionUiExpandTab: true },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    role,
    testID,
    display,
    onPress,
    'aria-selected': selected,
  }: ComponentProps<'div'> & {
    testID?: string;
    display?: string;
    onPress?: () => void;
  }) =>
    role === 'tab' ? (
      <button
        type="button"
        role="tab"
        data-testid={testID}
        aria-selected={selected}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div role={role} style={{ display }}>
        {children}
      </div>
    );
  return { XStack: Box, YStack: Box, SizableText: Box, useMedia: () => ({}) };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => jest.fn());
jest.mock('../../earnPhoneRollout', () => ({ useEarnPhonePhase: () => false }));
jest.mock('../../earnUtils', () => ({ EarnNavigation: {} }));
jest.mock('../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => true,
}));
jest.mock('../EarnHomeBanner', () => ({}));
jest.mock('../EarnTotalEarned/EarnEarningsPeriodContext', () => ({
  EarnEarningsPeriodProvider: ({ children }: ComponentProps<'div'>) => children,
}));
jest.mock('../FAQContent', () => ({}));
jest.mock('../phoneHome/EarnPhoneHomePage', () => ({}));
jest.mock('../phoneHome/EarnPhoneLoansTab', () => ({}));
jest.mock('../phoneHome/useEarnHomeModel', () => ({
  useEarnHomeModel: () => ({
    accountMarkets: {},
    wallet: {},
    hold: { rows: [], isLoaded: true },
    hideUnavailableHoldings: true,
  }),
}));
jest.mock('../PortfolioTabContent', () => ({
  PortfolioPendingTxsProvider: ({ children }: ComponentProps<'div'>) =>
    children,
}));
jest.mock('./EarnAccountMarketsError', () => ({}));
jest.mock('./EarnDesktopBorrowTab', () => ({
  EarnDesktopBorrowTab: () => <div>Loans panel</div>,
  useEarnDesktopOpenLoanPair: jest.fn(),
}));
jest.mock('./EarnDesktopEarnTab', () => ({
  EarnDesktopEarnTab: () => <div>Earn panel</div>,
}));
jest.mock('./EarnDesktopGuideController', () => ({
  EarnDesktopGuideController: () => null,
}));
jest.mock('./EarnDesktopHero', () => ({ EarnDesktopHero: () => null }));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: jest.fn(),
}));
jest.mock('./EarnDesktopRewardPills', () => ({}));
jest.mock('./EarnDesktopTiles', () => ({
  EarnDesktopTiles: ({ onOpenLoans }: { onOpenLoans: () => void }) => (
    <button type="button" onClick={onOpenLoans}>
      Loans tile
    </button>
  ),
}));
jest.mock('./EarnDesktopYourLoans', () => ({
  useEarnDesktopYourLoansProps: jest.fn(),
}));
jest.mock('./EarnPhoneHome', () => ({}));
jest.mock('./EarnPhoneLoansPreview', () => ({}));
jest.mock('./useEarnDesktopHoldData', () => ({
  useEarnDesktopOpenHoldRow: jest.fn(),
}));
jest.mock('./useEarnGuideHome', () => ({ useEarnGuideHome: jest.fn() }));
jest.mock('./useEarnRouterEntries', () => ({
  useEarnRouterEntries: () => ({}),
}));

const portfolioData: ComponentProps<typeof EarnDesktopHome>['portfolioData'] = {
  hasUnpricedPrincipal: false,
  investments: [],
  earnTotalFiatValue: new BigNumber(0),
  earnTotalEarnings24hFiatValue: new BigNumber(0),
  cachedOverviewTotalFiatValue: undefined,
  cachedOverviewEarnings24h: undefined,
  isLoading: false,
  isSettled: false,
  principalRead: 'pending',
  refresh: jest.fn(),
};

function Home({
  openAt,
  loansRequestAt,
}: {
  openAt: number;
  loansRequestAt?: number;
}) {
  const earnRequestAt = useEarnHomeSelectionRequest({
    path: '/defi?openAt=1',
    params: { openAt: String(openAt) },
  });
  return (
    <EarnDesktopHome
      portfolioData={portfolioData}
      bannerList={[]}
      isBannerLoading={false}
      faqList={[]}
      isFaqLoading={false}
      isActive
      onOpenPortfolio={jest.fn()}
      earnRequestAt={earnRequestAt}
      loansRequestAt={loansRequestAt}
    />
  );
}

it('selects Earn for each new home request and preserves manual selection on replay', () => {
  const view = render(<Home openAt={1} />);
  const earn = screen.getByTestId('earn-desktop-tab-earn');
  const loans = screen.getByTestId('earn-desktop-tab-loans');
  expect(earn.getAttribute('aria-selected')).toBe('true');

  fireEvent.click(loans);
  expect(loans.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByText('Loans panel').parentElement?.style.display).toBe(
    'flex',
  );
  expect(screen.getByText('Earn panel').parentElement?.style.display).toBe(
    'none',
  );

  view.rerender(<Home openAt={2} />);
  expect(earn.getAttribute('aria-selected')).toBe('true');
  expect(loans.getAttribute('aria-selected')).toBe('false');
  expect(screen.getByText('Earn panel').parentElement?.style.display).toBe(
    'flex',
  );
  expect(screen.getByText('Loans panel').parentElement?.style.display).toBe(
    'none',
  );

  fireEvent.click(loans);
  view.rerender(<Home openAt={2} />);
  view.rerender(<Home openAt={1} />);
  expect(loans.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByText('Loans panel').parentElement?.style.display).toBe(
    'flex',
  );

  view.rerender(<Home openAt={3} />);
  expect(earn.getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Loans tile' }));
  expect(loans.getAttribute('aria-selected')).toBe('true');
  view.rerender(<Home openAt={4} />);
  expect(earn.getAttribute('aria-selected')).toBe('true');
  view.rerender(<Home openAt={4} loansRequestAt={5} />);
  expect(loans.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByText('Loans panel').parentElement?.style.display).toBe(
    'flex',
  );
});
