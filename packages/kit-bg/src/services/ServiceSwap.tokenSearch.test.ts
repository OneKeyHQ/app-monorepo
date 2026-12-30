import axios from 'axios';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { ESwapFetchCancelCause } from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchTokenListParams,
  IFetchTokensParams,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import ServiceSwap from './ServiceSwap';

describe('ServiceSwap token search', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  const bnbUsdt: ISwapToken = {
    networkId: 'evm--56',
    contractAddress: '0x55d398326f99059ff775485246999027b3197955',
    decimals: 18,
    symbol: 'USDT',
  };
  const otherNetworkToken: ISwapToken = {
    ...bnbUsdt,
    networkId: 'evm--1',
  };

  const createEmptyTokenClient = () =>
    axios.create({
      adapter: async (config) => ({
        data: { data: [] },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    });

  it.each<{
    name: string;
    foregroundParams: Partial<IFetchTokensParams>;
  }>([
    {
      name: 'keyword search',
      foregroundParams: {
        keywords: 'TOKEN',
        onlySwapTokens: true,
        isTokenListPrefetch: true,
        tokenListPriority: 'background',
      },
    },
    {
      name: 'visible list with silent failures',
      foregroundParams: {
        isTokenListPrefetch: true,
        tokenListPriority: 'foreground',
      },
    },
    {
      name: 'legacy foreground list',
      foregroundParams: {},
    },
  ])(
    'starts $name in the next available slot ahead of a queued wallet sweep',
    async ({ foregroundParams }) => {
      let active = 0;
      let peak = 0;
      const started: { networkId?: string; leakedPriority: boolean }[] = [];
      const releases: (() => void)[] = [];
      const client = axios.create({
        adapter: async (config) => {
          const params = config.params as IFetchTokenListParams;
          started.push({
            networkId: params.networkId,
            leakedPriority: Object.hasOwn(params, 'tokenListPriority'),
          });
          active += 1;
          peak = Math.max(peak, active);
          try {
            await new Promise<void>((resolve) => releases.push(resolve));
            return {
              data: { data: [] },
              status: 200,
              statusText: 'OK',
              headers: {},
              config,
            };
          } finally {
            active -= 1;
          }
        },
      });
      const service = new ServiceSwap({
        backgroundApi: {
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const sweep = Array.from({ length: 35 }, (_, index) =>
        service.fetchSwapTokens({
          networkId: `evm--${index + 1}`,
          currency: 'usd',
          isTokenListPrefetch: true,
          isAllNetworkFetchAccountTokens: true,
          throwOnError: true,
        }),
      );
      const flushPending = async () => {
        for (let index = 0; index < 80; index += 1) await Promise.resolve();
      };
      await flushPending();
      expect(started).toHaveLength(6);
      expect(active).toBe(6);
      const foreground = service.fetchSwapTokens({
        ...foregroundParams,
        networkId: 'evm--999',
        currency: 'usd',
        throwOnError: true,
      });
      await flushPending();
      expect(started).toHaveLength(6);
      releases.shift()?.();
      await flushPending();
      expect(started).toHaveLength(7);
      expect(started[6].networkId).toBe('evm--999');
      expect(active).toBe(6);
      for (let batch = 0; batch < 8; batch += 1) {
        releases.splice(0).forEach((release) => release());
        await flushPending();
      }
      await expect(Promise.all([...sweep, foreground])).resolves.toHaveLength(
        36,
      );
      expect(peak).toBe(6);
      expect(active).toBe(0);
      expect(started.some(({ leakedPriority }) => leakedPriority)).toBe(false);
      expect(service['foregroundTokenListQueue']).toHaveLength(0);
      expect(service['backgroundTokenListQueue']).toHaveLength(0);
    },
  );

  it('cancels only the abandoned aggregate search without exceeding six HTTP calls', async () => {
    let active = 0;
    let peak = 0;
    const startedKeywords: (string | undefined)[] = [];
    const releases: (() => void)[] = [];
    const showToast = jest.fn();
    const client = axios.create({
      adapter: async (config) => {
        const params = config.params as IFetchTokenListParams;
        startedKeywords.push(params.keywords);
        active += 1;
        peak = Math.max(peak, active);
        try {
          await new Promise<void>((resolve, reject) => {
            const abort = () => {
              config.signal?.removeEventListener?.('abort', abort);
              reject(new axios.CanceledError('search aborted'));
            };
            config.signal?.addEventListener?.('abort', abort);
            releases.push(() => {
              config.signal?.removeEventListener?.('abort', abort);
              resolve();
            });
          });
          return {
            data: { data: [bnbUsdt] },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        } finally {
          active -= 1;
        }
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
        serviceApp: { showToast },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const search = (keywords: string) =>
      service.fetchSwapTokens({
        networkId: 'onekeyall--0',
        keywords,
        searchRequestId: `${keywords}-request`,
        onlySwapTokens: true,
        currency: 'usd',
        throwOnError: true,
      });
    const flushPending = async () => {
      for (let index = 0; index < 80; index += 1) await Promise.resolve();
    };
    const abandoned = search('abandoned').catch((error: unknown) => error);
    await flushPending();
    expect(startedKeywords).toEqual(Array(2).fill('abandoned'));
    const retained = search('retained');
    const preload = service.fetchSwapTokens({
      networkId: 'evm--1',
      currency: 'usd',
      isTokenListPrefetch: true,
      throwOnError: true,
    });
    const next = search('next');
    await flushPending();
    expect(active).toBe(6);
    await service.cancelSwapTokenSearch({ requestId: 'abandoned-request' });
    await flushPending();
    expect(
      startedKeywords.filter((value) => value === 'abandoned'),
    ).toHaveLength(2);
    expect(startedKeywords).toContain('retained');
    for (let batch = 0; batch < 5; batch += 1) {
      releases.splice(0).forEach((release) => release());
      await flushPending();
    }
    await expect(abandoned).resolves.toMatchObject({
      cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
    });
    await expect(Promise.all([retained, preload, next])).resolves.toEqual([
      [bnbUsdt],
      [bnbUsdt],
      [bnbUsdt],
    ]);
    expect(
      startedKeywords.filter((value) => value === 'abandoned'),
    ).toHaveLength(2);
    expect(
      startedKeywords.filter((value) => value === 'retained'),
    ).toHaveLength(2);
    expect(startedKeywords.filter((value) => value === 'next')).toHaveLength(2);
    expect(startedKeywords.filter((value) => value === undefined)).toHaveLength(
      1,
    );
    expect(peak).toBe(6);
    expect(active).toBe(0);
    expect(showToast).not.toHaveBeenCalled();
    expect(service['tokenSearchControllers'].size).toBe(0);
  });

  it('registers cancellation before asynchronous request preparation', async () => {
    const client = createEmptyTokenClient();
    const get = jest.spyOn(client, 'get');
    const showToast = jest.fn();
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
        serviceApp: { showToast },
      },
    });
    let finishPreparation: (() => void) | undefined;
    const preparation = new Promise<void>((resolve) => {
      finishPreparation = resolve;
    });
    const getClient = jest
      .spyOn(service, 'getClient')
      .mockImplementation(async () => {
        await preparation;
        return client;
      });
    const canceled = service
      .fetchSwapTokens({
        networkId: 'evm--1',
        keywords: 'old',
        searchRequestId: 'preparing-search',
        currency: 'usd',
        throwOnError: true,
      })
      .catch((error: unknown) => error);
    for (
      let index = 0;
      index < 20 && !getClient.mock.calls.length;
      index += 1
    ) {
      await Promise.resolve();
    }
    expect(getClient).toHaveBeenCalledTimes(1);
    await service.cancelSwapTokenSearch({ requestId: 'preparing-search' });
    finishPreparation?.();
    await expect(canceled).resolves.toMatchObject({
      cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
    });
    expect(get).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(service['tokenSearchControllers'].size).toBe(0);
  });

  it('honors cancellation arriving before fetch without canceling default lists', async () => {
    const client = createEmptyTokenClient();
    const get = jest.spyOn(client, 'get');
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    const getClient = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue(client);
    await service.cancelSwapTokenSearch({ requestId: 'early-search' });
    await expect(
      service.fetchSwapTokens({
        networkId: 'evm--1',
        keywords: 'old',
        searchRequestId: 'early-search',
        currency: 'usd',
        throwOnError: true,
      }),
    ).rejects.toMatchObject({
      cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
    });
    expect(getClient).not.toHaveBeenCalled();
    await expect(
      service.fetchSwapTokens({
        networkId: 'evm--1',
        searchRequestId: 'early-search',
        currency: 'usd',
        isTokenListPrefetch: true,
        throwOnError: true,
      }),
    ).resolves.toEqual([]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(service['tokenSearchControllers'].size).toBe(0);
  });

  it('rejects the whole canceled round after a nonempty response even when the transport ignores abort', async () => {
    let finishRemaining: (() => void) | undefined;
    const remaining = new Promise<void>((resolve) => {
      finishRemaining = resolve;
    });
    const signals: (Pick<AbortSignal, 'aborted'> | undefined)[] = [];
    const client = axios.create({
      adapter: async (config) => {
        signals.push(config.signal);
        const primary = config.url === '/swap/v1/tokens';
        if (!primary) await remaining;
        return {
          data: { data: primary ? [bnbUsdt] : [] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    const get = jest.spyOn(client, 'get');
    const showToast = jest.fn();
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
        serviceApp: { showToast },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const canceled = service
      .fetchSwapTokens({
        networkId: 'evm--1',
        keywords: 'token',
        searchRequestId: 'partial-search',
        onlySwapTokens: true,
        currency: 'usd',
        throwOnError: true,
      })
      .catch((error: unknown) => error);
    for (let index = 0; index < 40; index += 1) await Promise.resolve();
    expect(get).toHaveBeenCalledTimes(2);
    await service.cancelSwapTokenSearch({ requestId: 'partial-search' });
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
    finishRemaining?.();
    await expect(canceled).resolves.toMatchObject({
      cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
    });
    expect(showToast).not.toHaveBeenCalled();
    expect(service['tokenSearchControllers'].size).toBe(0);
  });

  it('bounds early cancellation records by count and age', async () => {
    const client = createEmptyTokenClient();
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      for (let index = 0; index < 257; index += 1) {
        await service.cancelSwapTokenSearch({ requestId: `early-${index}` });
      }
      expect(service['canceledTokenSearchRequests'].size).toBe(256);
      const search = (requestId: string) =>
        service.fetchSwapTokens({
          networkId: 'evm--1',
          keywords: 'token',
          searchRequestId: requestId,
          currency: 'usd',
          throwOnError: true,
        });
      await expect(search('early-0')).resolves.toEqual([]);
      await expect(search('early-256')).rejects.toMatchObject({
        cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
      });
      now.mockReturnValue(1000 + 5 * 60 * 1000);
      await expect(search('early-256')).resolves.toEqual([]);
      expect(service['canceledTokenSearchRequests'].size).toBe(0);
      expect(service['tokenSearchControllers'].size).toBe(0);
    } finally {
      now.mockRestore();
    }
  });

  it('shares six request slots across search rounds and preloads and releases failures', async () => {
    let active = 0;
    let peak = 0;
    let started = 0;
    let preloadStarted = false;
    const releases: (() => void)[] = [];
    const client = axios.create({
      adapter: async (config) => {
        const params = config.params as IFetchTokenListParams;
        started += 1;
        const firstRequest = started === 1;
        if (!params.keywords) preloadStarted = true;
        active += 1;
        peak = Math.max(peak, active);
        try {
          await new Promise<void>((resolve) => releases.push(resolve));
          if (firstRequest) throw new OneKeyLocalError('one chain failed');
        } finally {
          active -= 1;
        }
        return {
          data: { data: [bnbUsdt] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const search = (keywords: string) =>
      service.fetchSwapTokens({
        networkId: 'onekeyall--0',
        keywords,
        onlySwapTokens: true,
        currency: 'usd',
        isTokenListPrefetch: true,
        throwOnError: true,
      });
    const flushPending = async () => {
      for (let index = 0; index < 40; index += 1) await Promise.resolve();
    };
    const first = search('first');
    const second = search('second');
    const third = search('third');
    await flushPending();
    expect(started).toBe(6);
    expect(active).toBe(6);
    const preload = service.fetchSwapTokens({
      networkId: 'evm--1',
      currency: 'usd',
      isTokenListPrefetch: true,
      throwOnError: true,
    });
    await flushPending();
    expect(preloadStarted).toBe(false);
    expect(active).toBe(6);
    for (let batch = 0; batch < 4; batch += 1) {
      releases.splice(0).forEach((release) => release());
      await flushPending();
    }
    await expect(Promise.all([first, second, third, preload])).resolves.toEqual(
      [[bnbUsdt], [bnbUsdt], [bnbUsdt], [bnbUsdt]],
    );
    expect(preloadStarted).toBe(true);
    expect(started).toBe(7);
    expect(peak).toBe(6);
    expect(active).toBe(0);
  });

  it('bounds simultaneous default lists and preloads with one six-request pool', async () => {
    let active = 0;
    let peak = 0;
    let started = 0;
    const releases: (() => void)[] = [];
    const client = axios.create({
      adapter: async (config) => {
        started += 1;
        active += 1;
        peak = Math.max(peak, active);
        try {
          await new Promise<void>((resolve) => releases.push(resolve));
          return {
            data: { data: [] },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        } finally {
          active -= 1;
        }
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const requests = Array.from({ length: 14 }, (_, index) =>
      service.fetchSwapTokens({
        networkId: `evm--${index + 1}`,
        currency: index % 2 ? 'usd' : 'cny',
        isTokenListPrefetch: index % 2 === 0,
        throwOnError: true,
      }),
    );
    const flushPending = async () => {
      for (let index = 0; index < 40; index += 1) await Promise.resolve();
    };
    await flushPending();
    expect(started).toBe(6);
    for (let batch = 0; batch < 3; batch += 1) {
      releases.splice(0).forEach((release) => release());
      await flushPending();
    }
    await expect(Promise.all(requests)).resolves.toHaveLength(14);
    expect(started).toBe(14);
    expect(peak).toBe(6);
    expect(active).toBe(0);
  });

  it('keeps normal chain requests and prefetches independent', async () => {
    const requestedNetworks: (string | undefined)[] = [];
    const client = axios.create({
      adapter: async (config) => {
        requestedNetworks.push(
          (config.params as IFetchTokenListParams).networkId,
        );
        return {
          data: { data: [] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    await Promise.all([
      service.fetchSwapTokens({
        networkId: 'evm--1',
        currency: 'usd',
        throwOnError: true,
      }),
      service.fetchSwapTokens({
        networkId: 'evm--56',
        currency: 'usd',
        isTokenListPrefetch: true,
        throwOnError: true,
      }),
      service.fetchSwapTokens({
        networkId: 'evm--137',
        currency: 'usd',
        throwOnError: true,
      }),
    ]);
    expect(requestedNetworks.toSorted()).toEqual([
      'evm--1',
      'evm--137',
      'evm--56',
    ]);
  });

  it('lets a shared preparing search finish when a newer search starts', async () => {
    const requestedKeywords: (string | undefined)[] = [];
    const client = axios.create({
      adapter: async (config) => {
        const params = config.params as IFetchTokenListParams;
        requestedKeywords.push(params.keywords);
        return {
          data: { data: [] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    let resolveFirst: ((value: typeof client) => void) | undefined;
    const preparation = new Promise<typeof client>((resolve) => {
      resolveFirst = resolve;
    });
    const getClient = jest
      .spyOn(service, 'getClient')
      .mockReturnValueOnce(preparation)
      .mockResolvedValue(client);
    const first = service.fetchSwapTokens({
      networkId: 'evm--1',
      keywords: 'old',
      currency: 'usd',
      throwOnError: true,
    });
    // Allow the first call to enter asynchronous client preparation.
    for (
      let index = 0;
      index < 20 && getClient.mock.calls.length === 0;
      index += 1
    )
      await Promise.resolve();
    expect(getClient).toHaveBeenCalledTimes(1);
    await service.fetchSwapTokens({
      networkId: 'evm--1',
      keywords: 'new',
      currency: 'usd',
      throwOnError: true,
    });
    resolveFirst?.(client);
    await expect(first).resolves.toEqual([]);
    expect(requestedKeywords).toEqual(['new', 'old']);
  });

  it.each(['USDT', bnbUsdt.contractAddress])(
    'merges aggregate token and discovery results without chain requests for %s',
    async (keywords) => {
      const get = jest.fn((endpoint: string) =>
        Promise.resolve({
          data: {
            data:
              endpoint === '/swap/v1/tokens'
                ? [bnbUsdt]
                : [bnbUsdt, otherNetworkToken],
          },
        }),
      );
      const service = new ServiceSwap({
        backgroundApi: {
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);
      await expect(
        service.fetchSwapTokens({
          networkId: 'onekeyall--0',
          keywords,
          onlySwapTokens: true,
          currency: 'usd',
          throwOnError: true,
        }),
      ).resolves.toEqual([bnbUsdt, otherNetworkToken]);
      expect(get).toHaveBeenCalledTimes(2);
      for (const endpoint of ['/swap/v1/tokens', '/swap/v1/swap-tokens']) {
        expect(get).toHaveBeenCalledWith(
          endpoint,
          expect.objectContaining({
            params: expect.objectContaining({
              networkId: 'onekeyall--0',
              keywords,
            }),
          }),
        );
      }
    },
  );

  it.each(['merge', 'partial', 'empty', 'all-failed'])(
    'searches the aggregate network and handles %s responses',
    async (responseCase) => {
      const requested: { endpoint?: string; params: IFetchTokenListParams }[] =
        [];
      const failure = new Error('network search unavailable');
      const showToast = jest.fn();
      const client = axios.create({
        adapter: async (config) => {
          const requestParams = config.params as IFetchTokenListParams;
          requested.push({ endpoint: config.url, params: requestParams });
          if (
            responseCase === 'all-failed' ||
            (responseCase === 'partial' &&
              config.url === '/swap/v1/swap-tokens')
          ) {
            throw failure;
          }
          return {
            data: {
              data:
                responseCase === 'empty'
                  ? []
                  : [
                      config.url === '/swap/v1/swap-tokens'
                        ? otherNetworkToken
                        : bnbUsdt,
                    ],
            },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      });
      const service = new ServiceSwap({
        backgroundApi: {
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceApp: { showToast },
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const request = service.fetchSwapTokens({
        networkId: 'onekeyall--0',
        keywords: 'usdt',
        onlySwapTokens: true,
        accountAddress: 'another-chain-address',
        accountNetworkId: 'btc--0',
        currency: 'usd',
        throwOnError: true,
      });
      if (responseCase === 'all-failed') {
        await expect(request).rejects.toBe(failure);
        expect(showToast).toHaveBeenCalledTimes(1);
      } else {
        let expectedTokens = [bnbUsdt, otherNetworkToken];
        if (responseCase === 'empty') {
          expectedTokens = [];
        } else if (responseCase === 'partial') {
          expectedTokens = [bnbUsdt];
        }
        await expect(request).resolves.toEqual(expectedTokens);
        expect(showToast).not.toHaveBeenCalled();
      }
      expect(
        requested.map(({ endpoint, params: requestParams }) => [
          endpoint,
          requestParams.networkId,
        ]),
      ).toEqual([
        ['/swap/v1/tokens', 'onekeyall--0'],
        ['/swap/v1/swap-tokens', 'onekeyall--0'],
      ]);
      expect(
        requested.every(
          ({ params: requestParams }) =>
            requestParams.accountAddress === undefined &&
            requestParams.accountNetworkId === undefined &&
            requestParams.accountXpub === undefined,
        ),
      ).toBe(true);
    },
  );

  it.each(['/swap/v1/tokens', '/swap/v1/swap-tokens'])(
    'keeps nonempty search results when %s fails',
    async (failedEndpoint) => {
      const primaryToken: ISwapToken = {
        networkId: 'evm--1',
        contractAddress: '0xprimary',
        decimals: 6,
        symbol: 'PRIMARY',
      };
      const showToast = jest.fn();
      const get = jest.fn((endpoint: string) => {
        if (endpoint === failedEndpoint) {
          return Promise.reject(new Error('search endpoint unavailable'));
        }
        return Promise.resolve({ data: { data: [primaryToken] } });
      });
      const service = new ServiceSwap({
        backgroundApi: {
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceApp: { showToast },
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

      await expect(
        service.fetchSwapTokens({
          networkId: 'evm--1',
          keywords: 'primary',
          onlySwapTokens: true,
          currency: 'usd',
          throwOnError: true,
        }),
      ).resolves.toEqual([primaryToken]);
      expect(get).toHaveBeenCalledTimes(2);
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  it.each(['/swap/v1/tokens', '/swap/v1/swap-tokens'])(
    'rejects incomplete empty search results when %s fails',
    async (failedEndpoint) => {
      const error = new Error('search endpoint unavailable');
      const showToast = jest.fn();
      const get = jest.fn((endpoint: string) =>
        endpoint === failedEndpoint
          ? Promise.reject(error)
          : Promise.resolve({ data: { data: [] } }),
      );
      const service = new ServiceSwap({
        backgroundApi: {
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceApp: { showToast },
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

      await expect(
        service.fetchSwapTokens({
          networkId: 'evm--1',
          keywords: 'primary',
          onlySwapTokens: true,
          currency: 'usd',
          throwOnError: true,
        }),
      ).rejects.toBe(error);
      expect(get).toHaveBeenCalledTimes(2);
      expect(showToast).toHaveBeenCalledTimes(1);
    },
  );

  it('accepts empty search results when both endpoints succeed', async () => {
    const showToast = jest.fn();
    const get = jest.fn().mockResolvedValue({ data: { data: [] } });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
        serviceApp: { showToast },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

    await expect(
      service.fetchSwapTokens({
        networkId: 'evm--1',
        keywords: 'missing',
        onlySwapTokens: true,
        currency: 'usd',
        throwOnError: true,
      }),
    ).resolves.toEqual([]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each(['/swap/v1/tokens', '/swap/v1/swap-tokens'])(
    'rejects canceled searches even with nonempty results when %s cancels',
    async (canceledEndpoint) => {
      const token: ISwapToken = {
        networkId: 'evm--1',
        contractAddress: '0xprimary',
        decimals: 6,
        symbol: 'PRIMARY',
      };
      const showToast = jest.fn();
      const get = jest.fn((endpoint: string) =>
        endpoint === canceledEndpoint
          ? Promise.reject(new axios.CanceledError('search canceled'))
          : Promise.resolve({ data: { data: [token] } }),
      );
      const service = new ServiceSwap({
        backgroundApi: {
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceApp: { showToast },
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

      await expect(
        service.fetchSwapTokens({
          networkId: 'evm--1',
          keywords: 'primary',
          onlySwapTokens: true,
          currency: 'usd',
          throwOnError: true,
        }),
      ).rejects.toMatchObject({
        cause: ESwapFetchCancelCause.SWAP_TOKENS_CANCEL,
      });
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  it('rejects token-list failures for strict refresh callers', async () => {
    const error = new Error('token list unavailable');
    const showToast = jest.fn();
    const get = jest.fn().mockRejectedValue(error);
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
        serviceApp: { showToast },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

    await expect(
      service.fetchSwapTokens({
        networkId: 'evm--1',
        currency: 'usd',
        throwOnError: true,
      }),
    ).rejects.toBe(error);
    expect(showToast).toHaveBeenCalledTimes(1);
  });
});

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

describe('ServiceSwap token search with a wallet credential', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  const createSearchService = () => {
    const sentKeywords: (string | undefined)[] = [];
    const client = axios.create({
      adapter: async (config) => {
        sentKeywords.push((config.params as IFetchTokenListParams).keywords);
        return {
          data: { data: [] },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
      },
    });
    const getClient = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue(client);
    return { service, sentKeywords, getClient };
  };

  it.each([
    ['recovery phrase on one network', 'evm--1', TEST_MNEMONIC],
    ['private key on one network', 'evm--1', TEST_HEX_KEY],
    ['private key on all networks', 'onekeyall--0', TEST_HEX_KEY],
    ['private key without a network', undefined, TEST_HEX_KEY],
    ['32-byte hex string on Aptos', 'aptos--1', TEST_HEX_KEY],
    ['Aptos AIP-80 private key', 'aptos--1', `ed25519-priv-${TEST_HEX_KEY}`],
    ['recovery phrase on Aptos', 'aptos--1', TEST_MNEMONIC],
  ])('does not send a %s', async (_, networkId, keywords) => {
    const { service, sentKeywords, getClient } = createSearchService();
    await expect(
      service.fetchSwapTokens({
        networkId,
        keywords,
        currency: 'usd',
        throwOnError: true,
      }),
    ).resolves.toEqual([]);
    expect(getClient).not.toHaveBeenCalled();
    expect(sentKeywords).toEqual([]);
  });

  it('sends an ordinary keyword', async () => {
    const { service, sentKeywords } = createSearchService();
    await service.fetchSwapTokens({
      networkId: 'aptos--1',
      keywords: 'usdt',
      currency: 'usd',
      throwOnError: true,
    });
    expect(sentKeywords).toEqual(['usdt']);
  });
});

describe('ServiceSwap token lookup by contract address', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  // secp256k1 private key 1 again: as text it has the form of a token contract.
  const CONTRACT_0X = TEST_HEX_KEY;
  const CONTRACT_BARE = TEST_HEX_KEY.slice(2);
  const APTOS = { networkId: 'aptos--1' };
  const NEAR = { networkId: 'near--0' };
  const NETWORKS = [
    { networkId: 'evm--1' },
    APTOS,
    NEAR,
    { networkId: 'sol--101' },
  ];

  const createLookupService = (
    failingNetworkIds: string[] = [],
    tokenFields: Partial<ISwapToken> = {
      symbol: 'TKN',
      decimals: 6,
      price: '1',
    },
    backgroundServices: Record<string, unknown> = {},
  ) => {
    const requests: { url?: string; params: Record<string, unknown> }[] = [];
    const client = axios.create({
      adapter: async (config) => {
        const params = config.params as Record<string, unknown>;
        requests.push({ url: config.url, params });
        if (failingNetworkIds.includes(params.networkId as string)) {
          throw new OneKeyLocalError(
            `request failed: ${JSON.stringify(params)}`,
          );
        }
        return {
          data: {
            data: [
              {
                networkId: params.networkId,
                contractAddress: params.contractAddress,
                ...tokenFields,
              },
            ],
          },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        };
      },
    });
    const service = new ServiceSwap({
      backgroundApi: {
        serviceAccountProfile: {
          _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
        },
        ...backgroundServices,
      },
    });
    const getClient = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue(client);
    return { service, requests, getClient };
  };

  it('sends one request, to the token detail endpoint, for the network asked', async () => {
    const { service, requests } = createLookupService();
    const tokens = await service.fetchSwapTokensByHex64Contract({
      contractAddress: CONTRACT_0X,
      network: APTOS,
      currency: 'usd',
    });
    expect(requests).toEqual([
      {
        url: '/swap/v1/token/detail',
        params: expect.objectContaining({
          networkId: 'aptos--1',
          contractAddress: CONTRACT_0X,
        }),
      },
    ]);
    expect(requests[0].params).not.toHaveProperty('keywords');
    expect(tokens).toEqual([
      expect.objectContaining({
        networkId: 'aptos--1',
        contractAddress: CONTRACT_0X,
        currency: 'usd',
      }),
    ]);
  });

  it('asks NEAR for the form without a prefix', async () => {
    const { service, requests } = createLookupService();
    await service.fetchSwapTokensByHex64Contract({
      contractAddress: CONTRACT_BARE,
      network: NEAR,
      currency: 'usd',
    });
    expect(requests.map(({ params }) => params.networkId)).toEqual(['near--0']);
  });

  it('sends the contract in lower case', async () => {
    const { service, requests } = createLookupService();
    await service.fetchSwapTokensByHex64Contract({
      contractAddress: ` 0x${'AB'.repeat(32)} `,
      network: APTOS,
      currency: 'usd',
    });
    expect(requests.map(({ params }) => params.contractAddress)).toEqual([
      `0x${'ab'.repeat(32)}`,
    ]);
  });

  it.each([
    ['recovery phrase', TEST_MNEMONIC],
    ['AIP-80 private key', `ed25519-priv-${TEST_HEX_KEY}`],
    ['WIF private key', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['128 hex private key', `${'0'.repeat(127)}1`],
    ['key after a label', `PRIVATE_KEY=${TEST_HEX_KEY}`],
    ['key in quotes', `"${TEST_HEX_KEY}"`],
    ['key next to other text', `${TEST_HEX_KEY} usdt`],
    ['ordinary keyword', 'usdt'],
  ])('sends nothing for a %s', async (_, contractAddress) => {
    const { service, requests, getClient } = createLookupService();
    for (const network of NETWORKS) {
      await expect(
        service.fetchSwapTokensByHex64Contract({
          contractAddress,
          network,
          currency: 'usd',
        }),
      ).resolves.toEqual([]);
    }
    expect(getClient).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it.each([
    {
      form: 'the 0x form',
      contractAddress: CONTRACT_0X,
      networkIds: ['evm--1', 'near--0', 'sol--101'],
    },
    {
      form: 'the form without a prefix',
      contractAddress: CONTRACT_BARE,
      networkIds: ['evm--1', 'aptos--1', 'sol--101'],
    },
  ])(
    'sends nothing where $form is no contract',
    async ({ contractAddress, networkIds }) => {
      const { service, requests } = createLookupService();
      for (const networkId of networkIds) {
        await expect(
          service.fetchSwapTokensByHex64Contract({
            contractAddress,
            network: { networkId },
            currency: 'usd',
          }),
        ).resolves.toEqual([]);
      }
      expect(requests).toEqual([]);
    },
  );

  it('finds no token in an answer that carries a balance alone', async () => {
    // What the service returns to an account for a contract it does not know.
    const { service, requests } = createLookupService([], {
      balanceParsed: '0',
      fiatValue: '0',
      isNative: false,
    });
    await expect(
      service.fetchSwapTokensByHex64Contract({
        contractAddress: CONTRACT_0X,
        network: APTOS,
        currency: 'usd',
      }),
    ).resolves.toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it('finds no token in an answer for another network', async () => {
    const { service, requests } = createLookupService([], {
      networkId: 'evm--1',
      symbol: 'TKN',
      decimals: 6,
      price: '1',
    });
    await expect(
      service.fetchSwapTokensByHex64Contract({
        contractAddress: CONTRACT_0X,
        network: APTOS,
        currency: 'usd',
      }),
    ).resolves.toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it('keeps a token the service names by another id on that network', async () => {
    // As for the fungible asset address of a native coin.
    const { service } = createLookupService([], {
      contractAddress: '0x1::aptos_coin::AptosCoin',
      isNative: true,
      symbol: 'APT',
      decimals: 8,
      price: '1',
    });
    const tokens = await service.fetchSwapTokensByHex64Contract({
      contractAddress: CONTRACT_0X,
      network: APTOS,
      currency: 'usd',
    });
    expect(tokens.map((token) => [token.networkId, token.symbol])).toEqual([
      ['aptos--1', 'APT'],
    ]);
  });

  it('answers for one network after the lookup on another failed', async () => {
    const { service } = createLookupService(['starknet--mainnet']);
    await expect(
      service.fetchSwapTokensByHex64Contract({
        contractAddress: CONTRACT_0X,
        network: { networkId: 'starknet--mainnet' },
        currency: 'usd',
      }),
    ).rejects.toThrow('Token lookup by contract address failed');
    const tokens = await service.fetchSwapTokensByHex64Contract({
      contractAddress: CONTRACT_0X,
      network: APTOS,
      currency: 'usd',
    });
    expect(tokens.map((token) => token.networkId)).toEqual(['aptos--1']);
  });

  it('fails without the text, and logs nothing, when the lookup fails', async () => {
    const { service } = createLookupService(['aptos--1']);
    const logs = (['log', 'info', 'warn', 'error'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    try {
      const error = await service
        .fetchSwapTokensByHex64Contract({
          contractAddress: CONTRACT_0X,
          network: APTOS,
          currency: 'usd',
        })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain(CONTRACT_BARE);
      for (const log of logs) {
        expect(JSON.stringify(log.mock.calls)).not.toContain(CONTRACT_BARE);
      }
    } finally {
      logs.forEach((log) => log.mockRestore());
    }
  });

  describe('an answer whose amounts the Wallet service completes', () => {
    const ACCOUNT_ADDRESS = `0x${'cd'.repeat(32)}`;
    const ACCOUNT_ID = 'account-id';
    const ACCOUNT_NETWORK = {
      networkId: 'aptos--1',
      accountAddress: ACCOUNT_ADDRESS,
      accountId: ACCOUNT_ID,
    };

    // A scaled balance: for a token the request starts from, the Wallet
    // service is asked for its raw balance and multiplier.
    const createScaledAnswerService = () => {
      const fetchTokenInfoOnly = jest.fn().mockResolvedValue(undefined);
      const fetchTokensDetails = jest.fn().mockResolvedValue([
        {
          info: {
            networkId: 'aptos--1',
            address: CONTRACT_0X,
            decimals: 6,
          },
          balanceParsed: '5',
          balanceMultiplier: '2',
        },
      ]);
      const lookup = createLookupService(
        [],
        {
          symbol: 'TKN',
          decimals: 6,
          price: '1',
          balanceParsed: '10',
          balanceMultiplier: '2',
        },
        {
          serviceToken: { fetchTokenInfoOnly, fetchTokensDetails },
          serviceAccount: {
            getAccountAddressForApi: jest
              .fn()
              .mockResolvedValue(ACCOUNT_ADDRESS),
            getAccountXpub: jest.fn().mockResolvedValue(undefined),
          },
          serviceSetting: {
            getEffectiveInscriptionProtection: jest
              .fn()
              .mockResolvedValue(false),
          },
        },
      );
      return { ...lookup, fetchTokenInfoOnly, fetchTokensDetails };
    };

    beforeEach(() => {
      jest.spyOn(travelModeManager, 'isActive').mockResolvedValue(false);
    });

    afterEach(() => jest.restoreAllMocks());

    it('asks the Swap service alone for a pasted contract', async () => {
      const { service, requests, fetchTokenInfoOnly, fetchTokensDetails } =
        createScaledAnswerService();
      const tokens = await service.fetchSwapTokensByHex64Contract({
        contractAddress: CONTRACT_0X,
        network: ACCOUNT_NETWORK,
        currency: 'usd',
      });
      expect(requests.map(({ url }) => url)).toEqual(['/swap/v1/token/detail']);
      expect(fetchTokensDetails).not.toHaveBeenCalled();
      expect(fetchTokenInfoOnly).not.toHaveBeenCalled();
      // The token is still found. Its balance is left out: only the Wallet
      // service has the raw one.
      expect(tokens).toEqual([
        expect.objectContaining({
          networkId: 'aptos--1',
          contractAddress: CONTRACT_0X,
          symbol: 'TKN',
          balanceMultiplier: '2',
        }),
      ]);
      expect(tokens[0].balanceParsed).toBeUndefined();
    });

    it('asks the Wallet service for no amount metadata either', async () => {
      const { service, fetchTokenInfoOnly, fetchTokensDetails } =
        createScaledAnswerService();
      await service.fetchSwapTokenDetails({
        networkId: 'aptos--1',
        contractAddress: CONTRACT_0X,
        currency: 'usd',
        requireFreshBalanceMultiplier: true,
        skipWalletEnrichment: true,
        throwOnError: true,
      });
      expect(fetchTokensDetails).not.toHaveBeenCalled();
      expect(fetchTokenInfoOnly).not.toHaveBeenCalled();
    });

    it('still asks the Wallet service about a token the request starts from', async () => {
      const { service, fetchTokensDetails } = createScaledAnswerService();
      const tokens = await service.fetchSwapTokenDetails({
        ...ACCOUNT_NETWORK,
        accountNetworkId: ACCOUNT_NETWORK.networkId,
        contractAddress: CONTRACT_0X,
        currency: 'usd',
        throwOnError: true,
      });
      expect(fetchTokensDetails).toHaveBeenCalledWith({
        accountId: ACCOUNT_ID,
        networkId: 'aptos--1',
        contractList: [CONTRACT_0X],
        expectedAccountAddress: ACCOUNT_ADDRESS,
        withFrozenBalance: true,
        withCheckInscription: false,
      });
      expect(tokens?.[0].balanceParsed).toBe('5');
    });
  });

  describe('the account of the row', () => {
    const ACCOUNT_ADDRESS = `0x${'cd'.repeat(32)}`;
    const ACCOUNT_NETWORK = {
      networkId: 'aptos--1',
      accountAddress: ACCOUNT_ADDRESS,
      accountId: 'account-id',
    };

    const lookUpWithAccount = async () => {
      const { service, requests } = createLookupService([], undefined, {
        serviceAccount: {
          getAccountAddressForApi: jest.fn().mockResolvedValue(ACCOUNT_ADDRESS),
          getAccountXpub: jest.fn().mockResolvedValue('xpub-of-the-account'),
        },
        serviceSetting: {
          getEffectiveInscriptionProtection: jest.fn().mockResolvedValue(true),
        },
      });
      await service.fetchSwapTokensByHex64Contract({
        contractAddress: CONTRACT_0X,
        network: ACCOUNT_NETWORK,
        currency: 'usd',
      });
      return requests;
    };

    afterEach(() => jest.restoreAllMocks());

    it('goes with the request outside Travel Mode', async () => {
      jest.spyOn(travelModeManager, 'isActive').mockResolvedValue(false);
      const requests = await lookUpWithAccount();
      expect(requests).toHaveLength(1);
      expect(requests[0].params).toEqual(
        expect.objectContaining({
          networkId: 'aptos--1',
          contractAddress: CONTRACT_0X,
          accountAddress: ACCOUNT_ADDRESS,
          xpub: 'xpub-of-the-account',
          withCheckInscription: true,
        }),
      );
    });

    it('stays out of the request in Travel Mode', async () => {
      jest.spyOn(travelModeManager, 'isActive').mockResolvedValue(true);
      const requests = await lookUpWithAccount();
      expect(requests).toHaveLength(1);
      expect(requests[0].params).toEqual(
        expect.objectContaining({
          networkId: 'aptos--1',
          contractAddress: CONTRACT_0X,
        }),
      );
      expect(requests[0].params.accountAddress).toBeUndefined();
      expect(requests[0].params).not.toHaveProperty('xpub');
      expect(requests[0].params).not.toHaveProperty('withCheckInscription');
      expect(JSON.stringify(requests)).not.toContain(ACCOUNT_ADDRESS);
    });
  });
});
