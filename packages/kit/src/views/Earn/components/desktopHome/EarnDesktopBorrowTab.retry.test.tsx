/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { buildBorrowMarketKey } from '@onekeyhq/shared/src/utils/borrowMarketKey';

import {
  EarnDesktopBorrowTab,
  EarnDesktopLoanNetApy,
} from './EarnDesktopBorrowTab';
import { buildLoanPairs } from './earnDesktopLoans.utils';

import type { IEarnDesktopLoanPair } from './earnDesktopHome.utils';

// Off native, the tab's wide layout and the desktop design both start at
// 768 px
let mockIsWide = true;
let mockDirectory = false;
const mockGetLoanPairs = jest.fn();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceStaking: {
    getBorrowLoanPairs: (...params: unknown[]): unknown =>
      mockGetLoanPairs(...params),
  },
  serviceNetwork: { getNetworksByIds: async () => ({ networks: [] }) },
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    position,
  }: {
    children?: ReactNode;
    testID?: string;
    position?: string;
  }) => (
    <div data-testid={testID} data-position={position}>
      {children}
    </div>
  );
  return {
    Button: ({
      testID,
      onPress,
      children,
    }: {
      testID?: string;
      onPress: () => void;
      children: ReactNode;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Select: ({
      items,
      value,
      onChange,
      testID,
    }: {
      items: { value: string; label: string }[];
      value: string;
      onChange: (next: string) => void;
      testID: string;
    }) => (
      <select
        data-testid={testID}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {items.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    ),
    Icon: () => null,
    IconButton: ({
      testID,
      'aria-label': label,
    }: {
      testID?: string;
      'aria-label'?: string;
    }) => <button type="button" data-testid={testID} aria-label={label} />,
    Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <div>{renderTrigger}</div>
    ),
    SearchBar: ({
      testID,
      value,
      onChangeText,
    }: {
      testID?: string;
      value: string;
      onChangeText: (text: string) => void;
    }) => (
      <input
        data-testid={testID}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
    ScrollView: Box,
    Skeleton: () => null,
    SizableText: Box,
    Stack: Box,
    Tooltip: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <div>
        {renderTrigger}
        <span data-testid="tooltip">{renderContent}</span>
      </div>
    ),
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: mockIsWide }),
    s: (size: number) => size,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: false,
  isDesktop: true,
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => true,
  useIsEarnDesktopDesign: () => mockIsWide && mockDirectory,
  useIsEarnWindowColumns: () => true,
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    children,
    testID,
  }: {
    children: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: ({ networkId }: { networkId: string }) => (
    <i data-network={networkId} />
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({ cornerBadge }: { cornerBadge?: ReactNode }) => (
    <div>{cornerBadge}</div>
  ),
}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({ rest: '$bgSubdued' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({}));
jest.mock('@onekeyhq/kit/src/routes/LazyRootNavigators', () => ({}));
jest.mock('../../../Staking/router', () => ({}));
jest.mock('../../earnUtils', () => ({}));
jest.mock('../NetworkFilterPill', () => ({ NetworkFilterPill: () => null }));
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: ({
    availableNetworkIds,
    onSelectionChange,
  }: {
    availableNetworkIds: string[];
    onSelectionChange: (ids: string[]) => void;
  }) => (
    <select
      data-testid="network"
      onChange={(event) =>
        onSelectionChange(event.target.value ? [event.target.value] : [])
      }
    >
      <option value="">All</option>
      {availableNetworkIds.map((id) => (
        <option key={id}>{id}</option>
      ))}
    </select>
  ),
}));
jest.mock('../EarnListEmptyState', () => ({
  // A grey figure, which reads as a row still loading
  EarnEmptyPlaceholder: () => <div data-testid="earn-empty-placeholder" />,
  EarnEmptyFrame: ({
    testID,
    kind,
    title,
    action,
  }: {
    testID?: string;
    kind?: string;
    title: string;
    action?: { testID?: string; label: string; onPress?: () => void };
  }) => (
    <div data-testid={testID} data-kind={kind}>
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
jest.mock('./EarnDesktopSearchEmpty', () => ({
  EarnDesktopSearchEmpty: ({
    onClear,
    testID,
  }: {
    onClear: () => void;
    testID: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onClear}>
      clear search
    </button>
  ),
}));
jest.mock('./EarnDesktopSortLabel', () => ({
  EarnDesktopSortLabel: ({
    testID,
    hint,
  }: {
    testID?: string;
    hint?: string;
  }) => <span data-testid={testID} data-hint={hint} />,
}));
jest.mock('./EarnDesktopYourLoans', () => ({
  EarnDesktopYourLoans: ({
    hasError,
    onRetry,
  }: {
    hasError: boolean;
    onRetry?: () => void;
  }) =>
    hasError && onRetry ? (
      <button type="button" onClick={onRetry}>
        retry account
      </button>
    ) : null,
}));
jest.mock('./useEarnPageAvailableAssets', () => ({
  useEarnStableAssetList: () => ({
    stableSymbols: new Set(['USDC']),
    isStableListIn: true,
    hasStableListError: false,
  }),
}));
jest.mock('./earnDesktopLoans.utils', () => ({
  ...jest.requireActual<typeof import('./earnDesktopLoans.utils')>(
    './earnDesktopLoans.utils',
  ),
  buildLoanPairs: jest.fn(),
}));

const makeMarket = (networkId: string, name: string) => ({
  networkId,
  name,
  provider: 'aave',
  marketAddress: 'market',
  logoURI: '',
  network: { networkId, name: networkId, logoURI: '' },
});
const healthy = makeMarket('evm--1', 'Aave Ethereum');
const failed = makeMarket('evm--10', 'Aave Optimism');
const pair: IEarnDesktopLoanPair = {
  key: 'eth-usdc',
  market: healthy,
  marketLabel: healthy.name,
  collateral: {
    symbol: 'ETH',
    reserveAddress: 'eth',
    type: 'eth',
    apy: 1,
    logoURI: '',
  },
  borrow: {
    symbol: 'USDC',
    reserveAddress: 'usdc',
    type: 'stable',
    apy: 3,
    logoURI: '',
  },
  netApy: -1,
};
const baseProps: ComponentProps<typeof EarnDesktopBorrowTab> = {
  isLoaded: true,
  walletNetworkGroups: [],
  markets: [{ market: healthy }],
  onOpenPair: jest.fn(),
  yourLoans: {
    isLoaded: true,
    hasError: false,
    loans: [],
    accountScope: 'account',
    onOpenMarket: jest.fn(),
    onRetry: jest.fn(),
  },
};
const getCollateral = () => screen.getByTestId('earn-desktop-loans-collateral');
async function clickRetry(testID: string) {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testID));
  });
}
beforeEach(() => {
  mockIsWide = true;
  mockDirectory = false;
  mockGetLoanPairs.mockReset();
  jest.mocked(buildLoanPairs).mockReturnValue([pair]);
});

