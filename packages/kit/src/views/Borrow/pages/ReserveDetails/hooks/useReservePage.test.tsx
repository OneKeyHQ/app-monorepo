/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  EModalStakingRoutes,
  ETabEarnRoutes,
} from '@onekeyhq/shared/src/routes';
import { EManagePositionType } from '@onekeyhq/shared/types/staking';

import { useReservePage } from './useReservePage';

const mockNavigation = {
  pop: jest.fn<void, []>(),
  popStack: jest.fn<void, []>(),
  push: jest.fn<void, [string, unknown]>(),
};
const mockPushToEarnLoanRouter = jest.fn<void, [unknown, unknown]>();
const mockPushToEarnPositions = jest.fn<void, [unknown, unknown]>();
const mockPushToBorrowManagePosition = jest.fn<void, [unknown, unknown]>();
let mockRoute: { name: string; params: Record<string, unknown> };
let mockOpener: string | undefined;
let mockIsModal = false;
const mockPlatform = jest.requireMock<{ default: { isNative: boolean } }>(
  '@onekeyhq/shared/src/platformEnv',
).default;
let mockIsWide = true;
let mockPosition: Record<string, unknown>;
let mockDevSettings: {
  enabled: boolean;
  settings?: { earnPhonePhases?: Record<string, boolean> };
} = { enabled: false };
let mockActiveIndexedAccount: { id: string } | undefined = { id: 'indexed' };
let mockSelectedAccount: {
  othersWalletAccountId?: string;
  indexedAccountId?: string;
} = { indexedAccountId: 'indexed' };
let mockDetailEarnAccount:
  | {
      account: { id: string; indexedAccountId?: string; address: string };
    }
  | undefined;
let mockHealthFactorData: { text: string } | null = { text: '1.78' };
const mockUseBorrowReserveDetailData = jest.fn<
  unknown,
  [Record<string, unknown>]
>();
const mockUseReserveAccountPosition = jest.fn<
  Record<string, unknown>,
  [Record<string, unknown>]
>();
const mockUseBorrowHealthFactor = jest.fn<unknown, [Record<string, unknown>]>();

