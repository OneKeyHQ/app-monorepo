import ProviderApiAlph from './ProviderApiAlph';

import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (ctor: unknown) => ctor,
  backgroundMethod: () => () => undefined,
  permissionRequired: () => () => undefined,
  providerApiMethod: () => () => undefined,
}));

const request = {
  origin: 'https://dapp.example',
} as unknown as IJsBridgeMessagePayload;

function jsonResponse(data: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => data,
  } as unknown as Response;
}

describe('ProviderApiAlph provider requests', () => {
  let fetchMock: jest.SpyInstance;
  const provider = new ProviderApiAlph({
    backgroundApi: {} as unknown as IBackgroundApi,
  });

  beforeEach(() => {
    // No test may reach the network; each case sets the response it needs.
    fetchMock = jest.spyOn(globalThis, 'fetch');
    fetchMock.mockRejectedValue(new Error('unexpected network request'));
  });

  afterEach(() => {
    fetchMock.mockRestore();
  });

  it('sends namespace calls to the Alephium node', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ version: 'v3.0.0' }));

    await expect(
      provider.alph_nodeProvider_request(request, {
        path: 'infos',
        method: 'getInfosVersion',
        params: [],
      }),
    ).resolves.toEqual({ version: 'v3.0.0' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://node.mainnet.alephium.org/infos/version',
    );
  });

  it('does not let request options turn redirects back on', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ version: 'v3.0.0' }));

    await provider.alph_nodeProvider_request(request, {
      path: 'infos',
      method: 'getInfosVersion',
      params: [{ redirect: 'follow' }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  });

  it('sends direct calls to the Alephium node', async () => {
    const value = (v: string) => ({
      type: 'CallContractSucceeded',
      returns: [{ type: 'ByteVec', value: v }],
    });
    fetchMock.mockResolvedValue(
      jsonResponse({
        results: [
          value('414c5048'),
          value('416c706800'),
          value('18'),
          value('1000'),
        ],
      }),
    );

    await expect(
      provider.alph_nodeProvider_request(request, {
        path: 'fetchFungibleTokenMetaData',
        params: [`${'00'.repeat(31)}01`],
      }),
    ).resolves.toEqual({
      symbol: '414c5048',
      name: '416c706800',
      decimals: 18,
      totalSupply: '1000',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://node.mainnet.alephium.org/contracts/multicall-contract',
    );
  });

  it.each([
    {
      scenario: 'a node request with another base URL',
      apiMethod: 'alph_nodeProvider_request',
      method: 'getInfosVersion',
      requestParams: { baseUrl: 'https://example.com' },
    },
    {
      scenario: 'a node request whose path changes the host',
      apiMethod: 'alph_nodeProvider_request',
      method: 'getInfosVersion',
      requestParams: { path: '@example.com/' },
    },
    {
      scenario: 'an explorer request with another base URL',
      apiMethod: 'alph_explorerProvider_request',
      method: 'getInfosHeights',
      requestParams: { baseUrl: 'https://example.com' },
    },
  ] as const)(
    'rejects $scenario without sending it',
    async ({ apiMethod, method, requestParams }) => {
      await expect(
        provider[apiMethod](request, {
          path: 'infos',
          method,
          params: [requestParams],
        }),
      ).rejects.toThrow(/Failed to request|Invalid method parameter/);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      scenario: 'an inherited direct property',
      params: { path: 'constructor', params: [] },
    },
    {
      scenario: 'the low-level request helper',
      params: { path: 'request', params: [] },
    },
    {
      scenario: 'an inherited namespace property',
      params: { path: 'infos', method: 'constructor', params: [] },
    },
  ])('rejects $scenario', async ({ params }) => {
    await expect(
      provider.alph_nodeProvider_request(request, params),
    ).rejects.toMatchObject({ code: -32_601 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
