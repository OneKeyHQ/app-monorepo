/* eslint-disable import/first */
jest.mock('../../dbs/local/localDbInstance');

import { VaultBase } from './VaultBase';

/*
yarn jest packages/kit-bg/src/vaults/base/VaultBase.tokenSearch.test.ts
*/

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

function createVault() {
  const post = jest.fn(async () => ({ data: { data: [] } }));
  const getClient = jest.fn(async () => ({ post }));
  const vault = Object.assign(Object.create(VaultBase.prototype) as VaultBase, {
    backgroundApi: {
      serviceToken: { getClient },
      serviceAccountProfile: { _getWalletTypeHeader: async () => ({}) },
    },
  });
  return { vault, post, getClient };
}

describe('VaultBase.fetchTokenDetailsByApi', () => {
  it.each([
    ['recovery phrase on one network', 'evm--1', TEST_MNEMONIC],
    ['private key on one network', 'evm--1', TEST_HEX_KEY],
    ['private key on all networks', 'onekeyall--0', TEST_HEX_KEY],
    ['recovery phrase on Aptos', 'aptos--1', TEST_MNEMONIC],
  ])('does not send a %s', async (_, networkId, keywords) => {
    const { vault, post, getClient } = createVault();
    await expect(
      vault.fetchTokenDetailsByApi({ networkId, keywords }),
    ).resolves.toEqual({ data: { data: [] } });
    expect(getClient).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ['a symbol', 'evm--1', 'usdt'],
    [
      'a 32-byte hex token address on its own network',
      'aptos--1',
      TEST_HEX_KEY,
    ],
  ])('sends %s', async (_, networkId, keywords) => {
    const { vault, post } = createVault();
    await vault.fetchTokenDetailsByApi({ networkId, keywords });
    expect(post).toHaveBeenCalledWith(
      '/wallet/v1/account/token/search',
      { networkId, keywords },
      expect.anything(),
    );
  });

  it('sends a lookup by contract address', async () => {
    const { vault, post } = createVault();
    await vault.fetchTokenDetailsByApi({
      networkId: 'evm--1',
      contractList: [TEST_HEX_KEY],
    });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
