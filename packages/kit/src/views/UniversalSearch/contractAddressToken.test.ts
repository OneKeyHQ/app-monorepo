import type { IUniversalSearchV2MarketToken } from '@onekeyhq/shared/types/search';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import { findContractAddressToken } from './contractAddressToken';

const PEPE = '0x6982508145454Ce325dDbE47a25d4ec3d2311933';
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';

function tokenItem(
  payload: Partial<IUniversalSearchV2MarketToken['payload']>,
): IUniversalSearchV2MarketToken {
  return {
    type: EUniversalSearchType.V2MarketToken,
    payload: {
      network: 'evm--1',
      address: PEPE,
      symbol: 'PEPE',
      name: 'Pepe',
      liquidity: '0',
      ...payload,
    } as IUniversalSearchV2MarketToken['payload'],
  };
}

it.each([PEPE, PEPE.toLowerCase(), ` ${PEPE}\n`])(
  'matches an EVM address in any case (%j)',
  (input) => {
    const item = tokenItem({});
    expect(findContractAddressToken([item], input)).toBe(item);
  },
);

it('matches a Solana address in its own case only', () => {
  const item = tokenItem({ network: 'sol--101', address: WIF });
  expect(findContractAddressToken([item], WIF)).toBe(item);
  expect(findContractAddressToken([item], WIF.toLowerCase())).toBeUndefined();
});

it('keeps Move tokens whose names differ in case apart', () => {
  const network = 'sui--mainnet';
  const coin = `0x${'ab'.repeat(32)}::coin::`;
  const upper = tokenItem({ network, address: `${coin}USD` });
  const mixed = tokenItem({ network, address: `${coin}Usd` });
  expect(findContractAddressToken([upper, mixed], `${coin}Usd`)).toBe(mixed);
});

it('matches the short address of a native Move coin', () => {
  const sui = tokenItem({ network: 'sui--mainnet', address: '0x2::sui::SUI' });
  expect(findContractAddressToken([sui], '0x2::sui::SUI')).toBe(sui);
});

it('takes the most liquid chain when several share the address', () => {
  const ethereum = tokenItem({ liquidity: '100' });
  const base = tokenItem({ network: 'evm--8453', liquidity: '2000' });
  expect(findContractAddressToken([ethereum, base], PEPE)).toBe(base);
});

it('takes the first result when no chain has liquidity', () => {
  const first = tokenItem({ liquidity: '' });
  const second = tokenItem({ network: 'evm--56', liquidity: '0' });
  expect(findContractAddressToken([first, second], PEPE)).toBe(first);
});

it('passes over records without a symbol, whatever their liquidity', () => {
  const blank = tokenItem({
    network: 'evm--56',
    symbol: '',
    name: '',
    liquidity: '9999',
  });
  const pepe = tokenItem({});
  expect(findContractAddressToken([blank, pepe], PEPE)).toBe(pepe);
  expect(findContractAddressToken([blank], PEPE)).toBeUndefined();
});

it.each(['PEPE', '', '0x', '0x0000000000000000000000000000000000000001'])(
  'finds nothing for %j',
  (input) => {
    expect(
      findContractAddressToken(
        [tokenItem({}), tokenItem({ address: '', isNative: true })],
        input,
      ),
    ).toBeUndefined();
  },
);
