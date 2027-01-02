/* eslint-disable import/first */
jest.mock('../../dbs/local/localDbInstance');

import { VaultBase } from './VaultBase';

/*
yarn jest packages/kit-bg/src/vaults/base/VaultBase.tokenSearch.test.ts
*/

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `0x${'0'.repeat(63)}1`;
// 64 bytes, like a transaction signature.
const BASE58_64_BYTES = '4'.repeat(87);

describe('VaultBase token search', () => {
  function createVault(networkId = 'evm--1') {
    const post = jest.fn(async () => ({ data: { data: [] } }));
    const vault = Object.assign(
      Object.create(VaultBase.prototype) as VaultBase,
      {
        networkId,
        backgroundApi: {
          serviceNetwork: { isCustomNetwork: async () => false },
          serviceToken: { getClient: async () => ({ post }) },
          serviceAccountProfile: { _getWalletTypeHeader: async () => ({}) },
        },
      },
    );
    return { vault, post };
  }

  it.each([
    ['evm--1', WORD_LIST_TEXT],
    ['evm--1', HEX_32],
    ['evm--1', HEX_32.slice(2)],
    ['evm--1', BASE58_64_BYTES],
    ['onekeyall--0', HEX_32],
    ['onekeyall--0', HEX_32.slice(2)],
  ])('requests nothing on %s for %s', async (networkId, keywords) => {
    const { vault, post } = createVault(networkId);
    await expect(
      vault.fetchTokenDetails({ networkId, keywords }),
    ).resolves.toEqual({ data: { data: [] } });
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    { networkId: 'evm--1', keywords: 'usdt' },
    {
      networkId: 'evm--1',
      keywords: '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
    },
    { networkId: 'aptos--1', keywords: HEX_32 },
    { networkId: 'near--0', keywords: HEX_32.slice(2) },
    { networkId: 'ada--0', keywords: `00${'ab'.repeat(32)}` },
    // A contract that code supplies is not search text.
    { networkId: 'evm--1', contractList: [HEX_32] },
  ])('requests %j', async (params) => {
    const { vault, post } = createVault(params.networkId);
    await vault.fetchTokenDetails(params);
    expect(post).toHaveBeenCalledWith(
      '/wallet/v1/account/token/search',
      params,
      expect.anything(),
    );
  });
});
