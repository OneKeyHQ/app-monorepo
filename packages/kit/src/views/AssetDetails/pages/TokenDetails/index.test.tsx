import type { ReactNode } from 'react';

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
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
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
