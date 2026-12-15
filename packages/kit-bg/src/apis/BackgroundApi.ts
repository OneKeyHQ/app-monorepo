/* eslint-disable new-cap */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { reportDesktopIndexedDbStartupFault } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import externalWalletFactory from '../connectors/externalWalletFactory';
import localDb from '../dbs/local/localDb';
import simpleDb from '../dbs/simple/simpleDb';
import { vaultFactory } from '../vaults/factory';

import BackgroundApiBase from './BackgroundApiBase';
import { initializeBackgroundApiAfterRuntimeLaunchGate } from './backgroundApiRuntimeLaunch';
import { createLazyServiceProxy } from './lazyServiceProxy';

import type { IBackgroundApi } from './IBackgroundApi';
import type { ILazyServiceProxy } from './lazyServiceProxy';
import type ServiceBinanceDeposit from '../services/ServiceBinanceDeposit';
import type ServiceCloudBackup from '../services/ServiceCloudBackup';
import type ServiceDemo from '../services/ServiceDemo';
import type ServiceHyperliquidCache from '../services/ServiceHyperLiquid/ServiceHyperliquidCache';
import type ServiceHyperliquidExchange from '../services/ServiceHyperLiquid/ServiceHyperliquidExchange';
import type ServiceHyperliquidReferral from '../services/ServiceHyperLiquid/ServiceHyperliquidReferral';
import type ServiceHyperliquidSubscription from '../services/ServiceHyperLiquid/ServiceHyperliquidSubscription';
import type ServiceHyperliquidWallet from '../services/ServiceHyperLiquid/ServiceHyperliquidWallet';
import type ServiceIdentityExit from '../services/ServiceIdentityExit/ServiceIdentityExit';
import type ServiceLiveActivity from '../services/ServiceLiveActivity';
import type ServiceStaking from '../services/ServiceStaking';
import type ServiceStarknetPrivacy from '../services/ServiceStarknetPrivacy';
import type ServiceSwap from '../services/ServiceSwap';
import type ServiceThirdPartyHardware from '../services/ServiceThirdPartyHardware';
import type ServiceTradingViewNativeLayouts from '../services/ServiceTradingViewNativeLayouts';
import type ServiceUnifoldDeposit from '../services/ServiceUnifoldDeposit';

type ILazyServiceModule<T extends object> = {
  default: new (params: { backgroundApi: IBackgroundApi }) => T;
};

class BackgroundApi extends BackgroundApiBase implements IBackgroundApi {
  constructor() {
    const storageResetReady = platformEnv.isDesktop
      ? Promise.withResolvers<void>()
      : undefined;
    super(storageResetReady?.promise);
    vaultFactory.setBackgroundApi(this);
    externalWalletFactory.setBackgroundApi(this);
    localDb.setBackgroundApi(this);
    const bootstrap = initializeBackgroundApiAfterRuntimeLaunchGate(() => ({
      init: () => this.serviceBootstrap.init(storageResetReady?.resolve),
    }));
    if (storageResetReady) {
      void bootstrap.catch((error: unknown) => {
        storageResetReady.reject(error);
        reportDesktopIndexedDbStartupFault(
          'OneKeyV5-account',
          'open',
          error,
          undefined,
          { terminal: true },
        );
      });
    }
  }

  simpleDb = simpleDb;

  localDb = localDb;
  // validator = this.engine.validator;

  // vaultFactory = this.engine.vaultFactory;

  private buildLazyService<T extends object>(
    propertyName: keyof IBackgroundApi,
    loader: () => Promise<ILazyServiceModule<T>>,
  ): ILazyServiceProxy<T> {
    const value = createLazyServiceProxy<T>({
      serviceName: String(propertyName),
      loader: () =>
        loader().then(
          ({ default: Service }) =>
            new Service({
              backgroundApi: this,
            }),
        ),
    });
    Object.defineProperty(this, propertyName, { value });
    return value;
  }