jest.mock('@onekeyhq/components', () => ({
  useIsModalPage: () => mockIsModal,
  useShare: () => ({ shareText: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => mockRoute,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { indexedAccount: mockActiveIndexedAccount },
  }),
  useSelectedAccount: () => ({
    selectedAccount: mockSelectedAccount,
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [mockDevSettings],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    HistoryTxStatusChanged: 'HistoryTxStatusChanged',
    LocalPendingTxConfirmed: 'LocalPendingTxConfirmed',
  },
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock(
  '../../../../Earn/components/desktopHome/earnDesktopHome.utils',
  () => ({
    readLoanHealth: (healthFactor?: { text?: string }) => ({
      text: healthFactor?.text,
      value: healthFactor?.text ? Number(healthFactor.text) : undefined,
      detail: undefined,
    }),
    getLoanAssetType: (symbol: string) =>
      symbol.toUpperCase().includes('USD') ? 'stable' : 'eth',
  }),
);
jest.mock('../../../../Earn/earnUtils', () => ({
  EarnNavigation: {
    pushToEarnLoanRouter: (navigation: unknown, params: unknown) =>
      mockPushToEarnLoanRouter(navigation, params),
    pushToEarnPositions: (navigation: unknown, params: unknown) =>
      mockPushToEarnPositions(navigation, params),
  },
}));
jest.mock('../../../../Earn/earnWindowReturn', () => ({
  useEarnWindowScope: () => undefined,
  useEarnWindowReturn: () => mockOpener,
}));
jest.mock('../../../../Earn/hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => !mockPlatform.isNative,
  useIsEarnDesktopDesign: () => !mockPlatform.isNative && mockIsWide,
  useIsEarnWindowColumns: () => true,
}));
jest.mock('../../../../Earn/pages/EarnLoanRouter/loanRouter.utils', () => ({
  LOAN_HEALTH_TEXT_COLOR: { success: '$textSuccess' },
  getLoanHealthTone: () => 'success',
}));
jest.mock('../../../borrowMarketDisplayName', () => ({
  MORPHO_MARKET_PROVIDER: 'morpho-market',
  getBorrowMarketLabel: ({ provider }: { provider: string }) =>
    provider === 'aave' ? 'Aave Core' : 'Morpho',
}));
jest.mock('../../../borrowUtils', () => ({
  BorrowNavigation: {
    pushToBorrowManagePosition: (navigation: unknown, params: unknown) =>
      mockPushToBorrowManagePosition(navigation, params),
    generateBorrowShareLink: () => 'https://link',
  },
}));
jest.mock('../../../components/BorrowHealthFactorTooltip', () => ({
  resolveHealthFactorValueColor: () => '$textSuccess',
}));
jest.mock('../../../components/borrowNativeReserve.utils', () => ({
  isUnsupportedAaveNativeReserve: () => false,
}));
jest.mock('../../../hooks/useBorrowHealthFactor', () => ({
  useBorrowHealthFactor: (hfParams: Record<string, unknown>) =>
    mockUseBorrowHealthFactor(hfParams),
}));
jest.mock('../../../hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: () => ({
    markets: [
      {
        provider: 'aave',
        networkId: 'evm--1',
        marketAddress: '0xMarket',
        logoURI: 'aave.png',
      },
      {
        provider: 'morpho-market',
        networkId: 'evm--8453',
        marketAddress: '0xMorpho',
        logoURI: 'morpho.png',
      },
    ],
  }),
}));
jest.mock('./useBorrowReserveDetailData', () => ({
  useReserveAccountScope: (
    scopeParams: Parameters<
      typeof import('./useBorrowReserveDetailData').useReserveAccountScope
    >[0],
  ) =>
    jest
      .requireActual<typeof import('./useBorrowReserveDetailData')>(
        './useBorrowReserveDetailData',
      )
      .useReserveAccountScope(scopeParams),
  useBorrowReserveDetailData: (detailParams: Record<string, unknown>) =>
    mockUseBorrowReserveDetailData(detailParams),
}));
jest.mock('./useReserveAccountPosition', () => ({
  useReserveAccountPosition: (posParams: Record<string, unknown>) =>
    mockUseReserveAccountPosition(posParams),
}));
const mockUseReserveTotalEarned = jest.fn<unknown, [Record<string, unknown>]>();
jest.mock('./useReserveTotalEarned', () => ({
  useReserveTotalEarned: (params: Record<string, unknown>) =>
    mockUseReserveTotalEarned(params),
}));

const params = {
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xMarket',
  reserveAddress: '0xusdc-reserve',
  symbol: 'USDC',
  logoURI: 'usdc.png',
};
const nothingHeld = {
  hasSupplied: false,
  hasBorrowed: false,
  hasMarketDebt: false,
  supplied: undefined,
  borrowed: undefined,
  marketCollateral: undefined,
  isReady: true,
  scopeKey: 'scope',
  refresh: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRoute = { name: ETabEarnRoutes.BorrowReserveDetails, params };
  mockOpener = undefined;
  mockIsModal = false;
  mockPlatform.isNative = false;
  mockIsWide = true;
  mockPosition = nothingHeld;
  mockDevSettings = { enabled: false };
  mockActiveIndexedAccount = { id: 'indexed' };
  mockSelectedAccount = { indexedAccountId: 'indexed' };
  mockDetailEarnAccount = {
    account: { id: 'account', indexedAccountId: 'indexed', address: '0xA' },
  };
  mockHealthFactorData = { text: '1.78' };
  mockUseBorrowReserveDetailData.mockImplementation(() => ({
    earnAccount: mockDetailEarnAccount,
    details: {
      supply: { apyDetail: { apy: '2.69' } },
      borrow: {
        apyDetail: { apy: '3.87' },
        canBeBorrowed: true,
        token: { address: '0xusdc' },
      },
    },
    reserveToken: undefined,
    isLoading: false,
    refreshData: jest.fn(),
  }));
  mockUseReserveAccountPosition.mockImplementation(() => mockPosition);
  mockUseBorrowHealthFactor.mockImplementation(() => ({
    healthFactorData: mockHealthFactorData,
    refresh: jest.fn(),
  }));
});

it('retries both failed reads from the page refresh button', () => {
  const refreshDetails = jest.fn();
  const refreshPosition = jest.fn();
  mockUseBorrowReserveDetailData.mockReturnValue({
    earnAccount: mockDetailEarnAccount,
    details: undefined,
    isLoading: false,
    refreshData: refreshDetails,
  });
  mockPosition = { ...nothingHeld, isError: true, refresh: refreshPosition };
  const { result } = renderHook(() => useReservePage());
  act(() => result.current.refreshData());
  expect(refreshDetails).toHaveBeenCalledTimes(1);
  expect(refreshPosition).toHaveBeenCalledTimes(1);
});