it('keeps all market pairs usable after a cold wallet failure and retries only from the wallet filter', async () => {
  const retryWallet = jest.fn(async () => undefined);
  const props = {
    ...baseProps,
    retryWallet,
    hasWalletError: true,
    isWalletLoaded: false,
  };
  const view = render(<EarnDesktopBorrowTab {...props} />);
  expect(screen.getByText('Aave Ethereum')).toBeTruthy();
  expect(screen.queryByTestId('earn-loans-wallet-retry')).toBeNull();
  expect(getCollateral().querySelector('option[value="wallet"]')).toBeTruthy();
  fireEvent.change(getCollateral(), { target: { value: 'wallet' } });
  expect(screen.queryByText('Aave Ethereum')).toBeNull();
  await clickRetry('earn-loans-wallet-retry');
  expect(retryWallet).toHaveBeenCalledTimes(1);
  view.rerender(
    <EarnDesktopBorrowTab
      {...props}
      walletNetworkGroups={[
        {
          networkId: healthy.networkId,
          accountId: 'account',
          tokens: [
            {
              $key: 'eth',
              symbol: 'ETH',
              decimals: 18,
              name: 'Ether',
              address: '',
              isNative: true,
            },
          ],
          map: {
            eth: { balance: '1', balanceParsed: '1', fiatValue: '1', price: 1 },
          },
        },
      ]}
    />,
  );
  expect(screen.getByText('Aave Ethereum')).toBeTruthy();
  expect(screen.getByTestId('earn-loans-wallet-retry')).toBeTruthy();
  view.rerender(
    <EarnDesktopBorrowTab {...props} isWalletLoaded hasWalletError={false} />,
  );
  expect(await screen.findByTestId('earn-desktop-loans-empty')).toBeTruthy();
  expect(screen.queryByTestId('earn-loans-wallet-retry')).toBeNull();
  fireEvent.change(getCollateral(), { target: { value: 'all' } });
  expect(screen.getByText('Aave Ethereum')).toBeTruthy();
});

