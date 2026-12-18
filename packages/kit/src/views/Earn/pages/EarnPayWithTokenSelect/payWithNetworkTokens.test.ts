import { ETokenRiskLevel } from '@onekeyhq/shared/types/swap/types';

import { getPayWithNetworkTokens } from './payWithNetworkTokens';

const bitcoin = { networkId: 'btc--0', name: 'Bitcoin', symbol: 'BTC' };
const btc = {
  ...bitcoin,
  isNative: true,
  contractAddress: '',
  decimals: 8,
};

it('keeps both BTC payers and values their separate balances with fresh search metadata', () => {
  const rows = getPayWithNetworkTokens({
    networks: [bitcoin],
    keyword: 'BTC',
    tokens: [
      {
        ...btc,
        price: '2',
        riskLevel: ETokenRiskLevel.WARNING,
        balanceParsed: '999',
      },
      { ...btc, networkId: 'other' },
    ],
    held: [
      {
        ...btc,
        payWithAccountId: 'a',
        payerLabel: 'Legacy',
        balanceParsed: '1',
        fiatValue: '10',
      },
      {
        ...btc,
        payWithAccountId: 'b',
        payerLabel: 'Taproot',
        balanceParsed: '3',
        fiatValue: '1',
      },
    ],
  });
  expect(rows).toMatchObject([
    {
      payWithAccountId: 'b',
      payerLabel: 'Taproot',
      balanceParsed: '3',
      fiatValue: '6',
      riskLevel: ETokenRiskLevel.WARNING,
    },
    {
      payWithAccountId: 'a',
      payerLabel: 'Legacy',
      balanceParsed: '1',
      fiatValue: '2',
      riskLevel: ETokenRiskLevel.WARNING,
    },
  ]);
});

it('never borrows payment identity or balances from an anonymous directory result', () => {
  const untrusted = {
    ...btc,
    payWithAccountId: 'untrusted',
    payerLabel: 'Legacy',
    balanceParsed: '1',
    fiatValue: '2',
    accountAddress: 'wrong-wallet',
  };
  const rows = getPayWithNetworkTokens({
    networks: [bitcoin],
    keyword: 'BTC',
    tokens: [untrusted],
    held: [],
  });
  expect(rows).toEqual([btc]);
});