  get walletConnect() {
    const ProviderApiWalletConnect =
      require('../providers/ProviderApiWalletConnect/ProviderApiWalletConnect') as typeof import('../providers/ProviderApiWalletConnect/ProviderApiWalletConnect');
    const value = new ProviderApiWalletConnect.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'walletConnect', { value });
    return value;
  }

  get servicePromise() {
    const Service =
      require('../services/ServicePromise') as typeof import('../services/ServicePromise');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePromise', { value });
    return value;
  }

  get serviceApp() {
    const Service =
      require('../services/ServiceApp') as typeof import('../services/ServiceApp');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceApp', { value });
    return value;
  }

  get serviceDemo(): ILazyServiceProxy<ServiceDemo> {
    return this.buildLazyService(
      'serviceDemo',
      () => import('../services/ServiceDemo'),
    );
  }

  get serviceV4Migration() {
    const Service =
      require('../services/ServiceV4Migration') as typeof import('../services/ServiceV4Migration');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceV4Migration', { value });
    return value;
  }

  get servicePassword() {
    const Service =
      require('../services/ServicePassword') as typeof import('../services/ServicePassword');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePassword', { value });
    return value;
  }

  get serviceTravelMode() {
    if (platformEnv.isNative) {
      const Service =
        require('../services/ServiceTravelMode') as typeof import('../services/ServiceTravelMode');
      const value = new Service.default({
        backgroundApi: this,
      });
      Object.defineProperty(this, 'serviceTravelMode', { value });
      return value;
    }
    throw new OneKeyLocalError('Travel Mode is only supported on mobile');
  }

  get serviceWebviewPerp() {
    const Service =
      require('../services/ServiceWebviewPerp') as typeof import('../services/ServiceWebviewPerp');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceWebviewPerp', { value });
    return value;
  }

  get serviceNetwork() {
    const Service =
      require('../services/ServiceNetwork') as typeof import('../services/ServiceNetwork');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceNetwork', { value });
    return value;
  }

  get serviceAccount() {
    const Service =
      require('../services/ServiceAccount') as typeof import('../services/ServiceAccount');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAccount', { value });
    return value;
  }

  get serviceAccountSelector() {
    const Service =
      require('../services/ServiceAccountSelector') as typeof import('../services/ServiceAccountSelector');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAccountSelector', { value });
    return value;
  }

  get serviceDevSetting() {
    const Service =
      require('../services/ServiceDevSetting') as typeof import('../services/ServiceDevSetting');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceDevSetting', { value });
    return value;
  }

  get serviceSetting() {
    const Service =
      require('../services/ServiceSetting') as typeof import('../services/ServiceSetting');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceSetting', { value });
    return value;
  }

  get serviceAddressRiskCheck() {
    const Service =
      require('../services/ServiceAddressRiskCheck') as typeof import('../services/ServiceAddressRiskCheck');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAddressRiskCheck', { value });
    return value;
  }

  get serviceSend() {
    const ServiceSend =
      require('../services/ServiceSend') as typeof import('../services/ServiceSend');
    const value = new ServiceSend.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceSend', { value });
    return value;
  }

  get serviceBatchTxSign() {
    const Service =
      require('../services/ServiceBatchTxSign') as typeof import('../services/ServiceBatchTxSign');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceBatchTxSign', { value });
    return value;
  }

  get serviceSwap(): ILazyServiceProxy<ServiceSwap> {
    return this.buildLazyService(
      'serviceSwap',
      () => import('../services/ServiceSwap'),
    );
  }

  get serviceUnifoldDeposit(): ILazyServiceProxy<ServiceUnifoldDeposit> {
    return this.buildLazyService(
      'serviceUnifoldDeposit',
      () => import('../services/ServiceUnifoldDeposit'),
    );
  }

  get serviceBinanceDeposit(): ILazyServiceProxy<ServiceBinanceDeposit> {
    return this.buildLazyService(
      'serviceBinanceDeposit',
      () => import('../services/ServiceBinanceDeposit'),
    );
  }

  get serviceLiveActivity(): ILazyServiceProxy<ServiceLiveActivity> {
    return this.buildLazyService(
      'serviceLiveActivity',
      () => import('../services/ServiceLiveActivity'),
    );
  }

  get serviceBootstrap() {
    const Service =
      require('../services/ServiceBootstrap') as typeof import('../services/ServiceBootstrap');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceBootstrap', { value });
    return value;
  }

  get serviceToken() {
    const ServiceToken =
      require('../services/ServiceToken') as typeof import('../services/ServiceToken');
    const value = new ServiceToken.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceToken', { value });
    return value;
  }

  get serviceTokenViewModel() {
    const ServiceTokenViewModel =
      require('../services/ServiceTokenViewModel') as typeof import('../services/ServiceTokenViewModel');
    const value = new ServiceTokenViewModel.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceTokenViewModel', { value });
    return value;
  }

  get serviceNFT() {
    const ServiceNFT =
      require('../services/ServiceNFT') as typeof import('../services/ServiceNFT');
    const value = new ServiceNFT.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceNFT', { value });
    return value;
  }

  get serviceAppCleanup() {
    const ServiceAppCleanup =
      require('../services/ServiceAppCleanup') as typeof import('../services/ServiceAppCleanup');
    const value = new ServiceAppCleanup.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAppCleanup', { value });
    return value;
  }

  get serviceHistory() {
    const ServiceHistory =
      require('../services/ServiceHistory') as typeof import('../services/ServiceHistory');
    const value = new ServiceHistory.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHistory', { value });
    return value;
  }

  get serviceTransaction() {
    const ServiceTransaction =
      require('../services/ServiceTransaction') as typeof import('../services/ServiceTransaction');
    const value = new ServiceTransaction.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceTransaction', { value });
    return value;
  }

  get serviceDeFi() {
    const ServiceDeFi =
      require('../services/ServiceDeFi') as typeof import('../services/ServiceDeFi');
    const value = new ServiceDeFi.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceDeFi', { value });
    return value;
  }

  get serviceScanQRCode() {
    const ServiceScanQRCode =
      require('../services/ServiceScanQRCode') as typeof import('../services/ServiceScanQRCode');
    const value = new ServiceScanQRCode.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceScanQRCode', { value });
    return value;
  }

  get serviceCloudBackup(): ILazyServiceProxy<ServiceCloudBackup> {
    return this.buildLazyService(
      'serviceCloudBackup',
      () => import('../services/ServiceCloudBackup'),
    );
  }

  get serviceCloudBackupV2() {
    const ServiceCloudBackupV2 =
      require('../services/ServiceCloudBackupV2') as typeof import('../services/ServiceCloudBackupV2');
    const value = new ServiceCloudBackupV2.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceCloudBackupV2', { value });
    return value;
  }

  get serviceLiteCardMnemonic() {
    const ServiceLiteCardMnemonic =
      require('../services/ServiceLiteCardMnemonic') as typeof import('../services/ServiceLiteCardMnemonic');
    const value = new ServiceLiteCardMnemonic.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceLiteCardMnemonic', { value });
    return value;
  }

  get serviceValidator() {
    const ServiceValidator =
      require('../services/ServiceValidator') as typeof import('../services/ServiceValidator');
    const value = new ServiceValidator.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceValidator', { value });
    return value;
  }

  get serviceNameResolver() {
    const ServiceNameResolver =
      require('../services/ServiceNameResolver') as typeof import('../services/ServiceNameResolver');
    const value = new ServiceNameResolver.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceNameResolver', { value });
    return value;
  }

  get serviceGas() {
    const ServiceGas =
      require('../services/ServiceGas') as typeof import('../services/ServiceGas');
    const value = new ServiceGas.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceGas', { value });
    return value;
  }

  get serviceDiscovery() {
    const ServiceDiscovery =
      require('../services/ServiceDiscovery') as typeof import('../services/ServiceDiscovery');
    const value = new ServiceDiscovery.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceDiscovery', { value });
    return value;
  }

  get serviceDApp() {
    const ServiceDApp =
      require('../services/ServiceDApp') as typeof import('../services/ServiceDApp');
    const value = new ServiceDApp.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceDApp', { value });
    return value;
  }

  get serviceDappSide() {
    const ServiceDappSide =
      require('../services/ServiceDappSide') as typeof import('../services/ServiceDappSide');
    const value = new ServiceDappSide.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceDappSide', { value });
    return value;
  }

  get serviceWalletConnect() {
    const Service =
      require('../services/ServiceWalletConnect') as typeof import('../services/ServiceWalletConnect');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceWalletConnect', { value });
    return value;
  }

  get serviceWalletConnectPay() {
    const Service =
      require('../services/ServiceWalletConnectPay') as typeof import('../services/ServiceWalletConnectPay');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceWalletConnectPay', { value });
    return value;
  }

  get serviceNotification() {
    const Service =
      require('../services/ServiceNotification') as typeof import('../services/ServiceNotification');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceNotification', { value });
    return value;
  }

  get serviceIdentityExit(): ILazyServiceProxy<ServiceIdentityExit> {
    return this.buildLazyService(
      'serviceIdentityExit',
      () => import('../services/ServiceIdentityExit/ServiceIdentityExit'),
    );
  }

  get servicePrime() {
    const Service =
      require('../services/ServicePrime') as typeof import('../services/ServicePrime');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePrime', { value });
    return value;
  }

  get servicePrimeFreeTrial() {
    const Service =
      require('../services/ServicePrimeFreeTrial') as typeof import('../services/ServicePrimeFreeTrial');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePrimeFreeTrial', { value });
    return value;
  }

  get servicePrimeCloudSync() {
    const Service =
      require('../services/ServicePrimeCloudSync') as typeof import('../services/ServicePrimeCloudSync');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePrimeCloudSync', { value });
    return value;
  }

  get serviceHardwarePortfolioSync() {
    const Service =
      require('../services/ServiceHardware/serviceHardwarePortfolioSync') as typeof import('../services/ServiceHardware/serviceHardwarePortfolioSync');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHardwarePortfolioSync', { value });
    return value;
  }

  get serviceKeylessCloudSync() {
    const Service =
      require('../services/ServiceKeylessCloudSync') as typeof import('../services/ServiceKeylessCloudSync');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceKeylessCloudSync', { value });
    return value;
  }

  get serviceQrWallet() {
    const Service =
      require('../services/ServiceQrWallet') as typeof import('../services/ServiceQrWallet');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceQrWallet', { value });
    return value;
  }

  get serviceAccountProfile() {
    const ServiceAccountProfile =
      require('../services/ServiceAccountProfile') as typeof import('../services/ServiceAccountProfile');
    const value = new ServiceAccountProfile.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAccountProfile', { value });
    return value;
  }

  get serviceFreshAddress() {
    const Service =
      require('../services/ServiceFreshAddress') as typeof import('../services/ServiceFreshAddress');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceFreshAddress', { value });
    return value;
  }

  get serviceBatchCreateAccount() {
    const Service =
      require('../services/ServiceBatchCreateAccount') as typeof import('../services/ServiceBatchCreateAccount');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceBatchCreateAccount', { value });
    return value;
  }

  get serviceAllNetwork() {
    const Service =
      require('../services/ServiceAllNetwork') as typeof import('../services/ServiceAllNetwork');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAllNetwork', { value });
    return value;
  }

  get serviceHardware() {
    const ServiceHardware =
      require('../services/ServiceHardware') as typeof import('../services/ServiceHardware');
    const value = new ServiceHardware.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHardware', { value });
    return value;
  }

  get serviceHardwareUI() {
    const Service =
      require('../services/ServiceHardwareUI') as typeof import('../services/ServiceHardwareUI');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHardwareUI', { value });
    return value;
  }

  get serviceThirdPartyHardware(): ServiceThirdPartyHardware {
    const Service =
      require('../services/ServiceThirdPartyHardware') as typeof import('../services/ServiceThirdPartyHardware');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceThirdPartyHardware', { value });
    return value;
  }

  get serviceFirmwareUpdate() {
    const Service =
      require('../services/ServiceFirmwareUpdate') as typeof import('../services/ServiceFirmwareUpdate');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceFirmwareUpdate', { value });
    return value;
  }

  get serviceOnboarding() {
    const Service =
      require('../services/ServiceOnboarding') as typeof import('../services/ServiceOnboarding');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceOnboarding', { value });
    return value;
  }

  get serviceAddressBook() {
    const Service =
      require('../services/ServiceAddressBook') as typeof import('../services/ServiceAddressBook');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAddressBook', { value });
    return value;
  }

  get serviceAppUpdate() {
    const ServiceAppUpdate =
      require('../services/ServiceAppUpdate') as typeof import('../services/ServiceAppUpdate');
    const value = new ServiceAppUpdate.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceAppUpdate', { value });
    return value;
  }

  get servicePendingInstallTask() {
    const ServicePendingInstallTask =
      require('../services/servicePendingInstallTask') as typeof import('../services/servicePendingInstallTask');
    const value = new ServicePendingInstallTask.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePendingInstallTask', { value });
    return value;
  }

  get serviceSpotlight() {
    const ServiceSpotlight =
      require('../services/ServiceSpotlight') as typeof import('../services/ServiceSpotlight');
    const value = new ServiceSpotlight.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceSpotlight', { value });
    return value;
  }

  get serviceMarket() {
    const ServiceMarket =
      require('../services/ServiceMarket') as typeof import('../services/ServiceMarket');
    const value = new ServiceMarket.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceMarket', { value });
    return value;
  }

  get serviceMarketV2() {
    const ServiceMarketV2 =
      require('../services/ServiceMarketV2') as typeof import('../services/ServiceMarketV2');
    const value = new ServiceMarketV2.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceMarketV2', { value });
    return value;
  }

  get serviceMarketWS() {
    const ServiceMarketWS =
      require('../services/ServiceMarketWS') as typeof import('../services/ServiceMarketWS');
    const value = new ServiceMarketWS.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceMarketWS', { value });
    return value;
  }

  get serviceE2E() {
    const Service =
      require('../services/ServiceE2E') as typeof import('../services/ServiceE2E');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceE2E', { value });
    return value;
  }

  get serviceLightning() {
    const Service =
      require('../services/ServiceLightning') as typeof import('../services/ServiceLightning');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceLightning', { value });
    return value;
  }

  get serviceStarknetPrivacy(): ILazyServiceProxy<ServiceStarknetPrivacy> {
    let loadedService: ServiceStarknetPrivacy | undefined;
    let loadingPromise: Promise<ServiceStarknetPrivacy> | undefined;
    const value = createLazyServiceProxy<
      ServiceStarknetPrivacy,
      Pick<
        ServiceStarknetPrivacy,
        'clearViewingKeyCache' | 'invalidatePendingAuthorizations'
      >
    >({
      serviceName: 'serviceStarknetPrivacy',
      loader: () => {
        loadingPromise = import('../services/ServiceStarknetPrivacy')
          .then(({ default: Service }) => {
            const instance = new Service({
              backgroundApi: this,
            });
            loadedService = instance;
            return instance;
          })
          .catch((error: unknown) => {
            loadingPromise = undefined;
            throw error;
          });
        return loadingPromise;
      },
      createImmediateMembers: () => ({
        // Skip loading the lazy privacy chunk on lock/timeout when the service
        // was never loaded, while still clearing synchronously once loaded.
        invalidatePendingAuthorizations: () => {
          if (loadedService) {
            loadedService.invalidatePendingAuthorizations();
            return;
          }
          if (loadingPromise) {
            void loadingPromise.then(
              (service) => service.invalidatePendingAuthorizations(),
              () => undefined,
            );
          }
        },
        clearViewingKeyCache: () => {
          if (loadedService) {
            return loadedService.clearViewingKeyCache();
          }
          if (loadingPromise) {
            return loadingPromise.then(
              (service) => service.clearViewingKeyCache(),
              () => undefined,
            );
          }
          return Promise.resolve();
        },
      }),
    });
    Object.defineProperty(this, 'serviceStarknetPrivacy', { value });
    return value;
  }

  get serviceLogger() {
    const Service =
      require('../services/ServiceLogger') as typeof import('../services/ServiceLogger');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceLogger', { value });
    return value;
  }

  get serviceContextMenu() {
    const ServiceContextMenu =
      require('../services/ServiceContextMenu') as typeof import('../services/ServiceContextMenu');
    const value = new ServiceContextMenu.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceContextMenu', { value });
    return value;
  }

  get serviceBulkSend() {
    const ServiceBulkSend =
      require('../services/ServiceBulkSend') as typeof import('../services/ServiceBulkSend');
    const value = new ServiceBulkSend.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceBulkSend', { value });
    return value;
  }

  get serviceFiatCrypto() {
    const ServiceFiatCrypto =
      require('../services/ServiceFiatCrypto') as typeof import('../services/ServiceFiatCrypto');
    const value = new ServiceFiatCrypto.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceFiatCrypto', { value });
    return value;
  }

  get serviceSignature() {
    const ServiceSignature =
      require('../services/ServiceSignature') as typeof import('../services/ServiceSignature');
    const value = new ServiceSignature.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceSignature', { value });
    return value;
  }

  get serviceNostr() {
    const ServiceNostr =
      require('../services/ServiceNostr') as typeof import('../services/ServiceNostr');
    const value = new ServiceNostr.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceNostr', { value });
    return value;
  }

  get serviceUniversalSearch() {
    const ServiceUniversalSearch =
      require('../services/ServiceUniversalSearch') as typeof import('../services/ServiceUniversalSearch');
    const value = new ServiceUniversalSearch.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceUniversalSearch', { value });
    return value;
  }

  get serviceStaking(): ILazyServiceProxy<ServiceStaking> {
    return this.buildLazyService(
      'serviceStaking',
      () => import('../services/ServiceStaking'),
    );
  }

  get serviceExplorer() {
    const ServiceExplorer =
      require('../services/ServiceExplorer') as typeof import('../services/ServiceExplorer');
    const value = new ServiceExplorer.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceExplorer', { value });
    return value;
  }

  get serviceCustomToken() {
    const ServiceCustomToken =
      require('../services/ServiceCustomToken') as typeof import('../services/ServiceCustomToken');
    const value = new ServiceCustomToken.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceCustomToken', { value });
    return value;
  }

  get serviceCustomRpc() {
    const ServiceCustomRpc =
      require('../services/ServiceCustomRpc') as typeof import('../services/ServiceCustomRpc');
    const value = new ServiceCustomRpc.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceCustomRpc', { value });
    return value;
  }

  get servicePrivacyChain() {
    const ServicePrivacyChain =
      require('../services/ServicePrivacyChain') as typeof import('../services/ServicePrivacyChain');
    const value = new ServicePrivacyChain.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePrivacyChain', { value });
    return value;
  }

  get serviceSignatureConfirm() {
    const ServiceSignatureConfirm =
      require('../services/ServiceSignatureConfirm') as typeof import('../services/ServiceSignatureConfirm');
    const value = new ServiceSignatureConfirm.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceSignatureConfirm', { value });
    return value;
  }

  get serviceMasterPassword() {
    const ServiceMasterPassword =
      require('../services/ServiceMasterPassword') as typeof import('../services/ServiceMasterPassword');
    const value = new ServiceMasterPassword.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceMasterPassword', { value });
    return value;
  }

  get serviceReferralCode() {
    const ServiceReferralCode =
      require('../services/ServiceReferralCode') as typeof import('../services/ServiceReferralCode');
    const value = new ServiceReferralCode.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceReferralCode', { value });
    return value;
  }

  get serviceDBBackup() {
    const ServiceDBBackup =
      require('../services/ServiceDBBackup') as typeof import('../services/ServiceDBBackup');
    const value = new ServiceDBBackup.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceDBBackup', { value });
    return value;
  }

  get servicePrimeTransfer() {
    const ServicePrimeTransfer =
      require('../services/ServicePrimeTransfer') as typeof import('../services/ServicePrimeTransfer');
    const value = new ServicePrimeTransfer.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'servicePrimeTransfer', { value });
    return value;
  }

  // Only pages with chart layouts use it; it loads with them, not at startup.
  get serviceTradingViewNativeLayouts(): ILazyServiceProxy<ServiceTradingViewNativeLayouts> {
    return this.buildLazyService(
      'serviceTradingViewNativeLayouts',
      () => import('../services/ServiceTradingViewNativeLayouts'),
    );
  }

  get serviceWalletBanner() {
    const ServiceWalletBanner =
      require('../services/ServiceWalletBanner') as typeof import('../services/ServiceWalletBanner');
    const value = new ServiceWalletBanner.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceWalletBanner', { value });
    return value;
  }

  get serviceWalletStatus() {
    const ServiceWalletStatus =
      require('../services/ServiceWalletStatus') as typeof import('../services/ServiceWalletStatus');
    const value = new ServiceWalletStatus.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceWalletStatus', { value });
    return value;
  }

  get serviceApproval() {
    const ServiceApproval =
      require('../services/ServiceApproval') as typeof import('../services/ServiceApproval');
    const value = new ServiceApproval.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceApproval', { value });
    return value;
  }

  get serviceInternalSignAndVerify() {
    const ServiceInternalSignAndVerify =
      require('../services/ServiceInternalSignAndVerify') as typeof import('../services/ServiceInternalSignAndVerify');
    const value = new ServiceInternalSignAndVerify.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceInternalSignAndVerify', { value });
    return value;
  }

  get serviceHyperliquid() {
    const Service =
      require('../services/ServiceHyperLiquid/ServiceHyperliquid') as typeof import('../services/ServiceHyperLiquid/ServiceHyperliquid');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHyperliquid', { value });
    return value;
  }

  get serviceHyperliquidCache(): ServiceHyperliquidCache {
    const Service =
      require('../services/ServiceHyperLiquid/ServiceHyperliquidCache') as typeof import('../services/ServiceHyperLiquid/ServiceHyperliquidCache');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHyperliquidCache', { value });
    return value;
  }

  get serviceHyperliquidExchange(): ServiceHyperliquidExchange {
    const Service =
      require('../services/ServiceHyperLiquid/ServiceHyperliquidExchange') as typeof import('../services/ServiceHyperLiquid/ServiceHyperliquidExchange');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHyperliquidExchange', { value });
    return value;
  }

  get serviceHyperliquidReferral(): ServiceHyperliquidReferral {
    const Service =
      require('../services/ServiceHyperLiquid/ServiceHyperliquidReferral') as typeof import('../services/ServiceHyperLiquid/ServiceHyperliquidReferral');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHyperliquidReferral', { value });
    return value;
  }

  get serviceHyperliquidWallet(): ServiceHyperliquidWallet {
    const Service =
      require('../services/ServiceHyperLiquid/ServiceHyperliquidWallet') as typeof import('../services/ServiceHyperLiquid/ServiceHyperliquidWallet');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHyperliquidWallet', { value });
    return value;
  }

  get serviceHyperliquidSubscription(): ServiceHyperliquidSubscription {
    const Service =
      require('../services/ServiceHyperLiquid/ServiceHyperliquidSubscription') as typeof import('../services/ServiceHyperLiquid/ServiceHyperliquidSubscription');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceHyperliquidSubscription', { value });
    return value;
  }

  get serviceKeylessWallet() {
    const Service =
      require('../services/ServiceKeylessWallet/ServiceKeylessWallet') as typeof import('../services/ServiceKeylessWallet/ServiceKeylessWallet');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceKeylessWallet', { value });
    return value;
  }

  get serviceIpTable() {
    const ServiceIpTable =
      require('../services/ServiceIpTable') as typeof import('../services/ServiceIpTable');
    const value = new ServiceIpTable.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceIpTable', { value });
    return value;
  }

  get serviceNetworkDoctor() {
    const ServiceNetworkDoctor =
      require('../services/ServiceNetworkDoctor') as typeof import('../services/ServiceNetworkDoctor');
    const value = new ServiceNetworkDoctor.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceNetworkDoctor', { value });
    return value;
  }

  get serviceOneKeyID() {
    const Service =
      require('../services/ServiceOneKeyID') as typeof import('../services/ServiceOneKeyID');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceOneKeyID', { value });
    return value;
  }

  get serviceRookieGuide() {
    const Service =
      require('../services/ServiceRookieGuide') as typeof import('../services/ServiceRookieGuide');
    const value = new Service.default({
      backgroundApi: this,
    });
    Object.defineProperty(this, 'serviceRookieGuide', { value });
    return value;
  }
}
export default BackgroundApi;