// OK-70461
it("puts a market's network on its logo, named only where it is pointed at", () => {
  render(<EarnDesktopBorrowTab {...baseProps} />);
  const row = within(screen.getByTestId('earn-desktop-loan-eth-usdc'));
  expect(row.getByText('Aave Ethereum')).toBeTruthy();
  expect(row.getByTestId('tooltip').textContent).toBe('evm--1');
  expect(row.getAllByText('evm--1')).toHaveLength(1);
});

it('retains successful public rows, scopes reserve failures by network and leaves the account retry independent', async () => {
  const retryFailedReserves = jest.fn(async () => undefined);
  const retryAccount = jest.fn(async () => undefined);
  render(
    <EarnDesktopBorrowTab
      {...baseProps}
      markets={[
        { market: healthy },
        { market: failed, reservesUnavailable: true },
      ]}
      retryFailedReserves={retryFailedReserves}
      yourLoans={{
        ...baseProps.yourLoans,
        hasError: true,
        onRetry: retryAccount,
      }}
    />,
  );
  expect(screen.getByText('Aave Ethereum')).toBeTruthy();
  expect(screen.getByText(/Aave Optimism/)).toBeTruthy();
  await clickRetry('earn-loans-reserves-retry');
  expect(retryFailedReserves).toHaveBeenCalledTimes(1);
  expect(retryAccount).not.toHaveBeenCalled();
  fireEvent.change(screen.getByTestId('network'), {
    target: { value: healthy.networkId },
  });
  expect(screen.queryByTestId('earn-loans-reserves-retry')).toBeNull();
  fireEvent.click(screen.getByText('retry account'));
  expect(retryAccount).toHaveBeenCalledTimes(1);
});

it('exposes one catalog retry when it blocks personal loans, then exposes reserve recovery when the catalog succeeds', async () => {
  jest.mocked(buildLoanPairs).mockReturnValue([]);
  const retryList = jest.fn(async () => undefined);
  const retryFailedReserves = jest.fn(async () => undefined);
  const props = {
    ...baseProps,
    markets: [{ market: failed, reservesUnavailable: true as const }],
    retryList,
    retryFailedReserves,
  };
  const view = render(
    <EarnDesktopBorrowTab
      {...props}
      hasListError
      yourLoans={{ ...baseProps.yourLoans, hasError: true, onRetry: retryList }}
    />,
  );
  expect(screen.queryByText('retry account')).toBeNull();
  expect(screen.queryByTestId('earn-loans-reserves-retry')).toBeNull();
  await clickRetry('earn-loans-list-retry');
  expect(retryList).toHaveBeenCalledTimes(1);
  view.rerender(<EarnDesktopBorrowTab {...props} />);
  expect(screen.queryByTestId('earn-desktop-loans-empty')).toBeNull();
  expect(screen.queryByTestId('earn-loans-list-retry')).toBeNull();
  await clickRetry('earn-loans-reserves-retry');
  expect(retryFailedReserves).toHaveBeenCalledTimes(1);
});

it('lets a picked network go once the pickers leave it no pair, as the phone home does', () => {
  const daiPair: IEarnDesktopLoanPair = {
    ...pair,
    key: 'dai-usdc',
    market: failed,
    marketLabel: failed.name,
    collateral: { ...pair.borrow, symbol: 'DAI', reserveAddress: 'dai' },
  };
  jest.mocked(buildLoanPairs).mockReturnValue([pair, daiPair]);
  render(
    <EarnDesktopBorrowTab
      {...baseProps}
      markets={[{ market: healthy }, { market: failed }]}
    />,
  );
  fireEvent.change(screen.getByTestId('network'), {
    target: { value: failed.networkId },
  });
  fireEvent.change(screen.getByTestId('earn-desktop-loans-search'), {
    target: { value: 'dai' },
  });
  expect(screen.queryByText('Aave Ethereum')).toBeNull();
  expect(screen.getByText(/Aave Optimism/)).toBeTruthy();
  // Nothing on Optimism takes ETH: its pick, no longer in the menu, lets go,
  // and the search alone is what finds nothing
  fireEvent.change(getCollateral(), { target: { value: 'eth' } });
  expect(screen.queryByText(/Aave Optimism/)).toBeNull();
  expect(screen.queryByRole('option', { name: failed.networkId })).toBeNull();
  fireEvent.click(screen.getByTestId('earn-desktop-loans-clear-search'));
  expect(screen.queryByDisplayValue('dai')).toBeNull();
  expect(screen.getByText('Aave Ethereum')).toBeTruthy();
});

