import ServiceUniversalSearch from './ServiceUniversalSearch';

/*
yarn jest packages/kit-bg/src/services/ServiceUniversalSearch.searchText.test.ts
*/

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `0x${'0'.repeat(63)}1`;

describe('ServiceUniversalSearch market token search', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  function buildService() {
    const searchV2Token = jest.fn(async () => []);
    const service = new ServiceUniversalSearch({
      backgroundApi: { serviceMarket: { searchV2Token } },
    });
    return { service, searchV2Token };
  }

  it.each([WORD_LIST_TEXT, HEX_32])('searches nothing for %s', async (text) => {
    const { service, searchV2Token } = buildService();
    await expect(service.universalSearchOfV2MarketToken(text)).resolves.toEqual(
      [],
    );
    expect(searchV2Token).not.toHaveBeenCalled();
  });

  it('searches an ordinary keyword', async () => {
    const { service, searchV2Token } = buildService();
    await service.universalSearchOfV2MarketToken('usdc');
    expect(searchV2Token).toHaveBeenCalledWith('usdc');
  });
});
