import { buildBorrowMarketKey } from '../../../borrowMarketKey';

import {
  buildReserveBorrowParams,
  estimateReserveEarnings24h,
} from './reservePosition.utils';

const token = {
  networkId: 'evm--1',
  address: '0xusdc',
  name: 'USD Coin',
  symbol: 'USDC',
  decimals: 6,
  logoURI: '',
};
const row = (fiatValue: string | undefined, apy?: string) => ({
  token,
  balance: {
    number: '10',
    fiatValue,
    title: { text: '10' },
    description: { text: '$10' },
  },
  apy,
});
const market = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xMarket',
};

describe('estimateReserveEarnings24h', () => {
  it("is a day of the supply's rate, in fiat", () => {
    expect(estimateReserveEarnings24h(row('3650', '4'))?.toNumber()).toBe(0.4);
    expect(estimateReserveEarnings24h(row('3650', '4%'))?.toNumber()).toBe(0.4);
  });

  it('is unknown without a value or a rate', () => {
    expect(estimateReserveEarnings24h(undefined)).toBeUndefined();
    expect(estimateReserveEarnings24h(row(undefined, '4'))).toBeUndefined();
    expect(estimateReserveEarnings24h(row('0', '4'))).toBeUndefined();
    expect(estimateReserveEarnings24h(row('10', undefined))).toBeUndefined();
  });
});

describe('buildReserveBorrowParams', () => {
  it("opens the Loans window on the account's collateral and this token, in this market", () => {
    expect(
      buildReserveBorrowParams({
        market,
        symbol: 'USDC',
        reserveAddress: '0xusdc-reserve',
        contractAddress: '0xusdc',
        collateral: {
          symbol: 'WETH',
          reserveAddress: '0xweth-reserve',
          contractAddress: '0xweth',
        },
        wide: true,
      }),
    ).toEqual({
      borrow: 'USDC',
      borrowContractAddress: '0xusdc',
      networkId: 'evm--1',
      wide: true,
      collateral: 'WETH',
      collateralContractAddress: '0xweth',
      routeKey: [
        buildBorrowMarketKey(market),
        '0xweth-reserve',
        '0xusdc-reserve',
      ].join('|'),
    });
  });

  it('names a native token by its symbol, as the Loans window keys it', () => {
    expect(
      buildReserveBorrowParams({
        market,
        symbol: 'ETH',
        reserveAddress: '',
        contractAddress: '',
        collateral: {
          symbol: 'USDC',
          reserveAddress: '0xusdc-reserve',
          contractAddress: '0xusdc',
        },
        wide: false,
      }),
    ).toEqual(
      expect.objectContaining({
        borrowContractAddress: undefined,
        routeKey: [buildBorrowMarketKey(market), '0xusdc-reserve', 'ETH'].join(
          '|',
        ),
      }),
    );
  });

  it('compares a kind of collateral, starting on this market, for an account that supplies none (P293)', () => {
    expect(
      buildReserveBorrowParams({
        market,
        symbol: 'USDC',
        reserveAddress: '0xusdc-reserve',
        contractAddress: '0xusdc',
        wide: false,
      }),
    ).toEqual({
      borrow: 'USDC',
      borrowContractAddress: '0xusdc',
      networkId: 'evm--1',
      wide: false,
      collateral: '',
      collateralClass: 'eth',
      marketKey: buildBorrowMarketKey(market),
    });
    expect(
      buildReserveBorrowParams({
        market,
        symbol: 'WETH',
        reserveAddress: '0xweth-reserve',
        wide: false,
      }).collateralClass,
    ).toBe('stable');
  });
});
