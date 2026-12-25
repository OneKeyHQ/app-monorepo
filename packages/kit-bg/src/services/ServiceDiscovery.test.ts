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

jest.mock('react-native-webview-cleaner', () => ({
  __esModule: true,
  default: {
    clearAll: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/imageUtils', () => ({
  __esModule: true,
  default: { getBase64ImageFromUrl: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  prefixOf: jest.fn((namespace: string) => `${namespace}:`),
  swrCacheNamespaces: {
    discoveryHomeBookmarks: 'disHomeBookmarks',
  },
  swrCacheUtils: {
    removeByPrefix: jest.fn(),
    flushNow: jest.fn(),
  },
}));

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import imageUtils from '@onekeyhq/shared/src/utils/imageUtils';
import { swrCacheUtils } from '@onekeyhq/shared/src/utils/swrCacheUtils';

import ServiceDiscovery from './ServiceDiscovery';

describe('ServiceDiscovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports more history only when there are entries past the loaded page', async () => {
    const entries = Array.from({ length: 50 }, (_, index) => ({
      id: `history-${index}`,
      url: `https://example.com/${index}`,
      title: `Entry ${index}`,
      logo: 'data:image/png;base64,abc',
      createdAt: index,
    }));
    const service = {
      backgroundApi: {
        simpleDb: {
          browserHistory: {
            getPage: jest.fn(
              ({ limit, offset = 0 }: { limit: number; offset?: number }) =>
                Promise.resolve({
                  data: entries.slice(offset, offset + limit),
                  total: entries.length,
                }),
            ),
          },
        },
      },
    } as unknown as ServiceDiscovery;

    await expect(
      ServiceDiscovery.prototype.fetchHistoryData.call(service, 1),
    ).resolves.toEqual({ data: entries.slice(0, 25), hasMore: true });
    await expect(
      ServiceDiscovery.prototype.fetchHistoryData.call(service, 2),
    ).resolves.toEqual({ data: entries, hasMore: false });
  });

  it('uses browserHistory.search instead of getRawData when keyword is given and preserves Fuse highlights', async () => {
    const candidates = [
      {
        id: 'history-1',
        url: 'https://app.uniswap.org',
        title: 'Uniswap Interface',
        logo: 'https://app.uniswap.org/favicon.ico',
        createdAt: 200,
      },
    ];
    const search = jest.fn().mockResolvedValue(candidates);
    const getRawData = jest.fn();
    const service = {
      backgroundApi: {
        simpleDb: {
          browserHistory: {
            search,
            getRawData,
          },
        },
      },
    } as unknown as ServiceDiscovery;

    const result = await ServiceDiscovery.prototype.getHistoryData.call(
      service,
      {
        keyword: 'uniswap',
        sliceCount: 200,
        generateIcon: false,
      },
    );

    expect(search).toHaveBeenCalledWith({ keyword: 'uniswap', limit: 200 });
    expect(getRawData).not.toHaveBeenCalled();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('history-1');
    expect(result[0].titleMatch?.key).toBe('title');
    expect(result[0].urlMatch?.key).toBe('url');
  });

  it('uses getPage instead of getRawData in getHistoryData when no keyword is given', async () => {
    const entries = [
      {
        id: 'history-1',
        url: 'https://example.com/1',
        title: 'Entry 1',
        logo: 'https://example.com/1.png',
        createdAt: 100,
      },
    ];
    const getPage = jest.fn().mockResolvedValue({ data: entries, total: 50 });
    const getRawData = jest.fn();
    const service = {
      backgroundApi: {
        simpleDb: {
          browserHistory: {
            getPage,
            getRawData,
          },
        },
      },
    } as unknown as ServiceDiscovery;

    const result = await ServiceDiscovery.prototype.getHistoryData.call(
      service,
      {
        sliceCount: 6,
        generateIcon: false,
      },
    );

    expect(result).toEqual(entries);
    expect(getPage).toHaveBeenCalledWith({ limit: 6, offset: 0 });
    expect(getRawData).not.toHaveBeenCalled();
  });

  it('drops stored bookmark logos when icons are disabled', async () => {
    const buildWebsiteIconUrl = jest.fn();
    const service = {
      backgroundApi: {
        simpleDb: {
          browserBookmarks: {
            getRawData: jest.fn().mockResolvedValue({
              data: [
                {
                  title: 'OneKey',
                  url: 'https://onekey.so',
                  logo: 'data:image/png;base64,abc',
                  sortIndex: 0,
                },
              ],
            }),
          },
        },
      },
      buildWebsiteIconUrl,
    } as unknown as ServiceDiscovery;

    const result = await ServiceDiscovery.prototype.getBookmarkData.call(
      service,
      {
        generateIcon: false,
      },
    );

    expect(result).toEqual([
      {
        title: 'OneKey',
        url: 'https://onekey.so',
        logo: undefined,
        sortIndex: 0,
      },
    ]);
    expect(buildWebsiteIconUrl).not.toHaveBeenCalled();
  });

  it('announces a bookmark write without touching the store', async () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const addAndUpdateSyncItems = jest.fn(
      async ({ fn }: { fn: () => Promise<void> }) => {
        await fn();
      },
    );
    const saveBookmarks = jest.fn().mockResolvedValue(undefined);
    const addChangeHistory = jest.fn().mockResolvedValue(undefined);
    const service = Object.assign(Object.create(ServiceDiscovery.prototype), {
      backgroundApi: {
        localDb: {
          addAndUpdateSyncItems,
        },
        servicePrimeCloudSync: {
          syncManagers: {},
        },
        simpleDb: {
          browserBookmarks: {
            getRawData: jest.fn().mockResolvedValue({ data: [] }),
            saveBookmarks,
          },
          changeHistory: {
            addChangeHistory,
          },
        },
      },
    }) as ServiceDiscovery;

    await ServiceDiscovery.prototype.setBrowserBookmarks.call(service, {
      bookmarks: [
        {
          title: 'OneKey',
          url: 'https://onekey.so',
          logo: undefined,
          sortIndex: undefined,
        },
      ],
      skipSaveLocalSyncItem: true,
      skipEventEmit: true,
    });

    expect(saveBookmarks).toHaveBeenCalledTimes(1);
    expect(addAndUpdateSyncItems).toHaveBeenCalledWith(
      expect.objectContaining({ items: [] }),
    );
    // The namespace is dropped by the UI runtime on this event; bg owns none
    // of these entries and no longer touches the store.
    expect(swrCacheUtils.removeByPrefix).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.InvalidateDiscoveryHomeBookmarksPrefetch,
      undefined,
    );
    expect(emitSpy).not.toHaveBeenCalledWith(
      EAppEventBusNames.RefreshBookmarkList,
      undefined,
    );
  });

  it('announces a discovery data wipe without touching the store', async () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const clearRawData = jest.fn().mockResolvedValue(undefined);
    const service = Object.assign(Object.create(ServiceDiscovery.prototype), {
      backgroundApi: {
        simpleDb: {
          browserTabs: {
            clearRawData,
          },
          browserBookmarks: {
            clearRawData,
          },
          browserHistory: {
            clearRawData,
          },
          dappConnection: {
            clearRawData,
          },
          browserRiskWhiteList: {
            clearRawData,
          },
        },
      },
      _isUrlExistInRiskWhiteList: {
        clear: jest.fn(),
      },
    }) as ServiceDiscovery;

    await ServiceDiscovery.prototype.clearDiscoveryPageData.call(service);

    expect(clearRawData).toHaveBeenCalledTimes(5);
    expect(swrCacheUtils.removeByPrefix).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.RefreshBookmarkList,
      undefined,
    );
  });

  describe('checkUrlSecurity', () => {
    function createService() {
      const get = jest.fn().mockResolvedValue({ data: { data: {} } });
      const service = new ServiceDiscovery({
        backgroundApi: {
          simpleDb: {
            browserRiskWhiteList: {
              getRawData: jest.fn().mockResolvedValue({}),
            },
            prime: { getActiveAuthToken: jest.fn().mockResolvedValue('') },
          },
        },
      } as unknown as ConstructorParameters<typeof ServiceDiscovery>[0]);
      service.getClient = jest
        .fn()
        .mockResolvedValue({ get }) as typeof service.getClient;
      return { service, get };
    }

    it.each(['app', 'script'] as const)(
      'sends a web search results URL without its query (from %s)',
      async (from) => {
        const { service, get } = createService();

        await service.checkUrlSecurity({
          url: 'https://www.google.com/search?client=safari&q=abandon+ability&oq=abandon#ip=1',
          from,
        });

        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith(
          '/utility/v1/discover/check-host',
          expect.objectContaining({
            params: { url: 'https://www.google.com/search', from },
          }),
        );
      },
    );

    it('sends the URL of any other page unchanged', async () => {
      const { service, get } = createService();
      const url = 'https://app.uniswap.org/swap?chain=mainnet#/tokens';

      await service.checkUrlSecurity({ url, from: 'app' });

      expect(get).toHaveBeenCalledWith(
        '/utility/v1/discover/check-host',
        expect.objectContaining({ params: { url, from: 'app' } }),
      );
    });

    describe('logos in the answer for a page', () => {
      const url = 'https://example.com';
      const dappLogo = 'https://logos.example.com/dapp.png';
      const originLogo = 'https://logos.example.com/origin.png';
      const inline = (logo: string) => `data:image/png;base64,${btoa(logo)}`;
      const loadLogo = jest.mocked(imageUtils.getBase64ImageFromUrl);

      // Loads the logo of the dApp at once and the one of its origin as given.
      function createServiceWithLogos(loadOriginLogo: () => Promise<string>) {
        const { service, get } = createService();
        get.mockImplementation(async () => ({
          data: {
            data: {
              level: 'security',
              dapp: { logo: dappLogo, origins: [{ logo: originLogo }] },
            },
          },
        }));
        loadLogo.mockImplementation(async (logo) =>
          logo === originLogo ? loadOriginLogo() : inline(logo),
        );
        const check = async () => {
          const { level, dapp } = await service.checkUrlSecurity({
            url,
            from: 'script',
          });
          return [level, dapp?.logo, dapp?.origins?.[0].logo];
        };
        return { check, get };
      }

      beforeEach(() => {
        jest.useFakeTimers();
      });

      afterEach(() => {
        jest.useRealTimers();
        loadLogo.mockReset();
      });

      it('answers as soon as all logos are loaded', async () => {
        const { check } = createServiceWithLogos(async () =>
          inline(originLogo),
        );

        await expect(check()).resolves.toEqual([
          'security',
          inline(dappLogo),
          inline(originLogo),
        ]);
      });

      it('answers at once with the URL of a logo that fails', async () => {
        const { check } = createServiceWithLogos(async () => {
          throw new OneKeyLocalError('no logo');
        });

        await expect(check()).resolves.toEqual([
          'security',
          inline(dappLogo),
          originLogo,
        ]);
      });

      it('answers after 2 seconds with the URL of a logo that does not load', async () => {
        const { check } = createServiceWithLogos(() => new Promise(() => {}));
        const onAnswer = jest.fn();
        void check().then(onAnswer);

        await jest.advanceTimersByTimeAsync(1999);
        expect(onAnswer).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        expect(onAnswer).toHaveBeenCalledWith([
          'security',
          inline(dappLogo),
          originLogo,
        ]);
      });

      it('has a logo that arrives after the answer for the next page', async () => {
        const { check, get } = createServiceWithLogos(
          () =>
            new Promise((resolve) => {
              setTimeout(() => resolve(inline(originLogo)), 3000);
            }),
        );
        const onAnswer = jest.fn();
        void check().then(onAnswer);
        await jest.advanceTimersByTimeAsync(2000);
        expect(onAnswer).toHaveBeenCalledWith([
          'security',
          inline(dappLogo),
          originLogo,
        ]);

        await jest.advanceTimersByTimeAsync(1000);

        await expect(check()).resolves.toEqual([
          'security',
          inline(dappLogo),
          inline(originLogo),
        ]);
        expect(get).toHaveBeenCalledTimes(1);
        expect(loadLogo).toHaveBeenCalledTimes(2);
      });

      it('asks again for a logo that did not load after 5 minutes, as for one that failed', async () => {
        const load = jest
          .fn<Promise<string>, []>()
          .mockReturnValueOnce(new Promise(() => {}))
          .mockResolvedValue(inline(originLogo));
        const { check, get } = createServiceWithLogos(load);
        void check();
        await jest.advanceTimersByTimeAsync(2000);

        await jest.advanceTimersByTimeAsync(5 * 60 * 1000);

        await expect(check()).resolves.toEqual([
          'security',
          inline(dappLogo),
          inline(originLogo),
        ]);
        expect(get).toHaveBeenCalledTimes(2);
      });
    });
  });
});

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;
// That key as a Filecoin BLS export, the shortest one: hex of 74 bytes of JSON.
const TEST_FILECOIN_BLS_KEY = Buffer.from(
  JSON.stringify({
    Type: 'bls',
    PrivateKey: Buffer.from(TEST_HEX_KEY.slice(2), 'hex').toString('base64'),
  }),
).toString('hex');

