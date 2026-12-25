/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnDesktopYourLoans } from './EarnDesktopYourLoans';

import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';

let mockIsWide = false;
let mockHideValue = false;
type IMockHealth = {
  text: string;
  value?: number;
  detail?: { status: { tag: string; badge: string } };
};
const mockReadLoanHealth = jest.fn(
  (_healthFactor?: unknown): IMockHealth => ({ text: '1.5' }),
);
const mockHealthTone = jest.fn((_value?: number) => 'neutral');

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    color,
    onPress,
  }: {
    children?: React.ReactNode;
    testID?: string;
    color?: string;
    onPress?: () => void;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div data-testid={testID} data-color={color} onClick={onPress}>
      {children}
    </div>
  );
  return {
    Badge: Box,
    Button: ({
      children,
      onPress,
    }: {
      children: React.ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    Icon: () => null,
    SizableText: Box,
    Skeleton: () => <div data-testid="loan-skeleton" />,
    Spinner: () => <div data-testid="loan-loading" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    getFontSize: () => 14,
    useMedia: () => ({ gtLg: mockIsWide }),
  };
});
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
// Masks as the real one does: the eye is on and the amount asks to hide
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({
    hideValue,
    children,
  }: {
    hideValue?: boolean;
    children: string;
  }) => <span>{hideValue && mockHideValue ? '****' : `$${children}`}</span>,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../../../Borrow/borrowMarketDisplayName', () => ({
  getBorrowMarketLabel: (market: { name: string }) => market.name,
}));
jest.mock('../../../Borrow/borrowUtils', () => ({ BorrowNavigation: {} }));
jest.mock('../../earnUtils', () => ({ EarnNavigation: {} }));
jest.mock('../../pages/EarnLoanRouter/loanRouter.utils', () => ({
  LOAN_HEALTH_TEXT_COLOR: {},
  getLoanHealthTone: (value?: number) => mockHealthTone(value),
}));
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
}));
jest.mock('./EarnLoanAssetLogos', () => ({ EarnLoanAssetLogos: () => null }));
jest.mock('../EarnListEmptyState', () => ({
  // A grey figure, which reads as a card still loading
  EarnEmptyPlaceholder: () => <div data-testid="earn-empty-placeholder" />,
}));
jest.mock('./EarnTickingTotal', () => ({ ASTERISK_DROP: 0.16 }));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
  usePressableSurface: () => ({ surface: '$bgSubdued', handlers: undefined }),
}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({
    rest: '$bgSubdued',
    hover: '$gray3',
    press: '$gray4',
  }),
}));
// The shared fold opens and shuts at once here; its motion is its own
jest.mock('@onekeyhq/kit/src/components/EarnFormFold', () => ({
  EarnFormFold: ({
    shows,
    children,
  }: {
    shows: boolean;
    children?: React.ReactNode;
  }) => (shows ? <div>{children}</div> : null),
}));
jest.mock('../../utils/earnListFoldTiming', () => ({
  getListFoldTiming: () => ({}),
}));
jest.mock('./EarnEasedSection', () => ({
  EasedSection: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('./earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    yourLoans: 'Your loans',
    loadFailed: 'Unable to load',
    more: (count: number) => `${count} more`,
  }),
}));
jest.mock('./earnDesktopHome.utils', () => ({
  sortLoansByRisk: (loans: IEarnDesktopAccountMarket[]) => loans,
  summarizeLoanPosition: () => ({
    collateralAssets: [],
    collateralValue: 1,
    debtAssets: [],
    debtValue: 1,
  }),
  readLoanHealth: (healthFactor?: unknown) => mockReadLoanHealth(healthFactor),
  formatLoanPositionNetApy: (reserves?: { netApy?: string }) =>
    reserves?.netApy,
}));

const makeMarket = (name: string, marketAddress = `0x${name}`) => ({
  name,
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress,
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
});
const makeLoan = (name: string, healthFactor?: string, netApy?: string) =>
  ({
    market: makeMarket(name),
    healthFactor,
    reserves: netApy ? { netApy } : undefined,
  }) as unknown as IEarnDesktopAccountMarket;
const entry = makeLoan('Aave');

beforeEach(() => {
  mockIsWide = false;
  mockHideValue = false;
  mockReadLoanHealth.mockImplementation(() => ({ text: '1.5' }));
  mockHealthTone.mockImplementation(() => 'neutral');
});

// Each loan's figure from its own Health Factor; at risk below 1.5, with the
// server's tag
const readFactors = () => {
  mockReadLoanHealth.mockImplementation((healthFactor) => {
    const value = Number(healthFactor);
    return value < 1.5
      ? {
          text: String(healthFactor),
          value,
          detail: { status: { tag: 'High Risk', badge: 'critical' } },
        }
      : { text: String(healthFactor), value };
  });
  mockHealthTone.mockImplementation((value) =>
    value !== undefined && value >= 1.5 ? 'success' : 'critical',
  );
};
const healthyLoans = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    makeLoan(
      `Loan ${index + 1}`,
      (1.6 + index / 10).toFixed(2),
      `-${(2 + index / 10).toFixed(2)}%`,
    ),
  );

