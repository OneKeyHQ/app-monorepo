import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IClearCacheOnAppState } from '@onekeyhq/shared/types/setting';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/background/backgroundDecorators')
  >('@onekeyhq/shared/src/background/backgroundDecorators');
  const passthroughDecorator =
    () =>
    (
      _target: unknown,
      _propertyKey?: string,
      descriptor?: PropertyDescriptor,
    ) =>
      descriptor;

  return {
    ...actual,
    backgroundClass: passthroughDecorator,
    backgroundMethod: passthroughDecorator,
    backgroundMethodForDev: passthroughDecorator,
  };
});

const ServiceSetting = require('./ServiceSetting')
  .default as typeof import('./ServiceSetting').default;

const oneKeyIdOnlyValues: IClearCacheOnAppState = {
  oneKeyId: true,
  tokenAndNFT: false,
  transactionHistory: false,
  swapHistory: false,
  browserCache: false,
  appUpdateCache: false,
  browserHistory: false,
  customToken: false,
  customRpc: false,
  customNetworkFee: false,
  serverNetworks: false,
  connectSites: false,
  signatureRecord: false,
};

const transactionHistoryOnlyValues: IClearCacheOnAppState = {
  ...oneKeyIdOnlyValues,
  oneKeyId: false,
  transactionHistory: true,
};

