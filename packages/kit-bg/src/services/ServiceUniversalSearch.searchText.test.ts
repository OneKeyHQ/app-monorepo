import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import ServiceDiscovery from './ServiceDiscovery';
import ServiceUniversalSearch from './ServiceUniversalSearch';
import ServiceValidator from './ServiceValidator';

/*
yarn jest packages/kit-bg/src/services/ServiceUniversalSearch.searchText.test.ts
*/

jest.mock('@onekeyhq/shared/src/utils/imageUtils', () => ({}));
jest.mock('../vaults/localWallet/isLocalWalletNetwork', () => ({
  isLocalWalletNetwork: async () => false,
  mayBeLocalWalletAddress: async () => false,
}));

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `${'0'.repeat(63)}1`;
// 64 bytes, like a transaction signature.
const BASE58_64_BYTES = '4'.repeat(87);

describe('ServiceUniversalSearch search text', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  const consoleOutput: jest.SpyInstance[] = [];

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  beforeEach(() => {
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      consoleOutput.push(
        jest.spyOn(console, method).mockImplementation(() => {}),
      );
    }
  });

  afterEach(() => {
    consoleOutput.splice(0).forEach((spy) => spy.mockRestore());
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  async function searchAll(input: string) {
    // Every request with the text in it, by path.
    const sent: string[] = [];
    const request = (path: string) => async (params: unknown) => {
      if (JSON.stringify(params).includes(input.trim())) {
        sent.push(path);
      }
      return [];
    };
    const client = {
      get: async (url: string, config: unknown) => {
        await request(url)(config);
        return { data: { data: [] } };
      },
      post: async (url: string, body: unknown) => {
        await request(url)(body);
        return { data: { data: { isValid: false, networkIds: [] } } };
      },
    };
    const withClient = <T extends object>(service: T) =>
      Object.assign(service, { getClient: async () => client });
    const serviceValidator = withClient(
      new ServiceValidator({ backgroundApi: {} }),
    );
    const serviceDiscovery = withClient(
      Object.create(ServiceDiscovery.prototype) as ServiceDiscovery,
    );
    const service = withClient(
      new ServiceUniversalSearch({
        backgroundApi: {
          serviceValidator,
          serviceDiscovery,
          serviceMarket: {
            searchToken: request('market v1'),
            searchV2Token: request('market v2'),
          },
          serviceMarketV2: { searchMarketStocks: request('stocks') },
        },
      }),
    );
    Object.assign(service, {
      getUniversalValidateNetworkIds: async () => ['aptos--1'],
      searchAccountsByName: async () => ({ items: [] }),
      universalSearchOfPerpCached: async (query: string) => {
        await request('perps')(query);
        return { items: [] };
      },
    });
    const result = await service.universalSearch({
      input,
      searchTypes: Object.values(EUniversalSearchType),
    });
    await service.universalSearchOfHelpCenter({ input });
    consoleOutput.forEach((spy) =>
      expect(JSON.stringify(spy.mock.calls)).not.toContain(input),
    );
    return {
      sent: sent.toSorted(),
      rows: Object.values(result).flatMap(({ items }) =>
        items.map(({ type }) => type),
      ),
    };
  }

  const VALIDATE = '/wallet/v1/account/validate-address-batch';

  it.each([
    ['an EVM transaction hash', `0x${HEX_32}`, [VALIDATE, 'market v2']],
    ['a Bitcoin transaction hash', HEX_32, [VALIDATE]],
    ['a Sui or Aptos address', `0x${'ab'.repeat(32)}`, [VALIDATE, 'market v2']],
    ['a Solana signature', BASE58_64_BYTES, []],
  ])(
    'sends %s only where it is resolved and offers a web search',
    async (_, text, sent) => {
      await expect(searchAll(text)).resolves.toEqual({
        sent,
        rows: [EUniversalSearchType.Dapp],
      });
    },
  );

  it.each([
    WORD_LIST_TEXT,
    `privateKey:0x${HEX_32}`,
    `private key ${HEX_32}`,
    `privateKey: ${BASE58_64_BYTES}`,
  ])('sends nothing and offers nothing for %s', async (text) => {
    await expect(searchAll(text)).resolves.toEqual({ sent: [], rows: [] });
  });

  it('sends an ordinary keyword to every search', async () => {
    await expect(searchAll('usdc')).resolves.toEqual({
      sent: [
        '/utility/v1/discover/dapp/search',
        '/utility/v1/help-center/search',
        VALIDATE,
        'market v1',
        'market v2',
        'perps',
        'stocks',
      ],
      rows: [EUniversalSearchType.Dapp],
    });
  });
});
