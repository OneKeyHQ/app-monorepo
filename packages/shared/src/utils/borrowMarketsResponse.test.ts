import { omit } from 'lodash';

import {
  isBorrowReservesPayloadUsable,
  parseBorrowMarketsResponse,
  parseBorrowReservesPayload,
} from './borrowMarketsResponse';

const market = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xAbC',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};
const other = { ...market, marketAddress: '0xdef', name: 'Aave Prime' };
const response = (markets: unknown) => ({ code: 0, data: { markets } });

describe('borrow markets response', () => {
  it('accepts explicit empty results and preserves valid market fields', () => {
    expect(parseBorrowMarketsResponse(response([]))).toEqual([]);
    const item = { ...market, network: { ...market.network, symbol: 'ETH' } };
    expect(parseBorrowMarketsResponse(response([item]))).toEqual([item]);
  });

  it.each([
    undefined,
    {},
    { data: {} },
    { data: { markets: [] } },
    { code: 1, data: { markets: [] } },
    response(null),
    response({}),
  ])('rejects a response without a markets list %#', (input) => {
    expect(() => parseBorrowMarketsResponse(input)).toThrow();
  });

  it.each([
    { ...market, provider: '' },
    { ...market, provider: ' aave' },
    { ...market, marketAddress: '  ' },
    { ...market, marketAddress: ' 0xabc ' },
    { ...market, name: ' ' },
    { ...market, logoURI: 42 },
    {
      ...market,
      networkId: 'evm',
      network: { ...market.network, networkId: 'evm' },
    },
    {
      ...market,
      networkId: ' evm--1 ',
      network: { ...market.network, networkId: ' evm--1 ' },
    },
    { ...market, network: undefined },
    { ...market, network: { ...market.network, networkId: 'evm--2' } },
    'aave',
  ])('drops only an incomplete market %#', (input) => {
    expect(parseBorrowMarketsResponse(response([input, other]))).toEqual([
      other,
    ]);
  });

  it('reads a missing or null logo as none', () => {
    const parsed = parseBorrowMarketsResponse(
      response([
        {
          ...omit(market, ['logoURI']),
          network: { networkId: 'evm--1', name: 'Ethereum', logoURI: null },
        },
        other,
      ]),
    );
    expect(parsed).toEqual([market, other]);
  });

  it('reads a market listed twice once, and keeps the rest', () => {
    expect(
      parseBorrowMarketsResponse(
        response([
          market,
          { ...market, provider: 'AAVE', marketAddress: '0xabc' },
          other,
        ]),
      ),
    ).toEqual([market, other]);
  });

  it('keeps case-sensitive market addresses distinct on Solana', () => {
    const solana = {
      ...market,
      networkId: 'sol--101',
      network: { ...market.network, networkId: 'sol--101' },
    };
    expect(
      parseBorrowMarketsResponse(
        response([
          { ...solana, marketAddress: 'Abc' },
          { ...solana, marketAddress: 'abc' },
        ]),
      ),
    ).toHaveLength(2);
  });

  it('drops distinct market tuples that collide in the existing market key', () => {
    const first = {
      ...market,
      provider: 'a',
      marketAddress: 'b:evm--2:c',
    };
    const second = {
      ...market,
      provider: 'a:evm--1:b',
      networkId: 'evm--2',
      network: { ...market.network, networkId: 'evm--2' },
      marketAddress: 'c',
    };
    expect(
      parseBorrowMarketsResponse(response([first, second, other])),
    ).toEqual([other]);
  });
});

