import ServiceToken from './ServiceToken';

type IMockTokenInfo = {
  info: {
    networkId?: string;
    address: string;
    uniqueKey?: string;
    symbol?: string;
  };
};

type IMockVault = {
  fetchTokenDetails: (params: {
    accountId?: string;
    networkId: string;
    keywords?: string;
  }) => Promise<{
    data: {
      data: IMockTokenInfo[];
    };
  }>;
};

const mockGetChainOnlyVault = jest.fn<
  Promise<IMockVault>,
  [{ networkId: string }]
>();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  checkDevOnlyPassword: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    MemoryPressureWarning: 'MemoryPressureWarning',
  },
  appEventBus: {
    on: jest.fn(),
  },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getChainOnlyVault: (...args: [{ networkId: string }]) =>
      mockGetChainOnlyVault(...args),
  },
}));

function buildService({
  availableNetworkIds,
  searchResults,
}: {
  availableNetworkIds: string[];
  searchResults: IMockTokenInfo[];
}) {
  mockGetChainOnlyVault.mockImplementation(async () => ({
    fetchTokenDetails: async () => ({
      data: {
        data: searchResults,
      },
    }),
  }));
  const backgroundApi = {
    serviceNetwork: {
      getAllNetworks: jest.fn().mockResolvedValue({
        networks: availableNetworkIds.map((id) => ({ id })),
      }),
    },
  };
  return new ServiceToken({ backgroundApi });
}

describe('ServiceToken.searchTokens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('drops tokens on networks missing from the available network catalog (OK-60860)', async () => {
    const service = buildService({
      availableNetworkIds: ['btc--0', 'evm--1'],
      searchResults: [
        {
          info: { networkId: 'btc--0', address: '', uniqueKey: 'native' },
        },
        {
          // Delisted network (backend still indexes it) must not surface.
          info: { networkId: 'evm--223', address: '0xb2btc' },
        },
        {
          info: { networkId: 'evm--1', address: '0xwbtc' },
        },
      ],
    });

    const result = await service.searchTokens({
      accountId: '',
      networkId: 'onekeyall--0',
      keywords: 'BTC',
    });

    expect(result.map((token) => token.networkId)).toEqual([
      'btc--0',
      'evm--1',
    ]);
  });

  it('fails open when the network catalog lookup rejects', async () => {
    const service = buildService({
      availableNetworkIds: [],
      searchResults: [
        {
          info: { networkId: 'evm--1', address: '0xwbtc' },
        },
      ],
    });
    (
      service.backgroundApi as unknown as {
        serviceNetwork: { getAllNetworks: jest.Mock };
      }
    ).serviceNetwork.getAllNetworks.mockRejectedValue(
      new Error('catalog unavailable'),
    );

    const result = await service.searchTokens({
      accountId: '',
      networkId: 'onekeyall--0',
      keywords: 'BTC',
    });

    expect(result).toHaveLength(1);
    expect(result[0].networkId).toBe('evm--1');
  });

  it('keeps tokens without their own networkId (single-network scoped response)', async () => {
    const service = buildService({
      availableNetworkIds: ['evm--1'],
      searchResults: [
        {
          info: { address: '0xusdc' },
        },
      ],
    });

    const result = await service.searchTokens({
      accountId: '',
      networkId: 'evm--1',
      keywords: 'USDC',
    });

    expect(result).toHaveLength(1);
    expect(result[0].address).toBe('0xusdc');
  });
});

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

describe('ServiceToken.searchTokens with a wallet credential', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ['recovery phrase', 'evm--1', TEST_MNEMONIC],
    ['private key on one network', 'evm--1', TEST_HEX_KEY],
    ['private key on all networks', 'onekeyall--0', TEST_HEX_KEY],
    ['recovery phrase on Aptos', 'aptos--1', TEST_MNEMONIC],
  ])('does not query a %s', async (_, networkId, keywords) => {
    const service = buildService({
      availableNetworkIds: ['evm--1', 'aptos--1'],
      searchResults: [{ info: { networkId: 'evm--1', address: '0xtoken' } }],
    });
    await expect(
      service.searchTokens({ accountId: '', networkId, keywords }),
    ).resolves.toEqual([]);
    expect(mockGetChainOnlyVault).not.toHaveBeenCalled();
  });

  // The token selector strips a network name from the query: 11 of the 12
  // words would go out, scoped to the network the twelfth one names.
  it('does not query a recovery phrase rewritten by the caller', async () => {
    const service = buildService({
      availableNetworkIds: ['evm--8453'],
      searchResults: [{ info: { networkId: 'evm--8453', address: '0xtoken' } }],
    });
    const typedKeywords =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon base abuse';
    await expect(
      service.searchTokens({
        accountId: '',
        networkId: 'evm--8453',
        keywords: typedKeywords.replace(' base', ''),
        typedKeywords,
      }),
    ).resolves.toEqual([]);
    expect(mockGetChainOnlyVault).not.toHaveBeenCalled();
  });

  it('queries rewritten ordinary text without sending the typed text', async () => {
    const fetchTokenDetails = jest.fn(async () => ({ data: { data: [] } }));
    const service = buildService({
      availableNetworkIds: ['evm--8453'],
      searchResults: [],
    });
    mockGetChainOnlyVault.mockResolvedValue({ fetchTokenDetails });
    await service.searchTokens({
      accountId: '',
      networkId: 'evm--8453',
      keywords: 'usdt',
      typedKeywords: 'usdt base',
    });
    expect(fetchTokenDetails).toHaveBeenCalledTimes(1);
    expect(fetchTokenDetails).toHaveBeenCalledWith(
      expect.not.objectContaining({ typedKeywords: expect.anything() }),
    );
  });

  it('queries a 32-byte hex token address on its own network', async () => {
    const service = buildService({
      availableNetworkIds: ['aptos--1'],
      searchResults: [
        { info: { networkId: 'aptos--1', address: TEST_HEX_KEY } },
      ],
    });
    const result = await service.searchTokens({
      accountId: '',
      networkId: 'aptos--1',
      keywords: TEST_HEX_KEY,
    });
    expect(result.map((token) => token.address)).toEqual([TEST_HEX_KEY]);
  });
});