describe('ServiceSetting.clearCacheOnApp', () => {
  it('clears history caches without touching privacy-chain scan data', async () => {
    const clearTransactionHistoryCache = jest.fn().mockResolvedValue(undefined);
    const clearLocalWalletCaches = jest.fn().mockResolvedValue(undefined);
    const clearLocalHistory = jest.fn().mockResolvedValue(undefined);
    const clearAddressInfo = jest.fn().mockResolvedValue(undefined);
    const clearTransferRecipients = jest.fn().mockResolvedValue(undefined);
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          localHistory: { clearRawData: clearLocalHistory },
          addressInfo: { clearRawData: clearAddressInfo },
          transferRecipientsCache: { clear: clearTransferRecipients },
        },
        servicePrivacyChain: {
          clearTransactionHistoryCache,
          clearLocalWalletCaches,
        },
      },
    });

    await service.clearCacheOnApp(transactionHistoryOnlyValues);

    expect(clearTransactionHistoryCache).not.toHaveBeenCalled();
    expect(clearLocalWalletCaches).toHaveBeenCalledTimes(1);
    expect(clearLocalHistory).toHaveBeenCalledTimes(1);
    expect(clearAddressInfo).toHaveBeenCalledTimes(1);
    expect(clearTransferRecipients).toHaveBeenCalledTimes(1);
  });

  it('clears saved privacy-chain balances with tokens, and not otherwise', async () => {
    const clearLocalWalletCaches = jest.fn().mockResolvedValue(undefined);
    const resetEarnCache = jest.fn().mockResolvedValue(undefined);
    const clearPageBannerListCache = jest.fn().mockResolvedValue(undefined);
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          localTokens: { clearRawData: jest.fn() },
          aggregateToken: { clearRawData: jest.fn() },
          localNFTs: { clearRawData: jest.fn() },
          customTokens: { clearRawData: jest.fn() },
          earnExtra: { clearPageBannerListCache },
        },
        serviceStaking: { resetEarnCache },
        serviceToken: { clearAccountTokensRuntimeCache: jest.fn() },
        servicePrivacyChain: { clearLocalWalletCaches },
      },
    });

    await service.clearCacheOnApp({
      ...oneKeyIdOnlyValues,
      oneKeyId: false,
      customToken: true,
    });
    expect(clearLocalWalletCaches).not.toHaveBeenCalled();
    expect(resetEarnCache).not.toHaveBeenCalled();
    expect(clearPageBannerListCache).not.toHaveBeenCalled();

    await service.clearCacheOnApp({
      ...oneKeyIdOnlyValues,
      oneKeyId: false,
      tokenAndNFT: true,
    });
    expect(clearLocalWalletCaches).toHaveBeenCalledTimes(1);
    expect(resetEarnCache).toHaveBeenCalledTimes(1);
    expect(clearPageBannerListCache).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    'refreshes once after clearing selected token data (customToken=%s)',
    async (customToken) => {
      const order: string[] = [];
      const record = (step: string) => async () => {
        await Promise.resolve();
        order.push(step);
      };
      const onRefresh = () => {
        order.push('refresh');
      };
      const service = new ServiceSetting({
        backgroundApi: {
          simpleDb: {
            appStatus: {},
            localTokens: { clearRawData: record('localTokens') },
            aggregateToken: { clearRawData: record('aggregateToken') },
            localNFTs: { clearRawData: record('localNFTs') },
            customTokens: { clearRawData: record('customTokens') },
            earnExtra: { clearPageBannerListCache: record('earnBanners') },
          },
          serviceStaking: { resetEarnCache: record('earnCache') },
          serviceToken: {
            clearAccountTokensRuntimeCache: record('runtimeCache'),
          },
          servicePrivacyChain: { clearLocalWalletCaches: record('privacy') },
        },
      });

      appEventBus.on(EAppEventBusNames.RefreshTokenList, onRefresh);
      try {
        await service.clearCacheOnApp({
          ...oneKeyIdOnlyValues,
          oneKeyId: false,
          tokenAndNFT: true,
          customToken,
        });
        expect(order).toEqual([
          'runtimeCache',
          'localTokens',
          'aggregateToken',
          'localNFTs',
          'earnCache',
          'earnBanners',
          'privacy',
          ...(customToken ? ['customTokens'] : []),
          'runtimeCache',
          'refresh',
        ]);
      } finally {
        appEventBus.off(EAppEventBusNames.RefreshTokenList, onRefresh);
      }
    },
  );

  it('marks OneKey ID logout failures for automatic toast and preserves the error', async () => {
    const error = new OneKeyLocalError('OneKey ID session read failed');
    const clearOneKeyIdLocalAuthCache = jest.fn().mockRejectedValue(error);
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
        },
        servicePrime: {
          clearOneKeyIdLocalAuthCache,
        },
      },
    });

    await expect(service.clearCacheOnApp(oneKeyIdOnlyValues)).rejects.toBe(
      error,
    );
    expect(error.autoToast).toBe(true);
    expect(clearOneKeyIdLocalAuthCache).toHaveBeenCalledTimes(1);
  });

  it('continues after an IP table failure and reports success on retry', async () => {
    const clearIpTable = jest
      .fn()
      .mockRejectedValueOnce(new OneKeyLocalError('storage failed'));
    const clearCache = jest.fn().mockResolvedValue({ cleared: true });
    const disconnectAllWebsites = jest.fn();
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          ipTable: { clearRawData: clearIpTable },
        },
        serviceAppUpdate: { clearCache },
        serviceDApp: { disconnectAllWebsites },
      },
    });
    const values = {
      ...oneKeyIdOnlyValues,
      oneKeyId: false,
      appUpdateCache: true,
      connectSites: true,
    };
    await expect(service.clearCacheOnApp(values)).resolves.toEqual({
      appUpdateCacheSkipped: false,
      appUpdateCacheFailed: true,
    });
    expect(disconnectAllWebsites).toHaveBeenCalledTimes(1);
    await expect(service.clearCacheOnApp(values)).resolves.toEqual({
      appUpdateCacheSkipped: false,
      appUpdateCacheFailed: false,
    });
    expect(clearIpTable).toHaveBeenCalledTimes(2);
    expect(disconnectAllWebsites).toHaveBeenCalledTimes(2);
  });

  it('continues history, site and logout cleanup when update files cannot be deleted', async () => {
    const clearIpTable = jest.fn();
    const clearHistory = jest.fn();
    const disconnectAllWebsites = jest.fn();
    const clearOneKeyIdLocalAuthCache = jest.fn();
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          ipTable: { clearRawData: clearIpTable },
          browserTabs: { clearRawData: jest.fn() },
          browserHistory: { clearRawData: clearHistory },
          browserBookmarks: { clearRawData: jest.fn() },
          browserRiskWhiteList: { clearRawData: jest.fn() },
        },
        serviceAppUpdate: {
          clearCache: jest
            .fn()
            .mockRejectedValue(new OneKeyLocalError('cleanup failed')),
        },
        serviceDiscovery: {
          _isUrlExistInRiskWhiteList: { clear: jest.fn() },
          _clearDiscoveryHomeBookmarksSwr: jest.fn(),
        },
        serviceDApp: { disconnectAllWebsites },
        servicePrime: { clearOneKeyIdLocalAuthCache },
      },
    });

    await expect(
      service.clearCacheOnApp({
        ...oneKeyIdOnlyValues,
        appUpdateCache: true,
        browserHistory: true,
        connectSites: true,
      }),
    ).resolves.toEqual({
      appUpdateCacheSkipped: false,
      appUpdateCacheFailed: true,
    });
    expect(clearIpTable).not.toHaveBeenCalled();
    expect(clearHistory).toHaveBeenCalledTimes(1);
    expect(disconnectAllWebsites).toHaveBeenCalledTimes(1);
    expect(clearOneKeyIdLocalAuthCache).toHaveBeenCalledTimes(1);
  });

  it('propagates appUpdateCacheSkipped when ServiceAppUpdate.clearCache skips due to active or staged install', async () => {
    const clearCache = jest
      .fn()
      .mockResolvedValueOnce({ cleared: false })
      .mockResolvedValueOnce({ cleared: true });
    const clearIpTable = jest.fn().mockResolvedValue(undefined);
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          ipTable: { clearRawData: clearIpTable },
        },
        serviceAppUpdate: { clearCache },
      },
    });

    await expect(
      service.clearCacheOnApp({
        ...oneKeyIdOnlyValues,
        oneKeyId: false,
        appUpdateCache: true,
      }),
    ).resolves.toEqual({
      appUpdateCacheSkipped: true,
      appUpdateCacheFailed: false,
    });
    expect(clearIpTable).not.toHaveBeenCalled();

    await expect(
      service.clearCacheOnApp({
        ...oneKeyIdOnlyValues,
        oneKeyId: false,
        appUpdateCache: true,
      }),
    ).resolves.toEqual({
      appUpdateCacheSkipped: false,
      appUpdateCacheFailed: false,
    });
    expect(clearIpTable).toHaveBeenCalledTimes(1);
  });
});
