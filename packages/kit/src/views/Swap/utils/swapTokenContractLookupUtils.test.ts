import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  filterSwapTokenContractNetworks,
  findSwapTokensByContract,
  getSwapTokenContractKeyword,
} from './swapTokenContractLookupUtils';

/*
yarn jest packages/kit/src/views/Swap/utils/swapTokenContractLookupUtils.test.ts
*/

// Public test vectors only: the BIP39 reference phrase and the secp256k1
// private key 1, which as text has the form of a token contract.
const HEX = `${'0'.repeat(63)}1`;
const HEX_0X = `0x${HEX}`;
const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('getSwapTokenContractKeyword', () => {
  it.each([
    ['0x and 64 hex', HEX_0X, HEX_0X],
    ['64 hex', HEX, HEX],
    ['spaces around it', `  ${HEX_0X}\n`, HEX_0X],
    ['upper case', `0x${'AB'.repeat(32)}`, `0x${'ab'.repeat(32)}`],
  ])('takes %s as a contract keyword', (_, keywords, expected) => {
    expect(getSwapTokenContractKeyword(keywords)).toBe(expected);
  });

  it.each([
    ['no text', undefined],
    ['empty text', ''],
    ['a symbol', 'usdt'],
    ['a recovery phrase', MNEMONIC],
    ['an AIP-80 key', `ed25519-priv-${HEX_0X}`],
    ['an AIP-80 secp256k1 key', `secp256k1-priv-${HEX_0X}`],
    ['a WIF key', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['a 128 hex key', `${'0'.repeat(127)}1`],
    ['a NEAR exported key', `ed25519:${'1'.repeat(87)}`],
    ['a key in quotes', `"${HEX_0X}"`],
    ['a key after a label', `PRIVATE_KEY=${HEX_0X}`],
    ['a key next to another word', `${HEX_0X} usdt`],
    ['63 hex', `0x${'0'.repeat(62)}1`],
    ['an EVM address', '0x63ac73816EeB38514DaE6c46008baf55f1c59C9e'],
    ['an Aptos coin type', '0x1::aptos_coin::AptosCoin'],
  ])('leaves %s to the ordinary search', (_, keywords) => {
    expect(getSwapTokenContractKeyword(keywords)).toBeUndefined();
  });
});

describe('findSwapTokensByContract', () => {
  const token = (overrides: Partial<ISwapToken>): ISwapToken => ({
    networkId: 'aptos--1',
    contractAddress: HEX_0X,
    symbol: 'TKN',
    decimals: 6,
    ...overrides,
  });

  it('finds a token by its contract in any case', () => {
    const listed = token({ contractAddress: HEX_0X.toUpperCase() });
    expect(
      findSwapTokensByContract({
        contractAddress: HEX_0X,
        sources: [[token({ contractAddress: `0x${'0'.repeat(63)}2` }), listed]],
      }),
    ).toEqual([listed]);
  });

  it('takes the token from the earlier source, one per network', () => {
    const held = token({ balanceParsed: '5' });
    const listed = token({ price: '1' });
    const onNear = token({ networkId: 'near--0' });
    expect(
      findSwapTokensByContract({
        contractAddress: HEX_0X,
        sources: [[held], undefined, [listed, onNear]],
      }),
    ).toEqual([held, onNear]);
  });

  it('finds nothing among native tokens and other contracts', () => {
    expect(
      findSwapTokensByContract({
        contractAddress: HEX_0X,
        sources: [
          [
            token({ contractAddress: '', isNative: true }),
            token({ contractAddress: '0x1::aptos_coin::AptosCoin' }),
          ],
        ],
      }),
    ).toEqual([]);
  });
});

describe('filterSwapTokenContractNetworks', () => {
  const networks = [
    'evm--1',
    'sol--101',
    'sui--mainnet',
    'aptos--1',
    'starknet--mainnet',
    'nervos--mainnet',
    'near--0',
    'ada--0',
  ].map((networkId) => ({ networkId }));
  const networkIds = (contractAddress: string) =>
    filterSwapTokenContractNetworks({ contractAddress, networks }).map(
      (network) => network.networkId,
    );

  it('keeps the networks whose contracts are 0x and 64 hex', () => {
    expect(networkIds(HEX_0X)).toEqual([
      'aptos--1',
      'starknet--mainnet',
      'nervos--mainnet',
    ]);
  });

  it('keeps the networks whose contracts are 64 hex', () => {
    expect(networkIds(HEX)).toEqual(['near--0', 'ada--0']);
  });

  it('keeps none for any other text', () => {
    expect(networkIds('usdt')).toEqual([]);
    expect(networkIds(`ed25519-priv-${HEX_0X}`)).toEqual([]);
  });
});