const getNetApyHint = () =>
  screen.getByTestId('earn-desktop-loans-sort-net').getAttribute('data-hint');

it('explains Net APY on the sort label at the desktop design width', () => {
  mockDirectory = true;
  mockGetLoanPairs.mockReturnValue(new Promise(() => {}));
  render(<EarnDesktopBorrowTab {...baseProps} />);
  expect(getNetApyHint()).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-loans-net-apy-info')).toBeNull();
});

it('keeps the tap-opened (i) for Net APY below the desktop design width', () => {
  mockIsWide = false;
  render(<EarnDesktopBorrowTab {...baseProps} />);
  expect(
    screen
      .getByTestId('earn-desktop-loans-net-apy-info')
      .getAttribute('aria-label'),
  ).toBe('global.info');
  expect(getNetApyHint()).toBeNull();
});

// A stable token put up to borrow ETH: under the Borrow picker's default,
// stable tokens, it has no row
const usdcEth: IEarnDesktopLoanPair = {
  ...pair,
  key: 'usdc-eth',
  collateral: { ...pair.borrow, reserveAddress: 'usdc-supply' },
  borrow: { ...pair.collateral, reserveAddress: 'eth-borrow' },
};
const getSelectValue = (testID: string) =>
  (screen.getByTestId(testID) as HTMLSelectElement).value;

it('resets the pickers to the list as it opens, the table keeping its header', () => {
  jest.mocked(buildLoanPairs).mockReturnValue([pair, usdcEth]);
  render(<EarnDesktopBorrowTab {...baseProps} />);
  expect(screen.getByTestId('earn-desktop-loan-eth-usdc')).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-loan-usdc-eth')).toBeNull();
  fireEvent.change(screen.getByTestId('earn-desktop-loans-borrow'), {
    target: { value: 'eth' },
  });
  expect(screen.getByTestId('earn-desktop-loan-usdc-eth')).toBeTruthy();
  fireEvent.change(getCollateral(), { target: { value: 'eth' } });
  // Nothing matches: the header stays over the miss
  expect(screen.getByTestId('earn-desktop-loans-empty').dataset.kind).toBe(
    'miss',
  );
  expect(screen.getByTestId('earn-desktop-loans-sort-net')).toBeTruthy();
  expect(screen.getByText('global.search_no_results_title')).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-desktop-loans-reset-filters'));
  expect(getSelectValue('earn-desktop-loans-borrow')).toBe('stable');
  expect(getSelectValue('earn-desktop-loans-collateral')).toBe('all');
  expect(screen.getByTestId('earn-desktop-loan-eth-usdc')).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-loan-usdc-eth')).toBeNull();
});

it('offers no Reset where it would change nothing', () => {
  jest.mocked(buildLoanPairs).mockReturnValue([usdcEth]);
  render(<EarnDesktopBorrowTab {...baseProps} />);
  // The pickers as they open leave no pair: a miss with nothing to reset
  expect(screen.getByTestId('earn-desktop-loans-empty').dataset.kind).toBe(
    'miss',
  );
  expect(screen.getByTestId('earn-desktop-loans-sort-net')).toBeTruthy();
  expect(screen.queryByTestId('earn-desktop-loans-reset-filters')).toBeNull();
});

it('writes a gain with no plus sign', () => {
  render(
    <>
      <EarnDesktopLoanNetApy value={2.5} />
      <EarnDesktopLoanNetApy value={-1} />
    </>,
  );
  expect(screen.getByText('2.50%')).toBeTruthy();
  expect(screen.getByText('-1.00%')).toBeTruthy();
  expect(screen.queryByText(/\+/)).toBeNull();
});

