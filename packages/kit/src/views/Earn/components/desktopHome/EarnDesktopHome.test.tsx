/** @jest-environment jsdom */
import type { ComponentProps } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import BigNumber from 'bignumber.js';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioInvestment } from '@onekeyhq/shared/types/staking';

import { useEarnHomeSelectionRequest } from '../../hooks/useEarnHomeSelectionRequest';

import { EarnDesktopHome } from './EarnDesktopHome';
import { earnDesktopHomeSnapshotStore } from './earnDesktopHomeSnapshotStore';
import { publishHomeNetWorth } from './earnNetWorthStore';

import type { EarnDesktopHero } from './EarnDesktopHero';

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
    onHoverIn,
    onFocus,
    onPressIn,
    'aria-selected': selected,
  }: ComponentProps<'div'> & {
    testID?: string;
    display?: string;
    onPress?: () => void;
    onHoverIn?: () => void;
    onFocus?: () => void;
    onPressIn?: () => void;
  }) =>
    role === 'tab' ? (
      <button
        type="button"
        role="tab"
        data-testid={testID}
        aria-selected={selected}
        onClick={onPress}
        onMouseEnter={onHoverIn}
        onFocus={onFocus}
        onMouseDown={onPressIn}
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
let mockWide = true;
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockWide,
}));
jest.mock('../EarnHomeBanner', () => ({}));
jest.mock('../EarnTotalEarned/EarnEarningsPeriodContext', () => ({
  EarnEarningsPeriodProvider: ({ children }: ComponentProps<'div'>) => children,
}));
jest.mock('../FAQContent', () => ({}));
jest.mock('../phoneHome/EarnPhoneHomePage', () => ({}));
jest.mock('../phoneHome/EarnPhoneLoansTab', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { ready: true, account: { id: 'account' } },
  }),
}));
jest.mock('../EarnTotalEarned/useEarnAccountTotalEarned', () => ({
  useEarnAccountTotalEarned: () => ({}),
}));
// What the page's token lists read, as the tests set it
const mockAssets = jest.fn((): Record<string, unknown> => ({}));
jest.mock('./useEarnPageAvailableAssets', () => ({
  useEarnPageAvailableAssets: () => mockAssets(),
}));
jest.mock('./earnNetWorthStore', () => ({
  getHomeNetWorthAccountKey: () => 'account',
  publishHomeNetWorth: jest.fn(),
  clearHomeNetWorth: jest.fn(),
}));
jest.mock('../PortfolioTabContent', () => ({
  PortfolioPendingTxsProvider: ({ children }: ComponentProps<'div'>) =>
    children,
}));
jest.mock('./EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: ({
    testID,
    onRetry,
    title,
  }: {
    testID: string;
    onRetry: () => void;
    title?: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onRetry} title={title}>
      Retry
    </button>
  ),
}));
jest.mock('./EarnDesktopBorrowTab', () => ({
  EarnDesktopBorrowTab: () => <div>Loans panel</div>,
  useEarnDesktopOpenLoanPair: jest.fn(),
}));
jest.mock('./EarnDesktopEarnTab', () => ({
  EarnDesktopEarnTab: ({
    positionReadState,
  }: Pick<typeof portfolioData, 'positionReadState'>) => (
    <div data-deposit={positionReadState?.('morpho', 'evm--1', 'USDC')}>
      Earn panel
    </div>
  ),
}));
jest.mock('./EarnDesktopGuideController', () => ({
  EarnDesktopGuideController: () => null,
}));
jest.mock('./EarnDesktopHero', () => ({
  EarnDesktopHero: (props: ComponentProps<typeof EarnDesktopHero>) => (
    <div
      data-testid="hero"
      data-value={props.totalFiatValue}
      data-income={props.earnings24h}
      data-empty={props.isEmptyPortfolio}
      data-positions={props.hasPositions}
      data-loading={props.isLoading}
      data-error={props.hasReadError}
      data-priced={props.hasPricedPrincipal}
      data-unpriced={props.hasUnpricedPosition}
      data-protocols={props.shares.top.map((item) => item.key).join(',')}
      data-cached-protocols={
        props.cachedShares?.top.map((item) => item.key).join(',') ?? ''
      }
    />
  ),
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: jest.fn(),
}));
jest.mock('./EarnDesktopRewardPills', () => ({}));
jest.mock('./EarnDesktopTiles', () => ({
  EarnDesktopTiles: ({
    onOpenLoans,
    holdRows,
    hasPositions,
    isLoading,
  }: {
    onOpenLoans: () => void;
    holdRows: Array<{ offersUnavailable?: boolean }>;
    hasPositions: boolean;
    isLoading: boolean;
  }) => (
    <button
      type="button"
      data-testid="tiles"
      data-hold-count={holdRows.length}
      data-hold-disabled={
        holdRows.length > 0 &&
        holdRows.every((row) => row.offersUnavailable === true)
      }
      data-has-positions={hasPositions}
      data-loading={isLoading}
      onClick={onOpenLoans}
    >
      Loans tile
    </button>
  ),
}));
jest.mock('./EarnDesktopYourLoans', () => ({
  useEarnDesktopYourLoansProps: jest.fn(),
}));
jest.mock('./EarnPhoneHome', () => ({
  EarnPhoneHome: ({
    header,
    assetsError,
  }: ComponentProps<typeof import('./EarnPhoneHome').EarnPhoneHome>) => (
    <>
      {header}
      {assetsError}
    </>
  ),
}));
jest.mock('./EarnPhoneLoansPreview', () => ({}));

