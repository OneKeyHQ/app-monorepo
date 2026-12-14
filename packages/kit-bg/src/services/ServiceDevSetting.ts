import { Semaphore } from 'async-mutex';

import { analytics } from '@onekeyhq/shared/src/analytics';
import appCrypto from '@onekeyhq/shared/src/appCrypto';
import {
  backgroundClass,
  backgroundMethod,
  backgroundMethodForDev,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import type { IBackgroundMethodWithDevOnlyPassword } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { buildServiceEndpoint } from '@onekeyhq/shared/src/config/appConfig';
import { getEndpointsMapByDevSettings } from '@onekeyhq/shared/src/config/endpointsMap';
import { getOneKeyIdAuthConfigByDevSettings } from '@onekeyhq/shared/src/config/oneKeyIdAuth';
import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
  WALLET_TYPE_EXTERNAL,
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import type { IHardwarePathTestRequest } from '@onekeyhq/shared/src/consts/hardwareDerivationPathTest';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import nativeNetworkThrottle, {
  NATIVE_SLOW_4G_LATENCY_MS,
  setNetworkThrottleRuntimeConfig,
} from '@onekeyhq/shared/src/modules/NetworkThrottle';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import { BundleUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { devSettingSyncStorage } from '@onekeyhq/shared/src/storage/instance/devSettingSyncStorageInstance';
import type {
  INativeStorageRecoveryTestRequest,
  INativeStorageRecoveryTestResult,
} from '@onekeyhq/shared/src/storage/nativeStorageRecoveryTestTypes';
import {
  EAppSyncStorageKeys,
  EDevSettingSyncStorageKeys,
} from '@onekeyhq/shared/src/storage/syncStorageKeys';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import type { IPro2FirmwareUpdateTarget } from '@onekeyhq/shared/types/device';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import { INDEXED_DB_BUCKET_PRESET_STORE_NAMES } from '../dbs/local/consts';
import { ELocalDBStoreNames } from '../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../dbs/local/types';
import { migrateAccountBucketRecords } from '../migrations/indexedToBucketsMigration/migrateRecordsFn';
import { applyPro2FirmwareForceTargetChange } from '../states/jotai/atoms/applyPro2FirmwareForceTargetChange';
import {
  devSettingsPersistAtom,
  firmwareUpdateDevSettingsPersistAtom,
  getDevSettingsNetworkThrottleEnabled,
  getGatedFirmwareUpdateDevSetting,
} from '../states/jotai/atoms/devSettings';

import {
  armAppRecoveryTestFaults,
  readAppResetMarker,
  runWithAppResetLock,
  writeWalletMigrationBlock,
} from './appResetState';
import ServiceBase from './ServiceBase';
import {
  identityLifecycleMutex,
  markIdentityRecoveryFailed,
} from './ServiceIdentityExit/identityLifecycleMutex';
import { isStandardLiveActivityTestEndpoint } from './ServiceLiveActivity/testEndpoint';

import type { IHardwareEip712TestParams } from './hardwareEip712Test';
import type { IndexedDBAgent } from '../dbs/local/indexed/IndexedDBAgent';
import type { IPro2FirmwareForceTargetMode } from '../states/jotai/atoms/applyPro2FirmwareForceTargetChange';
import type {
  IDevSettings,
  IDevSettingsKeys,
  IDevSettingsPersistAtom,
  IFirmwareUpdateDevSettings,
  IFirmwareUpdateDevSettingsKeys,
} from '../states/jotai/atoms/devSettings';

@backgroundClass()
class ServiceDevSetting extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private readonly devSettingsWriteMutex = new Semaphore(1);
  private environmentRestartTimer: ReturnType<typeof setTimeout> | undefined;
  private environmentRestartRequired = false;
  private readonly hardwarePathTests = new Map<
    string,
    { cancel?: () => void; cancelled: boolean }
  >();

  @backgroundMethod()
  async testHardwareDerivationPath(request: IHardwarePathTestRequest) {
    if (this.hardwarePathTests.has(request.testId)) {
      throw new OneKeyLocalError({
        key: ETranslations.feedback_hardware_is_busy,
      });
    }
    const operation: { cancel?: () => void; cancelled: boolean } = {
      cancelled: false,
    };
    this.hardwarePathTests.set(request.testId, operation);
    try {
      if (!(await devSettingsPersistAtom.get()).enabled) {
        throw new OneKeyLocalError({
          key: ETranslations.dev_hw_path_enable__msg,
        });
      }
      const { runHardwareDerivationPathTest } =
        await import('./ServiceDevSetting/hardwareDerivationPathTest');
      return await runHardwareDerivationPathTest({
        backgroundApi: this.backgroundApi,
        request,
        onCancelChange: (cancel) => {
          operation.cancel = cancel;
          if (operation.cancelled) cancel?.();
        },
      });
    } finally {
      this.hardwarePathTests.delete(request.testId);
    }
  }

  @backgroundMethod()
  async cancelHardwareDerivationPathTest(testId: string) {
    const operation = this.hardwarePathTests.get(testId);
    if (!operation) return;
    operation.cancelled = true;
    operation.cancel?.();
  }

  private async withOneKeyIdEnvironmentChange<T>(
    previous: IDevSettingsPersistAtom,
    next: IDevSettingsPersistAtom,
    update: () => Promise<T>,
  ) {
    const updateWithLiveActivity = async () => {
      if (!platformEnv.isNativeIOS) return update();
      const wasTracking = isStandardLiveActivityTestEndpoint(previous);
      const willTrack = isStandardLiveActivityTestEndpoint(next);
      if (wasTracking && !willTrack) {
        return this.backgroundApi.serviceLiveActivity.withTestEndpointDisabled(
          update,
        );
      }
      const result = await update();
      if (!wasTracking && willTrack) {
        void this.backgroundApi.serviceLiveActivity
          .resumeRemoteSubscriptions()
          .catch(() => undefined);
      }
      return result;
    };
    if (this.environmentRestartRequired) {
      // A failed restart must remain retryable even when the requested node
      // is already committed and no further environment change is needed.
      this.restartAfterOneKeyIdEnvironmentChange();
    }
    if (
      getOneKeyIdAuthConfigByDevSettings(previous).projectUrl ===
      getOneKeyIdAuthConfigByDevSettings(next).projectUrl
    ) {
      return updateWithLiveActivity();
    }
    // Resolve and execute logout while every service still uses the old node.
    const plan =
      await this.backgroundApi.serviceIdentityExit.prepareIdentityExit({
        type: 'logoutOneKeyId',
        scene: 'devSettings',
      });
    if (plan.status === 'blocked') {
      throw new OneKeyLocalError(plan.message);
    }
    if (plan.status === 'ready') {
      if (plan.confirmation.type !== 'normal') {
        throw new OneKeyLocalError(
          'Cannot switch nodes while OneKey ID is linked to a Keyless wallet. Manage the linked account before switching nodes.',
        );
      }
      const receipt =
        await this.backgroundApi.serviceIdentityExit.executeIdentityExit({
          planId: plan.planId,
          acknowledgement: 'oneKeyIdLogout',
        });
      if (receipt.status !== 'completed' || !receipt.oneKeyIdLoggedOut) {
        throw new OneKeyLocalError(
          'OneKey ID logout did not complete. Please try again.',
        );
      }
    }
    return identityLifecycleMutex.runExclusive(async () => {
      const [state, source, keylessWallet] = await Promise.all([
        this.backgroundApi.simpleDb.prime.getOneKeyIdAuthState(),
        this.backgroundApi.simpleDb.prime.getAuthSessionSource(),
        this.backgroundApi.serviceAccount.getIdentityManagedKeylessWalletCandidate(),
      ]);
      if (state !== 'loggedOut' || source) {
        throw new OneKeyLocalError(
          'OneKey ID changed during logout. Please try switching nodes again.',
        );
      }
      if (keylessWallet) {
        throw new OneKeyLocalError(
          'Keyless wallet changed during logout. Please try switching nodes again.',
        );
      }
      const { clearIdentityAuthSessionsForEnvironmentChange } =
        await import('./ServicePrime/primeAuthSessionAccess');
      await clearIdentityAuthSessionsForEnvironmentChange();
      this.environmentRestartRequired = true;
      try {
        // Keep notifications registered if validation or session cleanup
        // aborts. Unregister on the old node only once restart is guaranteed.
        await this.backgroundApi.serviceNotification
          .unregisterClient()
          .catch(() => undefined);
        const updated = await updateWithLiveActivity();
        // Invalidate login work that began after logout but before the node
        // switch. Identity commits serialize on this same lifecycle mutex.
        await this.backgroundApi.simpleDb.prime.bumpIdentityLifecycleRevision();
        return updated;
      } catch (error) {
        // Old login work still has a valid revision. Block its commits until
        // the scheduled restart recreates the services for the new node.
        markIdentityRecoveryFailed('devSettingsEnvironmentChange');
        throw error;
      } finally {
        // update() can commit settings before a later sync rejects, or roll
        // back after clearing sessions. Either way the runtime needs recovery.
        this.restartAfterOneKeyIdEnvironmentChange();
      }
    });
  }

  private restartAfterOneKeyIdEnvironmentChange() {
    // Let the settings RPC finish before restarting the owning bg runtime.
    clearTimeout(this.environmentRestartTimer);
    const restartTimer = setTimeout(() => {
      void this.devSettingsWriteMutex
        .runExclusive(async () => {
          if (this.environmentRestartTimer !== restartTimer) return;
          this.environmentRestartTimer = undefined;
          try {
            await this.backgroundApi.serviceApp.restartApp();
            this.environmentRestartRequired = false;
          } catch (error) {
            // Keep stale providers from committing identity changes until a
            // manual restart or a subsequent settings action retries recovery.
            markIdentityRecoveryFailed('devSettingsEnvironmentChange');
            console.error(
              'Failed to restart after OneKey ID environment change',
              error,
            );
            await this.backgroundApi.serviceApp.showToast({
              method: 'error',
              title: 'Restart required',
              message:
                'The authentication settings changed, but the app could not restart. Restart the app before using OneKey ID.',
            });
          }
        })
        .catch((error) => {
          console.error(
            'Failed to report the OneKey ID node restart error',
            error,
          );
        });
    }, 300);
    this.environmentRestartTimer = restartTimer;
  }

  private getExpectedNetworkThrottleEnabled(
    devSettings: IDevSettingsPersistAtom,
  ) {
    return getDevSettingsNetworkThrottleEnabled(devSettings, true);
  }

  async saveDevModeToSyncStorage() {
    const devSettings = await devSettingsPersistAtom.get();
    const networkThrottleEnabledForNativeSync = platformEnv.isNative
      ? this.getExpectedNetworkThrottleEnabled(devSettings)
      : false;
    await appStorage.syncStorage.set(
      EAppSyncStorageKeys.onekey_developer_mode_enabled,
      !!devSettings.enabled,
    );
    // Also write to the dedicated dev-setting MMKV instance for native code access
    await devSettingSyncStorage.set(
      EDevSettingSyncStorageKeys.onekey_developer_mode_enabled,
      !!devSettings.enabled,
    );
    await devSettingSyncStorage.set(
      EDevSettingSyncStorageKeys.onekey_native_network_throttle_enabled,
      networkThrottleEnabledForNativeSync,
    );
  }

  async syncCryptoSettings() {
    const devSettings = await devSettingsPersistAtom.get();
    appCrypto.pbkdf2.setPbkdf2NativeBackend(
      devSettings.enabled && devSettings.settings?.useFastPbkdf2NativeBackend
        ? 'react-native-fast-pbkdf2'
        : undefined,
    );
  }

  private async clearNetworkThrottleAfterDisableDevMode() {
    if (platformEnv.isDesktop) {
      const config =
        await globalThis.desktopApiProxy?.dev?.setNetworkThrottle?.({
          enabled: false,
          profile: 'slow4g',
        });
      if (config) {
        setNetworkThrottleRuntimeConfig({
          enabled: Boolean(config.enabled),
          profile: 'slow4g',
          latencyMs: NATIVE_SLOW_4G_LATENCY_MS,
        });
      } else {
        setNetworkThrottleRuntimeConfig({
          enabled: false,
          profile: 'slow4g',
          latencyMs: NATIVE_SLOW_4G_LATENCY_MS,
        });
      }
    }
    if (platformEnv.isNative) {
      const config = await nativeNetworkThrottle.setNetworkThrottle({
        enabled: false,
        profile: 'slow4g',
      });
      if (config.enabled) {
        throw new OneKeyLocalError('Failed to disable native network throttle');
      }
    }
  }

  private async applyNetworkThrottleAfterEnableDevMode() {
    const devSettings = await devSettingsPersistAtom.get();

    if (platformEnv.isDesktop) {
      const expectedEnabled =
        this.getExpectedNetworkThrottleEnabled(devSettings);
      const config =
        await globalThis.desktopApiProxy?.dev?.setNetworkThrottle?.({
          enabled: expectedEnabled,
          profile: 'slow4g',
        });
      if (!config) {
        throw new OneKeyLocalError('Failed to update desktop network throttle');
      }

      const actualEnabled = Boolean(config.enabled);
      setNetworkThrottleRuntimeConfig({
        enabled: actualEnabled,
        profile: 'slow4g',
        latencyMs: NATIVE_SLOW_4G_LATENCY_MS,
      });
      if (actualEnabled !== devSettings.settings?.networkThrottleEnabled) {
        await devSettingsPersistAtom.set((prev) => ({
          ...prev,
          settings: {
            ...prev.settings,
            networkThrottleEnabled: actualEnabled,
          },
        }));
        await this.saveDevModeToSyncStorage();
        await this.syncCryptoSettings();
      }
      return;
    }

    if (platformEnv.isNative) {
      const expectedEnabled =
        this.getExpectedNetworkThrottleEnabled(devSettings);
      const config = await nativeNetworkThrottle.setNetworkThrottle({
        enabled: expectedEnabled,
        profile: 'slow4g',
      });
      const actualEnabled = Boolean(config.enabled);
      if (actualEnabled !== expectedEnabled) {
        throw new OneKeyLocalError('Failed to update native network throttle');
      }

      if (actualEnabled !== devSettings.settings?.networkThrottleEnabled) {
        await devSettingsPersistAtom.set((prev) => ({
          ...prev,
          settings: {
            ...prev.settings,
            networkThrottleEnabled: actualEnabled,
          },
        }));
        await this.saveDevModeToSyncStorage();
        await this.syncCryptoSettings();
      }
    }
  }

  async syncNetworkThrottleSettings() {
    if (!platformEnv.isDesktop && !platformEnv.isNative) {
      return;
    }

    await this.saveDevModeToSyncStorage();

    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      await this.clearNetworkThrottleAfterDisableDevMode();
      return;
    }

    await this.applyNetworkThrottleAfterEnableDevMode();
  }

  async syncDesktopNetworkThrottleSettings() {
    await this.syncNetworkThrottleSettings();
  }

  @backgroundMethod()
  public async switchDevMode(isOpen: boolean) {
    return this.devSettingsWriteMutex.runExclusive(async () => {
      const previous = await devSettingsPersistAtom.get();
      return this.withOneKeyIdEnvironmentChange(
        previous,
        {
          enabled: isOpen,
          settings: isOpen ? previous.settings : {},
        },
        () => this.switchDevModeInternal(isOpen),
      );
    });
  }

  private setDevSettingsWithCloudClockScope(
    update: (previous: IDevSettingsPersistAtom) => IDevSettingsPersistAtom,
  ) {
    return devSettingsPersistAtom.set((previous) => {
      const next = update(previous);
      // Web Embed selects endpoints from its startup configuration, not
      // the developer-settings atom.
      if (platformEnv.isWebEmbed) return next;
      const getScope = (settings: IDevSettingsPersistAtom) => {
        const endpoints = getEndpointsMapByDevSettings(settings);
        const getCustomEndpoint = (serviceName: EServiceEndpointEnum) =>
          platformEnv.isDev && settings.enabled
            ? settings.settings?.customApiEndpoints?.find(
                (row) => row.enabled && row.serviceModule === serviceName,
              )?.api
            : undefined;
        return {
          wallet:
            getCustomEndpoint(EServiceEndpointEnum.Wallet) ?? endpoints.wallet,
          prime:
            getCustomEndpoint(EServiceEndpointEnum.Prime) ?? endpoints.prime,
        };
      };
      const before = getScope(previous);
      const after = getScope(next);
      if (before.wallet !== after.wallet || before.prime !== after.prime) {
        // Invalidate at the setting mutation, not at the next health response
        // or at the runtime restart scheduled after this RPC completes.
        systemTimeUtils.invalidateColdCloudActionTime();
      }
      return next;
    });
  }

  private async switchDevModeInternal(isOpen: boolean) {
    const previousDevSettings = await devSettingsPersistAtom.get();
    if (isOpen) {
      await this.setDevSettingsWithCloudClockScope((prev) => ({
        enabled: true,
        settings: {
          ...prev.settings,
          ...(platformEnv.isDesktop || platformEnv.isNative
            ? { networkThrottleEnabled: true }
            : undefined),
        },
      }));
      try {
        await this.saveDevModeToSyncStorage();
        await this.syncCryptoSettings();
        await this.applyNetworkThrottleAfterEnableDevMode();
      } catch (error) {
        await this.setDevSettingsWithCloudClockScope(() => previousDevSettings);
        await this.saveDevModeToSyncStorage().catch(() => undefined);
        await this.syncCryptoSettings();
        throw error;
      }
      return;
    }

    await this.setDevSettingsWithCloudClockScope(() => ({
      enabled: false,
      settings: {},
    }));
    let previousUsePreReleaseConfig = false;
    await this.enqueueFirmwareUpdateDevSettingsWrite((prev) => {
      previousUsePreReleaseConfig = prev.usePreReleaseConfig;
      return {
        ...prev,
        usePreReleaseConfig: false,
      };
    });

    try {
      await this.saveDevModeToSyncStorage();
      await this.syncCryptoSettings();
      await this.clearNetworkThrottleAfterDisableDevMode();
    } catch (error) {
      await this.setDevSettingsWithCloudClockScope(() => previousDevSettings);
      await this.enqueueFirmwareUpdateDevSettingsWrite((prev) => ({
        ...prev,
        usePreReleaseConfig: previousUsePreReleaseConfig,
      }));
      await this.saveDevModeToSyncStorage().catch(() => undefined);
      await this.syncCryptoSettings();
      throw error;
    }
  }

  @backgroundMethod()
  public async updateDevSetting(
    name: IDevSettingsKeys,
    value: IDevSettings[IDevSettingsKeys],
  ): Promise<IDevSettings[IDevSettingsKeys] | boolean> {
    return this.devSettingsWriteMutex.runExclusive(async () => {
      const previous = await devSettingsPersistAtom.get();
      if (
        (platformEnv.isDesktop || platformEnv.isNative) &&
        name === 'networkThrottleEnabled' &&
        !previous.enabled
      ) {
        return false;
      }
      return this.withOneKeyIdEnvironmentChange(
        previous,
        {
          enabled: true,
          settings: { ...previous.settings, [name]: value },
        },
        () => this.updateDevSettingInternal(name, value),
      );
    });
  }

  private async updateDevSettingInternal(
    name: IDevSettingsKeys,
    value: IDevSettings[IDevSettingsKeys],
  ): Promise<IDevSettings[IDevSettingsKeys] | boolean> {
    const previousDevSettings = await devSettingsPersistAtom.get();
    const updatePersistedDevSetting = async (
      nextValue: IDevSettings[IDevSettingsKeys],
    ) => {
      await this.setDevSettingsWithCloudClockScope((prev) => ({
        enabled: true,
        settings: {
          ...prev.settings,
          [name]: nextValue,
        },
      }));
      await this.saveDevModeToSyncStorage();
      await this.syncCryptoSettings();
    };

    if (
      (platformEnv.isDesktop || platformEnv.isNative) &&
      name === 'networkThrottleEnabled'
    ) {
      if (!previousDevSettings.enabled) {
        return false;
      }
      try {
        await updatePersistedDevSetting(Boolean(value));
        await this.applyNetworkThrottleAfterEnableDevMode();
        const devSettings = await devSettingsPersistAtom.get();
        return this.getExpectedNetworkThrottleEnabled(devSettings);
      } catch (error) {
        await devSettingsPersistAtom.set(() => previousDevSettings);
        await this.saveDevModeToSyncStorage();
        await this.syncCryptoSettings();
        if (platformEnv.isDesktop) {
          await globalThis.desktopApiProxy?.dev
            ?.setNetworkThrottle?.({
              enabled:
                this.getExpectedNetworkThrottleEnabled(previousDevSettings),
              profile: 'slow4g',
            })
            .catch(() => undefined);
        }
        if (platformEnv.isNative) {
          await nativeNetworkThrottle
            .setNetworkThrottle({
              enabled:
                this.getExpectedNetworkThrottleEnabled(previousDevSettings),
              profile: 'slow4g',
            })
            .catch(() => undefined);
        }
        throw error;
      }
    }

    await updatePersistedDevSetting(value);
    return value;
  }

  @backgroundMethod()
  public async getDevSetting(): Promise<IDevSettingsPersistAtom> {
    return devSettingsPersistAtom.get();
  }

  @backgroundMethod()
  public async getFirmwareUpdateDevSettings<
    T extends IFirmwareUpdateDevSettingsKeys,
  >(key: T): Promise<IFirmwareUpdateDevSettings[T] | undefined> {
    return getGatedFirmwareUpdateDevSetting(key);
  }

  @backgroundMethod()
  public async getFirmwareUpdateDevSettingsSnapshot(): Promise<
    IFirmwareUpdateDevSettings | undefined
  > {
    const dev = await devSettingsPersistAtom.get();
    if (!dev.enabled) {
      return undefined;
    }
    return firmwareUpdateDevSettingsPersistAtom.get();
  }

  private firmwareUpdateDevSettingsWrite: Promise<void> = Promise.resolve();

  private enqueueFirmwareUpdateDevSettingsWrite(
    updater: (prev: IFirmwareUpdateDevSettings) => IFirmwareUpdateDevSettings,
  ) {
    const run = this.firmwareUpdateDevSettingsWrite
      .catch(() => undefined)
      .then(() => firmwareUpdateDevSettingsPersistAtom.set(updater));
    this.firmwareUpdateDevSettingsWrite = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  @backgroundMethod()
  public async updateFirmwareUpdateDevSettings(
    values: Partial<IFirmwareUpdateDevSettings>,
  ) {
    await this.enqueueFirmwareUpdateDevSettingsWrite((prev) => ({
      ...prev,
      ...values,
    }));
  }

  @backgroundMethod()
  public async togglePro2FirmwareForceTarget({
    enabled,
    mode,
    target,
  }: {
    enabled: boolean;
    mode: IPro2FirmwareForceTargetMode;
    target: IPro2FirmwareUpdateTarget;
  }) {
    await this.enqueueFirmwareUpdateDevSettingsWrite((prev) => ({
      ...prev,
      ...applyPro2FirmwareForceTargetChange({
        enabled,
        mode,
        onceTargets: prev.pro2ForceUpdateOnceTargets ?? [],
        target,
        targets: prev.pro2ForceUpdateTargets ?? [],
      }),
    }));
  }

  @backgroundMethod()
  public async resetPro2FirmwareForceTargets() {
    await this.enqueueFirmwareUpdateDevSettingsWrite((prev) => ({
      ...prev,
      pro2ForceUpdateOnceTargets: [],
      pro2ForceUpdateTargets: [],
    }));
  }

  @backgroundMethod()
  public async isSkipBundleGPGVerificationAllowed(): Promise<boolean> {
    // desktop keeps env-gated behavior in main process; native uses module API.
    // UI/background should use a unified capability check from BundleUpdate.
    return BundleUpdate.isSkipGpgVerificationAllowed().catch(() => false);
  }

  @backgroundMethod()
  public async setSkipBundleGPGVerification(enabled: boolean) {
    if (!(await this.isSkipBundleGPGVerificationAllowed())) {
      return;
    }
    await devSettingSyncStorage.set(
      EDevSettingSyncStorageKeys.onekey_bundle_skip_gpg_verification,
      enabled,
    );
  }

  @backgroundMethod()
  public async getSkipBundleGPGVerification(): Promise<boolean> {
    if (!(await this.isSkipBundleGPGVerificationAllowed())) {
      return false;
    }
    return (
      devSettingSyncStorage.getBoolean(
        EDevSettingSyncStorageKeys.onekey_bundle_skip_gpg_verification,
      ) ?? false
    );
  }

  @backgroundMethod()
  public async initAnalytics() {
    const devSettings = await this.getDevSetting();
    const instanceId = await this.backgroundApi.serviceSetting.getInstanceId();
    analytics.init({
      instanceId,
      baseURL: buildServiceEndpoint({
        serviceName: EServiceEndpointEnum.Utility,
        env: devSettings.settings?.enableTestEndpoint ? 'test' : 'prod',
      }),
      enableAnalyticsInDev:
        devSettings.enabled && devSettings.settings?.enableAnalyticsRequest,
    });
  }

  @backgroundMethod()
  public async testHardwareCipherKeyValue(params: {
    connectId: string;
    key: string;
  }) {
    if (!(await devSettingsPersistAtom.get()).enabled) {
      throw new OneKeyLocalError('Developer mode is required.');
    }
    const { testHardwareCipherKeyValue } =
      await import('./hardwareCipherKeyValueTest');
    return testHardwareCipherKeyValue(this.backgroundApi, params);
  }

  @backgroundMethod()
  public async testHardwareEip712(params: IHardwareEip712TestParams) {
    if (!(await devSettingsPersistAtom.get()).enabled) {
      throw new OneKeyLocalError('Developer mode is required.');
    }
    const { testHardwareEip712 } = await import('./hardwareEip712Test');
    return testHardwareEip712(this.backgroundApi, params);
  }

  @backgroundMethod()
  public async runSesHardenRuntimeChecks() {
    if (
      !platformEnv.isNative ||
      !(await devSettingsPersistAtom.get()).enabled
    ) {
      throw new OneKeyLocalError('Native developer mode is required.');
    }
    const { buildSesRuntimeCheckReport } =
      await import('@onekeyhq/shared/src/security/sesHarden/runtimeCheck');
    return buildSesRuntimeCheckReport();
  }

  // ---- AsyncStorage dual-runtime write-clobber test helpers (dev only) ----
  //
  // Runtime model: in native production the app runs two isolated JS runtimes
  // (`main` UI + `background`) in one native process. On iOS they share the
  // AsyncStorage disk files/manifest but keep per-runtime native manifest
  // caches. The write forwarder (setupMainThreadBackgroundRunner) makes `bg`
  // the single writer so a stale `main`-local manifest can no longer clobber
  // `bg`-written keys.
  //
  // These methods always execute inside the `bg` runtime (they are reached via
  // backgroundApiProxy RPC), so `appStorage` here is the bg-local instance and
  // its writes are genuine bg-origin writes — exactly the side that used to get
  // clobbered. The UI test button (AsyncStorageDevSettings) drives these
  // concurrently with `main`-origin writes to verify no key is dropped.
  //
  // Safety boundary: every key MUST carry the fixed test prefix, so this
  // dev-only RPC can never read or mutate real storage keys.
  private static readonly ASYNC_STORAGE_TEST_KEY_PREFIX =
    '$$test_async_storage_concurrent/';

  private assertAsyncStorageTestKeys(keys: string[]) {
    for (const key of keys) {
      if (!key.startsWith(ServiceDevSetting.ASYNC_STORAGE_TEST_KEY_PREFIX)) {
        throw new OneKeyLocalError(
          `AsyncStorage dev test key must start with "${ServiceDevSetting.ASYNC_STORAGE_TEST_KEY_PREFIX}", got: ${key}`,
        );
      }
    }
  }

  @backgroundMethod()
  public async demoAsyncStorageBgMultiSet(
    keyValuePairs: [string, string][],
  ): Promise<void> {
    this.assertAsyncStorageTestKeys(keyValuePairs.map(([key]) => key));
    // bg-local write (bg runtime is not the forwarder's main runtime, so this
    // stays local and lands on the shared iOS AsyncStorage disk manifest).
    await appStorage.multiSet(keyValuePairs);
  }

  @backgroundMethod()
  public async demoAsyncStorageBgMultiGet(
    keys: string[],
  ): Promise<[string, string | null][]> {
    this.assertAsyncStorageTestKeys(keys);
    const result = await appStorage.multiGet(keys);
    return result.map(
      ([key, value]) => [key, value ?? null] as [string, string | null],
    );
  }

  @backgroundMethod()
  public async demoAsyncStorageBgMultiRemove(keys: string[]): Promise<void> {
    this.assertAsyncStorageTestKeys(keys);
    await appStorage.multiRemove(keys);
  }

  @backgroundMethod()
  async armRecoveryFaultSimulation(): Promise<void> {
    if (!(await this.isDevModeEnabled())) {
      throw new OneKeyLocalError('Fault simulation requires developer mode');
    }
    resetUtils.checkNotInResetting();
    await armAppRecoveryTestFaults([
      'hdWalletIdOccupied',
      'resetRemoteTimeout',
    ]);
  }

  @backgroundMethodForDev()
  async simulateLocalBackupManualRestore(
    _params: IBackgroundMethodWithDevOnlyPassword,
  ): Promise<void> {
    if (!(await this.isDevModeEnabled())) {
      throw new OneKeyLocalError(
        'Local backup manual restore simulation requires developer mode',
      );
    }
    if (
      !(
        platformEnv.isExtension ||
        platformEnv.isDesktop ||
        platformEnv.isWeb
      ) ||
      platformEnv.isWebDappMode
    ) {
      throw new OneKeyLocalError(
        'Local backup manual restore simulation is only supported on Web/Extension/Desktop',
      );
    }
    const runtimeEnvironment = await travelModeManager.getRuntimeEnvironment();
    if (runtimeEnvironment.profile.kind === 'travel-mode') {
      throw new OneKeyLocalError(
        'Local backup manual restore simulation is unavailable in Travel Mode',
      );
    }
    resetUtils.checkNotInResetting();

    await runWithAppResetLock(async () => {
      if (await readAppResetMarker()) {
        throw new OneKeyLocalError(
          'Cannot simulate local backup restore while an app reset is pending',
        );
      }

      const nativeDb = (await this.backgroundApi.localDb
        .readyDb) as Partial<IndexedDBAgent>;
      const accountBucket = nativeDb?.buckets?.[EIndexedDBBucketNames.account];
      const backupAccountBucket =
        nativeDb?.buckets?.[EIndexedDBBucketNames.backupAccount];
      if (!accountBucket || !backupAccountBucket) {
        throw new OneKeyLocalError('IndexedDB buckets are not initialized');
      }

      const [
        cloudSyncItems,
        accounts,
        liveCredentials,
        devices,
        wallets,
        indexedAccounts,
        contexts,
      ] = await Promise.all([
        accountBucket.getAll(ELocalDBStoreNames.CloudSyncItem),
        accountBucket.getAll(ELocalDBStoreNames.Account),
        accountBucket.getAll(ELocalDBStoreNames.Credential),
        accountBucket.getAll(ELocalDBStoreNames.Device),
        accountBucket.getAll(ELocalDBStoreNames.Wallet),
        accountBucket.getAll(ELocalDBStoreNames.IndexedAccount),
        accountBucket.getAll(ELocalDBStoreNames.Context),
      ]);
      const liveContext = contexts.find((c) => c.id === DB_MAIN_CONTEXT_ID);
      if (
        devices.length === 0 &&
        wallets.length <= 3 &&
        liveCredentials.length === 0 &&
        accounts.length === 0 &&
        indexedAccounts.length === 0
      ) {
        throw new OneKeyLocalError(
          'Primary wallet database is already empty; create or import a wallet first.',
        );
      }

      const expectedLiveFingerprint = stringUtils.stableStringify([
        cloudSyncItems,
        accounts,
        liveCredentials,
        devices,
        wallets,
        indexedAccounts,
        contexts,
      ]);
      const storeNames =
        INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account];

      const liveNonAgentCredentialIds = new Set(
        liveCredentials
          .map((c) => c.id)
          .filter(
            (id) =>
              !accountUtils.isHyperLiquidAgentCredentialId({
                credentialId: id,
              }),
          ),
      );

      const backupTx = await backupAccountBucket.transactionAsync(
        storeNames,
        'readwrite',
      );
      const existingBackupCredentials = await backupTx
        .objectStore(ELocalDBStoreNames.Credential)
        .getAll();
      const hasBackupOnlyCredential = existingBackupCredentials.some(
        (c) =>
          !accountUtils.isHyperLiquidAgentCredentialId({
            credentialId: c.id,
          }) && !liveNonAgentCredentialIds.has(c.id),
      );
      if (hasBackupOnlyCredential) {
        backupTx.abort();
        void backupTx.done.catch(() => undefined);
        throw new OneKeyLocalError(
          'Existing backup contains credentials not present in the live database; restore or clear them before running simulation.',
        );
      }
      await Promise.all(
        storeNames.map((storeName) => backupTx.objectStore(storeName)?.clear()),
      );
      try {
        await migrateAccountBucketRecords({
          tx: backupTx,
          records: {
            cloudSyncItem: cloudSyncItems,
            context: contexts,
            credential: liveCredentials.filter(
              (c) =>
                !accountUtils.isHyperLiquidAgentCredentialId({
                  credentialId: c.id,
                }),
            ),
            device: devices,
            indexedAccount: indexedAccounts,
            wallet: wallets,
            account: accounts,
          },
          strict: true,
        });
      } catch (backupWriteError) {
        try {
          backupTx.abort();
        } catch {
          // Transaction may already be aborted or inactive.
        }
        void backupTx.done.catch(() => undefined);
        throw backupWriteError;
      }
      await backupTx.done;

      // Overwrite saved dapp approvals with an empty record instead of deleting
      // the row, so clearing the last SimpleDB row cannot trigger a legacy
      // WebStorage re-import on restart.
      await this.backgroundApi.simpleDb.dappConnection.setRawData({
        data: {
          injectedProvider: {},
          walletConnect: {},
        },
      });

      const clearTx = await accountBucket.transactionAsync(
        storeNames,
        'readwrite',
        { allowWhenStorageFull: true },
      );
      const txSnapshot = await Promise.all([
        clearTx.objectStore(ELocalDBStoreNames.CloudSyncItem).getAll(),
        clearTx.objectStore(ELocalDBStoreNames.Account).getAll(),
        clearTx.objectStore(ELocalDBStoreNames.Credential).getAll(),
        clearTx.objectStore(ELocalDBStoreNames.Device).getAll(),
        clearTx.objectStore(ELocalDBStoreNames.Wallet).getAll(),
        clearTx.objectStore(ELocalDBStoreNames.IndexedAccount).getAll(),
        clearTx.objectStore(ELocalDBStoreNames.Context).getAll(),
      ]);
      if (stringUtils.stableStringify(txSnapshot) !== expectedLiveFingerprint) {
        clearTx.abort();
        void clearTx.done.catch(() => undefined);
        throw new OneKeyLocalError(
          'Primary wallet database changed during backup snapshot; simulation aborted.',
        );
      }

      await Promise.all(
        storeNames.map((storeName) => clearTx.objectStore(storeName)?.clear()),
      );
      await Promise.all([
        clearTx.objectStore(ELocalDBStoreNames.Context).put({
          id: DB_MAIN_CONTEXT_ID,
          nextHD: 1,
          nextWalletNo: 1,
          verifyString: DEFAULT_VERIFY_STRING,
          localSecretEnvelopeCredentialMigrated: false,
          localSecretEnvelopeCredentialMigratedTargetVersion: 0,
          localSecretEnvelopeCredentialMigrationLastScannedCredentialId: '',
          backupUUID: generateUUID(),
          nextSignatureMessageId: liveContext?.nextSignatureMessageId ?? 1,
          nextSignatureTransactionId:
            liveContext?.nextSignatureTransactionId ?? 1,
          nextConnectedSiteId: liveContext?.nextConnectedSiteId ?? 1,
        }),
        ...(
          [
            WALLET_TYPE_IMPORTED,
            WALLET_TYPE_WATCHING,
            WALLET_TYPE_EXTERNAL,
          ] as const
        ).map((walletId) =>
          clearTx.objectStore(ELocalDBStoreNames.Wallet).put(
            this.backgroundApi.localDb.buildSingletonWalletRecord({
              walletId,
            }),
          ),
        ),
      ]);
      await clearTx.done;

      await writeWalletMigrationBlock(
        'dev-simulate-local-backup-manual-restore',
      );
      await this.backgroundApi.servicePassword.checkPasswordSet();
      await this.backgroundApi.serviceOnboarding.isOnboardingDone();
      await this.backgroundApi.serviceApp.restartApp({
        mode: EAppRestartMode.All,
        reason: 'serviceDevSetting.simulateLocalBackupManualRestore',
      });
    });
  }

  @backgroundMethod()
  public async simulateRealAppStorageMissingMarker(confirmation: string) {
    if (
      !platformEnv.isNativeBackgroundThread ||
      !(await devSettingsPersistAtom.get()).enabled
    ) {
      throw new OneKeyLocalError(
        'Real marker simulation requires native background runtime and developer mode',
      );
    }
    const { simulateNativeAppStorageMissingMarker } =
      await import('@onekeyhq/shared/src/storage/nativeStorageExecutor');
    return simulateNativeAppStorageMissingMarker(confirmation);
  }

  @backgroundMethod()
  public async nativeStorageRecoveryTest(
    request: INativeStorageRecoveryTestRequest,
  ): Promise<INativeStorageRecoveryTestResult> {
    if (
      !platformEnv.isNativeBackgroundThread ||
      !(await devSettingsPersistAtom.get()).enabled
    ) {
      throw new OneKeyLocalError(
        'Storage recovery tests require native background runtime and developer mode',
      );
    }
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: async () => {
        const { runNativeStorageRecoveryTest } =
          await import('./ServiceDevSetting/nativeStorageRecoveryTest');
        return runNativeStorageRecoveryTest(request);
      },
      onBlocked: () => {
        throw new OneKeyLocalError(
          'Storage recovery tests are unavailable in this runtime profile',
        );
      },
    });
  }
}

export default ServiceDevSetting;