it('keeps a successful loan visible while another market remains unresolved', () => {
  render(
    <EarnDesktopYourLoans
      loans={[entry]}
      isLoaded={false}
      hasError={false}
      onRetry={async () => undefined}
      accountScope="partial"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.getByText('Aave')).toBeTruthy();
  // The loans still to come hold their place as cards, not a spinner
  expect(screen.getAllByTestId('loan-skeleton').length).toBeGreaterThan(0);
  expect(screen.queryByTestId('loan-loading')).toBeNull();
});

it('does not portray an unresolved empty read as having no loans', () => {
  render(
    <EarnDesktopYourLoans
      loans={[]}
      isLoaded={false}
      hasError={false}
      onRetry={async () => undefined}
      accountScope="unresolved"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.getAllByTestId('loan-skeleton').length).toBeGreaterThan(0);
});

it('shows retry instead of a spinner when a market read has failed', async () => {
  const retry = jest.fn(async () => undefined);
  render(
    <EarnDesktopYourLoans
      loans={[]}
      isLoaded={false}
      hasError
      onRetry={retry}
      accountScope="failed"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.queryByTestId('loan-skeleton')).toBeNull();
  expect(screen.queryByTestId('loan-loading')).toBeNull();
  // The failure keeps a card's frame in the grid and says what failed
  expect(
    screen.getByTestId('earn-desktop-your-loan-failed').textContent,
  ).toContain('Unable to load');
  // No grey figures in it: grey is a card on its way
  expect(screen.queryAllByTestId('earn-empty-placeholder')).toHaveLength(0);
  await act(async () => {
    fireEvent.click(screen.getByRole('button'));
  });
  expect(retry).toHaveBeenCalledTimes(1);
});

it('keeps successful loans visible alongside a failed market retry', () => {
  render(
    <EarnDesktopYourLoans
      loans={[entry]}
      isLoaded={false}
      hasError
      onRetry={async () => undefined}
      accountScope="partial-failure"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.getByText('Aave')).toBeTruthy();
  expect(screen.getByRole('button')).toBeTruthy();
  expect(screen.queryByTestId('loan-loading')).toBeNull();
});

