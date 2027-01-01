import {
  EFirmwareType,
  type HardwareConnectProtocol,
} from '@onekeyfe/hd-shared';
import { Semaphore } from 'async-mutex';
import { ethers } from 'ethers';
import { md5 } from 'js-md5';
import { debounce, isEmpty, isNil, uniq, uniqBy } from 'lodash';

import { convertLtcXpub } from '@onekeyhq/core/src/chains/btc/sdkBtc';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import type {
  IBip39RevealableSeed,
  IBip39RevealableSeedEncryptHex,
} from '@onekeyhq/core/src/secret';
import {
  decodeSensitiveTextAsync,
  decryptImportedCredential,
  decryptRevealableSeed,
  deriveBotMnemonic,
  encryptImportedCredential,
  encryptRevealableSeed,
  ensureSensitiveTextEncoded,
  generateMnemonic,
  mnemonicFromEntropy,
  mnemonicToRevealableSeed,
  revealEntropyToMnemonic,
  revealableSeedFromMnemonic,
  revealableSeedFromTonMnemonic,
  tonMnemonicFromEntropy,
  tonMnemonicToKeyPair,
  tonValidateMnemonic,
  validateMnemonic,
} from '@onekeyhq/core/src/secret';
import type {
  EAddressEncodings,
  ICoreCredentialsInfo,
  ICoreHyperLiquidAgentCredential,
  ICoreImportedCredential,
  IExportKeyType,
} from '@onekeyhq/core/src/types';
import { ECoreApiExportedSecretKeyType } from '@onekeyhq/core/src/types';
import type { IAllNetworkAccountInfo } from '@onekeyhq/kit-bg/src/services/ServiceAllNetwork/ServiceAllNetwork';
import { analytics } from '@onekeyhq/shared/src/analytics';
import type { IAnalyticsUserProfile } from '@onekeyhq/shared/src/analytics/type';
import type { IPbkdf2KdfParams } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import {
  clearPbkdf2InvocationByProbeId,
  getPbkdf2BackendForCurrentPlatform,
  getPbkdf2InvocationByProbeId,
  getPbkdf2KdfParamsForNonDbTx,
  getPbkdf2KdfParamsForNonDbTxNoCache,
  isWebCryptoPbkdf2Supported,
} from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { getRetiredPresetNetwork } from '@onekeyhq/shared/src/config/presetNetworks';
import { ALL_NETWORK_ACCOUNT_MOCK_ADDRESS } from '@onekeyhq/shared/src/consts/addresses';
import { BTC_FIRST_TAPROOT_PATH } from '@onekeyhq/shared/src/consts/chainConsts';
import {
  BOT_WALLET_STATUS_ACTIVE,
  BOT_WALLET_STATUS_DEACTIVATED,
  WALLET_TYPE_EXTERNAL,
  WALLET_TYPE_HD,
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import type { EHyperLiquidAgentName } from '@onekeyhq/shared/src/consts/perp';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { v4CoinTypeToNetworkId } from '@onekeyhq/shared/src/consts/v4CoinTypeToNetworkId';
import {
  COINTYPE_ALLNETWORKS,
  COINTYPE_STC,
  FIRST_EVM_ADDRESS_PATH,
  IMPL_ALLNETWORKS,
  IMPL_BTC,
  IMPL_EVM,
  IMPL_LTC,
} from '@onekeyhq/shared/src/engine/engineConsts';
import {
  InvalidMnemonic,
  LocalSecretEnvelopeUnavailable,
  OneKeyError,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import {
  DeviceNotOpenedPassphrase,
  DeviceNotSame,
} from '@onekeyhq/shared/src/errors/errors/hardwareErrors';
import { ThirdPartyDeviceMismatch } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import {
  EOneKeyErrorClassNames,
  type IOneKeyHardwareErrorPayload,
} from '@onekeyhq/shared/src/errors/types/errorTypes';
import { convertDeviceError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import errorUtils from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  canBuildHwWalletXfp,
  getVendorProfile,
} from '@onekeyhq/shared/src/hardware/config/vendorProfile';
import {
  hasDeviceStateIdentityMismatch,
  projectLegacyDeviceFeaturesFromState,
} from '@onekeyhq/shared/src/hardware/deviceStateUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { subscribeNativeStorageRecoveryInvalidation } from '@onekeyhq/shared/src/storage/nativeStorageRecoveryInvalidation';
import { getNativeStorageMigrationRecoveryTarget } from '@onekeyhq/shared/src/storage/nativeStorageTypes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type { IRuntimeEnvironment } from '@onekeyhq/shared/src/travelMode/runtimeEnvironment';
import type {
  IChangeHistoryItem,
  IChangeHistoryUpdateItem,
} from '@onekeyhq/shared/src/types/changeHistory';
import {
  EChangeHistoryContentType,
  EChangeHistoryEntityType,
} from '@onekeyhq/shared/src/types/changeHistory';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import cloudSyncUtils from '@onekeyhq/shared/src/utils/cloudSyncUtils';
import perfUtils, {
  EPerformanceTimerLogNames,
} from '@onekeyhq/shared/src/utils/debug/perfUtils';
import deviceUtils, {
  isSynthesizedOneKeyConnectIdConflicting,
  resolveOneKeyDeviceConnectIdWithMeta,
} from '@onekeyhq/shared/src/utils/deviceUtils';
import type { IAvatarInfo } from '@onekeyhq/shared/src/utils/emojiUtils';
import { randomAvatar } from '@onekeyhq/shared/src/utils/emojiUtils';
import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EMnemonicType } from '@onekeyhq/shared/src/utils/secret';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import thirdPartyDeviceUtils from '@onekeyhq/shared/src/utils/thirdPartyDeviceUtils';
import timerUtils, {
  resolveBeforeTimeout,
} from '@onekeyhq/shared/src/utils/timerUtils';
import {
  EHardwareTransportType,
  type IServerNetwork,
} from '@onekeyhq/shared/types';
import type {
  IBatchCreateAccount,
  IHwQrWalletWithDevice,
  INetworkAccount,
  IQrWalletAirGapAccount,
} from '@onekeyhq/shared/types/account';
import type { IGeneralInputValidation } from '@onekeyhq/shared/types/address';
import type { IBotWalletMetadata } from '@onekeyhq/shared/types/botWallet';
import type {
  IDeviceSharedCallParams,
  IHardwareOperationContext,
  IOneKeyDeviceFeatures,
} from '@onekeyhq/shared/types/device';
import {
  EConfirmOnDeviceType,
  EHardwareCallContext,
  EHardwareVendor,
} from '@onekeyhq/shared/types/device';
import type { IExternalConnectWalletResult } from '@onekeyhq/shared/types/externalWallet.types';
import { ECloudSyncMode } from '@onekeyhq/shared/types/keylessCloudSync';
import type {
  IPrimeTransferAccount,
  IPrimeTransferPublicData,
  IPrimeTransferPublicDataWalletDetail,
} from '@onekeyhq/shared/types/prime/primeTransferTypes';
import { EPrimeAuthSessionSource } from '@onekeyhq/shared/types/prime/primeTypes';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';

import { EDBAccountType } from '../../dbs/local/consts';
import localDb from '../../dbs/local/localDb';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import {
  normalizePortableCredential,
  shouldUnwrapCredentialForPortableExport,
} from '../../dbs/local/localSecretEnvelope';
import {
  EIndexedDBBucketNames,
  type IDBAccount,
  type IDBAddress,
  type IDBCreateHwWalletParams,
  type IDBCreateHwWalletParamsBase,
  type IDBCreateQRWalletParams,
  type IDBCredentialBase,
  type IDBDevice,
  type IDBEnsureAccountNameNotDuplicateParams,
  type IDBExternalAccount,
  type IDBGetWalletsParams,
  type IDBIndexedAccount,
  type IDBRemoveWalletParams,
  type IDBSetAccountNameParams,
  type IDBSetUniversalIndexedAccountNameParams,
  type IDBSetWalletNameAndAvatarParams,
  type IDBUtxoAccount,
  type IDBVariantAccount,
  type IDBWallet,
  type IDBWalletId,
  type IDBWalletIdSingleton,
  type IKeylessWalletDetailsInfo,
} from '../../dbs/local/types';
import simpleDb from '../../dbs/simple/simpleDb';
import {
  devSettingsPersistAtom,
  hardwareWalletXfpStatusAtom,
  indexedAccountAddressCreationStateAtom,
} from '../../states/jotai/atoms';
import { hardwareForceTransportAtom } from '../../states/jotai/atoms/desktopBluetooth';
import { appIsLocked } from '../../states/jotai/atoms/passwordLock';
import {
  hasStoredLedgerChainFingerprint,
  verifySeedMatch as verifyLedgerSeedMatch,
} from '../../vaults/base/ledgerFingerprintUtils';
import {
  thirdPartyConnectionContextFromDevice,
  withHardwareOperationContext,
} from '../../vaults/base/thirdPartyHardwareCommonParams';
import { vaultFactory } from '../../vaults/factory';
import { findLocalWalletAddressOwners } from '../../vaults/localWallet/addressOwners';
import { getVaultSettings } from '../../vaults/settings';
import ServiceBase from '../ServiceBase';
import { identityLifecycleMutex } from '../ServiceIdentityExit/identityLifecycleMutex';
import { isBotWalletInCurrentKeylessSyncScope } from '../ServicePrimeCloudSync/botWalletCloudSyncUtils';
import keylessCloudSyncUtils from '../ServicePrimeCloudSync/keylessCloudSyncUtils';
import {
  applyLocalSiblingAccountRemoval,
  prepareLocalSiblingAccountRemoval,
  syncCreatedPublicAccountsToLocalSiblings,
} from '../ServicePrimeCloudSync/localSiblingPublicAccountSync';
import {
  isPublicAccountCreationContext,
  withPublicAccountCreationContext,
} from '../ServicePrimeCloudSync/publicAccountCreationContext';

import {
  buildAnalyticsWalletProfile,
  shouldReportAnalyticsWalletProfile,
} from './analyticsWalletProfile';
import {
  buildDefaultBotWalletName,
  isDefaultBotWalletName,
  resolveBotWalletSyncItemDataTime,
} from './botWalletCreateUtils';
import { buildBtcOnlyFirmwareCacheKey } from './btcOnlyFirmwareCacheUtils';
import {
  getStandardHwWalletLabelForNameSync,
  refreshDeviceStateAfterStandardWalletUnlock,
  resolveDeviceStateForHwWalletCreate,
} from './deviceStateForHwWalletCreate';
import { getHwHiddenWalletPassphraseState } from './hardwarePassphraseState';
import {
  type IKeylessWalletRemovalCapability,
  type IKeylessWalletRemovalIdentity,
  type IMalformedKeylessWalletFingerprint,
  type IMalformedKeylessWalletRemovalCapability,
  assertKeylessWalletRemovalAuthorized,
  assertMalformedKeylessWalletRemovalAuthorized,
  assertWalletCanUseGenericRemoval,
  isIdentityManagedKeylessWallet,
} from './keylessWalletRemovalCapability';
import { resolveHwWalletTransportType } from './resolveHwWalletTransportType';

import type { ISimpleDBAppStatus } from '../../dbs/simple/entity/SimpleDbEntityAppStatus';
import type {
  IAccountDeriveInfo,
  IAccountDeriveInfoItems,
  IAccountDeriveTypes,
  IHwAllNetworkPrepareAccountsResponse,
  IPrepareHDOrHWAccountChainExtraParams,
  IPrepareHardwareAccountsParams,
  IPrepareHdAccountsParams,
  IPrepareImportedAccountsParams,
  IPrepareWatchingAccountsParams,
  IValidateGeneralInputParams,
} from '../../vaults/types';
import type { IOneKeyHardwareOperationLease } from '../ServiceHardwareUI/HardwareProcessingManager';
import type { IWithHardwareProcessingControlParams } from '../ServiceHardwareUI/ServiceHardwareUI';
import type { IPublicAccountCreationContext } from '../ServicePrimeCloudSync/publicAccountCreationContext';
import type { SearchDevice } from '@onekeyfe/hd-core';

export type IAddHDOrHWAccountsParams = {
  publicAccountCreationContext?: IPublicAccountCreationContext;
  walletId: string | undefined;
  networkId: string | undefined;
  indexes?: Array<number>; // multiple add by indexes
  names?: Array<string>;
  indexedAccountId: string | undefined; // single add by indexedAccountId
  deriveType: IAccountDeriveTypes;
  hwAllNetworkPrepareAccountsResponse?: IHwAllNetworkPrepareAccountsResponse;
  isVerifyAddressAction?: boolean;
  createAllDeriveTypes?: boolean;
  hdCredentialCacheScopeId?: string;
  // auto multi-network fill scene flag (business derived from it, not passed in)
  isAutoCreateMultiNetwork?: boolean;
  hardwareOperationContext?: IHardwareOperationContext;
  oneKeyOperationLease?: IOneKeyHardwareOperationLease;

  // purpose?: number;
  // skipRepeat?: boolean;
  // callback?: (_account: Account) => Promise<boolean>;
  // isAddInitFirstAccountOnly?: boolean;
  // template?: string;
  // skipCheckAccountExist?: boolean;
} & IWithHardwareProcessingControlParams;
export type IAddHDOrHWAccountsResult = {
  networkId: string;
  walletId: string;
  indexedAccountId: string | undefined;
  indexes: number[] | undefined;
  accounts: IBatchCreateAccount[];
  deriveType: IAccountDeriveTypes;
};

function normalizeTonSecretKey(secretKey: unknown): Uint8Array {
  if (secretKey instanceof Uint8Array) {
    return new Uint8Array(secretKey);
  }
  if (Array.isArray(secretKey)) {
    return new Uint8Array(secretKey);
  }
  if (secretKey && typeof secretKey === 'object') {
    return new Uint8Array(
      Object.values(secretKey as Record<string, number>).map((value) =>
        Number(value),
      ),
    );
  }
  throw new InvalidMnemonic();
}

@backgroundClass()
class ServiceAccount extends ServiceBase {
  private emitWalletUpdateForBotMetadataDebounced = debounce(() => {
    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
  }, 600);

  private importedAccountKdfProbeIndex = 0;

  private async getFirmwareTypeFromDeviceFeatures({
    vendor,
    features,
  }: {
    vendor?: EHardwareVendor;
    features: IOneKeyDeviceFeatures | undefined;
  }) {
    const rawFeatureVendor =
      features && 'vendor' in features
        ? (features as { vendor?: unknown }).vendor
        : undefined;
    const featureVendor =
      rawFeatureVendor === EHardwareVendor.ledger ||
      rawFeatureVendor === EHardwareVendor.trezor ||
      rawFeatureVendor === EHardwareVendor.keystone
        ? rawFeatureVendor
        : undefined;
    const resolvedVendor = vendor ?? featureVendor ?? EHardwareVendor.onekey;
    if (getVendorProfile(resolvedVendor).isThirdParty) {
      return thirdPartyDeviceUtils.getFirmwareType({
        features,
      });
    }
    return deviceUtils.getFirmwareType({
      features,
    });
  }

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });

    // SWR cache invalidation is NOT done here. These namespaces hold what a
    // screen last displayed, they are written by the UI runtime's hooks, and
    // that runtime receives the same mutation events — so it drops them
    // itself (`kit/src/utils/swrCacheMutationInvalidation.ts`). Dropping them
    // from bg made one namespace's file have two writers with no lock between
    // the runtimes, and the announcement bg had to send so the UI would stop
    // serving the value could be answered by the runtime that performed the
    // delete, which with two foregrounds open looped between them.
    appEventBus.on(EAppEventBusNames.WalletUpdate, () => {
      void this.clearAccountCache();
    });
    appEventBus.on(EAppEventBusNames.AccountRemove, () => {
      void this.clearAccountCache();
    });
    appEventBus.on(EAppEventBusNames.AccountUpdate, () => {
      void this.clearAccountCache();
    });
    appEventBus.on(EAppEventBusNames.RenameDBAccounts, () => {
      void this.clearAccountCache();
    });
    appEventBus.on(EAppEventBusNames.WalletRename, () => {
      void this.clearAccountCache();
    });
    appEventBus.on(EAppEventBusNames.AddDBAccountsToWallet, () => {
      void this.clearAccountCache();
    });
    appEventBus.on(EAppEventBusNames.WalletClear, () => {
      void this.clearAccountCache();
    });
    // Drop derived-address / xpub memoizee caches on critical memory
    // pressure. These caches are the cheapest to rebuild (one BIP32
    // derive per missed key) and the most prolific allocators in
    // observed memory growth.
    appEventBus.on(EAppEventBusNames.MemoryPressureWarning, (event) => {
      if (event.level !== 'critical') return;
      void this.clearAccountCache();
      this.getAccountXpubOrAddressWithMemo.clear();
      this.getAccountXpubsForAllDeriveTypesWithMemo.clear();
    });
  }

  private buildImportedAccountKdfProbeId(stage: string) {
    this.importedAccountKdfProbeIndex += 1;
    return `prime-transfer-imported-account-${stage}-${Date.now()}-${
      this.importedAccountKdfProbeIndex
    }`;
  }

  private async recordImportedAccountKdfProbe({
    stage,
    targetType = 'credential',
    networkId,
    kdfParams,
    probeId,
  }: {
    stage: string;
    targetType?: 'credential' | 'importedAccount';
    networkId: string | undefined;
    kdfParams: IPbkdf2KdfParams;
    probeId: string;
  }) {
    const invocation = getPbkdf2InvocationByProbeId(probeId);
    try {
      await this.backgroundApi.servicePrimeTransfer.recordImportBatchCreateTrace(
        {
          event: 'done',
          stage,
          targetType,
          networkId,
          kdfBackend: kdfParams.kdfBackend ?? 'platform-default',
          pbkdf2Backend:
            invocation?.backend ??
            kdfParams.kdfBackend ??
            getPbkdf2BackendForCurrentPlatform(),
          pbkdf2CacheEnabled: Boolean(kdfParams.enablePbkdf2Cache),
          pbkdf2CacheHit: Boolean(kdfParams.enablePbkdf2Cache && !invocation),
          pbkdf2Iterations: invocation?.iterations,
          pbkdf2KeyLength: invocation?.keyLength,
          webCryptoPbkdf2Supported: isWebCryptoPbkdf2Supported(),
        },
      );
    } catch (error) {
      console.warn('recordImportedAccountKdfProbe error', error);
    } finally {
      clearPbkdf2InvocationByProbeId(probeId);
    }
  }

  private getImportedAccountTraceErrorMessage(error: unknown) {
    const message = (error as Error)?.message || 'Unknown error';
    return message.length > 500
      ? `${message.slice(0, 500)}...(truncated)`
      : message;
  }

  private async recordImportedAccountTrace({
    event,
    stage,
    targetType = 'importedAccount',
    networkId,
    deriveType,
    elapsedMs,
    error,
  }: {
    event: 'start' | 'done' | 'error';
    stage: string;
    targetType?: 'credential' | 'importedAccount';
    networkId?: string;
    deriveType?: IAccountDeriveTypes;
    elapsedMs?: number;
    error?: string;
  }) {
    try {
      await this.backgroundApi.servicePrimeTransfer.recordImportBatchCreateTrace(
        {
          event,
          stage,
          targetType,
          networkId,
          deriveType,
          elapsedMs,
          error,
        },
      );
    } catch (traceError) {
      console.warn('recordImportedAccountTrace error', traceError);
    }
  }

  private async withImportedAccountTrace<T>({
    stage,
    targetType,
    networkId,
    deriveType,
    task,
  }: {
    stage: string;
    targetType?: 'credential' | 'importedAccount';
    networkId?: string;
    deriveType?: IAccountDeriveTypes;
    task: () => Promise<T>;
  }): Promise<T> {
    const startedAt = Date.now();
    await this.recordImportedAccountTrace({
      event: 'start',
      stage,
      targetType,
      networkId,
      deriveType,
    });
    try {
      const result = await task();
      await this.recordImportedAccountTrace({
        event: 'done',
        stage,
        targetType,
        networkId,
        deriveType,
        elapsedMs: Date.now() - startedAt,
      });
      return result;
    } catch (error) {
      await this.recordImportedAccountTrace({
        event: 'error',
        stage,
        targetType,
        networkId,
        deriveType,
        elapsedMs: Date.now() - startedAt,
        error: this.getImportedAccountTraceErrorMessage(error),
      });
      throw error;
    }
  }

  @backgroundMethod()
  async clearAccountCache() {
    this.getIndexedAccountWithMemo.clear();
    this.getAccountNameFromAddressMemo.clear();
    localDb.clearStoreCachedData();
  }

  @backgroundMethod()
  async resetIndexedAccountAddressCreationState() {
    await indexedAccountAddressCreationStateAtom.set(undefined);
  }

  @backgroundMethod()
  @toastIfError()
  async validateMnemonic(mnemonic: string): Promise<{
    mnemonic: string;
    mnemonicType: EMnemonicType;
  }> {
    ensureSensitiveTextEncoded(mnemonic);
    const realMnemonic = await decodeSensitiveTextAsync({
      encodedText: mnemonic,
    });
    const realMnemonicFixed = realMnemonic.trim().replace(/\s+/g, ' ');
    // TODO check by wordlists first
    if (!validateMnemonic(realMnemonicFixed)) {
      if (await tonValidateMnemonic(realMnemonicFixed.split(' '))) {
        return {
          mnemonic: realMnemonicFixed,
          mnemonicType: EMnemonicType.TON,
        };
      }
      throw new InvalidMnemonic();
    }
    return {
      mnemonic: realMnemonicFixed,
      mnemonicType: EMnemonicType.BIP39,
    };
  }

  // md5(mnemonic) -> generatedAt ms, so createHDWallet can tell a mnemonic generated in this session. In-memory, one-time-use.
  private freshMnemonicFingerprints = new Map<string, number>();

  private static readonly FRESH_MNEMONIC_TTL_MS = 30 * 60 * 1000;

  private pruneFreshMnemonicFingerprints() {
    const cutoff = Date.now() - ServiceAccount.FRESH_MNEMONIC_TTL_MS;
    for (const [fp, ts] of this.freshMnemonicFingerprints) {
      if (ts < cutoff) {
        this.freshMnemonicFingerprints.delete(fp);
      }
    }
  }

  private consumeFreshMnemonicFlag(mnemonic: string): boolean {
    this.pruneFreshMnemonicFingerprints();
    const fp = md5(mnemonic);
    const isFresh = this.freshMnemonicFingerprints.has(fp);
    this.freshMnemonicFingerprints.delete(fp);
    return isFresh;
  }

  @backgroundMethod()
  async generateMnemonic(strength?: number): Promise<string> {
    const mnemonic = generateMnemonic(strength);
    this.pruneFreshMnemonicFingerprints();
    this.freshMnemonicFingerprints.set(md5(mnemonic), Date.now());
    return mnemonic;
  }

  @backgroundMethod()
  async getWallet({ walletId }: { walletId: string }): Promise<IDBWallet> {
    const wallet = await localDb.getWallet({ walletId });
    return wallet;
  }

  @backgroundMethod()
  async checkIsWalletNotBackedUp({
    walletId,
  }: {
    walletId: string;
  }): Promise<boolean> {
    try {
      const resp = await new Promise<boolean>((resolve, reject) => {
        const promiseId = this.backgroundApi.servicePromise.createCallback({
          resolve,
          reject,
        });
        appEventBus.emit(EAppEventBusNames.CheckWalletBackupStatus, {
          promiseId,
          walletId,
        });
      });
      return !resp;
    } catch (_e) {
      return true;
    }
  }

  @backgroundMethod()
  async getWalletSafe({
    walletId,
    withoutRefill,
  }: {
    walletId: string;
    withoutRefill?: boolean;
  }): Promise<IDBWallet | undefined> {
    return localDb.getWalletSafe({ walletId, withoutRefill });
  }

  // TODO move to serviceHardware
  @backgroundMethod()
  async getWalletDevice({ walletId }: { walletId: string }) {
    return localDb.getWalletDevice({ walletId });
  }

  @backgroundMethod()
  async getWalletDeviceSafe({
    dbWallet,
    walletId,
  }: {
    dbWallet?: IDBWallet;
    walletId: string;
  }) {
    return localDb.getWalletDeviceSafe({ dbWallet, walletId });
  }

  @backgroundMethod()
  async getAccountDeviceSafe({ accountId }: { accountId: string }) {
    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
    if (!walletId) {
      return null;
    }
    const device = await this.getWalletDeviceSafe({ walletId });
    if (!device) {
      return null;
    }
    return device;
  }

  // TODO move to serviceHardware
  @backgroundMethod()
  async getDevice({ dbDeviceId }: { dbDeviceId: string }) {
    return localDb.getDevice(dbDeviceId);
  }

  @backgroundMethod()
  async isKeylessWalletExistsLocal(): Promise<boolean> {
    await timerUtils.wait(1500, { devOnly: true });
    const { wallets } = await this.getAllWallets();
    return wallets.some((wallet) => isIdentityManagedKeylessWallet(wallet));
  }

  async getIdentityManagedKeylessWalletCandidate(): Promise<
    IDBWallet | undefined
  > {
    const { wallets } = await this.getAllWallets();
    const wallet = wallets
      .filter((item) => isIdentityManagedKeylessWallet(item))
      .toSorted((a, b) => a.id.localeCompare(b.id))[0];
    if (wallet) {
      await localDb.refillWalletInfo({ wallet });
    }
    return wallet;
  }

  @backgroundMethod()
  async getKeylessWallet(): Promise<IDBWallet | undefined> {
    // TODO remove
    // await timerUtils.wait(1500, { devOnly: true });
    const wallet = await this.getIdentityManagedKeylessWalletCandidate();
    if (wallet && wallet.isKeyless !== true) {
      throw new OneKeyLocalError(
        `Keyless wallet isKeyless is invalid for wallet ${wallet.id}: ${String(
          wallet.isKeyless,
        )}.`,
      );
    }
    return wallet;
  }

  // getAllWallets intentionally includes keyless wallets. A keyless exclusion
  // filter added in #9337 has been deliberately disabled since #9394 — do not
  // re-add it here; hash-dedup paths use localDb.getWalletByHash's own
  // excludeKeylessWallet instead.
  async getAllWallets(params: { refillWalletInfo?: boolean } = {}) {
    let { wallets } = await localDb.getAllWallets();
    let allDevices: IDBDevice[] | undefined;
    if (params.refillWalletInfo) {
      allDevices = (await this.getAllDevices()).devices;
      // Keep newer-version records in storage while hiding hardware vendors
      // that this app cannot safely refill or operate.
      wallets = localDb.filterWalletsByHardwareVendorSupport({
        wallets,
        allDevices,
      });
      const refilledWalletsCache: {
        [walletId: string]: IDBWallet;
      } = {};
      wallets = await Promise.all(
        wallets.map((wallet) =>
          localDb.refillWalletInfo({
            wallet,
            refilledWalletsCache,
            allDevices,
          }),
        ),
      );
    }
    await this.backgroundApi.serviceKeylessCloudSync.syncPersistedCurrentCloudSyncKeylessWalletIdWithWallets(
      wallets,
    );
    return { wallets, allDevices };
  }

  @backgroundMethod()
  async getWallets(options?: IDBGetWalletsParams): Promise<{
    wallets: IDBWallet[];
  }> {
    const r = await localDb.getWallets(options);

    const wallets: IDBWallet[] = r.wallets;

    await this.backgroundApi.serviceKeylessCloudSync.syncPersistedCurrentCloudSyncKeylessWalletIdWithWallets(
      wallets,
      { whenNoKeyless: 'skip' },
    );

    return r;
  }

  private async getWalletProfileForAnalytics(): Promise<
    IAnalyticsUserProfile | undefined
  > {
    const [{ wallets }, botWalletMetadata] = await Promise.all([
      this.getWallets({
        nestedHiddenWallets: true,
        ignoreEmptySingletonWalletAccounts: true,
      }),
      simpleDb.botWallet.getMetadataMap(),
    ]);
    return buildAnalyticsWalletProfile({ wallets, botWalletMetadata });
  }

  @backgroundMethod()
  async reportWalletProfileAnalyticsIfNeeded() {
    const now = Date.now();
    const appStatus = await simpleDb.appStatus.getRawData();
    if (
      !shouldReportAnalyticsWalletProfile({
        lastReportedAt: appStatus?.lastWalletProfileAnalyticsAt,
        now,
      })
    ) {
      return;
    }

    const walletProfile = await this.getWalletProfileForAnalytics();
    if (walletProfile) {
      analytics.updateUserProfile(walletProfile);
    }
    await simpleDb.appStatus.setRawData(
      (value): ISimpleDBAppStatus => ({
        ...value,
        lastWalletProfileAnalyticsAt: now,
      }),
    );
  }

  @backgroundMethod()
  async getAllHdHwQrWallets(options?: IDBGetWalletsParams) {
    const r = await this.getWallets(options);
    const wallets = r.wallets.filter(
      (wallet) =>
        accountUtils.isHdWallet({ walletId: wallet.id }) ||
        accountUtils.isQrWallet({ walletId: wallet.id }) ||
        accountUtils.isHwWallet({
          walletId: wallet.id,
        }),
    );
    return {
      wallets,
    };
  }

  @backgroundMethod()
  async getAllHwQrWalletWithDevice(params?: {
    filterQrWallet?: boolean;
    filterHiddenWallet?: boolean;
    skipDuplicateDevice?: boolean;
    skipDuplicateDeviceSameType?: boolean;
  }) {
    type IFilterCtx = {
      wallet: IDBWallet;
      deviceId?: string;
      isHwWallet: boolean;
      isQrWallet: boolean;
      isHiddenWallet: boolean;
    };

    const { wallets, allDevices } = await this.getAllWallets({
      refillWalletInfo: true,
    });

    const filterQrWallet = params?.filterQrWallet ?? false;
    const filterHiddenWallet = params?.filterHiddenWallet ?? false;
    const skipDuplicateDevice = params?.skipDuplicateDevice ?? false;
    const skipDuplicateDeviceSameType =
      params?.skipDuplicateDeviceSameType ?? false;

    // Map of deviceId -> walletId for hardware wallets
    const deviceToWalletByType: Record<string, string> = {};
    const deviceHasHw: Record<string, string> = {};

    if (skipDuplicateDevice && !skipDuplicateDeviceSameType) {
      for (const w of wallets) {
        if (
          accountUtils.isHwWallet({ walletId: w.id }) &&
          !accountUtils.isHwHiddenWallet({ wallet: w }) &&
          w.associatedDevice
        ) {
          deviceHasHw[w.associatedDevice] = w.id;
        }
      }
    }

    const buildFilterCtx = (wallet: IDBWallet): IFilterCtx => ({
      wallet,
      deviceId: wallet.associatedDevice,
      isHwWallet: accountUtils.isHwWallet({ walletId: wallet.id }),
      isQrWallet: accountUtils.isQrWallet({ walletId: wallet.id }),
      isHiddenWallet: accountUtils.isHwHiddenWallet({ wallet }),
    });

    // Filter valid type
    const isValidType = (ctx: IFilterCtx) => ctx.isHwWallet || ctx.isQrWallet;
    // Filter hidden wallet
    const passesHiddenFilter = (ctx: IFilterCtx) =>
      !filterHiddenWallet || !ctx.isHiddenWallet;
    // Filter QR wallet
    const passesQrFilter = (ctx: IFilterCtx) =>
      !filterQrWallet || !ctx.isQrWallet;

    // Filter duplicate device
    const passesDupFilter = (ctx: IFilterCtx) => {
      if (!ctx.deviceId) return true;

      if (skipDuplicateDeviceSameType) {
        const key = `${ctx.deviceId}:${ctx.isHwWallet ? 'hw' : 'qr'}`;
        return !deviceToWalletByType[key];
      }

      if (skipDuplicateDevice && ctx.isQrWallet) {
        return !deviceHasHw[ctx.deviceId];
      }

      return true;
    };

    const result: {
      [walletId: string]: IHwQrWalletWithDevice;
    } = {};

    for (const wallet of wallets) {
      const ctx = buildFilterCtx(wallet);
      const passes =
        isValidType(ctx) &&
        passesHiddenFilter(ctx) &&
        passesQrFilter(ctx) &&
        passesDupFilter(ctx);

      // eslint-disable-next-line no-continue
      if (!passes) continue;
      if (!ctx.deviceId) {
        // eslint-disable-next-line no-continue
        continue;
      }

      if (skipDuplicateDeviceSameType && ctx.isHwWallet) {
        const key = `${ctx.deviceId}:${ctx.isHwWallet ? 'hw' : 'qr'}`;
        deviceToWalletByType[key] = wallet.id;
      }

      const device = (allDevices ?? []).find((d) => d.id === ctx.deviceId);
      result[wallet.id] = { wallet, device };
    }

    return result;
  }

  @backgroundMethod()
  async existsHwStandardWallet({
    connectId,
    deviceId,
  }: {
    connectId: string;
    deviceId: string;
  }) {
    const device = await this.backgroundApi.localDb.getDeviceByQuery({
      connectId,
      featuresDeviceId: deviceId,
    });
    if (!device) {
      return false;
    }

    const standardWallets =
      await this.backgroundApi.localDb.getNormalHwWalletInSameDevice({
        associatedDevice: device.id,
        excludeMocked: true,
      });

    return standardWallets.length > 0;
  }

  @backgroundMethod()
  async isWalletHasIndexedAccounts({ walletId }: { walletId: string }) {
    const { accounts: indexedAccounts } = await this.getIndexedAccountsOfWallet(
      {
        walletId,
      },
    );
    // TODO use getRecordsCount instead
    if (indexedAccounts.length > 0) {
      return true;
    }
    return false;
  }

  async getAllCredentials() {
    const credentials = await localDb.getAllCredentials();
    const credentialsExisted: IDBCredentialBase[] = [];
    const credentialsRemoved: IDBCredentialBase[] = [];

    for (const credential of credentials) {
      let isRemoved = false;
      if (accountUtils.isHdWallet({ walletId: credential.id })) {
        const wallet = await this.getWalletSafe({ walletId: credential.id });
        if (!wallet) {
          isRemoved = true;
        }
      }
      if (accountUtils.isImportedAccount({ accountId: credential.id })) {
        let accountId = credential.id;
        if (accountUtils.isTonMnemonicCredentialId(credential.id)) {
          accountId = accountUtils.getAccountIdFromTonMnemonicCredentialId({
            credentialId: credential.id,
          });
        }
        const account = await this.getDBAccountSafe({
          accountId,
        });
        if (!account) {
          isRemoved = true;
        }
      }
      if (isRemoved) {
        credentialsRemoved.push(credential);
      } else {
        credentialsExisted.push(credential);
      }
    }
    return {
      credentials: credentialsExisted,
      credentialsRemoved,
    };
  }

  @backgroundMethod()
  async dumpCredentials(): Promise<{
    credentials: Record<string, string>;
    // Credential ids skipped because the local secret envelope layer was
    // transiently unavailable while unwrapping them (see caller handling).
    unavailableCredentialIds: string[];
  }> {
    const { credentials } = await this.getAllCredentials();
    const unavailableCredentialIds: string[] = [];
    const entries = await Promise.all(
      credentials.map(async ({ credential: rawCredential, id }) => {
        const rawPortableCredential = normalizePortableCredential({
          credential: rawCredential,
        });
        if (rawPortableCredential) {
          return [id, rawPortableCredential] as const;
        }

        if (!shouldUnwrapCredentialForPortableExport(rawCredential)) {
          return undefined;
        }

        try {
          const credential = await localDb.getCredentialInner({
            credentialId: id,
          });
          const portableCredential = normalizePortableCredential({
            credential: credential.credential,
          });
          if (!portableCredential) {
            return undefined;
          }
          return [id, portableCredential] as const;
        } catch (error) {
          // Skip credentials whose local secret envelope layer is transiently
          // unavailable (keychain busy / pre-first-unlock on native; IndexedDB
          // CryptoKey missing or unreadable on web-ext) instead of aborting the
          // entire export via Promise.all. Genuine ciphertext corruption and any
          // other error still propagate so they are not silently dropped.
          if (error instanceof LocalSecretEnvelopeUnavailable) {
            unavailableCredentialIds.push(id);
            return undefined;
          }
          throw error;
        }
      }),
    );
    return {
      credentials: Object.fromEntries(
        entries.filter((entry): entry is readonly [string, string] =>
          Boolean(entry),
        ),
      ),
      unavailableCredentialIds,
    };
  }

  @backgroundMethod()
  async preflightWalletLocalSecretEnvelope({
    credentialId,
    expiresAt,
  }: {
    credentialId: string;
    expiresAt: number;
  }) {
    if (Date.now() >= expiresAt || (await appIsLocked.get())) {
      return undefined;
    }
    return localDb.preflightWalletLocalSecretEnvelope(credentialId, expiresAt);
  }

  @backgroundMethod()
  async getCredentialDecryptFromCredential({
    credential,
    password,
  }: {
    credential: string;
    password: string;
  }) {
    ensureSensitiveTextEncoded(password);
    const rs = await decryptRevealableSeed({
      rs: credential,
      password,
      ...getPbkdf2KdfParamsForNonDbTx(),
    });
    const mnemonic = revealEntropyToMnemonic(rs.entropyWithLangPrefixed);
    return { rs, mnemonic };
  }

  @backgroundMethod()
  async getCredentialDecrypt({
    password,
    credentialId,
  }: {
    credentialId: string;
    password: string;
  }) {
    ensureSensitiveTextEncoded(password);
    const dbCredential = await localDb.getCredentialInner({ credentialId });
    const { mnemonic, rs } = await this.getCredentialDecryptFromCredential({
      password,
      credential: dbCredential.credential,
    });
    return {
      rs,
      dbCredential,
      mnemonic,
    };
  }

  @backgroundMethod()
  async getIndexedAccount({ id }: { id: string }) {
    return this.getIndexedAccountWithMemo({ id });
  }

  getIndexedAccountWithMemo = memoizee(
    ({ id }: { id: string }) => localDb.getIndexedAccount({ id }),
    {
      maxAge: timerUtils.getTimeDurationMs({ seconds: 10 }),
    },
  );

  @backgroundMethod()
  async getIndexedAccountSafe({ id }: { id: string }) {
    return localDb.getIndexedAccountSafe({ id });
  }

  @backgroundMethod()
  async getIndexedAccountByAccount({
    account,
  }: {
    account: IDBAccount | undefined;
  }) {
    return localDb.getIndexedAccountByAccount({ account });
  }

  async buildPrepareHdOrHwIndexes({
    indexedAccountId,
    indexes,
  }: {
    indexedAccountId: string | undefined;
    indexes: number[] | undefined;
  }) {
    const usedIndexes = indexes || [];
    if (indexedAccountId) {
      const indexedAccount = await this.getIndexedAccount({
        id: indexedAccountId,
      });
      usedIndexes.unshift(indexedAccount.index);
    }
    if (usedIndexes.some((index) => index >= 2 ** 31)) {
      throw new OneKeyInternalError(
        'addHDAccounts ERROR: Invalid child index, should be less than 2^31.',
      );
    }
    if (usedIndexes.length <= 0) {
      throw new OneKeyInternalError({
        message: 'addHDAccounts ERROR: indexed is empty',
      });
    }
    return usedIndexes;
  }

  async getPrepareHDOrHWAccountsParams({
    walletId,
    networkId,
    indexes,
    names,
    indexedAccountId,
    deriveType,
    confirmOnDevice,
    hwAllNetworkPrepareAccountsResponse,
    isVerifyAddressAction,
    customReceiveAddressPath,
    hdCredentialCacheScopeId,
    isAutoCreateMultiNetwork,
    hardwareOperationContext,
  }: {
    walletId: string | undefined;
    networkId: string | undefined;
    indexes?: Array<number>;
    names?: Array<string>; // custom names
    indexedAccountId: string | undefined;
    deriveType: IAccountDeriveTypes;
    confirmOnDevice?: EConfirmOnDeviceType;
    hwAllNetworkPrepareAccountsResponse?: IHwAllNetworkPrepareAccountsResponse;
    isVerifyAddressAction?: boolean;
    customReceiveAddressPath?: string;
    hdCredentialCacheScopeId?: string;
    isAutoCreateMultiNetwork?: boolean;
    hardwareOperationContext?: IHardwareOperationContext;
  }) {
    if (!walletId) {
      throw new OneKeyLocalError('walletId is required');
    }
    if (!networkId) {
      throw new OneKeyLocalError('networkId is required');
    }
    if (!deriveType) {
      throw new OneKeyLocalError('deriveType is required');
    }
    const { isHardware, password, deviceParams } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByWallet({
        walletId,
        reason: EReasonForNeedPassword.Default,
      });

    const wallet = await this.getWalletSafe({
      walletId,
    });
    if (password && wallet && accountUtils.isHdWallet({ walletId })) {
      if (!accountUtils.isValidWalletXfp({ xfp: wallet.xfp })) {
        setTimeout(async () => {
          await this.generateHDWalletMissingHashAndXfp({
            password,
            hdWallets: [wallet].filter(Boolean),
          });
        }, 1000);
      }
    }

    // canAutoCreateNextAccount
    // skip exists account added
    // postAccountAdded
    // active first account

    const usedIndexes = await this.buildPrepareHdOrHwIndexes({
      indexedAccountId,
      indexes,
    });

    // const usedPurpose = await getVaultSettingsDefaultPurpose({ networkId });
    const deriveInfo =
      await this.backgroundApi.serviceNetwork.getDeriveInfoOfNetwork({
        networkId,
        deriveType,
      });

    const chainExtraParams = await this.prepareHDOrHWAccountChainExtraParams({
      networkId,
      indexedAccountId,
      deriveType,
      customReceiveAddressPath,
    });

    let prepareParams:
      | IPrepareHdAccountsParams
      | IPrepareHardwareAccountsParams;
    if (isHardware) {
      const checkedDeviceParams = checkIsDefined(deviceParams);
      const hwParams: IPrepareHardwareAccountsParams = {
        deviceParams: withHardwareOperationContext(
          {
            ...checkedDeviceParams,
            confirmOnDevice,
          },
          hardwareOperationContext,
        ),

        indexes: usedIndexes,
        names,
        deriveInfo,
        hwAllNetworkPrepareAccountsResponse,
        chainExtraParams,
        isAutoCreateMultiNetwork,
      };
      prepareParams = hwParams;
    } else {
      const hdParams: IPrepareHdAccountsParams = {
        // type: 'ADD_ACCOUNTS', // for hardware only?
        password,

        indexes: usedIndexes,
        names,
        deriveInfo,
        hdCredentialCacheScopeId,
        // purpose: usedPurpose,
        // deriveInfo, // TODO pass deriveInfo to generate id and name
        // skipCheckAccountExist, // BTC required
      };
      prepareParams = hdParams;
    }

    // QR wallets go through HD path (isHardware=false) but need chainExtraParams
    // for fresh address verification via batchGetAddresses
    if (accountUtils.isQrWallet({ walletId }) && chainExtraParams) {
      (prepareParams as any).chainExtraParams = chainExtraParams;
    }

    prepareParams.isVerifyAddressAction = isVerifyAddressAction;

    return {
      deviceParams,
      prepareParams,
      walletId,
      networkId,
    };
  }

  async prepareHdOrHwAccounts(params: IAddHDOrHWAccountsParams) {
    // addHDOrHWAccounts
    const {
      skipCloseHardwareUiStateDialog,
      skipDeviceCancel,
      skipDeviceCancelAtFirst,
      hideCheckingDeviceLoading,
      skipWaitingAnimationAtFirst,
      oneKeyOperationLease,
    } = params;

    const { prepareParams, deviceParams, networkId, walletId } =
      await this.getPrepareHDOrHWAccountsParams(params);

    try {
      defaultLogger.account.accountCreatePerf.prepareHdOrHwAccountsStart(
        params,
      );

      const vault = await vaultFactory.getWalletOnlyVault({
        networkId,
        walletId,
      });

      const r =
        await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
          async () => {
            // addHDOrHWAccounts
            const accounts = await vault.keyring.prepareAccounts(prepareParams);
            return {
              vault,
              accounts,
              networkId,
              walletId,
            };
          },
          {
            deviceParams,
            skipCloseHardwareUiStateDialog,
            skipDeviceCancel,
            skipDeviceCancelAtFirst,
            hideCheckingDeviceLoading,
            debugMethodName: 'keyring.prepareAccounts',
            skipWaitingAnimationAtFirst,
            oneKeyOperationLease,
          },
        );

      defaultLogger.account.accountCreatePerf.prepareHdOrHwAccountsEnd(params);
      return r;
    } catch (error) {
      // TODO merge with EmptyAccount\canCreateAddress\isNetworkNotMatched\EmptyAccount
      if (
        networkId &&
        accountUtils.isQrWallet({ walletId }) &&
        errorUtils.isErrorByClassName({
          error,
          className: [
            EOneKeyErrorClassNames.VaultKeyringNotDefinedError,
            EOneKeyErrorClassNames.OneKeyErrorNotImplemented,
          ],
        })
      ) {
        const network = await this.backgroundApi.serviceNetwork.getNetworkSafe({
          networkId,
        });
        throw new OneKeyError({
          message: appLocale.intl.formatMessage(
            {
              id: ETranslations.wallet_unsupported_network_title,
            },
            {
              network: network?.name || '',
            },
          ),
        });
      }
      throw error;
    }
  }

  @backgroundMethod()
  async addBatchCreatedHdOrHwAccount({
    walletId,
    networkId,
    account,
    indexedAccountNames,
    skipEventEmit,
    applyRestoreSyncPolicy,
    publicAccountCreationContext,
  }: {
    walletId: string;
    networkId: string;
    account: IBatchCreateAccount;
    indexedAccountNames?: {
      [index: number]: string;
    };
    skipEventEmit?: boolean;
    applyRestoreSyncPolicy?: boolean;
    publicAccountCreationContext?: IPublicAccountCreationContext;
  }) {
    const {
      addressDetail: _addressDetail,
      existsInDb: _existsInDb,
      displayAddress: _displayAddress,
      ...dbAccount
    } = account;
    if (isNil(dbAccount.pathIndex)) {
      throw new OneKeyLocalError(
        'addBatchCreatedHdOrHwAccount ERROR: pathIndex is required',
      );
    }
    if (!isPublicAccountCreationContext(publicAccountCreationContext)) {
      await this.addIndexedAccount({
        walletId,
        indexes: [dbAccount.pathIndex],
        skipIfExists: true,
        names: indexedAccountNames,
        applyRestoreSyncPolicy,
      });
    }
    await localDb.addAccountsToWallet({
      allAccountsBelongToNetworkId: networkId,
      walletId,
      accounts: [dbAccount],
      skipEventEmit,
      applyRestoreSyncPolicy,
      publicAccountCreationContext,
      publicAccountIndexedNames: indexedAccountNames,
    });
    await syncCreatedPublicAccountsToLocalSiblings({
      backgroundApi: this.backgroundApi,
      walletId,
      accounts: [dbAccount],
      skipEventEmit,
      applyRestoreSyncPolicy,
    });
  }

  @backgroundMethod()
  async addHDOrHWAccountsFn(
    params: IAddHDOrHWAccountsParams,
  ): Promise<IAddHDOrHWAccountsResult | undefined> {
    // addHDOrHWAccounts
    const {
      walletId,
      networkId,
      deriveType,
      indexes,
      indexedAccountId,
      ...others
    } = params;

    const usedIndexes = await this.buildPrepareHdOrHwIndexes({
      indexedAccountId,
      indexes,
    });

    const { accountsForCreate } =
      await this.backgroundApi.serviceBatchCreateAccount.startBatchCreateAccountsFlow(
        {
          mode: 'normal',
          params: {
            walletId: walletId || '',
            networkId: networkId || '',
            deriveType,
            indexes: usedIndexes,
            saveToDb: true,
            ...others,
          },
        },
      );

    // If indexedAccountId is empty, try to get it from the first created account
    let resultIndexedAccountId = indexedAccountId;
    if (!resultIndexedAccountId && accountsForCreate.length > 0) {
      resultIndexedAccountId = accountsForCreate[0].indexedAccountId;
    }

    return {
      networkId: networkId || '',
      walletId: walletId || '',
      indexedAccountId: resultIndexedAccountId,
      accounts: accountsForCreate,
      indexes,
      deriveType,
    };
  }

  @backgroundMethod()
  @toastIfError()
  async addHDOrHWAccountsForUserCreation(params: IAddHDOrHWAccountsParams) {
    return withPublicAccountCreationContext((publicAccountCreationContext) =>
      this.addHDOrHWAccountsFn({ ...params, publicAccountCreationContext }),
    );
  }

  @backgroundMethod()
  @toastIfError()
  async addHDOrHWAccounts(params: IAddHDOrHWAccountsParams) {
    return this.addHDOrHWAccountsFn(params);
  }

  @backgroundMethod()
  @toastIfError()
  async restoreAccountsToWallet(params: {
    walletId: string;
    accounts: IDBAccount[];
    importedCredential?: string;
    applyRestoreSyncPolicy?: boolean;
  }) {
    const { walletId, accounts, importedCredential, applyRestoreSyncPolicy } =
      params;
    const wallet = await this.getWalletSafe({ walletId });
    const shouldCreateIndexAccount =
      accountUtils.isHdWallet({ walletId }) ||
      accountUtils.isHwWallet({ walletId });
    if (shouldCreateIndexAccount) {
      await Promise.all(
        accounts.map(async (account) => {
          const { idSuffix } = accountUtils.parseAccountId({
            accountId: account.id,
          });
          const indexedAccountNo = account.indexedAccountId
            ? accountUtils.parseIndexedAccountId({
                indexedAccountId: account.indexedAccountId,
              }).index
            : 0;
          const indexedAccountId = accountUtils.buildIndexedAccountId({
            walletId,
            index: indexedAccountNo,
          });
          account.id = accountUtils.buildHDAccountId({
            walletId,
            networkImpl: account.impl,
            index: account.pathIndex,
            template: account.template,
            idSuffix,
            isUtxo: account.type === EDBAccountType.UTXO,
          });
          account.indexedAccountId = indexedAccountId;
        }),
      );
    }
    // restoreAccountsToWallet
    const { existsAccounts } = await localDb.addAccountsToWallet({
      walletId,
      accounts,
      importedCredential,
      applyRestoreSyncPolicy,
    });
    if (shouldCreateIndexAccount) {
      const indexedAccountNames = Object.fromEntries(
        accounts
          .filter(
            (
              account,
            ): account is IDBAccount & {
              indexedAccountId: string;
              pathIndex: number;
            } =>
              !isNil(account.pathIndex) &&
              !!account.indexedAccountId &&
              !!account.name,
          )
          .map((account) => [account.pathIndex, account.name]),
      );
      await this.addIndexedAccount({
        walletId,
        indexes: accounts.map((account) =>
          account.indexedAccountId
            ? accountUtils.parseIndexedAccountId({
                indexedAccountId: account.indexedAccountId,
              }).index
            : 0,
        ),
        skipIfExists: true,
        names: indexedAccountNames,
        applyRestoreSyncPolicy,
      });
      for (const account of accounts) {
        const isAccountExists = existsAccounts.some(
          (existsAccount) => existsAccount.id === account.id,
        );
        if (applyRestoreSyncPolicy || !isAccountExists) {
          if (wallet?.xfp && account.indexedAccountId) {
            await this.setUniversalIndexedAccountName({
              name: account.name,
              indexedAccountId: account.indexedAccountId,
              index: accountUtils.parseIndexedAccountId({
                indexedAccountId: account.indexedAccountId,
              }).index,
              walletXfp: wallet.xfp,
              applyRestoreSyncPolicy,
            });
          } else {
            await this.setAccountName({
              name: account.name,
              indexedAccountId: account.indexedAccountId,
              applyRestoreSyncPolicy,
            });
          }
        }
      }
    }
  }

  @backgroundMethod()
  async validateGeneralInputOfImporting({
    input,
    networkId,
    ...others
  }: IValidateGeneralInputParams & {
    networkId: string;
  }): Promise<IGeneralInputValidation> {
    ensureSensitiveTextEncoded(input);
    const vault = await vaultFactory.getChainOnlyVault({
      networkId,
    });
    const result = await vault.validateGeneralInput({ input, ...others });
    return result;
  }

  @backgroundMethod()
  async getNetworkSupportedExportKeyTypes({
    networkId,
    exportType,
    accountId,
  }: {
    networkId: string;
    exportType: IExportKeyType;
    accountId?: string;
  }) {
    const settings = await getVaultSettings({ networkId });
    let keyTypes: ECoreApiExportedSecretKeyType[] | undefined;
    if (exportType === 'privateKey') {
      keyTypes = settings.supportExportedSecretKeys?.filter((item) =>
        [
          ECoreApiExportedSecretKeyType.privateKey,
          ECoreApiExportedSecretKeyType.xprvt,
        ].includes(item),
      );
    }
    if (exportType === 'publicKey') {
      keyTypes = settings.supportExportedSecretKeys?.filter((item) =>
        [
          ECoreApiExportedSecretKeyType.publicKey,
          ECoreApiExportedSecretKeyType.xpub,
        ].includes(item),
      );
    }
    if (exportType === 'mnemonic') {
      if (accountId) {
        const hasMnemonic = await this.hasTonImportedAccountMnemonic({
          accountId,
        });
        if (hasMnemonic) {
          keyTypes = settings.supportExportedSecretKeys?.filter((item) =>
            [ECoreApiExportedSecretKeyType.mnemonic].includes(item),
          );
        }
      }
    }
    return keyTypes;
  }

  @backgroundMethod()
  @toastIfError()
  async exportAccountKeysByType({
    accountId,
    indexedAccountId,
    networkId,
    deriveType,
    exportType,
  }: {
    accountId: string | undefined;
    indexedAccountId: string | undefined;
    networkId: string;
    deriveType: IAccountDeriveTypes | undefined;
    exportType: IExportKeyType;
    accountName: string | undefined;
  }) {
    if (!accountId && !indexedAccountId) {
      throw new OneKeyLocalError('accountId or indexedAccountId is required');
    }
    if (accountId && indexedAccountId) {
      throw new OneKeyLocalError(
        'accountId and indexedAccountId can not be used at the same time',
      );
    }
    let dbAccountId = accountId;
    if (indexedAccountId) {
      if (!deriveType) {
        throw new OneKeyLocalError('deriveType required');
      }
      dbAccountId = await this.getDbAccountIdFromIndexedAccountId({
        indexedAccountId,
        networkId,
        deriveType,
      });
    }
    if (!dbAccountId) {
      throw new OneKeyLocalError('dbAccountId required');
    }
    const dbAccount = await this.getDBAccountSafe({
      accountId: dbAccountId,
    });

    if (!dbAccount) {
      const network = await this.backgroundApi.serviceNetwork.getNetworkSafe({
        networkId,
      });
      let deriveInfo: IAccountDeriveInfo | undefined;
      let deriveItems: IAccountDeriveInfoItems[] | undefined;
      if (deriveType) {
        deriveInfo =
          await this.backgroundApi.serviceNetwork.getDeriveInfoOfNetwork({
            networkId,
            deriveType,
          });
        deriveItems =
          await this.backgroundApi.serviceNetwork.getDeriveInfoItemsOfNetwork({
            networkId,
          });
      }
      throw new OneKeyLocalError(
        appLocale.intl.formatMessage(
          {
            id: ETranslations.global_private_key_error,
          },
          {
            network: network?.name || '',
            path:
              deriveItems?.length && deriveItems?.length > 1
                ? deriveInfo?.label || deriveType || ''
                : '',
          },
        ),
      );
    }
    const keyTypes = await this.getNetworkSupportedExportKeyTypes({
      networkId,
      exportType,
    });
    const keyType = keyTypes?.[0];
    if (!keyType) {
      // throw new OneKeyLocalError(
      //   appLocale.intl.formatMessage({
      //     id: ETranslations.hardware_not_support,
      //   }),
      // );
      throw new OneKeyLocalError('Export keyType not found for the network');
    }
    if (exportType === 'privateKey') {
      return this.exportAccountSecretKey({
        accountId: dbAccountId,
        networkId,
        keyType,
      });
    }
    if (exportType === 'publicKey') {
      return this.exportAccountPublicKey({
        accountId: dbAccountId,
        networkId,
        keyType,
      });
    }
    throw new OneKeyLocalError(
      `exportType not supported: ${String(exportType)}`,
    );
  }

  @backgroundMethod()
  @toastIfError()
  async exportAccountSecretKey({
    accountId,
    networkId,
    keyType,
  }: {
    accountId: string;
    networkId: string;
    keyType: ECoreApiExportedSecretKeyType;
  }): Promise<string> {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const { password } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId,
        reason: EReasonForNeedPassword.Security,
      });
    return vault.keyring.exportAccountSecretKeys({
      password,
      keyType,
    });
  }

  @backgroundMethod()
  @toastIfError()
  async exportAccountPublicKey({
    accountId,
    networkId,
    keyType,
  }: {
    accountId: string;
    networkId: string;
    keyType: ECoreApiExportedSecretKeyType;
  }): Promise<string | undefined> {
    const buildResult = async (account: IDBAccount | undefined) => {
      if (!account) {
        throw new OneKeyLocalError(
          'exportAccountPublicKey ERROR: account not found',
        );
      }
      let publicKey: string | undefined;
      if (keyType === ECoreApiExportedSecretKeyType.publicKey) {
        publicKey = account?.pub;
      }
      if (keyType === ECoreApiExportedSecretKeyType.xpub) {
        publicKey = (account as IDBUtxoAccount | undefined)?.xpub;
      }
      if (!publicKey) {
        throw new OneKeyLocalError('publicKey not found');
      }
      return publicKey;
    };
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId,
        reason: EReasonForNeedPassword.Security,
      });
    const account: IDBAccount | undefined = await this.getAccount({
      accountId,
      networkId,
    });
    if (accountUtils.isHwOrQrAccount({ accountId })) {
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      const indexedAccountId = account.indexedAccountId;
      const { deriveType } =
        await this.backgroundApi.serviceNetwork.getDeriveTypeByDBAccount({
          networkId,
          account,
        });
      const { prepareParams } = await this.getPrepareHDOrHWAccountsParams({
        walletId,
        networkId,
        indexedAccountId,
        deriveType,
        confirmOnDevice: EConfirmOnDeviceType.EveryItem,
      });

      // const accounts = await vault.keyring.prepareAccounts(prepareParams);
      const { accountsForCreate } =
        await this.backgroundApi.serviceBatchCreateAccount.previewBatchBuildAccounts(
          {
            walletId,
            networkId,
            deriveType,
            indexes: prepareParams.indexes,
            showOnOneKey: true,
          },
        );
      return buildResult(accountsForCreate?.[0]);
    }
    return buildResult(account);
  }

  @backgroundMethod()
  @toastIfError()
  async addImportedAccount({
    input,
    networkId,
    deriveType,
    name,
    shouldCheckDuplicateName,
  }: {
    input: string;
    networkId: string;
    deriveType: IAccountDeriveTypes | undefined;
    name?: string;
    shouldCheckDuplicateName?: boolean;
  }) {
    ensureSensitiveTextEncoded(input);
    const walletId = WALLET_TYPE_IMPORTED;
    const vault = await vaultFactory.getWalletOnlyVault({
      networkId,
      walletId,
    });
    const { privateKey } = await vault.getPrivateKeyFromImported({ input });
    return this.addImportedAccountWithCredential({
      credential: privateKey,
      networkId,
      deriveType,
      name,
      shouldCheckDuplicateName,
    });
  }

  async prepareHyperLiquidAgentCredential(
    params: ICoreHyperLiquidAgentCredential,
  ) {
    ensureSensitiveTextEncoded(params.privateKey);
    const decodedPrivateKey = await decodeSensitiveTextAsync({
      encodedText: params.privateKey,
      ...getPbkdf2KdfParamsForNonDbTxNoCache(),
    });
    const agentWallet = new ethers.Wallet(decodedPrivateKey);
    const credential: ICoreHyperLiquidAgentCredential = {
      userAddress: params.userAddress,
      agentName: params.agentName,
      privateKey: decodedPrivateKey,
      agentAddress: agentWallet.address,
      validUntil: params.validUntil,
    };
    return { credential };
  }

  @backgroundMethod()
  @toastIfError()
  async addOrUpdateHyperLiquidAgentCredential(
    params: ICoreHyperLiquidAgentCredential,
  ): Promise<{
    credentialId: string;
  }> {
    const credentialId = accountUtils.buildHyperLiquidAgentCredentialId({
      userAddress: params.userAddress,
      agentName: params.agentName,
    });
    try {
      return await this.addHyperLiquidAgentCredential(params);
    } catch (error) {
      const existingCredential = await localDb.getCredentialSafe(credentialId);
      if (!existingCredential) {
        throw error;
      }
      return this.updateHyperLiquidAgentCredential(params);
    }
  }

  @backgroundMethod()
  @toastIfError()
  async addHyperLiquidAgentCredential(
    params: ICoreHyperLiquidAgentCredential,
  ): Promise<{
    credentialId: string;
  }> {
    const { credential } = await this.prepareHyperLiquidAgentCredential(params);
    const { credentialId } = await localDb.addHyperLiquidAgentCredential({
      credential,
    });
    return {
      credentialId,
    };
  }

  @backgroundMethod()
  @toastIfError()
  async updateHyperLiquidAgentCredential(
    params: ICoreHyperLiquidAgentCredential,
  ): Promise<{
    credentialId: string;
  }> {
    const { credential } = await this.prepareHyperLiquidAgentCredential(params);
    const { credentialId } = await localDb.updateHyperLiquidAgentCredential({
      credential,
    });
    return {
      credentialId,
    };
  }

  @backgroundMethod()
  async getHyperLiquidAgentCredentialInfo({
    userAddress,
    agentName,
  }: {
    userAddress: string;
    agentName: EHyperLiquidAgentName;
  }): Promise<Omit<ICoreHyperLiquidAgentCredential, 'privateKey'> | undefined> {
    // Status checks treat a missing/unreadable credential as `undefined` so the
    // caller can gracefully fall back to the re-approval flow. The signing path
    // (WalletHyperliquidProxy -> localDb.getHyperLiquidAgentCredential) stays
    // fail-closed and is intentionally NOT affected by this catch.
    let credential: ICoreHyperLiquidAgentCredential | undefined;
    try {
      credential = await localDb.getHyperLiquidAgentCredential({
        userAddress,
        agentName,
      });
    } catch {
      defaultLogger.app.error.log(
        'HyperLiquid agent credential info read failed',
      );
      return undefined;
    }
    if (!credential) {
      return undefined;
    }
    return {
      userAddress: credential.userAddress,
      agentName: credential.agentName,
      agentAddress: credential.agentAddress,
      validUntil: credential.validUntil,
    };
  }

  private extractUserAddressFromCredentialId(credentialId: string): string {
    // Format: hyperliquid-agent--{userAddress}--{agentName}
    const parts = credentialId.split('--');
    if (
      parts.length !== 3 ||
      parts[0] !==
        accountUtils.HYPERLIQUID_AGENT_CREDENTIAL_PREFIX.replace('--', '')
    ) {
      throw new OneKeyLocalError(
        `Invalid HyperLiquid agent credential ID format: ${credentialId}`,
      );
    }
    return parts[1]; // userAddress
  }

  private async shouldDeleteCredential({
    addressRecord,
    deletedInfo,
  }: {
    addressRecord: IDBAddress | null;
    deletedInfo: {
      walletId?: string;
      indexedAccountId?: string;
      accountId?: string;
    };
  }): Promise<boolean> {
    if (!addressRecord) {
      return false;
    }

    const addressOwners = Object.entries(addressRecord.wallets);
    const isDeletedOwner = ([walletId, accountOrIndexedAccountId]: [
      string,
      string,
    ]) =>
      Boolean(
        (deletedInfo.walletId && walletId === deletedInfo.walletId) ||
        (deletedInfo.accountId &&
          accountOrIndexedAccountId === deletedInfo.accountId) ||
        (deletedInfo.indexedAccountId &&
          accountOrIndexedAccountId === deletedInfo.indexedAccountId),
      );

    if (!addressOwners.some(isDeletedOwner)) {
      return false;
    }

    for (const [walletId, accountOrIndexedAccountId] of addressOwners) {
      if (isDeletedOwner([walletId, accountOrIndexedAccountId])) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const wallet = await localDb.getWalletSafe({ walletId });
      if (
        !wallet ||
        localDb.isTempWalletRemoved({ wallet }) ||
        accountUtils.isWalletDeprecatedOrMocked(wallet)
      ) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const [account, indexedAccount] = await Promise.all([
        localDb.getAccountSafe({ accountId: accountOrIndexedAccountId }),
        localDb.getIndexedAccountSafe({ id: accountOrIndexedAccountId }),
      ]);
      if (account || indexedAccount) {
        return false;
      }
    }

    return true;
  }

  @backgroundMethod()
  async removeHyperLiquidAgentCredentialsByUserAddresses({
    userAddresses,
  }: {
    userAddresses: string[];
  }): Promise<number> {
    const normalizedUserAddresses = new Set(
      userAddresses
        .map((address) => address.trim().toLowerCase())
        .filter(Boolean),
    );
    if (!normalizedUserAddresses.size) {
      return 0;
    }

    const allCredentials = await localDb.getAllHyperLiquidAgentCredentials();
    const credentialsToDelete = allCredentials.filter((credential) => {
      try {
        return normalizedUserAddresses.has(
          this.extractUserAddressFromCredentialId(credential.id).toLowerCase(),
        );
      } catch {
        return false;
      }
    });
    if (credentialsToDelete.length) {
      await localDb.removeCredentials({ credentials: credentialsToDelete });
    }
    return credentialsToDelete.length;
  }

  @backgroundMethod()
  async cleanupOrphanedHyperLiquidAgentCredentials({
    walletId,
    indexedAccountId,
    accountId,
  }: {
    walletId?: string;
    indexedAccountId?: string;
    accountId?: string;
  }): Promise<void> {
    try {
      await timerUtils.wait(1000);
      if (indexedAccountId || accountId) {
        // eslint-disable-next-line no-param-reassign
        walletId = undefined;
      }
      const deletedInfo = {
        walletId,
        indexedAccountId,
        accountId,
      };
      // Get all HyperLiquid agent credentials
      const allCredentials = await localDb.getAllHyperLiquidAgentCredentials();

      const credentialsToDelete: IDBCredentialBase[] = [];
      // Process each credential
      for (const credential of allCredentials) {
        try {
          // Extract userAddress from credential ID
          const userAddress = this.extractUserAddressFromCredentialId(
            credential.id,
          );

          // Use existing address lookup table to check if address still exists
          const addressRecord = await localDb.getAddressByNetworkImpl({
            networkId: PERPS_NETWORK_ID,
            normalizedAddress: userAddress.toLowerCase(),
          });

          // Check if this credential should be deleted
          if (
            await this.shouldDeleteCredential({
              addressRecord,
              deletedInfo,
            })
          ) {
            credentialsToDelete.push(credential);
          }
        } catch (error) {
          // Log error but continue processing other credentials
          console.warn(
            `Failed to process HyperLiquid agent credential ${credential.id}:`,
            error,
          );
        }
      }

      if (credentialsToDelete.length) {
        await localDb.removeCredentials({ credentials: credentialsToDelete });
      }
    } catch (error) {
      // Log error but don't throw to avoid breaking main deletion flow
      console.error('Failed to cleanup HyperLiquid agent credentials:', error);
    }
  }

  @backgroundMethod()
  @toastIfError()
  async addImportedAccountWithCredential(params: {
    name?: string;
    fallbackName?: string;
    shouldCheckDuplicateName?: boolean;
    credential: string;
    networkId: string;
    deriveType: IAccountDeriveTypes | undefined;
    skipAddIfNotEqualToAddress?: string;
    skipEventEmit?: boolean;
    applyRestoreSyncPolicy?: boolean;
  }): Promise<{
    networkId: string;
    walletId: string;
    accounts: IDBAccount[];
    isOverrideAccounts: boolean;
  }> {
    return this.addImportedAccountWithCredentialBase(params);
  }

  async addImportedAccountWithCredentialBase(
    {
      credential,
      credentialRaw,
      password: inputPassword,
      networkId,
      deriveType,
      name,
      fallbackName,
      shouldCheckDuplicateName,
      skipAddIfNotEqualToAddress,
      skipEventEmit,
      applyRestoreSyncPolicy,
    }: {
      name?: string;
      fallbackName?: string;
      shouldCheckDuplicateName?: boolean;
      credential?: string;
      credentialRaw?: string;
      password?: string;
      networkId: string;
      deriveType: IAccountDeriveTypes | undefined;
      skipAddIfNotEqualToAddress?: string;
      skipEventEmit?: boolean;
      applyRestoreSyncPolicy?: boolean;
    },
    { allowRetiredNetwork }: { allowRetiredNetwork?: boolean } = {},
  ): Promise<{
    networkId: string;
    walletId: string;
    accounts: IDBAccount[];
    isOverrideAccounts: boolean;
  }> {
    if (platformEnv.isWebDappMode) {
      throw new OneKeyLocalError(
        'addImportedAccountWithCredential ERROR: Not supported in Dapp mode',
      );
    }
    const walletId = WALLET_TYPE_IMPORTED;

    if (shouldCheckDuplicateName && name) {
      await localDb.ensureAccountNameNotDuplicate({
        name,
        walletId,
      });
    }

    const vault = await vaultFactory.getWalletOnlyVault({
      networkId,
      walletId,
    });
    // Internal restore paths can already hold the decoded private key. Keep
    // the raw value in the call stack only and avoid re-wrapping it.
    let privateKeyDecoded = credentialRaw;
    if (!privateKeyDecoded) {
      if (!credential) {
        throw new OneKeyLocalError(
          'addImportedAccountWithCredential ERROR: Credential is required',
        );
      }
      // TODO privateKey should be HEX format
      ensureSensitiveTextEncoded(credential);
      privateKeyDecoded = await this.withImportedAccountTrace({
        stage: 'decodeImportedPrivateKey',
        targetType: 'credential',
        networkId,
        task: () =>
          decodeSensitiveTextAsync({
            encodedText: credential,
          }),
      });
    }
    if (!privateKeyDecoded) {
      throw new OneKeyLocalError(
        'addImportedAccountWithCredential ERROR: Private key is required',
      );
    }
    let privateKeyDecodedForEncrypt = privateKeyDecoded;

    let password = inputPassword;
    if (!password) {
      ({ password } =
        await this.backgroundApi.servicePassword.promptPasswordVerifyByWallet({
          walletId,
          hardwareCallContext: EHardwareCallContext.BACKGROUND_TASK,
        }));
    }
    ensureSensitiveTextEncoded(password);
    // Resolve WebCrypto KDF only before the IndexedDB write transaction starts.
    const kdfParams = getPbkdf2KdfParamsForNonDbTx();
    const encryptImportedCredentialProbeId =
      this.buildImportedAccountKdfProbeId('encrypt-credential');
    clearPbkdf2InvocationByProbeId(encryptImportedCredentialProbeId);
    const credentialEncrypt = await this.withImportedAccountTrace({
      stage: 'encryptImportedCredential',
      targetType: 'credential',
      networkId,
      task: () =>
        encryptImportedCredential({
          credential: {
            privateKey: privateKeyDecodedForEncrypt,
          },
          password,
          ...kdfParams,
          debugCryptoProbeId: encryptImportedCredentialProbeId,
        }),
    });
    privateKeyDecodedForEncrypt = '';
    privateKeyDecoded = '';
    await this.recordImportedAccountKdfProbe({
      stage: 'encryptImportedCredentialKdf',
      targetType: 'credential',
      networkId,
      kdfParams,
      probeId: encryptImportedCredentialProbeId,
    });
    const prepareImportedAccountProbeId =
      this.buildImportedAccountKdfProbeId('prepare-account');
    clearPbkdf2InvocationByProbeId(prepareImportedAccountProbeId);
    const params: IPrepareImportedAccountsParams = {
      password,
      name: name || '',
      importedCredential: credentialEncrypt,
      networks: [networkId],
      createAtNetwork: networkId,
      allowRetiredNetwork,
      ...kdfParams,
      debugCryptoProbeId: prepareImportedAccountProbeId,
    };
    if (deriveType) {
      const deriveInfo = await this.withImportedAccountTrace({
        stage: 'getImportedAccountDeriveInfo',
        networkId,
        deriveType,
        task: () =>
          this.backgroundApi.serviceNetwork.getDeriveInfoOfNetwork({
            networkId,
            deriveType,
          }),
      });
      if (deriveInfo) params.deriveInfo = deriveInfo;
    }

    // addImportedAccount
    const accounts = await this.withImportedAccountTrace({
      stage: 'prepareImportedAccount',
      networkId,
      deriveType,
      task: () => vault.keyring.prepareAccounts(params),
    });
    await this.recordImportedAccountKdfProbe({
      stage: 'prepareImportedAccountKdf',
      targetType: 'importedAccount',
      networkId,
      kdfParams,
      probeId: prepareImportedAccountProbeId,
    });

    if (
      skipAddIfNotEqualToAddress &&
      accounts.length === 1 &&
      accounts?.[0]?.address &&
      accounts?.[0]?.address?.toLowerCase() !==
        skipAddIfNotEqualToAddress?.toLowerCase()
    ) {
      return {
        networkId,
        walletId,
        accounts: [],
        isOverrideAccounts: false,
      };
    }
    const { isOverrideAccounts, existsAccounts } =
      await this.withImportedAccountTrace({
        stage: 'addImportedAccountToWallet',
        networkId,
        deriveType,
        task: () =>
          localDb.addAccountsToWallet({
            skipEventEmit,
            allAccountsBelongToNetworkId: networkId,
            walletId,
            accounts,
            importedCredential: credentialEncrypt,
            applyRestoreSyncPolicy,
            accountNameBuilder: ({ nextAccountId }) => {
              if (fallbackName) {
                return fallbackName;
              }
              return accountUtils.buildBaseAccountName({ nextAccountId });
            },
          }),
      });

    const fixAccountNamePromise = this.withImportedAccountTrace({
      stage: 'fixImportedAccountName',
      networkId,
      deriveType,
      task: () =>
        this.fixAccountName({
          account: existsAccounts?.[0],
          name,
          fallbackName,
          applyRestoreSyncPolicy,
          skipEventEmit,
        }),
    });
    if (applyRestoreSyncPolicy) {
      await fixAccountNamePromise;
    } else {
      void fixAccountNamePromise;
    }

    if (!skipEventEmit) {
      appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    }

    if (isOverrideAccounts && existsAccounts.length) {
      void this.addAccountNameChangeHistory({
        accounts,
        existsAccounts,
      });
    }

    return {
      networkId,
      walletId,
      accounts,
      isOverrideAccounts,
    };
  }

  @backgroundMethod()
  async addExternalAccount({
    connectResult,
  }: {
    connectResult: IExternalConnectWalletResult;
  }) {
    const walletId = WALLET_TYPE_EXTERNAL;

    const isWalletConnect = !!connectResult.connectionInfo.walletConnect;

    let accounts: IDBExternalAccount[] = [];

    const { notSupportedNetworkIds, connectionInfo, accountInfo } =
      connectResult;
    const { addresses, networkIds, impl, createAtNetwork, name } = accountInfo;

    if (isWalletConnect) {
      // walletconnect should create multiple chain accounts
      for (const networkId of checkIsDefined(networkIds)) {
        const accountId = accountUtils.buildExternalAccountId({
          wcSessionTopic: connectResult.connectionInfo?.walletConnect?.topic,
          connectionInfo: connectResult.connectionInfo,
          networkId,
        });

        const { isMergedNetwork } = accountUtils.getWalletConnectMergedNetwork({
          networkId,
        });
        const account: IDBExternalAccount = {
          id: accountId,
          type: EDBAccountType.VARIANT,
          name: '',
          connectionInfoRaw: stringUtils.stableStringify(connectionInfo),
          addresses: {},
          connectedAddresses: addresses, // TODO merge with addresses
          selectedAddress: {},
          address: '',
          pub: '',
          path: '',
          coinType: '',
          impl: networkUtils.getNetworkImpl({ networkId }),
          createAtNetwork: networkId,
          networks: isMergedNetwork ? undefined : [networkId],
        };
        if (!accounts.find((item) => item.id === accountId)) {
          accounts.push(account);
        }
      }
    } else {
      // injected create single account
      const accountId = accountUtils.buildExternalAccountId({
        wcSessionTopic: connectResult.connectionInfo?.walletConnect?.topic,
        connectionInfo: connectResult.connectionInfo,
      });

      const account: IDBExternalAccount = {
        id: accountId,
        type: EDBAccountType.VARIANT,
        name: '',
        connectionInfoRaw: stringUtils.stableStringify(connectionInfo),
        addresses: {},
        connectedAddresses: addresses, // TODO merge with addresses
        selectedAddress: {},
        address: '',
        pub: '',
        path: '',
        coinType: '',
        impl,
        createAtNetwork,
        networks: networkIds,
      };
      accounts = [account];
    }

    // addExternalAccount
    await localDb.addAccountsToWallet({
      walletId,
      accounts,
      accountNameBuilder: ({ nextAccountId }) =>
        accountUtils.buildBaseAccountName({
          mainName: name || 'Account',
          nextAccountId,
        }),
    });
    await this.backgroundApi.serviceDappSide.clearExternalAccountsDisconnected({
      accountIds: accounts.map((item) => item.id),
    });
    appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);

    if (notSupportedNetworkIds && notSupportedNetworkIds?.length > 0) {
      // TODO show external wallet switch network dialog to evm--1
      void this.backgroundApi.serviceApp.showToast({
        method: 'error',
        title: `Not supported network: ${notSupportedNetworkIds.join(', ')}`,
      });
    }
    return {
      walletId,
      accounts,
    };
  }

  async fixAccountName({
    account,
    name,
    fallbackName,
    applyRestoreSyncPolicy,
    skipEventEmit,
  }: {
    account: IDBAccount | undefined;
    name?: string;
    fallbackName?: string;
    applyRestoreSyncPolicy?: boolean;
    skipEventEmit?: boolean;
  }) {
    if (!account) {
      return;
    }
    const newName = name || fallbackName;
    if (newName && (applyRestoreSyncPolicy || account.name !== newName)) {
      await this.setAccountName({
        accountId: account.id,
        name: newName,
        applyRestoreSyncPolicy,
        skipEventEmit,
      });
    }
  }

  @backgroundMethod()
  @toastIfError()
  async addWatchingAccount(params: {
    input: string;
    networkId: string;
    name?: string;
    fallbackName?: string;
    shouldCheckDuplicateName?: boolean;
    deriveType?: IAccountDeriveTypes;
    isUrlAccount?: boolean;
    skipAddIfNotEqualToAddress?: string;
    skipEventEmit?: boolean;
    applyRestoreSyncPolicy?: boolean;
  }) {
    return this.addWatchingAccountBase(params);
  }

  async addWatchingAccountBase(
    {
      input,
      networkId,
      deriveType,
      name,
      fallbackName,
      shouldCheckDuplicateName,
      isUrlAccount,
      skipAddIfNotEqualToAddress,
      skipEventEmit,
      applyRestoreSyncPolicy,
    }: Parameters<ServiceAccount['addWatchingAccount']>[0],
    { allowRetiredNetwork }: { allowRetiredNetwork?: boolean } = {},
  ): Promise<{
    networkId: string;
    walletId: string;
    accounts: IDBAccount[];
    isOverrideAccounts: boolean;
  }> {
    try {
      // eslint-disable-next-line no-param-reassign
      input = await this.backgroundApi.servicePassword.decodeSensitiveText({
        encodedText: input,
      });
      if (!input) {
        throw new OneKeyLocalError('addWatchingAccount ERROR: input not valid');
      }
      if (networkUtils.isAllNetwork({ networkId })) {
        throw new OneKeyLocalError(
          'addWatchingAccount ERROR: networkId should not be all networks',
        );
      }
      const walletId = WALLET_TYPE_WATCHING;

      if (name && shouldCheckDuplicateName) {
        await localDb.ensureAccountNameNotDuplicate({
          name,
          walletId,
        });
      }

      // oxlint-disable-next-line @cspell/spellchecker
      // /evm/0x63ac73816EeB38514DaE6c46008baf55f1c59C9e
      if (networkId === IMPL_EVM) {
        // eslint-disable-next-line no-param-reassign
        networkId = getNetworkIdsMap().eth;
      }

      const retiredNetwork = allowRetiredNetwork
        ? getRetiredPresetNetwork(networkId)
        : undefined;
      const network =
        retiredNetwork ??
        (await this.backgroundApi.serviceNetwork.getNetwork({ networkId }));
      if (!network) {
        throw new OneKeyLocalError(
          'addWatchingAccount ERROR: network not found',
        );
      }

      const vault = await vaultFactory.getWalletOnlyVault({
        networkId,
        walletId,
      });
      let address = '';
      let xpub = '';
      let btcForkAddressEncoding: EAddressEncodings | undefined;
      const addressValidationResult =
        await vault.validateWatchingAddress(input);
      if (addressValidationResult.isValid) {
        address = addressValidationResult.normalizedAddress;
        btcForkAddressEncoding = addressValidationResult.encoding;
      } else {
        const xpubValidationResult = await vault.validateXpub(input);
        if (xpubValidationResult.isValid) {
          xpub = input;
        }
      }
      if (!address && !xpub) {
        throw new OneKeyLocalError('input not valid');
      }

      const params: IPrepareWatchingAccountsParams = {
        address,
        xpub,
        name: name || '',
        networks: [networkId],
        createAtNetwork: networkId,
        isUrlAccount,
      };

      let deriveTypeByAddressEncoding: IAccountDeriveTypes | undefined;
      if (btcForkAddressEncoding) {
        deriveTypeByAddressEncoding =
          await this.backgroundApi.serviceNetwork.getDeriveTypeByAddressEncoding(
            {
              encoding: btcForkAddressEncoding,
              networkId,
            },
          );
        if (
          deriveType &&
          deriveTypeByAddressEncoding &&
          deriveTypeByAddressEncoding !== deriveType
        ) {
          throw new OneKeyLocalError(
            'addWatchingAccount ERROR: deriveType not correct',
          );
        }
      }

      if (!deriveType && deriveTypeByAddressEncoding) {
        // eslint-disable-next-line no-param-reassign
        deriveType = deriveTypeByAddressEncoding;
      }

      if (deriveType) {
        const deriveInfo =
          await this.backgroundApi.serviceNetwork.getDeriveInfoOfNetwork({
            networkId,
            deriveType,
          });
        if (deriveInfo) params.deriveInfo = deriveInfo;
      }

      // addWatchingAccount
      const accounts = await vault.keyring.prepareAccounts(params);

      if (
        skipAddIfNotEqualToAddress &&
        accounts.length === 1 &&
        accounts?.[0]?.address &&
        accounts?.[0]?.address?.toLowerCase() !==
          skipAddIfNotEqualToAddress?.toLowerCase()
      ) {
        console.error('addWatchingAccount skipAddIfNotEqualToAddress', {
          skipAddIfNotEqualToAddress,
          address: accounts?.[0]?.address,
        });
        return {
          networkId,
          walletId,
          accounts: [],
          isOverrideAccounts: false,
        };
      }

      const { isOverrideAccounts, existsAccounts } =
        await localDb.addAccountsToWallet({
          skipEventEmit,
          allAccountsBelongToNetworkId: networkId,
          walletId,
          accounts,
          applyRestoreSyncPolicy,
          accountNameBuilder: ({ nextAccountId }) => {
            if (isUrlAccount) {
              return `Url Account ${Date.now()}`;
            }
            if (fallbackName) {
              return fallbackName;
            }
            return accountUtils.buildBaseAccountName({ nextAccountId });
          },
        });

      const fixAccountNamePromise = this.fixAccountName({
        account: existsAccounts?.[0],
        name,
        fallbackName,
        applyRestoreSyncPolicy,
        skipEventEmit,
      });
      if (applyRestoreSyncPolicy) {
        await fixAccountNamePromise;
      } else {
        void fixAccountNamePromise;
      }

      if (!skipEventEmit) {
        appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
      }

      if (isOverrideAccounts && existsAccounts.length) {
        void this.addAccountNameChangeHistory({
          accounts,
          existsAccounts,
        });
      }
      return {
        networkId,
        walletId,
        accounts,
        isOverrideAccounts,
      };
    } catch (error: unknown) {
      if (isUrlAccount) {
        // URL account preview renders its own 404 fallback; suppress the background auto-toast before @toastIfError() runs.
        errorToastUtils.toastIfErrorDisable(error);
      }
      throw error;
    }
  }

  async addAccountNameChangeHistory({
    accounts,
    existsAccounts,
  }: {
    accounts: IDBAccount[];
    existsAccounts: IDBAccount[];
  }) {
    const items: IChangeHistoryUpdateItem[] = accounts
      .map((account) => {
        const oldName =
          existsAccounts.find((item) => item.id === account.id)?.name || '';
        const newName = account.name || '';
        if (!newName || !oldName) {
          return null;
        }
        return {
          entityType: EChangeHistoryEntityType.Account,
          entityId: account.id,
          contentType: EChangeHistoryContentType.Name,
          oldValue: oldName,
          value: newName,
        };
      })
      .filter(Boolean);

    // Record the name change history
    await simpleDb.changeHistory.addChangeHistory({
      items,
    });
  }

  @backgroundMethod()
  async getIndexedAccountsOfWallet({ walletId }: { walletId: string }) {
    return localDb.getIndexedAccountsOfWallet({ walletId });
  }

  @backgroundMethod()
  async getSingletonAccountsOfWallet({
    walletId,
    activeNetworkId,
  }: {
    walletId: IDBWalletIdSingleton;
    activeNetworkId?: string;
  }) {
    // eslint-disable-next-line prefer-const
    let { accounts, removedAccountIds } =
      await localDb.getSingletonAccountsOfWallet({
        walletId,
      });
    accounts = await Promise.all(
      accounts.map(async (account) => {
        const { id: accountId } = account;
        try {
          const accountNetworkId = accountUtils.getAccountCompatibleNetwork({
            account,
            networkId: activeNetworkId || '',
          });
          if (accountNetworkId) {
            return await this.getAccount({
              accountId,
              networkId: accountNetworkId,
            });
          }
        } catch (_e) {
          //
        }
        return account;
      }),
    );
    if (removedAccountIds?.length) {
      void localDb.removeAccountsByIds({
        ids: removedAccountIds,
      });
    }
    return { accounts };
  }

  @backgroundMethod()
  async getWalletConnectDBAccounts({ topic }: { topic: string | undefined }) {
    const { accounts } =
      await this.backgroundApi.serviceAccount.getSingletonAccountsOfWallet({
        walletId: WALLET_TYPE_EXTERNAL,
      });
    const wcAccounts = accounts
      .filter((item) => {
        const accountTopic = (item as IDBExternalAccount | undefined)
          ?.connectionInfo?.walletConnect?.topic;
        // find specific walletconnect account with same topic
        if (topic) {
          return accountTopic === topic;
        }
        // find all walletconnect accounts
        return Boolean(accountTopic);
      })
      .filter(Boolean);
    return {
      accounts: wcAccounts,
    };
  }

  @backgroundMethod()
  async getDBAccount({ accountId }: { accountId: string }) {
    const account = await localDb.getAccount({ accountId });
    return account;
  }

  @backgroundMethod()
  async getDBAccountSafe({ accountId }: { accountId: string }) {
    if (accountUtils.isAllNetworkMockAccount({ accountId })) {
      return undefined;
    }
    const account = await localDb.getAccountSafe({ accountId });
    return account;
  }

  @backgroundMethod()
  async getUrlDBAccountSafe() {
    return this.getDBAccountSafe({
      accountId: accountUtils.buildWatchingAccountId({
        coinType: '',
        isUrlAccount: true,
      }),
    });
  }

  @backgroundMethod()
  async saveAccountAddresses({
    account,
    networkId,
  }: {
    account: INetworkAccount;
    networkId: string;
  }) {
    await localDb.saveAccountAddresses({
      account,
      networkId,
    });
  }

  @backgroundMethod()
  async getAccountNameFromAddress({
    networkId,
    address,
  }: {
    networkId: string;
    address: string;
  }) {
    const result = await this.getAccountNameFromAddressMemo({
      networkId,
      address,
    });
    if (isEmpty(result)) {
      void this.getAccountNameFromAddressMemo.delete({ networkId, address });
    }
    return result;
  }

  @backgroundMethod()
  async clearAccountNameFromAddressCache() {
    this.getAccountNameFromAddressMemo.clear();
  }

  getAccountNameFromAddressMemo = memoizee(
    async ({ networkId, address }: { networkId: string; address: string }) => {
      const vault = await vaultFactory.getChainOnlyVault({
        networkId,
      });
      const { normalizedAddress } = await vault.validateAddress(address);
      const names = await localDb.getAccountNameFromAddress({
        networkId,
        address,
        normalizedAddress,
      });
      if (names.length) return names;
      const capability = vault.getLocalWalletCapability();
      if (!capability) return names;
      const ownerIds = await findLocalWalletAddressOwners({
        capability,
        address,
      });
      const ownerNames = await Promise.all(
        ownerIds.map(async (accountId) => {
          const account = await this.getDBAccountSafe({ accountId });
          if (!account) return [];
          return localDb.getAccountNameFromAddress({
            networkId,
            address: account.address,
            normalizedAddress: account.address,
          });
        }),
      );
      return uniqBy(
        ownerNames.flat(),
        (name) => `${name.walletId}:${name.accountId}`,
      );
    },
    {
      promise: true,
      primitive: true,
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
    },
  );

  @backgroundMethod()
  async getMockedAllNetworkAccount({
    indexedAccountId,
  }: {
    indexedAccountId: string;
  }): Promise<INetworkAccount> {
    const mockAllNetworkAccountAddress = ALL_NETWORK_ACCOUNT_MOCK_ADDRESS;
    const indexedAccount = await this.getIndexedAccount({
      id: indexedAccountId,
    });
    const { index } = accountUtils.parseIndexedAccountId({ indexedAccountId });
    const realDBAccountId = await this.getDbAccountIdFromIndexedAccountId({
      indexedAccountId,
      networkId: getNetworkIdsMap().onekeyall,
      deriveType: 'default',
    });
    return {
      id: realDBAccountId,
      indexedAccountId,
      name: indexedAccount.name,
      address: mockAllNetworkAccountAddress,
      type: undefined,
      path: '',
      coinType: COINTYPE_ALLNETWORKS,
      pathIndex: index,
      impl: IMPL_ALLNETWORKS,
      pub: '',
      addresses: {},
      selectedAddress: {},
      connectionInfoRaw: '',
      connectedAddresses: {},
      connectionInfo: {},
      addressDetail: {
        isValid: true,
        allowEmptyAddress: true,
        networkId: getNetworkIdsMap().onekeyall,
        address: mockAllNetworkAccountAddress,
        baseAddress: mockAllNetworkAccountAddress,
        normalizedAddress: mockAllNetworkAccountAddress,
        displayAddress: mockAllNetworkAccountAddress,
      },
    };
  }

  @backgroundMethod()
  async getAccount({
    dbAccount,
    accountId,
    networkId,
    indexedAccountId,
  }: {
    dbAccount?: IDBAccount;
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
  }): Promise<INetworkAccount> {
    checkIsDefined(accountId);
    checkIsDefined(networkId);
    if (networkUtils.isAllNetwork({ networkId })) {
      if (
        accountUtils.isOthersWallet({
          walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
        })
      ) {
        let dbAccountUsed: IDBAccount | undefined = dbAccount;
        if (!dbAccountUsed || dbAccountUsed?.id !== accountId) {
          dbAccountUsed = await localDb.getAccount({ accountId });
        }
        const realNetworkId = accountUtils.getAccountCompatibleNetwork({
          account: dbAccountUsed,
          networkId: undefined,
        });
        if (realNetworkId === getNetworkIdsMap().onekeyall) {
          throw new OneKeyLocalError(
            'getAccount ERROR: realNetworkId can not be allnetwork',
          );
        }
        return this.getAccount({
          dbAccount: dbAccountUsed,
          accountId,
          networkId: checkIsDefined(realNetworkId),
        });
      }
      const newIndexedAccountId =
        indexedAccountId ||
        accountUtils.buildAllNetworkIndexedAccountIdFromAccountId({
          accountId,
        });
      const allNetworkAccount = await this.getMockedAllNetworkAccount({
        indexedAccountId: newIndexedAccountId,
      });
      if (allNetworkAccount.id !== accountId) {
        throw new OneKeyLocalError(
          'getAccount ERROR: allNetworkAccount accountId not match',
        );
      }
      return allNetworkAccount;
    }
    const vault = await vaultFactory.getVault({
      accountId,
      networkId,
    });
    const networkAccount = await vault.getAccount({ dbAccount });

    return networkAccount;
  }

  @backgroundMethod()
  async getNetworkAccount({
    dbAccount,
    accountId,
    indexedAccountId,
    deriveType,
    networkId,
  }: {
    dbAccount?: IDBAccount;
    accountId: string | undefined;
    indexedAccountId: string | undefined;
    deriveType: IAccountDeriveTypes;
    networkId: string;
  }): Promise<INetworkAccount> {
    if (accountId) {
      return this.getAccount({
        dbAccount,
        accountId,
        networkId,
      });
    }
    if (indexedAccountId) {
      if (!deriveType) {
        throw new OneKeyLocalError('deriveType is required');
      }
      const { accounts } = await this.getAccountsByIndexedAccounts({
        networkId,
        deriveType,
        indexedAccountIds: [indexedAccountId],
        allDbAccounts: [dbAccount].filter(Boolean),
      });
      if (accounts[0]) {
        return accounts[0];
      }
      throw new OneKeyLocalError(
        `indexedAccounts not found: ${indexedAccountId}`,
      );
    }
    throw new OneKeyInternalError({
      message: 'accountId or indexedAccountId missing',
    });
  }

  @backgroundMethod()
  async getAllIndexedAccounts({
    allWallets,
    filterRemoved,
  }: {
    allWallets?: IDBWallet[];
    filterRemoved?: boolean;
  } = {}) {
    const { indexedAccounts } = await localDb.getAllIndexedAccounts();
    let indexedAccountsExists: IDBIndexedAccount[] = [];
    const indexedAccountsRemoved: IDBIndexedAccount[] = [];
    if (filterRemoved) {
      const wallets: IDBWallet[] =
        allWallets || (await this.getAllWallets()).wallets;
      await Promise.all(
        indexedAccounts.map(async (indexedAccount) => {
          const walletId = accountUtils.getWalletIdFromAccountId({
            accountId: indexedAccount.id,
          });
          let isRemoved = false;
          if (walletId && wallets?.length) {
            const wallet = wallets.find((o) => o.id === walletId);
            if (!wallet) {
              isRemoved = true;
            }
          }
          if (isRemoved) {
            indexedAccountsRemoved.push(indexedAccount);
          } else {
            indexedAccountsExists.push(indexedAccount);
          }
        }),
      );
    } else {
      indexedAccountsExists = indexedAccounts;
    }
    return {
      indexedAccounts: indexedAccountsExists,
      indexedAccountsRemoved,
    };
  }

  @backgroundMethod()
  async getAllAccounts({
    ids,
    filterRemoved,
  }: {
    ids?: string[];
    filterRemoved?: boolean;
  } = {}) {
    let accounts: IDBAccount[] = [];

    // filter accounts match to available wallets, some account wallet or indexedAccount may be deleted
    ({ accounts } = await localDb.getAllAccounts({ ids }));

    const removedHiddenWallet: {
      [walletId: string]: true;
    } = {};
    const removedWallet: {
      [walletId: string]: true;
    } = {};
    const removedIndexedAccount: {
      [indexedAccountId: string]: true;
    } = {};

    let accountsFiltered: IDBAccount[] = accounts;
    let accountsRemoved: IDBAccount[] | undefined;

    let allWallets: IDBWallet[] | undefined;
    let indexedAccounts: IDBIndexedAccount[] = [];
    let indexedAccountsRemoved: IDBIndexedAccount[] = [];
    let allDevices: IDBDevice[] | undefined;

    if (filterRemoved) {
      const allWalletsResult = await this.getAllWallets({
        refillWalletInfo: true,
      });
      allWallets = allWalletsResult.wallets;
      allDevices = allWalletsResult.allDevices;
      ({ indexedAccounts, indexedAccountsRemoved } =
        await this.getAllIndexedAccounts({
          allWallets,
          filterRemoved: true,
        }));

      accountsRemoved = [];
      accountsFiltered = (
        await Promise.all(
          accounts.map(async (account) => {
            const { indexedAccountId, id } = account;

            if (
              accountUtils.isUrlAccountFn({
                accountId: id,
              })
            ) {
              return null;
            }

            const walletId = accountUtils.getWalletIdFromAccountId({
              accountId: id,
            });
            const pushRemovedAccount = () => {
              accountsRemoved?.push(account);
            };

            if (walletId) {
              if (removedWallet[walletId] || removedHiddenWallet[walletId]) {
                pushRemovedAccount();
                return null;
              }
              const wallet: IDBWallet | undefined = allWallets?.find(
                (o) => o.id === walletId,
              );
              if (!wallet && allWallets) {
                removedWallet[walletId] = true;
                pushRemovedAccount();
                return null;
              }
              if (wallet && localDb.isTempWalletRemoved({ wallet })) {
                removedHiddenWallet[walletId] = true;
                pushRemovedAccount();
                return null;
              }
            }
            let indexedAccount: IDBIndexedAccount | undefined;
            if (indexedAccountId) {
              if (removedIndexedAccount[indexedAccountId]) {
                pushRemovedAccount();
                return null;
              }
              indexedAccount = indexedAccounts.find(
                (o) => o.id === indexedAccountId,
              );
              if (!indexedAccount) {
                removedIndexedAccount[indexedAccountId] = true;
                pushRemovedAccount();
                return null;
              }
            }
            localDb.refillAccountInfo({ account, indexedAccount });
            return account;
          }),
        )
      ).filter(Boolean);
    }

    return {
      accounts: accountsFiltered,
      accountsRemoved,
      allWallets,
      allDevices,
      allIndexedAccounts: indexedAccounts,
      indexedAccountsRemoved,
    };
  }

  @backgroundMethod()
  async getAccountCreatedNetworkId({
    account,
  }: {
    account: {
      createAtNetwork?: string | undefined;
      networks?: string[] | undefined;
      impl: string | undefined;
      coinType: string | undefined;
    };
  }) {
    let networkId = account?.createAtNetwork || account?.networks?.[0];
    if (!networkId && account.impl) {
      const { networkIds } =
        await this.backgroundApi.serviceNetwork.getNetworkIdsByImpls({
          impls: [account.impl],
        });
      networkId = networkIds?.[0];
    }
    if (!networkId && account?.coinType) {
      networkId = v4CoinTypeToNetworkId[account.coinType];
    }
    return networkId;
  }

  async getAllDevices() {
    return localDb.getAllDevices();
  }

  // TODO cache
  @backgroundMethod()
  async getAccountsInSameIndexedAccountId({
    indexedAccountId,
  }: {
    indexedAccountId: string;
  }): Promise<{
    accounts: IDBAccount[];
    allDbAccounts: IDBAccount[];
  }> {
    const result = await localDb.getAccountsInSameIndexedAccountId({
      indexedAccountId,
    });

    return result;
  }

  @backgroundMethod()
  async getDbAccountIdFromIndexedAccountId({
    indexedAccountId,
    networkId,
    deriveType,
  }: {
    indexedAccountId: string;
    networkId: string;
    deriveType: IAccountDeriveTypes;
  }) {
    const settings = await this.backgroundApi.serviceNetwork.getVaultSettings({
      networkId,
    });
    const deriveInfo =
      await this.backgroundApi.serviceNetwork.getDeriveInfoOfNetwork({
        networkId,
        deriveType,
      });
    const { idSuffix, template } = deriveInfo;

    const { index, walletId } = accountUtils.parseIndexedAccountId({
      indexedAccountId,
    });
    const realDBAccountId = accountUtils.buildHDAccountId({
      walletId,
      networkImpl: settings.impl,
      index,
      template, // from networkId
      idSuffix,
      isUtxo: settings.isUtxo,
    });
    return realDBAccountId;
  }

  @backgroundMethod()
  /**
   * Retrieves accounts by their indexed account IDs.
   *
   * @param indexedAccountIds - An array of indexed account IDs.
   * @param networkId - The network ID.
   * @param deriveType - The account derive type.
   * @returns A promise that resolves to an object containing the retrieved accounts.
   */
  async getAccountsByIndexedAccounts({
    allDbAccounts,
    skipDbQueryIfNotFoundFromAllDbAccounts,
    indexedAccountIds,
    networkId,
    deriveType,
  }: {
    allDbAccounts?: IDBAccount[];
    skipDbQueryIfNotFoundFromAllDbAccounts?: boolean;
    indexedAccountIds: string[];
    networkId: string;
    deriveType: IAccountDeriveTypes;
  }): Promise<{
    accounts: INetworkAccount[];
  }> {
    const accounts = await Promise.all(
      indexedAccountIds.map(async (indexedAccountId) => {
        if (networkUtils.isAllNetwork({ networkId })) {
          return this.getMockedAllNetworkAccount({ indexedAccountId });
        }
        const realDBAccountId = await this.getDbAccountIdFromIndexedAccountId({
          indexedAccountId,
          networkId,
          deriveType,
        });
        let dbAccount: IDBAccount | undefined;
        if (allDbAccounts?.length) {
          dbAccount = allDbAccounts?.find((o) => o.id === realDBAccountId);
          if (skipDbQueryIfNotFoundFromAllDbAccounts && !dbAccount) {
            return dbAccount;
          }
        }
        return this.getAccount({
          accountId: realDBAccountId,
          networkId,
          dbAccount,
        });
      }),
    );
    return {
      accounts: accounts.filter(Boolean),
    };
  }

  @backgroundMethod()
  async addIndexedAccount({
    walletId,
    indexes,
    names,
    skipIfExists,
    applyRestoreSyncPolicy,
  }: {
    walletId: string;
    indexes: number[];
    names?: {
      [index: number]: string;
    };
    skipIfExists: boolean;
    applyRestoreSyncPolicy?: boolean;
  }) {
    return localDb.addIndexedAccount({
      walletId,
      indexes,
      names,
      skipIfExists,
      applyRestoreSyncPolicy,
    });
  }

  @backgroundMethod()
  async addHDNextIndexedAccount({ walletId }: { walletId: string }) {
    const result = await localDb.addHDNextIndexedAccount({ walletId });
    appEventBus.emit(EAppEventBusNames.AccountUpdate, {
      createdIndexedAccountIds: [result.indexedAccountId],
    });
    return result;
  }

  @backgroundMethod()
  async ensureAccountNameNotDuplicate(
    params: IDBEnsureAccountNameNotDuplicateParams,
  ) {
    return localDb.ensureAccountNameNotDuplicate(params);
  }

  // rename account
  @backgroundMethod()
  @toastIfError()
  async setAccountName(params: IDBSetAccountNameParams): Promise<void> {
    return this.setAccountNameInternal(params);
  }

  // Background-only replay entry point; the guard never crosses a UI bridge.
  async setAccountNameFromCloud(
    params: IDBSetAccountNameParams,
    isCurrent: () => boolean,
  ): Promise<void> {
    return this.setAccountNameInternal(params, isCurrent);
  }

  private async setAccountNameInternal(
    params: IDBSetAccountNameParams,
    isCurrent?: () => boolean,
  ): Promise<void> {
    const { accountId, indexedAccountId, name } = params;

    let account: IDBAccount | undefined;
    let indexedAccount: IDBIndexedAccount | undefined;

    // Get the old name before updating
    let oldName = '';
    if (name) {
      if (accountId) {
        account = await this.getDBAccountSafe({ accountId });
        oldName = account?.name || '';
      } else if (indexedAccountId) {
        indexedAccount = await this.getIndexedAccountSafe({
          id: indexedAccountId,
        });
        oldName = indexedAccount?.name || '';
      }
    }

    if (!account && !indexedAccount) {
      return;
    }
    if (!name) {
      return;
    }
    if (!params.applyRestoreSyncPolicy && oldName && name && oldName === name) {
      return;
    }

    const r = isCurrent
      ? await localDb.setAccountName(params, { isCurrent })
      : await localDb.setAccountName(params);

    if (!params.applyRestoreSyncPolicy) {
      if (!params.skipEventEmit) {
        appEventBus.emit(EAppEventBusNames.AccountUpdate, {
          isAccountDataChanged: false,
        });
      }

      if (oldName && name && oldName !== name) {
        const entityType: EChangeHistoryEntityType = accountId
          ? EChangeHistoryEntityType.Account
          : EChangeHistoryEntityType.IndexedAccount;

        const entityId = accountId || indexedAccountId || '';
        const historyWrite = simpleDb.changeHistory.addChangeHistory({
          items: [
            {
              entityType,
              entityId,
              contentType: EChangeHistoryContentType.Name,
              oldValue: oldName,
              value: name,
            },
          ],
        });
        if (params.cloudSyncSource) {
          await resolveBeforeTimeout(historyWrite, 1500).catch((error) =>
            errorUtils.autoPrintErrorIgnore(error),
          );
        } else {
          await historyWrite;
        }
      }

      return r;
    }

    const latestName = accountId
      ? (
          await this.getDBAccountSafe({
            accountId,
          })
        )?.name || ''
      : (
          await this.getIndexedAccountSafe({
            id: indexedAccountId || '',
          })
        )?.name || '';
    const isNameChanged = oldName && latestName && oldName !== latestName;

    if (!params.skipEventEmit && isNameChanged) {
      appEventBus.emit(EAppEventBusNames.AccountUpdate, {
        isAccountDataChanged: false,
      });
    }

    if (isNameChanged) {
      const entityType: EChangeHistoryEntityType = accountId
        ? EChangeHistoryEntityType.Account
        : EChangeHistoryEntityType.IndexedAccount;

      const entityId = accountId || indexedAccountId || '';
      // Record the name change history
      await simpleDb.changeHistory.addChangeHistory({
        items: [
          {
            entityType,
            entityId,
            contentType: EChangeHistoryContentType.Name,
            oldValue: oldName,
            value: latestName,
          },
        ],
      });
    }

    return r;
  }

  @backgroundMethod()
  @toastIfError()
  async setUniversalIndexedAccountName(
    params: IDBSetUniversalIndexedAccountNameParams,
  ) {
    const { index, walletXfp, name, ...others } = params;
    let wallets: IDBWallet[] = [];
    if (walletXfp) {
      wallets = await localDb.getWalletsByXfp({
        xfp: walletXfp,
      });
    } else if (params.indexedAccountId) {
      const { walletId } = accountUtils.parseIndexedAccountId({
        indexedAccountId: params.indexedAccountId,
      });
      const wallet = await this.getWalletSafe({
        walletId,
      });
      if (wallet) {
        wallets.push(wallet);
      }
    }

    let isAccountNameChanged = false;
    if (params.shouldCheckDuplicate && params.indexedAccountId) {
      // if it is manually triggered, call the non-try-catch modification once first to ensure that the duplicate name detection takes effect and terminates the function with an error
      await this.setAccountName({
        name,
        ...others,
        indexedAccountId: params.indexedAccountId,
        skipEventEmit: true,
        skipSaveLocalSyncItem: params.skipSaveLocalSyncItem,
        shouldCheckDuplicate: params.shouldCheckDuplicate,
      });
      isAccountNameChanged = true;
    }

    for (const wallet of wallets) {
      try {
        const indexedAccountId = accountUtils.buildIndexedAccountId({
          walletId: wallet.id,
          index,
        });
        const isSelfAccount = indexedAccountId === params.indexedAccountId;
        await this.setAccountName({
          name,
          ...others,
          indexedAccountId,
          skipEventEmit: true,
          skipSaveLocalSyncItem: isSelfAccount
            ? params.skipSaveLocalSyncItem
            : true,
          shouldCheckDuplicate: isSelfAccount
            ? params.shouldCheckDuplicate
            : false,
        });
        isAccountNameChanged = true;
      } catch (e) {
        console.error('setUniversalIndexedAccountName ERROR', e);
      }
    }
    if (!params.skipEventEmit && isAccountNameChanged) {
      appEventBus.emit(EAppEventBusNames.AccountUpdate, {
        isAccountDataChanged: false,
      });
    }
  }

  @backgroundMethod()
  async getWalletDeviceParams({
    walletId,
    hardwareCallContext,
  }: {
    walletId: string;
    hardwareCallContext: EHardwareCallContext;
  }): Promise<IDeviceSharedCallParams | undefined> {
    if (!accountUtils.isHwWallet({ walletId })) {
      return undefined;
    }

    const wallet = await this.getWallet({ walletId });
    if (wallet.deprecated) {
      throw new DeviceNotSame();
    }
    if (accountUtils.isWalletDeprecatedOrMocked(wallet)) {
      throw new OneKeyLocalError(
        'Hardware wallet is unavailable after device reset',
      );
    }
    const dbDevice = { ...(await this.getWalletDevice({ walletId })) };
    const isThirdParty = getVendorProfile(dbDevice.vendor).isThirdParty;
    const { connectId: resolvedConnectId, isSynthesized } = isThirdParty
      ? { connectId: dbDevice.connectId, isSynthesized: false }
      : resolveOneKeyDeviceConnectIdWithMeta({
          device: dbDevice,
          isNative: Boolean(platformEnv.isNative),
        });
    const hasSynthesizedConflict =
      !isThirdParty &&
      isSynthesized &&
      Boolean(resolvedConnectId) &&
      (await isSynthesizedOneKeyConnectIdConflicting({
        connectId: resolvedConnectId,
        expectedDeviceId: dbDevice.deviceId,
        vendor: dbDevice.vendor,
        getAllDevices:
          typeof localDb.getAllDevices === 'function'
            ? () => localDb.getAllDevices()
            : undefined,
        getDeviceByQuery:
          typeof localDb.getDeviceByQuery === 'function'
            ? (query) => localDb.getDeviceByQuery(query)
            : undefined,
      }));
    const effectiveConnectId = hasSynthesizedConflict ? '' : resolvedConnectId;

    // Only OneKey resolves its transport through the legacy compatibility path.
    if (effectiveConnectId && !isThirdParty) {
      try {
        dbDevice.connectId =
          await this.backgroundApi.serviceHardware.getCompatibleConnectId({
            connectId: effectiveConnectId,
            featuresDeviceId: dbDevice.deviceId,
            features: dbDevice.featuresInfo,
            hardwareCallContext,
            vendor: dbDevice.vendor,
            ...(isSynthesized ? { isSynthesizedConnectId: true } : {}),
          });
      } catch (error) {
        // If getCompatibleConnectId fails, use the original connectId
        console.warn('Failed to get compatible connectId:', error);
        throw error;
      }
    }

    const isOneKeyDevice =
      (dbDevice.vendor ?? EHardwareVendor.onekey) === EHardwareVendor.onekey;
    const connectProtocol =
      dbDevice.connectProtocol ??
      dbDevice.deviceStateInfo?.protocol ??
      (isOneKeyDevice ? undefined : dbDevice.featuresInfo?.protocol);
    if (
      !dbDevice.connectProtocol &&
      (connectProtocol === 'V1' || connectProtocol === 'V2')
    ) {
      await localDb.updateDeviceConnectProtocol({
        dbDeviceId: dbDevice.id,
        connectProtocol,
      });
      dbDevice.connectProtocol = connectProtocol;
    }

    return {
      confirmOnDevice: EConfirmOnDeviceType.LastItem,
      dbDevice,
      dbWallet: wallet,
      deviceCommonParams: {
        passphraseState: wallet?.passphraseState,
        useEmptyPassphrase: !wallet.passphraseState,
        // Pre-warm signal; only sign methods honor it (getAddress etc. just MISS)
        usePreInitialize: true,
        ...(connectProtocol === 'V1' || connectProtocol === 'V2'
          ? { connectProtocol }
          : {}),
      },
    };
  }

  private async getFeaturesForHwWalletCreate({
    dbDevice,
    compatibleConnectId,
    hardwareOperationContext,
  }: {
    dbDevice: Pick<
      IDBDevice,
      'vendor' | 'deviceId' | 'deviceStateInfo' | 'featuresInfo'
    >;
    compatibleConnectId: string;
    hardwareOperationContext?: IHardwareOperationContext;
  }): Promise<IOneKeyDeviceFeatures> {
    let features: IOneKeyDeviceFeatures | undefined;
    const vendorProfile = getVendorProfile(
      dbDevice.vendor ?? EHardwareVendor.onekey,
    );
    if (dbDevice.vendor === EHardwareVendor.trezor) {
      const adapter =
        await this.backgroundApi.serviceThirdPartyHardware.getAdapterForVendor(
          dbDevice.vendor,
        );
      if (!adapter?.hw.getFeatures) {
        throw new OneKeyLocalError('Trezor device features are unavailable');
      }
      if (!dbDevice.deviceId) {
        throw new ThirdPartyDeviceMismatch({
          vendor: dbDevice.vendor,
          payload: {},
        });
      }
      const operationId = hardwareOperationContext?.operationId;
      const storedDevice = operationId
        ? undefined
        : await localDb.getDeviceByQuery({
            featuresDeviceId: dbDevice.deviceId,
            vendor: dbDevice.vendor,
          });
      // A selected operation owns its channel and lifetime. Without one, let
      // the SDK discover and verify the device using the saved channel hints.
      const result = await adapter.hw.getFeatures(
        operationId || compatibleConnectId,
        {
          ...(operationId
            ? { operationId }
            : thirdPartyConnectionContextFromDevice(storedDevice ?? dbDevice)),
          expectedDeviceIdentity: {
            vendor: dbDevice.vendor,
            type: 'deviceId',
            value: dbDevice.deviceId,
          },
        },
      );
      if (!result.success) {
        throw convertDeviceError(
          result.payload as IOneKeyHardwareErrorPayload,
          {
            vendor: dbDevice.vendor,
          },
        );
      }
      if (result.payload.device_id !== dbDevice.deviceId) {
        throw new ThirdPartyDeviceMismatch({
          vendor: dbDevice.vendor,
          payload: {},
        });
      }
      features = result.payload as IOneKeyDeviceFeatures;
    } else if (dbDevice.vendor && vendorProfile.isThirdParty) {
      let operationId: string | undefined;
      try {
        const connected =
          await this.backgroundApi.serviceThirdPartyHardware.connectDevice({
            vendor: dbDevice.vendor,
            searchTargetId: compatibleConnectId,
            deviceId: dbDevice.deviceId,
          });
        // Claim the interaction before any rejection below, so a mismatch
        // throw cannot leave it held.
        if (connected.success) {
          operationId = connected.payload.operationId;
        }
        if (connected.success) {
          features = connected.payload.features as IOneKeyDeviceFeatures;
        }
      } finally {
        if (operationId) {
          await this.backgroundApi.serviceThirdPartyHardware
            .releaseOperation({
              vendor: dbDevice.vendor,
              operationId,
            })
            .catch(() => undefined);
        }
      }
    } else {
      const persistedState = dbDevice.deviceStateInfo;
      // Hidden-wallet creation has already waited for the post-unlock
      // DEVICE.STATE snapshot. Reuse it here so Protocol V1 keeps its active
      // passphrase session and Protocol V2 avoids a duplicate status read.
      const state =
        persistedState ||
        (await this.backgroundApi.serviceHardware.getDeviceState({
          connectId: compatibleConnectId,
        }));
      features = projectLegacyDeviceFeaturesFromState(state);
    }
    if (features) {
      return features;
    }
    if (
      (dbDevice.vendor ?? EHardwareVendor.onekey) === EHardwareVendor.onekey &&
      dbDevice.deviceStateInfo
    ) {
      return projectLegacyDeviceFeaturesFromState(dbDevice.deviceStateInfo);
    }
    return dbDevice.featuresInfo || ({} as IOneKeyDeviceFeatures);
  }

  private async getFirstEvmAddressForHwWalletCreate({
    compatibleConnectId,
    deviceId,
    passphraseState,
    vendor,
    isMockedStandardHwWallet,
  }: {
    compatibleConnectId: string;
    deviceId: string;
    passphraseState?: string;
    vendor?: EHardwareVendor;
    isMockedStandardHwWallet?: boolean;
  }): Promise<string | null> {
    if (isMockedStandardHwWallet) {
      return '';
    }
    return this.backgroundApi.serviceHardware.getEvmAddressByWalletState({
      connectId: compatibleConnectId,
      deviceId,
      path: FIRST_EVM_ADDRESS_PATH,
      vendor,
      passphraseState: passphraseState || undefined,
      useEmptyPassphrase: passphraseState ? undefined : true,
    });
  }

  private async resolveTransportTypeForHwWalletCreate({
    device,
    connectProtocol,
    preferActiveTransport = false,
  }: {
    device: IDBCreateHwWalletParamsBase['device'];
    connectProtocol?: HardwareConnectProtocol;
    preferActiveTransport?: boolean;
  }): Promise<EHardwareTransportType | undefined> {
    const hardwareForceTransportAtomState =
      await hardwareForceTransportAtom.get();
    const forceTransportType =
      hardwareForceTransportAtomState.forceTransportType
        ? deviceUtils.normalizeHardwareTransportTypeForPlatform({
            transportType: hardwareForceTransportAtomState.forceTransportType,
            connectProtocol,
          })
        : undefined;
    const isMiniDevice = Boolean(device.connectId?.startsWith('MI'));
    const effectiveForceTransportType =
      forceTransportType &&
      (!isMiniDevice ||
        forceTransportType === EHardwareTransportType.WEBUSB ||
        forceTransportType === EHardwareTransportType.Bridge)
        ? forceTransportType
        : undefined;
    const globalTransportType =
      effectiveForceTransportType ||
      (preferActiveTransport
        ? await this.backgroundApi.serviceHardware?.getCurrentTransportType?.()
        : undefined) ||
      (await this.backgroundApi.serviceSetting?.getHardwareTransportType?.());
    if (!globalTransportType) {
      return undefined;
    }
    return resolveHwWalletTransportType({
      globalTransportType,
      deviceConnectionType: (
        device as { raw?: { connectionType?: 'usb' | 'ble' } }
      ).raw?.connectionType,
      deviceCommType: (device as { commType?: SearchDevice['commType'] })
        .commType,
      isNative: !!platformEnv.isNative,
    });
  }

  @backgroundMethod()
  @toastIfError()
  async createHWHiddenWallet({
    walletId,
    skipDeviceCancel,
    hideCheckingDeviceLoading,
    deriveCardano,
  }: {
    walletId: string;
    skipDeviceCancel?: boolean;
    hideCheckingDeviceLoading?: boolean;
    isAttachPinMode?: boolean;
    deriveCardano?: boolean;
  }) {
    const wallet = await this.getWallet({ walletId });
    if (wallet.deprecated) {
      throw new DeviceNotSame();
    }
    const dbDevice = await this.getWalletDevice({ walletId });
    const hiddenWalletVendorProfile = getVendorProfile(dbDevice.vendor);
    const { connectId: resolvedConnectId, isSynthesized } =
      hiddenWalletVendorProfile.isThirdParty
        ? { connectId: dbDevice.connectId, isSynthesized: false }
        : resolveOneKeyDeviceConnectIdWithMeta({
            device: dbDevice,
            isNative: Boolean(platformEnv.isNative),
          });
    const hasSynthesizedConflict =
      !hiddenWalletVendorProfile.isThirdParty &&
      isSynthesized &&
      Boolean(resolvedConnectId) &&
      (await isSynthesizedOneKeyConnectIdConflicting({
        connectId: resolvedConnectId,
        expectedDeviceId: dbDevice.deviceId,
        vendor: dbDevice.vendor,
        getAllDevices:
          typeof localDb.getAllDevices === 'function'
            ? () => localDb.getAllDevices()
            : undefined,
        getDeviceByQuery:
          typeof localDb.getDeviceByQuery === 'function'
            ? (query) => localDb.getDeviceByQuery(query)
            : undefined,
      }));
    const connectId = hasSynthesizedConflict ? '' : resolvedConnectId;
    const expectedDeviceId =
      dbDevice.deviceStateInfo?.identity.deviceId || dbDevice.deviceId || '';
    const storedConnectProtocol =
      dbDevice.connectProtocol ?? dbDevice.deviceStateInfo?.protocol;
    const connectProtocol =
      storedConnectProtocol === 'V1' || storedConnectProtocol === 'V2'
        ? storedConnectProtocol
        : undefined;
    const compatibleConnectId = hiddenWalletVendorProfile.isThirdParty
      ? connectId
      : await this.backgroundApi.serviceHardware.getCompatibleConnectId({
          connectId,
          featuresDeviceId: dbDevice.deviceId,
          vendor: dbDevice.vendor,
          hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
          ...(isSynthesized && !hasSynthesizedConflict
            ? { isSynthesizedConnectId: true }
            : {}),
        });

    // createHWHiddenWallet
    return this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
      async () => {
        // Seed the canonical device state BEFORE opening the hidden-wallet
        // passphrase session: a live state read on Protocol V1 restores the
        // standard session, so reading it after getPassphraseState would
        // clobber the hidden session and cost extra device round trips to
        // re-establish it (see getFeaturesForHwWalletCreate). Known-V2 devices
        // are excluded because openWalletSession reads authoritative live status
        // and emits DEVICE.STATE. The flow below waits for that event to persist
        // and reuses its post-unlock snapshot; createHWWalletBase falls back to a
        // live state read only when no snapshot was persisted. An unknown-protocol
        // device that turns out V2 pays one redundant read, but that class is
        // practically empty: V2 device records have always stored connectProtocol
        // since the protocol field was introduced.
        let seededDbDevice = dbDevice.connectId
          ? dbDevice
          : { ...dbDevice, connectId };
        let seededConnectProtocol = connectProtocol;
        if (
          !seededDbDevice.deviceStateInfo &&
          !hiddenWalletVendorProfile.isThirdParty &&
          seededConnectProtocol !== 'V2'
        ) {
          const seededState =
            await this.backgroundApi.serviceHardware.getDeviceState({
              connectId: compatibleConnectId,
              params: {
                scope: 'runtime',
                ...(seededConnectProtocol
                  ? { connectProtocol: seededConnectProtocol }
                  : {}),
              },
            });
          // Mirror the live-identity guard in resolveDeviceStateForHwWalletCreate:
          // with a seeded snapshot its fast path returns early, so the guard
          // must run here to keep the old no-snapshot fail-fast behavior.
          if (
            seededState.status.mode === 'normal' &&
            !seededState.identity.deviceId
          ) {
            throw new OneKeyLocalError(
              'Unable to resolve live hardware device identity',
            );
          }
          if (
            hasDeviceStateIdentityMismatch({
              currentDeviceId: expectedDeviceId,
              incomingDeviceId: seededState.identity.deviceId,
            })
          ) {
            throw new DeviceNotSame();
          }
          // DEVICE.STATE persistence is async; carry the snapshot in memory so
          // downstream steps take their fast paths deterministically.
          seededDbDevice = { ...seededDbDevice, deviceStateInfo: seededState };
          if (
            !seededConnectProtocol &&
            (seededState.protocol === 'V1' || seededState.protocol === 'V2')
          ) {
            seededConnectProtocol = seededState.protocol;
          }
        }

        // Check identity before requesting the passphrase.
        const trezorFeatures =
          dbDevice.vendor === EHardwareVendor.trezor
            ? await this.getFeaturesForHwWalletCreate({
                dbDevice,
                compatibleConnectId,
              })
            : undefined;

        const passphraseState = await getHwHiddenWalletPassphraseState({
          vendor: dbDevice.vendor,
          connectId: compatibleConnectId,
          dbDevice: seededDbDevice,
          ...(deriveCardano ? { deriveCardano: true } : {}),
          serviceHardware: this.backgroundApi.serviceHardware,
          serviceThirdPartyHardware:
            this.backgroundApi.serviceThirdPartyHardware,
        });

        if (!passphraseState) {
          const deviceNotOpenedPassphraseError = new DeviceNotOpenedPassphrase({
            payload: {
              connectId: compatibleConnectId,
              deviceId: dbDevice.deviceId ?? undefined,
              params: {
                walletId,
              },
            },
          });
          throw deviceNotOpenedPassphraseError;
        }

        // The passphrase call above emitted DEVICE.STATE events (including the
        // unlock / attach-PIN status); wait for their persistence and prefer
        // the persisted post-unlock snapshot over the pre-unlock seed for
        // everything derived or stored below. Pure DB reads — no device I/O,
        // so the hidden session established above is never touched. Gated like
        // the seeding block: third-party vendors are excluded, and an empty
        // connectId must not reach getDeviceByConnectId — getDeviceByQuery
        // would degenerate to "first OneKey device" and overlay an unrelated
        // device's state.
        if (connectId && !hiddenWalletVendorProfile.isThirdParty) {
          await this.backgroundApi.serviceHardware.waitForDeviceStateSync({
            connectIds: [
              compatibleConnectId,
              dbDevice.connectId,
              dbDevice.deviceId,
              seededDbDevice.deviceStateInfo?.identity.serialNo,
            ],
          });
          const postUnlockDbDevice =
            await this.backgroundApi.serviceHardware.getDeviceByConnectId({
              connectId,
              featuresDeviceId: dbDevice.deviceId,
            });
          if (postUnlockDbDevice) {
            const nextUsbConnectId =
              !seededDbDevice.usbConnectId && postUnlockDbDevice.usbConnectId
                ? postUnlockDbDevice.usbConnectId
                : undefined;
            const nextBleConnectId =
              !seededDbDevice.bleConnectId && postUnlockDbDevice.bleConnectId
                ? postUnlockDbDevice.bleConnectId
                : undefined;
            if (
              postUnlockDbDevice.deviceStateInfo ||
              nextUsbConnectId ||
              nextBleConnectId
            ) {
              seededDbDevice = {
                ...seededDbDevice,
                ...(postUnlockDbDevice.deviceStateInfo
                  ? { deviceStateInfo: postUnlockDbDevice.deviceStateInfo }
                  : {}),
                ...(nextUsbConnectId ? { usbConnectId: nextUsbConnectId } : {}),
                ...(nextBleConnectId ? { bleConnectId: nextBleConnectId } : {}),
              };
            }
          }
        }

        // TODO save remember states
        const resolvedFeatures =
          trezorFeatures ||
          (await this.getFeaturesForHwWalletCreate({
            dbDevice: seededDbDevice,
            compatibleConnectId,
          }));
        if (!hiddenWalletVendorProfile.isThirdParty) {
          const resolvedLiveDeviceId =
            seededDbDevice.deviceStateInfo?.identity.deviceId ||
            resolvedFeatures.deviceId ||
            resolvedFeatures.device_id;
          if (
            hasDeviceStateIdentityMismatch({
              currentDeviceId: expectedDeviceId,
              incomingDeviceId: resolvedLiveDeviceId,
            })
          ) {
            throw new DeviceNotSame();
          }
        }
        const searchDevice = deviceUtils.dbDeviceToSearchDevice(seededDbDevice);
        const transportType = await this.resolveTransportTypeForHwWalletCreate({
          device: searchDevice,
          connectProtocol: seededConnectProtocol,
          preferActiveTransport: !hiddenWalletVendorProfile.isThirdParty,
        });
        const dbWallet = await this.createHWWalletBase({
          device: searchDevice,
          features: resolvedFeatures,
          connectProtocol: seededConnectProtocol,
          deviceState: seededDbDevice.deviceStateInfo,
          passphraseState,
          fillingXfpByCallingSdk: true,
          transportType,
        });

        if (dbWallet?.wallet.id) {
          const hiddenWalletImmediately =
            await this.backgroundApi.serviceSetting.getHiddenWalletImmediately();
          await this.setWalletTempStatus({
            walletId: dbWallet.wallet.id,
            isTemp: !hiddenWalletImmediately,
          });
        }

        defaultLogger.account.wallet.walletAdded({
          status: 'success',
          addMethod: 'ConnectHWWallet',
          details: {
            deviceType: dbDevice.featuresInfo
              ? await deviceUtils.getDeviceTypeFromFeatures({
                  features: dbDevice.featuresInfo,
                })
              : undefined,
            hardwareWalletType: 'Hidden',
          },
          isSoftwareWalletOnlyUser:
            await this.backgroundApi.serviceAccountProfile.isSoftwareWalletOnlyUser(),
        });

        // Derivation calls inside createHWWalletBase may emit a newer
        // DEVICE.STATE event, so prefer the latest persisted attach-PIN state.
        let isAttachPinMode = resolvedFeatures.unlockedAttachPin;
        if (connectId && !hiddenWalletVendorProfile.isThirdParty) {
          try {
            await this.backgroundApi.serviceHardware.waitForDeviceStateSync({
              connectIds: [
                compatibleConnectId,
                dbDevice.connectId,
                dbDevice.deviceId,
                seededDbDevice.deviceStateInfo?.identity.serialNo,
              ],
            });
            const latestDbDevice =
              await this.backgroundApi.serviceHardware.getDeviceByConnectId({
                connectId,
                featuresDeviceId: dbDevice.deviceId,
              });
            const latestUnlockedAttachPin =
              latestDbDevice?.deviceStateInfo?.status?.unlockedAttachPin;
            if (typeof latestUnlockedAttachPin === 'boolean') {
              isAttachPinMode = latestUnlockedAttachPin;
            }
          } catch {
            // Keep the resolved-features fallback.
          }
        }

        return {
          ...dbWallet,
          isAttachPinMode,
        };
      },
      {
        deviceParams: {
          dbDevice,
        },
        skipDeviceCancel,
        hideCheckingDeviceLoading,
        debugMethodName: 'createHWHiddenWallet.getPassphraseState',
      },
    );
  }

  @backgroundMethod()
  @toastIfError()
  async createQrWallet(params: IDBCreateQRWalletParams) {
    const fullXfp = this.buildQrWalletFullXfp({
      shortXfp: params.qrDevice.xfp,
      airGapAccounts: params.airGapAccounts,
    });
    // const { name, deviceId, xfp, version } = qrDevice;
    const result = await localDb.createQrWallet({ ...params, fullXfp });
    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    return result;
  }

  @backgroundMethod()
  @toastIfError()
  async createHWWallet(params: IDBCreateHwWalletParamsBase) {
    // createHWWallet
    // Persist the endpoint selected from the fused scan. The global setting is
    // only a fallback when the selected device has no transport metadata.
    const transportType = await this.resolveTransportTypeForHwWalletCreate({
      device: params.device,
      connectProtocol: params.connectProtocol,
      preferActiveTransport: false,
    });
    return this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
      () =>
        this.createHWWalletBase({
          ...params,
          fillingXfpByCallingSdk: true,
          transportType,
        }),
      {
        deviceParams: withHardwareOperationContext(
          {
            dbDevice: {
              ...params.device,
              vendor: params.vendor ?? (params.device as IDBDevice).vendor,
            } as IDBDevice,
            deviceCommonParams: {
              passphraseState: undefined,
              useEmptyPassphrase: true,
            },
          },
          params.hardwareOperationContext,
        ),
        skipDeviceCancel: params.skipDeviceCancel,
        hideCheckingDeviceLoading: params.hideCheckingDeviceLoading,
        debugMethodName: 'createHWWalletBase',
      },
    );
  }

  @backgroundMethod()
  async restoreTempCreatedWallet({ walletId }: { walletId: string }) {
    await localDb.restoreTempCreatedWallet({ walletId });
  }

  @backgroundMethod()
  async createHWWalletBase(params: IDBCreateHwWalletParams) {
    const {
      features,
      passphraseState,
      fillingXfpByCallingSdk,
      isMockedStandardHwWallet,
      transportType,
    } = params;
    if (!features) {
      throw new OneKeyLocalError(
        'createHWWalletBase ERROR: features is required',
      );
    }

    // Resolve vendor from params or device
    const vendor =
      (params as { vendor?: EHardwareVendor }).vendor ??
      ((params.device as { vendor?: string }).vendor as
        | EHardwareVendor
        | undefined);
    const vendorProfile = vendor ? getVendorProfile(vendor) : undefined;
    // Third-party adapters resolve transport hints and verify identity themselves.
    // A saved device may only have per-transport locators, or none at all.
    const compatibleConnectId = vendorProfile?.isThirdParty
      ? (params.device.connectId ?? '')
      : await this.backgroundApi.serviceHardware.getCompatibleConnectId({
          connectId: params.device.connectId ?? '',
          featuresDeviceId: params.device.deviceId ?? '',
          vendor,
          hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
        });
    const hardwareCallConnectId =
      params.hardwareOperationContext?.operationId || compatibleConnectId;

    const expectedHiddenWalletDeviceId =
      !vendorProfile?.isThirdParty && passphraseState
        ? params.device.deviceId || undefined
        : undefined;
    let deviceId = deviceUtils.getRawDeviceId({
      device: params.device,
      features,
      isThirdParty: vendorProfile?.isThirdParty,
    });

    if (
      vendor === EHardwareVendor.trezor &&
      !passphraseState &&
      !isMockedStandardHwWallet
    ) {
      await this.getFeaturesForHwWalletCreate({
        dbDevice: {
          vendor,
          deviceId: params.device.deviceId || deviceId,
          featuresInfo: features,
        },
        compatibleConnectId,
        hardwareOperationContext: params.hardwareOperationContext,
      });
    }

    const getDeviceStateForHwWalletCreate = (
      connectId: string,
      stateParams: { scope: 'runtime' },
    ) =>
      this.backgroundApi.serviceHardware.getDeviceState({
        connectId,
        params: {
          ...stateParams,
          ...(params.connectProtocol
            ? { connectProtocol: params.connectProtocol }
            : {}),
        },
      });
    let deviceState = await resolveDeviceStateForHwWalletCreate({
      existingState: params.deviceState,
      preserveWalletSession:
        !vendorProfile?.isThirdParty &&
        (params.connectProtocol === 'V1' || params.connectProtocol === 'V2') &&
        Boolean(passphraseState),
      isThirdParty: Boolean(vendorProfile?.isThirdParty),
      isMocked: Boolean(isMockedStandardHwWallet),
      connectId: compatibleConnectId,
      getDeviceState: getDeviceStateForHwWalletCreate,
      onError: (error) =>
        defaultLogger.hardware.sdkLog.log(
          'createHWWalletBase: unable to seed canonical device state',
          error instanceof Error ? error.message : 'Unknown error',
        ),
    });
    const liveDeviceId = deviceState?.identity.deviceId;
    if (
      expectedHiddenWalletDeviceId &&
      hasDeviceStateIdentityMismatch({
        currentDeviceId: expectedHiddenWalletDeviceId,
        incomingDeviceId: liveDeviceId,
      })
    ) {
      throw new DeviceNotSame();
    }
    if (!vendorProfile?.isThirdParty && liveDeviceId) {
      deviceId = liveDeviceId;
    }
    // Refresh DB info when compatibility lookup resolves to another connectId.
    // Skip empty connectId: getDeviceByQuery would otherwise match by vendor
    // alone and swap in another device of the same vendor.
    if (
      compatibleConnectId &&
      compatibleConnectId !== params.device.connectId
    ) {
      const refreshedDevice = await localDb.getDeviceByQuery({
        connectId: params.device.connectId || compatibleConnectId,
        featuresDeviceId: deviceId,
        vendor,
      });
      if (refreshedDevice) {
        params.device = refreshedDevice;
      }
    }
    // On native OneKey BLE, carry the resolved working BLE endpoint into
    // persistence so reusing a parent device row with an older primary
    // connectId never overwrites its verified bleConnectId.
    if (
      platformEnv.isNative &&
      !vendorProfile?.isThirdParty &&
      transportType === EHardwareTransportType.BLE &&
      compatibleConnectId
    ) {
      params.device = {
        ...params.device,
        bleConnectId: compatibleConnectId,
      } as typeof params.device;
    }
    if (!vendorProfile?.isThirdParty && liveDeviceId) {
      params.device = { ...params.device, deviceId: liveDeviceId };
      params.features = { ...params.features, deviceId: liveDeviceId };
    }

    let xfp: string | undefined;
    if (fillingXfpByCallingSdk && !isMockedStandardHwWallet) {
      xfp = await this.backgroundApi.serviceHardware.buildHwWalletXfp({
        connectId: hardwareCallConnectId,
        deviceId,
        passphraseState,
        throwError: true,
        withUserInteraction: true,
        vendor,
      });
    }
    deviceState = await refreshDeviceStateAfterStandardWalletUnlock({
      existingState: deviceState,
      connectProtocol: params.connectProtocol,
      isThirdParty: Boolean(vendorProfile?.isThirdParty),
      isMocked: Boolean(isMockedStandardHwWallet),
      passphraseState,
      connectId: compatibleConnectId,
      getDeviceState: getDeviceStateForHwWalletCreate,
      onError: (error) =>
        defaultLogger.hardware.sdkLog.log(
          'createHWWalletBase: unable to refresh state after standard wallet unlock',
          error instanceof Error ? error.message : 'Unknown error',
        ),
    });
    const {
      hardwareOperationContext: _hardwareOperationContext,
      ...localDbCreateParams
    } = params;
    const result = await localDb.createHwWallet({
      ...localDbCreateParams,
      deviceState,
      vendor,
      xfp,
      passphraseState: passphraseState || '',
      getFirstEvmAddressFn: async (): Promise<string | null> => {
        return this.getFirstEvmAddressForHwWalletCreate({
          compatibleConnectId: hardwareCallConnectId,
          deviceId,
          passphraseState,
          vendor,
          isMockedStandardHwWallet,
        });
      },
      // Ledger's chain fingerprint is a vendor-specific identity check. A
      // record with no fingerprint has nothing to compare, so it is reused.
      verifySeedMatchFn:
        vendorProfile?.identity.connectIdMatchVerification ===
        'ledgerChainFingerprint'
          ? async (matchedDevice) =>
              hasStoredLedgerChainFingerprint(matchedDevice.settingsRaw)
                ? verifyLedgerSeedMatch(
                    this.backgroundApi,
                    matchedDevice,
                    hardwareCallConnectId,
                  )
                : 'match'
          : undefined,
      transportType,
    });
    const deviceLabel = getStandardHwWalletLabelForNameSync({
      currentWalletName: result.wallet.name,
      deviceState,
      explicitName: params.name,
      isThirdParty: Boolean(vendorProfile?.isThirdParty),
      passphraseState,
    });
    if (deviceLabel) {
      try {
        result.wallet = await this.setWalletNameAndAvatar({
          walletId: result.wallet.id,
          name: deviceLabel,
          shouldCheckDuplicate: false,
        });
      } catch (error) {
        defaultLogger.hardware.sdkLog.log(
          'createHWWalletBase: unable to persist device label',
          error instanceof Error ? error.message : 'Unknown error',
        );
        result.wallet = await this.getWallet({ walletId: result.wallet.id });
      }
    } else {
      result.wallet = await this.getWallet({ walletId: result.wallet.id });
    }
    // Third-party chain fingerprints are generated lazily by the keyring via SDK.

    // Trezor: THP pairing credentials were minted while probing the device above
    // (before this DB record existed) and buffered in the adapter. Now that the
    // record exists, flush them into its settings so a SW restart auto-connects.
    // Best-effort — a miss just means re-pairing on next boot, never a failure.
    if (vendor === EHardwareVendor.trezor) {
      try {
        await this.backgroundApi.serviceThirdPartyHardware.persistTrezorThpCredentials(
          {
            connectId: params.device.connectId ?? undefined,
            deviceId,
          },
        );
      } catch {
        // ignore — credential persistence is non-critical to wallet creation.
      }
    }

    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    return result;
  }

  hdWalletHashAndXfpBuilder = async (options: {
    realMnemonic: string;
    seed?: string | Buffer;
  }): Promise<{
    hash: string;
    xfp: string;
  }> => {
    const hash = accountUtils.buildHdWalletHash({
      mnemonic: options.realMnemonic,
    });

    const { fullXfp: fulXfp } = options.seed
      ? await coreChainApi.btc.hd.buildXfpFromSeed({
          seed: options.seed,
        })
      : await coreChainApi.btc.hd.buildXfpFromMnemonic({
          mnemonic: options.realMnemonic,
        });
    return { hash, xfp: fulXfp };
  };

  @backgroundMethod()
  async createHDWallet({
    name,
    mnemonic,
    isWalletBackedUp,
    isKeylessWallet,
    avatarInfo,
    keylessDetailsInfo,
    skipAddHDNextIndexedAccount,
    applyRestoreSyncPolicy,
  }: {
    mnemonic: string;
    name?: string;
    isWalletBackedUp?: boolean;
    isKeylessWallet?: boolean;
    avatarInfo?: IAvatarInfo;
    keylessDetailsInfo?: IKeylessWalletDetailsInfo;
    skipAddHDNextIndexedAccount?: boolean;
    applyRestoreSyncPolicy?: boolean;
  }) {
    const { servicePassword } = this.backgroundApi;
    const { password } = await servicePassword.promptPasswordVerify({
      reason: EReasonForNeedPassword.CreateOrRemoveWallet,
      skipPostVerifyBackgroundTasks: true,
    });

    ensureSensitiveTextEncoded(mnemonic); // TODO also add check for imported account

    const { mnemonic: realMnemonic, mnemonicType } =
      await this.validateMnemonic(mnemonic);

    if (mnemonicType === EMnemonicType.TON) {
      throw new OneKeyLocalError('TON mnemonic is not supported');
    }

    const isFreshlyGeneratedMnemonic =
      this.consumeFreshMnemonicFlag(realMnemonic);

    await this.generateAllHdAndQrWalletsHashAndXfp({ password });

    let revealableSeed: IBip39RevealableSeed;
    try {
      revealableSeed = mnemonicToRevealableSeed(realMnemonic);
    } catch {
      throw new InvalidMnemonic();
    }
    const mnemonicFromRs = revealEntropyToMnemonic(
      revealableSeed.entropyWithLangPrefixed,
    );
    if (realMnemonic !== mnemonicFromRs) {
      throw new InvalidMnemonic();
    }

    const walletHashAndXfp = await this.hdWalletHashAndXfpBuilder({
      realMnemonic,
      seed: revealableSeed.seed,
    });

    const kdfParams = getPbkdf2KdfParamsForNonDbTx();
    const rs: IBip39RevealableSeedEncryptHex = await encryptRevealableSeed({
      rs: revealableSeed,
      password,
      ...kdfParams,
    });

    return this.createHDWalletWithRs({
      rs,
      password,
      name,
      walletHash: walletHashAndXfp.hash,
      walletXfp: walletHashAndXfp.xfp,
      isWalletBackedUp,
      isKeylessWallet,
      avatarInfo,
      keylessDetailsInfo,
      skipAddHDNextIndexedAccount,
      applyRestoreSyncPolicy,
      isFreshlyGeneratedMnemonic,
    });
  }

  async createHDWalletWithRevealableSeed({
    revealableSeed,
    password,
    name,
    isWalletBackedUp,
    isKeylessWallet,
    avatarInfo,
    keylessDetailsInfo,
    skipAddHDNextIndexedAccount,
    applyRestoreSyncPolicy,
  }: {
    revealableSeed: IBip39RevealableSeed;
    password: string;
    name?: string;
    isWalletBackedUp?: boolean;
    isKeylessWallet?: boolean;
    avatarInfo?: IAvatarInfo;
    keylessDetailsInfo?: IKeylessWalletDetailsInfo;
    skipAddHDNextIndexedAccount?: boolean;
    applyRestoreSyncPolicy?: boolean;
  }) {
    ensureSensitiveTextEncoded(password);

    const mnemonicFromRs = revealEntropyToMnemonic(
      revealableSeed.entropyWithLangPrefixed,
    );
    if (!validateMnemonic(mnemonicFromRs)) {
      throw new InvalidMnemonic();
    }

    const isFreshlyGeneratedMnemonic =
      this.consumeFreshMnemonicFlag(mnemonicFromRs);

    await this.generateAllHdAndQrWalletsHashAndXfp({ password });

    const walletHashAndXfp = await this.hdWalletHashAndXfpBuilder({
      realMnemonic: mnemonicFromRs,
      seed: revealableSeed.seed,
    });

    const kdfParams = getPbkdf2KdfParamsForNonDbTx();
    const rs: IBip39RevealableSeedEncryptHex = await encryptRevealableSeed({
      rs: revealableSeed,
      password,
      ...kdfParams,
    });

    return this.createHDWalletWithRs({
      rs,
      password,
      name,
      walletHash: walletHashAndXfp.hash,
      walletXfp: walletHashAndXfp.xfp,
      isWalletBackedUp,
      isKeylessWallet,
      avatarInfo,
      keylessDetailsInfo,
      skipAddHDNextIndexedAccount,
      applyRestoreSyncPolicy,
      isFreshlyGeneratedMnemonic,
    });
  }

  @backgroundMethod()
  async addTonImportedAccountByMnemonic({
    mnemonic,
    name,
    shouldCheckDuplicateName,
  }: {
    mnemonic: string;
    name?: string;
    shouldCheckDuplicateName?: boolean;
  }): Promise<{
    networkId: string;
    walletId: string;
    accounts: IDBAccount[];
    isOverrideAccounts: boolean;
  }> {
    ensureSensitiveTextEncoded(mnemonic);
    const { mnemonic: realMnemonic, mnemonicType } =
      await this.validateMnemonic(mnemonic);

    if (mnemonicType !== EMnemonicType.TON) {
      throw new OneKeyLocalError(
        'addTonImportedAccountByMnemonic ERROR: Not a TON mnemonic',
      );
    }

    const { servicePassword } = this.backgroundApi;
    const { password } = await servicePassword.promptPasswordVerify({
      reason: EReasonForNeedPassword.CreateOrRemoveWallet,
    });
    ensureSensitiveTextEncoded(password);

    const keyPair = await tonMnemonicToKeyPair(realMnemonic.split(' '));
    const secretKeyBytes = normalizeTonSecretKey(keyPair?.secretKey);
    if (secretKeyBytes.length < 32) {
      throw new InvalidMnemonic();
    }
    let privateHex = '';

    try {
      privateHex = bufferUtils.bytesToHex(secretKeyBytes.slice(0, 32));
      const result = await this.addImportedAccountWithCredentialBase({
        credentialRaw: privateHex,
        password,
        deriveType: 'default',
        networkId: getNetworkIdsMap().ton,
        name,
        shouldCheckDuplicateName,
      });
      privateHex = '';

      const accountId = result.accounts?.[0]?.id;
      if (!accountId) {
        throw new OneKeyLocalError(
          'addTonImportedAccountByMnemonic ERROR: Account is required',
        );
      }

      let rs: IBip39RevealableSeedEncryptHex | undefined;
      try {
        rs = await revealableSeedFromTonMnemonic(
          realMnemonic,
          password,
          getPbkdf2KdfParamsForNonDbTx(),
        );
      } catch {
        throw new InvalidMnemonic();
      }

      const tonMnemonicFromRs = await tonMnemonicFromEntropy(
        rs,
        password,
        getPbkdf2KdfParamsForNonDbTx(),
      );
      if (realMnemonic !== tonMnemonicFromRs) {
        throw new InvalidMnemonic();
      }
      await localDb.saveTonImportedAccountMnemonic({ accountId, rs });

      return result;
    } finally {
      secretKeyBytes.fill(0);
      privateHex = '';
    }
  }

  @backgroundMethod()
  async saveTonImportedAccountMnemonic({
    mnemonic,
    accountId,
  }: {
    mnemonic: string;
    accountId: string;
  }) {
    const { servicePassword } = this.backgroundApi;
    const { password } = await servicePassword.promptPasswordVerify({
      reason: EReasonForNeedPassword.CreateOrRemoveWallet,
    });
    ensureSensitiveTextEncoded(mnemonic);
    const { mnemonic: realMnemonic, mnemonicType } =
      await this.validateMnemonic(mnemonic);

    if (mnemonicType !== EMnemonicType.TON) {
      throw new OneKeyLocalError('saveTonMnemonic ERROR: Not a TON mnemonic');
    }
    let rs: IBip39RevealableSeedEncryptHex | undefined;
    try {
      rs = await revealableSeedFromTonMnemonic(
        realMnemonic,
        password,
        getPbkdf2KdfParamsForNonDbTx(),
      );
    } catch {
      throw new InvalidMnemonic();
    }

    const tonMnemonicFromRs = await tonMnemonicFromEntropy(
      rs,
      password,
      getPbkdf2KdfParamsForNonDbTx(),
    );
    if (realMnemonic !== tonMnemonicFromRs) {
      throw new InvalidMnemonic();
    }
    await localDb.saveTonImportedAccountMnemonic({ accountId, rs });
  }

  @backgroundMethod()
  async createHDWalletWithRs({
    rs,
    password,
    avatarInfo,
    name,
    walletHash,
    walletXfp,
    isWalletBackedUp,
    isKeylessWallet,
    keylessDetailsInfo,
    skipAddHDNextIndexedAccount,
    applyRestoreSyncPolicy,
    isFreshlyGeneratedMnemonic,
  }: {
    rs: string;
    password: string;
    avatarInfo?: IAvatarInfo;
    name?: string;
    walletHash: string;
    walletXfp: string;
    isWalletBackedUp?: boolean;
    isKeylessWallet?: boolean;
    keylessDetailsInfo?: IKeylessWalletDetailsInfo;
    skipAddHDNextIndexedAccount?: boolean;
    applyRestoreSyncPolicy?: boolean;
    isFreshlyGeneratedMnemonic?: boolean;
  }): Promise<{
    wallet: IDBWallet;
    indexedAccount?: IDBIndexedAccount;
    isOverrideWallet?: boolean;
  }> {
    if (platformEnv.isWebDappMode) {
      throw new OneKeyLocalError(
        'createHDWallet ERROR: Not supported in Dapp mode',
      );
    }
    ensureSensitiveTextEncoded(password);

    if (isKeylessWallet && (await this.getKeylessWallet())) {
      throw new OneKeyLocalError('Keyless wallet already exists');
    }

    const recoverUnavailableSecureStorageKey =
      isFreshlyGeneratedMnemonic === false && !isKeylessWallet;
    let shouldCheckDuplicate = true;

    const devSettings = await devSettingsPersistAtom.get();
    if (devSettings.enabled && devSettings.settings?.allowAddSameHDWallet) {
      shouldCheckDuplicate = false;
    }

    if (walletHash && shouldCheckDuplicate) {
      const existsSameHashWallet = await localDb.getWalletByHash({
        hash: walletHash,
        excludeKeylessWallet: true,
      });
      if (existsSameHashWallet) {
        await localDb.replaceCredentialWithLocalSecretEnvelopeIfNeeded({
          credentialId: existsSameHashWallet.id,
          credential: rs,
          recoverUnavailableSecureStorageKey,
        });
        const indexedAccounts = await this.addIndexedAccount({
          walletId: existsSameHashWallet.id,
          indexes: [0],
          skipIfExists: true,
          applyRestoreSyncPolicy,
        });
        // localDb.buildCreateHDAndHWWalletResult({
        //   walletId: existsSameHashWallet.id,
        //   addedHdAccountIndex:
        // })
        // DO NOT throw error, just return the exists wallet, so v4 migration can continue
        // throw new OneKeyLocalError('Wallet with the same mnemonic hash already exists');
        return {
          wallet: existsSameHashWallet,
          isOverrideWallet: true,
          indexedAccount: indexedAccounts[0],
        };
      }
    }

    const createWallet = () =>
      localDb.createHDWallet({
        password,
        rs,
        backuped: !!isWalletBackedUp,
        avatar: avatarInfo ?? randomAvatar(),
        name,
        walletHash,
        walletXfp,
        isKeylessWallet,
        keylessDetailsInfo,
        skipAddHDNextIndexedAccount,
        applyRestoreSyncPolicy,
        creationSource: isFreshlyGeneratedMnemonic ? 'create' : 'import',
        recoverUnavailableSecureStorageKey,
      });
    const { result, shouldRunKeylessPostCommitEffects } = isKeylessWallet
      ? await identityLifecycleMutex.runExclusive(async () => {
          if (await this.getKeylessWallet()) {
            throw new OneKeyLocalError('Keyless wallet already exists');
          }
          const created = await createWallet();
          const sessionCommitId =
            await this.backgroundApi.simpleDb.prime.getAuthSessionCommitId(
              EPrimeAuthSessionSource.KeylessOAuth,
            );
          if (sessionCommitId) {
            await this.backgroundApi.simpleDb.prime.setKeylessSessionCommitId({
              walletId: created.wallet.id,
              sessionCommitId,
            });
          }
          const shouldRunPostCommitEffects = Boolean(
            created.wallet?.keylessDetailsInfo?.keylessOwnerId,
          );
          if (shouldRunPostCommitEffects) {
            // Derive and persist keyless cloud sync credential from wallet seed
            try {
              // localDb.createHDWallet() has committed before this KDF starts.
              const kdfParams = getPbkdf2KdfParamsForNonDbTx();
              const revealableSeed = await decryptRevealableSeed({
                rs,
                password,
                ...kdfParams,
              });
              const seedBuffer = bufferUtils.toBuffer(
                revealableSeed.seed,
                'hex',
              );
              const keylessWalletId = created.wallet.id;
              const credential =
                await keylessCloudSyncUtils.deriveKeylessCredential({
                  seed: seedBuffer,
                  keylessWalletId,
                });
              await this.backgroundApi.serviceKeylessCloudSync.persistNewKeylessCloudSyncCredential(
                credential,
              );
            } catch (error) {
              console.error(
                '[ServiceAccount] Failed to derive and save keyless credential:',
                error,
              );
            }

            await this.backgroundApi.servicePrimeCloudSync.clearCachedSyncCredential();
            await this.backgroundApi.serviceKeylessCloudSync.setPersistedCurrentCloudSyncKeylessWalletId(
              created.wallet.id,
            );
          }
          await this.backgroundApi.simpleDb.prime.bumpIdentityLifecycleRevision();
          return {
            result: created,
            shouldRunKeylessPostCommitEffects: shouldRunPostCommitEffects,
          };
        })
      : {
          result: await createWallet(),
          shouldRunKeylessPostCommitEffects: false,
        };

    if (shouldRunKeylessPostCommitEffects) {
      void this.backgroundApi.servicePrimeCloudSync
        .syncNowKeyless({
          callerName: 'Keyless Wallet Login Success',
          noDebounceUpload: true,
          forceSync: true,
        })
        .catch((error) => {
          errorUtils.autoPrintErrorIgnore(error);
        });
      void this.backgroundApi.serviceNotification.updateClientBasicAppInfoDebounced();
    }

    await timerUtils.wait(100);

    const isInImportFlow =
      await this.backgroundApi.servicePrimeTransfer.isInTransferImportOrBackupRestoreFlow();
    if (!isInImportFlow) {
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    }

    // Wallet backup-status diagnostics: check whether the migration flag is
    // still present at the storage layer right after wallet creation. If it
    // was verified after the boot-time write but is already gone here, the
    // loss happened within this session; if it is still present here but
    // missing at the next boot, the loss happened at the file level between
    // launches. Gated on the migration having settled this session:
    // migrateHdWalletsBackedUpStatus is a deferred bootstrap task, so before
    // it settles a missing flag only means "not written yet" and logging it
    // would read as an in-session loss. Fire-and-forget: must never delay
    // wallet creation.
    if (this.backupMigrationSettledThisSession) {
      void this.logBackupMigrationFlagProbe({ stage: 'afterCreateHDWallet' });
    }

    // Fanout through an explicit capability (an event-only listener can miss a lazy service); a failure must not fail the create.
    try {
      await this.backgroundApi.servicePrivacyChain.onWalletCreated({
        walletId: result.wallet.id,
        isFreshlyGeneratedMnemonic: !!isFreshlyGeneratedMnemonic,
        createdAt: Date.now(),
      });
    } catch (error) {
      console.error('[privacy-chain] wallet-created fanout failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    appEventBus.emit(EAppEventBusNames.WalletAdded, {
      walletId: result.wallet.id,
      isFreshlyGeneratedMnemonic: !!isFreshlyGeneratedMnemonic,
    });

    return result;
  }

  @backgroundMethod()
  @toastIfError()
  async createBotWallet({
    parentKeylessWalletId,
    name,
    visible = false,
  }: {
    parentKeylessWalletId: string;
    name: string;
    visible?: boolean;
  }): Promise<{ wallet: IDBWallet; indexedAccount?: IDBIndexedAccount }> {
    if (!accountUtils.isKeylessWallet({ walletId: parentKeylessWalletId })) {
      throw new OneKeyLocalError(
        'createBotWallet ERROR: parent must be a Keyless wallet',
      );
    }

    const { servicePassword } = this.backgroundApi;
    const { password } = await servicePassword.promptPasswordVerifyByWallet({
      walletId: parentKeylessWalletId,
      reason: EReasonForNeedPassword.CreateOrRemoveWallet,
    });

    return this.createBotWalletMutex.runExclusive(async () => {
      const nextIndex = await simpleDb.botWallet.getNextIndex(
        parentKeylessWalletId,
      );
      const botName = name || buildDefaultBotWalletName(nextIndex);
      const shouldUseCreateGenesisTime = isDefaultBotWalletName({
        index: nextIndex,
        name: botName,
      });
      const metadata: IBotWalletMetadata = {
        index: nextIndex,
        name: botName,
        visible,
        status: BOT_WALLET_STATUS_ACTIVE,
        createdAt: Date.now(),
      };
      const result = await this.createBotWalletLocal({
        parentKeylessWalletId,
        password,
        metadata,
      });
      await this.ensureBotWalletFirstEvmAddress({
        walletId: result.wallet.id,
      });
      await this.syncBotWalletSyncItem({
        walletId: result.wallet.id,
        shouldUseCreateGenesisTime,
      });

      await timerUtils.wait(100);
      this.scheduleWalletUpdateForBotMetadata();
      return result;
    });
  }

  private async ensureBotWalletFirstEvmAddress({
    walletId,
  }: {
    walletId: string;
  }): Promise<void> {
    try {
      const wallet = await this.getWalletSafe({ walletId });
      if (wallet?.firstEvmAddress) {
        return;
      }
      const networkId = getNetworkIdsMap().eth;
      const deriveType =
        await this.backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId,
        });
      await this.addHDOrHWAccountsFn({
        walletId,
        networkId,
        deriveType,
        indexes: [0],
        indexedAccountId: undefined,
        skipDeviceCancel: true,
        hideCheckingDeviceLoading: true,
      });
    } catch (error) {
      // First EVM address derivation is best-effort: dependent callers (such
      // as CLI export) display empty when the address is missing rather than
      // block bot wallet creation on a derivation failure.
      errorUtils.autoPrintErrorIgnore(error);
    }
  }

  async createBotWalletFromCloudSync({
    walletId,
    parentKeylessWalletId,
    index,
    name,
    avatar,
    visible,
    status,
    deactivatedAt,
    createdAt,
  }: {
    walletId: string;
    parentKeylessWalletId: string;
    index: number;
    name: string;
    avatar?: IAvatarInfo;
    visible: boolean;
    status: IBotWalletMetadata['status'];
    deactivatedAt?: number;
    createdAt: number;
  }): Promise<boolean> {
    const expectedWalletId = accountUtils.buildBotWalletId({
      parentKeylessWalletId,
      index,
    });
    if (walletId !== expectedWalletId) {
      console.warn('createBotWalletFromCloudSync skipped: walletId mismatch', {
        walletId,
        expectedWalletId,
      });
      return false;
    }
    const parentWallet = await this.getWalletSafe({
      walletId: parentKeylessWalletId,
      withoutRefill: true,
    });
    if (!parentWallet?.isKeyless) {
      // Parent KW not yet imported on this peer. Item stays in pool
      // (localSceneUpdated stays false) and gets retried on the next
      // syncToSceneByAllPendingItems pass.
      console.warn(
        'createBotWalletFromCloudSync skipped: parent keyless wallet missing',
        {
          walletId,
          parentKeylessWalletId,
        },
      );
      return false;
    }
    const password =
      await this.backgroundApi.servicePassword.getCachedPassword();
    if (!password) {
      // Password not cached. Pending bot wallet items are reprocessed by the
      // forceSync passes triggered after Keyless login/sync readiness.
      console.warn(
        'createBotWalletFromCloudSync skipped: cached password missing',
        {
          walletId,
          parentKeylessWalletId,
        },
      );
      return false;
    }

    await this.createBotWalletMutex.runExclusive(async () => {
      await this.createBotWalletLocal({
        parentKeylessWalletId,
        password,
        avatar,
        walletId,
        metadata: {
          index,
          name,
          visible,
          status,
          deactivatedAt,
          createdAt,
        },
      });
    });

    return true;
  }

  private async syncBotWalletSyncItem({
    walletId,
    metadataOverride,
    isDeleted = false,
    shouldUseCreateGenesisTime,
  }: {
    walletId: string;
    metadataOverride?: IBotWalletMetadata;
    isDeleted?: boolean;
    shouldUseCreateGenesisTime?: boolean;
  }): Promise<void> {
    if (
      (await this.backgroundApi.serviceKeylessCloudSync.getActiveSyncMode()) !==
      ECloudSyncMode.Keyless
    ) {
      return;
    }

    // metadataOverride lets callers (e.g. cascade-removal) push a tombstone
    // sync item after the local metadata has already been wiped.
    const metadata =
      metadataOverride ?? (await simpleDb.botWallet.getMetadata(walletId));
    if (!metadata) {
      return;
    }

    const currentKeylessWalletId =
      await this.backgroundApi.servicePrimeCloudSync.getCurrentCloudSyncKeylessWalletId();
    if (
      !isBotWalletInCurrentKeylessSyncScope({
        walletId,
        currentKeylessWalletId,
      })
    ) {
      return;
    }

    const syncCredential =
      await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();
    if (!syncCredential) {
      return;
    }

    const syncItem =
      await this.backgroundApi.servicePrimeCloudSync.syncManagers.botWallet.buildSyncItemByDBQuery(
        {
          syncCredential,
          dbRecord: {
            walletId,
            metadata,
          },
          dataTime: shouldUseCreateGenesisTime
            ? await resolveBotWalletSyncItemDataTime({
                shouldUseCreateGenesisTime,
                timeNow: () =>
                  this.backgroundApi.servicePrimeCloudSync.timeNow(),
              })
            : undefined,
          allowHistoricalTime: shouldUseCreateGenesisTime,
          isDeleted,
        },
      );

    if (syncItem) {
      await localDb.addAndUpdateSyncItems({
        items: [syncItem],
        skipUploadToServer: true,
      });
      void (async () => {
        await timerUtils.wait(600);
        const latestSyncItem = await localDb.getSyncItemSafe({
          id: syncItem.id,
        });
        if (!latestSyncItem) {
          return;
        }
        // Upload the corrected client dataTime immediately after local write.
        await this.backgroundApi.servicePrimeCloudSync.apiUploadFreshItems({
          localItems: [latestSyncItem],
          noDebounceUpload: true,
        });
      })().catch((error) => {
        errorUtils.autoPrintErrorIgnore(error);
      });
    }
  }

  // OK-53556: Cascade-remove Bot Wallets associated with a Keyless wallet.
  // Each child gets a tombstone sync item, then is removed from localDb and
  // simpleDb.botWallet. Without this, child Bot Wallets become orphans in
  // the wallet list and stay visible on other devices via cloud sync.
  private async removeChildBotWalletsForKeylessParent({
    parentKeylessWalletId,
  }: {
    parentKeylessWalletId: string;
  }): Promise<void> {
    const children = await simpleDb.botWallet.getBotWalletsForParent(
      parentKeylessWalletId,
    );
    for (const child of children) {
      try {
        await this.syncBotWalletSyncItem({
          walletId: child.walletId,
          metadataOverride: child.metadata,
          isDeleted: true,
        });
      } catch (error) {
        errorUtils.autoPrintErrorIgnore(error);
      }
      // Local deletion is identity-critical. Keep metadata until the wallet
      // row is gone so a failed attempt remains discoverable and retryable by
      // the durable parent-removal journal.
      const childWallet = await localDb.getWalletSafe({
        walletId: child.walletId,
      });
      if (childWallet) {
        await localDb.removeWallet({ walletId: child.walletId });
      }
      await simpleDb.botWallet.removeMetadata(child.walletId);
    }
  }

  // OK-53558: Push a BotWallet deletion tombstone for cloud sync so other
  // devices propagate the removal. Metadata is passed in by the caller
  // because simpleDb.botWallet has typically been wiped (or is about to be)
  // by the time we get here.
  private async pushBotWalletDeletionTombstone({
    walletId,
    metadata,
  }: {
    walletId: string;
    metadata: IBotWalletMetadata;
  }): Promise<void> {
    if (
      (await this.backgroundApi.serviceKeylessCloudSync.getActiveSyncMode()) !==
      ECloudSyncMode.Keyless
    ) {
      return;
    }

    const currentKeylessWalletId =
      await this.backgroundApi.servicePrimeCloudSync.getCurrentCloudSyncKeylessWalletId();
    if (
      !isBotWalletInCurrentKeylessSyncScope({
        walletId,
        currentKeylessWalletId,
      })
    ) {
      return;
    }

    const syncCredential =
      await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();
    if (!syncCredential) {
      return;
    }

    const syncItem =
      await this.backgroundApi.servicePrimeCloudSync.syncManagers.botWallet.buildSyncItemByDBQuery(
        {
          syncCredential,
          dbRecord: {
            walletId,
            metadata,
          },
          dataTime: undefined,
          isDeleted: true,
        },
      );

    if (!syncItem) {
      return;
    }

    await localDb.addAndUpdateSyncItems({
      items: [syncItem],
      skipUploadToServer: true,
    });
    void (async () => {
      await timerUtils.wait(600);
      const latestSyncItem = await localDb.getSyncItemSafe({
        id: syncItem.id,
      });
      if (!latestSyncItem) {
        return;
      }
      // Upload the corrected client dataTime immediately after local write.
      await this.backgroundApi.servicePrimeCloudSync.apiUploadFreshItems({
        localItems: [latestSyncItem],
        noDebounceUpload: true,
      });
    })().catch((error) => {
      errorUtils.autoPrintErrorIgnore(error);
    });
  }

  // OK-53558: After a Bot Wallet is removed from localDb, push a sync
  // tombstone and clear simpleDb.botWallet metadata. Without this, the
  // orphan metadata makes the next initLocalSyncItemsDB iteration throw
  // "keyHash is required" when the Keyless cloud sync toggle is turned on,
  // because buildSyncTargetByDBQuery cannot resolve a wallet hash for a
  // bot wallet whose localDb record is gone.
  private async cleanupRemovedBotWalletCloudSyncState({
    walletId,
    metadata,
  }: {
    walletId: string;
    metadata: IBotWalletMetadata | undefined;
  }): Promise<void> {
    if (metadata) {
      try {
        await this.pushBotWalletDeletionTombstone({ walletId, metadata });
      } catch (error) {
        errorUtils.autoPrintErrorIgnore(error);
      }
    }
    try {
      await simpleDb.botWallet.removeMetadata(walletId);
    } catch (error) {
      errorUtils.autoPrintErrorIgnore(error);
    }
  }

  private async createBotWalletLocal({
    parentKeylessWalletId,
    password,
    metadata,
    avatar,
    walletId,
  }: {
    parentKeylessWalletId: string;
    password: string;
    metadata: IBotWalletMetadata;
    avatar?: IAvatarInfo;
    walletId?: string;
  }): Promise<{ wallet: IDBWallet; indexedAccount?: IDBIndexedAccount }> {
    const botWalletId =
      walletId ??
      accountUtils.buildBotWalletId({
        parentKeylessWalletId,
        index: metadata.index,
      });

    const existingWallet = await this.getWalletSafe({
      walletId: botWalletId,
      withoutRefill: true,
    });
    if (existingWallet) {
      await simpleDb.botWallet.setMetadata(botWalletId, metadata);
      await this.setWalletNameAndAvatar({
        walletId: botWalletId,
        name: metadata.name,
        avatar,
        skipSaveLocalSyncItem: true,
        skipEmitEvent: true,
      });
      return {
        wallet: await this.getWallet({
          walletId: botWalletId,
        }),
      };
    }

    const { rs, walletHashAndXfp } = await this.buildBotWalletCreationMaterial({
      parentKeylessWalletId,
      password,
      index: metadata.index,
    });

    const result = await localDb.createHDWallet({
      password,
      rs,
      backuped: true,
      name: metadata.name,
      avatar,
      walletHash: walletHashAndXfp.hash,
      walletXfp: walletHashAndXfp.xfp,
      overrideWalletId: botWalletId,
    });

    await simpleDb.botWallet.setMetadata(botWalletId, metadata);

    return result;
  }

  private async buildBotWalletCreationMaterial({
    parentKeylessWalletId,
    password,
    index,
  }: {
    parentKeylessWalletId: string;
    password: string;
    index: number;
  }): Promise<{
    rs: IBip39RevealableSeedEncryptHex;
    walletHashAndXfp: {
      hash: string;
      xfp: string;
    };
  }> {
    const parentCredential = await localDb.getCredentialInner({
      credentialId: parentKeylessWalletId,
    });
    let parentMnemonic: string | undefined;
    let realMnemonic: string | undefined;

    try {
      parentMnemonic = await mnemonicFromEntropy(
        parentCredential.credential,
        password,
        getPbkdf2KdfParamsForNonDbTx(),
      );
      realMnemonic = deriveBotMnemonic(parentMnemonic, index);

      const walletHashAndXfp = await this.hdWalletHashAndXfpBuilder({
        realMnemonic,
      });

      let rs: IBip39RevealableSeedEncryptHex;
      try {
        rs = await revealableSeedFromMnemonic(
          realMnemonic,
          password,
          undefined,
          getPbkdf2KdfParamsForNonDbTx(),
        );
      } catch {
        throw new InvalidMnemonic();
      }

      return { rs, walletHashAndXfp };
    } finally {
      // JS strings cannot be wiped reliably, so drop references as soon as
      // the non-sensitive derivation artifacts have been produced.
      parentMnemonic = undefined;
      realMnemonic = undefined;
    }
  }

  private scheduleWalletUpdateForBotMetadata(): void {
    this.emitWalletUpdateForBotMetadataDebounced();
  }

  @backgroundMethod()
  @toastIfError()
  async getBotWallets({
    parentKeylessWalletId,
  }: {
    parentKeylessWalletId: string;
  }): Promise<
    Array<{
      wallet: IDBWallet;
      metadata: IBotWalletMetadata;
    }>
  > {
    const botEntries = await simpleDb.botWallet.getBotWalletsForParent(
      parentKeylessWalletId,
    );
    const results: Array<{
      wallet: IDBWallet;
      metadata: IBotWalletMetadata;
    }> = [];
    for (const entry of botEntries) {
      try {
        const wallet = await this.getWalletSafe({
          walletId: entry.walletId,
        });
        if (wallet) {
          results.push({ wallet, metadata: entry.metadata });
        }
      } catch {
        // Wallet may have been removed locally
      }
    }
    return results;
  }

  @backgroundMethod()
  @toastIfError()
  async updateBotWalletVisibility({
    walletId,
    visible,
  }: {
    walletId: string;
    visible: boolean;
  }): Promise<void> {
    const metadata = await simpleDb.botWallet.getMetadata(walletId);
    if (!metadata) {
      throw new OneKeyLocalError(
        'updateBotWalletVisibility ERROR: Bot wallet metadata not found',
      );
    }
    await simpleDb.botWallet.setMetadata(walletId, {
      ...metadata,
      visible,
    });
    await this.syncBotWalletSyncItem({ walletId });
    this.scheduleWalletUpdateForBotMetadata();
  }

  @backgroundMethod()
  @toastIfError()
  async renameBotWallet({
    walletId,
    name,
  }: {
    walletId: string;
    name: string;
  }): Promise<void> {
    const metadata = await simpleDb.botWallet.getMetadata(walletId);
    if (!metadata) {
      throw new OneKeyLocalError(
        'renameBotWallet ERROR: Bot wallet metadata not found',
      );
    }

    const trimmedName = name.trim();

    await this.setWalletNameAndAvatar({
      walletId,
      name: trimmedName,
      shouldCheckDuplicate: true,
      skipEmitEvent: true,
    });

    await simpleDb.botWallet.setMetadata(walletId, {
      ...metadata,
      name: trimmedName,
    });

    await this.syncBotWalletSyncItem({ walletId });

    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    appEventBus.emit(EAppEventBusNames.WalletRename, {
      walletId,
    });
  }

  @backgroundMethod()
  @toastIfError()
  async deactivateBotWallet({ walletId }: { walletId: string }): Promise<void> {
    const metadata = await simpleDb.botWallet.getMetadata(walletId);
    if (!metadata) {
      throw new OneKeyLocalError(
        'deactivateBotWallet ERROR: Bot wallet metadata not found',
      );
    }
    await simpleDb.botWallet.setMetadata(walletId, {
      ...metadata,
      status: BOT_WALLET_STATUS_DEACTIVATED,
      deactivatedAt: Date.now(),
    });
    await this.syncBotWalletSyncItem({ walletId });
    this.scheduleWalletUpdateForBotMetadata();
  }

  @backgroundMethod()
  @toastIfError()
  async reactivateBotWallet({ walletId }: { walletId: string }): Promise<void> {
    const metadata = await simpleDb.botWallet.getMetadata(walletId);
    if (!metadata) {
      throw new OneKeyLocalError(
        'reactivateBotWallet ERROR: Bot wallet metadata not found',
      );
    }
    await simpleDb.botWallet.setMetadata(walletId, {
      ...metadata,
      status: BOT_WALLET_STATUS_ACTIVE,
      deactivatedAt: undefined,
    });
    await this.syncBotWalletSyncItem({ walletId });
    this.scheduleWalletUpdateForBotMetadata();
  }

  @backgroundMethod()
  async getBotWalletMetadata(
    walletId: string,
  ): Promise<IBotWalletMetadata | undefined> {
    return simpleDb.botWallet.getMetadata(walletId);
  }

  @backgroundMethod()
  async isBotWalletDeactivated({
    walletId,
  }: {
    walletId: string;
  }): Promise<boolean> {
    if (!accountUtils.isBotWallet({ walletId })) {
      return false;
    }

    const metadata = await simpleDb.botWallet.getMetadata(walletId);
    return metadata?.status === BOT_WALLET_STATUS_DEACTIVATED;
  }

  // Batch variant of isBotWalletDeactivated to avoid N IPC round-trips when a
  // caller needs the status for many wallets (recipient picker, bulk lists).
  // Returns a map keyed by the input walletId; non-bot wallets are mapped to
  // false without touching simpleDb.
  @backgroundMethod()
  async getBotWalletDeactivationStatusMap({
    walletIds,
  }: {
    walletIds: string[];
  }): Promise<Record<string, boolean>> {
    const result: Record<string, boolean> = {};
    if (!walletIds?.length) {
      return result;
    }
    const uniqueIds = Array.from(new Set(walletIds));
    const botWalletIds = uniqueIds.filter((id) =>
      accountUtils.isBotWallet({ walletId: id }),
    );
    for (const id of uniqueIds) {
      result[id] = false;
    }
    if (botWalletIds.length === 0) {
      return result;
    }
    const metadataList = await Promise.all(
      botWalletIds.map((id) => simpleDb.botWallet.getMetadata(id)),
    );
    botWalletIds.forEach((id, idx) => {
      result[id] = metadataList[idx]?.status === BOT_WALLET_STATUS_DEACTIVATED;
    });
    return result;
  }

  @backgroundMethod()
  async isTempWalletRemoved({
    wallet,
  }: {
    wallet: IDBWallet;
  }): Promise<boolean> {
    return Promise.resolve(localDb.isTempWalletRemoved({ wallet }));
  }

  @backgroundMethod()
  async setWalletTempStatus({
    walletId,
    isTemp,
    hideImmediately,
  }: {
    walletId: IDBWalletId;
    isTemp: boolean;
    hideImmediately?: boolean;
  }) {
    const result = await localDb.setWalletTempStatus({
      walletId,
      isTemp,
      hideImmediately,
    });
    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    if (!isTemp) {
      void this.backgroundApi.servicePrimeCloudSync
        .resumeCloudSyncReconciliation({ reason: 'wallet-ready' })
        .catch((error) => errorUtils.autoPrintErrorIgnore(error));
    }
    void this.backgroundApi.servicePrivacyChain
      .onWalletTempStatusChanged({ walletId })
      .catch((error: unknown) => {
        console.error('[privacy-chain] wallet keep notice failed', {
          error: error instanceof Error ? error.message : '',
        });
      });
    return result;
  }

  @backgroundMethod()
  @toastIfError()
  async setWalletNameAndAvatar(params: IDBSetWalletNameAndAvatarParams) {
    return this.setWalletNameAndAvatarInternal(params);
  }

  // Background-only replay guard; callbacks do not cross the UI bridge.
  async setWalletNameAndAvatarFromCloud(
    params: IDBSetWalletNameAndAvatarParams,
    isCurrent: () => boolean,
    onCloudWalletWriteFailure?: () => void,
  ): Promise<IDBWallet> {
    return this.setWalletNameAndAvatarInternal(
      params,
      isCurrent,
      onCloudWalletWriteFailure,
    );
  }

  private async setWalletNameAndAvatarInternal(
    params: IDBSetWalletNameAndAvatarParams,
    isCurrent?: () => boolean,
    onCloudWalletWriteFailure?: () => void,
  ): Promise<IDBWallet> {
    // A projection-driven write is not an explicit rename or a new UI event.
    if (params.passiveDeviceMetadata)
      return localDb.setWalletNameAndAvatar(params);
    const { walletId, name } = params;

    const retainedSceneName = params.cloudSyncSource
      ? params.expectedCloudSyncWalletName
      : undefined;
    let oldName = retainedSceneName ?? '';
    let oldAvatar = '';
    // The Cloud scene already attempted to retain its canonical predecessor.
    if (
      retainedSceneName === undefined &&
      (name || params.applyRestoreSyncPolicy)
    ) {
      const wallet = await this.getWalletSafe({
        walletId,
        withoutRefill: true,
      });
      oldName = wallet?.name || '';
      oldAvatar = wallet?.avatar || '';
    }

    const result = isCurrent
      ? await localDb.setWalletNameAndAvatar(params, {
          isCurrent,
          ...(onCloudWalletWriteFailure ? { onCloudWalletWriteFailure } : {}),
        })
      : await localDb.setWalletNameAndAvatar(params);
    const isWalletMetadataChanged =
      oldName !== result.name || oldAvatar !== (result.avatar || '');

    if (
      !params.skipEmitEvent &&
      (!params.applyRestoreSyncPolicy || isWalletMetadataChanged)
    ) {
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
      appEventBus.emit(EAppEventBusNames.WalletRename, {
        walletId: params.walletId,
      });
    }

    if (
      name &&
      oldName &&
      oldName !== result.name &&
      retainedSceneName === undefined
    ) {
      // History is auxiliary to the already-committed manual rename.
      await resolveBeforeTimeout(
        simpleDb.changeHistory.addChangeHistory({
          items: [
            {
              entityType: EChangeHistoryEntityType.Wallet,
              entityId: walletId,
              contentType: EChangeHistoryContentType.Name,
              oldValue: oldName,
              value: result.name,
            },
          ],
        }),
        1500,
      ).catch((error) => errorUtils.autoPrintErrorIgnore(error));
    }

    return result;
  }

  @backgroundMethod()
  async removeAccount({
    indexedAccount,
    account,
  }: {
    indexedAccount?: IDBIndexedAccount;
    account?: IDBAccount;
  }) {
    let walletId = '';
    if (indexedAccount) {
      walletId = indexedAccount.walletId;
    }
    if (account) {
      walletId = accountUtils.getWalletIdFromAccountId({
        accountId: account.id,
      });
    }
    // await this.backgroundApi.servicePassword.promptPasswordVerifyByWallet({
    //   walletId,
    // });
    //  OK-26980 remove account without password
    const siblingRemovalPlan = await prepareLocalSiblingAccountRemoval({
      backgroundApi: this.backgroundApi,
      walletId,
      account,
      indexedAccount,
    });
    if (account) {
      const accountId = account.id;
      await localDb.removeAccount({ accountId, walletId });
      await this.backgroundApi.serviceDApp.removeDappConnectionAfterAccountRemove(
        { accountId },
      );
    }
    if (indexedAccount) {
      await localDb.removeIndexedAccount({
        indexedAccountId: indexedAccount.id,
        walletId,
      });
      await this.backgroundApi.serviceDApp.removeDappConnectionAfterAccountRemove(
        { indexedAccountId: indexedAccount.id },
      );
    }
    await applyLocalSiblingAccountRemoval({
      backgroundApi: this.backgroundApi,
      plan: siblingRemovalPlan,
    });

    appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    appEventBus.emit(EAppEventBusNames.AccountRemove, {
      accountId: account?.id,
      indexedAccountId: indexedAccount?.id,
    });

    // Cleanup orphaned HyperLiquid agent credentials
    void this.cleanupOrphanedHyperLiquidAgentCredentials({
      accountId: account?.id,
      indexedAccountId: indexedAccount?.id,
    });

    if (
      account &&
      accountUtils.isExternalAccount({
        accountId: account.id,
      })
    ) {
      await this.backgroundApi.serviceDappSide.disconnectExternalWallet({
        account,
        skipRemoveAccount: true,
      });
    }

    if (account) {
      void this.backgroundApi.serviceDBBackup.removeBackupImportedAccount({
        accountId: account.id,
      });
    }
  }

  @backgroundMethod()
  @toastIfError()
  async removeWallet({
    walletId,
    skipBackupWalletRemove,
    isRemoveToMocked,
    removeSameDeviceWallets,
  }: IDBRemoveWalletParams & { removeSameDeviceWallets?: boolean }) {
    if (!walletId) {
      throw new OneKeyLocalError('walletId is required');
    }
    if (accountUtils.isOthersWallet({ walletId })) {
      throw new OneKeyLocalError(
        'Remove non-hd and non-hw wallet is not allowed',
      );
    }

    let relatedWalletIds: string[] | undefined;
    if (removeSameDeviceWallets) {
      if (!accountUtils.isHwWallet({ walletId }) || isRemoveToMocked) {
        throw new OneKeyLocalError('Only hardware wallets can forget a device');
      }
      const wallets = await this.getAllHwQrWalletWithDevice({
        filterHiddenWallet: true,
        filterQrWallet: true,
      });
      const device = wallets[walletId]?.device;
      if (!device) {
        throw new OneKeyLocalError('Hardware wallet device not found');
      }
      relatedWalletIds = Object.values(wallets)
        .filter((item) => deviceUtils.isSamePhysicalDevice(item.device, device))
        .map((item) => item.wallet.id)
        .filter((id) => id !== walletId);
    }

    const walletIds = [walletId, ...(relatedWalletIds ?? [])];
    // Complete every device/password check before starting the DB transaction.
    for (const id of walletIds) {
      const wallet = await this.getWalletSafe({ walletId: id });
      assertWalletCanUseGenericRemoval(wallet);
      const shouldSkipUnavailableHardwareCheck =
        accountUtils.isHwWallet({ walletId: id }) &&
        accountUtils.isWalletDeprecatedOrMocked(wallet);
      if (!shouldSkipUnavailableHardwareCheck) {
        await this.backgroundApi.servicePassword.promptPasswordVerifyByWallet({
          walletId: id,
          hardwareCallContext: EHardwareCallContext.BACKGROUND_TASK,
        });
      }
    }
    for (const id of walletIds) {
      assertWalletCanUseGenericRemoval(
        await this.getWalletSafe({ walletId: id }),
      );
    }

    return this.removeWalletCore({
      walletId,
      skipBackupWalletRemove,
      isRemoveToMocked,
      relatedWalletIds,
    });
  }

  /**
   * This method intentionally has no @backgroundMethod decorator. Only a BG
   * coordinator holding the in-memory capability can cross this boundary.
   */
  async removeKeylessWalletWithCapability({
    capability,
    expectedIdentity,
    operationId,
    lifecycleRevision,
  }: {
    capability: IKeylessWalletRemovalCapability;
    expectedIdentity: IKeylessWalletRemovalIdentity;
    operationId: string;
    lifecycleRevision: number;
  }): Promise<void> {
    const wallet = await this.getWalletSafe({
      walletId: expectedIdentity.walletId,
    });
    assertKeylessWalletRemovalAuthorized({
      capability,
      expectedIdentity,
      wallet,
      operationId,
      lifecycleRevision,
    });

    // Remove the parent first. The identity journal can detect this durable
    // boundary after a crash and resume child cleanup without another
    // password; deleting children first could lose them while the surviving
    // parent made recovery incorrectly conclude that no removal had started.
    await localDb.removeWallet({
      walletId: expectedIdentity.walletId,
    });
    await this.removeChildBotWalletsForKeylessParent({
      parentKeylessWalletId: expectedIdentity.walletId,
    });
  }

  async removeMalformedKeylessWalletWithCapability({
    capability,
    expectedFingerprint,
    operationId,
    lifecycleRevision,
  }: {
    capability: IMalformedKeylessWalletRemovalCapability;
    expectedFingerprint: IMalformedKeylessWalletFingerprint;
    operationId: string;
    lifecycleRevision: number;
  }): Promise<void> {
    const wallet = await this.getWalletSafe({
      walletId: expectedFingerprint.walletId,
    });
    assertMalformedKeylessWalletRemovalAuthorized({
      capability,
      expectedFingerprint,
      wallet,
      operationId,
      lifecycleRevision,
    });

    await localDb.removeWallet({ walletId: expectedFingerprint.walletId });
    await this.removeChildBotWalletsForKeylessParent({
      parentKeylessWalletId: expectedFingerprint.walletId,
    });
  }

  /**
   * Internal idempotent recovery primitive. It intentionally has no
   * @backgroundMethod decorator; only the BG identity coordinator calls it
   * after the parent row is durably absent.
   */
  async cleanupChildBotWalletsForRemovedKeylessParent({
    walletId,
  }: {
    walletId: string;
  }): Promise<void> {
    await this.removeChildBotWalletsForKeylessParent({
      parentKeylessWalletId: walletId,
    });
  }

  /**
   * Best-effort post-delete phase for a Keyless wallet. Identity-critical
   * credential and session cleanup is owned by ServiceIdentityExit instead.
   */
  async finalizeRemovedKeylessWalletSideEffects({
    walletId,
  }: {
    walletId: string;
  }): Promise<void> {
    await this.runKeylessWalletRemovalSideEffect(async () => {
      const { wallets } = await localDb.getAllWallets();
      await this.backgroundApi.serviceKeylessCloudSync.syncPersistedCurrentCloudSyncKeylessWalletIdWithWallets(
        wallets,
      );
    });
    await this.runKeylessWalletRemovalSideEffect(async () => {
      await this.backgroundApi.servicePrimeCloudSync.clearCachedSyncCredential();
    });
    await this.runKeylessWalletRemovalSideEffect(async () => {
      if (platformEnv.isNative) {
        await timerUtils.wait(1500);
      }
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    });
    await this.runKeylessWalletRemovalSideEffect(async () => {
      await this.backgroundApi.serviceDApp.removeDappConnectionAfterWalletRemove(
        { walletId },
      );
    });
    await this.runKeylessWalletRemovalSideEffect(async () => {
      await this.cleanupOrphanedHyperLiquidAgentCredentials({ walletId });
    });
    await this.runKeylessWalletRemovalSideEffect(async () => {
      await this.backgroundApi.serviceNotification.updateClientBasicAppInfoDebounced();
    });
    await this.runKeylessWalletRemovalSideEffect(async () => {
      await this.backgroundApi.serviceDBBackup.removeBackupHDWallet({
        walletId,
      });
    });
  }

  private async runKeylessWalletRemovalSideEffect(
    task: () => Promise<void>,
  ): Promise<void> {
    try {
      await task();
    } catch (error) {
      errorUtils.autoPrintErrorIgnore(error);
    }
  }

  private async removeWalletCore({
    walletId,
    skipBackupWalletRemove,
    isRemoveToMocked,
    relatedWalletIds,
  }: IDBRemoveWalletParams & { relatedWalletIds?: string[] }): Promise<void> {
    const isBotWallet = accountUtils.isBotWallet({ walletId });
    // OK-53558: capture bot wallet metadata before localDb.removeWallet so we
    // can push a deletion tombstone with the original payload after removal.
    const botWalletMetadata = isBotWallet
      ? await simpleDb.botWallet.getMetadata(walletId)
      : undefined;

    const walletIds = [walletId, ...(relatedWalletIds ?? [])];
    const result = relatedWalletIds?.length
      ? await localDb.removeWallets({ walletIds, isRemoveToMocked })
      : await localDb.removeWallet({ walletId, isRemoveToMocked });
    if (isBotWallet) {
      await this.cleanupRemovedBotWalletCloudSyncState({
        walletId,
        metadata: botWalletMetadata,
      });
    }

    // WARNING:
    // Use setTimeout to change React Native's render scheduling to avoid exceptions penetrating the scheduler and causing crashes.
    // If using React 19, it should not crash in React Native. Need to wait for RN upgrade to 0.79 to remove this code.
    if (platformEnv.isNative) {
      await timerUtils.wait(1500);
    }
    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    for (const id of walletIds) {
      try {
        await this.backgroundApi.serviceDApp.removeDappConnectionAfterWalletRemove(
          {
            walletId: id,
          },
        );
      } catch (error) {
        // Wallet deletion has committed; continue the remaining cleanup.
        console.error(
          'Failed to cleanup DApp connections after wallet removal:',
          error,
        );
      }

      // Cleanup orphaned HyperLiquid agent credentials
      void this.cleanupOrphanedHyperLiquidAgentCredentials({
        walletId: id,
      });

      if (!skipBackupWalletRemove) {
        void this.backgroundApi.serviceDBBackup.removeBackupHDWallet({
          walletId: id,
        });
      }
    }
    return result;
  }

  /** Onboarding orphan cleanup. HW + ledger + 0 accounts; no password prompt. */
  @backgroundMethod()
  async removeFailedOnboardingHwWallet({ walletId }: { walletId: string }) {
    if (!walletId) {
      throw new OneKeyLocalError('walletId is required');
    }
    if (!accountUtils.isHwWallet({ walletId })) {
      throw new OneKeyLocalError(
        'removeFailedOnboardingHwWallet: only HW wallet allowed',
      );
    }

    const wallet = await this.getWalletSafe({ walletId });
    if (!wallet) {
      // Already removed; keep cleanup idempotent.
      return;
    }

    const vendor = wallet.associatedDeviceInfo?.vendor;
    if (vendor !== EHardwareVendor.ledger) {
      throw new OneKeyLocalError(
        `removeFailedOnboardingHwWallet: vendor must be ledger (got ${
          vendor ?? 'undefined'
        })`,
      );
    }

    // Re-check every indexed account before treating it as an orphan.
    const { accounts: indexedAccounts } = await this.getIndexedAccountsOfWallet(
      {
        walletId,
      },
    );
    for (const indexed of indexedAccounts) {
      const { accounts } = await this.getAccountsInSameIndexedAccountId({
        indexedAccountId: indexed.id,
      });
      if (accounts.length > 0) {
        throw new OneKeyLocalError(
          `removeFailedOnboardingHwWallet: wallet ${walletId} has accounts; not an orphan`,
        );
      }
    }

    // removeWallet does not emit the app-level wallet refresh event.
    await localDb.removeWallet({ walletId });
    if (platformEnv.isNative) {
      setTimeout(
        () => appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined),
        1500,
      );
    } else {
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    }
  }

  async buildAccountXpubOrAddress({
    getAccountXpubFn,
    getAccountAddressFn,
    addressToLowerCase = true,
  }: {
    getAccountXpubFn: () => Promise<string | undefined>;
    getAccountAddressFn: () => Promise<string | undefined>;
    addressToLowerCase?: boolean;
  }): Promise<string | null> {
    let accountXpubOrAddress: string | undefined;

    let accountXpub: string | undefined;
    try {
      accountXpub = await getAccountXpubFn();
    } catch (error) {
      console.error(error);
    }
    if (accountXpub) {
      accountXpubOrAddress = accountXpub;
    } else {
      let accountAddress: string | undefined;
      try {
        accountAddress = await getAccountAddressFn();
      } catch (error) {
        console.error(error);
      }
      if (accountAddress) {
        accountXpubOrAddress = accountAddress;
        if (addressToLowerCase) {
          accountXpubOrAddress = accountXpubOrAddress?.toLowerCase();
        }
      }
    }

    return accountXpubOrAddress || null;
  }

  getAccountXpubOrAddressWithMemo = memoizee(
    async ({
      accountId,
      networkId,
      addressToLowerCase = true,
    }: {
      accountId: string | undefined;
      networkId: string | undefined;
      addressToLowerCase?: boolean;
    }): Promise<string | null> => {
      // console.log('getAccountXpubOrAddressWithMemo', accountId, networkId);
      if (!networkId || !accountId) {
        return null;
      }

      return this.buildAccountXpubOrAddress({
        addressToLowerCase,
        getAccountXpubFn: () =>
          this.getAccountXpub({
            networkId,
            accountId,
          }),
        getAccountAddressFn: () =>
          this.getAccountAddressForApi({
            networkId,
            accountId,
          }),
      });
    },
    {
      max: 100,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 5 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async getAccountXpubOrAddress({
    accountId,
    networkId,
    addressToLowerCase = true,
  }: {
    accountId: string | undefined;
    networkId: string | undefined;
    addressToLowerCase?: boolean;
  }): Promise<string | null> {
    // Because all EVM networks use the same address, so the networkId is unified to eth to better utilize the cache
    if (networkUtils.isEvmNetwork({ networkId })) {
      // eslint-disable-next-line no-param-reassign
      networkId = getNetworkIdsMap().eth;
    }

    return this.getAccountXpubOrAddressWithMemo({
      accountId,
      networkId,
      addressToLowerCase,
    });
  }

  @backgroundMethod()
  async getAccountXpub({
    accountId,
    networkId,
    dbAccount,
  }: {
    accountId: string;
    networkId: string;
    dbAccount?: IDBAccount;
  }) {
    if (networkUtils.isAllNetwork({ networkId })) {
      return '';
    }

    const vault = await vaultFactory.getVault({
      accountId,
      networkId,
    });

    const xpub = await vault.getAccountXpub({ dbAccount });

    return xpub;
  }

  // Get Address for each chain when request the API
  @backgroundMethod()
  async getAccountAddressForApi({
    dbAccount,
    accountId,
    networkId,
  }: {
    dbAccount?: IDBAccount;
    accountId: string;
    networkId: string;
  }) {
    const info = await this.getAccountAddressInfoForApi({
      dbAccount,
      accountId,
      networkId,
    });
    return info.address;
  }

  // Batched variant: callers like useStakingPendingTxsByInfo iterate
  // `accountMetaByNetwork` to resolve xpub + accountAddress for every
  // (accountId, networkId) pair. The legacy pattern paid 2N BgTransport
  // round-trips per dependency change (one per metric per network); this
  // batch method collapses it to 1 bridge call regardless of pair count.
  // Failures are isolated per pair so one bad network does not poison the
  // whole batch — missing keys in the result indicate the pair couldn't be
  // resolved (same semantics as the prior per-call `.catch(() => undefined)`).
  @backgroundMethod()
  async getAccountMetaForNetworksBatch({
    pairs,
  }: {
    pairs: Array<{ accountId: string; networkId: string }>;
  }): Promise<
    Record<string, { xpub: string | undefined; accountAddress: string }>
  > {
    const result: Record<
      string,
      { xpub: string | undefined; accountAddress: string }
    > = {};
    await Promise.all(
      pairs.map(async ({ accountId, networkId }) => {
        try {
          const xpubPromise = this.getAccountXpub({ accountId, networkId });
          const addressInfoPromise = this.getAccountAddressInfoForApi({
            accountId,
            networkId,
          });
          const [xpub, info] = await Promise.all([
            xpubPromise,
            addressInfoPromise,
          ]);
          result[networkId] = { xpub, accountAddress: info.address };
        } catch {
          // Pair fails silently; caller checks for presence in the map.
        }
      }),
    );
    return result;
  }

  @backgroundMethod()
  async getAccountAddressInfoForApi({
    dbAccount,
    accountId,
    networkId,
  }: {
    dbAccount?: IDBAccount;
    accountId: string;
    networkId: string;
  }): Promise<{ address: string; account: INetworkAccount }> {
    const account: INetworkAccount = await this.getAccount({
      accountId,
      networkId,
      dbAccount,
    });

    if (networkUtils.isAllNetwork({ networkId })) {
      return { address: ALL_NETWORK_ACCOUNT_MOCK_ADDRESS, account };
    }

    if (networkUtils.isLightningNetworkByNetworkId(networkId)) {
      return { address: account.addressDetail.normalizedAddress, account };
    }
    return { address: account.address, account };
  }

  private manualMnemonicRecovery:
    | {
        id: string;
        walletId: string;
        credential: string;
        environment: IRuntimeEnvironment;
        expiresAt: number;
        busy: boolean;
        cleanup: () => void;
      }
    | undefined;

  private async assertManualMnemonicWallet(walletId: string) {
    const environment = await travelModeManager.getRuntimeEnvironment();
    if (environment.commands.isBlocked) {
      throw new OneKeyLocalError(
        'Manual mnemonic recovery is unavailable in this runtime',
      );
    }
    const wallet = await localDb.getWallet({ walletId, withoutRefill: true });
    if (
      !accountUtils.isHdWallet({ walletId }) ||
      accountUtils.isBotWallet({ walletId }) ||
      wallet.type !== WALLET_TYPE_HD ||
      wallet.isKeyless
    ) {
      throw new OneKeyLocalError(
        'This wallet does not support manual mnemonic recovery',
      );
    }
    return environment;
  }

  private async hasManualMnemonicRecoveryFault() {
    const probe = async () => {
      try {
        await appStorage.getItem('$$manualMnemonicRecoveryProbe');
      } catch (error) {
        if (getNativeStorageMigrationRecoveryTarget(error) !== 'appStorage')
          throw error;
        return true;
      }
      if (platformEnv.isNativeBackgroundThread) {
        // Owner state is set only after the persisted emergency fence is
        // verified. A caller cannot assert this recovery evidence.
        const { isNativeAppStorageEmergencyModeActive } =
          await import('@onekeyhq/shared/src/storage/nativeStorageExecutor');
        if (isNativeAppStorageEmergencyModeActive()) return true;
      }
      try {
        // Fixed full snapshot, read directly in bg. Caller-selected atoms and
        // main-runtime reports must never establish recovery admission.
        await this.backgroundApi.getAtomStates();
      } catch (error) {
        const code = (error as { code?: unknown } | undefined)?.code;
        if (
          !(error instanceof Error) ||
          code === -32_602 ||
          code === 'ERR_CANCELED' ||
          code === 'ETIMEDOUT' ||
          code === 'ECONNABORTED' ||
          /time[\s-]*out|timed[\s-]*out|abort|cancel|invalid\s*(?:params?|parameters?|arguments?)|atomName not found/i.test(
            `${error.name} ${error.message}`,
          )
        ) {
          throw error;
        }
        return true;
      }
      return false;
    };
    let probeTimer: ReturnType<typeof setTimeout> | undefined;
    return new Promise<boolean>((resolve, reject) => {
      probeTimer = setTimeout(
        () =>
          reject(
            new OneKeyLocalError('Manual mnemonic recovery probe timed out'),
          ),
        10_000,
      );
      void probe().then(resolve, reject);
    }).finally(() => clearTimeout(probeTimer));
  }

  @backgroundMethod()
  async getManualMnemonicRecoveryInfo({ walletId }: { walletId: string }) {
    if (!platformEnv.isNative) return undefined;
    if (typeof walletId !== 'string' || !walletId) {
      throw new OneKeyLocalError('Invalid manual mnemonic recovery wallet');
    }
    const probeEnvironment = await travelModeManager.getRuntimeEnvironment();
    if (probeEnvironment.commands.isBlocked) {
      throw new OneKeyLocalError(
        'Manual mnemonic recovery is unavailable in this runtime',
      );
    }
    const hasBackgroundFault = await this.hasManualMnemonicRecoveryFault();
    if (!hasBackgroundFault) return undefined;
    const environment = await this.assertManualMnemonicWallet(walletId);
    if (environment !== probeEnvironment || environment.commands.isBlocked) {
      throw new OneKeyLocalError(
        'Runtime changed during manual mnemonic recovery',
      );
    }
    if (!(await localDb.isPasswordSet()))
      throw new OneKeyLocalError(
        'A wallet password is required for manual recovery',
      );
    const credential = await localDb.getCredentialRaw(walletId);
    if (credential.id !== walletId || !credential.credential)
      throw new OneKeyLocalError('Wallet credential is unavailable');
    this.manualMnemonicRecovery?.cleanup();
    const id = stringUtils.generateUUID();
    const expiresAt = Date.now() + 5 * 60_000;
    const timer = setTimeout(() => {
      if (this.manualMnemonicRecovery?.id === id)
        this.manualMnemonicRecovery.cleanup();
    }, 5 * 60_000);
    const unsubscribeRecoveryInvalidation =
      subscribeNativeStorageRecoveryInvalidation(() => {
        if (this.manualMnemonicRecovery?.id === id)
          this.manualMnemonicRecovery.cleanup();
      });
    const cancel = () => {
      if (this.manualMnemonicRecovery?.id === id)
        this.manualMnemonicRecovery = undefined;
      appEventBus.off(EAppEventBusNames.LockApp, cancel);
      unsubscribeRecoveryInvalidation();
      clearTimeout(timer);
    };
    appEventBus.on(EAppEventBusNames.LockApp, cancel);
    this.manualMnemonicRecovery = {
      id,
      walletId,
      credential: credential.credential,
      environment,
      expiresAt,
      busy: false,
      cleanup: cancel,
    };
    return { sessionId: id, expiresAt };
  }

  @backgroundMethod()
  async cancelManualMnemonicRecovery({ sessionId }: { sessionId: string }) {
    if (this.manualMnemonicRecovery?.id === sessionId)
      this.manualMnemonicRecovery.cleanup();
  }

  @backgroundMethod()
  async getManualRecoveryMnemonic({
    sessionId,
    password,
  }: {
    sessionId: string;
    password: string;
  }) {
    const session = this.manualMnemonicRecovery;
    const assertSession = async () => {
      if (
        !session ||
        session.id !== sessionId ||
        this.manualMnemonicRecovery !== session ||
        Date.now() >= session.expiresAt
      ) {
        throw new OneKeyLocalError(
          'Manual mnemonic recovery request expired or was cancelled',
        );
      }
      const environment = await this.assertManualMnemonicWallet(
        session.walletId,
      );
      if (
        environment !== session.environment ||
        environment.commands.isBlocked
      ) {
        throw new OneKeyLocalError(
          'Runtime changed during manual mnemonic recovery',
        );
      }
      const credential = await localDb.getCredentialRaw(session.walletId);
      if (
        credential.id !== session.walletId ||
        credential.credential !== session.credential
      ) {
        throw new OneKeyLocalError(
          'Wallet credential changed during manual mnemonic recovery',
        );
      }
      try {
        if (!(await this.hasManualMnemonicRecoveryFault())) {
          throw new OneKeyLocalError(
            'Manual mnemonic recovery is no longer available',
          );
        }
      } catch (error) {
        // Revoke admission when bg is healthy or its fault cannot be verified.
        session.cleanup();
        throw error;
      }
      if (
        this.manualMnemonicRecovery !== session ||
        Date.now() >= session.expiresAt ||
        environment.commands.isBlocked
      ) {
        throw new OneKeyLocalError(
          'Manual mnemonic recovery request expired or was cancelled',
        );
      }
    };
    await assertSession();
    if (!session || session.busy)
      throw new OneKeyLocalError(
        'Manual mnemonic recovery is already in progress',
      );
    session.busy = true;
    try {
      await this.backgroundApi.servicePassword.verifyPasswordForManualMnemonicRecovery(
        password,
      );
      await assertSession();
      const credential = await localDb.getCredentialInner({
        credentialId: session.walletId,
      });
      const mnemonicRaw = await mnemonicFromEntropy(
        credential.credential,
        password,
        getPbkdf2KdfParamsForNonDbTxNoCache(),
      );
      const mnemonic =
        await this.backgroundApi.servicePassword.encodeSensitiveText({
          text: mnemonicRaw,
        });
      await assertSession();
      session.cleanup();
      return { mnemonic };
    } finally {
      session.busy = false;
    }
  }

  @backgroundMethod()
  async getHDAccountMnemonic({
    walletId,
    reason,
  }: {
    walletId: string;
    reason?: EReasonForNeedPassword;
  }) {
    if (!accountUtils.isHdWallet({ walletId })) {
      throw new OneKeyLocalError(
        'getHDAccountMnemonic ERROR: Not a HD account',
      );
    }
    // Block mnemonic export for deactivated Bot wallets
    if (accountUtils.isBotWallet({ walletId })) {
      const meta = await simpleDb.botWallet.getMetadata(walletId);
      if (meta?.status === BOT_WALLET_STATUS_DEACTIVATED) {
        throw new OneKeyLocalError(
          'Cannot export mnemonic: Bot wallet is deactivated',
        );
      }
    }
    const { password } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByWallet({
        walletId,
        reason,
        hardwareCallContext: EHardwareCallContext.BACKGROUND_TASK,
      });
    const credential = await localDb.getCredentialInner({
      credentialId: walletId,
    });
    const mnemonicRaw = await mnemonicFromEntropy(
      credential.credential,
      password,
      getPbkdf2KdfParamsForNonDbTxNoCache(),
    );
    const mnemonic =
      await this.backgroundApi.servicePassword.encodeSensitiveText({
        text: mnemonicRaw,
      });
    return { mnemonic };
  }

  @backgroundMethod()
  async getTonImportedAccountMnemonic({ accountId }: { accountId: string }) {
    if (!accountUtils.isImportedAccount({ accountId })) {
      throw new OneKeyLocalError(
        'getTonImportedAccountMnemonic ERROR: Not a Ton Imported account',
      );
    }
    const { password } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId,
        reason: EReasonForNeedPassword.Security,
      });
    const credential = await localDb.getCredentialInner({
      credentialId: accountUtils.buildTonMnemonicCredentialId({
        accountId,
      }),
    });
    const mnemonicRaw = await tonMnemonicFromEntropy(
      credential.credential,
      password,
      getPbkdf2KdfParamsForNonDbTxNoCache(),
    );
    const mnemonic =
      await this.backgroundApi.servicePassword.encodeSensitiveText({
        text: mnemonicRaw,
      });
    return { mnemonic };
  }

  @backgroundMethod()
  async hasTonImportedAccountMnemonic({ accountId }: { accountId: string }) {
    try {
      const credential = await localDb.getCredentialRaw(
        accountUtils.buildTonMnemonicCredentialId({
          accountId,
        }),
      );
      return !!credential;
    } catch {
      return false;
    }
  }

  @backgroundMethod()
  async canAutoCreateAddressInSilentMode({
    walletId,
    networkId,
    deriveType,
  }: {
    walletId: string;
    networkId: string;
    deriveType: IAccountDeriveTypes;
  }) {
    if (
      // !networkUtils.isAllNetwork({ networkId }) && // all network cost too much time
      accountUtils.isHdWallet({ walletId })
    ) {
      const pwd = await this.backgroundApi.servicePassword.getCachedPassword();
      if (pwd) {
        const map =
          await this.backgroundApi.serviceNetwork.getDeriveInfoMapOfNetwork({
            networkId,
          });
        const deriveInfo = map?.[deriveType as 'default'];
        if (deriveInfo) {
          return true;
        }
      }
    }
    return false;
  }

  @backgroundMethod()
  @toastIfError()
  async verifyHWAccountAddresses(params: {
    walletId: string;
    networkId: string;
    indexes?: Array<number>;
    indexedAccountId: string | undefined;
    deriveType: IAccountDeriveTypes;
    confirmOnDevice?: EConfirmOnDeviceType;
    customReceiveAddressPath?: string;
    expectedAddress?: string;
    localWalletAddressForm?: 'public' | 'private';
  }): Promise<string[]> {
    const { prepareParams, deviceParams, networkId, walletId } =
      await this.getPrepareHDOrHWAccountsParams(params);

    prepareParams.isVerifyAddressAction = true;
    if (params.localWalletAddressForm && 'deviceParams' in prepareParams) {
      prepareParams.chainExtraParams = {
        ...prepareParams.chainExtraParams,
        localWalletAddressForm: params.localWalletAddressForm,
        receiveAddressPath: params.customReceiveAddressPath,
        expectedAddress: params.expectedAddress,
      };
    }

    const vault = await vaultFactory.getWalletOnlyVault({
      networkId,
      walletId,
    });

    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
    const deviceVendor =
      deviceParams?.dbDevice?.vendor ?? EHardwareVendor.onekey;
    const { addressVerification } = getVendorProfile(deviceVendor);

    return this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
      async (oneKeyOperationLease) => {
        const addresses = await vault.keyring.batchGetAddresses(prepareParams);
        if (!isEmpty(addresses)) {
          return addresses.map((address) => address.address);
        }

        // const accounts = await vault.keyring.prepareAccounts(prepareParams);
        const { accountsForCreate } =
          await this.backgroundApi.serviceBatchCreateAccount.previewBatchBuildAccounts(
            {
              walletId,
              networkId,
              deriveType: params.deriveType,
              indexes: prepareParams.indexes,
              showOnOneKey: true,
              isVerifyAddressAction: prepareParams.isVerifyAddressAction,
              oneKeyOperationLease,
            },
          );
        const results: string[] = [];
        for (let i = 0; i < accountsForCreate.length; i += 1) {
          const account = accountsForCreate[i];
          if (vaultSettings.accountType === EDBAccountType.VARIANT) {
            const address = (account as IDBVariantAccount).addresses[networkId];
            if (address) {
              results.push(address);
            } else {
              const addressInfo = await vault.buildAccountAddressDetail({
                networkId,
                account,
                networkInfo: await vault.getNetworkInfo(),
              });
              results.push(addressInfo.displayAddress);
            }
          } else {
            results.push(account.address);
          }
        }

        return results;
      },
      {
        deviceParams,
        hideCheckingDeviceLoading:
          addressVerification.confirmationEvent !== 'buttonRequest',
        skipDeviceCancelAtFirst: true,
        debugMethodName: 'verifyHWAccountAddresses.prepareAccounts',
        stageConfirmContent: params.expectedAddress
          ? {
              details: [
                {
                  label: appLocale.intl.formatMessage({
                    id: ETranslations.global_address,
                  }),
                  value: params.expectedAddress,
                  highlightEnds: true,
                },
              ],
            }
          : // Blank registration, not undefined: within a grace-window burst
            // an undefined would leave the previous call's card standing.
            {},
      },
    );
  }

  @backgroundMethod()
  async insertWalletOrder({
    targetWalletId,
    startWalletId,
    endWalletId,
    parentWalletId,
    emitEvent,
  }: {
    targetWalletId: string;
    startWalletId: string | undefined;
    endWalletId: string | undefined;
    // Only for a hidden wallet that is listed under its hardware wallet.
    parentWalletId?: string;
    emitEvent?: boolean;
  }) {
    if (parentWalletId) {
      await localDb.updateHiddenWalletOrder({
        parentWalletId,
        walletId: targetWalletId,
        startWalletId,
      });
      if (emitEvent) {
        appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
      }
      return;
    }

    const checkIsNotHiddenWallet = (wallet: IDBWallet | undefined) => {
      if (wallet && accountUtils.isHwHiddenWallet({ wallet })) {
        throw new OneKeyLocalError(
          'insertWalletOrder ERROR: Not supported for HW hidden wallet',
        );
      }
    };

    const targetWallet = await localDb.getWalletSafe({
      walletId: targetWalletId,
    });
    checkIsNotHiddenWallet(targetWallet);

    const startWallet = await localDb.getWalletSafe({
      walletId: startWalletId || '',
    });
    checkIsNotHiddenWallet(startWallet);

    const endWallet = await localDb.getWalletSafe({
      walletId: endWalletId || '',
    });
    checkIsNotHiddenWallet(endWallet);

    const startOrder = startWallet?.walletOrder ?? 0;
    const endOrder = endWallet?.walletOrder ?? startOrder + 1;
    await localDb.updateWalletOrder({
      walletId: targetWalletId,
      walletOrder: (startOrder + endOrder) / 2,
    });

    if (emitEvent) {
      // force UI re-render, may cause performance issue
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    }
  }

  @backgroundMethod()
  async insertIndexedAccountOrder({
    targetIndexedAccountId,
    startIndexedAccountId,
    endIndexedAccountId,
    emitEvent,
  }: {
    targetIndexedAccountId: string;
    startIndexedAccountId: string | undefined;
    endIndexedAccountId: string | undefined;
    emitEvent?: boolean;
  }) {
    // const targetIndexedAccount = await localDb.getIndexedAccountSafe({
    //   id: targetIndexedAccountId,
    // });

    const startIndexedAccount = await localDb.getIndexedAccountSafe({
      id: startIndexedAccountId || '',
    });

    const endIndexedAccount = await localDb.getIndexedAccountSafe({
      id: endIndexedAccountId || '',
    });

    const startOrder = startIndexedAccount?.order ?? 0;
    const endOrder = endIndexedAccount?.order ?? startOrder + 1;

    await localDb.updateIndexedAccountOrder({
      indexedAccountId: targetIndexedAccountId,
      order: (startOrder + endOrder) / 2,
    });

    if (emitEvent) {
      // force UI re-render, may cause performance issue
      appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    }
  }

  @backgroundMethod()
  async insertAccountOrder({
    targetAccountId,
    startAccountId,
    endAccountId,
    emitEvent,
  }: {
    targetAccountId: string;
    startAccountId: string | undefined;
    endAccountId: string | undefined;
    emitEvent?: boolean;
  }) {
    // const targetAccount = await localDb.getAccountSafe({
    //   accountId: targetAccountId,
    // });

    const startAccount = await localDb.getAccountSafe({
      accountId: startAccountId || '',
    });

    const endAccount = await localDb.getAccountSafe({
      accountId: endAccountId || '',
    });

    const startOrder = startAccount?.accountOrder ?? 0;
    const endOrder = endAccount?.accountOrder ?? startOrder + 1;

    await localDb.updateAccountOrder({
      accountId: targetAccountId,
      order: (startOrder + endOrder) / 2,
    });

    if (emitEvent) {
      // force UI re-render, may cause performance issue
      appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
    }
  }

  @backgroundMethod()
  async getNetworkAccountsInSameIndexedAccountId({
    indexedAccountId,
    networkIds,
  }: {
    indexedAccountId: string;
    networkIds: string[];
  }): Promise<
    {
      network: IServerNetwork;
      accountDeriveType: IAccountDeriveTypes;
      account?: INetworkAccount;
    }[]
  > {
    const perf = perfUtils.createPerf({
      name: EPerformanceTimerLogNames.serviceAccount__getNetworkAccountsInSameIndexedAccountId,
    });

    perf.markStart('getAccountsInSameIndexedAccountId');
    const { serviceNetwork } = this.backgroundApi;
    const { accounts: dbAccounts } =
      await this.getAccountsInSameIndexedAccountId({
        indexedAccountId,
      });
    perf.markEnd('getAccountsInSameIndexedAccountId');

    perf.markStart('processAllNetworksAccounts');
    const result = await Promise.all(
      networkIds.map(async (networkId) => {
        const perfEachAccount = perfUtils.createPerf({
          name: EPerformanceTimerLogNames.serviceAccount__getNetworkAccountsInSameIndexedAccountId_EachAccount,
        });

        perfEachAccount.markStart('getCompatibleAccount');
        const dbAccount = dbAccounts.find((account) =>
          accountUtils.isAccountCompatibleWithNetwork({
            account,
            networkId,
          }),
        );
        perfEachAccount.markEnd('getCompatibleAccount');

        let account: INetworkAccount | undefined;

        perfEachAccount.markStart('getNetwork');
        const network = await serviceNetwork.getNetwork({ networkId });
        perfEachAccount.markEnd('getNetwork');

        perfEachAccount.markStart('getGlobalDeriveTypeOfNetwork');
        const accountDeriveType =
          await serviceNetwork.getGlobalDeriveTypeOfNetwork({ networkId });
        perfEachAccount.markEnd('getGlobalDeriveTypeOfNetwork');

        if (dbAccount) {
          perfEachAccount.markStart('getNetworkAccount');
          try {
            account = await this.getNetworkAccount({
              dbAccount,
              accountId: undefined,
              networkId,
              deriveType: accountDeriveType,
              indexedAccountId: dbAccount.indexedAccountId,
            });
          } catch {
            console.log('failed to get Network account');
          }
          perfEachAccount.markEnd('getNetworkAccount');
        }

        perfEachAccount.done();
        return { network, accountDeriveType, account };
      }),
    );
    perf.markEnd('processAllNetworksAccounts');

    perf.done();

    return result;
  }

  @backgroundMethod()
  async getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes({
    allDbAccounts,
    skipDbQueryIfNotFoundFromAllDbAccounts,
    networkId,
    indexedAccountId,
    excludeEmptyAccount,
  }: {
    allDbAccounts?: IDBAccount[];
    skipDbQueryIfNotFoundFromAllDbAccounts?: boolean;
    networkId: string;
    indexedAccountId: string;
    excludeEmptyAccount?: boolean;
  }) {
    const { serviceNetwork } = this.backgroundApi;
    const network = await serviceNetwork.getNetworkSafe({ networkId });
    if (!network) {
      throw new OneKeyLocalError('Network not found');
    }
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const vaultSettings = await vault.getVaultSettings();
    const accountDeriveTypes = Object.entries(
      vaultSettings.accountDeriveInfo,
    ).map(([deriveType, deriveInfo]) => ({
      deriveType: deriveType as IAccountDeriveTypes,
      deriveInfo,
    }));
    let networkAccounts = await Promise.all(
      accountDeriveTypes.map(async (item) => {
        let resp: { accounts: INetworkAccount[] } | undefined;
        try {
          resp = await this.getAccountsByIndexedAccounts({
            allDbAccounts,
            skipDbQueryIfNotFoundFromAllDbAccounts,
            indexedAccountIds: [indexedAccountId],
            networkId,
            deriveType: item.deriveType,
          });
        } catch (_e) {
          // fail to get account
        }
        return {
          deriveType: item.deriveType,
          deriveInfo: item.deriveInfo,
          account: resp?.accounts[0],
        };
      }),
    );

    if (excludeEmptyAccount) {
      networkAccounts = networkAccounts.filter((item) => item.account);
    }

    return { networkAccounts, network };
  }

  // Batch-fetch every wallet's accounts for a single network in ONE
  // background call, replacing N per-indexedAccount IPC round-trips.
  @backgroundMethod()
  async getWalletAccountGroupsForNetwork({
    networkId,
    keylessWalletsOnly,
  }: {
    networkId: string;
    keylessWalletsOnly?: boolean;
  }): Promise<{
    groups: Array<{
      walletId: string;
      walletName: string;
      isHardwareWallet: boolean;
      accounts: Array<{
        account: INetworkAccount;
        indexedAccount?: IDBIndexedAccount;
        deriveInfo?: IAccountDeriveInfo;
        deriveType?: string;
      }>;
      wallet: IDBWallet;
    }>;
    mergeDeriveAssetsEnabled: boolean;
  }> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const vaultSettings = await vault.getVaultSettings();
    const mergeDeriveAssetsEnabled = !!vaultSettings.mergeDeriveAssetsEnabled;

    const { wallets } = await this.getWallets({
      ignoreEmptySingletonWalletAccounts: true,
      ignoreNonBackedUpWallets: true,
      nestedHiddenWallets: true,
      includingAccounts: true,
    });

    const [{ accounts: allDbAccounts }, { indexedAccounts }] =
      await Promise.all([
        localDb.getAllAccounts(),
        localDb.getAllIndexedAccounts(),
      ]);
    // Patch account names from indexedAccount (same as refillAccountInfo)
    // so pre-fetched accounts show the user's custom name, not the
    // vault-generated default like "APT #1".
    const indexedAccountMap = new Map(indexedAccounts.map((ia) => [ia.id, ia]));
    for (const acc of allDbAccounts) {
      if (acc.indexedAccountId) {
        const ia = indexedAccountMap.get(acc.indexedAccountId);
        if (ia) {
          acc.name = ia.name;
        }
      }
    }

    const resolveWallet = async (
      wallet: IDBWallet,
      walletName: string,
    ): Promise<{
      walletId: string;
      walletName: string;
      isHardwareWallet: boolean;
      accounts: Array<{
        account: INetworkAccount;
        indexedAccount?: IDBIndexedAccount;
        deriveInfo?: IAccountDeriveInfo;
        deriveType?: string;
      }>;
      wallet: IDBWallet;
    } | null> => {
      const shouldSkip =
        accountUtils.isWatchingWallet({ walletId: wallet.id }) ||
        accountUtils.isExternalWallet({ walletId: wallet.id }) ||
        accountUtils.isWalletDeprecatedOrMocked(wallet) ||
        (keylessWalletsOnly &&
          !accountUtils.isKeylessWallet({ walletId: wallet.id }));
      if (shouldSkip) return null;

      const { dbIndexedAccounts, dbAccounts } = wallet;
      let accounts: Array<{
        account: INetworkAccount;
        indexedAccount?: IDBIndexedAccount;
        deriveInfo?: IAccountDeriveInfo;
        deriveType?: string;
      }> = [];

      if (dbIndexedAccounts?.length) {
        const perIndexed = await Promise.all(
          dbIndexedAccounts.map(async (indexedAccount) => {
            try {
              const resp =
                await this.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
                  {
                    allDbAccounts,
                    skipDbQueryIfNotFoundFromAllDbAccounts: true,
                    networkId,
                    indexedAccountId: indexedAccount.id,
                    excludeEmptyAccount: true,
                  },
                );
              return resp.networkAccounts;
            } catch {
              return [];
            }
          }),
        );
        accounts = perIndexed
          .flat()
          .filter((a) => a.account)
          .map((a) => {
            const acc = a.account as INetworkAccount;
            return {
              account: acc,
              indexedAccount: acc.indexedAccountId
                ? indexedAccountMap.get(acc.indexedAccountId)
                : undefined,
              deriveInfo: a.deriveInfo,
              deriveType: a.deriveType,
            };
          });
      } else if (dbAccounts?.length) {
        const networkImpl = networkUtils.getNetworkImpl({ networkId });
        accounts = dbAccounts
          .filter((acc) => acc.impl === networkImpl)
          .map((acc) => ({
            account: acc as unknown as INetworkAccount,
          }));
      }

      if (accounts.length === 0) return null;
      return {
        walletId: wallet.id,
        walletName,
        isHardwareWallet: accountUtils.isHwWallet({ walletId: wallet.id }),
        accounts,
        wallet,
      };
    };

    const tasks: Array<Promise<Awaited<ReturnType<typeof resolveWallet>>>> = [];
    for (const wallet of wallets) {
      tasks.push(resolveWallet(wallet, wallet.name));
      for (const hidden of wallet.hiddenWallets ?? []) {
        if (accountUtils.isWalletDeprecatedOrMocked(hidden)) {
          // eslint-disable-next-line no-continue
          continue;
        }
        tasks.push(resolveWallet(hidden, `${wallet.name} - ${hidden.name}`));
      }
    }

    const settled = await Promise.allSettled(tasks);
    for (const r of settled) {
      if (r.status === 'rejected') {
        console.error('resolveWallet failed:', r.reason);
      }
    }
    const groups = settled
      .filter(
        (
          r,
        ): r is PromiseFulfilledResult<
          NonNullable<Awaited<ReturnType<typeof resolveWallet>>>
        > => r.status === 'fulfilled' && !!r.value,
      )
      .map((r) => r.value);

    return { groups, mergeDeriveAssetsEnabled };
  }

  // For chains with `mergeDeriveAssetsEnabled` (BTC / LTC), a single user-
  // facing "account" owns multiple xpubs (one per derive type: Legacy /
  // Nested SegWit / Native SegWit / Taproot). The backend APIs that accept a
  // single `accountAddress` can only see one derive path worth of data;
  // callers that need full coverage must call the API once per xpub and
  // merge the results. This helper centralizes that enumeration.
  //
  // Return shape: one entry per derive type. For chains without the merge
  // setting, a single entry is returned matching the caller's own account.
  // Empty/unresolved xpubs are filtered out so callers can blindly iterate.
  //
  // Memoized for 5 seconds to avoid re-enumerating on every recipient in
  // the Send page (queryAddress → checkAccountBadges fires this per recipient
  // and the xpub set is stable within a session). See OK-52897.
  getAccountXpubsForAllDeriveTypesWithMemo = memoizee(
    async ({
      accountId,
      networkId,
    }: {
      accountId: string;
      networkId: string;
    }): Promise<
      Array<{
        accountId: string;
        xpub: string;
        deriveType: IAccountDeriveTypes;
      }>
    > => {
      const { serviceNetwork } = this.backgroundApi;
      const vaultSettings = await serviceNetwork.getVaultSettings({
        networkId,
      });

      const fallbackToSingleEntry = async (id: string) => {
        const xpub = await this.getAccountXpub({ accountId: id, networkId });
        if (!xpub) return [];
        return [
          {
            accountId: id,
            xpub,
            deriveType: 'default' as IAccountDeriveTypes,
          },
        ];
      };

      if (!vaultSettings.mergeDeriveAssetsEnabled) {
        return fallbackToSingleEntry(accountId);
      }

      let dbAccount: IDBAccount | undefined;
      try {
        dbAccount = await this.getDBAccountSafe({ accountId });
      } catch {
        // account may not exist yet (e.g., during hw address creation)
      }
      const indexedAccountId = dbAccount?.indexedAccountId;
      if (!indexedAccountId) {
        return fallbackToSingleEntry(accountId);
      }

      const { networkAccounts } =
        await this.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes({
          networkId,
          indexedAccountId,
          excludeEmptyAccount: true,
        });

      const results = await Promise.all(
        networkAccounts.map(async (item) => {
          const id = item.account?.id;
          if (!id) return undefined;
          try {
            const xpub = await this.getAccountXpub({
              accountId: id,
              networkId,
            });
            if (!xpub) return undefined;
            return {
              accountId: id,
              xpub,
              deriveType: item.deriveType,
            };
          } catch {
            return undefined;
          }
        }),
      );

      return results.filter(
        (
          r,
        ): r is {
          accountId: string;
          xpub: string;
          deriveType: IAccountDeriveTypes;
        } => !!r,
      );
    },
    {
      primitive: true,
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ seconds: 5 }),
      promise: true,
      normalizer: (args) => `${args[0].accountId}:${args[0].networkId}`,
    },
  );

  @backgroundMethod()
  async getAccountXpubsForAllDeriveTypes(params: {
    accountId: string;
    networkId: string;
  }) {
    return this.getAccountXpubsForAllDeriveTypesWithMemo(params);
  }

  // Swallows errors so callers (ServiceAccountProfile.checkAccountBadges,
  // ServiceHistory.fetchTransferRecipients) can degrade to a single-xpub
  // call instead of failing their entire pipeline.
  @backgroundMethod()
  async safeGetAccountXpubsForAllDeriveTypes(params: {
    accountId: string;
    networkId: string;
  }): Promise<
    Awaited<ReturnType<ServiceAccount['getAccountXpubsForAllDeriveTypes']>>
  > {
    try {
      return await this.getAccountXpubsForAllDeriveTypes(params);
    } catch {
      return [];
    }
  }

  @backgroundMethod()
  async getAccountAddressType({
    accountId,
    networkId,
    address,
  }: {
    accountId: string;
    networkId: string;
    address: string;
  }) {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.getAddressType({ address });
  }

  @backgroundMethod()
  async createAddressIfNotExists(
    {
      walletId,
      networkId,
      accountId,
      indexedAccountId,
    }: {
      walletId: string;
      networkId: string;
      accountId?: string;
      indexedAccountId?: string;
    },
    { allowWatchAccount }: { allowWatchAccount?: boolean },
  ) {
    if (!accountId && !indexedAccountId) {
      throw new OneKeyLocalError('accountId or indexedAccountId is required');
    }

    const { serviceNetwork, serviceAccount } = this.backgroundApi;
    const deriveType = await serviceNetwork.getGlobalDeriveTypeOfNetwork({
      networkId,
    });

    const showSwitchAccountSelector = () => {
      appEventBus.emit(EAppEventBusNames.ShowSwitchAccountSelector, {
        networkId,
      });
    };

    if (
      !allowWatchAccount &&
      accountUtils.isWatchingAccount({
        accountId: accountId ?? '',
      })
    ) {
      showSwitchAccountSelector();
      return undefined;
    }

    if (indexedAccountId) {
      try {
        const result = await serviceAccount.getNetworkAccount({
          accountId: undefined,
          indexedAccountId,
          networkId,
          deriveType,
        });
        return result;
      } catch (_error) {
        const isCreated = await new Promise<boolean>((resolve, reject) => {
          const promiseId = this.backgroundApi.servicePromise.createCallback({
            resolve,
            reject,
          });
          appEventBus.emit(EAppEventBusNames.CreateAddressByDialog, {
            networkId,
            indexedAccountId,
            deriveType,
            promiseId,
            autoCreateAddress: accountUtils.isHdWallet({ walletId }),
          });
        });
        if (!isCreated) {
          return undefined;
        }
        const result = await serviceAccount.getNetworkAccount({
          accountId: undefined,
          indexedAccountId,
          networkId,
          deriveType,
        });
        return result;
      }
    }

    if (accountId) {
      try {
        const result = await serviceAccount.getNetworkAccount({
          accountId,
          indexedAccountId: undefined,
          networkId,
          deriveType,
        });
        return result;
      } catch (_error) {
        showSwitchAccountSelector();
      }
    }
    return undefined;
  }

  @backgroundMethod()
  async clearAllWalletHashAndXfp() {
    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        allHdWalletsHashAndXfpGenerated: false,
        allQrWalletsXfpGenerated: false,
      }),
    );
    await localDb.withTransaction(EIndexedDBBucketNames.account, async (tx) => {
      const { recordPairs } = await localDb.txGetAllRecords({
        tx,
        name: ELocalDBStoreNames.Wallet,
      });
      await localDb.txUpdateRecords({
        tx,
        name: ELocalDBStoreNames.Wallet,
        recordPairs,
        updater: (record) => {
          if (
            accountUtils.isHdWallet({ walletId: record.id }) ||
            accountUtils.isHwWallet({ walletId: record.id }) ||
            accountUtils.isQrWallet({ walletId: record.id })
          ) {
            record.hash = undefined;
            if (accountUtils.isQrWallet({ walletId: record.id })) {
              record.xfp = accountUtils.getShortXfp({ xfp: record.xfp || '' });
            } else {
              record.xfp = undefined;
            }
          }
          return record;
        },
      });
    });
  }

  createBotWalletMutex = new Semaphore(1);

  generateAllHdAndQrWalletsHashAndXfpMutex = new Semaphore(1);

  @backgroundMethod()
  async generateAllHdAndQrWalletsHashAndXfp({
    password,
    skipLocalSync,
    skipAppStatusCheck,
  }: {
    password: string;
    skipLocalSync?: boolean;
    skipAppStatusCheck?: boolean;
  }) {
    await this.generateAllHdAndQrWalletsHashAndXfpMutex.runExclusive(
      async () => {
        if (!skipAppStatusCheck) {
          const appStatus = await simpleDb.appStatus.getRawData();
          if (appStatus?.allHdWalletsHashAndXfpGenerated) {
            return;
          }
        }

        const { wallets } = await this.getAllWallets({
          refillWalletInfo: false,
        });
        const hdWallets = wallets.filter((wallet) =>
          accountUtils.isHdWallet({ walletId: wallet.id }),
        );
        await this.generateAllQrWalletsMissingXfp({ skipLocalSync: true });
        await this.generateHDWalletMissingHashAndXfp({
          password,
          hdWallets,
        });

        await simpleDb.appStatus.setRawData(
          (v): ISimpleDBAppStatus => ({
            ...v,
            allHdWalletsHashAndXfpGenerated: true,
            allQrWalletsXfpGenerated: true,
          }),
        );

        if (!skipLocalSync) {
          console.log('generateAllHdAndQrWalletsHashAndXfp', {
            skipAppStatusCheck,
          });
          await this.runLocalSyncForIndexedAccount({
            reason: 'generateAllHdAndQrWalletsHashAndXfp',
          });
        }
      },
    );
  }

  // Same wallets generateHDWalletMissingHashAndXfp fills; read-only.
  async hasHdWalletsMissingHashOrXfp(): Promise<boolean> {
    const appStatus = await simpleDb.appStatus.getRawData();
    if (appStatus?.allHdWalletsHashAndXfpGenerated) return false;
    const { wallets } = await localDb.getAllWallets();
    return wallets.some(
      (wallet) =>
        accountUtils.isHdWallet({ walletId: wallet.id }) &&
        !wallet.isKeyless &&
        !(wallet.hash && accountUtils.isValidWalletXfp({ xfp: wallet.xfp })),
    );
  }

  @backgroundMethod()
  async generateHDWalletMissingHashAndXfp({
    password,
    hdWallets,
  }: {
    password: string;
    hdWallets: IDBWallet[];
  }) {
    if (!hdWallets?.length) {
      return;
    }
    const walletsHashXfpMap: {
      [walletId: string]: { hash: string; xfp: string };
    } = {};
    const kdfParams = getPbkdf2KdfParamsForNonDbTx();
    for (const wallet of hdWallets) {
      const isKeylessWallet = wallet.isKeyless;
      if (isKeylessWallet) {
        // eslint-disable-next-line no-continue
        continue;
      }
      try {
        const isHdWallet = accountUtils.isHdWallet({ walletId: wallet.id });
        if (isHdWallet) {
          if (
            wallet.hash &&
            accountUtils.isValidWalletXfp({ xfp: wallet.xfp })
          ) {
            // eslint-disable-next-line no-continue
            continue;
          }
          const credentialInfo = await localDb.getCredentialInner({
            credentialId: wallet.id,
          });
          if (!credentialInfo) {
            // eslint-disable-next-line no-continue
            continue;
          }
          const realMnemonic = await mnemonicFromEntropy(
            credentialInfo.credential,
            password,
            kdfParams,
          );
          const walletHashXfp = await this.hdWalletHashAndXfpBuilder({
            realMnemonic,
          });
          walletsHashXfpMap[wallet.id] = walletHashXfp;
        }
      } catch (error) {
        console.error(error);
      }
    }
    await localDb.updateWalletsHashAndXfp(walletsHashXfpMap);
  }

  generateHwWalletsMissingXfpFn = async ({
    wallet,
    connectId,
    deviceId,
    withUserInteraction,
    throwError,
    oneKeyOperationLease,
  }: {
    wallet: IDBWallet | undefined;
    connectId: string | undefined;
    deviceId: string | undefined;
    withUserInteraction: boolean;
    throwError?: boolean;
    oneKeyOperationLease?: IOneKeyHardwareOperationLease;
  }) => {
    if (oneKeyOperationLease?.signal?.aborted) {
      return;
    }
    if (!wallet?.id) {
      return;
    }
    if (!accountUtils.isHwWallet({ walletId: wallet?.id })) {
      return;
    }
    if (wallet && accountUtils.isValidWalletXfp({ xfp: wallet?.xfp })) {
      console.log('wallet already has xfp', wallet.xfp);
      return;
    }
    if (!connectId) {
      const device = await localDb.getWalletDeviceSafe({
        dbWallet: wallet,
        walletId: wallet?.id,
      });
      // eslint-disable-next-line no-param-reassign
      connectId = device?.connectId;
      // eslint-disable-next-line no-param-reassign
      deviceId = device?.deviceId;
    }

    const xfp = await this.backgroundApi.serviceHardware.buildHwWalletXfp({
      connectId,
      deviceId,
      passphraseState: wallet?.passphraseState,
      throwError: throwError ?? false,
      withUserInteraction,
      vendor: wallet?.associatedDeviceInfo?.vendor,
      ...(oneKeyOperationLease ? { oneKeyOperationLease } : {}),
    });
    if (xfp) {
      await localDb.updateWalletsHashAndXfp({
        [wallet?.id]: {
          xfp,
        },
      });
    }
    console.log('generateHwWalletsMissingXfp', { xfp, connectId, deviceId });
  };

  generateHwWalletsMissingXfpDebounced = debounce(
    (params: Parameters<typeof this.generateHwWalletsMissingXfpFn>[0]) => {
      const operation = async (lease?: IOneKeyHardwareOperationLease) => {
        if (
          !params.withUserInteraction &&
          (await this.backgroundApi.serviceHardwareUI.isFirmwareUpdateRunning?.())
        ) {
          return;
        }
        if (lease?.signal?.aborted) {
          return;
        }
        const abortSignal = !params.withUserInteraction
          ? lease?.signal
          : undefined;
        const onAbort = () => {
          void this.backgroundApi.serviceHardware.cancel({
            connectId: params.connectId,
            oneKeyOperationLease: lease,
          });
        };
        abortSignal?.addEventListener('abort', onAbort, { once: true });
        try {
          await this.generateHwWalletsMissingXfpFn({
            ...params,
            ...(lease ? { oneKeyOperationLease: lease } : {}),
          });
        } finally {
          abortSignal?.removeEventListener('abort', onAbort);
        }
      };
      const vendor =
        params.wallet?.associatedDeviceInfo?.vendor ?? EHardwareVendor.onekey;
      if (getVendorProfile(vendor).isThirdParty) {
        void operation();
        return;
      }
      const deviceKey =
        params.wallet?.associatedDevice || params.deviceId || params.connectId;
      if (params.withUserInteraction) {
        void this.backgroundApi.serviceHardwareUI.runExclusiveOneKeyOperation(
          operation,
          {
            deviceKey,
            priority: 'normal',
          },
        );
      } else {
        void this.backgroundApi.serviceHardwareUI.tryRunExclusiveOneKeyOperation(
          operation,
          {
            deviceKey,
            priority: 'background',
          },
        );
      }
    },
    3000,
    {
      leading: false,
      trailing: true,
    },
  );

  buildQrWalletFullXfp({
    shortXfp,
    airGapAccounts,
  }: {
    shortXfp: string;
    airGapAccounts: IQrWalletAirGapAccount[];
  }) {
    if (!airGapAccounts?.length) {
      return;
    }
    const firstTaprootAccount = airGapAccounts.find(
      (item) => item.path === BTC_FIRST_TAPROOT_PATH,
    );
    if (!firstTaprootAccount) {
      return;
    }
    const xpub = firstTaprootAccount.extendedPublicKey;
    if (xpub && shortXfp) {
      const fullXfp = accountUtils.buildFullXfp({
        xfp: shortXfp,
        firstTaprootXpub: xpub,
      });
      return fullXfp;
    }
  }

  @backgroundMethod()
  async generateAllQrWalletsMissingXfp({
    skipLocalSync,
  }: {
    skipLocalSync?: boolean;
  } = {}) {
    const appStatus = await simpleDb.appStatus.getRawData();
    if (appStatus?.allQrWalletsXfpGenerated) {
      return;
    }

    const { wallets } = await this.getAllWallets({
      refillWalletInfo: true,
    });
    const qrWallets = wallets.filter((wallet) =>
      accountUtils.isQrWallet({ walletId: wallet.id }),
    );
    if (!qrWallets?.length) {
      return;
    }
    await Promise.all(
      qrWallets.map(async (wallet) => {
        if (!wallet?.id) {
          return;
        }
        if (!accountUtils.isQrWallet({ walletId: wallet?.id })) {
          return;
        }
        if (wallet && accountUtils.isValidWalletXfp({ xfp: wallet?.xfp })) {
          console.log('wallet already has xfp', wallet.xfp);
          return;
        }
        const shortXfp = wallet.xfp;
        const airGapAccounts = wallet.airGapAccountsInfo?.accounts;
        if (shortXfp && airGapAccounts?.length) {
          // TODO airGapAccounts missing firstTaprootAccount, show QR code to add if current wallet is self
          const fullXfp = this.buildQrWalletFullXfp({
            shortXfp,
            airGapAccounts,
          });
          if (fullXfp) {
            await localDb.updateWalletsHashAndXfp({
              [wallet?.id]: { xfp: fullXfp },
            });
          }
        }
      }),
    );

    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        allQrWalletsXfpGenerated: true,
      }),
    );
    if (!skipLocalSync) {
      await this.runLocalSyncForIndexedAccount({
        reason: 'generateAllQrWalletsMissingXfp',
      });
    }
  }

  @backgroundMethod()
  async generateHwWalletsMissingXfp({
    wallet,
    connectId,
    deviceId,
    withUserInteraction,
  }: {
    wallet: IDBWallet | undefined;
    connectId: string;
    deviceId: string | undefined;
    withUserInteraction: boolean;
  }) {
    this.generateHwWalletsMissingXfpDebounced({
      wallet,
      connectId,
      deviceId,
      withUserInteraction,
    });
  }

  @backgroundMethod()
  async generateWalletsMissingMetaSilently({ walletId }: { walletId: string }) {
    let canCallSilently = false;
    let cachePassword: string | undefined;

    if (walletId) {
      if (accountUtils.isHdWallet({ walletId })) {
        cachePassword =
          await this.backgroundApi.servicePassword.getCachedPassword();
        if (cachePassword) {
          canCallSilently = true;
        }
      }
      if (accountUtils.isQrWallet({ walletId })) {
        canCallSilently = true;
      }

      const isHwWallet = accountUtils.isHwWallet({ walletId });
      if (isHwWallet) {
        // Third-party HW uses chain fingerprints, not wallet xfp.
        const isThirdParty = await this.isThirdPartyHwByWalletId({ walletId });
        if (isThirdParty) {
          const status = await hardwareWalletXfpStatusAtom.get();
          if (status?.[walletId]?.xfpMissing) {
            await hardwareWalletXfpStatusAtom.set((v) => ({
              ...v,
              [walletId]: { ...v?.[walletId], xfpMissing: false },
            }));
          }
        } else {
          const wallet = await localDb.getWalletSafe({ walletId });
          if (
            wallet &&
            !wallet?.deprecated &&
            !accountUtils.isValidWalletXfp({ xfp: wallet.xfp })
          ) {
            await hardwareWalletXfpStatusAtom.set((v) => ({
              ...v,
              [walletId]: {
                ...v?.[walletId],
                xfpMissing: true,
              },
            }));
          }

          const hardwareWalletXfpStatus =
            await hardwareWalletXfpStatusAtom.get();
          if (
            hardwareWalletXfpStatus?.[walletId]?.xfpMissing &&
            wallet &&
            accountUtils.isValidWalletXfp({ xfp: wallet.xfp })
          ) {
            await hardwareWalletXfpStatusAtom.set((v) => ({
              ...v,
              [walletId]: {
                ...v?.[walletId],
                xfpMissing: false,
              },
            }));
          }
        }
      }
    }

    if (canCallSilently) {
      try {
        await this.generateWalletsMissingMetaWithUserInteraction({ walletId });
      } catch (error) {
        console.error(error);
      }
    }
  }

  @backgroundMethod()
  @toastIfError()
  async generateWalletsMissingMetaWithUserInteraction({
    walletId,
    cachePassword,
  }: {
    walletId: string;
    cachePassword?: string;
  }) {
    if (!walletId) {
      throw new OneKeyLocalError('walletId is required');
    }
    const wallet = await localDb.getWalletSafe({ walletId });
    if (!wallet) {
      throw new OneKeyLocalError('wallet not found');
    }

    let walletUpdated = false;

    const isHdWallet = accountUtils.isHdWallet({ walletId: wallet.id });
    if (isHdWallet) {
      if (wallet.hash && accountUtils.isValidWalletXfp({ xfp: wallet.xfp })) {
        return;
      }
      const password =
        cachePassword ||
        (await this.backgroundApi.servicePassword.promptPasswordVerify({}))
          ?.password;
      if (!password) {
        return;
      }
      await this.generateAllHdAndQrWalletsHashAndXfp({
        password,
        skipLocalSync: true,
      });
      walletUpdated = true;
    }

    const isHwWallet = accountUtils.isHwWallet({ walletId: wallet.id });
    if (isHwWallet) {
      if (accountUtils.isValidWalletXfp({ xfp: wallet.xfp })) {
        return;
      }
      const device = await localDb.getWalletDeviceSafe({
        dbWallet: wallet,
        walletId: wallet?.id,
      });
      if (!device) {
        throw new OneKeyLocalError('wallet associated device not found');
      }
      // Nothing to ask an xfp-less vendor's device for; opening the hardware
      // flow would only flash the device stage and wait.
      if (!canBuildHwWalletXfp(device.vendor)) {
        return;
      }
      await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
        async () => {
          await timerUtils.wait(1000);
          await this.generateHwWalletsMissingXfpFn({
            wallet,
            connectId: device?.connectId || '',
            deviceId: device?.deviceId || '',
            throwError: true,
            withUserInteraction: true,
          });
          await timerUtils.wait(1000);
          walletUpdated = true;
        },
        {
          deviceParams: {
            dbDevice: device,
          },
          debugMethodName:
            'serviceAccount.generateWalletsMissingMetaWithUserInteraction',
        },
      );
    }

    const isQrWallet = accountUtils.isQrWallet({ walletId: wallet.id });
    if (isQrWallet) {
      if (accountUtils.isValidWalletXfp({ xfp: wallet.xfp })) {
        return;
      }
      await this.generateAllQrWalletsMissingXfp({ skipLocalSync: true });
      walletUpdated = true;
    }

    if (walletUpdated) {
      if (isHwWallet) {
        await hardwareWalletXfpStatusAtom.set((v) => ({
          ...v,
          [walletId]: {
            ...v?.[walletId],
            xfpMissing: false,
          },
        }));
      }
      await this.runLocalSyncForIndexedAccount({
        reason: 'generateWalletsMissingMetaWithUserInteraction',
      });
    }
  }

  async runLocalSyncForIndexedAccount({ reason }: { reason?: string } = {}) {
    console.log('runLocalSyncForIndexedAccount', reason);
    try {
      const { servicePrimeCloudSync } = this.backgroundApi;
      await servicePrimeCloudSync.initLocalSyncItemsDBForLegacyIndexedAccount();

      // TODO syncToSceneWithLocalSyncItems migrate and merge hd accounts
      let { items } = await servicePrimeCloudSync.getAllLocalSyncItems();
      items = items.filter(
        (item) =>
          item.dataType === EPrimeCloudSyncDataType.IndexedAccount &&
          cloudSyncUtils.canSyncWithoutServer(item.dataType),
      );
      await servicePrimeCloudSync._syncToSceneWithLocalSyncItems({
        items,
        syncCredential: undefined,
        forceSync: true,
      });
    } catch (error) {
      console.error(error);
    }
  }

  @backgroundMethod()
  async updateWalletsDeprecatedState(params: {
    willUpdateDeprecateMap: Record<string, boolean>;
  }) {
    const { willUpdateDeprecateMap } = params;

    if (
      !willUpdateDeprecateMap ||
      Object.keys(willUpdateDeprecateMap).length === 0
    ) {
      return true;
    }

    try {
      for (const [walletId, isDeprecated] of Object.entries(
        willUpdateDeprecateMap,
      )) {
        await localDb.setWalletDeprecated({
          walletId,
          isDeprecated,
        });
      }
      return true;
    } catch (error) {
      console.error(
        `updateWalletsDeprecatedState failed: `,
        error instanceof Error ? error.message : String(error),
      );
    }
    return false;
  }

  async getLocalSameHDWallets({
    password,
    skipAppStatusCheck,
  }: {
    password: string;
    skipAppStatusCheck?: boolean;
  }) {
    await this.generateAllHdAndQrWalletsHashAndXfp({
      password,
      skipAppStatusCheck,
    });
    const { wallets: allWallets } = await this.getAllWallets({
      refillWalletInfo: true,
    });
    const sameWalletsMap: {
      [walletHash: string]: IDBWallet[];
    } = {};
    for (const wallet of allWallets) {
      const walletHash = wallet.hash;
      // Bot and Keyless wallets have dedicated destructive flows and
      // must never enter generic duplicate-wallet removal.
      if (
        walletHash &&
        !accountUtils.isBotWallet({ walletId: wallet.id }) &&
        !isIdentityManagedKeylessWallet(wallet)
      ) {
        sameWalletsMap[walletHash] = sameWalletsMap[walletHash] || [];
        sameWalletsMap[walletHash].push(wallet);
      }
    }
    const sameWallets: Array<{ walletHash: string; wallets: IDBWallet[] }> = [];
    Object.entries(sameWalletsMap).forEach(([walletHash, wallets]) => {
      if (wallets.length >= 2) {
        sameWallets.push({ walletHash, wallets });
      }
    });
    return sameWallets;
  }

  @backgroundMethod()
  async mergeDuplicateHDWallets({
    password,
    skipAppStatusCheck,
  }: {
    password: string;
    skipAppStatusCheck?: boolean;
  }) {
    if (!skipAppStatusCheck) {
      const appStatus = await simpleDb.appStatus.getRawData();
      if (appStatus?.allHdDuplicateWalletsMerged && !skipAppStatusCheck) {
        return;
      }
    }

    try {
      const sameWallets = await this.getLocalSameHDWallets({
        password,
        skipAppStatusCheck,
      });

      if (sameWallets?.length) {
        const walletsToRemove: string[] = [];

        const { accounts: allAccounts } = await this.getAllAccounts();

        for (const sameWallet of sameWallets) {
          let walletToKeep: IDBWallet | undefined;
          const accountsToAddParams: {
            oldIndexedAccountId: string;
            deriveType: IAccountDeriveTypes;
            networkId: string;
            index: number;
            name: string;
          }[] = [];
          const walletNames: string[] = [];
          const indexedAccountNames: {
            indexedAccountId: string;
            name: string;
          }[] = [];

          const walletsInGroup = sameWallet.wallets;

          for (let i = 0; i < walletsInGroup.length; i += 1) {
            const wallet = walletsInGroup[i];
            if (i === 0) {
              walletToKeep = wallet;
            } else {
              walletsToRemove.push(wallet.id);
              walletNames.push(wallet.name);
              try {
                const changeHistory =
                  await this.backgroundApi.simpleDb.changeHistory.getChangeHistory(
                    {
                      entityType: EChangeHistoryEntityType.Wallet,
                      entityId: wallet.id,
                      contentType: EChangeHistoryContentType.Name,
                    },
                  );
                if (changeHistory?.length) {
                  walletNames.push(...changeHistory.map((item) => item.value));
                }
              } catch (e) {
                console.error(e);
              }

              await Promise.all(
                allAccounts
                  .filter(
                    (item) =>
                      item?.id &&
                      wallet?.id &&
                      accountUtils.parseAccountId({ accountId: item?.id })
                        ?.walletId === wallet?.id,
                  )
                  // eslint-disable-next-line no-loop-func, @typescript-eslint/no-loop-func
                  .map(async (item) => {
                    let networkIds: string[] = [];
                    if (item.impl === IMPL_EVM) {
                      networkIds = [getNetworkIdsMap().eth];
                    } else {
                      ({ networkIds } =
                        await this.backgroundApi.serviceNetwork.getNetworkIdsByImpls(
                          {
                            impls: [item.impl],
                          },
                        ));
                    }
                    for (const networkId of networkIds) {
                      const { deriveType } =
                        await this.backgroundApi.serviceNetwork.getDeriveTypeByTemplate(
                          {
                            accountId: item.id,
                            networkId,
                            template: item.template,
                          },
                        );
                      let indexedAccount: IDBIndexedAccount | undefined;
                      try {
                        indexedAccount = await this.getIndexedAccountByAccount({
                          account: item,
                        });
                      } catch (e) {
                        console.error(e);
                      }
                      if (
                        indexedAccount &&
                        !isNil(item.pathIndex) &&
                        indexedAccount?.name
                      ) {
                        accountsToAddParams.push({
                          oldIndexedAccountId: indexedAccount.id,
                          networkId,
                          deriveType,
                          index: item.pathIndex,
                          name: indexedAccount?.name,
                        });

                        if (walletToKeep?.id && item.pathIndex >= 0) {
                          const indexedAccountIdToAdd =
                            accountUtils.buildIndexedAccountId({
                              walletId: walletToKeep?.id,
                              index: item.pathIndex,
                            });
                          if (indexedAccountIdToAdd) {
                            const indexedAccountNameChangeHistory =
                              await this.backgroundApi.simpleDb.changeHistory.getChangeHistory(
                                {
                                  entityType:
                                    EChangeHistoryEntityType.IndexedAccount,
                                  entityId: indexedAccount?.id,
                                  contentType: EChangeHistoryContentType.Name,
                                },
                              );

                            indexedAccountNames.push(
                              ...indexedAccountNameChangeHistory.map(
                                (info: IChangeHistoryItem) => ({
                                  indexedAccountId: indexedAccountIdToAdd,
                                  name: info.value,
                                }),
                              ),
                            );
                          }
                        }
                      }
                    }
                  }),
              );
            }
          }

          if (walletToKeep && walletToKeep?.id && accountsToAddParams?.length) {
            for (const accountToAddParam of accountsToAddParams) {
              const indexedAccountIdToAdd = accountUtils.buildIndexedAccountId({
                walletId: walletToKeep?.id,
                index: accountToAddParam.index,
              });
              const existingIndexedAccount = await this.getIndexedAccountSafe({
                id: indexedAccountIdToAdd,
              });
              try {
                await this.addHDOrHWAccounts({
                  walletId: walletToKeep?.id,
                  networkId: accountToAddParam.networkId,
                  deriveType: accountToAddParam.deriveType,
                  indexes: [accountToAddParam.index],
                  names: [accountToAddParam.name],
                  indexedAccountId: undefined,
                });
              } catch (e) {
                console.error(e);
              }
              indexedAccountNames.push({
                indexedAccountId: indexedAccountIdToAdd,
                name: accountToAddParam.name,
              });
              if (existingIndexedAccount?.name) {
                indexedAccountNames.push({
                  indexedAccountId: indexedAccountIdToAdd,
                  name: existingIndexedAccount?.name,
                });
              }
            }
          }

          const indexedAccountNamesUnique = uniqBy(
            indexedAccountNames,
            (item) => item.indexedAccountId + item.name,
          );

          try {
            await this.backgroundApi.simpleDb.changeHistory.addChangeHistory({
              items: indexedAccountNamesUnique.map(
                ({ indexedAccountId, name }) => ({
                  entityType: EChangeHistoryEntityType.IndexedAccount,
                  entityId: indexedAccountId,
                  contentType: EChangeHistoryContentType.Name,
                  oldValue: '',
                  value: name,
                }),
              ),
            });
          } catch (e) {
            console.error(e);
          }
          if (walletToKeep) {
            try {
              await this.backgroundApi.simpleDb.changeHistory.addChangeHistory({
                items: [
                  {
                    entityType: EChangeHistoryEntityType.Wallet,
                    entityId: walletToKeep?.id,
                    contentType: EChangeHistoryContentType.Name,
                    oldValue: '',
                    value: walletToKeep?.name,
                  },
                  ...uniq(walletNames).map((name) => ({
                    entityType: EChangeHistoryEntityType.Wallet,
                    entityId: walletToKeep?.id,
                    contentType: EChangeHistoryContentType.Name,
                    oldValue: '',
                    value: name,
                  })),
                ],
              });
            } catch (e) {
              console.error(e);
            }
          }
        }

        for (const walletId of walletsToRemove) {
          try {
            await this.removeWallet({
              walletId,
              // skipBackupWalletRemove: true
            });
          } catch (e) {
            console.error(e);
          }
        }

        // await timerUtils.wait(3000);
      }
    } catch (e) {
      console.error(e);
    } finally {
      await simpleDb.appStatus.setRawData(
        (v): ISimpleDBAppStatus => ({
          ...v,
          allHdDuplicateWalletsMerged: true,
        }),
      );
    }
  }

  @backgroundMethod()
  @toastIfError()
  async updateWalletBackupStatus({
    walletId,
    isBackedUp,
  }: {
    walletId: string;
    isBackedUp: boolean;
  }): Promise<void> {
    if (!walletId) {
      return;
    }

    const wallet = await this.getWalletSafe({ walletId });
    if (!wallet) {
      throw new OneKeyLocalError(
        'updateWalletBackupStatus ERROR: wallet not found',
      );
    }
    await localDb.updateWalletsBackupStatus({
      [walletId]: {
        isBackedUp,
      },
    });
    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);

    // Fire backup-completion analytics here so every code path that flips
    // wallet.backuped (manual recovery-phrase verify, future cloud / KeyTag
    // / Lite confirmations, etc.) is covered without each caller having
    // to remember.
    if (isBackedUp && !wallet.backuped) {
      defaultLogger.account.wallet.backupCompleted({
        walletId,
        walletType: wallet.type,
      });
    }
  }

  @backgroundMethod()
  @toastIfError()
  async updateHdWalletsBackedUpStatusForCloudBackup({
    publicData,
  }: {
    publicData: IPrimeTransferPublicData | undefined;
  }) {
    const cloudBackupedWallets: IPrimeTransferPublicDataWalletDetail[] =
      Object.values(publicData?.walletDetails || {});
    if (!cloudBackupedWallets?.length) {
      return;
    }

    const { wallets } = await this.getWallets();
    const walletsBackedUpStatusMap: {
      [walletId: string]: {
        isBackedUp: boolean;
      };
    } = {};

    for (const wallet of wallets) {
      if (wallet.type === WALLET_TYPE_HD && !wallet.backuped && wallet.xfp) {
        if (
          cloudBackupedWallets.find((item) => item.walletXfp === wallet.xfp)
        ) {
          walletsBackedUpStatusMap[wallet.id] = {
            isBackedUp: true,
          };
        }
      }
    }
    await localDb.updateWalletsBackupStatus(walletsBackedUpStatusMap);

    if (Object.keys(walletsBackedUpStatusMap).length > 0) {
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    }
  }

  // Set once migrateHdWalletsBackedUpStatus has settled in this session
  // (either skipped as already-migrated or fully executed). Gates the
  // afterCreateHDWallet probe: the migration is a deferred bootstrap task,
  // so before it settles a missing flag only means "not written yet" and
  // logging it would read as an in-session loss.
  backupMigrationSettledThisSession = false;

  // Boot-time raw sample of the persisted appStatus entity. Kicked by
  // ServiceBootstrap.initDeferred BEFORE any deferred migration can write
  // simpleDb.appStatus (several concurrent migrations setRawData on the same
  // entity); the storage instance serializes operations in issue order, so a
  // sample issued first reads the pre-boot on-disk state. Sampling from
  // within the migration itself would race those writers and could report a
  // freshly-created appStatus as "survived from the previous session".
  private backupMigrationBootRawSamplePromise:
    | Promise<boolean | undefined>
    | undefined;

  startBackupMigrationBootRawSample() {
    if (this.backupMigrationBootRawSamplePromise) {
      return;
    }
    this.backupMigrationBootRawSamplePromise = (async () => {
      try {
        // Read from the entity's own backing storage instance (NOT the
        // default appStorage): on web/desktop/extension simpleDb persists to
        // a dedicated store ($webStorageSimpleDB). Single-key getItem only —
        // no enumeration on this resident boot path.
        const entityKey = simpleDb.appStatus.entityKey;
        const entityStorage = simpleDb.appStatus.appStorage;
        const raw = (await entityStorage.getItem(entityKey)) as unknown;
        return !isNil(raw);
      } catch {
        // diagnostics only — undefined means "sample unavailable"
        return undefined;
      }
    })();
  }

  // TODO(cleanup): temporary investigation scaffolding — remove this probe,
  // its call sites, and the boot-time raw check in
  // migrateHdWalletsBackedUpStatus once the backup-status flag-loss root
  // cause is fixed.
  // Diagnostic probe for the wallet backup-status investigation: reads the
  // persisted appStatus entity raw from the entity's own backing storage
  // instance — bypassing the simpleDb JS-level cache — and logs whether
  // hdWalletsBackupMigrated is present at the storage layer. The entity's
  // appStorage field must be used instead of the default appStorage: on
  // web/desktop/extension simpleDb persists to a dedicated store
  // ($webStorageSimpleDB), so reading the default store there would always
  // report the flag as missing. Runs in the bg runtime only (this service
  // lives in bg).
  async logBackupMigrationFlagProbe({ stage }: { stage: string }) {
    try {
      const entityKey = simpleDb.appStatus.entityKey;
      const entityStorage = simpleDb.appStatus.appStorage;
      const raw = (await entityStorage.getItem(entityKey)) as unknown;
      let persistedData: { hdWalletsBackupMigrated?: boolean } | undefined;
      if (typeof raw === 'string' && raw) {
        try {
          const parsed = JSON.parse(raw) as {
            data?: { hdWalletsBackupMigrated?: boolean };
          };
          persistedData = parsed?.data;
        } catch {
          // unparsable payload: rawExists is still reported below
        }
      } else if (raw && typeof raw === 'object') {
        // web/desktop storage may persist the envelope as an object
        persistedData = (
          raw as { data?: { hdWalletsBackupMigrated?: boolean } }
        )?.data;
      }
      defaultLogger.account.wallet.backupMigrationFlagProbe({
        stage,
        rawExists: !isNil(raw),
        flagPresent: Boolean(persistedData?.hdWalletsBackupMigrated),
      });
    } catch {
      // diagnostics must never break the business flow
    }
  }

  @backgroundMethod()
  async migrateHdWalletsBackedUpStatus() {
    // Boot-time on-disk truth: the raw sample is issued by ServiceBootstrap
    // before any concurrent deferred migration can write appStatus, so it
    // reflects what actually survived on disk from the previous session. If
    // a previous launch logged flagPresent=true on the write-back probe and
    // this boot logs appStatusRawExists=false / migratedFlag=undefined, the
    // flag was lost at the persistence layer between launches. The
    // self-start below is a fallback for callers outside the bootstrap flow
    // (e.g. tests); in that case the sample may race concurrent writers.
    this.startBackupMigrationBootRawSample();
    const appStatusRawExists =
      (await this.backupMigrationBootRawSamplePromise) ?? false;

    const appStatus = await simpleDb.appStatus.getRawData();
    if (appStatus?.hdWalletsBackupMigrated) {
      defaultLogger.account.wallet.backupMigrationStatusCheck({
        migratedFlag: true,
        appStatusRawExists,
        hdWalletsCount: -1,
        unbackedUpHdWalletIds: [],
      });
      this.backupMigrationSettledThisSession = true;
      console.log('migrateHdWalletsBackedUpStatus: already migrated');
      return;
    }
    const { wallets } = await this.getWallets();
    const walletsBackedUpStatusMap: {
      [walletId: string]: {
        isBackedUp: boolean;
      };
    } = {};
    for (const wallet of wallets) {
      if (wallet.type === WALLET_TYPE_HD && !wallet.backuped) {
        walletsBackedUpStatusMap[wallet.id] = {
          isBackedUp: true,
        };
      }
    }
    defaultLogger.account.wallet.backupMigrationStatusCheck({
      migratedFlag: appStatus?.hdWalletsBackupMigrated,
      appStatusRawExists,
      hdWalletsCount: wallets.filter((w) => w.type === WALLET_TYPE_HD).length,
      unbackedUpHdWalletIds: Object.keys(walletsBackedUpStatusMap),
    });
    await localDb.updateWalletsBackupStatus(walletsBackedUpStatusMap);
    if (Object.keys(walletsBackedUpStatusMap).length > 0) {
      // Smoking-gun line: these wallets were flipped to backed-up by the
      // migration itself, not by any user backup action.
      defaultLogger.account.wallet.backupMigrationMarkedWallets({
        walletIds: Object.keys(walletsBackedUpStatusMap),
      });
    }

    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        hdWalletsBackupMigrated: true,
      }),
    );

    // Write-then-read-back verification: confirms the flag write reached the
    // storage layer in THIS session before we ever rely on it at next boot.
    await this.logBackupMigrationFlagProbe({
      stage: 'afterMigrationFlagWrite',
    });
    this.backupMigrationSettledThisSession = true;

    if (Object.keys(walletsBackedUpStatusMap).length > 0) {
      appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    }
  }

  @backgroundMethod()
  async migrateHardwareLtcXPub() {
    const appStatus = await simpleDb.appStatus.getRawData();
    if (appStatus?.fixHardwareLtcXPubMigrated) {
      console.log('migrateLtcXPub: already migrated');
      return;
    }

    const { accounts } = await this.getAllAccounts();
    const hwLtcAccounts = accounts
      .filter((item) => accountUtils.isHwAccount({ accountId: item?.id }))
      .filter((item) => item.impl === IMPL_LTC);

    const fixedAccounts: {
      [accountId: string]: {
        xpub: string;
        xpubSegwit: string;
      };
    } = {};

    for (const account of hwLtcAccounts) {
      // IDBUtxoAccount
      if ('xpub' in account && 'xpubSegwit' in account) {
        const xpub = account.xpub;

        const parts = account.path?.split('/');
        if (xpub && xpub.length > 0 && parts && parts.length > 2) {
          const newXpub = await convertLtcXpub({
            purpose: parts[1],
            xpub,
          });

          if (newXpub && newXpub !== xpub) {
            fixedAccounts[account.id] = {
              xpub: newXpub,
              xpubSegwit: newXpub,
            };
          }
        }
      }
    }

    if (Object.keys(fixedAccounts).length > 0) {
      await localDb.updateAccountXpub(fixedAccounts);
    }

    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        fixHardwareLtcXPubMigrated: true,
      }),
    );
  }

  async getPrivateKeyOfImportedAccountCredential({
    encryptedCredential,
    password,
    credentialDecrypted,
    networkId,
  }: {
    password: string;
    encryptedCredential: string;
    credentialDecrypted?: ICoreImportedCredential | undefined;
    networkId: string | undefined;
  }) {
    if (!networkId) {
      throw new OneKeyLocalError('NetworkId is required');
    }
    if (!password) {
      throw new OneKeyLocalError(
        'getPrivateKeyOfImportedAccountCredential Error: Password is required',
      );
    }
    if (!credentialDecrypted) {
      if (!encryptedCredential) {
        throw new OneKeyLocalError(
          'getPrivateKeyOfImportedAccountCredential Error: Encrypted credential is required',
        );
      }
    }
    const kdfParams = getPbkdf2KdfParamsForNonDbTx();
    let privateKey: string | undefined;
    if (credentialDecrypted) {
      privateKey = credentialDecrypted.privateKey;
    } else {
      const decryptImportedCredentialProbeId =
        this.buildImportedAccountKdfProbeId('decrypt-source-credential');
      clearPbkdf2InvocationByProbeId(decryptImportedCredentialProbeId);
      ({ privateKey } = await decryptImportedCredential({
        credential: encryptedCredential,
        password,
        allowRawPassword: true,
        ...kdfParams,
        debugCryptoProbeId: decryptImportedCredentialProbeId,
      }));
      await this.recordImportedAccountKdfProbe({
        stage: 'decryptImportedCredentialKdf',
        targetType: 'credential',
        networkId,
        kdfParams,
        probeId: decryptImportedCredentialProbeId,
      });
    }
    if (!privateKey) {
      throw new OneKeyLocalError(
        'getPrivateKeyOfImportedAccountCredential Error: Private key is required',
      );
    }
    return { privateKey };
  }

  async getExportedPrivateKeyOfImportedAccount({
    importedAccount,
    encryptedCredential,
    password,
    credentialDecrypted,
    networkId,
    privateKeyRaw,
  }: {
    importedAccount: IPrimeTransferAccount;
    password: string;
    encryptedCredential: string;
    credentialDecrypted?: ICoreImportedCredential | undefined;
    networkId: string | undefined;
    privateKeyRaw?: string;
  }) {
    let privateKey = privateKeyRaw;
    if (!privateKey) {
      ({ privateKey } = await this.getPrivateKeyOfImportedAccountCredential({
        encryptedCredential,
        password,
        credentialDecrypted,
        networkId,
      }));
    }
    if (!networkId) {
      throw new OneKeyLocalError('NetworkId is required');
    }
    const kdfParams = getPbkdf2KdfParamsForNonDbTx();
    const coreApi = this.backgroundApi.serviceNetwork.getCoreApiByNetwork({
      networkId,
    });
    const chainId = networkUtils.getNetworkChainId({
      networkId,
      hex: false,
    });
    const encryptExportCredentialProbeId = this.buildImportedAccountKdfProbeId(
      'encrypt-export-credential',
    );
    clearPbkdf2InvocationByProbeId(encryptExportCredentialProbeId);
    const credentials: ICoreCredentialsInfo = {
      imported: await this.withImportedAccountTrace({
        stage: 'encryptImportedExportCredential',
        targetType: 'credential',
        networkId,
        task: () =>
          encryptImportedCredential({
            credential: {
              privateKey,
            },
            password,
            ...kdfParams,
            debugCryptoProbeId: encryptExportCredentialProbeId,
          }),
      }),
    };
    await this.recordImportedAccountKdfProbe({
      stage: 'encryptImportedExportCredentialKdf',
      targetType: 'credential',
      networkId,
      kdfParams,
      probeId: encryptExportCredentialProbeId,
    });
    // TODO try catch
    let exportedPrivateKey = await this.withImportedAccountTrace({
      stage: 'getImportedAccountExportedSecretKey',
      targetType: 'credential',
      networkId,
      task: () =>
        coreApi.imported.getExportedSecretKey({
          networkInfo: { chainId } as any, // only works for HD

          password,
          credentials,
          ...kdfParams,

          account: { ...importedAccount, path: importedAccount.path || '' },

          keyType:
            importedAccount.type === EDBAccountType.UTXO
              ? ECoreApiExportedSecretKeyType.xprvt
              : ECoreApiExportedSecretKeyType.privateKey,
          addressEncoding: undefined,
        }),
    });
    if (
      !exportedPrivateKey &&
      privateKey &&
      importedAccount?.coinType === COINTYPE_STC
    ) {
      exportedPrivateKey = hexUtils.addHexPrefix(privateKey);
    }
    return { exportedPrivateKey, privateKey };
  }

  async restoreImportedAccountByInput({
    importedAccount,
    input,
    privateKey,
    password,
    networkId,
    skipEventEmit,
    applyRestoreSyncPolicy,
    onError,
    deriveTypes: presetDeriveTypes,
    skipAddressDeriveTypeLookup,
    skipInputDeriveTypesFallback,
  }: {
    importedAccount: IPrimeTransferAccount;
    input: string;
    privateKey: string;
    password?: string;
    networkId: string;
    skipEventEmit?: boolean;
    applyRestoreSyncPolicy?: boolean;
    onError: (params: { stage: string; error: unknown }) => void;
    deriveTypes?: IAccountDeriveTypes[];
    skipAddressDeriveTypeLookup?: boolean;
    skipInputDeriveTypesFallback?: boolean;
  }) {
    const addedAccounts: IDBAccount[] = [];
    const { serviceAccount, serviceNetwork, servicePassword } =
      this.backgroundApi;

    let deriveTypes: IAccountDeriveTypes[] = [...(presetDeriveTypes || [])];
    if (
      !deriveTypes?.length &&
      !skipAddressDeriveTypeLookup &&
      importedAccount?.address
    ) {
      try {
        const deriveType = await this.withImportedAccountTrace({
          stage: 'resolveImportedAccountDeriveTypeByAddress',
          networkId,
          task: () =>
            serviceNetwork.getDeriveTypeByAddress({
              networkId,
              address: importedAccount.address,
            }),
        });
        if (deriveType) {
          deriveTypes.push(deriveType);
        }
      } catch (e) {
        onError({ stage: 'resolveRestoreDeriveTypeByAddress', error: e });
      }
    }

    if (!deriveTypes?.length && !skipInputDeriveTypesFallback) {
      try {
        const isUtxoImportedAccount =
          importedAccount.type === EDBAccountType.UTXO;
        const sensitiveInput = await this.withImportedAccountTrace({
          stage: 'encodeImportedAccountFallbackInput',
          targetType: 'credential',
          networkId,
          task: () =>
            servicePassword.encodeSensitiveText({
              text: input,
            }),
        });
        deriveTypes = await this.withImportedAccountTrace({
          stage: 'resolveImportedAccountDeriveTypesByInput',
          networkId,
          task: () =>
            serviceNetwork.getAccountImportingDeriveTypes({
              accountId: importedAccount.id,
              networkId,
              input: sensitiveInput,
              validatePrivateKey: !isUtxoImportedAccount,
              validateXprvt: isUtxoImportedAccount,
              template: importedAccount.template,
            }),
        });
      } catch (e) {
        onError({ stage: 'resolveRestoreDeriveTypesByInput', error: e });
      }
    }

    if (!deriveTypes?.length) {
      deriveTypes = ['default'];
    }

    const skipAddIfNotEqualToAddress =
      importedAccount.address &&
      (deriveTypes.length > 1 || presetDeriveTypes?.length)
        ? importedAccount.address
        : undefined;
    let privateKeyRawForCredential = privateKey;
    try {
      for (const deriveType of deriveTypes) {
        try {
          const { accounts } =
            await serviceAccount.addImportedAccountWithCredentialBase(
              {
                skipEventEmit,
                credentialRaw: privateKeyRawForCredential,
                password,
                fallbackName: importedAccount.name,
                networkId,
                name: importedAccount.name,
                deriveType,
                skipAddIfNotEqualToAddress,
                applyRestoreSyncPolicy,
              },
              {
                allowRetiredNetwork:
                  importedAccount.createAtNetwork === networkId,
              },
            );
          addedAccounts.push(...(accounts || []));
        } catch (e) {
          onError({ stage: 'addImportedAccountWithCredential', error: e });
        }
      }
    } finally {
      privateKeyRawForCredential = '';
    }
    return { addedAccounts };
  }

  async restoreWatchingAccountByInput({
    watchingAccount,
    input,
    networkId,
    skipEventEmit,
    applyRestoreSyncPolicy,
    onError,
  }: {
    watchingAccount: IPrimeTransferAccount;
    input: string;
    networkId: string;
    skipEventEmit?: boolean;
    applyRestoreSyncPolicy?: boolean;
    onError: (params: { stage: string; error: unknown }) => void;
  }): Promise<{
    addedAccounts: IDBAccount[];
  }> {
    const addedAccounts: IDBAccount[] = [];
    const { serviceAccount, serviceNetwork, servicePassword } =
      this.backgroundApi;

    let deriveTypes: IAccountDeriveTypes[] = [];
    if (watchingAccount?.address) {
      try {
        const deriveType = await serviceNetwork.getDeriveTypeByAddress({
          networkId,
          address: watchingAccount.address,
        });
        if (deriveType) {
          deriveTypes.push(deriveType);
        }
      } catch (e) {
        onError({ stage: 'resolveRestoreDeriveTypeByAddress', error: e });
      }
    }

    if (!deriveTypes?.length) {
      try {
        deriveTypes = await serviceNetwork.getAccountImportingDeriveTypes({
          accountId: watchingAccount.id,
          networkId: networkId || '',
          input: await servicePassword.encodeSensitiveText({
            text: input,
          }),
          validateAddress: true,
          validateXpub: true,
          template: watchingAccount.template,
        });
      } catch (e) {
        onError({ stage: 'resolveRestoreDeriveTypesByInput', error: e });
      }
    }

    if (!deriveTypes?.length) {
      deriveTypes = ['default'];
    }

    const skipAddIfNotEqualToAddress =
      deriveTypes.length > 1 ? watchingAccount.address : undefined;
    for (const deriveType of deriveTypes) {
      try {
        const { accounts } = await serviceAccount.addWatchingAccountBase(
          {
            skipEventEmit,
            input,
            fallbackName: watchingAccount.name,
            networkId: networkId || '',
            name: watchingAccount.name,
            deriveType,
            isUrlAccount: false,
            skipAddIfNotEqualToAddress,
            applyRestoreSyncPolicy,
          },
          {
            allowRetiredNetwork:
              (watchingAccount.createAtNetwork ||
                watchingAccount.networks?.[0]) === networkId,
          },
        );
        addedAccounts.push(...(accounts || []));
      } catch (e) {
        onError({ stage: 'addWatchingAccount', error: e });
      }
    }
    return { addedAccounts };
  }

  @backgroundMethod()
  async getMasterAddress({
    networkAccount,
    allNetworkAccountInfo,
    networkId,
  }: {
    networkAccount: INetworkAccount | undefined;
    allNetworkAccountInfo: IAllNetworkAccountInfo | undefined;
    networkId: string;
  }): Promise<{
    masterAddress: string;
  }> {
    const enableBTCFreshAddress =
      await this.backgroundApi.serviceSetting.getEnableBTCFreshAddress();
    if (!networkUtils.isBTCNetwork(networkId) || !enableBTCFreshAddress) {
      if (networkAccount) {
        return {
          masterAddress: networkAccount.address || '',
        };
      }
      if (allNetworkAccountInfo) {
        return {
          masterAddress: allNetworkAccountInfo.apiAddress || '',
        };
      }
    }

    let account: INetworkAccount | undefined = networkAccount;
    if (!networkAccount && allNetworkAccountInfo) {
      account = await this.getAccount({
        accountId: allNetworkAccountInfo.accountId,
        networkId,
      });
    }

    return {
      masterAddress:
        account?.addressDetail.masterAddress || account?.address || '',
    };
  }

  @backgroundMethod()
  async prepareHDOrHWAccountChainExtraParams({
    networkId,
    indexedAccountId,
    deriveType,
    customReceiveAddressPath,
  }: {
    networkId: string;
    indexedAccountId: string | undefined;
    deriveType: IAccountDeriveTypes;
    customReceiveAddressPath: string | undefined;
  }): Promise<IPrepareHDOrHWAccountChainExtraParams | undefined> {
    if (!networkUtils.isBTCNetwork(networkId)) {
      return undefined;
    }
    if (customReceiveAddressPath) {
      return { receiveAddressPath: customReceiveAddressPath };
    }
    if (!indexedAccountId) {
      return undefined;
    }
    const enabledBTCFreshAddress =
      await this.backgroundApi.serviceSetting.getEnableBTCFreshAddress();
    if (!enabledBTCFreshAddress) {
      return undefined;
    }
    try {
      const account = await this.getNetworkAccount({
        indexedAccountId,
        deriveType,
        networkId,
        accountId: undefined,
      });
      if (!account) {
        return undefined;
      }
      return {
        receiveAddressPath: account.addressDetail.receiveAddressPath,
      };
    } catch {
      return undefined;
    }
  }

  isBtcOnlyFirmwareByWalletIdMemoized = memoizee(
    async ({
      walletId,
      featuresInfo,
    }: {
      walletId: string;
      featuresInfo?: IOneKeyDeviceFeatures;
    }) => {
      let firmwareType: EFirmwareType | undefined;
      if (featuresInfo) {
        firmwareType = await this.getFirmwareTypeFromDeviceFeatures({
          features: featuresInfo,
        });
      } else {
        const walletDevice =
          await this.backgroundApi.serviceAccount.getWalletDeviceSafe({
            walletId,
          });
        if (walletDevice) {
          firmwareType = await this.getFirmwareTypeFromDeviceFeatures({
            vendor: walletDevice.vendor,
            features: walletDevice.featuresInfo,
          });
        }
      }

      return firmwareType === EFirmwareType.BitcoinOnly;
    },
    {
      promise: true,
      primitive: true,
      normalizer: ([options]) => buildBtcOnlyFirmwareCacheKey(options),
      maxAge: timerUtils.getTimeDurationMs({ seconds: 60 }),
      max: 5,
    },
  );

  /**
   * Check if the wallet is a Bitcoin Only firmware
   * @param walletId - wallet id
   * @param featuresInfo - Optional: avoids redundant device queries
   * @returns {boolean} if the wallet is a Bitcoin Only firmware
   */
  @backgroundMethod()
  async isBtcOnlyFirmwareByWalletId({
    walletId,
    featuresInfo,
  }: {
    walletId: string;
    featuresInfo?: IOneKeyDeviceFeatures;
  }): Promise<boolean> {
    if (
      accountUtils.isHwWallet({ walletId }) ||
      accountUtils.isQrWallet({ walletId })
    ) {
      return this.isBtcOnlyFirmwareByWalletIdMemoized({
        walletId,
        featuresInfo,
      });
    }

    return false;
  }

  /**
   * Check if the wallet belongs to a third-party hardware vendor (e.g. Ledger, Trezor)
   */
  @backgroundMethod()
  async isThirdPartyHwByWalletId({
    walletId,
  }: {
    walletId: string;
  }): Promise<boolean> {
    if (!accountUtils.isHwWallet({ walletId })) {
      return false;
    }
    const device = await this.getWalletDeviceSafe({ walletId });
    if (!device?.vendor) {
      return false;
    }
    return getVendorProfile(device.vendor).isThirdParty;
  }

  /**
   * Check if the account network is supported by the wallet
   *
   * @param accountId - Optional: account ID (either accountId or walletId must be provided)
   * @param walletId - Optional: wallet ID (either accountId or walletId must be provided)
   * @param accountImpl - Optional: account implementation, avoids DB query if already known
   * @param featuresInfo - Optional: device features, avoids redundant device queries
   * @param activeNetworkId - Required: active network ID to check
   *
   * @throws {OneKeyInternalError} if neither accountId nor walletId is provided
   * @returns {object | undefined} Returns { networkImpl } if network is not supported, undefined otherwise
   */
  @backgroundMethod()
  async checkAccountNetworkNotSupported({
    accountId,
    walletId,
    accountImpl,
    featuresInfoCache,
    activeNetworkId,
    limitOptions = {
      allowWatchingWallet: true,
    },
  }: {
    accountId?: string;
    walletId?: string;
    accountImpl?: string;
    featuresInfoCache?: IOneKeyDeviceFeatures;
    activeNetworkId: string;
    limitOptions?: {
      allowWatchingWallet?: boolean;
    };
  }): Promise<
    | {
        networkImpl: string;
      }
    | undefined
  > {
    // Validate: at least one of accountId or walletId must be provided
    if (!accountId && !walletId) {
      throw new OneKeyInternalError(
        'checkAccountNetworkNotSupported: either accountId or walletId must be provided',
      );
    }

    // Determine walletId
    let finalWalletId = walletId;
    if (!finalWalletId && accountId) {
      finalWalletId = accountUtils.getWalletIdFromAccountId({ accountId });
    }

    const { impl: activeNetworkImpl } = networkUtils.parseNetworkId({
      networkId: activeNetworkId ?? '',
    });

    // Early returns for watching wallet
    if (accountUtils.isWatchingWallet({ walletId: finalWalletId })) {
      if (limitOptions?.allowWatchingWallet) {
        return undefined;
      }

      return {
        networkImpl: activeNetworkImpl,
      };
    }

    // other account maybe not have accountId only have walletId
    if (accountId && accountUtils.isOthersAccount({ accountId })) {
      let currentAccountImpl = accountImpl;
      if (!currentAccountImpl) {
        const account = await this.getDBAccountSafe({ accountId });
        if (!account) {
          return undefined;
        }
        currentAccountImpl = account.impl;
      }

      const isAllNetwork =
        currentAccountImpl === IMPL_ALLNETWORKS ||
        activeNetworkImpl === IMPL_ALLNETWORKS;

      if (isAllNetwork || currentAccountImpl === activeNetworkImpl) {
        return undefined;
      }

      return {
        networkImpl: activeNetworkImpl,
      };
    }

    // other account maybe not have accountId only have walletId
    if (
      !accountId &&
      finalWalletId &&
      accountUtils.isOthersWallet({ walletId: finalWalletId })
    ) {
      return {
        networkImpl: activeNetworkImpl,
      };
    }

    if (!finalWalletId) {
      return undefined;
    }

    if (activeNetworkImpl === IMPL_ALLNETWORKS) {
      return undefined;
    }

    const isBtcOnlyFirmware = await this.isBtcOnlyFirmwareByWalletId({
      walletId: finalWalletId,
      featuresInfo: featuresInfoCache,
    });

    if (isBtcOnlyFirmware && activeNetworkImpl !== IMPL_BTC) {
      return {
        networkImpl: activeNetworkImpl,
      };
    }

    return undefined;
  }
}

export default ServiceAccount;
