import { consts } from '@onekeyfe/cross-inpage-provider-core';
import { flatten, groupBy, isEqual, keyBy, uniqBy } from 'lodash';
import semver from 'semver';

import {
  isTaprootAddress,
  isTaprootPath,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
// oxlint-disable-next-line no-restricted-imports -- legacy upward import; do not add new @onekeyhq/kit imports
import type { IAccountSelectorAvailableNetworksMap } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  IMPL_BTC,
  IMPL_EVM,
  IMPL_LTC,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { ETranslations, ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import {
  getDefaultLocale,
  getLocaleMessages,
} from '@onekeyhq/shared/src/locale/getDefaultLocale';
import systemLocaleUtils from '@onekeyhq/shared/src/locale/systemLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  buildAggregateTokenListMapKeyForTokenList,
  buildAggregateTokenMapKeyForAggregateConfig,
  buildHomeDefaultTokenMapKey,
  sortTokensByOrder,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  EHardwareTransportType,
  ICurrencyItem,
  IServerNetwork,
} from '@onekeyhq/shared/types';
import type { EAlignPrimaryAccountMode } from '@onekeyhq/shared/types/dappConnection';
import type { IApiClientResponse } from '@onekeyhq/shared/types/endpoint';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IKytIntroClaimResult,
  IKytSupportedAsset,
  IReceiveKytIntroEntryPoint,
} from '@onekeyhq/shared/types/kyt';
import {
  type ILinkConfigItem,
  type ILinkConfigSlot,
  asLinkConfigItems,
} from '@onekeyhq/shared/types/linkConfig';
import type {
  IClearCacheOnAppState,
  IEarnClientFeature,
  IEarnClientFeatures,
  IFetchWalletConfigResp,
  IKeylessSunsetConfig,
  ITermsConsentPrompt,
  ITermsConsentSource,
} from '@onekeyhq/shared/types/setting';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';
import type {
  IAccountToken,
  IAggregateToken,
  IHomeDefaultToken,
} from '@onekeyhq/shared/types/token';

import {
  appUpdatePersistAtom,
  currencyPersistAtom,
  desktopBluetoothAtom,
} from '../states/jotai/atoms';
import { devSettingsPersistAtom } from '../states/jotai/atoms/devSettings';
import { primePersistAtom } from '../states/jotai/atoms/prime';
import {
  inscriptionProtectionControlPersistAtom,
  settingsFiatPaySiteWhitelistPersistAtom,
  settingsLastActivityAtom,
  settingsPersistAtom,
  termsConsentPersistAtom,
} from '../states/jotai/atoms/settings';
import { jotaiDefaultStore } from '../states/jotai/utils/jotaiDefaultStore';
import {
  isKeylessSunset,
  isValidKeylessSunsetPhase,
  resolveKeylessSunsetConfig,
} from '../utils/keylessSunset';

import ServiceBase from './ServiceBase';
import { KytIntroPromptClaimManager } from './ServiceSetting/kytIntroPromptClaim';
import {
  TERMS_CONSENT_ACCEPT_PATH,
  TERMS_CONSENT_SETTING_KEY,
  hasTermsConsentDialogAsked,
  resolveTermsConsentPrompt,
} from './ServiceSetting/termsConsent';

import type { ISimpleDBAppStatus } from '../dbs/simple/entity/SimpleDbEntityAppStatus';
import type ProviderApiPrivate from '../providers/ProviderApiPrivate';
import type { IDesktopBluetoothAtom } from '../states/jotai/atoms';
import type { INewBrowserTabPosition } from '../states/jotai/atoms/settings';

export type IAccountDerivationConfigItem = {
  num: number;
  title: string;
  icon?: string;
  defaultNetworkId: string;
};

const INSCRIPTION_PROTECTION_SETTING_KEY = 'BTC_INSCRIPTION_PROTECTION_ENABLED';
const KEYLESS_SUNSET_CONFIG_SETTING_KEY = 'KEYLESS_SUNSET_CONFIG';
const EARN_CLIENT_FEATURES_SETTING_KEY = 'EARN_CLIENT_FEATURES';
const EARN_CLIENT_FEATURE_KEYS: IEarnClientFeature[] = [
  'portfolioEarnings',
  'sponsorEligibility',
  'apyHistoryRange',
  'withdrawWaysPreview',
];

function parseInscriptionProtectionServerEnabled(
  value: string,
): boolean | undefined {
  try {
    const parsed = JSON.parse(value) as { value?: unknown };
    return typeof parsed?.value === 'boolean' ? parsed.value : undefined;
  } catch {
    return undefined;
  }
}

export function parseKeylessSunsetConfig(
  value?: string,
): IKeylessSunsetConfig | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as {
      phase?: unknown;
      sunsetTimestamp?: unknown;
    };
    if (!isValidKeylessSunsetPhase(parsed?.phase)) {
      return undefined;
    }
    const { phase, sunsetTimestamp } = parsed;
    if (sunsetTimestamp === undefined) return { phase };
    if (
      typeof sunsetTimestamp !== 'number' ||
      !Number.isFinite(sunsetTimestamp) ||
      sunsetTimestamp <= 0
    ) {
      return undefined;
    }
    return { phase, sunsetTimestamp };
  } catch {
    return undefined;
  }
}

// Strict: only a JSON object whose flag is exactly `true` turns that feature
// on, since a feature switched on too early calls an endpoint that may not
// exist yet. Unknown keys are ignored.
function parseEarnClientFeatures(
  value: string | undefined,
): IEarnClientFeatures {
  const features: IEarnClientFeatures = {
    portfolioEarnings: false,
    sponsorEligibility: false,
    apyHistoryRange: false,
    withdrawWaysPreview: false,
  };
  if (!value) {
    return features;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    defaultLogger.staking.page.workflowDiagnostic(
      {
        flow: 'earn',
        step: 'parseEarnClientFeatures',
        reason: 'invalidJson',
      },
      error,
    );
    return features;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    let valueType: string = typeof parsed;
    if (parsed === null) {
      valueType = 'null';
    } else if (Array.isArray(parsed)) {
      valueType = 'array';
    }
    defaultLogger.staking.page.workflowDiagnostic({
      flow: 'earn',
      step: 'parseEarnClientFeatures',
      reason: `invalidShape:${valueType}`,
    });
    return features;
  }
  const flags = parsed as Partial<Record<IEarnClientFeature, unknown>>;
  for (const key of EARN_CLIENT_FEATURE_KEYS) {
    features[key] = flags[key] === true;
  }
  return features;
}