function loan(fiatValue: string, accountDataUnavailable = false, amount = '1') {
  return {
    market: { provider: 'aave', networkId: 'evm--56' },
    reserves: {
      borrowed: { assets: [{ borrowedAmount: { amount, fiatValue } }] },
    },
    accountDataUnavailable,
  };
}

function markets(loans: ReturnType<typeof loan>[] = [], accountScope = 'A') {
  const hasError = loans.some((entry) => entry.accountDataUnavailable);
  return {
    accountScope,
    entries: loans,
    loans,
    hasPositionSnapshot: !hasError,
    isLoaded: !hasError,
    hasError,
  };
}

const mockMarkets = jest.fn(markets);
let mockAccountAligned = true;
// What the holdings read adds, as the tests set it
const mockHold = jest.fn((): Record<string, unknown> => ({}));

jest.mock('./useEarnDesktopHoldData', () => ({
  useEarnDesktopOpenHoldRow: jest.fn(),
  useEarnDesktopHoldData: () => ({
    isAccountAligned: mockAccountAligned,
    marketList: [],
    accountMarkets: mockMarkets(),
    wallet: { isLoaded: true },
    hold: {
      rows: [],
      isLoaded: true,
      isDisplayUnavailable: true,
      ...mockHold(),
    },
    lending: {
      lendingTotal: 0,
      interest24h: 0,
      lendingSupplies: [],
      supplied: new Map(),
    },
  }),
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
  openAt = 1,
  previousDesktopDesign,
  loansRequestAt,
  data = portfolioData,
  value,
  income,
}: {
  openAt?: number;
  previousDesktopDesign?: boolean;
  loansRequestAt?: number;
  data?: typeof portfolioData;
  value?: string;
  income?: string;
}) {
  const earnRequestAt = useEarnHomeSelectionRequest({
    path: '/defi?openAt=1',
    params: { openAt: String(openAt) },
  });
  return (
    <EarnDesktopHome
      previousDesktopDesign={previousDesktopDesign}
      portfolioData={data}
      displayTotalFiatValue={value}
      displayEarnings24h={income}
      onRefresh={jest.fn()}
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

const position = (
  code: string,
  totalFiatValue: string,
): IEarnPortfolioInvestment => ({
  protocol: { providerDetail: { code, name: code, logoURI: '' } },
  network: { networkId: 'evm--56', name: 'BNB Chain', logoURI: '' },
  assets: [],
  airdropAssets: [],
  totalFiatValue,
  earnings24hFiatValue: '0.12',
});

beforeEach(() => {
  mockWide = true;
  mockAccountAligned = true;
  earnDesktopHomeSnapshotStore.resetForTest();
  jest.mocked(publishHomeNetWorth).mockClear();
  mockMarkets.mockReturnValue(markets());
  mockAssets.mockReturnValue({});
  mockHold.mockReturnValue({});
});

// OK-69806: tokens that could not be read were said twice on a wide screen,
// over the tabs and in the Earn tab's list, each with a Retry of its own
describe('the line over the tabs for a read that failed', () => {
  const retryAssets = jest.fn(async () => undefined);
  const retryHold = jest.fn(async () => undefined);

  beforeEach(() => {
    retryAssets.mockClear();
    retryHold.mockClear();
  });

  it("leaves tokens the Earn tab's list is missing to that list's own Retry", () => {
    mockAssets.mockReturnValue({
      hasAssetError: true,
      hasMissingAssetError: true,
      retryAssets,
    });
    render(<Home />);
    expect(screen.getByText('Earn panel')).toBeTruthy();
    expect(screen.queryByTestId('earn-assets-retry')).toBeNull();
  });

  // The Earn tab's list is out of view under the Loans tab: the cards over
  // the tabs come from the same tokens, so the line says them there
  it('says the missing tokens over the tabs while the Loans tab is open', () => {
    mockAssets.mockReturnValue({
      hasAssetError: true,
      hasMissingAssetError: true,
      retryAssets,
    });
    render(<Home />);
    fireEvent.click(screen.getByTestId('earn-desktop-tab-loans'));
    fireEvent.click(screen.getByTestId('earn-assets-retry'));
    expect(retryAssets).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('earn-desktop-tab-earn'));
    expect(screen.queryByTestId('earn-assets-retry')).toBeNull();
  });

  it('says holdings that could not be read, and reads only those again', () => {
    mockAssets.mockReturnValue({
      hasAssetError: true,
      hasMissingAssetError: true,
      retryAssets,
    });
    mockHold.mockReturnValue({ failedSymbols: ['SOL'], retry: retryHold });
    const view = render(<Home />);
    expect(screen.queryByTestId('earn-assets-retry')).toBeNull();
    mockMarkets.mockReturnValue(markets([loan('3')]));
    view.rerender(<Home />);
    fireEvent.click(screen.getByTestId('earn-assets-retry'));
    expect(retryHold).toHaveBeenCalledTimes(1);
    expect(retryAssets).not.toHaveBeenCalled();
  });

  it('ignores a late holdings failure on the narrow empty home', () => {
    mockWide = false;
    const empty: typeof portfolioData = {
      ...portfolioData,
      isSettled: true,
      principalRead: 'complete',
    };
    const view = render(<Home data={empty} />);
    mockHold.mockReturnValue({ failedSymbols: ['USDC'], retry: retryHold });
    view.rerender(<Home data={empty} />);
    expect(screen.queryByTestId('earn-assets-retry')).toBeNull();
  });

  it('says a refresh of the tokens that failed while the list keeps its rows, as that list does not', () => {
    mockAssets.mockReturnValue({
      hasAssetError: true,
      hasMissingAssetError: false,
      retryAssets,
    });
    render(<Home />);
    fireEvent.click(screen.getByTestId('earn-assets-retry'));
    expect(retryAssets).toHaveBeenCalledTimes(1);
    expect(retryHold).not.toHaveBeenCalled();
  });
});

it('shows the available subtotal less debt after a timeout and restores the total on retry', () => {
  mockMarkets.mockReturnValue(markets([loan('3')]));
  const good = position('native', '37');
  const stale = position('unitas', '70');
  const partial: typeof portfolioData = {
    ...portfolioData,
    retryFailedPositions: jest.fn(),
    investments: [stale, good],
    availableInvestments: [good],
    isSettled: true,
    principalRead: 'failed',
  };
  const view = render(<Home data={partial} value="37" income="0.12" />);
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({
    value: '34',
    priced: 'true',
    loading: 'false',
    error: 'true',
    positions: 'true',
    empty: 'false',
    protocols: 'native',
  });
  expect(hero.dataset.income).toBeUndefined();
  expect(screen.getByTestId('earn-home-data-retry').title).toBe(
    ETranslations.subsidy_records_partial__msg,
  );
  expect(publishHomeNetWorth).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('earn-home-data-retry'));
  expect(partial.retryFailedPositions).toHaveBeenCalledTimes(1);
  view.rerender(
    <Home
      data={{
        ...partial,
        principalRead: 'complete',
        availableInvestments: undefined,
      }}
      value="107"
      income="0.24"
    />,
  );
  expect(hero.dataset).toMatchObject({
    value: '104',
    priced: 'true',
    error: 'false',
    income: '0.24',
    protocols: 'unitas,native',
  });
  expect(screen.queryByTestId('earn-home-data-retry')).toBeNull();
  expect(publishHomeNetWorth).toHaveBeenCalledWith(
    expect.objectContaining({ value: '104', earnings24h: '0.24' }),
  );
});

it('waits for the first read, then avoids an empty home when only a failed cached vault remains', () => {
  const view = render(<Home />);
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({ loading: 'true', empty: 'false' });
  const failed: typeof portfolioData = {
    ...portfolioData,
    isSettled: true,
    principalRead: 'failed',
    investments: [position('unitas', '70')],
    availableInvestments: [],
  };
  mockMarkets.mockReturnValue({
    ...markets(),
    hasPositionSnapshot: false,
    isLoaded: false,
  });
  view.rerender(<Home data={failed} />);
  expect(hero.dataset).toMatchObject({ loading: 'true', empty: 'false' });

  mockMarkets.mockReturnValue(markets());
  view.rerender(<Home data={failed} />);
  expect(hero.dataset).toMatchObject({
    loading: 'false',
    positions: 'false',
    empty: 'false',
    error: 'true',
    value: '0',
    unpriced: 'true',
    priced: 'false',
  });
  expect(hero.dataset.income).toBeUndefined();
  expect(screen.getByTestId('earn-home-data-retry')).toBeTruthy();
  expect(publishHomeNetWorth).not.toHaveBeenCalled();
});

it('keeps the normal net worth calculation and withholds a subtotal if debt is uncertain', () => {
  const data: typeof portfolioData = {
    ...portfolioData,
    isSettled: true,
    principalRead: 'complete',
    investments: [position('native', '37')],
  };
  // The Loans list filters out markets whose reported token amount is zero.
  const rounded = { ...markets([loan('3', false, '0')]), loans: [] };
  mockMarkets.mockReturnValue(rounded);
  const view = render(<Home data={data} value="37" />);
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({ value: '37', priced: 'true' });
  expect(publishHomeNetWorth).toHaveBeenCalledWith(
    expect.objectContaining({ value: '37' }),
  );
  jest.mocked(publishHomeNetWorth).mockClear();

  for (const state of [
    { ...markets(), hasPositionSnapshot: false, isLoaded: false },
    markets([loan('0')]),
    markets([loan('Infinity')]),
    markets([loan('-3')]),
    markets([loan('', false, '')]),
    rounded,
  ]) {
    mockMarkets.mockReturnValue(state);
    view.rerender(
      <Home data={{ ...data, principalRead: 'failed' }} value="37" />,
    );
    expect(hero.dataset.priced).toBe('false');
    if (state.hasPositionSnapshot) {
      expect(screen.getByTestId('earn-home-data-retry').title).toBe('');
    }
  }
  // Once a market is in Loans, its other assets are also deducted.
  const mixed = loan('3');
  mixed.reserves.borrowed.assets.push({
    borrowedAmount: { amount: '0', fiatValue: '2' },
  });
  mockMarkets.mockReturnValue(markets([mixed]));
  view.rerender(
    <Home data={{ ...data, principalRead: 'failed' }} value="37" />,
  );
  expect(hero.dataset).toMatchObject({ value: '32', priced: 'true' });
  expect(publishHomeNetWorth).not.toHaveBeenCalled();
});

it('counts only verified loans when markets also fail and ignores the last cached loan if all fail', () => {
  const data: typeof portfolioData = {
    ...portfolioData,
    isSettled: true,
    principalRead: 'failed',
    availableInvestments: [],
  };
  const unavailable = loan('100', true);
  mockMarkets.mockReturnValue(markets([unavailable, loan('3')]));
  const view = render(<Home data={data} />);
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({
    value: '-3',
    priced: 'false',
    error: 'true',
    positions: 'true',
    empty: 'false',
  });
  mockMarkets.mockReturnValue(markets([unavailable]));
  view.rerender(<Home data={data} />);
  expect(hero.dataset).toMatchObject({
    value: '0',
    positions: 'false',
    empty: 'false',
    error: 'true',
    loading: 'false',
  });
  expect(hero.dataset.income).toBeUndefined();
  expect(screen.getByTestId('earn-home-data-retry')).toBeTruthy();
  expect(publishHomeNetWorth).not.toHaveBeenCalled();
});

it('shows available wide positions without publishing partial totals or inventing missing earnings', () => {
  const partial: typeof portfolioData = {
    ...portfolioData,
    isSettled: true,
    principalRead: 'complete',
    investments: [position('native', '37')],
    reportedPositions: [],
    positionClaims: [],
    hasRetainedPrincipal: true,
    hasIncompletePrincipal: true,
  };
  const view = render(
    <Home
      data={{ ...partial, isSettled: false, principalRead: 'pending' }}
      value="37"
    />,
  );
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({
    value: '37',
    priced: 'true',
    loading: 'false',
  });
  expect(screen.queryByTestId('earn-home-data-retry')).toBeNull();
  view.rerender(<Home data={partial} value="37" income="0.12" />);
  expect(hero.dataset).toMatchObject({
    value: '37',
    priced: 'true',
    error: 'true',
    protocols: 'native',
    empty: 'false',
  });
  expect(publishHomeNetWorth).not.toHaveBeenCalled();

  view.rerender(
    <Home
      data={{ ...partial, hasUnavailableEarnings: true }}
      value="37"
      income="0"
    />,
  );
  expect(hero.dataset.income).toBeUndefined();

  view.rerender(<Home data={{ ...partial, investments: [] }} />);
  expect(hero.dataset).toMatchObject({
    positions: 'false',
    empty: 'false',
    error: 'true',
    value: '0',
  });
  expect(publishHomeNetWorth).not.toHaveBeenCalled();
});

it('does not count an unpriced pending withdrawal as an empty account', () => {
  const complete: typeof portfolioData = {
    ...portfolioData,
    isSettled: true,
    principalRead: 'complete',
  };
  const view = render(
    <Home data={{ ...complete, hasUnpricedPrincipal: true }} />,
  );
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({
    empty: 'false',
    positions: 'true',
    unpriced: 'true',
    priced: 'false',
  });
  view.rerender(<Home data={complete} />);
  expect(hero.dataset).toMatchObject({
    empty: 'true',
    positions: 'false',
    unpriced: 'false',
  });
});

it('withholds net worth on missing debt even with fully priced vaults', () => {
  mockMarkets.mockReturnValue(markets([loan('100', true)]));
  render(
    <Home
      data={{
        ...portfolioData,
        isSettled: true,
        principalRead: 'complete',
        investments: [position('native', '37')],
      }}
      value="37"
      income="1"
    />,
  );
  const hero = screen.getByTestId('hero');
  expect(hero.dataset).toMatchObject({
    error: 'true',
    priced: 'false',
    empty: 'false',
  });
  expect(hero.dataset.income).toBeUndefined();
  expect(screen.getByTestId('earn-home-data-retry')).toBeTruthy();
  expect(publishHomeNetWorth).not.toHaveBeenCalled();
});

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

it('keeps Loans unmounted during cold start and preloads it hidden when pointed at', () => {
  render(<Home openAt={10} />);
  expect(screen.queryByText('Loans panel')).toBeNull();

  fireEvent.mouseEnter(screen.getByTestId('earn-desktop-tab-loans'));
  expect(screen.getByText('Loans panel').parentElement?.style.display).toBe(
    'none',
  );
});

describe('net worth when the home changes readers', () => {
  const settled: typeof portfolioData = {
    ...portfolioData,
    isSettled: true,
    principalRead: 'complete',
    investments: [position('native', '37')],
  };
  const waitingMarkets = {
    ...markets(),
    hasPositionSnapshot: false,
    isLoaded: false,
  };
  const hero = () => screen.getByTestId('hero').dataset;
  describe('Electron account switches', () => {
    const desktop = platformEnv.isDesktop;
    beforeEach(() => {
      platformEnv.isDesktop = true;
    });
    afterEach(() => {
      platformEnv.isDesktop = desktop;
    });

    it('does not settle B with A positions when the selected account changes ahead of the active account', () => {
      const accountA = { ...settled, positionReadState: () => 37 };
      const view = render(<Home data={accountA} value="37" />);
      const table = () => screen.getByText('Earn panel').dataset;
      expect(table().deposit).toBe('37');
      jest.mocked(publishHomeNetWorth).mockClear();
      mockAccountAligned = false;
      mockMarkets.mockReturnValue(markets([], 'B'));
      view.rerender(<Home data={accountA} value="37" />);
      expect(hero().loading).toBe('true');
      expect(table().deposit).toBeUndefined();
      mockAccountAligned = true;
      view.rerender(
        <Home data={{ ...settled, hasSettledRead: false }} value="8" />,
      );
      expect(hero().loading).toBe('true');
      expect(publishHomeNetWorth).not.toHaveBeenCalled();
      view.rerender(
        <Home data={{ ...settled, hasSettledRead: true }} value="12" />,
      );
      expect(hero()).toMatchObject({ loading: 'false', value: '12' });
    });

    it('waits for the new Electron account on both a cold switch and a cached return', () => {
      const view = render(<Home data={settled} value="37" />);
      expect(hero()).toMatchObject({ loading: 'false', value: '37' });
      jest.mocked(publishHomeNetWorth).mockClear();

      mockMarkets.mockReturnValue({ ...waitingMarkets, accountScope: 'B' });
      const partial = {
        ...portfolioData,
        isLoading: true,
        hasSettledRead: false,
        investments: [position('native', '8')],
      };
      view.rerender(<Home data={partial} value="8" />);
      expect(hero()).toMatchObject({ loading: 'true', empty: 'false' });
      mockMarkets.mockReturnValue(markets([loan('3')], 'B'));
      mockWide = false;
      view.rerender(<Home data={partial} value="8" />);
      expect(hero().loading).toBe('true');
      expect(publishHomeNetWorth).not.toHaveBeenCalled();

      const complete = (value: string) => ({
        ...settled,
        investments: [position('native', value)],
        hasSettledRead: true,
      });
      view.rerender(<Home data={complete('15')} value="15" />);
      expect(hero()).toMatchObject({ loading: 'false', value: '12' });
      jest.mocked(publishHomeNetWorth).mockClear();

      mockMarkets.mockReturnValue(markets());
      view.rerender(
        <Home data={{ ...settled, hasSettledRead: false }} value="37" />,
      );
      expect(hero().loading).toBe('true');
      mockMarkets.mockReturnValue({ ...markets(), isLoaded: false });
      view.rerender(<Home data={complete('38')} value="38" />);
      expect(hero().loading).toBe('true');
      expect(publishHomeNetWorth).not.toHaveBeenCalled();
      mockMarkets.mockReturnValue(markets([loan('4')]));
      view.rerender(<Home data={complete('38')} value="38" />);
      expect(hero()).toMatchObject({ loading: 'false', value: '34' });
      expect(publishHomeNetWorth).toHaveBeenCalledWith(
        expect.objectContaining({ value: '34' }),
      );
    });

    it('waits on a rapid Electron return and exits loading on debt failure or verified empty results', () => {
      const view = render(<Home data={settled} value="37" />);
      jest.mocked(publishHomeNetWorth).mockClear();
      mockMarkets.mockReturnValue({ ...waitingMarkets, accountScope: 'B' });
      view.rerender(<Home />);
      mockMarkets.mockReturnValue(markets());
      view.rerender(
        <Home data={{ ...settled, hasSettledRead: false }} value="37" />,
      );
      expect(hero().loading).toBe('true');
      expect(publishHomeNetWorth).not.toHaveBeenCalled();
      mockMarkets.mockReturnValue(markets([loan('1', true)]));
      view.rerender(<Home data={settled} value="37" />);
      expect(hero()).toMatchObject({
        loading: 'false',
        error: 'true',
        priced: 'false',
      });
      expect(publishHomeNetWorth).not.toHaveBeenCalled();
      mockMarkets.mockReturnValue(markets([], 'B'));
      view.rerender(
        <Home data={{ ...settled, investments: [], hasSettledRead: false }} />,
      );
      expect(hero()).toMatchObject({ loading: 'true', empty: 'false' });
      view.rerender(
        <Home data={{ ...settled, investments: [], hasSettledRead: true }} />,
      );
      expect(hero()).toMatchObject({ loading: 'false', empty: 'true' });
    });
  });

  it('keeps the same Electron balance visible on resize during a silent refresh and hides it on a loan failure', () => {
    const desktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
      mockMarkets.mockReturnValue(markets([loan('3')]));
      const view = render(<Home data={settled} value="37" />);
      expect(hero()).toMatchObject({ loading: 'false', value: '34' });
      mockWide = false;
      mockMarkets.mockReturnValue({ ...markets([loan('3')]), isLoaded: false });
      view.rerender(
        <Home
          data={{ ...settled, isLoading: true, hasSettledRead: false }}
          value="37"
        />,
      );
      expect(hero()).toMatchObject({ loading: 'false', value: '34' });
      mockMarkets.mockReturnValue(markets([loan('3', true)]));
      view.rerender(<Home data={settled} value="37" />);
      expect(hero()).toMatchObject({ priced: 'false', error: 'true' });
    } finally {
      platformEnv.isDesktop = desktop;
    }
  });

  it('waits for both reads on resize, including a refresh of cached principal', () => {
    mockMarkets.mockReturnValue(markets([loan('3')]));
    const view = render(<Home data={settled} value="37" />);
    expect(hero()).toMatchObject({ loading: 'false', value: '34' });
    jest.mocked(publishHomeNetWorth).mockClear();

    mockWide = false;
    mockMarkets.mockReturnValue(waitingMarkets);
    view.rerender(<Home data={settled} value="37" />);
    expect(hero().loading).toBe('true');

    mockMarkets.mockReturnValue(markets([loan('3')]));
    view.rerender(
      <Home data={{ ...settled, isLoading: true, investments: [] }} />,
    );
    expect(hero().loading).toBe('true');
    expect(publishHomeNetWorth).not.toHaveBeenCalled();

    view.rerender(<Home data={settled} value="38" />);
    expect(hero()).toMatchObject({ loading: 'false', value: '35' });
    expect(publishHomeNetWorth).toHaveBeenCalledWith(
      expect.objectContaining({ value: '35' }),
    );
    view.rerender(<Home data={{ ...settled, isLoading: true }} value="38" />);
    expect(hero()).toMatchObject({ loading: 'false', value: '35' });
  });

  it('waits out a cached principal failure and a previous market generation', () => {
    const view = render(<Home data={settled} value="37" />);
    mockWide = false;
    mockMarkets.mockReturnValue(waitingMarkets);
    view.rerender(
      <Home data={{ ...settled, principalRead: 'failed', isLoading: true }} />,
    );
    view.rerender(<Home data={settled} value="37" />);
    expect(hero().loading).toBe('true');

    mockWide = true;
    mockMarkets.mockReturnValue({ ...markets(), isLoaded: false });
    view.rerender(<Home data={settled} value="37" />);
    expect(hero().loading).toBe('true');
    mockMarkets.mockReturnValue(markets());
    view.rerender(
      <Home data={{ ...settled, hasSettledRead: false }} value="37" />,
    );
    expect(hero().loading).toBe('true');
    view.rerender(
      <Home data={{ ...settled, isLoading: true, investments: [] }} />,
    );
    expect(hero().loading).toBe('true');
    view.rerender(<Home data={settled} value="39" />);
    expect(hero()).toMatchObject({ loading: 'false', value: '39' });
  });

  it('distinguishes a remounted phone list from an initial read', () => {
    mockWide = false;
    mockMarkets.mockReturnValue(waitingMarkets);
    const view = render(
      <Home previousDesktopDesign data={settled} value="37" />,
    );
    expect(hero().loading).toBe('true');
    mockMarkets.mockReturnValue(markets());
    view.rerender(
      <Home data={{ ...settled, principalRead: 'failed' }} value="37" />,
    );
    expect(hero()).toMatchObject({ loading: 'false', error: 'true' });
  });

  it('keeps first-read progress and ends an interrupted handoff on failure', () => {
    mockMarkets.mockReturnValue(waitingMarkets);
    const view = render(<Home data={settled} value="37" />);
    expect(hero()).toMatchObject({ loading: 'false', value: '37' });
    mockMarkets.mockReturnValue(markets());
    view.rerender(<Home data={settled} value="37" />);
    mockWide = false;
    mockMarkets.mockReturnValue(waitingMarkets);
    view.rerender(<Home data={settled} value="37" />);
    mockWide = true;
    view.rerender(<Home data={settled} value="37" />);
    expect(hero().loading).toBe('true');

    mockMarkets.mockReturnValue(markets([loan('3', true)]));
    view.rerender(<Home data={settled} value="37" />);
    expect(hero()).toMatchObject({ loading: 'false', error: 'true' });
    mockMarkets.mockReturnValue(markets());
    view.rerender(<Home data={{ ...settled, investments: [] }} />);
    expect(hero()).toMatchObject({ loading: 'false', empty: 'true' });
  });
});