it('goes back to the Loans window that opened it for Borrow, with no narrow foot (D360, P290, P291)', () => {
  mockRoute = {
    name: ETabEarnRoutes.BorrowReserveDetails,
    params: { ...params, tab: 'borrow' },
  };
  mockOpener = EModalStakingRoutes.EarnLoanRouter;
  const { result } = renderHook(() => useReservePage());
  expect(result.current.initialTab).toBe('borrow');
  expect(result.current.showsFoot).toBe(false);
  expect(result.current.showsRail).toBe(true);
  expect(result.current.railSides[1].main.isPrimary).toBe(true);
  act(() => result.current.handleAction('borrow'));
  expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  expect(mockPushToEarnLoanRouter).not.toHaveBeenCalled();
});

it('even from Loans, fills Borrow for the token the loan is backed by (D360)', () => {
  mockRoute = {
    name: ETabEarnRoutes.BorrowReserveDetails,
    params: { ...params, tab: 'supply' },
  };
  mockOpener = EModalStakingRoutes.EarnLoanRouter;
  const { result } = renderHook(() => useReservePage());
  expect(result.current.initialTab).toBe('supply');
  expect(result.current.railSides.map((side) => side.main.isPrimary)).toEqual([
    false,
    true,
  ]);
});

it('opens the Loans window on this market and token where the page was opened on its own (P293)', () => {
  mockPosition = {
    ...nothingHeld,
    marketCollateral: {
      symbol: 'WETH',
      reserveAddress: '0xweth-reserve',
      contractAddress: '0xweth',
    },
  };
  const { result } = renderHook(() => useReservePage());
  expect(result.current.showsFoot).toBe(true);
  act(() => result.current.handleAction('borrow'));
  expect(mockNavigation.pop).not.toHaveBeenCalled();
  expect(mockPushToEarnLoanRouter).toHaveBeenCalledWith(mockNavigation, {
    borrow: 'USDC',
    borrowContractAddress: '0xusdc',
    networkId: 'evm--1',
    wide: true,
    collateral: 'WETH',
    collateralContractAddress: '0xweth',
    routeKey: 'aave:evm--1:0xmarket|0xweth-reserve|0xusdc-reserve',
  });
});

it("names a page of one of Morpho's markets after its network's entry", () => {
  mockRoute = {
    name: ETabEarnRoutes.BorrowReserveDetails,
    params: {
      ...params,
      networkId: 'evm--8453',
      provider: 'morpho-market',
      marketAddress: '0xPair',
    },
  };
  const { result } = renderHook(() => useReservePage());
  expect(result.current.marketLabel).toBe('Morpho');
  act(() => result.current.handleAction('repay'));
  expect(mockPushToBorrowManagePosition).toHaveBeenCalledWith(
    mockNavigation,
    expect.objectContaining({
      marketAddress: '0xPair',
      providerDisplayName: 'Morpho',
      providerLogoURI: 'morpho.png',
    }),
  );
});

it.each([
  ["a market's collateral", { canSupply: false }, true, true],
  ['the token it lends, in Earn', { canSupply: true }, false, true],
  ['the token it lends, not in Earn', { canSupply: false }, false, false],
  ["Aave's or Kamino's reserve", undefined, false, true],
])(
  'takes a supply of %s: %j, %s, %s',
  (_name, market, canBeCollateral, expected) => {
    mockUseBorrowReserveDetailData.mockReturnValue({
      earnAccount: mockDetailEarnAccount,
      details: { market, supply: { canBeCollateral }, borrow: {} },
      isLoading: false,
      refreshData: jest.fn(),
    });
    const { result } = renderHook(() => useReservePage());
    expect(result.current.canSupply).toBe(expected);
    if (!expected) {
      expect(result.current.initialTab).toBe('borrow');
      expect(result.current.footButtons.side).toBe('borrow');
    }
  },
);

