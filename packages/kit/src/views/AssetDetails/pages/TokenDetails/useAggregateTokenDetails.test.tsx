/**
 * @jest-environment jsdom
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { renderHook } from '@testing-library/react-native';

import type {
  IAccountToken,
  IFetchTokenDetailItem,
} from '@onekeyhq/shared/types/token';

import {
  TokenDetailsContext,
  buildTokenDetailsKey,
  useTokenDetailsContext,
} from './TokenDetailsContext';
import { useAggregateTokenDetails } from './useAggregateTokenDetails';

const account = { accountId: 'evm-account', networkId: 'evm--5042' };
// One balance, exposed as the native token and as an ERC-20 contract.
const native = { ...account, $key: 'native', address: '' } as IAccountToken;
const erc20 = {
  ...account,
  $key: 'erc20',
  address: '0x3600',
  sharedBalanceExcluded: true,
  sharedBalanceWith: '',
} as IAccountToken;

const entry = (token: IAccountToken) => ({
  [buildTokenDetailsKey({ ...account, tokenAddress: token.address })]: {
    init: true,
    data: {
      info: token,
      balance: '5000000',
      balanceParsed: '5',
      fiatValue: '5',
      price: 1,
    } as IFetchTokenDetailItem,
  },
});

const tokenDetails = { ...entry(native), ...entry(erc20) };

function Wrapper({ children }: { children: ReactNode }) {
  const context = useTokenDetailsContext();
  const value = useMemo(() => ({ ...context, tokenDetails }), [context]);
  return (
    <TokenDetailsContext.Provider value={value}>
      {children}
    </TokenDetailsContext.Provider>
  );
}

it('counts a balance shared by two members of one network once', () => {
  const { result } = renderHook(
    () => useAggregateTokenDetails({ tokens: [native, erc20] }),
    { wrapper: Wrapper },
  );

  expect(
    result.current.rows.map(({ token, tokenDetail }) => [
      token.$key,
      tokenDetail?.info.address,
    ]),
  ).toEqual([
    ['native', ''],
    ['erc20', '0x3600'],
  ]);
  expect(result.current.totalBalanceParsed).toBe('5');
  expect(result.current.totalFiatValue).toBe('5');
});