@backgroundClass()
class ServiceSetting extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  _fetchWalletConfigControllers: AbortController[] = [];

  private readonly kytIntroPromptClaimManager = new KytIntroPromptClaimManager(
    this.backgroundApi.simpleDb.appStatus,
  );

  @backgroundMethod()
  async refreshLocaleMessages() {
    const locale = await this.getCurrentLocale();
    const messages = await getLocaleMessages(locale);
    appLocale.setLocale(locale, messages as any);
    void this.backgroundApi.serviceLiveActivity
      .refreshLanguage()
      .catch((error: unknown) => {
        defaultLogger.setting.page.consoleError(
          'Live Activity language refresh failed',
          {
            errorType: error instanceof Error ? error.name : 'UnknownError',
          },
        );
      });
  }

  @backgroundMethod()
  public async setTheme(theme: 'light' | 'dark' | 'system') {
    const currentSettings = await settingsPersistAtom.get();
    if (currentSettings.theme === theme) {
      return;
    }
    await settingsPersistAtom.set((prev) => ({ ...prev, theme }));
  }

  @backgroundMethod()
  public async setLocale(locale: ILocaleSymbol) {
    const currentSettings = await settingsPersistAtom.get();
    if (currentSettings.locale === locale) {
      return;
    }
    await settingsPersistAtom.set((prev) => ({ ...prev, locale }));
    await this.refreshLocaleMessages();
    // clear i18nText cache
    await this.backgroundApi.serviceReferralCode.resetPostConfig();
  }

  @backgroundMethod()
  public async getCurrentLocale() {
    const { locale } = await settingsPersistAtom.get();

    if (locale === 'system') {
      return getDefaultLocale();
    }

    return locale;
  }

  @backgroundMethod()
  public async getInstanceId() {
    const { instanceId } = await settingsPersistAtom.get();
    return instanceId;
  }

  @backgroundMethod()
  public async resetInstanceId() {
    const newInstanceId = generateUUID();
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      instanceId: newInstanceId,
    }));
    return newInstanceId;
  }

  @backgroundMethod()
  public async getIsEnableTransferAllowList() {
    const { transferAllowList } = await settingsPersistAtom.get();
    return transferAllowList ?? false;
  }

  @backgroundMethod()
  public async setIsEnableTransferAllowList(value: boolean) {
    // await this.backgroundApi.servicePassword.promptPasswordVerify({
    //   reason: EReasonForNeedPassword.Security,
    // });
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      transferAllowList: value,
    }));
  }

  @backgroundMethod()
  public async setProtectCreateTransaction(value: boolean) {
    // await this.backgroundApi.servicePassword.promptPasswordVerify({
    //   reason: EReasonForNeedPassword.Security,
    // });
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      protectCreateTransaction: value,
      isProtectCreateTransactionConfigured: true,
    }));
  }

  @backgroundMethod()
  public async setProtectCreateOrRemoveWallet(value: boolean) {
    // await this.backgroundApi.servicePassword.promptPasswordVerify({
    //   reason: EReasonForNeedPassword.Security,
    // });
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      protectCreateOrRemoveWallet: value,
      isProtectCreateOrRemoveWalletConfigured: true,
    }));
  }

  @backgroundMethod()
  public async setBiologyAuthSwitchOn(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      isBiologyAuthSwitchOn: value,
      isBiologyAuthConfigured: true,
    }));
  }

  @backgroundMethod()
  public async getBiologyAuthSwitchOn() {
    const { isBiologyAuthSwitchOn } = await settingsPersistAtom.get();
    return isBiologyAuthSwitchOn;
  }

  @backgroundMethod()
  public async setSpendDustUTXO(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      spendDustUTXO: value,
    }));
  }

  @backgroundMethod()
  public async refreshLastActivity() {
    if (resetUtils.getIsResetting()) {
      return;
    }
    await settingsLastActivityAtom.set((prev) => ({
      ...prev,
      time: Date.now(),
    }));
  }

  _getCurrencyMap = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const res = await client.get<{ data: Record<string, ICurrencyItem> }>(
        '/utility/v1/currency/exchange-rates/map',
      );
      return res.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 10 }),
    },
  );

  @backgroundMethod()
  public async initSystemLocale() {
    if (!platformEnv.isExtensionBackground) return;
    await systemLocaleUtils.initSystemLocale();
    getDefaultLocale.clear();
  }

  @backgroundMethod()
  public async getCurrencyMap() {
    return this._getCurrencyMap();
  }

  @backgroundMethod()
  public async fetchCurrencyList() {
    const currencyMap = await this._getCurrencyMap();
    await currencyPersistAtom.set({
      currencyMap,
    });
    // Lazy import keeps the reconcile helper out of the native background
    // startup graph (Startup Graph Budget check).
    const { reconcileCurrencyInfoSymbolSnapshot } =
      await import('./utils/currencySymbolSyncUtils');
    await reconcileCurrencyInfoSymbolSnapshot({ currencyMap });
  }

  @backgroundMethod()
  public async setCurrency(currencyInfo: { id: string; symbol: string }) {
    const currentSettings = await settingsPersistAtom.get();
    if (isEqual(currentSettings.currencyInfo, currencyInfo)) {
      return;
    }
    if (currentSettings.currencyInfo.id !== currencyInfo.id) {
      // Cached history rows carry fiat values in the currency being left;
      // record it before the switch so they are converted, not relabelled.
      try {
        await this.backgroundApi.simpleDb.localHistory.stampUnknownFiatCurrency(
          { fiatCurrency: currentSettings.currencyInfo.id },
        );
      } catch {
        // best-effort
      }
    }
    await settingsPersistAtom.set((prev) => ({ ...prev, currencyInfo }));
    // Refresh the rate map before the token-list refresh — otherwise the
    // resulting fetchAccountTokens may see the new currency missing from
    // currencyMap and tag the cache with the request currency instead of USD.
    try {
      await this.fetchCurrencyList();
    } catch {
      // best-effort
    }
    await this.backgroundApi.serviceStaking.resetEarnCache();
    appEventBus.emit(EAppEventBusNames.RefreshTokenList, undefined);
  }

  @backgroundMethod()
  @toastIfError()
  public async clearCacheOnApp(values: IClearCacheOnAppState) {
    if (values.tokenAndNFT) {
      // clear token and nft (runtime caches first so stale snapshots cannot
      // serve cleared balances before the next home refresh completes)
      await this.backgroundApi.serviceToken.clearAccountTokensRuntimeCache();
      await this.backgroundApi.simpleDb.localTokens.clearRawData();
      await this.backgroundApi.simpleDb.aggregateToken.clearRawData();
      await this.backgroundApi.simpleDb.localNFTs.clearRawData();
      await this.backgroundApi.serviceStaking.resetEarnCache();
      await this.backgroundApi.simpleDb.earnExtra.clearPageBannerListCache();
    }
    if (values.transactionHistory) {
      // clear transaction history
      await this.backgroundApi.simpleDb.localHistory.clearRawData();
      await this.backgroundApi.simpleDb.addressInfo.clearRawData();
      await this.backgroundApi.simpleDb.transferRecipientsCache.clear();
      appEventBus.emit(EAppEventBusNames.RefreshHistoryList, undefined);
    }
    if (values.tokenAndNFT || values.transactionHistory) {
      // Only saved balances and in-memory copies: scan data is not cache, clearing it means a rescan from the birthday.
      await this.backgroundApi.servicePrivacyChain.clearLocalWalletCaches();
    }
    if (values.swapHistory) {
      // clear swap history
      await this.backgroundApi.serviceSwap.cleanSwapHistoryItems();
    }
    if (values.browserCache) {
      await this.backgroundApi.serviceDiscovery.clearCache();
    }
    let appUpdateCacheSkipped = false;
    if (values.appUpdateCache) {
      const updateResult =
        await this.backgroundApi.serviceAppUpdate.clearCache();
      appUpdateCacheSkipped = updateResult?.cleared === false;
      if (!appUpdateCacheSkipped) {
        await this.backgroundApi.simpleDb.ipTable.clearRawData();
      }
    }
    if (values.browserHistory) {
      // clear Browser History, Bookmarks, Pins
      await this.backgroundApi.simpleDb.browserTabs.clearRawData();
      await this.backgroundApi.simpleDb.browserHistory.clearRawData();
      await this.backgroundApi.simpleDb.browserBookmarks.clearRawData();
      await this.backgroundApi.simpleDb.browserRiskWhiteList.clearRawData();
      this.backgroundApi.serviceDiscovery._isUrlExistInRiskWhiteList.clear();
      this.backgroundApi.serviceDiscovery._clearDiscoveryHomeBookmarksSwr({
        refreshMountedViews: true,
      });
    }
    if (values.connectSites) {
      // clear connect sites
      await this.backgroundApi.serviceDApp.disconnectAllWebsites();
    }
    if (values.signatureRecord) {
      // clear signature record
      await this.backgroundApi.serviceSignature.deleteAllSignatureRecords();
    }
    if (values.customToken) {
      await this.backgroundApi.simpleDb.customTokens.clearRawData();
    }
    if (values.customRpc) {
      await this.backgroundApi.simpleDb.customRpc.clearRawData();
    }
    if (values.customNetworkFee) {
      await this.backgroundApi.simpleDb.feeInfo.clearCustomFeeInfo();
    }
    if (values.serverNetworks) {
      await this.backgroundApi.simpleDb.serverNetwork.clearRawData();
      await this.backgroundApi.simpleDb.recentNetworks.clearRawData();
    }
    if (values.tokenAndNFT) {
      // Reads during cleanup may have repopulated Home with old custom tokens.
      await this.backgroundApi.serviceToken.clearAccountTokensRuntimeCache();
      appEventBus.emit(EAppEventBusNames.RefreshTokenList, undefined);
    }
    if (values.perpsData) {
      // Recovery exit for a perp record IndexedDB can no longer read. Runtime
      // cache first so in-flight fetches cannot write stale data back.
      await this.backgroundApi.serviceWebviewPerp.clearPerpsDepositTokenListRuntimeCache();
      await this.backgroundApi.simpleDb.perp.clearRawData();
    }
    // This is an account-level logout and intentionally runs after the pure
    // cache operations so a failure cannot prevent the selected cache clears.
    if (values.oneKeyId) {
      await this.backgroundApi.servicePrime.clearOneKeyIdLocalAuthCache();
    }
    defaultLogger.setting.page.clearData({ action: 'Cache' });
    return { appUpdateCacheSkipped };
  }

  @backgroundMethod()
  public async clearPendingTransaction(params?: {
    selectedAccount?: {
      networkId: string;
      accountId?: string;
      indexedAccountId?: string;
    };
  }) {
    await this.backgroundApi.serviceHistory.clearLocalHistoryPendingTxs();
    await this.backgroundApi.serviceSwap.cleanSwapHistoryItems([
      ESwapTxHistoryStatus.CANCELING,
      ESwapTxHistoryStatus.PENDING,
    ]);
    if (params?.selectedAccount) {
      try {
        await this.backgroundApi.servicePrivacyChain.clearSelectedAccountLocalWalletPendingSends(
          params.selectedAccount,
        );
      } catch (error) {
        console.error('Failed to clear local wallet pending sends:', error);
      }
    }
    defaultLogger.setting.page.clearData({ action: 'Pending txn' });
  }

  @backgroundMethod()
  public async getAccountDerivationConfig() {
    const { serviceNetwork } = this.backgroundApi;
    const allNetworks =
      await this.backgroundApi.serviceNetwork.getAllNetworks();
    let { networks } = allNetworks;
    const mainNetworks = networks.filter((o) => !o.isTestnet);

    const networkGroup = groupBy(mainNetworks, (item) => item.impl);
    networks = flatten(Object.values(networkGroup).map((o) => o[0]));

    const networksVaultSettings = await Promise.all(
      networks.map((o) => serviceNetwork.getVaultSettings({ networkId: o.id })),
    );

    if (networksVaultSettings.length !== networks.length) {
      throw new OneKeyLocalError('failed to get account derivation config');
    }

    networks = networks.filter((o, i) => {
      const vaultSettings = networksVaultSettings[i];
      return Object.values(vaultSettings.accountDeriveInfo).length > 1;
    });

    const toppedImpl = [IMPL_EVM, IMPL_BTC, IMPL_LTC].reduce(
      (result, o, index) => {
        result[o] = index;
        return result;
      },
      {} as Record<string, number>,
    );

    const topped: IServerNetwork[] = [];
    const bottomed: IServerNetwork[] = [];

    for (let i = 0; i < networks.length; i += 1) {
      const network = networks[i];
      if (toppedImpl[network.impl] !== undefined) {
        topped.push(network);
      } else {
        bottomed.push(network);
      }
    }

    topped.sort(
      (a, b) => (toppedImpl[a.impl] ?? 0) - (toppedImpl[b.impl] ?? 0),
    );

    networks = [...topped, ...bottomed];

    const config: IAccountDerivationConfigItem[] = networks.map(
      (network, i) => ({
        num: i,
        title: network.impl === IMPL_EVM ? 'EVM' : network.name,
        icon: network?.logoURI,
        defaultNetworkId: network.id,
      }),
    );

    // const config: IAccountDerivationConfigItem[] = [];

    const tbtc = allNetworks.networks.find(
      (n) => n.id === getNetworkIdsMap().tbtc,
    );

    if (platformEnv.isDev && tbtc) {
      config.push({
        num: 10_000,
        title: 'Test Bitcoin',
        icon: tbtc?.logoURI,
        defaultNetworkId: getNetworkIdsMap().tbtc,
      });
    }
    const data = {
      enabledNum: config.map((o) => o.num),
      availableNetworksMap: config.reduce((result, item) => {
        result[item.num] = {
          defaultNetworkId: item.defaultNetworkId,
        };
        return result;
      }, {} as IAccountSelectorAvailableNetworksMap),
      items: config,
    };
    return data;
  }

  @backgroundMethod()
  public async addConfirmedRiskTokens(tokens: string[]) {
    await this.backgroundApi.simpleDb.riskyTokens.addConfirmedRiskTokens(
      tokens,
    );
  }

  @backgroundMethod()
  public async checkConfirmedRiskToken(tokenId: string) {
    const confirmedRiskTokens =
      await this.backgroundApi.simpleDb.riskyTokens.getConfirmedRiskTokens();
    return confirmedRiskTokens.includes(tokenId);
  }

  @backgroundMethod()
  public async fetchReviewControl() {
    const isReviewControlEnv = platformEnv.isAppleStoreEnv || platformEnv.isMas;
    if (isReviewControlEnv) {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const key = platformEnv.isAppleStoreEnv
        ? 'Intelligent_Diligent_Resourceful_Capable'
        : 'Mindful_Driven_Responsible_Curious';
      const response = await client.get<{
        data: { value: string; key: string }[];
      }>('/utility/v1/setting', {
        params: {
          key,
        },
      });
      const data = response.data.data;
      let show = true;
      if (data.length === 1 && data[0].key === key) {
        const reviewVersion = data[0].value;
        const clientVersion = platformEnv.version;
        if (reviewVersion && clientVersion) {
          show = semver.lte(clientVersion, reviewVersion);
        }
      }
      await settingsPersistAtom.set((prev) => ({
        ...prev,
        reviewControl: show,
      }));
    }
  }

  private async fetchUtilitySettingValue(key: string) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      data: { value: string; key: string }[];
    }>('/utility/v1/setting', {
      params: {
        key,
      },
    });
    return response.data.data.find((item) => item.key === key)?.value;
  }

  public async fetchJPushCountryCodeOverride() {
    return this.fetchUtilitySettingValue('jpushCountryCodeOverride');
  }

  private _fetchInscriptionProtectionControl = memoizee(
    async () => {
      const value = await this.fetchUtilitySettingValue(
        INSCRIPTION_PROTECTION_SETTING_KEY,
      );
      const serverEnabled =
        value === undefined
          ? undefined
          : parseInscriptionProtectionServerEnabled(value);
      if (serverEnabled === undefined) {
        throw new OneKeyLocalError(
          'Invalid inscription protection control response',
        );
      }
      await inscriptionProtectionControlPersistAtom.set(() => ({
        enabled: serverEnabled,
      }));
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  public async fetchInscriptionProtectionControl({
    forceRefresh,
  }: {
    forceRefresh?: boolean;
  } = {}) {
    if (forceRefresh) {
      void this._fetchInscriptionProtectionControl.clear();
    }
    try {
      await this._fetchInscriptionProtectionControl();
    } catch (error) {
      void this._fetchInscriptionProtectionControl.clear();
      defaultLogger.setting.page.consoleError(
        'fetchInscriptionProtectionControl error',
        error instanceof Error ? error.message : 'Unknown error',
      );
    }
  }

  private keylessSunsetGeneration = 0;

  private _fetchKeylessSunsetConfig = memoizee(
    async (generation: number) => {
      const parsed = parseKeylessSunsetConfig(
        await this.fetchUtilitySettingValue(KEYLESS_SUNSET_CONFIG_SETTING_KEY),
      );
      if (generation !== this.keylessSunsetGeneration) return;
      if (parsed === undefined) {
        throw new OneKeyLocalError('Invalid keyless sunset config response');
      }
      await settingsPersistAtom.set((prev) =>
        generation === this.keylessSunsetGeneration
          ? { ...prev, keylessSunsetConfig: parsed }
          : prev,
      );
      if (
        generation === this.keylessSunsetGeneration &&
        isKeylessSunset(parsed.phase)
      ) {
        void this.backgroundApi.serviceKeylessCloudSync
          ?.disableSoftwareKeylessCloudSyncIfSunset?.()
          .catch(() => undefined);
      }
      return parsed;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  public async fetchKeylessSunsetConfig({
    forceRefresh,
  }: {
    forceRefresh?: boolean;
  } = {}) {
    if (forceRefresh) {
      this.keylessSunsetGeneration += 1;
      void this._fetchKeylessSunsetConfig.clear();
    }
    const generation = this.keylessSunsetGeneration;
    try {
      await this._fetchKeylessSunsetConfig(generation);
    } catch (error) {
      if (generation !== this.keylessSunsetGeneration) return;
      void this._fetchKeylessSunsetConfig.clear();
      defaultLogger.setting.page.consoleError(
        'fetchKeylessSunsetConfig error',
        error instanceof Error ? error.message : 'Unknown error',
      );
    }
  }

  @backgroundMethod()
  public async getEffectiveKeylessSunsetConfig(): Promise<IKeylessSunsetConfig> {
    const [settings, devSettings] = await Promise.all([
      settingsPersistAtom.get(),
      devSettingsPersistAtom.get(),
    ]);
    return resolveKeylessSunsetConfig(
      settings?.keylessSunsetConfig,
      devSettings,
    );
  }

  // BG commit guards must first await getEffectiveKeylessSunsetConfig to
  // hydrate both atoms, then read them without yielding before commit.
  getEffectiveKeylessSunsetConfigSync(): IKeylessSunsetConfig {
    return resolveKeylessSunsetConfig(
      jotaiDefaultStore.get(settingsPersistAtom.atom())?.keylessSunsetConfig,
      jotaiDefaultStore.get(devSettingsPersistAtom.atom()),
    );
  }

  private _fetchEarnClientFeatures = memoizee(
    async () =>
      parseEarnClientFeatures(
        await this.fetchUtilitySettingValue(EARN_CLIENT_FEATURES_SETTING_KEY),
      ),
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  // Kept in this runtime's memory only: background services gate requests on
  // it, and a failed read answers "all off" and is retried on the next call.
  @backgroundMethod()
  public async getEarnClientFeatures(): Promise<IEarnClientFeatures> {
    try {
      return await this._fetchEarnClientFeatures();
    } catch (error) {
      void this._fetchEarnClientFeatures.clear();
      defaultLogger.setting.page.consoleError(
        'getEarnClientFeatures error',
        error instanceof Error ? error.message : 'Unknown error',
      );
      return parseEarnClientFeatures(undefined);
    }
  }

  private _fetchTermsConsentVersion = memoizee(
    async () => {
      const value = await this.fetchUtilitySettingValue(
        TERMS_CONSENT_SETTING_KEY,
      );
      return value?.trim() || undefined;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  // `fallback` answers when the server can't be reached, which unlike an empty
  // value doesn't mean the version was withdrawn.
  private async getTermsConsentRequiredVersion(fallback?: string) {
    try {
      return await this._fetchTermsConsentVersion();
    } catch (error) {
      void this._fetchTermsConsentVersion.clear();
      // Without the server value nothing is shown: until users agree, the
      // terms they accepted before keep applying.
      defaultLogger.setting.page.consoleError(
        'fetchTermsConsentVersion error',
        error instanceof Error ? error.message : 'Unknown error',
      );
      return fallback;
    }
  }

  // Settles once the latest acceptance is stored or has failed. Checks wait
  // for it, so Enter wallet right after agreeing on the ready page, or a quick
  // unlock after Agree, doesn't ask again, and a second tap uploads nothing.
  private termsConsentAccepting: Promise<void> = Promise.resolve();

  // The version this install still has to accept, for the ready page's notice.
  // None once the dialog has asked about it: the dialog takes that answer.
  @backgroundMethod()
  public async getTermsConsentPendingVersion() {
    await this.termsConsentAccepting;
    const requiredVersion = await this.getTermsConsentRequiredVersion();
    const state = await termsConsentPersistAtom.get();
    if (
      !requiredVersion ||
      requiredVersion === state.acceptedVersion ||
      hasTermsConsentDialogAsked(state, requiredVersion)
    ) {
      return undefined;
    }
    return requiredVersion;
  }

  @backgroundMethod()
  public async getTermsConsentPrompt(): Promise<
    ITermsConsentPrompt | undefined
  > {
    await this.termsConsentAccepting;
    // New users accept on Get Started instead, so they skip the request too.
    const { isOnboardingDone } =
      await this.backgroundApi.serviceOnboarding.isOnboardingDone();
    if (!isOnboardingDone) {
      return undefined;
    }
    const requiredVersion = await this.getTermsConsentRequiredVersion();
    if (!requiredVersion) {
      return undefined;
    }
    const state = await termsConsentPersistAtom.get();
    const { prompt, round } = resolveTermsConsentPrompt({
      requiredVersion,
      state,
      now: Date.now(),
    });
    if (!prompt) {
      return undefined;
    }
    if (round !== state.round) {
      await termsConsentPersistAtom.set((prev) => ({ ...prev, round }));
    }
    return prompt;
  }

  @backgroundMethod()
  public async snoozeTermsConsent({ version }: { version: string }) {
    await termsConsentPersistAtom.set((prev) =>
      prev.round?.version === version
        ? { ...prev, round: { ...prev.round, notNowAt: Date.now() } }
        : prev,
    );
  }

  // Called by the dialog once it is on screen, which is what hands the answer
  // to the dialog alone (see hasTermsConsentDialogAsked).
  @backgroundMethod()
  public async markTermsConsentShown({ version }: { version: string }) {
    await termsConsentPersistAtom.set((prev) =>
      prev.round?.version === version && prev.round.shownAt === undefined
        ? { ...prev, round: { ...prev.round, shownAt: Date.now() } }
        : prev,
    );
  }

  @backgroundMethod()
  public async acceptTermsConsent(params: {
    source: ITermsConsentSource;
    // The version the dialog or ready page showed; Get Started takes the
    // current one.
    version?: string;
  }) {
    const accepting = this.termsConsentAccepting.then(() =>
      this.uploadTermsConsent(params),
    );
    this.termsConsentAccepting = accepting.catch(() => undefined);
    await accepting;
  }

  private async uploadTermsConsent({
    source,
    version: shownVersion,
  }: {
    source: ITermsConsentSource;
    version?: string;
  }) {
    // A failed lookup keeps the agreement to the version on screen.
    const requiredVersion =
      await this.getTermsConsentRequiredVersion(shownVersion);
    // A dialog or ready page left open while the server moved on or withdrew
    // the version must not record it, or roll the stored acceptance back.
    if (shownVersion && shownVersion !== requiredVersion) {
      return;
    }
    const version = shownVersion ?? requiredVersion;
    if (!version) {
      return;
    }
    const state = await termsConsentPersistAtom.get();
    if (
      state.acceptedVersion === version ||
      // Only the notices that share the app with the dialog defer to it. The
      // web dApp mode has no dialog, even after a wallet-mode visit left one
      // shown on the same site.
      ((source === 'onboarding' || source === 'wallet_ready') &&
        hasTermsConsentDialogAsked(state, version))
    ) {
      return;
    }
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      // The install id, platform and app version travel in the default
      // request headers; the server keeps its own receive time.
      await client.post(
        TERMS_CONSENT_ACCEPT_PATH,
        { version, source },
        { headers: await this.getOneKeyIdAuthHeaders() },
      );
    } catch (error) {
      // Only a stored record counts as agreement, so a failed upload leaves
      // the local state untouched and the prompt comes back next time.
      defaultLogger.setting.page.consoleError(
        'acceptTermsConsent error',
        error instanceof Error ? error.message : 'Unknown error',
      );
      return;
    }
    await termsConsentPersistAtom.set((prev) => ({
      ...prev,
      acceptedVersion: version,
    }));
  }

  private async syncFiatPaySiteWhitelistToRuntime(origins: string[]) {
    if (platformEnv.isDesktop) {
      void globalThis.desktopApiProxy?.webview.setFiatPaySiteWhitelist(origins);
    }
  }

  private async applyFiatPaySiteWhitelist(origins: string[]) {
    await settingsFiatPaySiteWhitelistPersistAtom.set((prev) => ({
      ...prev,
      fiatPaySiteWhitelist: origins,
    }));
    await this.syncFiatPaySiteWhitelistToRuntime(origins);
  }

  @backgroundMethod()
  public async restoreFiatPaySiteWhitelistFromPersist() {
    const { fiatPaySiteWhitelist } =
      await settingsFiatPaySiteWhitelistPersistAtom.get();
    await this.syncFiatPaySiteWhitelistToRuntime(fiatPaySiteWhitelist);
  }

  @backgroundMethod()
  public async fetchFiatPaySiteWhitelist() {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const key = 'FiatPay_site_white_list';
    let response;
    try {
      response = await client.get<{
        data: { value: string; key: string }[];
      }>('/utility/v1/setting', {
        params: {
          key,
        },
      });
    } catch (e) {
      // Network error: keep cached whitelist, do not clear
      console.error('fetchFiatPaySiteWhitelist network error', e);
      return;
    }
    let origins: string[] = [];
    const data = response.data.data;
    const matched = data.find((item) => item.key === key);
    if (matched) {
      try {
        const sites: { name: string; url: string }[] = JSON.parse(
          matched.value,
        );
        origins = sites
          .map((site) => {
            try {
              return new URL(site.url).origin;
            } catch {
              return '';
            }
          })
          .filter(Boolean);
      } catch {
        // JSON parse failed: treat as server revocation, origins stays []
        console.error(
          'fetchFiatPaySiteWhitelist JSON parse failed',
          matched.value,
        );
      }
    }
    // When key is missing or JSON is invalid, origins is [], clearing the whitelist (server revocation)
    await this.applyFiatPaySiteWhitelist(origins);
  }

  @backgroundMethod()
  public async fetchGetStartedLinks({ slots }: { slots: ILinkConfigSlot[] }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      data: ILinkConfigItem[];
    }>('/utility/v1/link-config', {
      params: {
        slots: slots.join(','),
      },
    });
    return asLinkConfigItems(response.data.data);
  }

  @backgroundMethod()
  public async getInscriptionProtection() {
    const { inscriptionProtection } = await settingsPersistAtom.get();
    return inscriptionProtection;
  }

  @backgroundMethod()
  public async setInscriptionProtection(enabled: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      inscriptionProtection: enabled,
    }));
  }

  @backgroundMethod()
  public async getInscriptionProtectionServerEnabled() {
    const { enabled } = await inscriptionProtectionControlPersistAtom.get();
    return enabled;
  }

  @backgroundMethod()
  public async getEffectiveInscriptionProtection({
    networkId,
    accountId,
    mergeDeriveAssetsEnabled,
  }: {
    networkId: string;
    accountId: string;
    mergeDeriveAssetsEnabled?: boolean;
  }) {
    const [settings, control, accountEligible] = await Promise.all([
      settingsPersistAtom.get(),
      inscriptionProtectionControlPersistAtom.get(),
      this.checkInscriptionProtectionEnabled({
        networkId,
        accountId,
        mergeDeriveAssetsEnabled,
      }),
    ]);
    return accountEligible && settings.inscriptionProtection && control.enabled;
  }

  @backgroundMethod()
  public async isShowFloatingButton() {
    const { isFloatingIconAlwaysDisplay } = await settingsPersistAtom.get();
    return isFloatingIconAlwaysDisplay ?? false;
  }

  @backgroundMethod()
  public async shouldDisplayFloatingButtonInUrl({ url }: { url: string }) {
    const isShow = await this.isShowFloatingButton();
    const floatingIconHiddenSites =
      await this.backgroundApi.simpleDb.floatingIconDomainBlockList.getList();
    const isIncludedInHiddenSites = floatingIconHiddenSites.includes(url);
    return isShow && !isIncludedInHiddenSites;
  }

  @backgroundMethod()
  public async setIsShowFloatingButton(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      isFloatingIconAlwaysDisplay: value,
    }));
    if (platformEnv.isExtensionBackground) {
      const privateProvider = this.backgroundApi.providers
        .$private as ProviderApiPrivate;
      void privateProvider.notifyFloatingIconChanged(
        {
          send: this.backgroundApi.sendForProvider('$private'),
          targetOrigin: consts.ONEKEY_REQUEST_TO_ALL_CS,
        },
        {
          showFloatingIcon: value,
        },
      );
    }
  }

  @backgroundMethod()
  public async hideFloatingButtonOnSite({ url }: { url: string }) {
    const floatingIconHiddenSites =
      await this.backgroundApi.simpleDb.floatingIconDomainBlockList.getList();
    floatingIconHiddenSites.push(url);
    await this.backgroundApi.simpleDb.floatingIconDomainBlockList.setRawData(
      floatingIconHiddenSites.length > 100
        ? floatingIconHiddenSites.slice(0, 100)
        : floatingIconHiddenSites,
    );
  }

  @backgroundMethod()
  public async clearFloatingIconHiddenSites() {
    await this.backgroundApi.simpleDb.floatingIconDomainBlockList.setRawData(
      [],
    );
  }

  @backgroundMethod()
  public async checkInscriptionProtectionEnabled({
    networkId,
    accountId,
    mergeDeriveAssetsEnabled,
  }: {
    networkId: string;
    accountId: string;
    mergeDeriveAssetsEnabled?: boolean;
  }) {
    if (!networkId || !accountId) {
      return false;
    }
    if (!networkUtils.isBTCNetwork(networkId)) {
      return false;
    }

    if (mergeDeriveAssetsEnabled) {
      return true;
    }

    const account = await this.backgroundApi.serviceAccount.getAccount({
      networkId,
      accountId,
    });
    return isTaprootPath(account.path) || isTaprootAddress(account.address);
  }

  @backgroundMethod()
  public async setAlignPrimaryAccountMode(mode: EAlignPrimaryAccountMode) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      alignPrimaryAccountMode: mode,
    }));
  }

  @backgroundMethod()
  public async setHardwareTransportType(
    hardwareTransportType: EHardwareTransportType,
  ) {
    const nextHardwareTransportType =
      deviceUtils.normalizeHardwareTransportTypeForPlatform({
        transportType: hardwareTransportType,
      });
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      hardwareTransportType: nextHardwareTransportType,
    }));
  }

  @backgroundMethod()
  public async getHardwareTransportType(): Promise<EHardwareTransportType> {
    const { hardwareTransportType } = await settingsPersistAtom.get();
    if (hardwareTransportType) {
      return deviceUtils.normalizeHardwareTransportTypeForPlatform({
        transportType: hardwareTransportType,
      });
    }
    return deviceUtils.getDefaultHardwareTransportType();
  }

  @backgroundMethod()
  public async getHiddenWalletImmediately() {
    const { hiddenWalletImmediately } = await settingsPersistAtom.get();
    return hiddenWalletImmediately === undefined
      ? true
      : hiddenWalletImmediately;
  }

  @backgroundMethod()
  public async setHiddenWalletImmediately(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      hiddenWalletImmediately: value,
    }));
  }

  @backgroundMethod()
  public async setFilterScamHistoryEnabled(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      isFilterScamHistoryEnabled: value,
    }));
  }

  @backgroundMethod()
  public async setEnableDesktopBluetooth(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      enableDesktopBluetooth: value,
    }));
    if (platformEnv.isSupportDesktopBle)
      await this.getDesktopBluetoothAvailability();
  }

  @backgroundMethod()
  public async getDesktopBluetoothAvailability() {
    const { getDesktopBluetoothAvailability } =
      await import('./ServiceHardware/adapters/BaseAdapter');
    const reason = await getDesktopBluetoothAvailability();
    if (
      platformEnv.isSupportDesktopBle &&
      !reason &&
      !(await desktopBluetoothAtom.get()).isRequestedPermission
    ) {
      await desktopBluetoothAtom.set({ isRequestedPermission: true });
    }
    return reason;
  }

  @backgroundMethod()
  public async getEnableDesktopBluetooth() {
    const { enableDesktopBluetooth } = await settingsPersistAtom.get();
    return enableDesktopBluetooth ?? true;
  }

  @backgroundMethod()
  public async setDesktopBluetoothAtom(value: IDesktopBluetoothAtom) {
    await desktopBluetoothAtom.set(value);
  }

  @backgroundMethod()
  public async setEnableBTCFreshAddress(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      enableBTCFreshAddress: value,
    }));
  }

  @backgroundMethod()
  public async setUseGasAccountByDefault(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      useGasAccountByDefault: value,
    }));
  }

  @backgroundMethod()
  public async setEnableMenuBarTray(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      enableMenuBarTray: value,
    }));
  }

  @backgroundMethod()
  public async setSidebarShowLabels(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      sidebarShowLabels: value,
    }));
  }

  @backgroundMethod()
  public async setEnableAutoDownloadAppUpdate(value: boolean) {
    const wasEnabled =
      (await settingsPersistAtom.get()).enableAutoDownloadAppUpdate !== false;
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      enableAutoDownloadAppUpdate: value,
    }));
    if (platformEnv.isWeb) return;
    const [
      { reentryFacts, updateIntent },
      { Machine, Event: PolicyEvent, State: PolicyState, runFromSnapshot },
    ] = await Promise.all([
      import('@onekeyhq/shared/src/appUpdate'),
      import('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions'),
    ]);
    await Machine.flow(
      'CheckSetting',
      {
        desktop: !!platformEnv.isDesktop,
        enabled: value,
        previous: wasEnabled,
      },
      {
        false: () => undefined,
        true: async () => {
          const update = await appUpdatePersistAtom.get();
          await Machine.flow('Reenter', reentryFacts(update, 'AutoEnabled'), {
            Ineligible: () => undefined,
            Eligible: async () => {
              await Machine.flow(
                'AutoConsent',
                {
                  enabled: value,
                  allowed:
                    await this.backgroundApi.serviceAppUpdate.canDownloadCurrentTarget(),
                },
                {
                  Ignore: () => undefined,
                  Start: async () => {
                    await runFromSnapshot(
                      PolicyState.OptIn,
                      PolicyEvent.AutoEnabled,
                      {
                        onRequestTransfer: async () => {
                          appEventBus.emit(
                            EAppEventBusNames.StartAutoDownloadUpdate,
                            {
                              decision: 'autoDownloadEnabled',
                              intent: updateIntent(update),
                            },
                          );
                          return null;
                        },
                      },
                    );
                  },
                },
              );
            },
          });
        },
      },
    );
  }

  @backgroundMethod()
  public async getEnableAutoDownloadAppUpdate() {
    return (
      (await settingsPersistAtom.get()).enableAutoDownloadAppUpdate !== false
    );
  }

  @backgroundMethod()
  public async setHapticFeedbackEnabled(value: boolean) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      hapticFeedbackEnabled: value,
    }));
  }

  @backgroundMethod()
  public async getEnableMenuBarTray() {
    const { enableMenuBarTray } = await settingsPersistAtom.get();
    // Fall back to true to match settingsAtomInitialValue for upgrades.
    return enableMenuBarTray ?? true;
  }

  @backgroundMethod()
  public async setNewBrowserTabPosition(value: INewBrowserTabPosition) {
    await settingsPersistAtom.set((prev) =>
      prev.newBrowserTabPosition === value
        ? prev
        : { ...prev, newBrowserTabPosition: value },
    );
  }

  @backgroundMethod()
  public async setBrowserTabsExpandOnHover(value: boolean) {
    await settingsPersistAtom.set((prev) =>
      prev.browserTabsExpandOnHover === value
        ? prev
        : { ...prev, browserTabsExpandOnHover: value },
    );
  }

  @backgroundMethod()
  public async getEnableBTCFreshAddress() {
    const { enableBTCFreshAddress } = await settingsPersistAtom.get();
    return enableBTCFreshAddress ?? false;
  }

  @backgroundMethod()
  public async migrateBTCFreshAddressSetting() {
    const appStatus = await this.backgroundApi.simpleDb.appStatus.getRawData();
    if (appStatus?.btcFreshAddressSettingMigrated) {
      return;
    }

    const { wallets } = await this.backgroundApi.serviceAccount.getAllWallets(
      {},
    );

    const hasHdOrHwWallet =
      wallets?.some((wallet) => {
        const walletId = wallet?.id;
        return (
          accountUtils.isHdWallet({ walletId }) ||
          accountUtils.isHwWallet({ walletId })
        );
      }) ?? false;

    if (hasHdOrHwWallet) {
      const { enableBTCFreshAddress } = await settingsPersistAtom.get();
      if (enableBTCFreshAddress ?? true) {
        await settingsPersistAtom.set((prev) => ({
          ...prev,
          enableBTCFreshAddress: false,
        }));
      }
    }

    await this.backgroundApi.simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        btcFreshAddressSettingMigrated: true,
      }),
    );
  }

  @backgroundMethod()
  public async abortFetchWalletConfig() {
    this._fetchWalletConfigControllers.forEach((controller) =>
      controller.abort(),
    );
    this._fetchWalletConfigControllers = [];
  }

  @backgroundMethod()
  public async setSelectedBrowserTab(tab: ETranslations) {
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      selectedBrowserTab: tab,
    }));
  }

  @backgroundMethod()
  public async fetchWalletConfig() {
    const controller = new AbortController();
    this._fetchWalletConfigControllers.push(controller);
    try {
      const client = await this.getClient(EServiceEndpointEnum.Wallet);
      const resp = await client.get<IFetchWalletConfigResp>(
        '/wallet/v1/wallet/config',
      );
      return resp.data.data;
    } catch (_e) {
      return null;
    }
  }

  @backgroundMethod()
  public async syncWalletConfig() {
    await this.abortFetchWalletConfig();
    // Aggregate members are gated on the merged network registry below, which
    // includes server-delivered networks only once their cache has been filled.
    // On a fresh install getServerNetworks returns an empty cache and refreshes
    // it in the background, so without waiting here the first sync would drop
    // every server-chain member and persist that incomplete map until the
    // config TTL expires.
    const [resp] = await Promise.all([
      this.fetchWalletConfig(),
      this.backgroundApi.serviceCustomRpc.ensureServerNetworksFetched(),
    ]);

    if (!resp) {
      return;
    }
    const {
      tokens = {},
      meta: {
        homeDefaults = [],
        approvalAlertResurfaceDays = 30,
        approvalResurfaceDays = 14,
      } = {},
    } = resp;
    const allAggregateTokenMap: Record<
      string,
      {
        tokens: IAccountToken[];
      }
    > = {};

    const aggregateTokenConfigMap: Record<string, IAggregateToken> = {};
    const homeDefaultTokenMap: Record<string, IHomeDefaultToken> = {};
    const aggregateTokenSymbolMap: Record<string, boolean> = {};
    // Aggregate members may live on server-delivered chains (e.g. Robinhood)
    // that are not part of presetNetworks, so gate on the merged network
    // registry instead of the preset-only listed map: presets keep their
    // preset status, server networks their server status, delisted (TRASH)
    // networks are already dropped and user custom RPC networks are excluded.
    const { networks: eligibleNetworks } =
      await this.backgroundApi.serviceNetwork.getAllNetworks({
        excludeCustomNetwork: true,
        excludeAllNetworkItem: true,
      });
    const eligibleNetworkMap = keyBy(eligibleNetworks, 'id');
    homeDefaults.forEach((homeDefault) => {
      homeDefaultTokenMap[
        buildHomeDefaultTokenMapKey({
          networkId: homeDefault.networkId,
          symbol: homeDefault.symbol,
        })
      ] = homeDefault;
    });
    Object.entries(tokens).forEach(
      ([commonSymbol, { data, logoURI, name }]) => {
        const filteredData = uniqBy(
          data.filter((token) => !!eligibleNetworkMap[token.networkId]),
          (token) => token.networkId,
        );

        if (filteredData.length > 1) {
          aggregateTokenSymbolMap[commonSymbol] = true;

          filteredData.forEach((token) => {
            const aggregateTokenKey = buildAggregateTokenListMapKeyForTokenList(
              {
                commonSymbol,
              },
            );

            if (allAggregateTokenMap[aggregateTokenKey]) {
              allAggregateTokenMap[aggregateTokenKey].tokens.push({
                ...token,
                $key: buildAggregateTokenListMapKeyForTokenList({
                  commonSymbol,
                  networkId: token.networkId,
                }),
                name,
                symbol: commonSymbol,
                isNative: false,
                logoURI,
                commonSymbol,
                address: token.address || token.assetType || '',
              });
            } else {
              allAggregateTokenMap[aggregateTokenKey] = {
                tokens: [
                  {
                    ...token,
                    $key: buildAggregateTokenListMapKeyForTokenList({
                      commonSymbol,
                      networkId: token.networkId,
                    }),
                    name,
                    symbol: commonSymbol,
                    isNative: false,
                    logoURI,
                    commonSymbol,
                    address: token.address || token.assetType || '',
                  },
                ],
              };
            }

            aggregateTokenConfigMap[
              buildAggregateTokenMapKeyForAggregateConfig({
                networkId: token.networkId,
                tokenAddress: token.address || token.assetType || '',
              })
            ] = {
              ...token,
              name,
              logoURI,
              commonSymbol,
            };
          });
        }
      },
    );

    // The server array is not guaranteed to follow `order` (prod USDG arrives
    // as Ethereum, Robinhood, X Layer, Solana with orders 3, 1, 2, 4) and the
    // Receive search flatten keeps array order, so sort members once here.
    // Members without `order` sink to the end.
    Object.values(allAggregateTokenMap).forEach((group) => {
      group.tokens = sortTokensByOrder({ tokens: group.tokens });
    });

    const allAggregateTokens: IAccountToken[] = Object.keys(
      allAggregateTokenMap,
    ).map((key) => {
      const aggregateToken = allAggregateTokenMap[key].tokens[0];
      return {
        $key: key,
        isAggregateToken: true,
        commonSymbol: aggregateToken.commonSymbol,
        name: aggregateToken.name,
        symbol: aggregateToken.symbol,
        networkId: '',
        address: key,
        isNative: false,
        decimals: 0,
        logoURI: aggregateToken.logoURI,
      };
    });

    await Promise.all([
      this.backgroundApi.simpleDb.aggregateToken.updateAllAggregateInfo({
        allAggregateTokens,
        aggregateTokenConfigMap,
        homeDefaultTokenMap,
        allAggregateTokenMap,
        aggregateTokenSymbolMap,
        configSyncMeta: {
          appVersion: platformEnv.version ?? '',
          bundleVersion: platformEnv.bundleVersion ?? '',
          syncedAt: Date.now(),
        },
      }),
      this.backgroundApi.simpleDb.approval.updateApprovalResurfaceDaysConfig({
        approvalResurfaceDays,
        approvalAlertResurfaceDays,
      }),
    ]);

    return aggregateTokenConfigMap;
  }

  _syncWalletConfigIfNeededPromise: Promise<void> | undefined;

  @backgroundMethod()
  public async syncWalletConfigIfNeeded() {
    if (this._syncWalletConfigIfNeededPromise) {
      return this._syncWalletConfigIfNeededPromise;
    }
    this._syncWalletConfigIfNeededPromise = (async () => {
      const rawData =
        await this.backgroundApi.simpleDb.aggregateToken.getRawData();
      const configSyncMeta = rawData?.configSyncMeta;
      const appVersion = platformEnv.version ?? '';
      const bundleVersion = platformEnv.bundleVersion ?? '';
      // Re-sync when the config has never been synced, when the app or
      // hot-update bundle version changed (the bundled preset network list may
      // differ, leaving stale networks in the cached aggregate-token maps), or
      // when the cache is older than the TTL. Hot updates keep
      // platformEnv.version, so bundleVersion is what tells them apart.
      const shouldSync =
        !rawData?.aggregateTokenConfigMap ||
        !configSyncMeta ||
        configSyncMeta.appVersion !== appVersion ||
        (configSyncMeta.bundleVersion ?? '') !== bundleVersion ||
        Date.now() - configSyncMeta.syncedAt >
          timerUtils.getTimeDurationMs({ day: 1 });
      if (shouldSync) {
        await this.syncWalletConfig();
      }
    })().finally(() => {
      this._syncWalletConfigIfNeededPromise = undefined;
    });
    return this._syncWalletConfigIfNeededPromise;
  }

  @backgroundMethod()
  async isKytIntroShown({ onekeyUserId }: { onekeyUserId: string }) {
    if (!onekeyUserId) {
      return false;
    }
    const v = await this.backgroundApi.simpleDb.appStatus.getRawData();
    return v?.kytIntroShownUserIds?.includes(onekeyUserId) ?? false;
  }

  @backgroundMethod()
  async setKytIntroShown({ onekeyUserId }: { onekeyUserId: string }) {
    if (!onekeyUserId) {
      return;
    }
    await this.kytIntroPromptClaimManager.complete(onekeyUserId);
  }

  // Shared eligibility probe for tryClaimKytIntro: run once before claiming
  // (cheap rejection) and once after the mutex-guarded claim to close the
  // TOCTOU window opened while awaiting the lease write.
  private async checkKytIntroEligibility(
    onekeyUserId: string,
  ): Promise<'userMismatch' | 'enabled' | undefined> {
    const [primeUser, settings] = await Promise.all([
      primePersistAtom.get(),
      settingsPersistAtom.get(),
    ]);
    if (primeUser.onekeyUserId !== onekeyUserId) {
      return 'userMismatch';
    }
    if (settings.receiveRiskMonitoringMap?.[onekeyUserId]) {
      return 'enabled';
    }
    return undefined;
  }

  @backgroundMethod()
  async tryClaimKytIntro({
    onekeyUserId,
    ownerId,
    entryPoint,
    claimId,
  }: {
    onekeyUserId: string;
    ownerId: string;
    entryPoint: IReceiveKytIntroEntryPoint;
    claimId?: string;
  }): Promise<IKytIntroClaimResult> {
    const preCheckStatus = await this.checkKytIntroEligibility(onekeyUserId);
    if (preCheckStatus) {
      if (preCheckStatus === 'enabled' && claimId) {
        await this.kytIntroPromptClaimManager.release({
          onekeyUserId,
          ownerId,
          claimId,
        });
      }
      return { status: preCheckStatus };
    }

    // Steady-state launches (intro already completed) stop here with a cached
    // read instead of paying the lease write inside tryClaim.
    if (await this.kytIntroPromptClaimManager.peekCompleted(onekeyUserId)) {
      return { status: 'shown' };
    }

    const result = await this.kytIntroPromptClaimManager.tryClaim({
      onekeyUserId,
      ownerId,
      entryPoint,
      claimId,
    });
    if (result.status !== 'claimed') {
      return result;
    }

    const postCheckStatus = await this.checkKytIntroEligibility(onekeyUserId);
    if (postCheckStatus) {
      await this.kytIntroPromptClaimManager.release({
        onekeyUserId,
        ownerId,
        claimId: result.claimId,
      });
      return { status: postCheckStatus };
    }
    return result;
  }

  @backgroundMethod()
  async markKytIntroClaimPresented({
    onekeyUserId,
    ownerId,
    claimId,
  }: {
    onekeyUserId: string;
    ownerId: string;
    claimId: string;
  }) {
    return this.kytIntroPromptClaimManager.markPresented({
      onekeyUserId,
      ownerId,
      claimId,
    });
  }

  @backgroundMethod()
  async releaseKytIntroClaim({
    onekeyUserId,
    ownerId,
    claimId,
  }: {
    onekeyUserId: string;
    ownerId: string;
    claimId: string;
  }) {
    await this.kytIntroPromptClaimManager.release({
      onekeyUserId,
      ownerId,
      claimId,
    });
  }

  // Completion is user-terminal by design: the dialog was genuinely closed by
  // the user, so mark "shown" and drop any lease regardless of which claim
  // presented it.
  @backgroundMethod()
  async completeKytIntroClaim({ onekeyUserId }: { onekeyUserId: string }) {
    await this.kytIntroPromptClaimManager.complete(onekeyUserId);
  }

  @backgroundMethod()
  async resetKytIntroShown() {
    await this.backgroundApi.simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        kytIntroShownUserIds: [],
        kytIntroClaimLeases: {},
      }),
    );
  }

  @backgroundMethod()
  async getKytSupportedAssets(): Promise<IKytSupportedAsset[]> {
    // Public endpoint — no auth token needed, so use the plain client.
    const client = await this.getClient(EServiceEndpointEnum.Prime);
    // Errors are surfaced as an in-page error state by the caller, so suppress
    // the default error toast to avoid a duplicate prompt.
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      autoHandleError: false,
    };
    const res = await client.get<
      IApiClientResponse<{ list: IKytSupportedAsset[] }>
    >('/prime/v1/kyt/supported-assets', requestConfig);
    return res.data.data?.list ?? [];
  }

  // Read the cached KYT (receive risk monitoring) enabled state for a Prime user.
  // The cache mirrors the server `kytEnabled` value synced on prime user info fetch
  // (see syncKytEnabledFromServer), so this reflects the latest interface result.
  @backgroundMethod()
  async getKytEnabled({
    onekeyUserId,
  }: {
    onekeyUserId: string | undefined;
  }): Promise<boolean> {
    if (!onekeyUserId) {
      return false;
    }
    const { receiveRiskMonitoringMap } = await settingsPersistAtom.get();
    return receiveRiskMonitoringMap?.[onekeyUserId] ?? false;
  }

  // Sync the server-reported KYT enabled state into the local cache so the
  // settings switch and the intro dialog gate stay aligned with the interface.
  // Skips when the field is absent (older server) to avoid clobbering the cache.
  @backgroundMethod()
  async syncKytEnabledFromServer({
    onekeyUserId,
    kytEnabled,
  }: {
    onekeyUserId: string | undefined;
    kytEnabled: boolean | undefined;
  }): Promise<void> {
    if (!onekeyUserId || kytEnabled === undefined) {
      return;
    }
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      receiveRiskMonitoringMap: {
        ...prev.receiveRiskMonitoringMap,
        [onekeyUserId]: kytEnabled,
      },
    }));
  }

  @backgroundMethod()
  @toastIfError()
  async apiSetKytEnabled({
    enabled,
    onekeyUserId,
  }: {
    enabled: boolean;
    onekeyUserId: string;
  }): Promise<
    | {
        applied: true;
        accountChanged: boolean;
        kytEnabled: boolean;
        onekeyUserId: string;
      }
    | {
        applied: false;
        accountChanged: true;
        onekeyUserId: string;
      }
  > {
    const expectedAuthStateGeneration =
      await this.backgroundApi.simpleDb.prime.getAuthStateGeneration();
    const authHeaders = await this.getOneKeyIdAuthHeaders();
    // Re-read after the token snapshot: a generation change here means the
    // captured token may belong to a different auth epoch than the target user.
    const [primeUserBeforeRequest, authStateGenerationBeforeRequest] =
      await Promise.all([
        primePersistAtom.get(),
        this.backgroundApi.simpleDb.prime.getAuthStateGeneration(),
      ]);
    if (
      primeUserBeforeRequest.onekeyUserId !== onekeyUserId ||
      authStateGenerationBeforeRequest !== expectedAuthStateGeneration
    ) {
      return { applied: false, accountChanged: true, onekeyUserId };
    }
    if (!Object.keys(authHeaders).length) {
      throw new OneKeyLocalError(
        'Prime auth token unavailable while updating receive risk monitoring',
      );
    }

    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Prime);
    const res = await client.put<IApiClientResponse<{ kytEnabled: boolean }>>(
      '/prime/v1/kyt/enabled',
      { enabled },
      { headers: authHeaders },
    );
    const kytEnabled = res.data.data?.kytEnabled ?? enabled;
    // The request is bound to the captured token, so always write its result to
    // the target user even if another Extension surface switched accounts.
    await settingsPersistAtom.set((prev) => ({
      ...prev,
      receiveRiskMonitoringMap: {
        ...prev.receiveRiskMonitoringMap,
        [onekeyUserId]: kytEnabled,
      },
    }));
    if (kytEnabled) {
      try {
        await this.kytIntroPromptClaimManager.releaseForUser(onekeyUserId);
      } catch (error) {
        defaultLogger.prime.usage.primeReceiveKytIntroFlowFailed({
          stage: 'claimRelease',
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const [primeUserAfterRequest, authStateGenerationAfterRequest] =
      await Promise.all([
        primePersistAtom.get(),
        this.backgroundApi.simpleDb.prime.getAuthStateGeneration(),
      ]);
    return {
      applied: true,
      accountChanged:
        primeUserAfterRequest.onekeyUserId !== onekeyUserId ||
        authStateGenerationAfterRequest !== expectedAuthStateGeneration,
      kytEnabled,
      onekeyUserId,
    };
  }
}

export default ServiceSetting;