it('opens the borrow form on native while the Loans phase is off', () => {
  mockPlatform.isNative = true;
  mockDevSettings = {
    enabled: true,
    settings: { earnPhonePhases: { loans: false } },
  };
  const { result } = renderHook(() => useReservePage());
  act(() => result.current.handleAction('borrow'));
  expect(mockPushToEarnLoanRouter).not.toHaveBeenCalled();
  expect(mockPushToBorrowManagePosition).toHaveBeenCalledWith(mockNavigation, {
    accountId: 'account',
    indexedAccountId: 'indexed',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: '0xMarket',
    reserveAddress: '0xusdc-reserve',
    symbol: 'USDC',
    logoURI: 'usdc.png',
    providerDisplayName: 'Aave Core',
    providerLogoURI: 'aave.png',
    type: EManagePositionType.Borrow,
  });
});

it('opens the Loans sheet on this market and token on native once the Loans phase is on (P293)', () => {
  mockPlatform.isNative = true;
  mockDevSettings = {
    enabled: true,
    // The Loans phase with the phases it builds on
    settings: { earnPhonePhases: { home: true, portfolio: true, loans: true } },
  };
  const { result } = renderHook(() => useReservePage());
  act(() => result.current.handleAction('borrow'));
  // Borrowing never starts from the borrow form once the sheet is there
  expect(mockPushToBorrowManagePosition).not.toHaveBeenCalled();
  expect(mockPushToEarnLoanRouter).toHaveBeenCalledWith(mockNavigation, {
    borrow: 'USDC',
    borrowContractAddress: '0xusdc',
    networkId: 'evm--1',
    wide: true,
    collateral: '',
    collateralClass: 'eth',
    marketKey: 'aave:evm--1:0xmarket',
  });
});

it.each([
  ['supply', { type: EManagePositionType.Supply, depositOnly: true }],
  ['withdraw', { type: EManagePositionType.Withdraw, withdrawOnly: true }],
  ['repay', { type: EManagePositionType.Repay, withdrawOnly: true }],
] as const)(
  'opens a window of its own for %s (D341, D473, D470)',
  (action, window) => {
    const { result } = renderHook(() => useReservePage());
    act(() => result.current.handleAction(action));
    expect(mockPushToBorrowManagePosition).toHaveBeenCalledWith(
      mockNavigation,
      {
        accountId: 'account',
        indexedAccountId: 'indexed',
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: '0xMarket',
        reserveAddress: '0xusdc-reserve',
        symbol: 'USDC',
        logoURI: 'usdc.png',
        providerDisplayName: 'Aave Core',
        providerLogoURI: 'aave.png',
        ...window,
      },
    );
  },
);

it('fills Supply where Earn opened it, under either name, and Borrow for a link (D340, D361)', () => {
  mockRoute = {
    name: ETabEarnRoutes.BorrowReserveDetails,
    params: { ...params, tab: 'supply' },
  };
  mockOpener = EModalStakingRoutes.ManagePosition;
  const earn = renderHook(() => useReservePage());
  expect(
    earn.result.current.railSides.map((side) => side.main.isPrimary),
  ).toEqual([true, false]);
  mockRoute = { name: ETabEarnRoutes.EarnLendingDetails, params };
  const retired = renderHook(() => useReservePage());
  expect(retired.result.current.initialTab).toBe('supply');
  expect(retired.result.current.railSides[0].main.isPrimary).toBe(true);
  mockRoute = { name: ETabEarnRoutes.BorrowReserveDetailsShare, params };
  mockOpener = undefined;
  const link = renderHook(() => useReservePage());
  expect(link.result.current.initialTab).toBe('supply');
  expect(
    link.result.current.railSides.map((side) => side.main.isPrimary),
  ).toEqual([false, true]);
});

it('keeps the foot on the open tab’s side, and on the last one over More (P293, P295)', () => {
  mockPosition = { ...nothingHeld, hasSupplied: true };
  const { result } = renderHook(() => useReservePage());
  expect(result.current.footButtons.side).toBe('supply');
  expect(result.current.footButtons.exit?.action).toBe('withdraw');
  act(() => result.current.handleTabChange('borrow'));
  expect(result.current.footButtons.side).toBe('borrow');
  expect(result.current.footButtons.exit).toBeUndefined();
  act(() => result.current.handleTabChange('more'));
  expect(result.current.footButtons.side).toBe('borrow');
});