it('pins the table header at the desktop design width only', () => {
  mockDirectory = true;
  mockGetLoanPairs.mockReturnValue(new Promise(() => {}));
  const view = render(<EarnDesktopBorrowTab {...baseProps} />);
  expect(
    screen
      .getByTestId('earn-desktop-loans-header')
      .getAttribute('data-position'),
  ).toBe('sticky');
  view.unmount();
  mockIsWide = false;
  render(<EarnDesktopBorrowTab {...baseProps} />);
  expect(
    screen
      .getByTestId('earn-desktop-loans-header')
      .getAttribute('data-position'),
  ).toBeNull();
});

it('names a failed source inside the table, under its header, beside the rows that loaded', () => {
  render(
    <EarnDesktopBorrowTab
      {...baseProps}
      markets={[
        { market: healthy },
        { market: failed, reservesUnavailable: true },
      ]}
      retryFailedReserves={jest.fn(async () => undefined)}
    />,
  );
  const retry = screen.getByTestId('earn-loans-reserves-retry');
  expect(screen.getByTestId('earn-desktop-loans-table').contains(retry)).toBe(
    true,
  );
  // The market that failed keeps a row of its own, named, with its Retry
  const failedRow = screen.getByTestId(
    `earn-desktop-loans-failed-${buildBorrowMarketKey(failed)}`,
  );
  expect(failedRow.contains(retry)).toBe(true);
  expect(failedRow.textContent).toContain('Aave Optimism');
  // Its other columns stay empty: grey figures are a row on its way
  expect(screen.queryAllByTestId('earn-empty-placeholder')).toHaveLength(0);
  for (const before of [
    getCollateral(),
    screen.getByTestId('earn-desktop-loans-header'),
  ]) {
    expect(
      before.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
  expect(screen.getByTestId('earn-desktop-loan-eth-usdc')).toBeTruthy();
});

it('keeps the frame of a list that failed to load, with its Retry', async () => {
  jest.mocked(buildLoanPairs).mockReturnValue([]);
  const retryList = jest.fn(async () => undefined);
  render(
    <EarnDesktopBorrowTab
      {...baseProps}
      markets={[]}
      hasListError
      retryList={retryList}
    />,
  );
  expect(screen.getByTestId('earn-desktop-loans-sort-net')).toBeTruthy();
  expect(
    screen
      .getByTestId('earn-desktop-loans-failed')
      .contains(screen.getByTestId('earn-loans-list-retry')),
  ).toBe(true);
  await clickRetry('earn-loans-list-retry');
  expect(retryList).toHaveBeenCalledTimes(1);
});

it('loads the wide directory independently from old markets and preserves the account retry', async () => {
  mockDirectory = true;
  const retryAccount = jest.fn(async () => undefined);
  mockGetLoanPairs
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({
      items: [
        {
          pairId: 'first',
          networkId: 'evm--1',
          provider: 'aave',
          marketName: 'Core',
          marketAddress: 'market',
          marketLogoURI: '',
          supply: { symbol: 'ETH', logoURI: '', reserveAddress: '' },
          borrow: { symbol: 'USDC', logoURI: '', reserveAddress: 'usdc' },
          supplyApy: '2',
          borrowApy: '3',
          netApy50Ltv: '-0.6',
        },
      ],
      total: 1,
      facets: {
        supplyAssetTypes: ['eth'],
        borrowAssetTypes: ['stable'],
        networks: [{ networkId: 'evm--1', count: 1 }],
      },
    });
  const retryList = jest.fn(async () => undefined);
  render(
    <EarnDesktopBorrowTab
      {...baseProps}
      markets={[]}
      isLoaded={false}
      hasListError
      retryList={retryList}
      yourLoans={{
        ...baseProps.yourLoans,
        hasError: true,
        onRetry: retryAccount,
      }}
    />,
  );
  await screen.findByTestId('earn-loans-list-retry');
  await clickRetry('earn-loans-list-retry');
  expect(mockGetLoanPairs).toHaveBeenCalledTimes(2);
  expect(retryList).not.toHaveBeenCalled();
  expect(await screen.findByTestId('earn-desktop-loan-first')).toBeTruthy();
  expect(screen.getByText('-0.60%')).toBeTruthy();
  fireEvent.click(screen.getByText('retry account'));
  expect(retryAccount).toHaveBeenCalledTimes(1);
});