it('names the market a failed card stands for, once', () => {
  render(
    <EarnDesktopYourLoans
      loans={[entry]}
      isLoaded={false}
      hasError
      onRetry={async () => undefined}
      failedMarkets={[entry.market, makeMarket('Spark')]}
      accountScope="named-failure"
      onOpenMarket={() => undefined}
    />,
  );
  // Aave's card shows what was last read of it; Spark's failed card names it
  expect(screen.getAllByText('Aave')).toHaveLength(1);
  expect(screen.getByText('Spark')).toBeTruthy();
  expect(screen.getAllByTestId('earn-desktop-your-loan-failed')).toHaveLength(
    1,
  );
  expect(screen.queryAllByTestId('earn-empty-placeholder')).toHaveLength(0);
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

it('shows no empty loan section while the public catalog owns recovery', () => {
  render(
    <EarnDesktopYourLoans
      loans={[]}
      isLoaded={false}
      hasError
      accountScope="catalog-failure"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.queryByTestId('earn-desktop-your-loans')).toBeNull();
  expect(screen.queryByTestId('loan-skeleton')).toBeNull();
});

it('hides the amounts with the eye and keeps the health factor', () => {
  mockIsWide = true;
  const view = render(
    <EarnDesktopYourLoans
      loans={[entry]}
      isLoaded
      hasError={false}
      accountScope="amounts"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.getAllByText('$1')).toHaveLength(2);
  mockHideValue = true;
  view.rerender(
    <EarnDesktopYourLoans
      loans={[makeLoan('Aave')]}
      isLoaded
      hasError={false}
      accountScope="amounts"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.queryByText('$1')).toBeNull();
  expect(screen.getAllByText('****')).toHaveLength(2);
  expect(screen.getByText('1.5')).toBeTruthy();
});

it('tags the health factor only once the loan is at risk', () => {
  const health = (badge: string): IMockHealth => ({
    text: '1.5',
    detail: { status: { tag: `${badge} tag`, badge } },
  });
  mockReadLoanHealth.mockImplementation(() => health('success'));
  const view = render(
    <EarnDesktopYourLoans
      loans={[entry]}
      isLoaded
      hasError={false}
      accountScope="health"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.getByText('1.5')).toBeTruthy();
  expect(screen.queryByText('success tag')).toBeNull();
  for (const badge of ['warning', 'critical']) {
    mockReadLoanHealth.mockImplementation(() => health(badge));
    view.rerender(
      <EarnDesktopYourLoans
        loans={[makeLoan('Aave')]}
        isLoaded
        hasError={false}
        accountScope="health"
        onOpenMarket={() => undefined}
      />,
    );
    expect(screen.getByText(`${badge} tag`)).toBeTruthy();
  }
});

it('titles a row with its market alone, the network on its logo', () => {
  render(
    <EarnDesktopYourLoans
      loans={[entry]}
      isLoaded
      hasError={false}
      accountScope="title"
      onOpenMarket={() => undefined}
    />,
  );
  expect(screen.getByText('Aave')).toBeTruthy();
  expect(screen.queryByText('Ethereum')).toBeNull();
});

it.each([false, true])(
  'keeps a row for every loan up to six, all healthy too (wide: %s)',
  (isWide) => {
    mockIsWide = isWide;
    readFactors();
    const loans = healthyLoans(6);
    render(
      <EarnDesktopYourLoans
        loans={loans}
        isLoaded
        hasError={false}
        accountScope={`six-${String(isWide)}`}
        onOpenMarket={() => undefined}
      />,
    );
    loans.forEach(({ market }) =>
      expect(screen.getByText(market.name)).toBeTruthy(),
    );
    expect(screen.queryByTestId('earn-desktop-your-loans-more')).toBeNull();
  },
);

it.each([false, true])(
  'from seven shows five rows and folds the healthy rest under one line that opens in place (wide: %s)',
  (isWide) => {
    mockIsWide = isWide;
    readFactors();
    const loans = healthyLoans(8);
    render(
      <EarnDesktopYourLoans
        loans={loans}
        isLoaded
        hasError={false}
        accountScope={`eight-${String(isWide)}`}
        onOpenMarket={() => undefined}
      />,
    );
    const names = loans.map(({ market }) => market.name);
    names
      .slice(0, 5)
      .forEach((name) => expect(screen.getByText(name)).toBeTruthy());
    names
      .slice(5)
      .forEach((name) => expect(screen.queryByText(name)).toBeNull());
    const line = screen.getByTestId('earn-desktop-your-loans-more');
    expect(line.textContent).toContain('3 more');
    expect(line.textContent).toContain('perp_portfolio_health_status_healthy');
    // Wide, the line totals what the folded loans hold and owe under the
    // columns; narrow, it has no columns
    expect(screen.queryAllByText('$3')).toHaveLength(isWide ? 2 : 0);
    // Net APYs don't add up: the line leaves their column empty
    expect(line.textContent).not.toContain('%');

    fireEvent.click(line);
    names.forEach((name) => expect(screen.getByText(name)).toBeTruthy());
    // The line keeps its place, open
    expect(screen.getByTestId('earn-desktop-your-loans-more')).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-desktop-your-loans-more'));
    names
      .slice(5)
      .forEach((name) => expect(screen.queryByText(name)).toBeNull());
  },
);

it('never folds a loan at risk, which leads with its tag', () => {
  readFactors();
  const loans = [
    makeLoan('USDC | cbBTC', '1.08'),
    makeLoan('USDT | wstETH', '1.32'),
    ...healthyLoans(6),
  ];
  render(
    <EarnDesktopYourLoans
      loans={loans}
      isLoaded
      hasError={false}
      accountScope="at-risk"
      onOpenMarket={() => undefined}
    />,
  );
  ['USDC | cbBTC', 'USDT | wstETH', 'Loan 1', 'Loan 2', 'Loan 3'].forEach(
    (name) => expect(screen.getByText(name)).toBeTruthy(),
  );
  ['Loan 4', 'Loan 5', 'Loan 6'].forEach((name) =>
    expect(screen.queryByText(name)).toBeNull(),
  );
  expect(screen.getAllByText('High Risk')).toHaveLength(2);
  expect(
    screen.getByTestId('earn-desktop-your-loans-more').textContent,
  ).toContain('3 more');
});

it.each([false, true])(
  "writes each loan's Net APY as its card on My portfolio does, green for a gain only (wide: %s)",
  (isWide) => {
    mockIsWide = isWide;
    // A rate, not an amount: it stays in view with the amounts hidden
    mockHideValue = true;
    render(
      <EarnDesktopYourLoans
        loans={[
          makeLoan('Gain', '1.5', '2.35%'),
          makeLoan('Cost', '1.5', '-4.10%'),
          makeLoan('Unread', '1.5'),
        ]}
        isLoaded
        hasError={false}
        accountScope={`net-apy-${String(isWide)}`}
        onOpenMarket={() => undefined}
      />,
    );
    expect(screen.getByText('2.35%').getAttribute('data-color')).toBe(
      '$textSuccess',
    );
    // A loss is the normal cost of a loan, in the color of the text around
    // it: red is left for what is at risk (12-08)
    expect(screen.getByText('-4.10%').getAttribute('data-color')).toBe(
      isWide ? null : '$textSubdued',
    );
    expect(screen.getAllByText('–')).toHaveLength(1);
    // Wide, the label stands once over its column; narrow, every loan says it
    expect(screen.getAllByText(ETranslations.defi_net_apy)).toHaveLength(
      isWide ? 1 : 3,
    );
  },
);
