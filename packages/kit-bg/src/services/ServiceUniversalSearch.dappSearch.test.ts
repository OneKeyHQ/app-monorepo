import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

// eslint-disable-next-line import/first
import ServiceUniversalSearch from './ServiceUniversalSearch';

/*
yarn jest packages/kit-bg/src/services/ServiceUniversalSearch.dappSearch.test.ts
*/

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

function createService(dapps: { dappId: string }[] = []) {
  const searchDApp = jest.fn().mockResolvedValue(dapps);
  const Ctor = ServiceUniversalSearch as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceUniversalSearch;
  const service = new Ctor({
    backgroundApi: { serviceDiscovery: { searchDApp } },
  });
  return { service, searchDApp };
}

describe('ServiceUniversalSearch dApp search', () => {
  test('offers the web-search row after the dApps for ordinary input', async () => {
    const { service } = createService([{ dappId: 'uniswap' }]);

    const { items } = await service.universalSearchOfDapp({ input: 'uni' });

    expect(items.map((item) => item.payload.dappId)).toEqual([
      'uniswap',
      SEARCH_ITEM_ID,
    ]);
    expect(items[1].payload.url).toBe('https://www.google.com/search?q=uni');
  });

  // The row is also how a pasted link is opened. A link the app builds for a
  // transaction ends in its id, which has the shape of a raw key.
  test('offers the row for a link with a transaction id', async () => {
    const { service, searchDApp } = createService();
    const input = `https://www.f2pool.com/user/tx-acc?from=onekey&txid=${'0'.repeat(63)}1`;

    const { items } = await service.universalSearchOfDapp({ input });

    expect(searchDApp).toHaveBeenCalledWith(input);
    expect(items.map((item) => item.payload.dappId)).toEqual([SEARCH_ITEM_ID]);
  });

  // Pressing that row saves the typed text to recent searches and opens a web
  // search with it.
  test.each([
    ['recovery phrase', TEST_MNEMONIC],
    // Filler words that pass TON's own check, not the BIP39 checksum.
    ['TON recovery phrase', `${Array(23).fill('abandon').join(' ')} clean`],
    ['private key', TEST_HEX_KEY],
  ])('offers no web-search row for a %s', async (_, input) => {
    const { service } = createService();

    await expect(service.universalSearchOfDapp({ input })).resolves.toEqual({
      items: [],
    });
  });
});