describe('ServiceDiscovery dApp search', () => {
  const searchDApp = (keyword: string, getClient: jest.Mock) =>
    ServiceDiscovery.prototype.searchDApp.call(
      { getClient } as unknown as ServiceDiscovery,
      keyword,
    );

  it.each([
    ['recovery phrase', TEST_MNEMONIC],
    [
      'recovery phrase with zero-width spaces between its words',
      TEST_MNEMONIC.split(' ').join('\u200B'),
    ],
    ['private key', TEST_HEX_KEY],
    [
      'private key after a long field name and a colon',
      `${'walletprivatekeyfield'.repeat(5)}:${TEST_HEX_KEY}`,
    ],
    ['Filecoin exported BLS key', TEST_FILECOIN_BLS_KEY],
    ['private key in a localhost path', `http://localhost/${TEST_HEX_KEY}`],
    [
      'private key after a localhost path segment',
      `localhost:3000/tx/${TEST_HEX_KEY}`,
    ],
  ])('does not send a %s', async (_, keyword) => {
    const getClient = jest.fn();
    await expect(searchDApp(keyword, getClient)).resolves.toEqual([]);
    expect(getClient).not.toHaveBeenCalled();
  });

  it('sends a SLIP-39 share typed word by word for its first seven words only (official test vector 1)', async () => {
    const words =
      'duckling enlarge academic academic agency result length solution fridge kidney coal piece deal husband erode duke ajar critical decision keyboard'.split(
        ' ',
      );
    const sent: number[] = [];
    for (let typed = 1; typed <= words.length; typed += 1) {
      const get = jest.fn().mockResolvedValue({ data: { data: [] } });
      const getClient = jest.fn().mockResolvedValue({ get });
      await searchDApp(words.slice(0, typed).join(' '), getClient);
      if (getClient.mock.calls.length > 0) {
        sent.push(typed);
      }
    }
    expect(sent).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it.each(['uniswap', 'localhost:3000', 'http://localhost:3000/swap?a=b'])(
    'sends an ordinary keyword: %s',
    async (keyword) => {
      const dapps = [{ dappId: 'uniswap' }];
      const get = jest.fn().mockResolvedValue({ data: { data: dapps } });
      const getClient = jest.fn().mockResolvedValue({ get });
      await expect(searchDApp(keyword, getClient)).resolves.toBe(dapps);
      expect(get).toHaveBeenCalledWith('/utility/v1/discover/dapp/search', {
        params: { keyword },
      });
    },
  );
});

describe('ServiceDiscovery browser web search check', () => {
  const isWalletSecretSearchInput = (input: string) =>
    ServiceDiscovery.prototype.isWalletSecretSearchInput.call(
      {} as unknown as ServiceDiscovery,
      input,
    );

  it.each([
    ['recovery phrase', TEST_MNEMONIC],
    ['private key', TEST_HEX_KEY],
  ])('reports a %s', async (_, input) => {
    await expect(isWalletSecretSearchInput(input)).resolves.toBe(true);
  });

  // The export formats of other wallets, with the values of
  // walletSecretSearchUtils.test.ts: key 1, or filler characters where only
  // the form is checked.
  it.each([
    ['an Aptos AIP-80 private key', `ed25519-priv-${TEST_HEX_KEY}`],
    [
      'a TON recovery phrase',
      [...Array<string>(23).fill('abandon'), 'clean'].join(' '),
    ],
    [
      'an Algorand 25-word private key',
      [...Array<string>(24).fill('abandon'), 'invest'].join(' '),
    ],
    [
      'a Filecoin exported private key',
      Buffer.from(
        JSON.stringify({
          Type: 'secp256k1',
          PrivateKey: Buffer.from(TEST_HEX_KEY.slice(2), 'hex').toString(
            'base64',
          ),
        }),
      ).toString('hex'),
    ],
    ['a Stellar secret seed', `S${'A'.repeat(55)}`],
    ['a Cardano extended private key', `xprv1${'q'.repeat(160)}`],
    ['an XRP exported private key', `00${TEST_HEX_KEY.slice(2)}`],
    [
      'a Nostr private key',
      'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqsmhltgl',
    ],
  ])('reports %s', async (_, input) => {
    await expect(isWalletSecretSearchInput(input)).resolves.toBe(true);
  });

  it.each([
    ['localhost input with a recovery phrase', `localhost: ${TEST_MNEMONIC}`],
    ['private key in a localhost path', `localhost/${TEST_HEX_KEY}`],
  ])('reports %s', async (_, input) => {
    await expect(isWalletSecretSearchInput(input)).resolves.toBe(true);
  });

  it.each([
    'how to stake eth',
    'bitcoin price',
    'localhost:3000',
    'localhost: how to stake eth',
  ])('passes ordinary search text: %s', async (input) => {
    await expect(isWalletSecretSearchInput(input)).resolves.toBe(false);
  });
});
