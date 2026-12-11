import { parseBorrowMarketsResponse } from './borrowMarketsResponse';

const market = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xAbC',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};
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
    response([{ ...market, provider: '' }]),
    response([{ ...market, provider: ' aave' }]),
    response([{ ...market, marketAddress: '  ' }]),
    response([{ ...market, marketAddress: ' 0xabc ' }]),
    response([
      {
        ...market,
        networkId: 'evm',
        network: { ...market.network, networkId: 'evm' },
      },
    ]),
    response([
      {
        ...market,
        networkId: ' evm--1 ',
        network: { ...market.network, networkId: ' evm--1 ' },
      },
    ]),
    response([{ ...market, network: undefined }]),
    response([
      { ...market, network: { ...market.network, networkId: 'evm--2' } },
    ]),
    response([market, { ...market, provider: 'AAVE', marketAddress: '0xabc' }]),
  ])('rejects an incomplete or ambiguous response %#', (input) => {
    expect(() => parseBorrowMarketsResponse(input)).toThrow();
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

  it('rejects distinct market tuples that collide in the existing market key', () => {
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
    expect(() =>
      parseBorrowMarketsResponse(response([first, second])),
    ).toThrow();
  });
});
