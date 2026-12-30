import type { ReactElement, ReactNode } from 'react';

import TokenDetailsModal from '.';

import { act, render } from '@testing-library/react-native';

import type { IAppPagerProps } from '@onekeyhq/kit/src/components/AppPager/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import { useTokenDetailsContext } from './TokenDetailsContext';

const mockTokens = ['Ethereum', 'Base', 'Arbitrum', 'Unichain', 'Scroll'].map(
  (networkId, order): IAccountToken => ({
    $key: networkId,
    networkId,
    networkName: networkId,
    accountId: 'account',
    name: 'Ethereum',
    symbol: 'ETH',
    address: '',
    isNative: true,
    decimals: 18,
    order,
  }),
);
const fiat = (fiatValue: string) => ({
  balance: '1',
  balanceParsed: '1',
  price: Number(fiatValue),
  fiatValue,
});
const mockParams = {
  accountId: 'account',
  networkId: 'aggregate--0',
  walletId: 'watching',
  tokenInfo: { isAggregateToken: true, symbol: 'ETH' },
  tokenMap: { Ethereum: fiat('9'), Base: fiat('0') },
};
let mockPager: IAppPagerProps;
let mockContext: ReturnType<typeof useTokenDetailsContext>;
let mockUpdateDetails: ReturnType<
  typeof useTokenDetailsContext
>['updateTokenDetails'];
let mockFooterNetwork: string;

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Overview' }),
}));
jest.mock('@onekeyhq/components', () => {
  const body = ({ children }: { children: ReactNode }) => children;
  return {
    Page: Object.assign(({ children }: { children: ReactNode }) => children, {
      Body: body,
      Header: () => null,
    }),
    useMedia: () => ({ gtMd: true }),
    useClipboard: () => ({}),
  };
});
jest.mock('@onekeyhq/kit/src/components/TabletHomeContainer', () => ({
  TabletModalContainer: ({ children }: { children: ReactNode }) => children,
  useTabletModalPageWidth: () => 720,
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useDeriveTypesCollapseState', () => ({
  useDeriveTypesCollapseState: () => ({ isReady: true }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _fn: unknown,
    _deps: unknown,
    options?: { initResult?: { tokens?: IAccountToken[] } },
  ) => ({
    result: options?.initResult?.tokens
      ? { tokens: mockTokens }
      : options?.initResult,
    isLoading: false,
  }),
}));
const mockFetchTokensDetails = jest.fn<
  Promise<{ balanceParsed: string }[]>,
  []
>();
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      fetchTokensDetails: () => mockFetchTokensDetails(),
    },
  },
}));
jest.mock('./useLocalWalletPool', () => ({}));
jest.mock('./TokenDetailsOverview', () => () => null);
jest.mock('./TokenDetailsView', () => () => null);
jest.mock('./TokenDetailsTabToolbar', () => () => null);
jest.mock(
  './TokenDetailsFooter',
  () =>
    ({ networkId }: { networkId: string }) => {
      mockFooterNetwork = networkId;
      return null;
    },
);
jest.mock('./TokenDetailsPager', () => ({
  TokenDetailsPager: (props: IAppPagerProps) => {
    mockPager = props;
    mockContext = useTokenDetailsContext();
    mockUpdateDetails = mockContext.updateTokenDetails;
    return null;
  },
}));

it('orders aggregate tabs by descending fiat as details arrive and keeps the selected network', () => {
  render(<TokenDetailsModal />);
  const names = () => mockPager.pages.map((page) => page.name);
  const backfill = (token: IAccountToken, value: string) =>
    act(() =>
      mockUpdateDetails({
        accountId: 'account',
        networkId: token.$key,
        tokenAddress: token.address,
        isInit: true,
        data: { info: token, ...fiat(value) },
      }),
    );

  expect(names()).toEqual([
    'Overview',
    'Ethereum',
    'Base',
    'Arbitrum',
    'Unichain',
    'Scroll',
  ]);
  backfill(mockTokens[3], '10');
  expect(names()).toEqual([
    'Overview',
    'Unichain',
    'Ethereum',
    'Base',
    'Arbitrum',
    'Scroll',
  ]);
  expect(mockFooterNetwork).toBe('Unichain');
  act(() => {
    mockPager.onIndexChange?.(1);
  });
  backfill(mockTokens[2], '12');
  expect(names()).toEqual([
    'Overview',
    'Arbitrum',
    'Unichain',
    'Ethereum',
    'Base',
    'Scroll',
  ]);
  expect(mockFooterNetwork).toBe('Unichain');
});

it('opens a mounted member tab on the address created since the page opened', () => {
  const { accountId } = mockTokens[0];
  mockTokens[0].accountId = '';
  try {
    render(<TokenDetailsModal />);
    const memberAccountId = () =>
      (
        mockPager.pages.find((page) => page.key === mockTokens[0].$key)
          ?.children as ReactElement<{ accountId: string }>
      ).props.accountId;
    expect(memberAccountId()).toBe('');

    const { networkId, address } = mockTokens[0];
    act(() => {
      mockContext.setTokenAccountMap({ [`${networkId}_${address}`]: 'new' });
    });
    expect(memberAccountId()).toBe('new');
  } finally {
    mockTokens[0].accountId = accountId;
  }
});

it('counts balance refresh requests per account and network', () => {
  render(<TokenDetailsModal />);
  expect(mockContext.balanceRefreshSeq).toEqual({});

  const request = (networkId: string) =>
    act(() =>
      mockContext.requestBalanceRefresh({ accountId: 'account', networkId }),
    );
  request('Base');
  request('Base');
  request('Arbitrum');

  expect(mockContext.balanceRefreshSeq).toEqual({
    account_Base: 2,
    account_Arbitrum: 1,
  });
});

it('drops a details response once a read that started later was stored', async () => {
  render(<TokenDetailsModal />);
  const responses: Array<(balanceParsed: string) => void> = [];
  mockFetchTokensDetails.mockImplementation(
    () =>
      new Promise((resolve) => {
        responses.push((balanceParsed) => resolve([{ balanceParsed }]));
      }),
  );
  const read = (networkId: string, tokenAddress = '0xusdc') =>
    mockContext.readTokenDetails({
      accountId: 'account',
      networkId,
      tokenAddress,
    });
  const balanceOf = (networkId: string, tokenAddress = '0xusdc') =>
    mockContext.tokenDetails[`account_${networkId}_${tokenAddress}`]?.data
      ?.balanceParsed;

  const older = read('Base');
  const newer = read('Base');
  const otherNetwork = read('Arbitrum');
  await act(async () => {
    responses[1]('0');
    await newer;
    responses[0]('12.5');
    responses[2]('3');
    await otherNetwork;
  });
  await expect(older).resolves.toEqual({ isStale: true });
  expect(balanceOf('Base')).toBe('0');
  expect(balanceOf('Arbitrum')).toBe('3');

  // In order, the later one still replaces the earlier one.
  const next = read('Base');
  await act(async () => {
    responses[3]('7');
    await next;
  });
  expect(balanceOf('Base')).toBe('7');

  // Another token of the same account and network has its own entry.
  const otherToken = read('Base', '0xother');
  await act(async () => {
    responses[4]('1');
    await otherToken;
  });
  expect(balanceOf('Base', '0xother')).toBe('1');
  expect(balanceOf('Base')).toBe('7');
});
