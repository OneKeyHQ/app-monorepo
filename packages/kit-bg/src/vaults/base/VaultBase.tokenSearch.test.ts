/* eslint-disable import/first */
jest.mock('../../dbs/local/localDbInstance');

import { VaultBase } from './VaultBase';

/*
yarn jest packages/kit-bg/src/vaults/base/VaultBase.tokenSearch.test.ts
*/

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `0x${'0'.repeat(63)}1`;

describe('VaultBase token search', () => {
  function createVault() {
    const post = jest.fn(async () => ({ data: { data: [] } }));
    const vault = Object.assign(
      Object.create(VaultBase.prototype) as VaultBase,
      {
        networkId: 'evm--1',
        backgroundApi: {
          serviceNetwork: { isCustomNetwork: async () => false },
          serviceToken: { getClient: async () => ({ post }) },
          serviceAccountProfile: { _getWalletTypeHeader: async () => ({}) },
        },
      },
    );
    return { vault, post };
  }

  it.each([WORD_LIST_TEXT, HEX_32])(
    'requests nothing for %s',
    async (keywords) => {
      const { vault, post } = createVault();
      await expect(
        vault.fetchTokenDetails({ networkId: 'evm--1', keywords }),
      ).resolves.toEqual({ data: { data: [] } });
      expect(post).not.toHaveBeenCalled();
    },
  );

  it.each([
    { networkId: 'evm--1', keywords: 'usdt' },
    // A contract that code supplies is not search text.
    { networkId: 'aptos--1', contractList: [HEX_32] },
  ])('requests %j', async (params) => {
    const { vault, post } = createVault();
    await vault.fetchTokenDetails(params);
    expect(post).toHaveBeenCalledWith(
      '/wallet/v1/account/token/search',
      params,
      expect.anything(),
    );
  });
});
