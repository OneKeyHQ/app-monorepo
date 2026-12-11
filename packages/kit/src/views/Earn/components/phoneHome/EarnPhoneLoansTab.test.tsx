/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnPhoneLoansTab } from './EarnPhoneLoansTab';

import type {
  IEarnDesktopLoanPair,
  IEarnDesktopMarketReserves,
} from '../desktopHome/earnDesktopHome.utils';
import type { IEarnDesktopAccountMarket } from '../desktopHome/useEarnDesktopHomeData';

type IBoxProps = { children?: ReactNode; testID?: string };

let mockHideValue = false;
let mockList: Record<string, unknown> = {};

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children, testID }: IBoxProps) => (
    <div data-testid={testID}>{children}</div>
  );
  return {
    Icon: () => null,
    IconButton: ({
      testID,
      onPress,
      'aria-label': label,
    }: {
      testID?: string;
      onPress?: () => void;
      'aria-label'?: string;
    }) => (
      <button
        type="button"
        aria-label={label}
        data-testid={testID}
        onClick={onPress}
      />
    ),
    Popover: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <div>
        {renderTrigger}
        {renderContent}
      </div>
    ),
    SizableText: Box,
    Skeleton: () => <div data-testid="skeleton" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    getFontSize: () => 14,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values?.query ? `${id}:${values.query}` : id,
  }),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    children,
    testID,
    onPress,
  }: IBoxProps & { onPress?: () => void }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    ),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({
    children,
    hideValue,
  }: {
    children: string;
    hideValue?: boolean;
  }) => <span>{hideValue && mockHideValue ? '****' : children}</span>,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('../../../Borrow/borrowMarketDisplayName', () => ({
  getBorrowMarketLabel: (market: { name: string }) => market.name,
}));
jest.mock('../../../Borrow/borrowMarketKey', () => ({
  buildBorrowMarketKey: (market: { provider: string; networkId: string }) =>
    `${market.provider}:${market.networkId}`,
}));
jest.mock('../../../Borrow/components/healthFactorValueColor', () => ({
  resolveHealthFactorValueColor: () => '$textSuccess',
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DottedUnderlineText: ({ children }: IBoxProps) => <span>{children}</span>,
  }),
);
jest.mock('../../../Staking/components/ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
}));
jest.mock('../../pages/EarnLoanRouter/loanRouter.utils', () => ({
  LOAN_HEALTH_TEXT_COLOR: { success: '$textSuccess' },
  getLoanHealthTone: () => 'success',
}));
jest.mock('../desktopHome/EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: ({ testID }: { testID?: string }) => (
    <div data-testid={testID} />
  ),
}));
jest.mock('../desktopHome/EarnDesktopBorrowTab', () => ({
  EarnDesktopLoanAssetFilter: ({
    testID,
    value,
  }: {
    testID: string;
    value: string;
  }) => <div data-testid={testID}>{value}</div>,
  EarnDesktopLoanFailedRow: () => null,
  EarnDesktopLoanNetApy: ({ value }: { value: number }) => (
    <span>{`${value.toFixed(2)}%`}</span>
  ),
  EarnDesktopLoanPairIcons: () => null,
  EarnDesktopLoansGhostFrame: ({ children, testID }: IBoxProps) => (
    <div data-testid={testID}>{children}</div>
  ),
  EarnDesktopLoansMoreRows: () => null,
  formatEarnLoanPairRate: (value: number) => `${value.toFixed(2)}%`,
  useEarnLoanPairList: () => mockList,
}));
jest.mock('../desktopHome/earnDesktopHome.utils', () => ({
  EARN_DESKTOP_LOAN_LTV: 0.5,
  readLoanHealth: (healthFactor?: string) => ({
    text: healthFactor,
    value: healthFactor ? Number(healthFactor) : undefined,
    detail: undefined,
  }),
  summarizeLoanPosition: (reserves: { debtValue: number }) => ({
    debtValue: reserves.debtValue,
  }),
}));
jest.mock('../desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    loadFailed: 'Unable to load',
    yourLoans: 'Your loans',
    networkPairs: 'pairs',
    loanNetApyHeader: (ltv: string) => `Net APY (${ltv} LTV)`,
    loanNetApyInfo: () => 'What the collateral earns less what the loan costs',
  }),
}));
jest.mock('../desktopHome/EarnDesktopPillScroller', () => ({
  EarnDesktopPillScroller: ({ children }: IBoxProps) => <div>{children}</div>,
}));
jest.mock('../desktopHome/EarnDesktopSearchField', () => ({
  EarnDesktopSearchField: ({
    testID,
    value,
    onChangeText,
  }: {
    testID: string;
    value: string;
    onChangeText: (text: string) => void;
  }) => (
    <input
      data-testid={testID}
      value={value}
      onChange={(event) => onChangeText(event.target.value)}
    />
  ),
}));
jest.mock('../desktopHome/EarnDesktopYourLoans', () => ({
  useEarnYourLoansEntries: ({
    loans,
    isLoaded,
  }: {
    loans: IEarnDesktopAccountMarket[];
    isLoaded: boolean;
  }) => ({ sortedLoans: loans, failed: [], pendingCount: isLoaded ? 0 : 1 }),
}));
jest.mock('../desktopHome/EarnEasedSection', () => ({
  EasedSection: ({ children }: IBoxProps) => <div>{children}</div>,
}));
jest.mock('../desktopHome/EarnTickingTotal', () => ({ ASTERISK_DROP: 0 }));
jest.mock('../EarnEmptyState', () => ({
  EarnEmptyState: ({
    testID,
    title,
    action,
  }: {
    testID?: string;
    title: string;
    action?: { label: string; onPress: () => void; testID?: string };
  }) => (
    <div data-testid={testID}>
      {title}
      {action ? (
        <button
          type="button"
          data-testid={action.testID}
          onClick={action.onPress}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('../EarnPhoneSectionTitle', () => ({
  EarnPhoneSectionTitle: ({
    testID,
    title,
  }: {
    testID: string;
    title: string;
  }) => <div data-testid={testID}>{title}</div>,
}));
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: ({ testID }: { testID?: string }) => (
    <div data-testid={testID} />
  ),
}));

const aaveCore = {
  name: 'Aave Core',
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xcore',
  logoURI: '',
  network: { name: 'Ethereum', logoURI: '' },
};
const aaveArbitrum = {
  ...aaveCore,
  name: 'Aave Arbitrum',
  networkId: 'evm--42161',
  network: { name: 'Arbitrum', logoURI: '' },
};
const loan = (
  market: typeof aaveCore,
  healthFactor: string,
  debtValue: number,
) =>
  ({
    market,
    healthFactor,
    reserves: { debtValue },
  }) as unknown as IEarnDesktopAccountMarket;
const pair = {
  key: 'aave:evm--1|weth|usdc',
  collateral: { symbol: 'WETH', apy: 2.1 },
  borrow: { symbol: 'USDC', apy: 4.12 },
  market: aaveCore,
  marketLabel: 'Aave Core',
  netApy: 0.04,
} as unknown as IEarnDesktopLoanPair;

function listOf(overrides: Record<string, unknown> = {}) {
  return {
    failedMarkets: [],
    pairs: [pair],
    hasStableListError: false,
    retryStableList: jest.fn(async () => undefined),
    collateralFilter: 'all',
    borrowFilter: 'stable',
    walletFilterFailed: false,
    needsStableList: true,
    hasMarketError: false,
    searchText: '',
    collateralOptions: ['all'],
    borrowOptions: ['all', 'stable'],
    availableNetworkIds: ['evm--1'],
    networkPairCounts: { 'evm--1': 1 },
    selectedNetworkIds: [],
    rows: [pair],
    isFiltered: true,
    canReset: false,
    isLoading: false,
    isSearchEmpty: false,
    shown: [pair],
    moreCount: 0,
    handleResetFilters: jest.fn(),
    pickCollateral: jest.fn(),
    pickBorrow: jest.fn(),
    selectNetworks: jest.fn(),
    changeSearch: jest.fn(),
    clearSearch: jest.fn(),
    showMore: jest.fn(),
    ...overrides,
  };
}

function renderTab({
  loans = [],
  onOpenMarket = jest.fn(),
  onOpenPair = jest.fn(),
}: {
  loans?: IEarnDesktopAccountMarket[];
  onOpenMarket?: jest.Mock;
  onOpenPair?: jest.Mock;
} = {}) {
  return render(
    <EarnPhoneLoansTab
      markets={[] as IEarnDesktopMarketReserves[]}
      isLoaded
      walletNetworkGroups={[]}
      onOpenPair={onOpenPair}
      yourLoans={{
        loans,
        isLoaded: true,
        hasError: false,
        accountScope: 'account',
        onOpenMarket,
      }}
    />,
  );
}

beforeEach(() => {
  mockHideValue = false;
  mockList = listOf();
});

describe('EarnPhoneLoansTab', () => {
  it('lists every loan with its Health Factor, the amount hidden with the eye, each opening its card in My portfolio (P401, HOME-23)', () => {
    mockHideValue = true;
    const onOpenMarket = jest.fn();
    renderTab({
      loans: [loan(aaveArbitrum, '1.65', 4.75), loan(aaveCore, '1.78', 1.5)],
      onOpenMarket,
    });

    expect(screen.getByTestId('earn-phone-your-loans-title').textContent).toBe(
      'Your loans',
    );
    const arbitrum = screen.getByTestId('earn-phone-your-loan-aave:evm--42161');
    const core = screen.getByTestId('earn-phone-your-loan-aave:evm--1');
    expect(arbitrum.textContent).toContain('1.65');
    expect(arbitrum.textContent).toContain(ETranslations.defi_health_factor);
    expect(core.textContent).toContain('1.78');
    // Hidden amounts hold for the loans too
    expect(arbitrum.textContent).toContain('****');
    expect(arbitrum.textContent).not.toContain('4.75');

    fireEvent.click(core);
    expect(onOpenMarket).toHaveBeenCalledWith(aaveCore);
  });

  it('has no Your loans without a loan, the picks leading (P464)', () => {
    renderTab();

    expect(screen.queryByTestId('earn-phone-your-loans')).toBeNull();
    expect(screen.getByTestId('earn-phone-loans-collateral')).toBeTruthy();
    expect(screen.getByTestId('earn-phone-loans-borrow').textContent).toBe(
      'stable',
    );
  });

  it('reads a pair supply → borrow with its market and network, and opens the Loans sheet on it', () => {
    const onOpenPair = jest.fn();
    renderTab({ onOpenPair });

    const row = screen.getByTestId(`earn-phone-loan-${pair.key}`);
    expect(row.textContent).toContain('WETH');
    expect(row.textContent).toContain('USDC');
    expect(row.textContent).toContain('Aave Core, Ethereum');
    expect(row.textContent).toContain(`${ETranslations.global_borrow}4.12%`);
    // The rate the rows show is named over them, a tap saying what it is
    expect(
      screen.getByTestId('earn-phone-loans-net-apy-info').textContent,
    ).toBe('Net APY (50% LTV)');

    fireEvent.click(row);
    expect(onOpenPair).toHaveBeenCalledWith(pair);
  });

  it('says no pair matches a search, with Clear search (P482)', () => {
    const clearSearch = jest.fn();
    mockList = listOf({
      searchText: 'zzz ',
      rows: [],
      shown: [],
      isSearchEmpty: true,
      clearSearch,
    });
    renderTab();

    expect(
      screen.getByTestId('earn-phone-loans-search-empty').textContent,
    ).toContain(`${ETranslations.earn_search_no_pairs_match__title}:zzz`);
    fireEvent.click(screen.getByTestId('earn-phone-loans-clear-search'));
    expect(clearSearch).toHaveBeenCalledTimes(1);
  });

  it('opens the search from its button, and closing it clears the text', () => {
    const clearSearch = jest.fn();
    const changeSearch = jest.fn();
    mockList = listOf({ clearSearch, changeSearch });
    renderTab();

    expect(screen.queryByTestId('earn-phone-loans-search')).toBeNull();
    act(() => {
      fireEvent.click(screen.getByTestId('earn-phone-loans-search-open'));
    });
    const field = screen.getByTestId('earn-phone-loans-search');
    expect(screen.queryByTestId('earn-phone-loans-network-filter')).toBeNull();
    fireEvent.change(field, { target: { value: 'eth' } });
    expect(changeSearch).toHaveBeenCalledWith('eth');

    act(() => {
      fireEvent.click(screen.getByTestId('earn-phone-loans-search-close'));
    });
    expect(clearSearch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('earn-phone-loans-search')).toBeNull();
    expect(screen.getByTestId('earn-phone-loans-network-filter')).toBeTruthy();
  });
});
