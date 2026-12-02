/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EarnDesktopBorrowTab } from './EarnDesktopBorrowTab';
import { buildLoanPairs } from './earnDesktopHome.utils';

import type { IEarnDesktopLoanPair } from './earnDesktopHome.utils';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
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
    SearchBar: () => null,
    Skeleton: () => null,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: true }),
    s: (size: number) => size,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({ isDesktop: true }));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({}));
jest.mock('@onekeyhq/kit/src/routes/LazyRootNavigators', () => ({}));
jest.mock('../../../Staking/router', () => ({}));
jest.mock('../../earnUtils', () => ({}));
jest.mock('../EarnListEmptyState', () => ({
  EarnListEmptyState: () => <div>empty</div>,
}));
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
jest.mock('./EarnDesktopSearchEmpty', () => ({}));
jest.mock('./EarnDesktopSortLabel', () => ({
  EarnDesktopSortLabel: () => null,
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
jest.mock('./earnDesktopHome.utils', () => ({
  ...jest.requireActual<typeof import('./earnDesktopHome.utils')>(
    './earnDesktopHome.utils',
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
  moreCollateral: [],
  netApy: -1,
};
const baseProps: ComponentProps<typeof EarnDesktopBorrowTab> = {
  isActive: true,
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
  expect(await screen.findByText('empty')).toBeTruthy();
  expect(screen.queryByTestId('earn-loans-wallet-retry')).toBeNull();
  fireEvent.change(getCollateral(), { target: { value: 'all' } });
  expect(screen.getByText('Aave Ethereum')).toBeTruthy();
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
  expect(screen.queryByText('empty')).toBeNull();
  expect(screen.queryByTestId('earn-loans-list-retry')).toBeNull();
  await clickRetry('earn-loans-reserves-retry');
  expect(retryFailedReserves).toHaveBeenCalledTimes(1);
});
