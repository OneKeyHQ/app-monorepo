import { Semaphore } from 'async-mutex';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  isAvailable,
  logoutFromGoogleDrive,
} from '@onekeyhq/shared/src/cloudfs';
import { PRIME_WEB_PURCHASE_LINK_PRODUCTION } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { reportDesktopIndexedDbStartupFault } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import { appRestart } from '@onekeyhq/shared/src/modules3rdParty/appRestart';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import { resetIntercomVisitorStorage } from '@onekeyhq/shared/src/modules3rdParty/intercom/visitorStorage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { flushAvailabilitySnapshotOnHidden } from '@onekeyhq/shared/src/request/availabilityAggregator';
import {
  ERootRoutes,
  ETabHomeRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import appStorage, {
  storageHub,
} from '@onekeyhq/shared/src/storage/appStorage';
import { INDEXED_DB_CRYPTO_KEY_DB_NAME } from '@onekeyhq/shared/src/storage/indexedDbCryptoKeyStore';
import secureStorageInstance from '@onekeyhq/shared/src/storage/instance/secureStorageInstance';
import type { IOpenUrlRouteInfo } from '@onekeyhq/shared/src/utils/extUtils';
import extUtils from '@onekeyhq/shared/src/utils/extUtils';
import { resetFirstLaunchState } from '@onekeyhq/shared/src/utils/freshInstallDetector';
import { storeExtensionTokenPreview } from '@onekeyhq/shared/src/utils/marketTokenPreviewRoute';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';
import type {
  IPrimeWebCheckoutExtensionContext,
  IPrimeWebCheckoutOpenOptions,
  IPrimeWebCheckoutPendingSession,
} from '@onekeyhq/shared/types/prime/primeTypes';

import { INDEXED_DB_NAME, LEGACY_INDEXED_DB_NAME } from '../dbs/local/consts';
import localDb from '../dbs/local/localDb';
import {
  DEFAULT_SECURE_STORAGE_LSE_GLOBAL_KEY_REF,
  deleteMmkvProfileKeyForLocalSecretEnvelope,
  localSecretEnvelopeService,
} from '../dbs/local/localSecretEnvelope';
import { EIndexedDBBucketNames } from '../dbs/local/types';
import { getSimpleDbEntityKey } from '../dbs/simple/base/simpleDbFacadeCompatibility';
import simpleDb from '../dbs/simple/simpleDb';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { v4appStorage } from '../migrations/v4ToV5Migration/v4appStorage';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import v4dbHubs from '../migrations/v4ToV5Migration/v4dbHubs';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { V4_INDEXED_DB_NAME } from '../migrations/v4ToV5Migration/v4local/v4localDBConsts';
import { appIsLocked } from '../states/jotai/atoms';
import { devSettingsPersistAtom } from '../states/jotai/atoms/devSettings';

import {
  APP_RESET_CONTROL_NAME,
  beginAppResetSummary,
  broadcastAppReset,
  finishAppResetMarker,
  listenForAppReset,
  readAppResetMarker,
  readWalletConnectResetState,
  recordDesktopWalletErasure,
  runWithAppResetLock,
  saveAppResetSummary,
  unblockWalletMigrationAfterReset,
  writeAppResetMarker,
  writeAppResetPrivacyCleanup,
} from './appResetState';
import { takeRecoveryTestFault } from './recoveryTestFaults';
import ServiceBase from './ServiceBase';
import { RecoveryCacheErasureError } from './ServiceCloudBackupV2/RecoveryCacheErasureError';
import { markIdentityRecoveryFailed } from './ServiceIdentityExit/identityLifecycleMutex';
import { biologyAuthUtils } from './ServicePassword/biologyAuthUtils';
import { beginSupabaseAuthAppReset } from './ServicePrime/primeAuthSessionAccess';
import {
  clearWalletConnectStorageForReset,
  walletConnectStorageResetFence,
} from './ServiceWalletConnect/walletConnectStorageReset';

import type { IAppResetMarker } from './appResetState';
import type { ISimpleDBAppStatus } from '../dbs/simple/entity/SimpleDbEntityAppStatus';

const RESET_REMOTE_DEADLINE_MS = 10_000;
const RESET_LOCAL_STAGE_DEADLINE_MS = 15_000;
const RESET_OPTIONAL_CLEANUP_DEADLINE_MS = 1000;
const RESET_INDEXEDDB_SWEEP_DEADLINE_MS = 5000;
const RESET_DATABASE_DELETE_WINDOW_MS = 3000;
const RESET_RECOVERY_STAGE_DEADLINE_MS = 30_000;
const LIVE_ACTIVITY_RESET_TIMEOUT_MS = 3000;
const WALLET_CONNECT_INDEXED_DB_NAME = 'WALLET_CONNECT_V2_INDEXED_DB';
const WORKBOX_EXPIRATION_INDEXED_DB_NAME = 'workbox-expiration';
const UI_SNAPSHOT_DATABASE = 'onekey-ui-snapshot';
const BROWSER_LOG_DATABASE = 'OneKeyDiagnosticLogs';
const V5_WALLET_BUCKETS = new Set<string>(Object.values(EIndexedDBBucketNames));
const WALLET_CREDENTIAL_BUCKETS = [
  EIndexedDBBucketNames.account,
  EIndexedDBBucketNames.backupAccount,
];
const SIMPLE_DB_BUCKET = 'simple-db_onekey-bucket';
const SIMPLE_DB_NAME = 'OneKeySimpleDB';
const SIMPLE_DB_LEGACY_NAME = 'OneKeyStorage';
const SIMPLE_DB_CREDENTIALS = {
  storeName: 'keyvaluepairs',
  keys: resetUtils.simpleDbCredentialEntities.map(getSimpleDbEntityKey),
};
const V5_WALLET_DATABASES = Object.values(EIndexedDBBucketNames).map(
  INDEXED_DB_NAME,
);
const WALLET_DATABASES = new Set([
  V4_INDEXED_DB_NAME,
  LEGACY_INDEXED_DB_NAME,
  ...V5_WALLET_DATABASES,
]);
const CREDENTIAL_INDEXED_DATABASES = [
  {
    name: INDEXED_DB_CRYPTO_KEY_DB_NAME,
    stage: 'cryptoKeyIndexedDB',
  },
  {
    name: WALLET_CONNECT_INDEXED_DB_NAME,
    stage: 'walletConnectIndexedDB',
  },
] as const;
const REQUIRED_INDEXED_DATABASES = new Set<string>([
  ...WALLET_DATABASES,
  ...CREDENTIAL_INDEXED_DATABASES.map(({ name }) => name),
]);

type IResetStageLogger = (
  stage: string,
  event: string,
  details?: { elapsedMs?: number; deadlineMs?: number; detail?: string },
) => void;

type IResetStageOptions = {
  timeoutMs?: number;
  deadline?: number;
  rejoinPending?: boolean;
};

const resetStageErrorDetails = new WeakMap<Error, string>();

function resetRetryMessage(message: string, detail?: string) {
  return `${message}${detail ? `: ${detail}` : ''}. Retry Reset App.`;
}

function createResetStageError(
  message: string,
  stageDetail: string,
): OneKeyLocalError {
  const error = new OneKeyLocalError(message);
  resetStageErrorDetails.set(error, stageDetail);
  return error;
}

type IExtensionPrimeWebCheckoutParams = Pick<
  IPrimeWebCheckoutPendingSession,
  'onekeyUserId' | 'checkoutId'
> &
  IPrimeWebCheckoutOpenOptions & {
    initiator: Pick<
      IPrimeWebCheckoutExtensionContext,
      'initiatorKind' | 'initiatorTabId' | 'initiatorWindowId'
    >;
  };

type IExtensionPrimeWebCheckoutContext = {
  params: IExtensionPrimeWebCheckoutParams;
  session: IPrimeWebCheckoutPendingSession;
  browserSessionId: string;
  extension: IPrimeWebCheckoutExtensionContext | undefined;
};

// Only the background owns this critical section; extension UIs have separate
// heaps. Persist the chosen tab before letting another surface look it up.
const extensionPrimeWebCheckoutTabMutex = new Semaphore(1);

function getExtensionCheckoutTab(tabId: number) {
  return new Promise<chrome.tabs.Tab | undefined>((resolve) => {
    chrome.tabs.get(tabId, (tab) => {
      void chrome.runtime.lastError;
      resolve(tab);
    });
  });
}

function isMatchingCheckoutPageUrl(
  url: string | undefined,
  checkoutUrl: string,
) {
  if (!url) {
    return false;
  }
  try {
    const current = new URL(url);
    const expected = new URL(checkoutUrl);
    // Keep all payment parameters, including duplicate values. Prefill and
    // attribution may differ without changing the identity of the payment.
    for (const candidate of [current, expected]) {
      for (const key of Array.from(candidate.searchParams.keys())) {
        if (key === 'email' || key.startsWith('utm_')) {
          candidate.searchParams.delete(key);
        }
      }
      candidate.searchParams.sort();
    }
    return (
      !current.username &&
      !current.password &&
      current.origin ===
        new URL(PRIME_WEB_PURCHASE_LINK_PRODUCTION.baseUrl).origin &&
      current.origin === expected.origin &&
      current.pathname === expected.pathname &&
      current.searchParams.toString() === expected.searchParams.toString()
    );
  } catch {
    return false;
  }
}

@backgroundClass()
class ServiceApp extends ServiceBase {
  unlockJobIds: string[] = [];

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  async getEndpointInfo({ name }: { name: EServiceEndpointEnum }) {
    return this.getClientEndpointInfo(name);
  }

  /** Relayed by the main runtime: the native bg runtime gets no AppState events. */
  @backgroundMethod()
  async flushAvailabilitySnapshotOnHidden() {
    flushAvailabilitySnapshotOnHidden();
  }

  @backgroundMethod()
  async restartApp(opts: { mode?: EAppRestartMode; reason?: string } = {}) {
    // restartApp() MUST be called from background in Ext, UI reload will close
    // whole Browser. The platform-specific routing (desktopApi reload,
    // chrome.runtime.reload, location.reload, BackgroundThread.restart for
    // native) lives inside `appRestart` so this method stays uniform.
    await appRestart({
      mode: opts.mode ?? EAppRestartMode.All,
      reason: opts.reason ?? 'serviceApp.restartApp',
    });
  }

  private async resetNativeLocalSecretEnvelopeKeys() {
    if (!platformEnv.isNative) return;

    const results = await Promise.allSettled([
      deleteMmkvProfileKeyForLocalSecretEnvelope(),
      secureStorageInstance.removeSecureItem(
        DEFAULT_SECURE_STORAGE_LSE_GLOBAL_KEY_REF,
      ),
    ]);
    localSecretEnvelopeService.clearCapabilityCache();
    if (results.some((result) => result.status === 'rejected')) {
      throw new OneKeyLocalError('Native wallet encryption key erasure failed');
    }
  }

  private async resetData(
    log: IResetStageLogger = () => {},
    failedStages = new Map<string, unknown>(),
    walletErasure?: { operationId: string; explicitRetry: boolean },
  ) {
    const runCleanup = (
      stage: string,
      task: () => unknown,
      options?: IResetStageOptions,
    ) => this.runResetCleanup(log, failedStages, stage, task, options);
    if (!this.completedResetCleanups.has('logPersistence')) {
      await this.runOptionalResetCleanup(log, 'logPersistence', async () => {
        await this.backgroundApi.serviceLogger.stopPersistenceForReset(
          true,
          false,
        );
        this.completedResetCleanups.add('logPersistence');
      });
    }

    // Client-scanned chains keep state in their own databases, outside every store cleared below; failures
    // come back as networks to retry and must not take App Reset down.
    let privacyChainDropFailed: string[] | null = null;
    try {
      privacyChainDropFailed = await this.runResetStage(
        log,
        'privacyChain',
        () => this.backgroundApi.servicePrivacyChain.dropAllLocalWalletData(),
      );
    } catch {
      console.error('servicePrivacyChain.dropAllLocalWalletData() error');
    }
    defaultLogger.setting.page.clearDataStep('privacyChain-dropLocalData');
    // The old host records may be the only evidence of an unfinished wipe.
    await this.markPrivacyResetFailures(log, privacyChainDropFailed);

    // The Binance deposit session key sits in secure storage, which no stage
    // below clears, under a name kept in secure storage as well. It goes
    // before app storage, which holds the session that names the current
    // key. Wallet erasure continues if this fails, but the reset does not
    // pass: a retry finds the key through the name that was kept and erases
    // it.
    await runCleanup('binanceDeposit', () =>
      this.backgroundApi.serviceBinanceDeposit.eraseForReset(),
    );

    if (platformEnv.isNative) {
      try {
        await this.runResetStage(
          log,
          'supportVisitor',
          resetIntercomVisitorStorage,
        );
      } catch {
        // The general app-storage clear below also revokes a visitor reference
        // if secure-store cleanup fails. Wallet erasure must still continue.
        defaultLogger.app.error.log('Support visitor storage reset failed');
      }
    }

    if (platformEnv.isNative) {
      await runCleanup('earnStorage', async () => {
        const { resetNativeEarnStorageForAppReset } =
          await import('../dbs/simple/base/nativeEarnStorage');
        await resetNativeEarnStorageForAppReset();
      });
    }
    await runCleanup('tableStores', async () => {
      const { clearAllTableStoresForAppReset } =
        await import('../dbs/simple/tableStore/createTableStore');
      await clearAllTableStoresForAppReset();
    });
    await runCleanup('mapStores', async () => {
      const { clearAllMapStoresForAppReset } =
        await import('../dbs/simple/mapStore/createMapStore');
      await clearAllMapStoresForAppReset();
    });
    // Preserve AppStorage and its recovery marker if the preview file
    // could not be erased. Otherwise a later launch could import it again.
    if (!failedStages.has('earnStorage')) {
      await runCleanup('appStorage', () => appStorage.clear());
    }
    await runCleanup('biometricStorage', () =>
      biologyAuthUtils.deletePassword(),
    );
    await runCleanup('syncStorage', () => appStorage.syncStorage.clearAll());
    await runCleanup('dustSweepThreshold', async () => {
      const { clearDustSweepThreshold } =
        await import('./ServiceSwap/dustSweepThresholdStorage');
      await clearDustSweepThreshold();
    });

    if (platformEnv.isNative) {
      await runCleanup('jotaiStorage', async () => {
        const { clearNativeJotaiStorageForReset } =
          await import('../states/jotai/jotaiStorage');
        await clearNativeJotaiStorageForReset();
      });
      await runCleanup('firstLaunchState', async () => {
        if (!(await resetFirstLaunchState())) {
          throw new OneKeyLocalError(
            'Failed to reset native first-launch state',
          );
        }
      });
    }
    await this.runOptionalResetCleanup(
      log,
      'snapshotCaches',
      async (canContinue) => {
        const { clearAllSnapshotCaches } =
          await import('@onekeyhq/shared/src/storage/SnapshotCache');
        if (canContinue()) await clearAllSnapshotCaches();
      },
    );
    await runCleanup('legacyAppStorage', () => v4appStorage.clear());
    await runCleanup('walletEncryptionKeys', () =>
      this.resetNativeLocalSecretEnvelopeKeys(),
    );

    const browserDbDeadline = Date.now() + RESET_INDEXEDDB_SWEEP_DEADLINE_MS;
    const walletCleanups: [string, Promise<unknown>][] = [
      [
        'walletDatabase',
        this.clearResetWalletDatabases(
          log,
          failedStages,
          browserDbDeadline,
          walletErasure,
        ),
      ],
    ];
    if (!platformEnv.isNative) {
      if (platformEnv.isRuntimeBrowser || platformEnv.isExtensionBackground) {
        const simpleDbCleanup = this.clearSimpleDbCredentials(
          log,
          failedStages,
          browserDbDeadline,
        );
        walletCleanups.push(['simpleDbCredentials', simpleDbCleanup]);
        if (!failedStages.size) {
          walletCleanups.push([
            'storageBuckets',
            this.clearRemainingStorageBuckets(
              log,
              browserDbDeadline,
              simpleDbCleanup,
            ),
          ]);
        }
      }
      if (
        !platformEnv.isDesktop &&
        (platformEnv.isRuntimeBrowser || platformEnv.isExtensionBackground)
      ) {
        walletCleanups.push([
          'browserDatabases',
          this.clearRemainingBrowserData(log, failedStages, browserDbDeadline),
        ]);
      }
    }
    await this.settleResetCleanups(failedStages, walletCleanups);

    if (!platformEnv.isNative) {
      if (platformEnv.isRuntimeBrowser) {
        await runCleanup('browserStorage', async () => {
          globalThis.localStorage.clear();
          await resetFirstLaunchState();
        });
        await runCleanup('browserSessionStorage', () =>
          globalThis.sessionStorage.clear(),
        );
      } else if (platformEnv.isExtensionBackground) {
        await runCleanup('extensionPageStorage', async () => {
          appEventBus.emit(
            EAppEventBusNames.ClearStorageOnExtension,
            undefined,
          );
          await timerUtils.wait(1200);
        });
      }
      if (platformEnv.isExtension) {
        await runCleanup('extensionStorage', () =>
          globalThis.chrome.storage.local.clear(),
        );
        await runCleanup('extensionSessionStorage', () =>
          globalThis.chrome.storage.session.clear(),
        );
      }
      if (platformEnv.isDesktop) {
        await runCleanup('desktopConfiguration', () =>
          globalThis.desktopApiProxy?.storage.resetAppConfiguration(),
        );
      }
    }
    this.throwIfResetStagesFailed(failedStages);
  }

  private async clearResetWalletDatabases(
    log: IResetStageLogger,
    failedStages: Map<string, unknown>,
    browserDbDeadline: number,
    walletErasure?: { operationId: string; explicitRetry: boolean },
  ) {
    const walletLogger = this.walletDatabaseResetLogger;
    const logWalletStage: IResetStageLogger = (...args) =>
      (walletLogger?.log ?? log)(...args);
    const storageBuckets = (globalThis.navigator as INavigator | undefined)
      ?.storageBuckets;
    const clearedWalletCredentialBuckets = new Set<string>();
    const runWalletCleanup = async (
      stage: string,
      task: (canClear?: () => boolean) => unknown,
      credentialsPending: () => boolean = () => true,
    ) => {
      if (platformEnv.isNative)
        return this.runResetCleanup(log, failedStages, stage, () => task());
      await this.runOptionalResetCleanup(
        log,
        stage,
        async (canContinue) => {
          if (this.completedResetCleanups.has(stage)) return;
          const canClear = () =>
            canContinue() && Date.now() < browserDbDeadline;
          await task(canClear);
          if (canClear()) this.completedResetCleanups.add(stage);
        },
        { deadline: browserDbDeadline, rejoinPending: false },
      );
      if (!this.completedResetCleanups.has(stage) && credentialsPending()) {
        // A failed credential clear keeps the durable reset marker for a
        // user-confirmed retry. The other cleanup stages still run.
        failedStages.set(
          stage,
          new OneKeyLocalError(`${stage}: credential cleanup is incomplete.`),
        );
      }
    };
    let marker: IAppResetMarker | undefined;
    if (platformEnv.isDesktop) {
      const stage = 'walletErasurePreparation';
      try {
        marker = await this.runResetStage(
          log,
          stage,
          async (assertTimeRemaining) => {
            const pending = await readAppResetMarker();
            if (
              walletErasure &&
              pending?.operationId !== walletErasure.operationId
            ) {
              throw new OneKeyLocalError('The pending app reset has changed.');
            }
            assertTimeRemaining();
            if (
              pending &&
              !(await recordDesktopWalletErasure(pending.operationId))
            ) {
              throw new OneKeyLocalError('The pending app reset has changed.');
            }
            return pending;
          },
          { deadline: browserDbDeadline, rejoinPending: false },
        );
      } catch (error) {
        failedStages.set(stage, error);
        return;
      }
    }
    const walletCleanups = [
      runWalletCleanup('legacyWalletDatabase', async (canClear) => {
        // The browser clear handles missing databases and surfaces open errors.
        const shouldClear = platformEnv.isNative
          ? await this.backgroundApi.serviceV4Migration?.checkIfV4DbExist()
          : Boolean(globalThis.indexedDB);
        if (shouldClear) {
          await v4dbHubs.v4localDb.reset(canClear);
        }
      }),
    ];
    // The wallet records may still be needed to locate Keyless credentials.
    if (!failedStages.has('keylessStorage')) {
      walletCleanups.push(
        runWalletCleanup(
          'walletDatabase',
          (canClear) =>
            localDb.reset({
              canClear,
              reportAfterMs: platformEnv.isNative
                ? RESET_LOCAL_STAGE_DEADLINE_MS
                : Math.max(0, browserDbDeadline - Date.now()),
              desktopWalletErasureOperationId: marker?.operationId,
              allowUnreadableDesktopWalletMarker: walletErasure?.explicitRetry,
              onBucketStage: (name, event, details) => {
                if (event === 'cleared')
                  clearedWalletCredentialBuckets.add(name);
                logWalletStage(`walletDatabase:${name}`, event, details);
                if (event === 'blocked') {
                  logWalletStage('walletDatabase', event, { detail: name });
                }
              },
            }),
          () =>
            (marker
              ? Object.values(EIndexedDBBucketNames)
              : WALLET_CREDENTIAL_BUCKETS
            ).some(
              (bucket) =>
                !clearedWalletCredentialBuckets.has(
                  storageBuckets ? bucket : INDEXED_DB_NAME(bucket),
                ),
            ),
        ),
      );
      if (!platformEnv.isNative && globalThis.indexedDB) {
        const indexedDB = globalThis.indexedDB;
        // Old migration sources and fallback copies can hold wallet records
        // even when the active wallet database is in a named bucket.
        const names = [
          LEGACY_INDEXED_DB_NAME,
          ...(storageBuckets ? V5_WALLET_DATABASES : []),
        ];
        walletCleanups.push(
          ...names.map((name) => {
            const stage = `legacyV5WalletDatabase:${name}`;
            return runWalletCleanup(
              stage,
              (canClear) =>
                IndexedDBPromised.clearDatabaseForReset(
                  indexedDB,
                  name,
                  () => logWalletStage(stage, 'blocked'),
                  canClear,
                ),
              () =>
                name === LEGACY_INDEXED_DB_NAME ||
                WALLET_CREDENTIAL_BUCKETS.some(
                  (bucket) => INDEXED_DB_NAME(bucket) === name,
                ),
            );
          }),
        );
      }
    }
    await Promise.all(walletCleanups);
  }

  private async settleResetCleanups(
    failedStages: Map<string, unknown>,
    cleanups: [string, Promise<unknown>][],
  ) {
    const results = await Promise.allSettled(
      cleanups.map(([, cleanup]) => cleanup),
    );
    results.forEach((result, index) => {
      const stage = cleanups[index]?.[0];
      if (stage && result.status === 'rejected')
        failedStages.set(stage, result.reason);
    });
  }

  private throwIfResetStagesFailed(failedStages: Map<string, unknown>) {
    if (failedStages.size === 1) throw failedStages.values().next().value;
    if (failedStages.size > 1) {
      const details = [...failedStages.entries()]
        .map(([stage, err]) => {
          const detail = this.formatResetErrorDetail(err);
          return detail ? `${stage} (${detail})` : stage;
        })
        .join(', ');
      throw new OneKeyLocalError(
        resetRetryMessage(`App reset could not complete ${details}`),
      );
    }
  }

  private deleteClearedBrowserDatabases?: () => void;

  private async clearSimpleDbCredentials(
    log: IResetStageLogger,
    failedStages: Map<string, unknown>,
    deadline: number,
  ) {
    const indexedDB = globalThis.indexedDB;
    if (!indexedDB) return;
    const buckets = (globalThis.navigator as INavigator | undefined)
      ?.storageBuckets;
    // Wait for admitted writes before erasing any copy, within the same deadline.
    const writesDrained = resetUtils.drainSimpleDbCredentialWrites();
    const clear = async (
      factory: IDBFactory,
      name: string,
      canClear: () => boolean,
    ) => {
      await writesDrained;
      if (!canClear()) return;
      await IndexedDBPromised.clearDatabaseForReset(
        factory,
        name,
        undefined,
        canClear,
        undefined,
        SIMPLE_DB_CREDENTIALS,
      );
    };
    const clearSource = (
      source: string,
      task: (canClear: () => boolean) => Promise<void>,
    ) => {
      const stage = `simpleDbCredentials:${source}`;
      return this.runResetCleanup(
        log,
        failedStages,
        stage,
        async () => {
          await task(() => Date.now() < deadline);
          if (Date.now() >= deadline) {
            throw new OneKeyLocalError(
              'SimpleDB credential cleanup did not finish in time.',
            );
          }
        },
        { deadline, rejoinPending: false },
      );
    };
    try {
      await resetUtils.withSimpleDbCredentialResetLock(async () => {
        await Promise.all([
          ...[SIMPLE_DB_NAME, SIMPLE_DB_LEGACY_NAME].map((name) =>
            clearSource(name, (canClear) => clear(indexedDB, name, canClear)),
          ),
          ...(buckets
            ? [
                clearSource(SIMPLE_DB_BUCKET, async (canClear) => {
                  if (!canClear()) return;
                  const factory =
                    await IndexedDBPromised.getBucketIndexedDBFactory(
                      SIMPLE_DB_BUCKET,
                    );
                  await clear(factory, SIMPLE_DB_NAME, canClear);
                }),
              ]
            : []),
        ]);
      }, deadline);
    } catch (error) {
      failedStages.set('simpleDbCredentials:lock', error);
      log('simpleDbCredentials:lock', 'failed', {
        detail: this.formatResetErrorDetail(error),
      });
    }
  }

  private async clearRemainingStorageBuckets(
    log: IResetStageLogger,
    deadline: number,
    simpleDbCleanup: Promise<void>,
  ) {
    const buckets = (globalThis.navigator as INavigator)?.storageBuckets;
    if (!buckets) return;
    const deleteBucket = (name: string) =>
      this.runOptionalResetCleanup(
        log,
        `optionalBucket:${name}`,
        () => buckets.delete(name),
        { deadline },
      );
    // SimpleDB also stores user data. Try its known bucket even if listing
    // fails, but let the required credential clear run first.
    const clearSimpleDbBucket = simpleDbCleanup.then(() =>
      deleteBucket(SIMPLE_DB_BUCKET),
    );
    const names = await this.runOptionalResetCleanup(
      log,
      'listStorageBuckets',
      () => buckets.keys(),
      { deadline, rejoinPending: false },
    );
    await Promise.all([
      clearSimpleDbBucket,
      ...(names ?? [])
        .filter(
          (name) => name !== SIMPLE_DB_BUCKET && !V5_WALLET_BUCKETS.has(name),
        )
        .map(deleteBucket),
    ]);
  }

  private async clearRequiredBrowserCredentials(
    log: IResetStageLogger,
    stageFailures: Map<string, unknown>,
  ) {
    const indexedDB = globalThis.indexedDB;
    const activeLogger = this.walletDatabaseResetLogger;
    const logRequiredStage: IResetStageLogger = (...args) =>
      (activeLogger?.log ?? log)(...args);
    // Clear known browser credential databases independently of enumeration
    // so a listing failure or timeout cannot leave keys or sessions behind.
    if (!indexedDB) return;
    await Promise.all(
      CREDENTIAL_INDEXED_DATABASES.map(({ name, stage }) =>
        this.runResetCleanup(log, stageFailures, stage, async () => {
          const clear = () =>
            IndexedDBPromised.clearDatabaseForReset(indexedDB, name, () =>
              logRequiredStage(stage, 'blocked', { detail: name }),
            );
          if (name === WALLET_CONNECT_INDEXED_DB_NAME) {
            await clearWalletConnectStorageForReset(clear);
          } else {
            await clear();
          }
          logRequiredStage(stage, 'cleared', { detail: name });
        }),
      ),
    );
  }

  private async clearRemainingBrowserData(
    log: IResetStageLogger,
    failedStages?: Map<string, unknown>,
    deadline = Date.now() + RESET_INDEXEDDB_SWEEP_DEADLINE_MS,
  ) {
    const stageFailures = failedStages ?? new Map<string, unknown>();
    const indexedDB = globalThis.indexedDB;
    const requiredCredentialCleanups = this.clearRequiredBrowserCredentials(
      log,
      stageFailures,
    );
    const cacheCleanup = this.clearBrowserCacheStorage(log);
    const databases = indexedDB?.databases
      ? ((await this.runOptionalResetCleanup(
          log,
          'listIndexedDBs',
          () => indexedDB.databases(),
          { rejoinPending: false, deadline },
        )) ?? [])
      : [UI_SNAPSHOT_DATABASE, BROWSER_LOG_DATABASE].map((name) => ({ name }));
    await Promise.all([
      requiredCredentialCleanups,
      cacheCleanup,
      ...databases.map(async ({ name }) => {
        if (
          !indexedDB ||
          !name ||
          name === APP_RESET_CONTROL_NAME ||
          REQUIRED_INDEXED_DATABASES.has(name)
        ) {
          return;
        }
        const stage =
          name === WORKBOX_EXPIRATION_INDEXED_DB_NAME
            ? 'workboxExpirationIndexedDB'
            : 'otherIndexedDBs';
        const optionalStage = `optionalIndexedDB:${name}`;
        await this.runOptionalResetCleanup(
          log,
          optionalStage,
          async (canContinue, assertTimeRemaining) => {
            if (name === WORKBOX_EXPIRATION_INDEXED_DB_NAME) {
              // Give the matching cached assets a chance to be removed first.
              await cacheCleanup;
            }
            if (!canContinue()) return;
            assertTimeRemaining();
            await IndexedDBPromised.clearDatabaseForReset(
              indexedDB,
              name,
              () => {
                if (canContinue()) {
                  log(stage, 'blocked', { detail: name });
                  log(optionalStage, 'blocked');
                }
              },
              () => {
                if (!canContinue()) return false;
                assertTimeRemaining();
                return true;
              },
              name === BROWSER_LOG_DATABASE
                ? (transaction) => {
                    // Keep the retained logger schema ready for fresh writes.
                    transaction
                      .objectStore('meta')
                      .put({ nextId: 1, bytes: 0, count: 0 }, 'state');
                  }
                : undefined,
            );
            if (canContinue()) {
              log(stage, 'cleared', { detail: name });
            }
          },
          { rejoinPending: false, deadline },
        );
      }),
    ]);
    if (indexedDB) {
      this.deleteClearedBrowserDatabases = () => {
        const dispatchDeadline = Date.now() + RESET_DATABASE_DELETE_WINDOW_MS;
        const pending = new Set<string>();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const finish = (name: string, event: 'cleared' | 'failed') => {
          if (!pending.delete(name)) return;
          log(`deleteIndexedDB:${name}`, event);
          if (!pending.size) clearTimeout(timer);
        };
        for (const { name } of databases) {
          if (Date.now() >= dispatchDeadline) break;
          if (name && name !== APP_RESET_CONTROL_NAME) {
            pending.add(name);
            log(`deleteIndexedDB:${name}`, 'start');
            try {
              // Do not await or retry. An issued request may remain queued.
              const request = indexedDB.deleteDatabase(name);
              request.onblocked = () =>
                log(`deleteIndexedDB:${name}`, 'blocked');
              request.onsuccess = () => finish(name, 'cleared');
              request.onerror = (event) => {
                event.preventDefault();
                event.stopPropagation();
                finish(name, 'failed');
              };
            } catch {
              finish(name, 'failed');
            }
          }
        }
        if (pending.size) {
          timer = setTimeout(
            () => {
              for (const name of pending) {
                log(`deleteIndexedDB:${name}`, 'timeout', {
                  deadlineMs: RESET_DATABASE_DELETE_WINDOW_MS,
                });
              }
              pending.clear();
            },
            Math.max(0, dispatchDeadline - Date.now()),
          );
        }
      };
    }
    if (!failedStages) {
      this.throwIfResetStagesFailed(stageFailures);
    }
  }

  private async clearBrowserCacheStorage(log: IResetStageLogger) {
    const { caches } = globalThis;
    if (!caches) {
      log('cacheStorage', 'skipped');
      return;
    }
    await this.runOptionalResetCleanup(
      log,
      'cacheStorage',
      async (canContinue, assertTimeRemaining) => {
        const names = await caches.keys();
        if (!canContinue()) return;
        assertTimeRemaining();
        const results = await Promise.allSettled(
          names.map(async (name) => caches.delete(name)),
        );
        if (!canContinue()) return;
        const failures = results.flatMap((result, index) =>
          result.status === 'rejected'
            ? [`${names[index]}: ${this.formatResetErrorDetail(result.reason)}`]
            : [],
        );
        if (failures.length) {
          throw new OneKeyLocalError(failures.join(', '));
        }
      },
      { rejoinPending: false },
    );
  }

  private async markPrivacyResetFailures(
    log: IResetStageLogger,
    networkIds: string[] | null,
  ) {
    if (networkIds?.length === 0) return;
    await this.runResetStage(log, 'privacyChainRetry', () =>
      writeAppResetPrivacyCleanup({
        id: stringUtils.generateUUID(),
        networkIds,
      }),
    );
  }

  private resetRequest?: Promise<boolean>;

  private resetMarker?: IAppResetMarker;

  private walletDatabaseResetLogger?: { log: IResetStageLogger };

  private readonly runningResetStages = new Map<string, Promise<unknown>>();

  private readonly completedResetCleanups = new Set<string>();

  private async runOptionalResetCleanup<T>(
    log: IResetStageLogger,
    stage: string,
    task: (
      canContinue: () => boolean,
      assertTimeRemaining: () => void,
    ) => T | Promise<T>,
    options?: IResetStageOptions,
  ): Promise<T | undefined> {
    let active = true;
    try {
      return await this.runResetStage(
        log,
        stage,
        (assertTimeRemaining) => task(() => active, assertTimeRemaining),
        { timeoutMs: RESET_OPTIONAL_CLEANUP_DEADLINE_MS, ...options },
      );
    } catch {
      // runResetStage records the failure, but this is not required erasure.
      return undefined;
    } finally {
      active = false;
    }
  }

  private async runResetCleanup(
    log: IResetStageLogger,
    failedStages: Map<string, unknown>,
    stage: string,
    task: () => unknown,
    options?: IResetStageOptions,
  ) {
    if (this.completedResetCleanups.has(stage)) return;
    try {
      await this.runResetStage(
        log,
        stage,
        async () => {
          await task();
          this.completedResetCleanups.add(stage);
        },
        options,
      );
    } catch (error) {
      failedStages.set(stage, error);
    }
  }

  private formatResetErrorDetail(error: unknown): string {
    if (error instanceof Error && resetStageErrorDetails.has(error)) {
      return resetStageErrorDetails.get(error) ?? '';
    }
    if (error instanceof Error) {
      const message = error.message?.trim().replace(/\.+$/, '');
      const name = error.name?.trim();
      if (
        name &&
        name !== 'Error' &&
        name !== 'OneKeyLocalError' &&
        message &&
        !message.startsWith(name)
      ) {
        return `${name}: ${message}`;
      }
      return message || name || '';
    }
    return error === null || error === undefined
      ? ''
      : String(error).trim().replace(/\.+$/, '');
  }

  private async runResetStage<T>(
    log: IResetStageLogger,
    stage: string,
    task: (assertTimeRemaining: () => void) => T | Promise<T>,
    {
      timeoutMs = RESET_LOCAL_STAGE_DEADLINE_MS,
      deadline,
      rejoinPending = true,
    }: IResetStageOptions = {},
  ): Promise<T> {
    const start = Date.now();
    const end = deadline ?? start + timeoutMs;
    const deadlineMs = Math.max(0, end - start);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timeoutError: OneKeyLocalError | undefined;
    const getTimeoutError = () => {
      if (!timeoutError) {
        log(stage, 'timeout', { elapsedMs: Date.now() - start, deadlineMs });
        timeoutError = createResetStageError(
          resetRetryMessage(`App reset timed out at ${stage}`),
          'timed out',
        );
      }
      return timeoutError;
    };
    const assertTimeRemaining = () => {
      if (Date.now() >= end) throw getTimeoutError();
    };
    log(stage, 'start', { deadlineMs });
    try {
      assertTimeRemaining();
      // Rejoin a native or database operation after its deadline.
      // Starting another delete could leave it queued behind a successful retry.
      const pending =
        (rejoinPending
          ? (this.runningResetStages.get(stage) as Promise<T> | undefined)
          : undefined) ??
        Promise.resolve().then(() => {
          assertTimeRemaining();
          return task(assertTimeRemaining);
        });
      this.runningResetStages.set(stage, pending);
      const clearPending = () => {
        if (this.runningResetStages.get(stage) === pending) {
          this.runningResetStages.delete(stage);
        }
      };
      void pending.then(clearPending, clearPending);
      const result = await Promise.race([
        pending,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(getTimeoutError()),
            Math.max(0, end - Date.now()),
          );
        }),
      ]);
      log(stage, 'completed', { elapsedMs: Date.now() - start });
      return result;
    } catch (error) {
      const detail = this.formatResetErrorDetail(error);
      log(stage, 'failed', {
        elapsedMs: Date.now() - start,
        deadlineMs,
        ...(detail ? { detail } : undefined),
      });
      if (
        error instanceof RecoveryCacheErasureError ||
        (timeoutError && error === timeoutError)
      ) {
        throw error;
      }
      throw createResetStageError(
        resetRetryMessage(`App reset could not complete ${stage}`, detail),
        detail,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private runResetRemoteJobs(
    log: IResetStageLogger,
    revokeAuth: (signal: AbortSignal) => Promise<string>,
  ) {
    const controller = new AbortController();
    const start = Date.now();
    const deadline = setTimeout(
      () => controller.abort(),
      RESET_REMOTE_DEADLINE_MS,
    );
    const run = async (stage: string, task: () => Promise<unknown>) => {
      log(stage, 'start', { deadlineMs: RESET_REMOTE_DEADLINE_MS });
      try {
        const result = await task();
        if (!controller.signal.aborted) {
          log(stage, result === 'skipped' ? 'skipped' : 'completed', {
            elapsedMs: Date.now() - start,
          });
        }
      } catch {
        if (!controller.signal.aborted)
          log(stage, 'failed', { elapsedMs: Date.now() - start });
      }
    };
    const expired = Promise.withResolvers<void>();
    controller.signal.addEventListener(
      'abort',
      () => {
        expired.resolve();
        log('remote', 'timeout', { elapsedMs: Date.now() - start });
      },
      { once: true },
    );
    const authAttempt = run('remoteAuth', () => revokeAuth(controller.signal));
    void Promise.all([
      authAttempt,
      run('remoteNotification', () =>
        this.backgroundApi.serviceNotification.unregisterClient({
          signal: controller.signal,
        }),
      ),
      run('remoteGoogle', async () => {
        if (
          !platformEnv.isNativeAndroid ||
          !(await isAvailable()) ||
          controller.signal.aborted
        ) {
          return 'skipped';
        }
        await logoutFromGoogleDrive(true, { signal: controller.signal });
        return 'completed';
      }),
    ]).finally(() => clearTimeout(deadline));
    return Promise.race([authAttempt, expired.promise]);
  }

  @backgroundMethod()
  async resetApp({
    preserveBackupRecovery = false,
  }: { preserveBackupRecovery?: boolean } = {}): Promise<void> {
    if (this.resetRequest) {
      await this.resetRequest;
      return;
    }
    await this.startAppReset(
      this.resetMarker ?? {
        operationId: stringUtils.generateUUID(),
        preserveBackupRecovery,
      },
      !this.resetMarker,
    );
  }

  private readonly resetStartupDecision = Promise.withResolvers<boolean>();

  private readonly desktopStartupResetCheck = platformEnv.isDesktop
    ? Promise.withResolvers<void>()
    : undefined;

  private startupResetCheckPromise?: Promise<void>;

  private waitingForDesktopResetDecision = false;

  private async runDesktopIndexedDBCleanup(
    operationId: string,
    automatic = false,
  ): Promise<boolean> {
    return runWithAppResetLock(async () => {
      const marker = await readAppResetMarker();
      if (
        marker?.operationId !== operationId ||
        !marker.desktopIndexedDBCleanup ||
        (automatic && marker.desktopAutoCleanupAttempted)
      ) {
        return false;
      }
      resetUtils.startResetting();
      if (automatic) {
        // Record the attempt under the same lock that protects the sweep.
        await writeAppResetMarker({
          ...marker,
          desktopAutoCleanupAttempted: true,
        });
      }
      if (this.resetMarker?.operationId !== operationId) {
        this.completedResetCleanups.clear();
        this.deleteClearedBrowserDatabases = undefined;
        this.walletDatabaseResetLogger = undefined;
      }
      this.resetMarker = marker;
      const log = this.buildResetLogger(marker);
      this.walletDatabaseResetLogger ??= { log };
      this.walletDatabaseResetLogger.log = log;
      const failedStages = new Map<string, unknown>();
      const deadline = Date.now() + RESET_INDEXEDDB_SWEEP_DEADLINE_MS;
      await this.settleResetCleanups(failedStages, [
        [
          'walletDatabase',
          this.clearResetWalletDatabases(log, failedStages, deadline, {
            operationId,
            explicitRetry: !automatic,
          }),
        ],
        [
          'simpleDbCredentials',
          this.clearSimpleDbCredentials(log, failedStages, deadline),
        ],
        [
          'browserDatabases',
          this.clearRemainingBrowserData(log, failedStages, deadline),
        ],
      ]);
      this.throwIfResetStagesFailed(failedStages);
      await this.finishAppReset(log, operationId);
      this.resetMarker = undefined;
      this.waitingForDesktopResetDecision = false;
      resetUtils.endResetting();
      return true;
    });
  }

  async waitForAppResetDecision(): Promise<boolean> {
    const startupCheck =
      this.desktopStartupResetCheck ?? Promise.withResolvers<void>();
    this.startupResetCheckPromise = startupCheck.promise;
    let pendingDecision = false;
    try {
      listenForAppReset(() => {
        resetUtils.startResetting();
        markIdentityRecoveryFailed('appReset:otherWindow');
        walletConnectStorageResetFence.isolate();
        beginSupabaseAuthAppReset();
        this.backgroundApi.serviceCloudBackupV2.beginLocalRecoveryReset();
      });
      const browserResetState =
        platformEnv.isDesktop || (platformEnv.isWeb && !platformEnv.isJest)
          ? await readWalletConnectResetState()
          : undefined;
      if (browserResetState) {
        resetUtils.setCredentialResetState({
          read: readWalletConnectResetState,
          generation: browserResetState.generation,
        });
      }
      let marker =
        platformEnv.isDesktop || !browserResetState
          ? await readAppResetMarker()
          : undefined;
      if (
        platformEnv.isDesktop &&
        marker?.desktopIndexedDBCleanup &&
        !marker.desktopAutoCleanupAttempted
      ) {
        try {
          if (await this.runDesktopIndexedDBCleanup(marker.operationId, true)) {
            return false;
          }
        } catch {
          await saveAppResetSummary('reset-failed');
          this.backgroundApi.serviceLogger?.markResetFailed?.();
        }
        marker = await readAppResetMarker();
        if (!marker && resetUtils.getIsResetting()) {
          // Another renderer may have completed the reset while this one was
          // isolated. This renderer must reload before using wallet storage.
          await this.restartApp({
            mode: EAppRestartMode.All,
            reason: 'auth.resetData',
          });
          return true;
        }
      }
      if (
        platformEnv.isDesktop
          ? marker?.operationId
          : (browserResetState?.pending ?? marker?.operationId)
      ) {
        resetUtils.startResetting();
        pendingDecision = true;
        this.waitingForDesktopResetDecision = platformEnv.isDesktop === true;
      }
    } finally {
      startupCheck.resolve();
      if (this.startupResetCheckPromise === startupCheck.promise) {
        this.startupResetCheckPromise = undefined;
      }
    }
    if (!pendingDecision) return false;
    return this.resetStartupDecision.promise;
  }

  @backgroundMethod()
  async getInterruptedAppResetId(): Promise<string | undefined> {
    await (this.desktopStartupResetCheck?.promise ??
      this.startupResetCheckPromise);
    const marker = await readAppResetMarker();
    if (!marker && this.waitingForDesktopResetDecision) {
      // A different renderer finished the operation. This renderer is still
      // isolated and needs to reload before it can initialize wallet storage.
      const error = new DOMException(
        'The pending app reset has changed',
        'InvalidStateError',
      );
      this.reportTerminalResetStartupFault(error);
      throw error;
    }
    return marker?.operationId;
  }

  private reportTerminalResetStartupFault(error: unknown) {
    reportDesktopIndexedDbStartupFault(
      APP_RESET_CONTROL_NAME,
      'open',
      error,
      undefined,
      { terminal: true },
    );
  }

  @backgroundMethod()
  async cancelInterruptedAppReset(operationId: string): Promise<boolean> {
    return runWithAppResetLock(async () => {
      if ((await readAppResetMarker())?.operationId !== operationId) {
        return false;
      }
      await finishAppResetMarker(operationId, 'cancelled');
      this.resetMarker = undefined;
      this.waitingForDesktopResetDecision = false;
      broadcastAppReset('cancelled');
      this.resetStartupDecision.resolve(true);
      try {
        await this.restartApp({
          mode: EAppRestartMode.All,
          reason: 'auth.resetData',
        });
      } catch (error) {
        this.reportTerminalResetStartupFault(error);
        throw error;
      }
      return true;
    });
  }

  @backgroundMethod()
  async resumeInterruptedAppReset(operationId: string): Promise<boolean> {
    const marker = await readAppResetMarker();
    if (marker?.operationId !== operationId) return false;
    if (marker.desktopIndexedDBCleanup && platformEnv.isDesktop) {
      const completed = await this.runDesktopIndexedDBCleanup(operationId);
      if (completed) this.resetStartupDecision.resolve(false);
      return false;
    }
    const restarting = await this.startAppReset(marker, false, operationId);
    if (restarting) this.resetStartupDecision.resolve(true);
    return restarting;
  }

  private async startAppReset(
    marker: IAppResetMarker,
    tryRemote: boolean,
    expectedOperationId?: string,
  ) {
    const beginRecoveryReset = () =>
      this.backgroundApi.serviceCloudBackupV2?.beginLocalRecoveryReset?.();
    if (!expectedOperationId) beginRecoveryReset();
    const request = runWithAppResetLock(async () => {
      const pendingMarker = expectedOperationId
        ? await readAppResetMarker()
        : await readAppResetMarker().catch(() => undefined);
      if (
        expectedOperationId &&
        pendingMarker?.operationId !== expectedOperationId
      )
        return false;
      if (!tryRemote && !this.resetMarker && !pendingMarker) return false;
      if (expectedOperationId) beginRecoveryReset();
      const currentMarker = pendingMarker ?? marker;
      if (this.resetMarker?.operationId !== currentMarker.operationId) {
        this.completedResetCleanups.clear();
        this.deleteClearedBrowserDatabases = undefined;
        this.walletDatabaseResetLogger = undefined;
      }
      this.resetMarker = currentMarker;
      this.backgroundApi.serviceLogger?.beginResetAttempt?.();
      try {
        await this.resetAppInternal(
          currentMarker,
          tryRemote && !pendingMarker,
          Boolean(expectedOperationId),
        );
        return true;
      } catch (error) {
        await saveAppResetSummary('reset-failed');
        this.backgroundApi.serviceLogger?.markResetFailed?.();
        throw error;
      }
    });
    this.resetRequest = request;
    try {
      return await request;
    } finally {
      this.resetRequest = undefined;
    }
  }

  private buildResetLogger(marker: IAppResetMarker): IResetStageLogger {
    const recordSummary = beginAppResetSummary();
    return (stage, event, details) => {
      recordSummary(stage, event, details?.elapsedMs);
      defaultLogger.setting.page.appResetStage({
        operationId: marker.operationId,
        stage,
        event,
        ...details,
      });
    };
  }

  private async finishAppReset(log: IResetStageLogger, operationId: string) {
    await this.runResetStage(log, 'clearResetMarker', () =>
      finishAppResetMarker(operationId, 'completed'),
    );
    const deleteDatabases = this.deleteClearedBrowserDatabases;
    this.deleteClearedBrowserDatabases = undefined;
    deleteDatabases?.();
    log('localCleanup', 'reset_completed');
    broadcastAppReset('completed');
  }

  private async resetAppInternal(
    marker: IAppResetMarker,
    tryRemote: boolean,
    explicitRetry = false,
  ) {
    const log = this.buildResetLogger(marker);
    // Pending wallet erasure can outlive an attempt and be joined by its retry.
    this.walletDatabaseResetLogger ??= { log };
    this.walletDatabaseResetLogger.log = log;
    if (marker.desktopIndexedDBCleanup && platformEnv.isDesktop) {
      await this.restartAfterAppReset(log);
      return;
    }

    resetUtils.startResetting();
    const cloudSync = this.backgroundApi.servicePrimeCloudSync;
    if (cloudSync) {
      log('cloudSync', 'start');
      void cloudSync.clearCachedSyncCredential().then(
        () => log('cloudSync', 'completed'),
        () => log('cloudSync', 'cancel_failed'),
      );
    }
    if (!platformEnv.isNative) {
      walletConnectStorageResetFence.isolate();
    }
    markIdentityRecoveryFailed(marker.operationId);
    appEventBus.emit(EAppEventBusNames.AppResetIsolating, undefined);
    broadcastAppReset('isolating');
    const auth = beginSupabaseAuthAppReset();
    await this.runResetStage(log, 'resetMarker', () =>
      writeAppResetMarker(marker, !platformEnv.isNative),
    );
    let liveActivityCleanupFailed = false;
    if (platformEnv.isNativeIOS) {
      try {
        await this.runResetStage(
          log,
          'liveActivityCleanup',
          () =>
            this.backgroundApi.serviceLiveActivity.stopForPrivacyTransition(),
          { timeoutMs: LIVE_ACTIVITY_RESET_TIMEOUT_MS },
        );
      } catch {
        // Continue erasing wallet data even if the system card could not close.
        liveActivityCleanupFailed = true;
      }
    }
    let remoteAuth: Promise<void> | undefined;
    if (tryRemote) {
      remoteAuth = this.runResetRemoteJobs(log, async (signal) => {
        const simulateTimeout =
          await takeRecoveryTestFault('resetRemoteTimeout');
        if (signal.aborted) return 'skipped';
        if (simulateTimeout) {
          log('remoteAuth', 'developer_fault_injected');
          appEventBus.emit(EAppEventBusNames.ShowToast, {
            method: 'error',
            title: '开发者模拟：远程撤销请求挂起',
            message: '本地重置继续，远程请求最多等待 10 秒。',
          });
          return auth.revoke(signal, { simulateTimeout: true });
        }
        return auth.revoke(signal);
      });
    } else {
      log('remote', 'skipped');
    }

    if (
      !platformEnv.isNative &&
      (platformEnv.isDesktop ||
        platformEnv.isRuntimeBrowser ||
        platformEnv.isExtensionBackground)
    ) {
      try {
        await this.runResetStage(
          log,
          'walletConnectDrain',
          () => walletConnectStorageResetFence.drain(),
          { timeoutMs: RESET_INDEXEDDB_SWEEP_DEADLINE_MS },
        );
      } catch (error) {
        if (marker.walletConnectRuntimeRestarted) throw error;
        const nextMarker: IAppResetMarker = {
          ...marker,
          walletConnectRuntimeRestarted: true,
        };
        await this.runResetStage(log, 'resetMarker', () =>
          writeAppResetMarker(nextMarker),
        );
        this.resetMarker = nextMarker;
        // Give logout the remainder of its existing deadline before unloading.
        await remoteAuth;
        // Cold startup asks before resuming Reset App.
        await this.restartAfterAppReset(log);
        return;
      }
    }

    let recoveryErasureFailed = false;
    try {
      await this.runResetStage(
        log,
        'recoveryDrain',
        () =>
          this.backgroundApi.serviceCloudBackupV2.prepareLocalRecoveryForReset({
            preserve: marker.preserveBackupRecovery,
          }),
        { timeoutMs: RESET_RECOVERY_STAGE_DEADLINE_MS },
      );
    } catch (error) {
      if (!(error instanceof RecoveryCacheErasureError)) {
        const detail = this.formatResetErrorDetail(error);
        throw new OneKeyLocalError(
          resetRetryMessage('App reset could not drain recovery tasks', detail),
        );
      }
      recoveryErasureFailed = true;
    }
    const failedStages = new Map<string, unknown>();
    await this.runResetCleanup(log, failedStages, 'identityStorage', () =>
      auth.erase(),
    );
    await this.runResetCleanup(log, failedStages, 'keylessStorage', () =>
      this.backgroundApi.serviceKeylessWallet?.eraseKeylessStorageForAppReset(),
    );
    await this.resetData(log, failedStages, {
      operationId: marker.operationId,
      explicitRetry,
    });
    if (!platformEnv.isNative && !platformEnv.isDesktop) {
      // resetData already requires the credential-bearing wallet stores and
      // legacy migration sources (account, backupAccount, OneKeyV5) to be
      // cleared; timeouts on non-credential buckets should not keep future
      // backup recovery blocked.
      await this.runOptionalResetCleanup(
        log,
        'walletMigrationBlock',
        () => unblockWalletMigrationAfterReset(marker.operationId),
        { timeoutMs: RESET_INDEXEDDB_SWEEP_DEADLINE_MS },
      );
    }
    if (recoveryErasureFailed) throw new RecoveryCacheErasureError();
    if (platformEnv.isDesktop) {
      // The cold sweep can be cancelled, so clear credentials before reloading.
      await this.clearRequiredBrowserCredentials(log, failedStages);
      this.throwIfResetStagesFailed(failedStages);
    }
    // Local cleanup ran in parallel; unloading would interrupt pending logout.
    await remoteAuth;
    if (platformEnv.isDesktop) {
      const nextMarker: IAppResetMarker = {
        ...marker,
        desktopIndexedDBCleanup: true,
      };
      await this.runResetStage(log, 'resetMarker', () =>
        writeAppResetMarker(nextMarker),
      );
      this.resetMarker = nextMarker;
    } else {
      await this.finishAppReset(log, marker.operationId);
    }

    await this.restartAfterAppReset(log);
    if (liveActivityCleanupFailed) {
      throw new OneKeyLocalError('Live Activity cleanup failed');
    }
  }

  private async restartAfterAppReset(log: IResetStageLogger) {
    if (!platformEnv.isNative && (platformEnv.isWeb || platformEnv.isDesktop)) {
      // reset route/href
      try {
        appGlobals.$navigationRef.current?.navigate(ERootRoutes.Main, {
          screen: ETabRoutes.Home,
          params: {
            screen: ETabHomeRoutes.TabHome,
          },
        });
      } catch {
        console.error('reset route error');
      }
      defaultLogger.setting.page.clearData({ action: 'ResetApp' });
      await timerUtils.wait(600);
    }

    // resetData wipes localDb / appStorage / v4 db — the background runtime
    // is now holding stale state and bundle moduleIds may have re-keyed via
    // OTA. mode=All forces both runtimes cold so nothing reads from the
    // dead state.
    await this.runResetStage(log, 'restart', async () => {
      // Persist the attempt before the old runtime is torn down. Completion
      // cannot be inferred from a restart request.
      await saveAppResetSummary();
      await this.restartApp({
        mode: EAppRestartMode.All,
        reason: 'auth.resetData',
      });
    });
  }

  @backgroundMethod()
  async isAppLocked() {
    return appIsLocked.get();
  }

  @backgroundMethod()
  async dispatchUnlockJob() {
    defaultLogger.app.page.dispatchUnlockJob();
    void this.backgroundApi.serviceStarknetPrivacy
      .prepareUnlockedViewingKeys()
      .catch(() => undefined);
    appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
  }

  @backgroundMethod()
  async openExtensionExpandTab(routeInfo: IOpenUrlRouteInfo) {
    return extUtils.openExpandTab(routeInfo);
  }

  @backgroundMethod()
  async getExtensionBrowserSessionId() {
    return extUtils.getBrowserSessionId();
  }

  private async getCurrentExtensionPrimeWebCheckout({
    onekeyUserId,
    checkoutId,
  }: Pick<IPrimeWebCheckoutPendingSession, 'onekeyUserId' | 'checkoutId'>) {
    const session =
      await this.backgroundApi.simpleDb.prime.getWebCheckoutPendingSession({
        onekeyUserId,
      });
    const user = await this.backgroundApi.servicePrime.getLocalUserInfo();
    if (
      !session ||
      session.checkoutId !== checkoutId ||
      session.onekeyUserId !== onekeyUserId ||
      session.platform !== 'extension' ||
      !user.isLoggedIn ||
      user.onekeyUserId !== onekeyUserId
    ) {
      throw new OneKeyLocalError('Prime web checkout session changed');
    }
    return session;
  }

  private async getExtensionPrimeWebCheckoutContext(
    params: IExtensionPrimeWebCheckoutParams,
  ): Promise<IExtensionPrimeWebCheckoutContext> {
    const browserSessionId = await extUtils.getBrowserSessionId();
    if (!browserSessionId) {
      throw new OneKeyLocalError('Prime checkout browser session unavailable');
    }
    // Never use the caller's stale session snapshot to decide tab ownership.
    const session = await this.getCurrentExtensionPrimeWebCheckout(params);
    if (!isMatchingCheckoutPageUrl(session.checkoutUrl, session.checkoutUrl)) {
      throw new OneKeyLocalError('Invalid Prime checkout URL');
    }
    return {
      params,
      session,
      browserSessionId,
      extension:
        session.extension?.browserSessionId === browserSessionId
          ? session.extension
          : undefined,
    };
  }

  private async focusExtensionPrimeWebCheckoutTab({
    params,
    session,
    extension,
  }: IExtensionPrimeWebCheckoutContext): Promise<number | undefined> {
    const currentTabId = extension?.checkoutTabId;
    if (currentTabId === undefined) return undefined;
    const currentTab = await getExtensionCheckoutTab(currentTabId);
    const currentUrl = currentTab?.pendingUrl || currentTab?.url;
    await this.getCurrentExtensionPrimeWebCheckout(params);
    // Without tabs/host permission URL fields may be hidden. Focus only
    // our recorded tab; never rewrite a hidden URL or reset an active form.
    if (
      currentTab &&
      (!currentUrl ||
        isMatchingCheckoutPageUrl(currentUrl, session.checkoutUrl)) &&
      (await extUtils.focusTab(currentTabId))
    ) {
      await this.getCurrentExtensionPrimeWebCheckout(params);
      return currentTabId;
    }
    return undefined;
  }

  private async findReplacedExtensionPrimeWebCheckoutTab({
    params,
    session,
    browserSessionId,
  }: IExtensionPrimeWebCheckoutContext): Promise<number | undefined> {
    const replacedSession = params.replacedSession;
    if (
      !replacedSession ||
      replacedSession.onekeyUserId !== session.onekeyUserId ||
      replacedSession.extension?.browserSessionId !== browserSessionId
    ) {
      return undefined;
    }
    const replacedTabId = replacedSession.extension?.checkoutTabId;
    if (replacedTabId === undefined) return undefined;
    const replacedTab = await getExtensionCheckoutTab(replacedTabId);
    return isMatchingCheckoutPageUrl(
      replacedTab?.pendingUrl || replacedTab?.url,
      replacedSession.checkoutUrl,
    )
      ? replacedTabId
      : undefined;
  }

  private async createExtensionPrimeWebCheckoutTab(
    context: IExtensionPrimeWebCheckoutContext,
  ): Promise<number> {
    const { params, session } = context;
    const reusableTabId =
      await this.findReplacedExtensionPrimeWebCheckoutTab(context);
    await this.getCurrentExtensionPrimeWebCheckout(params);
    const url = params.email
      ? `${session.checkoutUrl}${session.checkoutUrl.includes('?') ? '&' : '?'}email=${encodeURIComponent(params.email)}`
      : session.checkoutUrl;
    const checkoutTab = await extUtils.openUrlInTab(url, {
      tabId: reusableTabId,
    });
    if (checkoutTab?.id === undefined) {
      throw new OneKeyLocalError('Failed to open the checkout tab');
    }
    return checkoutTab.id;
  }

  private async saveExtensionPrimeWebCheckoutTabContext(
    {
      params,
      session,
      extension,
      browserSessionId,
    }: IExtensionPrimeWebCheckoutContext,
    checkoutTabId: number,
  ): Promise<void> {
    await this.getCurrentExtensionPrimeWebCheckout(params);
    const didUpdate =
      await this.backgroundApi.simpleDb.prime.updateWebCheckoutPendingSessionExtensionContext(
        {
          onekeyUserId: session.onekeyUserId,
          checkoutId: session.checkoutId,
          extension: {
            ...(extension ?? params.initiator),
            checkoutTabId,
            browserSessionId,
          },
        },
      );
    if (!didUpdate) {
      throw new OneKeyLocalError('Prime web checkout session changed');
    }
    await this.getCurrentExtensionPrimeWebCheckout(params);
  }

  @backgroundMethod()
  async openExtensionPrimeWebCheckout(
    params: IExtensionPrimeWebCheckoutParams,
  ): Promise<number> {
    if (!platformEnv.isExtensionBackground) {
      throw new OneKeyLocalError(
        'Prime checkout tabs must be opened by the extension background',
      );
    }
    return extensionPrimeWebCheckoutTabMutex.runExclusive(async () => {
      const context = await this.getExtensionPrimeWebCheckoutContext(params);
      const currentTabId =
        await this.focusExtensionPrimeWebCheckoutTab(context);
      if (currentTabId !== undefined) return currentTabId;
      const checkoutTabId =
        await this.createExtensionPrimeWebCheckoutTab(context);
      try {
        await this.saveExtensionPrimeWebCheckoutTabContext(
          context,
          checkoutTabId,
        );
        return checkoutTabId;
      } catch (error) {
        // A failed context write or account/session change must not leave a
        // payable tab that cannot be authenticated by the return handler.
        await extUtils.removeTab(checkoutTabId);
        throw error;
      }
    });
  }

  @backgroundMethod()
  async openExtensionMarketTokenDetail(params: {
    tokenAddress: string;
    network: string;
    marketTokenId?: string;
    marketVariantId?: string;
    skipMarketDataFetch?: boolean;
    disableTrade?: boolean;
    isNative?: boolean;
    from?: EEnterWay;
    showFavoriteButton?: boolean;
    marketTokenCategory?: string;
    entryCategory?: string;
    tokenDetailPreview?: IMarketTokenDetailPreview;
  }) {
    const {
      tokenAddress,
      network,
      marketTokenId,
      marketVariantId,
      skipMarketDataFetch,
      disableTrade,
      isNative,
      from,
      showFavoriteButton,
      marketTokenCategory,
      entryCategory,
      tokenDetailPreview,
    } = params;
    const routeParams: IOpenUrlRouteInfo['params'] = {};

    if (
      typeof tokenAddress !== 'string' ||
      typeof network !== 'string' ||
      !network ||
      (!tokenAddress && isNative === false)
    ) {
      throw new OneKeyLocalError('Invalid market token identity');
    }
    const routeIsNative = isNative ?? tokenAddress.length === 0;
    routeParams.isNative = routeIsNative;
    if (from) {
      routeParams.from = from;
    }
    if (typeof showFavoriteButton === 'boolean') {
      routeParams.showFavoriteButton = showFavoriteButton;
    }
    if (marketTokenCategory) {
      routeParams.marketTokenCategory = marketTokenCategory;
    }
    if (entryCategory) {
      routeParams.entryCategory = entryCategory;
    }
    if (marketTokenId) {
      routeParams.marketTokenId = marketTokenId;
    }
    if (marketVariantId) {
      routeParams.marketVariantId = marketVariantId;
    }
    if (skipMarketDataFetch) {
      routeParams.skipMarketDataFetch = true;
    }
    if (typeof disableTrade === 'boolean') {
      routeParams.disableTrade = disableTrade;
    }
    if (tokenDetailPreview) {
      const previewId = await storeExtensionTokenPreview(
        { network, tokenAddress, isNative: routeIsNative },
        tokenDetailPreview,
      );
      if (previewId) routeParams.marketTokenPreviewId = previewId;
    }
    if (skipMarketDataFetch && !routeParams.marketTokenPreviewId) {
      throw new OneKeyLocalError('Unable to transfer market token preview');
    }

    return extUtils.openExpandTab({
      path: `/market/token/${encodeURIComponent(network)}/${encodeURIComponent(tokenAddress)}`,
      params: routeParams,
    });
  }

  @backgroundMethod()
  async openExtensionMarketStockDetail(params: {
    stockId: string;
    stockPreviewLogoUrl?: string;
    stockPreviewName?: string;
    stockPreviewSymbol?: string;
    tokenAddress?: string;
    network?: string;
    isNative?: boolean;
    from?: EEnterWay;
    entryCategory?: string;
    disableTrade?: boolean;
    showFavoriteButton?: boolean;
  }) {
    const {
      stockId,
      stockPreviewLogoUrl,
      stockPreviewName,
      stockPreviewSymbol,
      tokenAddress,
      network,
      isNative,
      from,
      entryCategory,
      disableTrade,
      showFavoriteButton,
    } = params;
    const routeParams: IOpenUrlRouteInfo['params'] = {};

    if (stockPreviewSymbol) {
      routeParams.stockPreviewSymbol = stockPreviewSymbol;
    }
    if (stockPreviewName) {
      routeParams.stockPreviewName = stockPreviewName;
    }
    if (stockPreviewLogoUrl) {
      routeParams.stockPreviewLogoUrl = stockPreviewLogoUrl;
    }
    if (tokenAddress) {
      routeParams.tokenAddress = tokenAddress;
    }
    if (network) {
      routeParams.network = network;
    }
    if (typeof isNative === 'boolean') {
      routeParams.isNative = isNative;
    }
    if (from) {
      routeParams.from = from;
    }
    if (entryCategory) {
      routeParams.entryCategory = entryCategory;
    }
    if (typeof disableTrade === 'boolean') {
      routeParams.disableTrade = disableTrade;
    }
    if (typeof showFavoriteButton === 'boolean') {
      routeParams.showFavoriteButton = showFavoriteButton;
    }

    return extUtils.openExpandTab({
      path: `/market/stock/${encodeURIComponent(stockId)}`,
      params: routeParams,
    });
  }

  @backgroundMethod()
  async updateLaunchTimes() {
    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        launchTimes: (v?.launchTimes ?? 0) + 1,
        launchTimesLastReset: (v?.launchTimesLastReset ?? 0) + 1,
      }),
    );
  }

  @backgroundMethod()
  async resetLaunchTimesAfterUpdate() {
    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        launchTimesLastReset: 0,
      }),
    );
  }

  @backgroundMethod()
  async getLaunchTimesLastReset() {
    const v = await simpleDb.appStatus.getRawData();
    return v?.launchTimesLastReset ?? 0;
  }

  @backgroundMethod()
  async clearAppStorage() {
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      throw new OneKeyLocalError(
        'clearAppStorage is only available when devSettings is enabled',
      );
    }

    try {
      // Clear appStorage (works for both web and native)
      await appStorage.clear();
      defaultLogger.setting.page.clearDataStep('appStorage-clear');
      return { success: true };
    } catch (error) {
      console.error('clearAppStorage error', error);
      throw error;
    }
  }

  @backgroundMethod()
  async clearSimpleDB() {
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      throw new OneKeyLocalError(
        'clearSimpleDB is only available when devSettings is enabled',
      );
    }

    try {
      let clearedKeysCount = 0;

      if (platformEnv.isWeb || platformEnv.isDesktop) {
        // Web/Desktop: Clear the dedicated SimpleDB IndexedDB database
        const simpleDbStorage = storageHub.$webStorageSimpleDB;
        if (simpleDbStorage) {
          const allKeys = await simpleDbStorage.getAllKeys();
          clearedKeysCount = allKeys.length;
          await simpleDbStorage.clear();
        }
      } else {
        // Native: Filter and remove keys with simple_db_v5 prefix from appStorage
        const SIMPLE_DB_KEY_PREFIX = 'simple_db_v5';
        const allKeys = await appStorage.getAllKeys();
        const simpleDbKeys = allKeys.filter((key) =>
          key.startsWith(SIMPLE_DB_KEY_PREFIX),
        );

        if (simpleDbKeys.length > 0) {
          await appStorage.multiRemove(simpleDbKeys);
        }
        clearedKeysCount = simpleDbKeys.length;
      }

      defaultLogger.setting.page.clearDataStep('simpleDB-clear');
      return {
        success: true,
        clearedKeysCount,
      };
    } catch (error) {
      console.error('clearSimpleDB error', error);
      throw error;
    }
  }

  @backgroundMethod()
  async clearGlobalStatus() {
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      throw new OneKeyLocalError(
        'clearGlobalStatus is only available when devSettings is enabled',
      );
    }

    try {
      let clearedKeysCount = 0;

      if (platformEnv.isWeb || platformEnv.isDesktop) {
        // Web/Desktop: Clear the dedicated GlobalStates IndexedDB database
        const globalStatesStorage = storageHub.$webStorageGlobalStates;
        if (globalStatesStorage) {
          const allKeys = await globalStatesStorage.getAllKeys();
          clearedKeysCount = allKeys.length;
          await globalStatesStorage.clear();
        }
      } else {
        const { clearNativeJotaiStorageForReset } =
          await import('../states/jotai/jotaiStorage');
        clearedKeysCount = await clearNativeJotaiStorageForReset();
      }

      const { clearDustSweepThreshold } =
        await import('./ServiceSwap/dustSweepThresholdStorage');
      await clearDustSweepThreshold();
      defaultLogger.setting.page.clearDataStep('globalStatus-clear');
      return {
        success: true,
        clearedKeysCount,
      };
    } catch (error) {
      console.error('clearGlobalStatus error', error);
      throw error;
    }
  }

  @backgroundMethod()
  async getAppStorageFirstItem() {
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      throw new OneKeyLocalError(
        'getAppStorageFirstItem is only available when devSettings is enabled',
      );
    }

    try {
      const allKeys = await appStorage.getAllKeys();
      if (allKeys.length === 0) {
        return {
          isEmpty: true,
          key: null,
          value: null,
          totalKeys: 0,
        };
      }

      const firstKey = allKeys[0];
      const firstValue = await appStorage.getItem(firstKey);

      return {
        isEmpty: false,
        key: firstKey,
        value: firstValue,
        totalKeys: allKeys.length,
      };
    } catch (error) {
      console.error('getAppStorageFirstItem error', error);
      throw error;
    }
  }

  @backgroundMethod()
  async getSimpleDBFirstItem() {
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      throw new OneKeyLocalError(
        'getSimpleDBFirstItem is only available when devSettings is enabled',
      );
    }

    try {
      let allKeys: readonly string[] = [];
      let storage: typeof appStorage | null = null;

      if (platformEnv.isWeb || platformEnv.isDesktop) {
        // Web/Desktop: Query from dedicated SimpleDB IndexedDB database
        const simpleDbStorage = storageHub.$webStorageSimpleDB;
        if (simpleDbStorage) {
          storage = simpleDbStorage;
          allKeys = await simpleDbStorage.getAllKeys();
        }
      } else {
        // Native: Filter keys with simple_db_v5 prefix from appStorage
        const SIMPLE_DB_KEY_PREFIX = 'simple_db_v5';
        const allAppStorageKeys = await appStorage.getAllKeys();
        allKeys = allAppStorageKeys.filter((key) =>
          key.startsWith(SIMPLE_DB_KEY_PREFIX),
        );
        storage = appStorage;
      }

      if (allKeys.length === 0 || !storage) {
        return {
          isEmpty: true,
          key: null,
          value: null,
          totalKeys: 0,
        };
      }

      const firstKey = allKeys[0];
      const firstValue = await storage.getItem(firstKey);

      return {
        isEmpty: false,
        key: firstKey,
        value: firstValue,
        totalKeys: allKeys.length,
      };
    } catch (error) {
      console.error('getSimpleDBFirstItem error', error);
      throw error;
    }
  }

  @backgroundMethod()
  async getGlobalStatusFirstItem() {
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings.enabled) {
      throw new OneKeyLocalError(
        'getGlobalStatusFirstItem is only available when devSettings is enabled',
      );
    }

    try {
      let allKeys: readonly string[] = [];
      let storage: typeof appStorage | null = null;

      if (platformEnv.isWeb || platformEnv.isDesktop) {
        // Web/Desktop: Query from dedicated GlobalStates IndexedDB database
        const globalStatesStorage = storageHub.$webStorageGlobalStates;
        if (globalStatesStorage) {
          storage = globalStatesStorage;
          allKeys = await globalStatesStorage.getAllKeys();
        }
      } else {
        const { getNativeJotaiStorageEntries } =
          await import('../states/jotai/jotaiStorage');
        const entries = await getNativeJotaiStorageEntries();
        if (!entries || entries.size === 0) {
          return {
            isEmpty: true,
            key: null,
            value: null,
            totalKeys: 0,
          };
        }
        const firstEntry = entries.entries().next();
        if (firstEntry.done) {
          return {
            isEmpty: true,
            key: null,
            value: null,
            totalKeys: 0,
          };
        }
        return {
          isEmpty: false,
          key: firstEntry.value[0],
          value: firstEntry.value[1],
          totalKeys: entries.size,
        };
      }

      if (allKeys.length === 0 || !storage) {
        return {
          isEmpty: true,
          key: null,
          value: null,
          totalKeys: 0,
        };
      }

      const firstKey = allKeys[0];
      const firstValue = await storage.getItem(firstKey);

      return {
        isEmpty: false,
        key: firstKey,
        value: firstValue,
        totalKeys: allKeys.length,
      };
    } catch (error) {
      console.error('getGlobalStatusFirstItem error', error);
      throw error;
    }
  }
}

export default ServiceApp;