describe('desktop home snapshot reuse for protocol split and Hold-to-Earn', () => {
  const settledPositionData: typeof portfolioData = {
    ...portfolioData,
    investments: [
      {
        ...position('morpho', '60'),
        assets: [
          {
            token: {
              info: {
                symbol: 'USDC',
                name: 'USDC',
                address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
                decimals: 6,
                logoURI: '',
              },
              amount: '60',
              price: '1',
            },
            metadata: {
              fiatValue: '60',
              protocol: {
                providerDetail: { code: 'morpho', name: 'Morpho', logoURI: '' },
              },
              network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
            },
          } as unknown as IEarnPortfolioInvestment['assets'][number],
        ],
      },
    ],
    isSettled: true,
    principalRead: 'complete',
  };

  it('keeps the empty portfolio on trending tiles even with eligible spot assets', () => {
    const sampleHoldRow = {
      key: 'usdc',
      token: { symbol: 'USDC', logoURI: 'https://example.org/usdc-wallet.png' },
      asset: { symbol: 'USDC', logoURI: 'https://example.org/usdc.png' },
      networkIds: ['evm--1'],
      offers: [],
      amount: '100',
      fiatValueUsd: '100',
    };
    mockHold.mockReturnValue({
      rows: [sampleHoldRow],
      isLoaded: true,
      isDisplayUnavailable: false,
    });
    const emptySettled: typeof portfolioData = {
      ...portfolioData,
      investments: [],
      isSettled: true,
      principalRead: 'complete',
    };
    // A cold recommendation can finish before the portfolio read.
    const view = render(<Home />);
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      holdCount: '0',
    });
    view.rerender(<Home data={emptySettled} value="0" income="0" />);
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      holdCount: '0',
      holdDisabled: 'false',
    });

    // A revisit must not bring back the spot-only wallet's recommendations.
    mockHold.mockReturnValue({
      rows: [],
      isLoaded: false,
      isDisplayUnavailable: false,
    });
    view.unmount();
    render(
      <Home data={{ ...portfolioData, isLoading: true, isSettled: false }} />,
    );
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      holdCount: '0',
      holdDisabled: 'false',
    });
  });

  it('skips waiting for Hold-to-Earn balances once an empty portfolio is confirmed and on revisit', () => {
    mockHold.mockReturnValue({
      rows: [],
      isLoaded: false,
      isDisplayUnavailable: false,
    });
    const emptySettled: typeof portfolioData = {
      ...portfolioData,
      investments: [],
      isSettled: true,
      principalRead: 'complete',
    };
    const view = render(<Home data={emptySettled} value="0" income="0" />);
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      hasPositions: 'false',
      holdCount: '0',
    });

    // Revisit while positions and hold are still loading: uses saved empty snapshot
    view.unmount();
    render(
      <Home data={{ ...portfolioData, isLoading: true, isSettled: false }} />,
    );
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      hasPositions: 'false',
      holdCount: '0',
    });
  });

  it('reuses cached protocol split and read-only Hold-to-Earn rows on revisit until live offers settle, and isolates snapshots per account scope', () => {
    const sampleHoldRow = {
      key: 'usdc',
      token: { symbol: 'USDC', logoURI: 'https://example.org/usdc-wallet.png' },
      asset: { symbol: 'USDC', logoURI: 'https://example.org/usdc.png' },
      networkIds: ['evm--1'],
      offers: [],
      amount: '60',
      fiatValueUsd: '60',
    };
    mockHold.mockReturnValue({
      rows: [sampleHoldRow],
      isLoaded: true,
      isDisplayUnavailable: false,
    });
    const first = render(
      <Home data={settledPositionData} value="60" income="1.2" />,
    );
    expect(screen.getByTestId('hero').dataset.protocols).toBe('morpho');
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      hasPositions: 'true',
      holdCount: '1',
      holdDisabled: 'false',
    });
    first.unmount();

    // Revisit account A while both portfolio and hold are loading: cached row is marked offersUnavailable (read-only)
    mockHold.mockReturnValue({
      rows: [],
      isLoaded: false,
      isDisplayUnavailable: false,
    });
    const revisit = render(
      <Home data={{ ...portfolioData, isLoading: true, isSettled: false }} />,
    );
    expect(screen.getByTestId('hero').dataset.cachedProtocols).toBe('morpho');
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      hasPositions: 'true',
      holdCount: '1',
      holdDisabled: 'true',
    });

    // If live hold request fails, cached row stays read-only while retry banner is shown
    mockHold.mockReturnValue({
      rows: [],
      isLoaded: true,
      isDisplayUnavailable: true,
      failedSymbols: ['USDC'],
      retry: jest.fn(async () => undefined),
    });
    revisit.rerender(
      <Home data={settledPositionData} value="60" income="1.2" />,
    );
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      holdCount: '1',
      holdDisabled: 'true',
    });
    expect(screen.getByTestId('earn-assets-retry')).toBeTruthy();

    // Once live hold settles, rows become actionable again
    mockHold.mockReturnValue({
      rows: [sampleHoldRow],
      isLoaded: true,
      isDisplayUnavailable: false,
    });
    revisit.rerender(
      <Home data={settledPositionData} value="60" income="1.2" />,
    );
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      holdCount: '1',
      holdDisabled: 'false',
    });

    // Switch to uncached account B: must not leak account A's snapshot or block with a Hold-to-Earn skeleton
    mockMarkets.mockReturnValue(markets([], 'B'));
    mockHold.mockReturnValue({
      rows: [],
      isLoaded: false,
      isDisplayUnavailable: false,
    });
    revisit.rerender(
      <Home data={{ ...portfolioData, isLoading: true, isSettled: false }} />,
    );
    expect(screen.getByTestId('hero').dataset.cachedProtocols).toBe('');
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      loading: 'false',
      hasPositions: 'true',
      holdCount: '0',
    });

    // Empty-position revisit on account A with cached hold rows must not expose Retry when getHoldingEarn fails
    mockMarkets.mockReturnValue(markets([], 'A'));
    mockHold.mockReturnValue({
      rows: [],
      isLoaded: true,
      isDisplayUnavailable: true,
      failedSymbols: ['USDC'],
      retry: jest.fn(async () => undefined),
    });
    revisit.rerender(
      <Home
        data={{
          ...portfolioData,
          investments: [],
          isLoading: false,
          isSettled: true,
          principalRead: 'complete',
        }}
      />,
    );
    expect(screen.getByTestId('tiles').dataset).toMatchObject({
      hasPositions: 'false',
      holdCount: '0',
      holdDisabled: 'false',
    });
    expect(screen.queryByTestId('earn-assets-retry')).toBeNull();
  });
});