describe('borrow reserves payload', () => {
  const text = (value: string) => ({ text: value });
  const amount = (title: string, description: string) => ({
    title: text(title),
    description: text(description),
    number: title,
  });
  const token = (symbol: string) => ({
    networkId: 'evm--1',
    address: `0x${symbol.toLowerCase()}`,
    name: symbol,
    symbol,
    decimals: 6,
    logoURI: '',
  });
  const supplied = (symbol: string) => ({
    reserveAddress: `0x${symbol.toLowerCase()}`,
    token: token(symbol),
    suppliedAmount: amount('1.5', '$1.50'),
  });
  const supply = (symbol: string) => ({
    reserveAddress: `0x${symbol.toLowerCase()}`,
    token: token(symbol),
    walletBalance: amount('10', '$10.00'),
  });
  const borrow = (symbol: string) => ({
    reserveAddress: `0x${symbol.toLowerCase()}`,
    token: token(symbol),
    available: amount('5', '$5.00'),
  });
  const reserves = () => ({
    overview: { netWorth: text('$1.50'), netApy: text('3.2%') },
    supplied: {
      suppliedBalance: { title: text('$1.50') },
      suppliedApy: { title: text('3.2%') },
      assets: [supplied('USDC'), supplied('DAI')],
    },
    borrowed: {
      borrowedBalance: { title: text('$0') },
      borrowedApy: { title: text('0%') },
      assets: [] as unknown[],
    },
    supply: { assets: [supply('USDC'), supply('DAI')] },
    borrow: { assets: [borrow('USDC'), borrow('DAI')] },
  });

  it('keeps a payload whose every row is usable as it came', () => {
    expect(isBorrowReservesPayloadUsable(reserves())).toBe(true);
    expect(parseBorrowReservesPayload(reserves())).toEqual(reserves());
  });

  it.each([
    undefined,
    [],
    {},
    { ...reserves(), overview: undefined },
    { ...reserves(), supply: undefined },
    { ...reserves(), borrow: { assets: {} } },
    {
      ...reserves(),
      supplied: { ...reserves().supplied, suppliedBalance: null },
    },
  ])('turns down a payload without a section the page needs %#', (input) => {
    expect(parseBorrowReservesPayload(input)).toBeUndefined();
    expect(isBorrowReservesPayloadUsable(input)).toBe(false);
  });

  it.each([
    {},
    'USDC',
    { ...supply('USDC'), reserveAddress: undefined },
    { ...supply('USDC'), token: { name: 'USD Coin' } },
    { ...supply('USDC'), walletBalance: undefined },
    { ...supply('USDC'), walletBalance: { description: text('$10.00') } },
    {
      ...supply('USDC'),
      walletBalance: { title: text('10'), description: 10 },
    },
  ])('drops only a malformed asset row %#', (row) => {
    const raw = { ...reserves(), supply: { assets: [row, supply('DAI')] } };
    expect(isBorrowReservesPayloadUsable(raw)).toBe(false);
    expect(parseBorrowReservesPayload(raw)).toEqual({
      ...reserves(),
      supply: { assets: [supply('DAI')] },
    });
  });

  it('leaves out only a pair without its market or its tokens', () => {
    const pairToken = (symbol: string) => ({
      reserveAddress: `0x${symbol.toLowerCase()}`,
      symbol,
      logoURI: '',
    });
    const pair = {
      marketAddress: '0xpair',
      marketName: 'cbBTC / USDC · 86%',
      collateral: pairToken('cbBTC'),
      loan: pairToken('USDC'),
      canSupply: true,
      canBorrow: true,
      borrowApy: '4.94',
      liquidationLtv: '86',
    };
    expect(
      parseBorrowReservesPayload({
        ...reserves(),
        pairs: [
          pair,
          null,
          omit(pair, ['marketAddress']),
          omit(pair, ['marketName']),
          { ...pair, collateral: undefined },
          { ...pair, loan: { symbol: 'USDC' } },
        ],
      }),
    ).toEqual({ ...reserves(), pairs: [pair] });
    expect(
      parseBorrowReservesPayload({ ...reserves(), pairs: {} })?.pairs,
    ).toBeUndefined();
  });

  it('marks incomplete deposits without discarding other supplied assets', () => {
    const raw = reserves();
    const parsed = parseBorrowReservesPayload({
      ...raw,
      supplied: {
        ...raw.supplied,
        assets: [supplied('USDC'), { ...supplied('DAI'), suppliedAmount: {} }],
      },
    });
    expect(parsed?.supplied).toMatchObject({
      hasDroppedAssets: true,
      assets: [supplied('USDC')],
    });
  });

  it('gives an amount without a description an empty one', () => {
    const title = omit(amount('1.5', '$1.50'), ['description']);
    const raw = {
      ...reserves(),
      supplied: {
        ...reserves().supplied,
        assets: [
          { ...supplied('USDC'), suppliedAmount: title },
          supplied('DAI'),
        ],
      },
      borrow: {
        assets: [
          borrow('USDC'),
          { ...borrow('DAI'), available: { ...title, description: null } },
        ],
      },
    };
    const parsed = parseBorrowReservesPayload(raw);
    expect(parsed?.supplied.assets[0].suppliedAmount).toEqual({
      ...title,
      description: text(''),
    });
    expect(parsed?.borrow.assets[1].available.description).toEqual(text(''));
    expect(parsed?.supplied.assets[1]).toEqual(supplied('DAI'));
    expect(isBorrowReservesPayloadUsable(parsed)).toBe(true);
  });

  it('keeps rows without a token logo and with amounts in scientific notation', () => {
    const row = {
      ...supply('USDC'),
      token: omit(token('USDC'), ['logoURI']),
      walletBalance: { ...amount('1e-8', '$0.00'), amount: '1e-8' },
    };
    const raw = { ...reserves(), supply: { assets: [row, supply('DAI')] } };
    expect(parseBorrowReservesPayload(raw)?.supply.assets).toEqual([
      row,
      supply('DAI'),
    ]);
  });
});
