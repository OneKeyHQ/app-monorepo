/* eslint-disable import/first */

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

const mockFetchTokenDetails = jest.fn(async (_params: unknown) => ({
  data: { data: [{ info: { symbol: 'TOKEN' } }] },
}));
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getChainOnlyVault: async () => ({
      fetchTokenDetails: (params: unknown) => mockFetchTokenDetails(params),
    }),
  },
}));

import ServiceCustomToken from './ServiceCustomToken';

const rawData = { tokens: {}, hiddenMap: {}, customMap: {} };
const pairs = [
  { accountId: 'account-evm', networkId: 'evm--1' },
  { accountId: 'account-sol', networkId: 'sol--101' },
];

function createService() {
  const customTokens = {
    getRawData: jest.fn().mockResolvedValue(rawData),
    getCustomTokens: jest.fn(async ({ accountId }: { accountId: string }) => [
      { address: `custom-${accountId}`, accountId },
    ]),
    getHiddenTokens: jest.fn(async ({ accountId }: { accountId: string }) => [
      { address: `hidden-${accountId}`, accountId },
    ]),
  };
  const buildAllNetworkAccountsForApiParam = jest.fn().mockResolvedValue({
    allNetworkAccounts: [],
  });
  const service = new ServiceCustomToken({
    backgroundApi: {
      simpleDb: { customTokens },
      serviceAllNetwork: { buildAllNetworkAccountsForApiParam },
    },
  } as unknown as ConstructorParameters<typeof ServiceCustomToken>[0]);
  return { customTokens, buildAllNetworkAccountsForApiParam, service };
}

describe('ServiceCustomToken batch getters', () => {
  it('reads the stored tokens once and answers every pair in order', async () => {
    const { customTokens, service } = createService();

    await expect(service.getCustomTokensBatch({ pairs })).resolves.toEqual([
      { address: 'custom-account-evm', accountId: 'account-evm' },
      { address: 'custom-account-sol', accountId: 'account-sol' },
    ]);
    await expect(service.getHiddenTokensBatch({ pairs })).resolves.toEqual([
      { address: 'hidden-account-evm', accountId: 'account-evm' },
      { address: 'hidden-account-sol', accountId: 'account-sol' },
    ]);

    // Once per batch, shared by every pair instead of re-read per pair.
    expect(customTokens.getRawData).toHaveBeenCalledTimes(2);
    expect(customTokens.getCustomTokens).toHaveBeenCalledTimes(2);
    expect(customTokens.getCustomTokens).toHaveBeenCalledWith({
      ...pairs[0],
      customTokensRawData: rawData,
    });
    expect(customTokens.getHiddenTokens).toHaveBeenCalledWith({
      ...pairs[1],
      customTokensRawData: rawData,
    });
  });
});

describe('ServiceCustomToken contract search', () => {
  // Public test vectors: a BIP39 reference phrase and private key 1.
  const HEX_32 = `0x${'0'.repeat(63)}1`;

  beforeEach(() => mockFetchTokenDetails.mockClear());

  const search = (networkId: string, contractAddress: string) =>
    createService().service.searchTokenByContractAddress({
      walletId: 'hd-1',
      networkId,
      contractAddress,
      isNative: false,
    });

  it.each([
    ['evm--1', `${'abandon '.repeat(11)}about`],
    ['evm--1', HEX_32],
    ['evm--1', HEX_32.slice(2)],
    ['sol--101', '4'.repeat(87)],
  ])('requests nothing on %s for %s', async (networkId, contractAddress) => {
    await expect(search(networkId, contractAddress)).resolves.toEqual([]);
    expect(mockFetchTokenDetails).not.toHaveBeenCalled();
  });

  it.each([
    ['evm--1', '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'],
    ['evm--1', '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000'],
    ['sol--101', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
    ['aptos--1', HEX_32],
    ['near--0', HEX_32.slice(2)],
    ['ada--0', `00${'ab'.repeat(32)}`],
    ['sui--mainnet', `${HEX_32}::usdc::USDC`],
  ])('finds the token on %s by %s', async (networkId, contractAddress) => {
    await expect(search(networkId, contractAddress)).resolves.toHaveLength(1);
    expect(mockFetchTokenDetails).toHaveBeenCalledWith({
      walletId: 'hd-1',
      networkId,
      contractList: [contractAddress],
    });
  });

  describe('searchTokenByKeywords', () => {
    const searchByKeywords = (networkId: string, keywords: string) => {
      const ctx = createService();
      return {
        ctx,
        result: ctx.service.searchTokenByKeywords({
          walletId: 'hd-1',
          accountId: 'hd-1--0',
          networkId,
          keywords,
        }),
      };
    };

    it.each([
      ['onekeyall--0', HEX_32],
      ['onekeyall--0', HEX_32.slice(2)],
      ['onekeyall--0', `${'abandon '.repeat(11)}about`],
      ['evm--1', HEX_32],
      ['evm--1', HEX_32.slice(2)],
      ['sol--101', '4'.repeat(87)],
    ])('requests nothing on %s for keyword %s', async (networkId, keywords) => {
      const { ctx, result } = searchByKeywords(networkId, keywords);
      await expect(result).resolves.toEqual([]);
      expect(ctx.buildAllNetworkAccountsForApiParam).not.toHaveBeenCalled();
      expect(mockFetchTokenDetails).not.toHaveBeenCalled();
    });

    it.each([
      ['onekeyall--0', 'usdc'],
      ['onekeyall--0', '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000'],
      ['aptos--1', HEX_32],
      ['near--0', HEX_32.slice(2)],
      ['ada--0', `00${'ab'.repeat(32)}`],
    ])('searches on %s for keyword %s', async (networkId, keywords) => {
      const { result } = searchByKeywords(networkId, keywords);
      await expect(result).resolves.toHaveLength(1);
      expect(mockFetchTokenDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          walletId: 'hd-1',
          networkId,
          keywords,
        }),
      );
    });
  });
});
