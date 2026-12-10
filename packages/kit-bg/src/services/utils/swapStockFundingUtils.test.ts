import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  getStockFundingTokenKey,
  isStockPayNetworkFunded,
  selectStockFundingToken,
} from './swapStockFundingUtils';

function token(
  symbol: string,
  value: string,
  networkId = 'evm--1',
): ISwapToken {
  return {
    symbol,
    networkId,
    contractAddress: `0x${symbol}`,
    decimals: 6,
    balanceParsed: value,
    fiatValue: value,
    price: '1',
  };
}

describe('stock funding source selection', () => {
  const dai = token('DAI', '800');
  const usdt = token('USDT', '500');
  const usdc = token('USDC.e', '50', 'evm--42161');
  const select = (tokens: ISwapToken[], stableTokenKeys?: Set<string>) =>
    selectStockFundingToken({
      tokens,
      stableTokenKeys,
      targetNetworkId: 'evm--56',
      targetSymbol: 'USDC',
    });
  const verified = new Set([dai, usdt, usdc].map(getStockFundingTokenKey));

  it('prefers the target family, then USDT/USDC, then other verified stablecoins', () => {
    expect(select([dai, usdt, usdc], verified)).toEqual(usdc);
    expect(select([dai, usdt], verified)).toEqual(usdt);
    expect(select([dai], verified)).toEqual(dai);
  });

  it('ranks by value alone when asked for the largest holding', () => {
    const largest = (tokens: ISwapToken[]) =>
      selectStockFundingToken({
        tokens,
        stableTokenKeys: verified,
        targetNetworkId: 'evm--56',
        targetSymbol: 'USDC',
        largestFirst: true,
      });
    expect(largest([dai, usdt, usdc])).toEqual(dai);
    expect(largest([usdt, usdc])).toEqual(usdt);
    // Still never the target chain, and never change below $5.
    expect(
      largest([token('USDT', '900', 'evm--56'), token('USDC', '4', 'evm--10')]),
    ).toBeUndefined();
  });

  it('takes the largest fiat value within the preferred family', () => {
    const largerUsdc = token('USDbC', '75', 'evm--8453');
    expect(select([usdc, largerUsdc])).toEqual(largerUsdc);
  });

  it('excludes the target chain, zero balances and holdings below $5', () => {
    expect(
      select([
        token('USDC', '1000', 'evm--56'),
        token('USDC', '4.99'),
        { ...usdc, balanceParsed: '0' },
      ]),
    ).toBeUndefined();
    expect(select([token('USDC', '5')])?.fiatValue).toBe('5');
  });

  it('uses price times balance when fiat value is missing', () => {
    expect(
      select([{ ...usdt, fiatValue: undefined, balanceParsed: '5' }]),
    ).toEqual({
      ...usdt,
      fiatValue: undefined,
      balanceParsed: '5',
    });
  });

  it('rejects a spoofed USDT when the backend does not verify its address', () => {
    const spoof = { ...usdt, contractAddress: '0xfake', fiatValue: '9000' };
    expect(select([spoof, usdc], verified)).toEqual(usdc);
    expect(select([spoof], new Set())).toBeUndefined();
  });

  it.each(['USDT', 'usdt0', 'USD₮0', 'USDC', 'USDC.e', 'USDbC'])(
    'recognizes %s during a classification outage',
    (symbol) => {
      expect(select([dai, token(symbol, '10')])?.symbol).toBe(symbol);
    },
  );

  it('never falls back to other symbols during an outage', () => {
    expect(select([dai, token('USDe', '100')])).toBeUndefined();
  });
});

describe('funded stock pay network', () => {
  it('needs 20 USD of a single pay token', () => {
    expect(isStockPayNetworkFunded([token('USDC', '20')])).toBe(true);
    expect(isStockPayNetworkFunded([token('USDT', '19.99')])).toBe(false);
    // A buy spends one token, so two small balances do not add up.
    expect(
      isStockPayNetworkFunded([token('USDC', '12'), token('USDT', '12')]),
    ).toBe(false);
    expect(isStockPayNetworkFunded([])).toBe(false);
  });

  it('counts only USDT and USDC, never the native token', () => {
    expect(isStockPayNetworkFunded([token('DAI', '500')])).toBe(false);
    expect(isStockPayNetworkFunded([token('USDT0', '500')])).toBe(false);
    expect(
      isStockPayNetworkFunded([{ ...token('USDC', '500'), isNative: true }]),
    ).toBe(false);
  });

  it('values a stable coin by its balance when the price is missing', () => {
    expect(
      isStockPayNetworkFunded([
        { ...token('USDC', '25'), fiatValue: undefined, price: undefined },
      ]),
    ).toBe(true);
    expect(
      isStockPayNetworkFunded([
        { ...token('USDC', '25'), fiatValue: '0', price: '0' },
      ]),
    ).toBe(true);
    expect(
      isStockPayNetworkFunded([
        { ...token('USDC', '0'), fiatValue: undefined, price: undefined },
      ]),
    ).toBe(false);
  });
});
