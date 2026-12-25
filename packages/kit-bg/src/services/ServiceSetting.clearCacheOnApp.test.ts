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
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          localTokens: { clearRawData: jest.fn() },
          aggregateToken: { clearRawData: jest.fn() },
          localNFTs: { clearRawData: jest.fn() },
          customTokens: { clearRawData: jest.fn() },
        },
        servicePrivacyChain: { clearLocalWalletCaches },
      },
    });

    await service.clearCacheOnApp({
      ...oneKeyIdOnlyValues,
      oneKeyId: false,
      customToken: true,
    });
    expect(clearLocalWalletCaches).not.toHaveBeenCalled();

    await service.clearCacheOnApp({
      ...oneKeyIdOnlyValues,
      oneKeyId: false,
      tokenAndNFT: true,
    });
    expect(clearLocalWalletCaches).toHaveBeenCalledTimes(1);
  });

  it('clears aggregateToken, localTokens, localNFTs, runtime token caches, and emits RefreshTokenList when clearing tokenAndNFT', async () => {
    const order: string[] = [];
    const clearAccountTokensRuntimeCache = jest.fn(async () => {
      order.push('runtimeCache');
    });
    const clearLocalTokens = jest.fn(async () => {
      order.push('localTokens');
    });
    const clearAggregateToken = jest.fn(async () => {
      order.push('aggregateToken');
    });
    const clearLocalNFTs = jest.fn(async () => {
      order.push('localNFTs');
    });
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const service = new ServiceSetting({
      backgroundApi: {
        simpleDb: {
          appStatus: {},
          localTokens: { clearRawData: clearLocalTokens },
          aggregateToken: { clearRawData: clearAggregateToken },
          localNFTs: { clearRawData: clearLocalNFTs },
        },
        serviceToken: {
          clearAccountTokensRuntimeCache,
        },
        servicePrivacyChain: {
          clearLocalWalletCaches: jest.fn().mockResolvedValue(undefined),
        },
      },
    });

    try {
      await service.clearCacheOnApp({
        ...oneKeyIdOnlyValues,
        oneKeyId: false,
        tokenAndNFT: true,
      });

      expect(order).toEqual([
        'runtimeCache',
        'localTokens',
        'aggregateToken',
        'localNFTs',
      ]);
      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.RefreshTokenList,
        undefined,
      );
    } finally {
      emitSpy.mockRestore();
    }
  });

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
});
