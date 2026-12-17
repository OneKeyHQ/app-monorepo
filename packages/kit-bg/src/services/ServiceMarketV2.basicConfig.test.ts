import { AxiosError } from 'axios';

import ServiceMarketV2 from './ServiceMarketV2';

const mockGet = jest.fn();
let mockLocale = 'en';

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms');
  return {
    ...actual,
    settingsPersistAtom: {
      get: jest.fn(async () => ({ locale: mockLocale })),
    },
  };
});

jest.mock('@onekeyhq/shared/src/locale/getDefaultLocale', () => ({
  getDefaultLocale: jest.fn(() => 'fr-FR'),
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    MemoryPressureWarning: 'MemoryPressureWarning',
  },
  appEventBus: {
    on: jest.fn(),
  },
}));

const validUntil = Math.floor(Date.now() / 1000) + 3600;
const configFor = (name: string) => ({
  code: 0,
  message: 'OK',
  data: {
    spotCategories: [{ type: 'trending', name }],
    stockTradingHours: { US: { validUntil } },
  },
});

describe('ServiceMarketV2 basic config', () => {
  const createService = () => {
    const service = new ServiceMarketV2({ backgroundApi: {} });
    service.getClient = jest.fn(async () => ({ get: mockGet })) as never;
    return service;
  };

  beforeEach(() => {
    mockGet.mockReset();
    mockLocale = 'en';
  });

  it('refetches localized categories after the locale changes without a restart', async () => {
    const service = createService();
    mockGet
      .mockResolvedValueOnce({ data: configFor('Trending') })
      .mockResolvedValueOnce({ data: configFor('热门') });

    await expect(service.fetchMarketBasicConfig()).resolves.toEqual(
      configFor('Trending'),
    );
    mockLocale = 'zh-CN';
    await expect(service.fetchMarketBasicConfig()).resolves.toEqual(
      configFor('热门'),
    );
    // Switching back reuses the cached English config.
    mockLocale = 'en';
    await expect(service.fetchMarketBasicConfig()).resolves.toEqual(
      configFor('Trending'),
    );

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls[0]?.[1]?.headers).toEqual({
      'x-onekey-request-locale': 'en',
    });
    expect(mockGet.mock.calls[1]?.[1]?.headers).toEqual({
      'x-onekey-request-locale': 'zh-cn',
    });
  });

  it('resolves the system locale before caching the config', async () => {
    const service = createService();
    mockLocale = 'system';
    mockGet.mockResolvedValueOnce({ data: configFor('Tendance') });

    await service.fetchMarketBasicConfig();
    mockLocale = 'fr-FR';
    await service.fetchMarketBasicConfig();

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0]?.[1]?.headers).toEqual({
      'x-onekey-request-locale': 'fr-fr',
    });
  });

  it.each([
    {
      type: 'HTTP 422',
      error: Object.assign(new AxiosError(), { response: { status: 422 } }),
    },
    { type: 'business code 422', error: undefined },
  ])(
    'preserves market config when timeZone is rejected with $type',
    async ({ error }) => {
      const service = createService();
      if (error) {
        mockGet.mockRejectedValueOnce(error);
      } else {
        mockGet.mockResolvedValueOnce({
          data: { code: 422, message: 'Invalid query parameter' },
        });
      }
      const legacy = {
        ...configFor('Trending'),
        data: { spotCategories: [{ type: 'trending', name: 'Trending' }] },
      };
      mockGet.mockResolvedValueOnce({ data: legacy });

      await expect(
        service.fetchMarketBasicConfig({ autoHandleError: false }),
      ).resolves.toEqual(legacy);
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(mockGet).toHaveBeenNthCalledWith(
        1,
        '/utility/v2/market/basic-config',
        expect.objectContaining({
          autoHandleError: false,
          params: { configVersion: 2, timeZone: expect.any(String) },
        }),
      );
      expect(mockGet).toHaveBeenNthCalledWith(
        2,
        '/utility/v2/market/basic-config',
        {
          params: { configVersion: 2 },
          headers: { 'x-onekey-request-locale': 'en' },
          autoHandleError: false,
        },
      );
    },
  );

  it('retries a failed request for the same locale', async () => {
    const service = createService();
    mockGet
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: configFor('Trending') });

    await expect(service.fetchMarketBasicConfig()).rejects.toThrow('offline');
    await expect(service.fetchMarketBasicConfig()).resolves.toEqual(
      configFor('Trending'),
    );
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});