it('starts the foot over on another reserve opened in the same page', () => {
  mockPosition = { ...nothingHeld, hasSupplied: true };
  const { result, rerender } = renderHook(() => useReservePage());
  act(() => result.current.handleTabChange('borrow'));
  expect(result.current.footButtons.side).toBe('borrow');
  mockRoute = {
    name: ETabEarnRoutes.BorrowReserveDetails,
    params: { ...params, reserveAddress: '0xweth-reserve', symbol: 'WETH' },
  };
  rerender();
  expect(result.current.footButtons.side).toBe('supply');
});

it('shows no button inside a window', () => {
  mockIsModal = true;
  const { result } = renderHook(() => useReservePage());
  expect(result.current.showsRail).toBe(false);
  expect(result.current.showsFoot).toBe(false);
});

it("opens the market's card in My portfolio (PORT-20)", () => {
  const { result, rerender } = renderHook(() => useReservePage());
  act(() => result.current.handleOpenPortfolio());
  expect(mockNavigation.push).toHaveBeenCalledWith(
    ETabEarnRoutes.EarnPositions,
    { focusMarket: 'aave:evm--1:0xmarket', focusAt: expect.any(Number) },
  );
  mockIsModal = true;
  rerender();
  act(() => result.current.handleOpenPortfolio());
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  expect(mockPushToEarnPositions).toHaveBeenCalledWith(mockNavigation, {
    focusMarket: 'aave:evm--1:0xmarket',
  });
});

it('leads Your position with the Health Factor where the account owes in the market', () => {
  mockPosition = {
    ...nothingHeld,
    hasSupplied: true,
    hasMarketDebt: true,
    supplied: { token: { symbol: 'USDC' }, balance: { fiatValue: '10' } },
  };
  const { result } = renderHook(() => useReservePage());
  expect(result.current.hasPosition).toBe(true);
  expect(result.current.health).toEqual({
    text: '1.78',
    color: '$textSuccess',
  });
});

// RESERVE-TOTAL-EARNED: a supply alone asks for its Total earned; a loan in
// the market leads with the Health Factor, so nothing is asked
it('asks for the supply’s Total earned only where no loan leads the position', () => {
  const figure = { value: '0.0214', syncing: false };
  mockUseReserveTotalEarned.mockReturnValue(figure);
  mockPosition = {
    ...nothingHeld,
    hasSupplied: true,
    supplied: { token: { symbol: 'USDC' }, balance: { fiatValue: '10' } },
  };
  const { result, rerender } = renderHook(() => useReservePage());
  expect(mockUseReserveTotalEarned).toHaveBeenLastCalledWith({
    accountId: 'account',
    accountAddress: '0xA',
    indexedAccountId: 'indexed',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: '0xMarket',
    reserveAddress: '0xusdc-reserve',
    symbol: 'USDC',
    enabled: true,
  });
  expect(result.current.totalEarned).toBe(figure);

  mockPosition = { ...mockPosition, hasMarketDebt: true };
  rerender();
  expect(mockUseReserveTotalEarned.mock.lastCall?.[0].enabled).toBe(false);
  mockPosition = nothingHeld;
  rerender();
  expect(mockUseReserveTotalEarned.mock.lastCall?.[0].enabled).toBe(false);
});

it('keeps narrow web (< 768 px) on classic 2-tab BorrowManagePosition and skips redesign position queries while sheets/loans are off', () => {
  mockIsWide = false;
  mockPosition = {
    ...nothingHeld,
    hasSupplied: true,
    supplied: { token: { symbol: 'USDC' }, balance: { fiatValue: '10' } },
  };
  const { result } = renderHook(() => useReservePage());
  expect(mockUseReserveTotalEarned).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false }),
  );

  act(() => result.current.handleAction('supply'));
  expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
    mockNavigation,
    {
      accountId: 'account',
      indexedAccountId: 'indexed',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: '0xMarket',
      reserveAddress: '0xusdc-reserve',
      symbol: 'USDC',
      logoURI: 'usdc.png',
      providerDisplayName: 'Aave Core',
      providerLogoURI: 'aave.png',
      type: EManagePositionType.Supply,
    },
  );

  act(() => result.current.handleAction('borrow'));
  expect(mockPushToEarnLoanRouter).not.toHaveBeenCalled();
  expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
    mockNavigation,
    expect.objectContaining({ type: EManagePositionType.Borrow }),
  );
});

