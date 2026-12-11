import type { IBackgroundApi } from '@onekeyhq/kit-bg/src/apis/IBackgroundApi';

export const perpsTestSdk = {
  order: jest.fn(),
  modify: jest.fn(),
  updateLeverage: jest.fn(),
};

export const perpsTestSdkModule = {
  HttpTransport: jest.fn(),
  ExchangeClient: jest.fn(() => perpsTestSdk),
};

export function createPerpsTestExchange(
  serviceHyperliquid?: Pick<
    IBackgroundApi['serviceHyperliquid'],
    'getSymbolMeta'
  > &
    Partial<
      Pick<IBackgroundApi['serviceHyperliquid'], 'getActiveAssetDataByCoin'>
    >,
) {
  const { default: ServiceHyperliquidExchange } = jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange')
  >(
    '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidExchange',
  );
  return new ServiceHyperliquidExchange({
    backgroundApi: {
      serviceHyperliquid,
      simpleDb: {
        perp: {
          getPerpData: async () => ({}),
          getTradingUniverse: async () => ({
            universesByDex: [[{ assetId: 0, szDecimals: 5 }]],
          }),
          getSpotMeta: async () => ({ universes: [] }),
          isFirstPerpOrderOpen: async () => false,
        },
      },
      serviceHyperliquidWallet: { getOnekeyWallet: async () => ({}) },
      serviceRookieGuide: { recordTaskCompleted: jest.fn() },
    } as unknown as IBackgroundApi,
  });
}
