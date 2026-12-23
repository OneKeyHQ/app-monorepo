/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import ServiceFiatCrypto from './ServiceFiatCrypto';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: any) => target,
  backgroundMethod: () => (_t: any, _k: string, desc: any) => desc,
  backgroundMethodForDev: () => (_t: any, _k: string, desc: any) => desc,
  checkDevOnlyPassword: jest.fn(),
}));

type IWidgetUrlRequest = {
  params: Record<string, string | undefined>;
};

function createService({ build = true }: { build?: boolean } = {}) {
  let counter = 0;
  const get = jest.fn(async (_path: string, _config: IWidgetUrlRequest) => {
    counter += 1;
    return {
      data: {
        data: {
          url: `https://buy.onramper.com?sigV2Nonce=nonce-${counter}`,
          build,
        },
      },
    };
  });
  const getAccountAddressForApi = jest.fn(async () => '0xabc');
  const backgroundApi: any = {
    serviceAccount: { getAccountAddressForApi },
  };
  const service = new ServiceFiatCrypto({ backgroundApi });
  jest.spyOn(service as any, 'getClient').mockResolvedValue({ get });
  return { service, get, getAccountAddressForApi };
}

const TOKEN = {
  networkId: 'evm--1',
  tokenAddress: '0xa0b8',
  accountId: 'hd-1--0',
  type: 'buy' as const,
};

describe('ServiceFiatCrypto widget URL (Onramper Signature V2)', () => {
  it('asks the server for a V2-signed URL with the resolved address', async () => {
    const { service, get } = createService();

    await service.generateWidgetUrl(TOKEN);

    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe('/wallet/v1/fiat-pay/url');
    expect(get.mock.calls[0][1].params).toEqual({
      networkId: 'evm--1',
      tokenAddress: '0xa0b8',
      type: 'buy',
      address: '0xabc',
      signatureVersion: '2',
    });
  });

  it('never reuses a signed URL: every call fetches a fresh one', async () => {
    const { service, get } = createService();

    const first = await service.generateWidgetUrl(TOKEN);
    const second = await service.generateWidgetUrl(TOKEN);

    expect(get).toHaveBeenCalledTimes(2);
    expect(first.url).not.toBe(second.url);
  });

  it('still requests a URL when the account address cannot be resolved', async () => {
    const { service, get, getAccountAddressForApi } = createService();
    getAccountAddressForApi.mockRejectedValueOnce(new Error('no account'));
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const result = await service.generateWidgetUrl(TOKEN);

    expect(result.build).toBe(true);
    expect(get.mock.calls[0][1].params.address).toBeUndefined();
    consoleError.mockRestore();
  });

  it('caches the token support flag, so repeated probes sign one URL', async () => {
    const { service, get } = createService();

    expect(await service.isTokenSupported(TOKEN)).toBe(true);
    expect(await service.isTokenSupported(TOKEN)).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);

    await service.isTokenSupported({ ...TOKEN, tokenAddress: '0xdead' });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('a cached support probe does not leak its URL into the next open', async () => {
    const { service, get } = createService();

    await service.isTokenSupported(TOKEN);
    const opened = await service.generateWidgetUrl(TOKEN);
    const reopened = await service.generateWidgetUrl(TOKEN);

    expect(get).toHaveBeenCalledTimes(3);
    expect(opened.url).toContain('nonce-2');
    expect(reopened.url).toContain('nonce-3');
  });

  it('reports a token the server cannot build a widget for as unsupported', async () => {
    const { service } = createService({ build: false });

    expect(await service.isTokenSupported(TOKEN)).toBe(false);
  });
});