it('syncs tab reserve details, position, health factor, and action target with live selectedAccount instead of frozen route params (OK-70212)', () => {
  mockRoute = {
    name: ETabEarnRoutes.BorrowReserveDetails,
    params: {
      ...params,
      accountId: 'frozen-route-acc-1',
      indexedAccountId: 'hd-2--0',
    },
  };
  mockActiveIndexedAccount = { id: 'hd-2--0' };
  mockSelectedAccount = { indexedAccountId: 'hd-2--0' };
  mockDetailEarnAccount = {
    account: {
      id: 'arb-acc-1',
      indexedAccountId: 'hd-2--0',
      address: '0xAcc1',
    },
  };
  const acc1Position = {
    ...nothingHeld,
    hasSupplied: true,
    hasMarketDebt: true,
    supplied: { token: { symbol: 'USDC' }, balance: { fiatValue: '1' } },
  };
  mockUseReserveAccountPosition.mockImplementation((posParams) =>
    posParams.accountId === 'arb-acc-1' && posParams.accountAddress === '0xAcc1'
      ? acc1Position
      : nothingHeld,
  );
  mockHealthFactorData = { text: '4.23' };

  const { result, rerender } = renderHook(() => useReservePage());
  expect(mockUseBorrowReserveDetailData).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: undefined,
      indexedAccountId: 'hd-2--0',
    }),
  );
  expect(mockUseReserveAccountPosition).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: 'arb-acc-1',
      accountAddress: '0xAcc1',
    }),
  );
  expect(mockUseBorrowHealthFactor).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: 'arb-acc-1',
      enabled: true,
    }),
  );
  expect(result.current.hasPosition).toBe(true);
  expect(result.current.health?.text).toBe('4.23');

  // Switch in Wallet tab to Account #2 while route.params remain frozen on Account #1
  mockSelectedAccount = { indexedAccountId: 'hd-2--1' };
  mockDetailEarnAccount = undefined;
  rerender();

  expect(mockUseBorrowReserveDetailData).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: undefined,
      indexedAccountId: 'hd-2--1',
    }),
  );
  expect(mockUseReserveAccountPosition).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: '',
      accountAddress: undefined,
    }),
  );
  expect(mockUseBorrowHealthFactor).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: '',
      enabled: false,
    }),
  );
  expect(result.current.hasPosition).toBe(false);
  expect(result.current.health).toBeUndefined();

  // Account #2 resolves on the reserve network
  mockActiveIndexedAccount = { id: 'hd-2--1' };
  mockDetailEarnAccount = {
    account: {
      id: 'arb-acc-2',
      indexedAccountId: 'hd-2--1',
      address: '0xAcc2',
    },
  };
  rerender();

  act(() => result.current.handleAction('supply'));
  expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
    mockNavigation,
    expect.objectContaining({
      accountId: 'arb-acc-2',
      indexedAccountId: 'hd-2--1',
    }),
  );

  // Switch to an others (watching) wallet before async activeAccount.indexedAccount clears
  mockSelectedAccount = {
    othersWalletAccountId: 'watching--60--0xWatch',
    indexedAccountId: undefined,
  };
  mockDetailEarnAccount = undefined;
  rerender();

  expect(mockUseBorrowReserveDetailData).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: 'watching--60--0xWatch',
      indexedAccountId: undefined,
    }),
  );
});

it('preserves explicit route account scope inside modal Reserve Details', () => {
  mockIsModal = true;
  mockRoute = {
    name: EModalStakingRoutes.BorrowReserveDetails,
    params: {
      ...params,
      accountId: 'modal-acc',
      indexedAccountId: 'modal-idx',
    },
  };
  mockSelectedAccount = { indexedAccountId: 'home-idx' };
  mockActiveIndexedAccount = { id: 'home-idx' };

  renderHook(() => useReservePage());
  expect(mockUseBorrowReserveDetailData).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: 'modal-acc',
      indexedAccountId: 'modal-idx',
    }),
  );
});

it('keeps the reserve page renderable when a share link omits the reserve address', () => {
  mockRoute.params = { ...params, reserveAddress: undefined };
  mockPosition = {
    ...nothingHeld,
    marketCollateral: {
      symbol: 'WETH',
      reserveAddress: '0xweth-reserve',
      contractAddress: '0xweth',
    },
  };
  const { result } = renderHook(() => useReservePage());
  expect(result.current.showsFoot).toBe(true);
});
