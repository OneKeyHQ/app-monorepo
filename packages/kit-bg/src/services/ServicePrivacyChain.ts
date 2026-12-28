import { Mutex } from 'async-mutex';
import { isEqual, uniq } from 'lodash';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
  backgroundMethodForDev,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isSameServiceBaseURL } from '@onekeyhq/shared/src/request/helpers/serviceRequestUrl';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  PRIVACY_CHAIN_TIP_POLL_MS,
  getPrivacyChainBlocksLeft,
  getPrivacyChainFurthestBlocksLeft,
  getPrivacyChainTimeWindowBlocks,
  isPrivacyChainLongCatchUp,
  nextPrivacyChainScanRate,
  shouldStartBoost,
} from '@onekeyhq/shared/src/utils/privacyChainSyncPolicy';
import type {
  IPrivacyChainBoostTrigger,
  IPrivacyChainScanRateSample,
} from '@onekeyhq/shared/src/utils/privacyChainSyncPolicy';
import { createTimeoutPromise } from '@onekeyhq/shared/src/utils/promiseUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';
import { EReasonForNeedPassword } from '@onekeyhq/shared/types/setting';

import { privacyChainAtom } from '../states/jotai/atoms';
import {
  getLocalWalletAccountSyncStatus,
  isLocalWalletScanStopped,
} from '../utils/privacyChainSyncStatus';
import { vaultFactory } from '../vaults/factory';
import { planLocalWalletLifecycle } from '../vaults/localWallet/lifecycle';
import { localWalletText } from '../vaults/localWallet/messages';
import {
  clearLocalWalletBalances,
  forgetLocalWalletDisplayReads,
  listLastLocalWalletBalanceAccountIds,
  notifyLocalWalletBalanceChanged,
  readLocalWalletForDisplay,
  removeLastLocalWalletBalances,
  removeLastLocalWalletChainTips,
  removeNetworkLastLocalWalletBalances,
} from '../vaults/localWallet/privacyChainCacheStore';
import {
  assertLocalWalletPrivacyEnabled,
  getLocalWalletRemoteConfig,
  isLocalWalletPrivacyDisabled,
  listPrivacyDisabledNetworkIds,
} from '../vaults/localWallet/remoteConfig';
import { isLocalWalletStorageUnsupportedError } from '../vaults/localWallet/storageSupport';
import {
  LOCAL_WALLET_CHAIN_TIP_TIMEOUT_MESSAGE,
  LOCAL_WALLET_SYNC_TIMEOUT_MESSAGE,
  getLocalWalletSyncErrorKind,
  isLocalWalletRuntimeTimeoutError,
  toastLocalWalletError,
} from '../vaults/localWallet/userFacingError';
import {
  getLocalWalletViewingKey,
  listLocalWalletViewingKeyAccountIds,
  removeLocalWalletViewingKeys,
  removeNetworkLocalWalletViewingKeys,
  saveLocalWalletViewingKey,
} from '../vaults/localWallet/viewingKeyStore';
import { getVaultSettings } from '../vaults/settings';

import {
  clearAppResetPrivacyCleanup,
  readAppResetPrivacyCleanup,
} from './appResetState';
import {
  getPrivacyChainWalletType,
  getPrivacyEnableFailureReason,
  getPrivacyFirstSyncFailureReason,
  getPrivacySyncDurationBucket,
} from './PrivacyChainActivationTracking';
import {
  WATCHED_FAILURE_BACKOFF_MAX_MS,
  getPrivacyChainFailureBackoffMs,
  getPrivacyChainSyncReason,
  getQuarantineRecoveryDelayMs,
  pickPrivacyChainSyncCandidate,
  setActiveTimeout,
} from './PrivacyChainSyncScheduler';
import {
  canAdmitNetworkAccount,
  pickSyncSlotsToRelease,
} from './PrivacyChainSyncSlots';
import { isPrivacySyncSchedulingAllowed } from './PrivacyModeState';
import ServiceBase from './ServiceBase';

import type {
  IPrivacyChainRuntimeState,
  IPrivacyChainSyncReason,
} from './PrivacyChainSyncScheduler';
import type { IPrivacyChainSyncSlot } from './PrivacyChainSyncSlots';
import type { IBackgroundApi } from '../apis/IBackgroundApi';
import type { IPrivacyChainPendingAccountDeletion } from '../dbs/simple/entity/SimpleDbEntityPrivacyChainState';
import type { ILocalWalletSyncStatusView } from '../utils/privacyChainSyncStatus';
import type { VaultBaseChainOnly } from '../vaults/base/VaultBase';
import type {
  ILocalWalletLifecycleAction,
  ILocalWalletLifecycleEvent,
} from '../vaults/localWallet/lifecycle';
import type {
  ILocalWalletAccountAddresses,
  ILocalWalletAccountBalance,
  ILocalWalletAccountState,
  ILocalWalletAccountSupport,
  ILocalWalletCapability,
  ILocalWalletRetainedIdentity,
  ILocalWalletReviewedTransaction,
  ILocalWalletSendPool,
  ILocalWalletSendReadiness,
  ILocalWalletSyncErrorKind,
  ILocalWalletSyncProgress,
} from '../vaults/localWallet/types';
import type { IRescanLocalWalletFrom } from '../vaults/types';

type IPrivacyChainSyncCandidate = {
  networkId: string;
  runtimeStateKey: string;
  accountIds: string[];
  accountSignature: string;
  chainTip: number | null;
  reason: IPrivacyChainSyncReason;
  capability: ILocalWalletCapability;
};

function requireLocalWalletCapability(
  vault: VaultBaseChainOnly,
): ILocalWalletCapability {
  const capability = vault.getLocalWalletCapability();
  if (!capability) {
    throw new OneKeyLocalError(
      `privacy-chain: local wallet capability missing for ${vault.networkId}`,
    );
  }
  return capability;
}

function describePrivacyChainError(error: unknown) {
  const structured =
    typeof error === 'object' && error !== null
      ? (error as {
          params?: Record<string, unknown>;
          detail?: unknown;
        })
      : undefined;
  return {
    name: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
    operation:
      typeof structured?.params?.operation === 'string'
        ? structured.params.operation
        : undefined,
    detail: structured?.detail,
  };
}

export type ILocalWalletAccountListItem = {
  accountId: string;
  accountName: string;
  walletId: string;
  walletName: string;
  networkId: string;
  // Created with 'do not save': listed, never scanned.
  walletIsTemp: boolean;
  // Set when the chain has several derive types, so same-index accounts get distinct names.
  deriveLabel?: string;
};

// A network's accounts keeping local data, grouped as its account limit counts
// them: accounts sharing a key (a software and a hardware wallet) share one
// place and one scan, so one group stands for them all.
export type ILocalWalletNetworkPlaces = {
  groups: { accountIds: string[]; address?: string }[];
};

// Upper bound on the per-network head request inside a tick.
const PRIVACY_CHAIN_TIP_REQUEST_TIMEOUT_MS = 30_000;

const PRIVACY_CHAIN_DROP_LOCAL_DATA_TIMEOUT_MS = 30_000;

const PRIVACY_CHAIN_ORPHAN_CLEANUP_TIMEOUT_MS = 30_000;

// A send page left open keeps its chain at foreground pace no longer than this.
const PRIVACY_CHAIN_SEND_SYNC_HOT_MS = 10 * 60 * 1000;

// What one lifecycle event acts on. 'accounts': `accountIds` only;
// 'network': also everything filed under `networkId`; 'app': every network.
type ILocalWalletLifecycleTarget = {
  scope: 'accounts' | 'network' | 'app';
  networkId?: string;
  capability?: ILocalWalletCapability;
  accountIds: string[];
  // Accounts whose runtime data the runtime step acts on; defaults to
  // `accountIds` (a rescan rotates aliases but rewinds one account).
  runtimeAccountIds?: string[];
  // A newer, durably authorized enable survives the old runtime cleanup.
  preserveAuthorization?: boolean;
};

// Chain-agnostic singleton behind vaultSettings.localWallet: sync scheduler, removed-account GC,
// and the UI entry point to local-wallet capabilities.
@backgroundClass()
class ServicePrivacyChain extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: IBackgroundApi }) {
    super({ backgroundApi });
    appEventBus.on(EAppEventBusNames.AccountRemove, () => {
      void this.gcRemovedAccounts();
      this.scheduleBackgroundSync(0);
    });
    appEventBus.on(EAppEventBusNames.WalletRemove, () => {
      void this.gcRemovedAccounts();
      this.scheduleBackgroundSync(0);
    });
    // The network list changed: a delisted network pauses, a relisted one resumes.
    // The same signal carries the server's privacy switch.
    appEventBus.on(EAppEventBusNames.AddedCustomNetwork, () => {
      this.localWalletNetworkIdsGeneration += 1;
      this.localWalletNetworkIdsCache = undefined;
      this.localWalletNetworkIdsPending = undefined;
      void this.publishBoostingNetworks().catch(() => undefined);
      this.scheduleBackgroundSync(0);
    });
    // A node edit must never fail or wait on privacy-chain work.
    appEventBus.on(EAppEventBusNames.CustomRpcChanged, ({ networkIds }) => {
      void this.onLocalWalletNodeChanged({ networkIds }).catch((error) => {
        console.error('[privacy-chain] node change handling failed', {
          ...describePrivacyChainError(error),
        });
      });
    });
  }

  // Fans an event out to every opted-in chain.
  async forEachLocalWalletCapability(
    fn: (capability: ILocalWalletCapability) => Promise<void>,
    { includeDelisted = false }: { includeDelisted?: boolean } = {},
  ): Promise<void> {
    const networkIds = includeDelisted
      ? await this.getKnownLocalWalletNetworkIds()
      : await this.getLocalWalletNetworkIds();
    for (const networkId of networkIds) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const vault = await vaultFactory.getChainOnlyVault({ networkId });
        // eslint-disable-next-line no-await-in-loop
        await fn(requireLocalWalletCapability(vault));
      } catch (e) {
        console.error('[privacy-chain] per-vault event failed', {
          networkId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }

  async onWalletCreated({
    walletId,
    isFreshlyGeneratedMnemonic,
    createdAt,
  }: {
    walletId: string;
    isFreshlyGeneratedMnemonic: boolean;
    createdAt: number;
  }): Promise<void> {
    // Provenance is only seen now, so a delisted chain records it too.
    await this.forEachLocalWalletCapability(
      (capability) =>
        capability.onWalletCreated({
          walletId,
          isFreshlyGeneratedMnemonic,
          createdAt,
        }),
      { includeDelisted: true },
    );
  }

  initialized = false;

  initPromise: Promise<void> | undefined;

  // No sync tick fires before `earliestTickAt`: 60s after construction, 30s floor once the user
  // waits on a chain, so the rest of the app loads before a runtime this large. Reads are never held
  // back.
  serviceBootAt = Date.now();

  earliestTickAt =
    this.serviceBootAt + timerUtils.getTimeDurationMs({ seconds: 60 });

  syncTimer: ReturnType<typeof setTimeout> | undefined;

  periodicSyncTimer: ReturnType<typeof setInterval> | undefined;

  async init(): Promise<void> {
    if (this.initialized) {
      return;
    }
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await this.loadChainPauses();
        await this.isPrivacySyncOnCellularAllowed().catch(() => false);
        await this.gcRemovedAccounts();
        // Not awaited: a slow runtime load must not hold up init.
        this.pendingLocalDataDropRetry = this.retryPendingLocalDataDrop()
          .catch(() => undefined)
          .finally(() => {
            this.pendingLocalDataDropRetry = undefined;
          });
        this.scheduleBackgroundSync(0);
        this.periodicSyncTimer = setInterval(() => {
          void this.resumePendingAccountDeletions();
          this.scheduleBackgroundSync(0);
        }, PRIVACY_CHAIN_TIP_POLL_MS);
        this.initialized = true;
        // Not awaited: a resume may reach the network and re-enter init() through
        // onLocalWalletAccountsChanged.
        void this.resumePendingLocalWalletOperations();
      })();
    }
    try {
      await this.initPromise;
    } finally {
      this.initPromise = undefined;
    }
  }

  // An unreadable list scans as before rather than holding init up.
  private async loadChainPauses(): Promise<void> {
    let pausedNetworkIds: string[] = [];
    try {
      pausedNetworkIds =
        await this.backgroundApi.simpleDb.privacyChainState.getPausedNetworkIds();
    } catch (error) {
      console.error('[privacy-chain] could not read chain pauses', {
        ...describePrivacyChainError(error),
      });
    }
    for (const networkId of pausedNetworkIds) {
      this.boostPausedByNetwork[networkId] = true;
    }
    if (pausedNetworkIds.length) {
      await this.publishBoostingNetworks();
    }
  }

  async resumePendingLocalWalletOperations(): Promise<void> {
    void this.resumePendingAccountDeletions();
    try {
      await this.forEachLocalWalletCapability((capability) =>
        capability.resumePendingOperations(),
      );
    } catch (error) {
      console.error('[privacy-chain] resume pending operations failed', {
        ...describePrivacyChainError(error),
      });
    }
    // An enable finished by the resume above, or made under the old per-chain
    // ceilings, still has to fit the shared one.
    try {
      await this.getSyncSlotMutex().runExclusive(() => this.releaseSyncSlots());
    } catch (error) {
      console.error('[privacy-chain] sync slot check failed', {
        ...describePrivacyChainError(error),
      });
    }
  }

  syncTimerDueAt = 0;

  // Set for good when the app is about to restart (Travel Mode).
  schedulingHalted = false;

  scheduleBackgroundSync(delayMs: number) {
    // Guards against re-creating the runtime database mid-reset; resetUtils' setInterval switch
    // does not cover setTimeout.
    if (resetUtils.getIsResetting() || this.schedulingHalted) {
      return;
    }
    // Clamped to the startup quiet window; inert once the window has passed.
    const effectiveDelayMs = Math.max(
      delayMs,
      this.earliestTickAt - Date.now(),
    );
    const dueAt = Date.now() + effectiveDelayMs;
    if (this.syncTimer) {
      // An earlier request wins, so 'sync now' does not wait out a pending idle timer.
      if (this.syncTimerDueAt !== undefined && this.syncTimerDueAt <= dueAt) {
        return;
      }
      clearTimeout(this.syncTimer);
    }
    this.syncTimerDueAt = dueAt;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = undefined;
      void this.backgroundSyncTick();
    }, effectiveDelayMs);
  }

  // Foreground boost is a session started explicitly (Sync button); reading progress never starts
  // one.
  foregroundBoostRequestedByNetwork: Record<string, boolean> = {};

  // Boosts the light shows: lit once any account has a long catch-up, kept until the request ends,
  // so a short Sync runs at the foreground pace without the light flashing.
  private boostLitNetworkIds?: Set<string>;

  boostPausedByNetwork: Record<string, boolean> = {};

  // Groups whose last turns failed skip picks until `untilMs` (`watchedUntilMs` while the user
  // watches), so one failing chain cannot starve the others.
  syncFailureBackoff = new Map<
    string,
    { failures: number; untilMs: number; watchedUntilMs?: number }
  >();

  clearSyncFailureBackoff(networkId: string) {
    for (const key of this.syncFailureBackoff.keys()) {
      if (key.startsWith(`${networkId}|`)) {
        this.syncFailureBackoff.delete(key);
      }
    }
  }

  // The next tick then runs a pass even at an unchanged tip.
  forgetRuntimeSyncState(networkId: string) {
    for (const key of this.runtimeSyncState.keys()) {
      if (key.startsWith(`${networkId}|`)) this.runtimeSyncState.delete(key);
    }
  }

  // Background failures surface in the status row and light, never as toasts.
  async publishSyncError(
    networkId: string,
    kind: ILocalWalletSyncErrorKind | undefined,
  ): Promise<void> {
    await privacyChainAtom.set((value) => {
      if (value.syncErrorByNetworkId[networkId] === kind) {
        return value;
      }
      const syncErrorByNetworkId = { ...value.syncErrorByNetworkId };
      if (kind) {
        syncErrorByNetworkId[networkId] = kind;
      } else {
        delete syncErrorByNetworkId[networkId];
      }
      return { ...value, syncErrorByNetworkId };
    });
  }

  recordSyncFailure(runtimeStateKey: string) {
    const failures =
      (this.syncFailureBackoff.get(runtimeStateKey)?.failures ?? 0) + 1;
    const backoffMs = getPrivacyChainFailureBackoffMs(failures);
    this.syncFailureBackoff.set(runtimeStateKey, {
      failures,
      untilMs: Date.now() + backoffMs,
      watchedUntilMs:
        Date.now() + Math.min(backoffMs, WATCHED_FAILURE_BACKOFF_MAX_MS),
    });
  }

  // When each group last ended a turn with blocks still to backfill; its next backfill turn waits out
  // the chain's own rest.
  private backfillTurnEndedAt?: Map<string, number>;

  // Short while the user watches; longer in the background, longest on phones.
  private getBackfillRestMs({
    networkId,
    capability,
  }: {
    networkId: string;
    capability: ILocalWalletCapability;
  }): number {
    const { syncPolicy } = capability;
    if (
      this.isNetworkForegroundHot(networkId) ||
      this.isNetworkSendSyncPending(networkId)
    ) {
      return syncPolicy.foregroundBackfillDelayMs;
    }
    return platformEnv.isDesktop
      ? syncPolicy.backgroundBackfillDelayMs.desktop
      : syncPolicy.backgroundBackfillDelayMs.default;
  }

  // Only backfill rests: a new tip, an account change or a user's Sync runs at once.
  private getSyncWaitUntilMs(candidate: IPrivacyChainSyncCandidate): number {
    const backoffUntilMs = this.getSyncBackoffUntilMs(candidate);
    const endedAt = this.backfillTurnEndedAt?.get(candidate.runtimeStateKey);
    if (candidate.reason !== 'backfill' || endedAt === undefined) {
      return backoffUntilMs;
    }
    return Math.max(
      backoffUntilMs,
      endedAt + this.getBackfillRestMs(candidate),
    );
  }

  private getSyncBackoffUntilMs({
    runtimeStateKey,
    networkId,
  }: {
    runtimeStateKey: string;
    networkId: string;
  }): number {
    const backoff = this.syncFailureBackoff.get(runtimeStateKey);
    if (!backoff) return 0;
    const watched =
      this.isNetworkForegroundHot(networkId) ||
      this.isNetworkSendSyncPending(networkId);
    return watched
      ? (backoff.watchedUntilMs ?? backoff.untilMs)
      : backoff.untilMs;
  }

  // `created`: no key was stored before this call. Only the user's own enable comes here, so it
  // may prompt.
  private async obtainLocalWalletViewingKey({
    networkId,
    accountId,
    forceDerivation = false,
  }: {
    networkId: string;
    accountId: string;
    forceDerivation?: boolean;
  }): Promise<{ value: string; created: boolean } | undefined> {
    const stored = await getLocalWalletViewingKey({
      backgroundApi: this.backgroundApi,
      networkId,
      accountId,
    });
    if (stored && !forceDerivation)
      return { value: stored.value, created: false };
    const isHardware = accountUtils.isHwAccount({ accountId });
    if (!isHardware && !accountUtils.isHdAccount({ accountId })) {
      return undefined;
    }
    if (await this.isTempWalletAccount({ accountId })) return undefined;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const derive = vault.getLocalWalletCapability()?.deriveViewingKey;
    if (!derive) return undefined;
    let value: string;
    if (isHardware) {
      const deviceParams =
        await this.backgroundApi.serviceAccount.getWalletDeviceParams({
          walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
          hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
        });
      if (!deviceParams) return undefined;
      value = await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
        () => derive({ accountId, deviceParams }),
        { deviceParams, debugMethodName: 'privacyChain.deriveViewingKey' },
      );
    } else {
      let password =
        (await this.backgroundApi.servicePassword.hasCachedPassword())
          ? await this.backgroundApi.servicePassword.getCachedPassword()
          : undefined;
      if (!password) {
        ({ password } =
          await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount(
            {
              accountId,
              reason: EReasonForNeedPassword.CreateTransaction,
            },
          ));
      }
      if (!password) return undefined;
      value = await derive({ accountId, password });
    }
    // A derived key that differs from the stored identity stops here.
    await saveLocalWalletViewingKey({
      backgroundApi: this.backgroundApi,
      networkId,
      accountId,
      value,
    });
    return { value, created: !stored };
  }

  // Called once a password is cached: work that needs it (Monero key images) should not wait for
  // the next sync pass.
  async runLocalWalletPasswordWork(): Promise<void> {
    for (const networkId of await this.getLocalWalletNetworkIds()) {
      // eslint-disable-next-line no-await-in-loop
      const vault = await vaultFactory.getChainOnlyVault({ networkId });
      const capability = requireLocalWalletCapability(vault);
      // eslint-disable-next-line no-await-in-loop
      const accounts = await this.listScannableAccounts(capability);
      const accountIds = accounts.map(({ accountId }) => accountId);
      if (accountIds.length) {
        // eslint-disable-next-line no-await-in-loop
        await this.doLocalWalletPasswordWork({ networkId, accountIds });
      }
    }
  }

  private async publishLocalWalletBalanceChanges({
    networkId,
    accountIds,
    capability,
  }: {
    networkId: string;
    accountIds: string[];
    capability?: ILocalWalletCapability;
  }): Promise<void> {
    if (!accountIds.length) return;
    const affected = new Set(accountIds);
    try {
      const localWallet =
        capability ?? (await this.requireAccountCapability(networkId));
      if (localWallet.getBalanceRefreshAliases) {
        (await localWallet.getBalanceRefreshAliases({ accountIds })).forEach(
          (id) => affected.add(id),
        );
      } else {
        for (const accountId of accountIds) {
          // eslint-disable-next-line no-await-in-loop
          const aliases = await localWallet.getAccountAliases({ accountId });
          aliases.forEach((id) => affected.add(id));
        }
      }
    } catch (e) {
      console.error('[privacy-chain] balance refresh alias lookup failed', {
        networkId,
        ...describePrivacyChainError(e),
      });
    }
    this.clearInFlightLocalWalletReads({
      networkId,
      accountIds: [...affected],
    });
    const accounts = [...affected].map((accountId) => ({
      networkId,
      accountId,
    }));
    for (const account of accounts) {
      notifyLocalWalletBalanceChanged({
        backgroundApi: this.backgroundApi,
        ...account,
        refreshTokenList: false,
      });
    }
    appEventBus.emit(EAppEventBusNames.RefreshTokenList, { accounts });
  }

  // Funds a send must first verify, on the device or by unlocking, for the send
  // page to explain before either asks; undefined when none.
  @backgroundMethod()
  async getLocalWalletVerifyAmount({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<string | undefined> {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const needsVerify =
      (await vault.localWalletHasDeviceWork()) ||
      (await vault.localWalletHasPasswordWork());
    if (!needsVerify) return undefined;
    const balance = await this.getLocalWalletAccountBalance({
      networkId,
      accountId,
    });
    return balance?.frozen?.find(({ reason }) => reason === 'needsPassword')
      ?.amountParsed;
  }

  // The user asked to confirm funds that need the password: prompt even when background work would
  // not.
  @backgroundMethod()
  @toastLocalWalletError()
  async verifyLocalWalletWithPassword(params: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    await this.confirmLocalWalletFunds(params);
  }

  // Passive check on entering a send: scanning accounts only, with a cached password only; failures
  // are logged, never toasted. Nothing asks here: the send page explains and asks once the user sends.
  @backgroundMethod()
  async maybeVerifyLocalWalletOnSend(params: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    try {
      const state = await this.getLocalWalletAccountState(params);
      if (!state.enabled) return;
      await this.doLocalWalletPasswordWork({
        networkId: params.networkId,
        accountIds: [params.accountId],
      });
    } catch (e) {
      console.error('[privacy-chain] send verification skipped', {
        networkId: params.networkId,
        ...describePrivacyChainError(e),
      });
    }
  }

  private async confirmLocalWalletFunds({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    // A hardware account confirms the same funds with its device instead.
    if (await vault.localWalletHasDeviceWork()) {
      const deviceParams =
        await this.backgroundApi.serviceAccount.getWalletDeviceParams({
          walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
          hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
        });
      if (!deviceParams) return;
      const changed =
        await this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
          () => vault.localWalletDoDeviceWork({ deviceParams }),
          { deviceParams, debugMethodName: 'privacyChain.syncKeyImages' },
        );
      if (changed) {
        await this.publishLocalWalletBalanceChanges({
          networkId,
          accountIds: [accountId],
          capability: vault.getLocalWalletCapability(),
        });
      }
      return;
    }
    if (!(await vault.localWalletHasPasswordWork())) {
      return;
    }
    const { password } =
      await this.backgroundApi.servicePassword.promptPasswordVerifyByAccount({
        accountId,
        reason: EReasonForNeedPassword.CreateTransaction,
      });
    if (await vault.localWalletDoPasswordWork({ password })) {
      await this.publishLocalWalletBalanceChanges({
        networkId,
        accountIds: [accountId],
        capability: vault.getLocalWalletCapability(),
      });
    }
  }

  // Finishes password-gated work with a cached password only; never prompts. A failure is logged,
  // not raised.
  async doLocalWalletPasswordWork(
    candidate: Pick<IPrivacyChainSyncCandidate, 'networkId' | 'accountIds'>,
  ): Promise<boolean> {
    const changedAccountIds: string[] = [];
    let capability: ILocalWalletCapability | undefined;
    try {
      if (!(await this.backgroundApi.servicePassword.hasCachedPassword())) {
        return false;
      }
      for (const accountId of candidate.accountIds) {
        // eslint-disable-next-line no-await-in-loop
        const vault = await vaultFactory.getVault({
          networkId: candidate.networkId,
          accountId,
        });
        // eslint-disable-next-line no-await-in-loop
        if (!(await vault.localWalletHasPasswordWork())) {
          // eslint-disable-next-line no-continue
          continue;
        }
        // Never prompts: skips when the user requires re-entry on every transaction.
        if (
          // eslint-disable-next-line no-await-in-loop
          await this.backgroundApi.servicePassword.isAlwaysReenterPassword(
            EReasonForNeedPassword.CreateTransaction,
          )
        ) {
          break;
        }
        const password =
          // eslint-disable-next-line no-await-in-loop
          await this.backgroundApi.servicePassword.getCachedPassword();
        if (!password) {
          break;
        }
        // eslint-disable-next-line no-await-in-loop
        if (await vault.localWalletDoPasswordWork({ password })) {
          changedAccountIds.push(accountId);
          capability ??= vault.getLocalWalletCapability?.();
        }
      }
    } catch (e) {
      console.error('[privacy-chain] password work failed', {
        networkId: candidate.networkId,
        ...describePrivacyChainError(e),
      });
    }
    await this.publishLocalWalletBalanceChanges({
      networkId: candidate.networkId,
      accountIds: changedAccountIds,
      capability,
    });
    return changedAccountIds.length > 0;
  }

  // Blocks left to scan, from the last published position. Null means not known yet.
  // Any account's long catch-up starts the light, not only the one on screen.
  async getPublishedRemainingBlocks({
    networkId,
  }: {
    networkId: string;
  }): Promise<number | null> {
    return getPrivacyChainFurthestBlocksLeft(
      (await privacyChainAtom.get()).progress,
      networkId,
    );
  }

  @backgroundMethod()
  @toastLocalWalletError()
  async startForegroundBoost({
    networkId,
    accountId,
    trigger,
  }: {
    networkId: string;
    // Only automatic triggers are size-gated; a manual press is honoured without it.
    accountId?: string;
    trigger: IPrivacyChainBoostTrigger;
  }): Promise<void> {
    if (trigger === 'manual-sync') {
      await this.startUserSync({ networkId, accountId });
      return;
    }
    const remainingBlocks = await this.getPublishedRemainingBlocks({
      networkId,
    });
    if (!(await this.getLocalWalletNetworkIds()).includes(networkId)) {
      return;
    }
    if (
      !shouldStartBoost({
        trigger,
        networkId,
        remainingBlocks,
        pausedByUser: this.boostPausedByNetwork[networkId],
      })
    ) {
      return;
    }
    await this.requestForegroundScan(networkId);
  }

  // Every scan the user starts (Sync, Continue, enable, a rescan, a retry) comes through here: it
  // lifts a chain pause, forces a pass even at an unchanged tip, and shows Preparing at once.
  private async startUserSync({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId?: string;
  }): Promise<void> {
    // Landing on the aggregate view is not a request to catch any chain up.
    if (networkUtils.isAllNetwork({ networkId })) return;
    if (!(await this.getLocalWalletNetworkIds()).includes(networkId)) return;
    // A pass must follow, or nothing clears Preparing on a chain already at its tip.
    this.forgetRuntimeSyncState(networkId);
    this.clearSyncFailureBackoff(networkId);
    await this.publishSyncError(networkId, undefined);
    await this.setChainPaused(networkId, false);
    // Held by metered data, no pass would run to clear Preparing; the light offers the data choice.
    if (!(await this.isScanHeldByMeteredData())) {
      await this.setAccountsPreparing({
        networkId,
        accountIds: accountId
          ? [accountId]
          : (
              await this.listScannableAccounts(
                await this.requireAccountCapability(networkId),
              )
            ).map((account) => account.accountId),
      });
    }
    void this.recoverQuarantinedNetwork(networkId).catch((error: unknown) => {
      console.error('[privacy-chain] quarantine recovery failed', {
        networkId,
        error: error instanceof Error ? error.message : String(error),
      });
    });
    await this.requestForegroundScan(networkId);
  }

  private async isScanHeldByMeteredData(): Promise<boolean> {
    return (
      this.deviceIsCellular !== false &&
      !(await this.isPrivacySyncOnCellularAllowed())
    );
  }

  // Wants the foreground pace. Held by metered data, the request stands so the light can offer the
  // data choice.
  private async requestForegroundScan(networkId: string): Promise<void> {
    this.foregroundBoostRequestedByNetwork[networkId] = true;
    await this.publishBoostingNetworks();
    if (await this.isScanHeldByMeteredData()) {
      return;
    }
    await this.init();
    this.shortenStartupQuietWindow();
    this.scheduleBackgroundSync(0);
  }

  // The chain switch: a paused network does no scanning until a Sync, through page visits and
  // restarts alike.
  @backgroundMethod()
  @toastLocalWalletError()
  async pauseLocalWalletScan({
    networkId,
  }: {
    networkId: string;
  }): Promise<void> {
    await this.runLocalWalletLifecycle({
      event: 'networkPause',
      targets: [{ scope: 'accounts', networkId, accountIds: [] }],
    });
  }

  // Saved before the tick reads it, so the next launch starts paused too.
  private async setChainPaused(networkId: string, paused: boolean) {
    if (paused) {
      this.boostPausedByNetwork[networkId] = true;
    } else if (this.boostPausedByNetwork[networkId]) {
      delete this.boostPausedByNetwork[networkId];
    } else {
      return;
    }
    this.clearInFlightLocalWalletReads({ networkId });
    try {
      await this.backgroundApi.simpleDb.privacyChainState.setNetworkPaused({
        networkId,
        paused,
      });
    } catch (error) {
      console.error('[privacy-chain] could not save the chain pause', {
        networkId,
        ...describePrivacyChainError(error),
      });
    }
  }

  // Gate two: device cellular state reported by the UI (only it sees NetInfo). Native fails closed
  // until main reports it; other targets start non-cellular.
  deviceIsCellular: boolean | undefined = platformEnv.isNative
    ? undefined
    : false;

  // Persisted cellular-data consent, mirrored so the synchronous tick can answer gate two.
  private allowCellularSyncCache = false;

  // Last published scan position per `networkId:accountId`, for the speed added to progress.
  private scanRateSamples?: Map<string, IPrivacyChainScanRateSample>;

  @backgroundMethod()
  async isPrivacySyncOnCellularAllowed(): Promise<boolean> {
    this.allowCellularSyncCache =
      await this.backgroundApi.simpleDb.privacyChainState.getAllowCellularSync();
    await this.publishAllowCellularSync();
    return this.allowCellularSyncCache;
  }

  // Only once read or set: the cache starts as not allowed before the stored answer is known.
  private async publishAllowCellularSync() {
    const allow = this.allowCellularSyncCache;
    const scanAllowed = isPrivacySyncSchedulingAllowed({
      deviceIsCellular: this.deviceIsCellular,
      allowPrivacySyncOnCellular: allow,
    });
    await privacyChainAtom.set((value) =>
      value.allowCellularSync === allow && value.scanAllowed === scanAllowed
        ? value
        : { ...value, allowCellularSync: allow, scanAllowed },
    );
  }

  // Asked by a chain between scan steps, so a pause or a lost data consent stops the turn in flight.
  // From memory only: both are kept current as the user changes them.
  async isLocalWalletScanHeld(networkId: string): Promise<boolean> {
    return (
      !!this.boostPausedByNetwork[networkId] ||
      !isPrivacySyncSchedulingAllowed({
        deviceIsCellular: this.deviceIsCellular,
        allowPrivacySyncOnCellular: this.allowCellularSyncCache,
      })
    );
  }

  async isLocalWalletScanAllowed(): Promise<boolean> {
    return isPrivacySyncSchedulingAllowed({
      deviceIsCellular: this.deviceIsCellular,
      allowPrivacySyncOnCellular: await this.isPrivacySyncOnCellularAllowed(),
    });
  }

  @backgroundMethod()
  async setDeviceNetworkState({
    isCellular,
  }: {
    isCellular: boolean | undefined;
  }): Promise<void> {
    const changed = this.deviceIsCellular !== isCellular;
    const onKnownNetwork = isCellular !== undefined;
    this.deviceIsCellular = isCellular;
    await this.publishBoostingNetworks();
    if (changed && onKnownNetwork) {
      await this.clearSyncFailures(await this.getLocalWalletNetworkIds());
      this.scheduleBackgroundSync(0);
    } else if (isCellular === false) {
      this.scheduleBackgroundSync(0);
    }
  }

  // Failures seen on an earlier node, network or data choice say nothing about the current one.
  private async clearSyncFailures(networkIds: string[]): Promise<void> {
    for (const networkId of networkIds) {
      this.clearSyncFailureBackoff(networkId);
      // eslint-disable-next-line no-await-in-loop
      await this.publishSyncError(networkId, undefined);
    }
  }

  @backgroundMethod()
  @toastLocalWalletError()
  async setAllowCellularSync({ allow }: { allow: boolean }): Promise<void> {
    await this.backgroundApi.simpleDb.privacyChainState.setAllowCellularSync({
      allow,
    });
    this.allowCellularSyncCache = allow;
    await this.publishAllowCellularSync();
    await this.publishBoostingNetworks();
    if (allow) {
      await this.clearSyncFailures(await this.getLocalWalletNetworkIds());
      this.scheduleBackgroundSync(0);
    }
  }

  // Requested but blocked by gate two; the banner reads this to offer the metered-data toggle.
  isNetworkBoostBlockedByData(networkId: string): boolean {
    return (
      !!this.foregroundBoostRequestedByNetwork[networkId] &&
      this.deviceIsCellular !== false &&
      !this.allowCellularSyncCache
    );
  }

  // Read synchronously by the tick, so gate two is answered from the primed cache (see init).
  isNetworkForegroundHot(networkId: string): boolean {
    if (!this.foregroundBoostRequestedByNetwork[networkId]) {
      return false;
    }
    if (this.boostPausedByNetwork[networkId]) {
      return false;
    }
    return !this.isNetworkBoostBlockedByData(networkId);
  }

  async onLocalWalletNodeChanged({
    networkIds,
  }: {
    networkIds: string[];
  }): Promise<void> {
    const localWalletNetworkIds = await this.getLocalWalletNetworkIds();
    const changed = networkIds.filter((networkId) =>
      localWalletNetworkIds.includes(networkId),
    );
    if (!changed.length) return;
    await this.clearSyncFailures(changed);
    this.scheduleBackgroundSync(0);
  }

  @backgroundMethod()
  async wakeLocalWalletSync(): Promise<void> {
    await this.init();
    this.scheduleBackgroundSync(0);
  }

  // A privacy token or send page opened: catch up now, or at the startup floor. Lights nothing; the
  // automatic rules still decide the light.
  @backgroundMethod()
  async onLocalWalletPageOpened({
    networkId,
  }: {
    networkId: string;
  }): Promise<void> {
    if (!(await this.getLocalWalletNetworkIds()).includes(networkId)) return;
    await this.init();
    this.shortenStartupQuietWindow();
    this.scheduleBackgroundSync(0);
  }

  @backgroundMethod()
  @toastLocalWalletError()
  async refreshLocalWalletAccount({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<{
    scanRequested: boolean;
    afterSequence?: number;
    sessionId?: string;
  }> {
    if (isLocalWalletPrivacyDisabled(networkId)) {
      return { scanRequested: false };
    }
    if (!(await this.getLocalWalletNetworkIds()).includes(networkId)) {
      return { scanRequested: false };
    }
    const capability = await this.requireAccountCapability(networkId);
    const state = await capability.getAccountState({ accountId });
    if (!state.enabled || state.paused) return { scanRequested: false };
    await this.assertNotTempWalletAccount(accountId);
    // An explicit refresh keeps the account from being the next to rotate out.
    await this.backgroundApi.simpleDb.privacyChainState
      .touchAccountSyncSlot({ networkId, accountId })
      .catch(() => undefined);
    // A paused chain stays paused; the caller re-reads the stored balance.
    if (this.boostPausedByNetwork[networkId]) return { scanRequested: false };
    const afterSequence =
      this.caughtUpSequenceByAccount?.get(`${networkId}:${accountId}`) ?? 0;
    const sessionId = this.getScanCompletionSessionId();
    // An explicit refresh checks even an unchanged tip.
    this.forgetRuntimeSyncState(networkId);
    this.clearSyncFailureBackoff(networkId);
    await this.publishSyncError(networkId, undefined);
    // Lights the indicator only for a large catch-up, like any automatic start.
    await this.startForegroundBoost({
      networkId,
      accountId,
      trigger: 'auto-backfill',
    });
    // Held by metered data: request it anyway so the light offers the data choice, unless the
    // account is synced and has nothing to wait for.
    const scanAllowed = await this.isLocalWalletScanAllowed();
    if (
      !scanAllowed &&
      (await this.getLocalWalletNetworkIds()).includes(networkId)
    ) {
      const view = await this.getLocalWalletAccountSyncView({
        networkId,
        accountId,
      }).catch(() => undefined);
      if (view?.status !== 'synced') {
        this.foregroundBoostRequestedByNetwork[networkId] = true;
        await this.publishBoostingNetworks();
      }
    }
    this.shortenStartupQuietWindow();
    await this.wakeLocalWalletSync();
    return { scanRequested: scanAllowed, afterSequence, sessionId };
  }

  private scanCompletionSessionId?: string;

  private getScanCompletionSessionId() {
    return (this.scanCompletionSessionId ??= generateUUID());
  }

  // Per `networkId:accountId`: when a send page asked for a sync before sending.
  private sendSyncRequestedAt?: Map<string, number>;

  // Completion sequence numbers distinguish passes even within one millisecond.
  private caughtUpSequence = 0;

  private sendSyncAfterSequence?: Map<string, number>;

  private caughtUpSequenceByAccount?: Map<string, number>;

  // Per network: when the passes following a broadcast are due.
  private followUpSyncDueAt?: Map<string, number[]>;

  // Activations still waiting for their first caught-up pass; telemetry only.
  private firstSyncPending?: Map<
    string,
    { enabledAt: number; failureReported: boolean }
  >;

  // Only sends drawing on a localScan pool, on a chain whose policy asks.
  private async isSendSyncRequired({
    networkId,
    sourcePool,
  }: {
    networkId: string;
    sourcePool: string | undefined;
  }): Promise<boolean> {
    if (!sourcePool) return false;
    const settings = await getVaultSettings({ networkId });
    const pool = settings.localWallet?.pools.find(
      ({ key }) => key === sourcePool,
    );
    if (pool?.source !== 'localScan') return false;
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    return !!vault.getLocalWalletCapability()?.syncPolicy.sendSync;
  }

  // A pass already running when the page asked counts once it ends, as a
  // sync in progress does in Ledger Live.
  private isSendSyncSatisfied(key: string): boolean {
    const requestedAt = this.sendSyncRequestedAt?.get(key);
    return (
      requestedAt !== undefined &&
      (this.caughtUpSequenceByAccount?.get(key) ?? 0) >
        (this.sendSyncAfterSequence?.get(key) ?? 0)
    );
  }

  private isNetworkSendSyncPending(networkId: string): boolean {
    const now = Date.now();
    for (const [key, requestedAt] of this.sendSyncRequestedAt ?? []) {
      if (
        key.startsWith(`${networkId}:`) &&
        now - requestedAt < PRIVACY_CHAIN_SEND_SYNC_HOT_MS &&
        !this.isSendSyncSatisfied(key)
      ) {
        return true;
      }
    }
    return false;
  }

  // Called on entering a send's amount step; the send waits for this sync.
  @backgroundMethod()
  async requestLocalWalletSendSync({
    networkId,
    accountId,
    sourcePool,
  }: {
    networkId: string;
    accountId: string;
    sourcePool: string | undefined;
  }): Promise<void> {
    if (!(await this.isSendSyncRequired({ networkId, sourcePool }))) return;
    const state = await this.getLocalWalletAccountState({
      networkId,
      accountId,
    });
    if (!state.enabled) return;
    (this.sendSyncRequestedAt ??= new Map()).set(
      `${networkId}:${accountId}`,
      Date.now(),
    );
    (this.sendSyncAfterSequence ??= new Map()).set(
      `${networkId}:${accountId}`,
      this.caughtUpSequence ?? 0,
    );
    await this.refreshLocalWalletAccount({ networkId, accountId });
  }

  // Reached in-process from ServiceSend once a broadcast is accepted: one pass
  // now and the rest at the chain's interval, so change and the sent
  // transaction show without waiting for the tip poll.
  async onLocalWalletTransactionBroadcast({
    networkId,
    encodedTx,
  }: {
    networkId: string;
    encodedTx: IEncodedTx;
  }): Promise<void> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const capability = vault.getLocalWalletCapability();
    const sendSync = capability?.syncPolicy.sendSync;
    if (!sendSync || !capability?.isLocalScanTransaction?.(encodedTx)) return;
    const now = Date.now();
    (this.followUpSyncDueAt ??= new Map()).set(
      networkId,
      Array.from(
        { length: sendSync.followUpSyncs },
        (_, index) => now + index * sendSync.followUpIntervalMs,
      ),
    );
    await this.init();
    this.shortenStartupQuietWindow();
    this.scheduleBackgroundSync(0);
  }

  // A due follow-up syncs its network even at an unchanged tip. All due times
  // are taken at once, so a scan held back meanwhile catches up in one pass.
  private takeDueFollowUpSyncs(now: number) {
    for (const [networkId, dueAt] of this.followUpSyncDueAt ?? []) {
      const later = dueAt.filter((time) => time > now);
      if (later.length === dueAt.length) {
        // eslint-disable-next-line no-continue
        continue;
      }
      this.forgetRuntimeSyncState(networkId);
      if (later.length) {
        this.followUpSyncDueAt?.set(networkId, later);
      } else {
        this.followUpSyncDueAt?.delete(networkId);
      }
    }
  }

  private getFollowUpSyncDelayMs(now: number): number | undefined {
    const dueAt = [...(this.followUpSyncDueAt?.values() ?? [])].flat();
    return dueAt.length ? Math.max(0, Math.min(...dueAt) - now) : undefined;
  }

  // Before the pass publishes, so a send page woken by the publish reads it.
  private noteCaughtUpAccounts(networkId: string, accountIds: string[]) {
    const now = Date.now();
    this.caughtUpSequence = (this.caughtUpSequence ?? 0) + 1;
    this.caughtUpSequenceByAccount ??= new Map();
    for (const accountId of accountIds) {
      const key = `${networkId}:${accountId}`;
      this.caughtUpSequenceByAccount.set(key, this.caughtUpSequence);
      const pending = this.firstSyncPending?.get(key);
      if (pending) {
        this.firstSyncPending?.delete(key);
        defaultLogger.wallet.privacyChain.privacyFirstSyncCompleted({
          networkId,
          walletType: getPrivacyChainWalletType(accountId),
          durationBucket: getPrivacySyncDurationBucket(now - pending.enabledAt),
        });
      }
    }
  }

  // Once per activation: the scheduler retries, so completion may still follow.
  private reportFirstSyncFailure<TError>({
    networkId,
    accountIds,
    error,
  }: {
    networkId: string;
    // Undefined: every activation on the network.
    accountIds?: string[];
    error: TError;
  }) {
    const now = Date.now();
    for (const [key, pending] of this.firstSyncPending ?? []) {
      const accountId = key.slice(networkId.length + 1);
      if (
        !key.startsWith(`${networkId}:`) ||
        pending.failureReported ||
        (accountIds && !accountIds.includes(accountId))
      ) {
        // eslint-disable-next-line no-continue
        continue;
      }
      pending.failureReported = true;
      defaultLogger.wallet.privacyChain.privacyFirstSyncFailed({
        networkId,
        walletType: getPrivacyChainWalletType(accountId),
        durationBucket: getPrivacySyncDurationBucket(now - pending.enabledAt),
        reason: getPrivacyFirstSyncFailureReason(error),
      });
    }
  }

  private inFlightLocalWalletReads?: Map<string, Promise<unknown>>;

  private coalesceInFlightLocalWalletRead<T>(
    key: string,
    read: () => Promise<T>,
  ): Promise<T> {
    const reads = (this.inFlightLocalWalletReads ??= new Map());
    const existing = reads.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
    const promise = read().finally(() => {
      if (this.inFlightLocalWalletReads?.get(key) === promise) {
        this.inFlightLocalWalletReads.delete(key);
      }
    });
    reads.set(key, promise);
    return promise;
  }

  private clearInFlightLocalWalletReads({
    networkId,
    accountIds,
  }: {
    networkId: string;
    accountIds?: string[];
  }) {
    const reads = this.inFlightLocalWalletReads;
    if (!reads?.size) return;
    if (!accountIds?.length) {
      const marker = `:${networkId}:`;
      for (const key of reads.keys()) {
        if (key.includes(marker)) {
          reads.delete(key);
        }
      }
      return;
    }
    for (const accountId of accountIds) {
      const suffix = `:${networkId}:${accountId}`;
      for (const key of reads.keys()) {
        if (key.endsWith(suffix)) {
          reads.delete(key);
        }
      }
    }
  }

  @backgroundMethod()
  async getLocalWalletLastSyncedAt({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<number | undefined> {
    return this.coalesceInFlightLocalWalletRead(
      `lastSyncedAt:${networkId}:${accountId}`,
      async () => {
        const record =
          await this.backgroundApi.simpleDb.privacyChainCache.getLastSync({
            accountId,
          });
        if (
          record?.networkId !== networkId ||
          !(await this.backgroundApi.simpleDb.privacyChainState.isAccountSyncCurrent(
            { accountId, epoch: record.epoch, allowPaused: true },
          ))
        ) {
          return undefined;
        }
        return record.syncedAt;
      },
    );
  }

  async onLocalWalletAccountsChanged({
    networkId,
    accountIds,
    backfillActive,
    change,
  }: {
    networkId: string;
    accountIds: string[];
    backfillActive: boolean;
    change?: 'syncState';
  }): Promise<void> {
    this.clearInFlightLocalWalletReads({ networkId, accountIds });
    appEventBus.emit(EAppEventBusNames.LocalWalletAccountsChanged, {
      networkId,
      accountIds,
      ...(change ? { change } : {}),
    });
    this.clearSyncFailureBackoff(networkId);
    this.markLocalWalletOrphanCleanupDue(networkId);
    const generation = this.orphanCleanupGeneration.get(networkId);
    if (backfillActive) {
      for (const accountId of accountIds) {
        this.backfillActiveByAccount[accountId] = true;
      }
    } else {
      // A newer change (a quick re-enable) overtakes this stop.
      await this.forgetAccountScanState({
        networkId,
        accountIds,
        isCurrent: () =>
          generation === this.orphanCleanupGeneration.get(networkId),
      });
      await this.refreshAutoBoost({
        networkId,
        capability: await this.requireAccountCapability(networkId),
      });
    }
    await this.init();
    this.scheduleBackgroundSync(0);
    appEventBus.emit(
      EAppEventBusNames.RefreshTokenList,
      accountIds.length
        ? {
            accounts: accountIds.map((accountId) => ({
              accountId,
              networkId,
            })),
          }
        : undefined,
    );
    appEventBus.emit(EAppEventBusNames.RefreshHistoryList, undefined);
  }

  // The one executor for every lifecycle event (vaults/localWallet/lifecycle.ts): stop scheduling,
  // rotate epochs, delete runtime data, then keys/journals/caches, storage, memory, then notify the
  // UI. App Reset skips networks whose runtime drop failed; any other failure stops the event.
  async runLocalWalletLifecycle({
    event,
    targets,
    walletIds = [],
    rescanFrom,
  }: {
    event: ILocalWalletLifecycleEvent;
    targets: ILocalWalletLifecycleTarget[];
    walletIds?: string[];
    rescanFrom?: IRescanLocalWalletFrom;
  }): Promise<{ failedNetworkIds: string[] }> {
    const clearsAppStorage =
      event === 'appReset' && resetUtils.getIsResetting();
    const actions = planLocalWalletLifecycle(event);
    // The startup retry also uses appReset, but only a full Reset App clears
    // these records with appStorage.clear().
    const plan = clearsAppStorage
      ? actions.filter((action) => action.step !== 'hostRecords')
      : actions;
    // Travel Mode masks the records but not the runtime's own storage; the event would destroy real
    // scan data while everything naming it reads as absent.
    if (
      event !== 'appReset' &&
      plan.some(
        (action) => 'dataClass' in action && action.dataClass === 'runtimeRows',
      ) &&
      (await this.isPersistenceMasked())
    ) {
      throw new OneKeyLocalError(
        'privacy-chain: local scan data cannot change in Travel Mode',
      );
    }
    const failedNetworkIds = new Set<string>();
    const liveTargets = () =>
      targets.filter(
        ({ networkId }) => !networkId || !failedNetworkIds.has(networkId),
      );
    // Once runtime data is gone the rest is best-effort, or caches and pages would describe
    // destroyed data.
    let runtimeDone = false;
    const cleanupResult: { error?: Error } = {};
    const runStep = async (step: string, run: () => Promise<void>) => {
      try {
        await run();
      } catch (e) {
        if (
          !runtimeDone ||
          (step === 'viewingKeys:delete' && event === 'appReset')
        )
          throw e;
        // Finish cache/UI cleanup, but never report a successful key deletion.
        if (step === 'viewingKeys:delete' || event === 'deleteLocalData')
          cleanupResult.error ??=
            e instanceof Error
              ? e
              : new OneKeyLocalError(
                  'privacy chain: local data cleanup failed',
                );
        console.error('[privacy-chain] lifecycle cleanup step failed', {
          event,
          step,
          ...describePrivacyChainError(e),
        });
      }
    };
    for (const action of plan) {
      if (action.step === 'stopScheduling') {
        // eslint-disable-next-line no-await-in-loop
        await this.stopLocalWalletScheduling({ mode: action.mode, targets });
      } else if (
        action.step === 'rotateEpoch' ||
        action.step === 'settleEpoch'
      ) {
        // eslint-disable-next-line no-await-in-loop
        await runStep(action.step, () =>
          this.backgroundApi.simpleDb.privacyChainState.rotateAccountEpochs({
            accountIds: uniq(targets.flatMap(({ accountIds }) => accountIds)),
          }),
        );
        for (const { networkId, accountIds } of liveTargets()) {
          if (networkId && accountIds.length) {
            this.clearInFlightLocalWalletReads({ networkId, accountIds });
          }
        }
      } else if (action.step === 'notify') {
        // eslint-disable-next-line no-await-in-loop
        await runStep(action.step, () =>
          this.notifyLocalWalletLifecycle({ event, targets: liveTargets() }),
        );
      } else {
        for (const target of liveTargets()) {
          try {
            // eslint-disable-next-line no-await-in-loop
            await runStep(`${action.dataClass}:${action.effect}`, () =>
              this.applyLocalWalletLifecycleEffect({
                event,
                action,
                target,
                walletIds,
                rescanFrom,
                clearsAppStorage,
              }),
            );
          } catch (e) {
            if (event !== 'appReset' || !target.networkId) {
              throw e;
            }
            failedNetworkIds.add(target.networkId);
            console.error('[privacy-chain] could not wipe local scan data', {
              networkId: target.networkId,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }
        if (action.step === 'runtime') {
          runtimeDone = true;
        }
      }
    }
    if (cleanupResult.error && event !== 'appReset') throw cleanupResult.error;
    return { failedNetworkIds: [...failedNetworkIds] };
  }

  // 'waitForTick' stops the scan in flight (deleting under it can leave the database and viewing
  // keys on disk) but keeps timers, so a startup retry does not cancel the first tick. 'halt' stops
  // every timer for good.
  private async stopLocalWalletScheduling({
    mode,
    targets,
  }: {
    mode: 'waitForTick' | 'halt';
    targets: ILocalWalletLifecycleTarget[];
  }): Promise<void> {
    if (mode === 'halt') {
      if (this.syncTimer) {
        clearTimeout(this.syncTimer);
        this.syncTimer = undefined;
      }
      this.schedulingHalted = true;
      clearInterval(this.periodicSyncTimer);
      this.periodicSyncTimer = undefined;
      return;
    }
    if (!this.syncTickRunning) return;
    for (const { networkId, capability } of targets) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await capability?.recoverFromTimeout();
      } catch (e) {
        console.error('[privacy-chain] could not stop a scan before reset', {
          networkId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    const waitUntil = Date.now() + PRIVACY_CHAIN_DROP_LOCAL_DATA_TIMEOUT_MS;
    while (this.syncTickRunning && Date.now() < waitUntil) {
      // eslint-disable-next-line no-await-in-loop
      await timerUtils.wait(200);
    }
  }

  private async applyLocalWalletLifecycleEffect({
    event,
    action,
    target,
    walletIds,
    rescanFrom,
    clearsAppStorage,
  }: {
    event: ILocalWalletLifecycleEvent;
    action: Extract<ILocalWalletLifecycleAction, { dataClass: unknown }>;
    target: ILocalWalletLifecycleTarget;
    walletIds: string[];
    rescanFrom?: IRescanLocalWalletFrom;
    clearsAppStorage: boolean;
  }): Promise<void> {
    const { backgroundApi } = this;
    const stateDb = backgroundApi.simpleDb.privacyChainState;
    const { scope, networkId, capability, accountIds } = target;
    const runtimeAccountIds = target.runtimeAccountIds ?? accountIds;
    const forEachAccount = async (fn: (accountId: string) => Promise<void>) => {
      for (const accountId of accountIds) {
        // eslint-disable-next-line no-await-in-loop
        await fn(accountId);
      }
    };
    switch (`${action.dataClass}:${action.effect}`) {
      case 'deviceState:rewritePendingDrop':
      case 'genericStorage:clearedWithAppStorage':
      case 'localHistory:clearedWithAppStorage':
      case 'walletState:clearedWithAppStorage':
        return;
      case 'runtimeRows:unlessAlias':
        if (!capability || !networkId) return;
        for (const accountId of runtimeAccountIds) {
          const { orphaned } =
            // eslint-disable-next-line no-await-in-loop
            await capability.deleteRuntimeAccount({ accountId });
          if (orphaned) {
            // eslint-disable-next-line no-await-in-loop
            await stateDb.markRuntimeOrphans({ networkId });
          }
        }
        return;
      case 'runtimeRows:rebuild':
        if (capability?.resetStorage) {
          await capability.resetStorage();
          return;
        }
        for (const accountId of runtimeAccountIds) {
          // eslint-disable-next-line no-await-in-loop
          await capability?.rewindAccount({ accountId });
        }
        return;
      case 'runtimeRows:rewind':
        for (const accountId of runtimeAccountIds) {
          // eslint-disable-next-line no-await-in-loop
          await (rescanFrom
            ? capability?.rescan({ accountId, from: rescanFrom })
            : capability?.rewindAccount({ accountId }));
        }
        return;
      case 'runtimeRows:dropNetwork':
        if (!capability || !networkId) return;
        await this.dropNetworkLocalData(capability);
        if (!clearsAppStorage) {
          await stateDb.clearRuntimeOrphans({ networkId });
        }
        return;
      case 'accountState:delete':
        if (scope === 'network' && networkId) {
          await stateDb.removeNetworkAccounts({ networkId });
        }
        await forEachAccount((accountId) =>
          stateDb.removeAccount({ accountId }),
        );
        return;
      case 'accountState:pause':
        await forEachAccount(async (accountId) => {
          await capability?.disableAccount({ accountId });
        });
        return;
      case 'accountState:keepBirthday':
        if (target.preserveAuthorization) return;
        await forEachAccount((accountId) =>
          stateDb.clearAccountScanData({ accountId }),
        );
        return;
      case 'viewingKeys:delete':
        if (target.preserveAuthorization) return;
        if (scope === 'network' && networkId) {
          await removeNetworkLocalWalletViewingKeys({
            backgroundApi,
            networkId,
          });
        }
        await removeLocalWalletViewingKeys({ backgroundApi, accountIds });
        return;
      case 'zcashTransparentJournal:delete':
        await backgroundApi.simpleDb.privacyChainJournal.removeAccounts({
          accountIds,
        });
        return;
      case 'zcashTransparentJournal:dropExpired':
      case 'zcashTransparentJournal:clearPending':
        if (!networkId) return;
        await forEachAccount(async (accountId) => {
          await capability?.clearPendingSends?.({
            networkId,
            accountId,
            scope: action.effect === 'clearPending' ? 'pending' : 'expired',
          });
        });
        return;
      case 'xmrSent:delete':
        await backgroundApi.simpleDb.privacyChainXmrSent.removeAccounts({
          accountIds,
        });
        return;
      case 'zcashSent:delete':
        await backgroundApi.simpleDb.privacyChainZcashSent.removeAccounts({
          accountIds,
        });
        return;
      case 'displayCaches:delete':
        if (scope === 'app') {
          await clearLocalWalletBalances({ backgroundApi });
          return;
        }
        if (scope === 'network' && networkId) {
          await removeNetworkLastLocalWalletBalances({
            backgroundApi,
            networkId,
          });
        }
        await removeLastLocalWalletBalances({ backgroundApi, accountIds });
        return;
      case 'chainTips:delete':
        if (scope === 'app' || networkId) {
          await removeLastLocalWalletChainTips({
            backgroundApi,
            networkId: scope === 'app' ? undefined : networkId,
          });
        }
        return;
      case 'walletState:delete':
        for (const walletId of walletIds) {
          // eslint-disable-next-line no-await-in-loop
          await stateDb.removeWalletState({ walletId });
        }
        return;
      case 'genericStorage:delete':
        if (!networkId) return;
        await forEachAccount((accountId) =>
          this.forgetCachedLocalWalletBalance({ networkId, accountId }),
        );
        return;
      case 'localHistory:delete':
        if (!networkId) return;
        // Per account: one whose row is gone must not stop the others.
        await forEachAccount((accountId) =>
          this.clearAccountLocalHistory({ networkId, accountId }),
        );
        return;
      case 'memoryCaches:delete':
      case 'memoryCaches:restartScan':
        if (scope === 'app') {
          await this.forEachLocalWalletCapability(async (each) =>
            each.forgetMemoryCaches?.({}),
          );
        } else {
          await capability?.forgetMemoryCaches?.({
            accountIds: scope === 'network' ? undefined : accountIds,
          });
        }
        if (event === 'appReset' || event === 'travelMode') {
          await stateDb.forgetAccountEpochs();
        }
        if (action.effect === 'delete') {
          if (networkId) {
            await this.forgetAccountScanState({ networkId, accountIds });
          }
          return;
        }
        // A rescan starts over and keeps Preparing.
        if (networkId) {
          await this.forgetPublishedProgress({ networkId, accountIds });
        }
        for (const accountId of accountIds) {
          this.backfillActiveByAccount[accountId] = true;
        }
        return;
      case 'memoryCaches:progressOnly':
        if (networkId) {
          await this.forgetAccountScanState({ networkId, accountIds });
        }
        return;
      case 'memoryCaches:pauseFlag':
        if (networkId) {
          await this.setChainPaused(networkId, true);
        }
        return;
      default:
        throw new OneKeyLocalError(
          `privacy-chain: no lifecycle handler for ${action.dataClass}:${action.effect}`,
        );
    }
  }

  // The one way a stopped account's scan state goes: turned off, data deleted, deleted, or no longer
  // scannable (a wallet made temporary). Its position and Preparing go together, so no stop can leave
  // Preparing waiting for a position that never comes. `isStopped` is read when the state is written.
  private async forgetStoppedAccountScanState(
    isStopped: (networkId: string, accountId: string) => boolean,
  ): Promise<void> {
    const isStoppedKey = (key: string) => {
      const separator = key.indexOf(':');
      return (
        separator > 0 &&
        isStopped(key.slice(0, separator), key.slice(separator + 1))
      );
    };
    // Deleting the visited key is safe while a Map iterates.
    for (const byKey of [this.scanRateSamples, this.sendSyncRequestedAt]) {
      for (const key of byKey?.keys() ?? []) {
        if (isStoppedKey(key)) byKey?.delete(key);
      }
    }
    await privacyChainAtom.set((value) => {
      const progress = Object.fromEntries(
        Object.entries(value.progress).filter(([key]) => !isStoppedKey(key)),
      );
      const preparingAccountKeys = value.preparingAccountKeys.filter(
        (key) => !isStoppedKey(key),
      );
      const completedScanByAccount = Object.fromEntries(
        Object.entries(value.completedScanByAccount ?? {}).filter(
          ([key]) => !isStoppedKey(key),
        ),
      );
      if (
        Object.keys(progress).length === Object.keys(value.progress).length &&
        preparingAccountKeys.length === value.preparingAccountKeys.length &&
        Object.keys(completedScanByAccount).length ===
          Object.keys(value.completedScanByAccount ?? {}).length
      ) {
        return value;
      }
      return {
        ...value,
        progress,
        preparingAccountKeys,
        completedScanByAccount,
      };
    });
  }

  private async forgetAccountScanState({
    networkId,
    accountIds,
    isCurrent = () => true,
  }: {
    networkId: string;
    accountIds: string[];
    isCurrent?: () => boolean;
  }): Promise<void> {
    if (accountIds.length === 0) return;
    for (const accountId of accountIds) {
      delete this.backfillActiveByAccount[accountId];
    }
    await this.forgetStoppedAccountScanState(
      (each, accountId) =>
        each === networkId && accountIds.includes(accountId) && isCurrent(),
    );
  }

  private async forgetPublishedProgress({
    networkId,
    accountIds,
  }: {
    networkId: string;
    accountIds: string[];
  }): Promise<void> {
    if (accountIds.length === 0) return;
    // A rescan starts its speed over: blocks done jumping with the new start is not speed.
    for (const accountId of accountIds) {
      this.scanRateSamples?.delete(`${networkId}:${accountId}`);
    }
    await privacyChainAtom.set((value) => {
      const progress = { ...value.progress };
      const completedScanByAccount = { ...value.completedScanByAccount };
      for (const accountId of accountIds) {
        delete progress[`${networkId}:${accountId}`];
        delete completedScanByAccount[`${networkId}:${accountId}`];
      }
      return { ...value, progress, completedScanByAccount };
    });
  }

  private async notifyLocalWalletLifecycle({
    event,
    targets,
  }: {
    event: ILocalWalletLifecycleEvent;
    targets: ILocalWalletLifecycleTarget[];
  }): Promise<void> {
    const runtimeChanged = [
      'deleteAccount',
      'deleteWallet',
      'deleteLocalData',
      'resetSyncStorage',
      'rescan',
    ].includes(event);
    for (const { networkId, accountIds } of targets) {
      if (!networkId) {
        // eslint-disable-next-line no-continue
        continue;
      }
      if (runtimeChanged) {
        if (accountIds.length) {
          this.clearInFlightLocalWalletReads({ networkId, accountIds });
        }
        this.markLocalWalletOrphanCleanupDue(networkId);
        // A size or similar answer read before the change describes data that is gone.
        forgetLocalWalletDisplayReads({ networkId });
      }
      if (accountIds.length) {
        this.clearSyncFailureBackoff(networkId);
        appEventBus.emit(EAppEventBusNames.LocalWalletAccountsChanged, {
          networkId,
          accountIds,
          ...(event === 'networkPause' ? { change: 'syncState' as const } : {}),
        });
      }
    }
    if (event === 'networkPause') {
      await this.publishBoostingNetworks();
      return;
    }
    this.scheduleBackgroundSync(0);
    const refreshAccounts =
      targets.length > 0 &&
      targets.every(
        ({ networkId, accountIds }) =>
          Boolean(networkId) && accountIds.length > 0,
      )
        ? targets.flatMap(({ networkId, accountIds }) =>
            networkId
              ? accountIds.map((accountId) => ({ accountId, networkId }))
              : [],
          )
        : undefined;
    appEventBus.emit(
      EAppEventBusNames.RefreshTokenList,
      refreshAccounts?.length ? { accounts: refreshAccounts } : undefined,
    );
    appEventBus.emit(EAppEventBusNames.RefreshHistoryList, undefined);
  }

  // Wipes every client-side scan database before app storage clears. Each chain is time-bounded;
  // returns the networks whose wipe failed.
  @backgroundMethod()
  async dropAllLocalWalletData(): Promise<string[]> {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = undefined;
    }
    // Reset must stay available when storage is unreadable: an unreadable pending list means every
    // network may hold data.
    let pendingDrop: string[] | undefined;
    try {
      const [pendingNetworks, resetCleanup] = await Promise.all([
        this.backgroundApi.simpleDb.privacyChainState.getPendingLocalDataDrop(),
        readAppResetPrivacyCleanup(),
      ]);
      // A resumed reset may have already cleared the host records.
      if (resetCleanup?.networkIds !== null) {
        pendingDrop = uniq([
          ...pendingNetworks,
          ...(resetCleanup?.networkIds ?? []),
        ]);
      }
    } catch (e) {
      console.error('[privacy-chain] could not read pending wipes', {
        error: e instanceof Error ? e.message : String(e),
      });
    }
    // Skip loading a runtime for users who never used a privacy chain.
    const targets: ILocalWalletLifecycleTarget[] = [];
    const failedNetworkIds: string[] = [];
    for (const networkId of await this.getKnownLocalWalletNetworkIds()) {
      let capability: ILocalWalletCapability | undefined;
      let mayHoldData = true;
      try {
        // eslint-disable-next-line no-await-in-loop
        const vault = await vaultFactory.getChainOnlyVault({ networkId });
        capability = vault.getLocalWalletCapability();
        const hasLocalData = capability?.hasLocalData;
        if (hasLocalData && pendingDrop && !pendingDrop.includes(networkId)) {
          // eslint-disable-next-line no-await-in-loop
          mayHoldData = await hasLocalData();
        }
      } catch {
        // Unknown state: wipe it.
      }
      if (!mayHoldData) {
        // eslint-disable-next-line no-continue
        continue;
      }
      if (!capability) {
        failedNetworkIds.push(networkId);
        // eslint-disable-next-line no-continue
        continue;
      }
      targets.push({
        scope: 'network',
        networkId,
        capability,
        // eslint-disable-next-line no-await-in-loop
        accountIds: await this.listLocalWalletNetworkAccountIds({
          networkId,
          capability,
        }),
      });
    }
    if (targets.length === 0) {
      return failedNetworkIds;
    }
    const result = await this.runLocalWalletLifecycle({
      event: 'appReset',
      targets,
    });
    return [...failedNetworkIds, ...result.failedNetworkIds];
  }

  // Every account the network keeps anything for; an unreadable list is
  // empty here, since a network-wide wipe follows anyway.
  private async listLocalWalletNetworkAccountIds({
    networkId,
    capability,
  }: {
    networkId: string;
    capability: ILocalWalletCapability;
  }): Promise<string[]> {
    const [stateAccountIds, cleanupAccountIds] = await Promise.all([
      this.backgroundApi.simpleDb.privacyChainState
        .listAccountIds({ networkId })
        .catch(() => []),
      capability
        .listAccounts()
        .then(({ cleanupAccountIds: ids }) => ids)
        .catch(() => []),
    ]);
    return uniq([...stateAccountIds, ...cleanupAccountIds]);
  }

  private async dropNetworkLocalData(
    capability: ILocalWalletCapability,
  ): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        capability.dropLocalData?.(),
        new Promise((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new OneKeyLocalError('dropLocalData timed out')),
            PRIVACY_CHAIN_DROP_LOCAL_DATA_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Set while init retries wipes a failed App Reset left behind; sync ticks and enables wait on it.
  pendingLocalDataDropRetry: Promise<void> | undefined;

  // Once per launch. A network with local-wallet state again belongs to wallets added after the
  // reset; it stays marked for the next App Reset.
  async retryPendingLocalDataDrop(): Promise<void> {
    let pending: string[];
    try {
      const state = this.backgroundApi.simpleDb.privacyChainState;
      pending = await state.getPendingLocalDataDrop();
      const resetCleanup = await readAppResetPrivacyCleanup();
      if (resetCleanup) {
        const resetNetworks =
          resetCleanup.networkIds ??
          (await this.getKnownLocalWalletNetworkIds());
        pending = uniq([...pending, ...resetNetworks]);
        if (resetUtils.getIsResetting()) return;
        await state.setPendingLocalDataDrop({ networkIds: pending });
        await clearAppResetPrivacyCleanup(resetCleanup.id);
      }
    } catch (e) {
      console.error('[privacy-chain] could not read pending wipes', {
        error: e instanceof Error ? e.message : String(e),
      });
      return;
    }
    // A wipe the user asked for still runs on a delisted network; a network
    // this platform does not ship is never loaded.
    const knownNetworkIds = await this.getKnownLocalWalletNetworkIds();
    const droppedNetworkIds: string[] = [];
    for (const networkId of pending) {
      if (resetUtils.getIsResetting()) {
        return;
      }
      if (!knownNetworkIds.includes(networkId)) {
        // eslint-disable-next-line no-continue
        continue;
      }
      try {
        // eslint-disable-next-line no-await-in-loop
        const vault = await vaultFactory.getChainOnlyVault({ networkId });
        const capability = requireLocalWalletCapability(vault);
        const { cleanupAccountIds, storedAccountIds = cleanupAccountIds } =
          // eslint-disable-next-line no-await-in-loop
          await capability.listAccounts();
        if (storedAccountIds.length > 0) {
          // eslint-disable-next-line no-continue
          continue;
        }
        const { failedNetworkIds } =
          // eslint-disable-next-line no-await-in-loop
          await this.runLocalWalletLifecycle({
            event: 'appReset',
            targets: [
              {
                scope: 'network',
                networkId,
                capability,
                accountIds: cleanupAccountIds,
              },
            ],
          });
        if (failedNetworkIds.length === 0) {
          droppedNetworkIds.push(networkId);
        }
      } catch (e) {
        console.error('[privacy-chain] pending wipe retry failed', {
          networkId,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    if (droppedNetworkIds.length === 0 || resetUtils.getIsResetting()) {
      return;
    }
    try {
      await this.backgroundApi.simpleDb.privacyChainState.removePendingLocalDataDrop(
        { networkIds: droppedNetworkIds },
      );
    } catch (e) {
      console.error('[privacy-chain] could not clear pending wipes', {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Listed and delisted local-wallet networks: a delisted one still holds data.
  private async getKnownLocalWalletNetworkIds(): Promise<string[]> {
    let listedNetworkIds: string[] = [];
    try {
      listedNetworkIds = await this.getLocalWalletNetworkIds();
    } catch (e) {
      console.error('[privacy-chain] network list unreadable', {
        error: e instanceof Error ? e.message : String(e),
      });
    }
    return uniq([
      ...listedNetworkIds,
      ...(await this.getPresetLocalWalletNetworkIds()),
    ]);
  }

  presetLocalWalletNetworkIds: Promise<string[]> | undefined;

  // Presets are fixed per build (Web ships none of these networks).
  private getPresetLocalWalletNetworkIds(): Promise<string[]> {
    this.presetLocalWalletNetworkIds ??= (async () => {
      const ids: string[] = [];
      for (const network of getPresetNetworks()) {
        if (!networkUtils.isLocalWalletNetwork({ networkId: network.id })) {
          // eslint-disable-next-line no-continue
          continue;
        }
        try {
          // eslint-disable-next-line no-await-in-loop
          const settings = await getVaultSettings({ networkId: network.id });
          if (settings.localWallet) {
            ids.push(network.id);
          }
        } catch {
          // Not a candidate.
        }
      }
      return ids;
    })();
    return this.presetLocalWalletNetworkIds;
  }

  // Clears pending transactions for one account only.
  async clearLocalWalletPendingSends({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    if (!(await this.getLocalWalletNetworkIds()).includes(networkId)) {
      return;
    }
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    await this.runLocalWalletLifecycle({
      event: 'clearPending',
      targets: [
        {
          scope: 'accounts',
          networkId,
          capability: requireLocalWalletCapability(vault),
          accountIds: [accountId],
        },
      ],
    });
  }

  // The settings action for the selected account; on All Networks, its own account on each privacy
  // chain.
  async clearSelectedAccountLocalWalletPendingSends({
    networkId,
    accountId,
    indexedAccountId,
  }: {
    networkId: string;
    accountId?: string;
    indexedAccountId?: string;
  }): Promise<void> {
    const targets: { networkId: string; accountId: string }[] = [];
    if (!networkUtils.isAllNetwork({ networkId })) {
      if (accountId) {
        targets.push({ networkId, accountId });
      }
    } else if (indexedAccountId) {
      for (const localWalletNetworkId of await this.getLocalWalletNetworkIds()) {
        try {
          const { networkAccounts } =
            // eslint-disable-next-line no-await-in-loop
            await this.backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
              {
                networkId: localWalletNetworkId,
                indexedAccountId,
                excludeEmptyAccount: true,
              },
            );
          for (const { account } of networkAccounts) {
            if (account) {
              targets.push({
                networkId: localWalletNetworkId,
                accountId: account.id,
              });
            }
          }
        } catch (e) {
          console.error('[privacy-chain] could not resolve pending sends', {
            networkId: localWalletNetworkId,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
    }
    for (const target of targets) {
      // eslint-disable-next-line no-await-in-loop
      await this.clearLocalWalletPendingSends(target);
    }
  }

  @backgroundMethod()
  async markLocalDataDropPending({
    networkIds,
  }: {
    networkIds: string[];
  }): Promise<void> {
    await this.backgroundApi.simpleDb.privacyChainState.setPendingLocalDataDrop(
      {
        networkIds,
      },
    );
  }

  localWalletNetworkIdsCache: string[] | undefined;

  localWalletNetworkIdsCacheAt = 0;

  localWalletNetworkIdsPending: Promise<string[]> | undefined;

  private localWalletNetworkIdsGeneration = 0;

  // The networks that scan: listed, with privacy not switched off by the server.
  @backgroundMethod()
  async getLocalWalletNetworkIds(): Promise<string[]> {
    return (await this.getListedLocalWalletNetworkIds()).filter(
      (networkId) => !isLocalWalletPrivacyDisabled(networkId),
    );
  }

  @backgroundMethod()
  async getListedLocalWalletNetworkIds(): Promise<string[]> {
    if (
      !this.localWalletNetworkIdsCache ||
      Date.now() - this.localWalletNetworkIdsCacheAt >
        timerUtils.getTimeDurationMs({ minute: 1 })
    ) {
      const generation = this.localWalletNetworkIdsGeneration;
      this.localWalletNetworkIdsPending ??= Promise.resolve().then(async () => {
        try {
          const { networks } =
            await this.backgroundApi.serviceNetwork.getAllNetworks();
          const ids: string[] = [];
          for (const network of networks) {
            if (!networkUtils.isLocalWalletNetwork({ networkId: network.id })) {
              // eslint-disable-next-line no-continue
              continue;
            }
            try {
              // eslint-disable-next-line no-await-in-loop
              const settings = await getVaultSettings({
                networkId: network.id,
              });
              if (settings.localWallet) {
                ids.push(network.id);
              }
            } catch {
              // Not a candidate.
            }
          }
          if (this.localWalletNetworkIdsGeneration !== generation) {
            return this.getListedLocalWalletNetworkIds();
          }
          this.localWalletNetworkIdsCache = ids;
          this.localWalletNetworkIdsCacheAt = Date.now();
          return ids;
        } catch (error) {
          if (this.localWalletNetworkIdsGeneration !== generation) {
            return this.getListedLocalWalletNetworkIds();
          }
          throw error;
        } finally {
          if (this.localWalletNetworkIdsGeneration === generation) {
            this.localWalletNetworkIdsPending = undefined;
          }
        }
      });
      return this.localWalletNetworkIdsPending;
    }
    return this.localWalletNetworkIdsCache;
  }

  syncTickRunning = false;

  // Accounts whose last pass left backfill queued.
  backfillActiveByAccount: Record<string, boolean> = {};

  runtimeSyncState = new Map<string, IPrivacyChainRuntimeState>();

  // Promise.race does not cancel the losing sync. Quarantine the runtime until its writer finishes
  // or the carrier confirms replacement, or a second lease could write the same wallet DB.
  quarantinedSyncs = new Map<string, Promise<unknown>>();

  // Runs a quarantined runtime's next recovery attempt now.
  quarantineRecoveries = new Map<string, () => Promise<void>>();

  // Only an app restart (after updating the WebView) can change this.
  storageUnsupportedNetworkIds = new Set<string>();

  private quarantineStuckSync(
    {
      runtimeStateKey,
      capability,
    }: { runtimeStateKey: string; capability: ILocalWalletCapability },
    stuckSync: Promise<unknown>,
  ) {
    this.quarantinedSyncs.set(runtimeStateKey, stuckSync);
    const isCurrent = () =>
      this.quarantinedSyncs.get(runtimeStateKey) === stuckSync;
    const clearQuarantine = () => {
      if (isCurrent()) {
        this.quarantinedSyncs.delete(runtimeStateKey);
        this.quarantineRecoveries.delete(runtimeStateKey);
        this.scheduleBackgroundSync(0);
      }
    };
    if (capability.syncCompletionIsAuthoritative) {
      // Direct execution and desktop Worker replies settle only once
      // the writer has finished. A proxy timeout cannot prove that.
      void stuckSync.then(clearQuarantine, clearQuarantine);
    }
    // A failed recovery leaves the remote writer possibly running, so the runtime stays
    // quarantined; only a later recovery or a restart frees it.
    const [networkId] = runtimeStateKey.split('|');
    let failures = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let running: Promise<void> | undefined;
    // 'failed' and 'deferred' leave the runtime ours to recover; 'done' ends the attempts.
    const attempt = async (
      remountCarrier: boolean,
    ): Promise<'done' | 'failed' | 'deferred'> => {
      clearTimeout(retryTimer);
      if (!isCurrent()) return 'done';
      // A reset drops the calls of a send running on this runtime; recover once it is over.
      if (capability.isUserOperationActive?.()) return 'deferred';
      try {
        if (await capability.recoverFromTimeout({ remountCarrier })) {
          clearQuarantine();
        }
        return 'done';
      } catch (resetErr) {
        console.error('[privacy-chain] carrier timeout recovery failed', {
          runtimeStateKey,
          failures,
          error:
            resetErr instanceof Error ? resetErr.message : String(resetErr),
        });
        return isCurrent() ? 'failed' : 'done';
      }
    };
    // Only the first attempt and one the user starts may replace a carrier other features share;
    // timed retries restart this chain alone. A paused chain waits for Continue, which recovers it.
    const recoverNow = (remountCarrier: boolean): Promise<void> => {
      running ??= attempt(remountCarrier).then((outcome) => {
        running = undefined;
        if (outcome === 'done' || this.boostPausedByNetwork[networkId]) return;
        if (outcome === 'failed') failures += 1;
        // A deferred attempt keeps its right to replace the shared carrier.
        const retryRemountsCarrier = outcome === 'deferred' && remountCarrier;
        retryTimer = setTimeout(() => {
          if (!this.boostPausedByNetwork[networkId]) {
            void recoverNow(retryRemountsCarrier);
          }
        }, getQuarantineRecoveryDelayMs(failures));
      });
      return running;
    };
    this.quarantineRecoveries.set(runtimeStateKey, () => recoverNow(true));
    void recoverNow(true);
  }

  // A Sync on a stuck runtime asks for it to be replaced now. Still stuck afterwards, the chain
  // shows its error again instead of a Preparing nothing would clear.
  private async recoverQuarantinedNetwork(networkId: string) {
    const recoveries = [...this.quarantineRecoveries].filter(([key]) =>
      key.startsWith(`${networkId}|`),
    );
    if (!recoveries.length) return;
    await Promise.all(recoveries.map(([, recoverNow]) => recoverNow()));
    const stillStuck = [...this.quarantinedSyncs.keys()].some((key) =>
      key.startsWith(`${networkId}|`),
    );
    if (stillStuck) {
      await this.publishSyncError(networkId, 'runtimeUnavailable');
    }
  }

  private async noteStorageUnsupported(
    networkId: string,
    error: unknown,
  ): Promise<void> {
    if (
      !isLocalWalletStorageUnsupportedError(error) ||
      this.storageUnsupportedNetworkIds.has(networkId)
    ) {
      return;
    }
    this.storageUnsupportedNetworkIds.add(networkId);
    console.error('[privacy-chain] storage unsupported on this device', {
      networkId,
      ...describePrivacyChainError(error),
    });
    const storageUnsupportedNetworkIds = [...this.storageUnsupportedNetworkIds];
    await privacyChainAtom.set((value) => ({
      ...value,
      storageUnsupportedNetworkIds,
    }));
  }

  lastBackfillRuntimeStateKey: string | undefined;

  // A tick requested while one is running (account/network/cellular change)
  // must not wait for the next tip poll.
  syncTickRequested = false;

  syncTickStartedAt = 0;

  syncTickBusyLoggedAt = 0;

  async backgroundSyncTick() {
    if (resetUtils.getIsResetting()) {
      return;
    }
    if (this.pendingLocalDataDropRetry) {
      await this.pendingLocalDataDropRetry;
      if (resetUtils.getIsResetting()) {
        return;
      }
    }
    if (this.syncTickRunning) {
      this.syncTickRequested = true;
      // A tick that never returns silently stops every chain; log it at most every 15s.
      const runningMs = Date.now() - this.syncTickStartedAt;
      if (Date.now() - this.syncTickBusyLoggedAt > 15_000) {
        this.syncTickBusyLoggedAt = Date.now();
        console.log(
          '[privacy-chain:sched] tick refused: previous still running',
          {
            runningMs,
          },
        );
      }
      return;
    }
    this.syncTickRunning = true;
    this.syncTickStartedAt = Date.now();
    let continueDelayMs: number | undefined;
    try {
      if (!(await this.isLocalWalletScanAllowed())) {
        // Publish before returning, or the consent toggle disappears while scanning is held.
        await this.publishHeldScanProgress();
        return;
      }
      this.takeDueFollowUpSyncs(Date.now());
      let anyStateChanged = false;
      let retryNeeded = false;
      const seenAccountIds = new Set<string>();
      const seenRuntimeStateKeys = new Set<string>();
      const prunableNetworkIds = new Set<string>();
      const liveNetworkIds = new Set<string>();
      const enumerationGenerations = new Map(this.orphanCleanupGeneration);
      const candidates: IPrivacyChainSyncCandidate[] = [];
      for (const networkId of await this.getLocalWalletNetworkIds()) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const vault = await vaultFactory.getChainOnlyVault({ networkId });
          const capability = requireLocalWalletCapability(vault);
          // eslint-disable-next-line no-await-in-loop
          const accounts = await this.listScannableAccounts(capability);
          if (accounts.length === 0) {
            prunableNetworkIds.add(networkId);
            // eslint-disable-next-line no-continue
            continue;
          }
          const groups = new Map<string, string[]>();
          for (const { accountId, runtimeKey } of accounts) {
            // eslint-disable-next-line no-await-in-loop
            const dbAccount =
              await this.backgroundApi.serviceAccount.getDBAccountSafe({
                accountId,
              });
            if (!dbAccount) {
              // Deleted: removal GC purges it, pending transaction or not.
              // A missed removal event is picked up here.
              void this.gcRemovedAccounts();
              // eslint-disable-next-line no-continue
              continue;
            }
            seenAccountIds.add(accountId);
            liveNetworkIds.add(networkId);
            const group = groups.get(runtimeKey) ?? [];
            group.push(accountId);
            groups.set(runtimeKey, group);
          }
          // Liveness is fully known only here, so only here is pruning old UI state safe.
          prunableNetworkIds.add(networkId);
          if (groups.size === 0) {
            // eslint-disable-next-line no-continue
            continue;
          }
          // A paused chain does no work, not even the tip request; every scan trigger funnels
          // through this check.
          if (this.boostPausedByNetwork[networkId]) {
            // eslint-disable-next-line no-continue
            continue;
          }
          // Bounded manually: this await sits outside the watchdog, and a head request that never
          // answers would hold syncTickRunning forever.
          let tipTimer: ReturnType<typeof setTimeout> | undefined;
          // eslint-disable-next-line no-await-in-loop
          const chainTip = await Promise.race([
            capability.getChainTip(),
            new Promise<never>((_, reject) => {
              tipTimer = setTimeout(() => {
                reject(
                  new OneKeyLocalError(LOCAL_WALLET_CHAIN_TIP_TIMEOUT_MESSAGE),
                );
              }, PRIVACY_CHAIN_TIP_REQUEST_TIMEOUT_MS);
            }),
          ]).finally(() => clearTimeout(tipTimer));
          for (const [runtimeKey, rawAccountIds] of groups) {
            const groupedAccountIds = rawAccountIds.toSorted();
            const runtimeStateKey = `${networkId}|${runtimeKey}`;
            const accountSignature = groupedAccountIds.join('|');
            seenRuntimeStateKeys.add(runtimeStateKey);
            const previous = this.runtimeSyncState.get(runtimeStateKey);
            const hasBackfill = groupedAccountIds.some(
              (accountId) => this.backfillActiveByAccount[accountId],
            );
            const reason = getPrivacyChainSyncReason({
              previous,
              accountSignature,
              chainTip,
              hasBackfill,
            });
            if (reason) {
              candidates.push({
                networkId,
                runtimeStateKey,
                accountIds: groupedAccountIds,
                accountSignature,
                chainTip,
                reason,
                capability,
              });
            }
          }
        } catch (e) {
          retryNeeded = true;
          console.error('[privacy-chain] network enumeration failed', {
            networkId,
            ...describePrivacyChainError(e),
          });
          this.reportFirstSyncFailure({ networkId, error: e });
          // eslint-disable-next-line no-await-in-loop
          await this.publishSyncError(
            networkId,
            getLocalWalletSyncErrorKind(e),
          );
        }
      }

      const pickedAtMs = Date.now();
      // Backing off after failures, or resting between backfill turns.
      const waiting = candidates.filter(
        (c) => this.getSyncWaitUntilMs(c) > pickedAtMs,
      );
      const runnableCandidates = candidates.filter(
        (c) =>
          // A pause may arrive while enumeration is waiting for the node tip.
          !this.boostPausedByNetwork[c.networkId] &&
          !this.quarantinedSyncs.has(c.runtimeStateKey) &&
          !waiting.includes(c) &&
          !this.storageUnsupportedNetworkIds.has(c.networkId),
      );
      const candidate = pickPrivacyChainSyncCandidate(
        runnableCandidates,
        this.lastBackfillRuntimeStateKey,
      );
      if (candidate) {
        let cancelWatchdog: (() => void) | undefined;
        let syncPromise: ReturnType<
          ILocalWalletCapability['syncGroup']
        > | null = null;
        try {
          const syncEpochs = new Map(
            await Promise.all(
              candidate.accountIds.map(
                async (accountId) =>
                  [
                    accountId,
                    await this.backgroundApi.simpleDb.privacyChainState.getAccountEpoch(
                      { accountId },
                    ),
                  ] as const,
              ),
            ),
          );
          syncPromise = candidate.capability.syncGroup({
            accountIds: candidate.accountIds,
            chainTip: candidate.chainTip,
          });
          const result = await Promise.race([
            syncPromise,
            new Promise<never>((_, reject) => {
              const arm = () => {
                cancelWatchdog = setActiveTimeout(
                  () => {
                    // Waiting behind a send is not a stuck sync; give it a full window after the
                    // send.
                    if (candidate.capability.isUserOperationActive?.()) {
                      arm();
                      return;
                    }
                    reject(
                      new OneKeyLocalError(LOCAL_WALLET_SYNC_TIMEOUT_MESSAGE),
                    );
                  },
                  getLocalWalletRemoteConfig(candidate.networkId)
                    ?.syncTimeoutMs ??
                    candidate.capability.syncPolicy.maxSyncDurationMs,
                );
              };
              arm();
            }),
          ]);
          anyStateChanged = !!result.stateChanged;
          if (result.synced) {
            this.noteCaughtUpAccounts(
              candidate.networkId,
              result.caughtUpAccountIds ?? [],
            );
            this.syncFailureBackoff.delete(candidate.runtimeStateKey);
            // Keep completion and unchanged-tip bookkeeping atomic with respect to a refresh.
            // Once Refresh sees this sequence, its invalidation must not be overwritten below.
            this.runtimeSyncState.set(candidate.runtimeStateKey, {
              accountSignature: candidate.accountSignature,
              lastChainTip:
                result.chainTip ??
                candidate.chainTip ??
                this.runtimeSyncState.get(candidate.runtimeStateKey)
                  ?.lastChainTip ??
                null,
            });
            for (const accountId of candidate.accountIds) {
              this.backfillActiveByAccount[accountId] =
                !!result.backfillRemaining;
            }
            await this.publishSyncError(candidate.networkId, result.syncError);
          } else {
            // A pass that did not run says nothing about what is left; clearing the flag here
            // would leave the retry nothing to run until the tip moves.
            retryNeeded = true;
            this.recordSyncFailure(candidate.runtimeStateKey);
            if (result.syncError) {
              await this.publishSyncError(
                candidate.networkId,
                result.syncError,
              );
            }
          }
          // Publish while the wallet is still ours, so readers subscribe instead of polling.
          await this.publishScanProgress(
            candidate,
            result.synced
              ? new Map(
                  (result.caughtUpAccountIds ?? []).map((id) => [
                    id,
                    syncEpochs.get(id),
                  ]),
                )
              : undefined,
          );
          if (result.synced) {
            await this.runLocalWalletOrphanCleanupIfDue(candidate);
            await this.doLocalWalletPasswordWork(candidate);
          }
          // Derive the pace from the pass's published state, so the boost tracks sync distance, not
          // the open screen.
          await this.refreshAutoBoost(candidate);
          if (candidate.reason === 'backfill') {
            this.lastBackfillRuntimeStateKey = candidate.runtimeStateKey;
          }
          // Backfill continues after the chain's rest; tip-following waits for the next tip.
          if (result.backfillRemaining) {
            (this.backfillTurnEndedAt ??= new Map()).set(
              candidate.runtimeStateKey,
              Date.now(),
            );
            continueDelayMs = this.getBackfillRestMs(candidate);
          } else {
            this.backfillTurnEndedAt?.delete(candidate.runtimeStateKey);
          }
          // A send page still waiting gets another pass, even at an unchanged tip.
          if (
            result.synced &&
            this.isNetworkSendSyncPending(candidate.networkId)
          ) {
            this.runtimeSyncState.delete(candidate.runtimeStateKey);
            continueDelayMs ??= timerUtils.getTimeDurationMs({ seconds: 3 });
          }
        } catch (e) {
          retryNeeded = true;
          // A pass can fail while publishing after its tip was recorded. Keep that tip eligible
          // for the retry without overwriting any concurrent refresh invalidation.
          this.runtimeSyncState.delete(candidate.runtimeStateKey);
          // The watchdog abandons the await, not the operation; the losing promise is quarantined
          // below.
          const isWatchdogTimeout = isLocalWalletRuntimeTimeoutError(e);
          if (!isWatchdogTimeout) {
            // Timeouts are held back by quarantine instead.
            this.recordSyncFailure(candidate.runtimeStateKey);
          }
          // Quarantine before publishing the error: a failed atom write must not leave a writer
          // that is still running eligible for the retry.
          if (isWatchdogTimeout) {
            const stuckSync = syncPromise;
            if (!stuckSync) {
              throw e;
            }
            this.quarantineStuckSync(candidate, stuckSync);
          }
          this.reportFirstSyncFailure({
            networkId: candidate.networkId,
            accountIds: candidate.accountIds,
            error: e,
          });
          await this.noteStorageUnsupported(candidate.networkId, e);
          await this.publishSyncError(
            candidate.networkId,
            getLocalWalletSyncErrorKind(e),
          );
          // `message` is an opaque code; `operation`/`detail` name the failing call.
          console.error('[privacy-chain] background sync failed', {
            networkId: candidate.networkId,
            accountIds: candidate.accountIds,
            reason: candidate.reason,
            ...describePrivacyChainError(e),
          });
        } finally {
          cancelWatchdog?.();
        }
      }

      // Prune accounts that no longer exist so stale entries cannot block rescans.
      const accountSetUnchanged = [...this.orphanCleanupGeneration].every(
        ([networkId, generation]) =>
          generation === (enumerationGenerations.get(networkId) ?? 0),
      );
      if (accountSetUnchanged) {
        for (const staleId of Object.keys(this.backfillActiveByAccount)) {
          if (!seenAccountIds.has(staleId)) {
            delete this.backfillActiveByAccount[staleId];
          }
        }
        for (const runtimeStateKey of this.runtimeSyncState.keys()) {
          if (!seenRuntimeStateKeys.has(runtimeStateKey)) {
            this.runtimeSyncState.delete(runtimeStateKey);
          }
        }
      }
      const canPruneNetwork = (networkId: string) =>
        prunableNetworkIds.has(networkId) &&
        (this.orphanCleanupGeneration.get(networkId) ?? 0) ===
          (enumerationGenerations.get(networkId) ?? 0);
      let boostStateChanged = false;
      for (const networkId of prunableNetworkIds) {
        if (
          canPruneNetwork(networkId) &&
          !liveNetworkIds.has(networkId) &&
          (this.foregroundBoostRequestedByNetwork[networkId] ||
            this.boostPausedByNetwork[networkId])
        ) {
          delete this.foregroundBoostRequestedByNetwork[networkId];
          // eslint-disable-next-line no-await-in-loop
          await this.setChainPaused(networkId, false);
          boostStateChanged = true;
        }
      }
      // Backstop for every way an account stops scanning, including ones no path cleans up itself.
      await this.forgetStoppedAccountScanState(
        (networkId, accountId) =>
          canPruneNetwork(networkId) && !seenAccountIds.has(accountId),
      );
      await privacyChainAtom.set((value) => {
        const entries = Object.entries(value.syncErrorByNetworkId);
        const filtered = entries.filter(
          ([networkId]) =>
            !canPruneNetwork(networkId) || liveNetworkIds.has(networkId),
        );
        if (filtered.length === entries.length) {
          return value;
        }
        return {
          ...value,
          syncErrorByNetworkId: Object.fromEntries(filtered),
        };
      });
      if (boostStateChanged) {
        await this.publishBoostingNetworks();
      }
      if (anyStateChanged) {
        appEventBus.emit(
          EAppEventBusNames.RefreshTokenList,
          candidate?.accountIds.length
            ? {
                accounts: candidate.accountIds.map((accountId) => ({
                  accountId,
                  networkId: candidate.networkId,
                })),
              }
            : undefined,
        );
      }
      if (runnableCandidates.length > 1) {
        continueDelayMs = timerUtils.getTimeDurationMs({ seconds: 1 });
      } else if (retryNeeded) {
        // Hot networks retry faster than the background backoff, so a transient failure does not
        // freeze visible progress.
        const hot = candidates.some(
          (c) =>
            this.isNetworkForegroundHot(c.networkId) ||
            this.isNetworkSendSyncPending(c.networkId),
        );
        continueDelayMs = hot
          ? timerUtils.getTimeDurationMs({ seconds: 3 })
          : timerUtils.getTimeDurationMs({ seconds: 30 });
      }
      // A waiting chain wakes when its wait ends, even after another chain took this turn.
      if (waiting.length) {
        const waitEndsInMs = Math.max(
          timerUtils.getTimeDurationMs({ seconds: 1 }),
          Math.min(
            ...waiting.map((c) => this.getSyncWaitUntilMs(c) - Date.now()),
          ),
        );
        if (continueDelayMs === undefined || waitEndsInMs < continueDelayMs) {
          continueDelayMs = waitEndsInMs;
        }
      }
      const followUpDelayMs = this.getFollowUpSyncDelayMs(Date.now());
      if (
        followUpDelayMs !== undefined &&
        (continueDelayMs === undefined || followUpDelayMs < continueDelayMs)
      ) {
        continueDelayMs = followUpDelayMs;
      }
    } catch (e) {
      // Keep retrying when even error/cleanup publication fails, including turns held by backoff.
      continueDelayMs ??= timerUtils.getTimeDurationMs({ seconds: 30 });
      // Structured fields: Android logs render a thrown object as "[object Object]".
      console.error('[privacy-chain] background sync tick failed', {
        name: e instanceof Error ? e.name : typeof e,
        message: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      });
    } finally {
      this.syncTickRunning = false;
      if (this.syncTickRequested) {
        this.syncTickRequested = false;
        this.scheduleBackgroundSync(0);
      } else if (continueDelayMs !== undefined) {
        this.scheduleBackgroundSync(continueDelayMs);
      }
    }
  }

  // Per network: bumped when its account set changes; orphan cleanup is due until run at the
  // current value. Absent means 0, so every network is due once after startup.
  orphanCleanupGeneration = new Map<string, number>();

  orphanCleanupDoneGeneration = new Map<string, number>();

  markLocalWalletOrphanCleanupDue(networkId: string) {
    this.orphanCleanupGeneration.set(
      networkId,
      (this.orphanCleanupGeneration.get(networkId) ?? 0) + 1,
    );
  }

  // Runs after a turn that synced the network, so its runtime is ready. Never fails the turn;
  // bounded, else it stays due.
  private async runLocalWalletOrphanCleanupIfDue({
    networkId,
    capability,
  }: {
    networkId: string;
    capability: ILocalWalletCapability;
  }): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const generation = this.orphanCleanupGeneration.get(networkId) ?? 0;
      if (this.orphanCleanupDoneGeneration.get(networkId) === generation) {
        return;
      }
      const ran = await Promise.race([
        this.purgeLocalWalletRuntimeOrphans({ networkId, capability }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new OneKeyLocalError('privacy-chain: orphan cleanup timed out'),
            );
          }, PRIVACY_CHAIN_ORPHAN_CLEANUP_TIMEOUT_MS);
        }),
      ]);
      if (ran) {
        this.orphanCleanupDoneGeneration.set(networkId, generation);
      }
    } catch (e) {
      console.error('[privacy-chain] orphan cleanup failed', {
        networkId,
        ...describePrivacyChainError(e),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async isLocalWalletOrphanCleanupAllowed(
    networkId: string,
  ): Promise<boolean> {
    if (resetUtils.getIsResetting() || this.pendingLocalDataDropRetry) {
      return false;
    }
    // A quarantined turn may still be writing to the runtime.
    for (const runtimeStateKey of this.quarantinedSyncs.keys()) {
      if (runtimeStateKey.startsWith(`${networkId}|`)) {
        return false;
      }
    }
    // Asked directly: a masked database reads as empty, which would
    // otherwise look like "no accounts".
    return !(await this.isPersistenceMasked());
  }

  // Deletes runtime accounts that no live account keeps. Irreversible, so any
  // doubt skips the whole pass: false means it did not run and stays due.
  async purgeLocalWalletRuntimeOrphans({
    networkId,
    capability,
  }: {
    networkId: string;
    capability: ILocalWalletCapability;
  }): Promise<boolean> {
    const { listScanDataAccountIds, purgeRuntimeOrphans } = capability;
    if (!listScanDataAccountIds || !purgeRuntimeOrphans) {
      return true;
    }
    if (!(await this.isLocalWalletOrphanCleanupAllowed(networkId))) {
      return false;
    }
    // An enable registers its account before the pass could see it. Held
    // for the whole pass so none starts midway, but never waited for.
    const enableMutex = this.getEnableMutex(networkId);
    if (enableMutex.isLocked()) {
      return false;
    }
    return enableMutex.runExclusive(async () => {
      const scanDataAccountIds = await listScanDataAccountIds();
      if (!scanDataAccountIds) {
        return false;
      }
      // Hidden and locked passphrase wallets count as live here.
      const storedAccountIds = await this.readStoredAccountIds();
      if (!storedAccountIds) {
        return false;
      }
      const retained: ILocalWalletRetainedIdentity[] = [];
      for (const accountId of scanDataAccountIds) {
        // A removed account's data is GC's; a live alias still keeps its key.
        if (!storedAccountIds.has(accountId)) {
          // eslint-disable-next-line no-continue
          continue;
        }
        // The runtime names accounts by vkFp, so the record's is enough; no key is read.
        // eslint-disable-next-line no-await-in-loop
        const vkFp =
          await this.backgroundApi.simpleDb.privacyChainState.getAccountVkFp({
            networkId,
            accountId,
          });
        // Its runtime account cannot be told apart from an orphan.
        if (!vkFp) {
          return false;
        }
        retained.push({ accountId, vkFp });
      }
      if (!(await this.isLocalWalletOrphanCleanupAllowed(networkId))) {
        return false;
      }
      if (!(await purgeRuntimeOrphans({ retained }))) {
        return false;
      }
      await this.backgroundApi.simpleDb.privacyChainState.clearRuntimeOrphans({
        networkId,
      });
      return true;
    });
  }

  gcRunning = false;

  // A removal while a pass runs may land after that pass listed accounts.
  gcRequested = false;

  // Every live account on disk, hidden and locked passphrase wallets included (what
  // getDBAccountSafe resolves). Undefined when not known for certain: a failed read, or Travel
  // Mode's masked database.
  private async readStoredAccountIds(): Promise<Set<string> | undefined> {
    try {
      if (await this.isPersistenceMasked()) {
        return undefined;
      }
      const [{ accounts }, { indexedAccounts }] = await Promise.all([
        this.backgroundApi.serviceAccount.getAllAccounts(),
        this.backgroundApi.serviceAccount.getAllIndexedAccounts(),
      ]);
      const indexedAccountIds = new Set(indexedAccounts.map(({ id }) => id));
      const liveAccounts = accounts.filter(({ id, indexedAccountId }) => {
        const needsIndexedAccount =
          accountUtils.isHdAccount({ accountId: id }) ||
          accountUtils.isQrAccount({ accountId: id }) ||
          accountUtils.isHwAccount({ accountId: id });
        if (!needsIndexedAccount) return true;
        return !!indexedAccountId && indexedAccountIds.has(indexedAccountId);
      });
      return new Set(liveAccounts.map(({ id }) => id));
    } catch (e) {
      console.error('[privacy-chain] gc could not read accounts', {
        error: e instanceof Error ? e.message : String(e),
      });
      return undefined;
    }
  }

  private async isPersistenceMasked(): Promise<boolean> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.kind === 'masked';
  }

  async gcRemovedAccounts() {
    if (this.gcRunning) {
      this.gcRequested = true;
      return;
    }
    this.gcRunning = true;
    try {
      // Candidates are listed before accounts are read: data written after
      // the read belongs to an account the read already saw.
      const networks: {
        networkId: string;
        capability: ILocalWalletCapability;
        cleanupAccountIds: string[];
      }[] = [];
      // A delisted or privacy-disabled chain only stops scanning; a removed
      // account's data is still cleaned there.
      const knownNetworkIds = await this.getKnownLocalWalletNetworkIds();
      let everyChainListed = true;
      for (const networkId of knownNetworkIds) {
        try {
          const vault = await vaultFactory.getChainOnlyVault({ networkId });
          const capability = requireLocalWalletCapability(vault);
          const { cleanupAccountIds } = await capability.listAccounts();
          networks.push({ networkId, capability, cleanupAccountIds });
        } catch (e) {
          // One chain that cannot list its accounts must not stop the others.
          everyChainListed = false;
          console.error('[privacy-chain] gc list failed', {
            networkId,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
      // Unreadable host records must not stop the rest of GC; they are
      // retried on the next pass.
      const listOrEmpty = (name: string, list: Promise<string[]>) =>
        list.catch((e: unknown) => {
          console.error('[privacy-chain] gc could not read records', {
            name,
            error: e instanceof Error ? e.message : String(e),
          });
          return [] as string[];
        });
      const hostAccountIds = uniq(
        (
          await Promise.all([
            listOrEmpty(
              'keys',
              listLocalWalletViewingKeyAccountIds({
                backgroundApi: this.backgroundApi,
              }),
            ),
            listOrEmpty(
              'balances',
              listLastLocalWalletBalanceAccountIds({
                backgroundApi: this.backgroundApi,
              }),
            ),
            listOrEmpty(
              'journal',
              this.backgroundApi.simpleDb.privacyChainJournal.listAccountIds(),
            ),
            listOrEmpty(
              'xmrSent',
              this.backgroundApi.simpleDb.privacyChainXmrSent.listAccountIds(),
            ),
            listOrEmpty(
              'zcashSent',
              this.backgroundApi.simpleDb.privacyChainZcashSent.listAccountIds(),
            ),
          ])
        ).flat(),
      );
      const hasCandidates =
        networks.some(({ cleanupAccountIds }) => cleanupAccountIds.length) ||
        hostAccountIds.length > 0;
      if (hasCandidates) {
        // Purging is irreversible, so only a definite "not on disk" counts as
        // removed; without that answer the whole pass waits for the next one.
        const storedAccountIds = await this.readStoredAccountIds();
        if (!storedAccountIds) {
          return;
        }
        // An account a chain lists keeps its key until that chain removed
        // its runtime data: the key is what names it there.
        const chainAccountIds = new Set<string>();
        for (const { networkId, capability, cleanupAccountIds } of networks) {
          for (const accountId of cleanupAccountIds) {
            chainAccountIds.add(accountId);
            if (storedAccountIds.has(accountId)) {
              // eslint-disable-next-line no-continue
              continue;
            }
            try {
              await this.runLocalWalletLifecycle({
                event: 'deleteAccount',
                targets: [
                  {
                    scope: 'accounts',
                    networkId,
                    capability,
                    accountIds: [accountId],
                  },
                ],
              });
            } catch (e) {
              console.error('[privacy-chain] gc purge failed', {
                networkId,
                accountId,
                ...describePrivacyChainError(e),
              });
            }
          }
        }
        // Records no chain lists. A chain that could not list may still own
        // one, and its key may be all that names its runtime data.
        const hostOnlyAccountIds = everyChainListed
          ? hostAccountIds.filter(
              (accountId) =>
                !storedAccountIds.has(accountId) &&
                !chainAccountIds.has(accountId),
            )
          : [];
        if (hostOnlyAccountIds.length) {
          await this.runLocalWalletLifecycle({
            event: 'deleteAccount',
            targets: [{ scope: 'accounts', accountIds: hostOnlyAccountIds }],
          });
        }
      } else if (await this.isPersistenceMasked()) {
        // A masked database lists no wallets either.
        return;
      }
      // Passes survivors, not casualties: getWallets() hides locked passphrase
      // wallets, which are still live and must keep their state.
      const { wallets } =
        await this.backgroundApi.serviceAccount.getAllWallets();
      const liveWalletIds = new Set(wallets.map((w) => w.id));
      const goneWalletIds = (
        await this.backgroundApi.simpleDb.privacyChainState.listWalletStateIds()
      ).filter((walletId) => !liveWalletIds.has(walletId));
      if (goneWalletIds.length) {
        await this.runLocalWalletLifecycle({
          event: 'deleteWallet',
          targets: [{ scope: 'accounts', accountIds: [] }],
          walletIds: goneWalletIds,
        });
      }
    } catch (e) {
      console.error('[privacy-chain] gc failed', {
        message: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      });
    } finally {
      this.gcRunning = false;
      if (this.gcRequested) {
        this.gcRequested = false;
        void this.gcRemovedAccounts();
      }
    }
  }

  private async clearAccountLocalHistory({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    const dbAccount = await this.backgroundApi.serviceAccount.getDBAccountSafe({
      accountId,
    });
    if (!dbAccount) return;
    const [accountAddress, xpub] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        dbAccount,
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountXpub({
        dbAccount,
        accountId,
        networkId,
      }),
    ]);
    await this.backgroundApi.simpleDb.localHistory.clearAccountLocalHistory({
      networkId,
      accountAddress,
      xpub,
    });
  }

  repairMutexByAccount = new Map<string, Mutex>();

  private async repairLocalChainDataImpl(params: {
    networkId: string;
    accountId: string;
    mode: 'saved-birthday' | 'month' | 'height' | 'days';
    birthdayTimestamp?: number;
    birthdayHeight?: number;
    daysAgo?: number;
    forceReset?: boolean;
  }): Promise<void> {
    await this.assertNotTempWalletAccount(params.accountId);
    let mutex = this.repairMutexByAccount.get(params.accountId);
    if (!mutex) {
      mutex = new Mutex();
      this.repairMutexByAccount.set(params.accountId, mutex);
    }
    const lock = mutex;
    await this.runUserRescan(
      { networkId: params.networkId, accountId: params.accountId },
      async () => {
        try {
          await lock.runExclusive(() => this.runLocalChainDataRepair(params));
        } finally {
          if (!lock.isLocked()) {
            this.repairMutexByAccount.delete(params.accountId);
          }
        }
      },
    );
  }

  // A rescan or setup repair the user asked for shows as Preparing from the press, not once it is
  // done, then starts like Sync. A failure takes Preparing back.
  private async runUserRescan(
    { networkId, accountId }: { networkId: string; accountId?: string },
    run: () => Promise<void>,
  ): Promise<void> {
    const accountIds = await this.listUserRescanAccountIds({
      networkId,
      accountId,
    });
    await this.setAccountsPreparing({ networkId, accountIds });
    try {
      await run();
    } catch (error) {
      await this.clearAccountsPreparing({ networkId, accountIds });
      throw error;
    }
    if (accountIds.length) {
      await this.startUserSync({ networkId, accountId });
    }
  }

  // Who a rescan restarts: nobody on a paused chain, and no account paused on its own. Those keep
  // their new start until the user continues.
  private async listUserRescanAccountIds({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId?: string;
  }): Promise<string[]> {
    if (this.boostPausedByNetwork[networkId]) return [];
    const capability = await this.requireAccountCapability(networkId);
    if (accountId) {
      const state = await capability.getAccountState({ accountId });
      return state.enabled ? [accountId] : [];
    }
    return (await this.listScannableAccounts(capability)).map(
      (account) => account.accountId,
    );
  }

  private async runLocalChainDataRepair({
    networkId,
    accountId,
    mode,
    birthdayTimestamp,
    birthdayHeight,
    daysAgo,
    forceReset,
  }: {
    networkId: string;
    accountId: string;
    mode: 'saved-birthday' | 'month' | 'height' | 'days';
    birthdayTimestamp?: number;
    birthdayHeight?: number;
    daysAgo?: number;
    forceReset?: boolean;
  }): Promise<void> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const capability = requireLocalWalletCapability(vault);
    let rescanFrom: IRescanLocalWalletFrom | undefined;
    if (mode === 'saved-birthday') {
      // Only 'saved-birthday' may shortcut (reusing the active scan's start is
      // safe); explicit month/height repairs always run in full.
      if (this.backfillActiveByAccount[accountId] === true && !forceReset) {
        await this.restartLocalWalletScanDisplay({
          networkId,
          accountIds: await capability.getAccountAliases({ accountId }),
        });
        return;
      }
    } else if (mode === 'height') {
      if (!Number.isSafeInteger(birthdayHeight) || (birthdayHeight ?? 0) <= 0) {
        throw new OneKeyLocalError('Enter a valid block height');
      }
      rescanFrom = { type: 'height', height: birthdayHeight ?? 0 };
    } else if (mode === 'month') {
      if (
        !Number.isFinite(birthdayTimestamp) ||
        (birthdayTimestamp ?? 0) <= 0 ||
        (birthdayTimestamp ?? 0) > Date.now()
      ) {
        throw new OneKeyLocalError('Enter a valid recovery date');
      }
      rescanFrom = { type: 'timestamp', timestamp: birthdayTimestamp ?? 0 };
    } else {
      if (!Number.isFinite(daysAgo) || (daysAgo ?? -1) < 0) {
        throw new OneKeyLocalError('Enter a valid recovery date');
      }
      rescanFrom = { type: 'daysAgo', daysAgo: daysAgo ?? 0 };
    }
    // Aliases share the scanned data the rescan rebuilds.
    await this.runLocalWalletLifecycle({
      event: 'rescan',
      targets: [
        {
          scope: 'accounts',
          networkId,
          capability,
          accountIds: await capability.getAccountAliases({ accountId }),
          runtimeAccountIds: [accountId],
        },
      ],
      rescanFrom,
    });
  }

  // The scan in flight already starts from the saved birthday: nothing is
  // destroyed, the pages just start over from it.
  private async restartLocalWalletScanDisplay({
    networkId,
    accountIds,
  }: {
    networkId: string;
    accountIds: string[];
  }): Promise<void> {
    await Promise.all(
      accountIds.map((accountId) =>
        this.clearAccountLocalHistory({ networkId, accountId }),
      ),
    );
    await this.forgetPublishedProgress({ networkId, accountIds });
    for (const accountId of accountIds) {
      this.backfillActiveByAccount[accountId] = true;
    }
    this.scheduleBackgroundSync(0);
    appEventBus.emit(
      EAppEventBusNames.RefreshTokenList,
      accountIds.length
        ? {
            accounts: accountIds.map((accountId) => ({
              accountId,
              networkId,
            })),
          }
        : undefined,
    );
    appEventBus.emit(EAppEventBusNames.RefreshHistoryList, undefined);
  }

  // Single repair transaction for every reset path: sets the scan lower
  // bound, purges rebuildable cache, clears derived history. Never touches
  // keys or funds.
  @backgroundMethod()
  @toastLocalWalletError()
  async repairLocalChainData(params: {
    networkId: string;
    accountId: string;
    mode: 'saved-birthday' | 'month' | 'height';
    birthdayTimestamp?: number;
    birthdayHeight?: number;
  }): Promise<void> {
    await this.repairLocalChainDataImpl(params);
  }

  @backgroundMethod()
  @toastLocalWalletError()
  async resetLocalChainData(params: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    await this.repairLocalChainDataImpl({
      ...params,
      mode: 'saved-birthday',
      forceReset: true,
    });
  }

  // Settings 'Reset storage': every account with scan data on the network
  // scans again from its birthday; a paused one shows no balance until it
  // resumes.
  @backgroundMethod()
  @toastLocalWalletError()
  async clearTransactionHistoryCache(params?: {
    networkId: string;
  }): Promise<void> {
    const networkIds = params
      ? [params.networkId]
      : await this.getLocalWalletNetworkIds();
    for (const networkId of networkIds) {
      // eslint-disable-next-line no-await-in-loop
      const vault = await vaultFactory.getChainOnlyVault({ networkId });
      const capability = requireLocalWalletCapability(vault);
      // eslint-disable-next-line no-await-in-loop
      const target = await this.getLocalWalletResetTarget({
        networkId,
        capability,
      });
      // eslint-disable-next-line no-await-in-loop
      await this.runUserRescan({ networkId }, async () => {
        await this.runLocalWalletLifecycle({
          event: 'resetSyncStorage',
          targets: [target],
        });
      });
    }
  }

  // A chain that rebuilds its database touches every account holding scan
  // data. One that cannot rewinds account by account: only scanning ones,
  // since a paused account keeps its data and resume position, and an
  // identity once, since aliases share it.
  private async getLocalWalletResetTarget({
    networkId,
    capability,
  }: {
    networkId: string;
    capability: ILocalWalletCapability;
  }): Promise<ILocalWalletLifecycleTarget> {
    if (capability.resetStorage) {
      return {
        scope: 'accounts',
        networkId,
        capability,
        accountIds:
          (await this.backgroundApi.simpleDb.privacyChainState.listScanDataAccountIds(
            { networkId },
          )) ?? [],
      };
    }
    const processedRuntimeAccounts = new Set<string>();
    const runtimeAccountIds: string[] = [];
    const accountIds: string[] = [];
    const { accounts } = await capability.listAccounts();
    for (const {
      accountId,
      accountRuntimeKey,
      slotEnabled,
      syncEnabled,
    } of accounts) {
      if (!(slotEnabled ?? syncEnabled)) {
        // eslint-disable-next-line no-continue
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const dbAccount =
        await this.backgroundApi.serviceAccount.getDBAccountSafe({ accountId });
      if (
        !dbAccount ||
        // eslint-disable-next-line no-await-in-loop
        (await this.isTempWalletAccount({ accountId })) ||
        processedRuntimeAccounts.has(accountRuntimeKey)
      ) {
        // eslint-disable-next-line no-continue
        continue;
      }
      processedRuntimeAccounts.add(accountRuntimeKey);
      runtimeAccountIds.push(accountId);
      // eslint-disable-next-line no-await-in-loop
      accountIds.push(...(await capability.getAccountAliases({ accountId })));
    }
    return {
      scope: 'accounts',
      networkId,
      capability,
      accountIds: uniq(accountIds),
      runtimeAccountIds,
    };
  }

  // Upper bound for a typed sync start. Live only: a cached tip trails the chain and would reject real heights.
  @backgroundMethod()
  async getLocalWalletLatestHeight({
    networkId,
  }: {
    networkId: string;
  }): Promise<number | null> {
    if (this.boostPausedByNetwork[networkId]) return null;
    const { getLatestHeight } = await this.requireAccountCapability(networkId);
    if (!getLatestHeight) return null;
    return createTimeoutPromise({
      asyncFunc: () => getLatestHeight().catch(() => null),
      timeout: PRIVACY_CHAIN_TIP_REQUEST_TIMEOUT_MS,
      timeoutResult: null,
    });
  }

  // Generic UI talks to these; the chain vault's ILocalWalletCapability does the work.

  private async requireAccountCapability(networkId: string) {
    const settings = await getVaultSettings({ networkId });
    if (!settings.localWallet) {
      throw new OneKeyLocalError(
        `privacyChain: ${networkId} is not a local-wallet network`,
      );
    }
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const capability = vault.getLocalWalletCapability();
    if (!capability) {
      throw new OneKeyLocalError(
        `privacyChain: local wallet capability missing for ${networkId}`,
      );
    }
    return capability;
  }

  private async isTempWallet(walletId: string): Promise<boolean> {
    const wallet = await this.backgroundApi.serviceAccount.getWalletSafe({
      walletId,
      withoutRefill: true,
    });
    return wallet?.isTemp === true;
  }

  // A wallet the user chose not to keep never scans: that would leave its
  // viewing key and scan data on disk. Read live, since "Keep accessible"
  // can flip it either way.
  async isTempWalletAccount({
    accountId,
  }: {
    accountId: string;
  }): Promise<boolean> {
    return this.isTempWallet(
      accountUtils.getWalletIdFromAccountId({ accountId }),
    );
  }

  // Keeping a temp wallet (or no longer keeping it) decides whether its accounts may scan. Its pages
  // re-read at once; a pass follows under the usual rules.
  async onWalletTempStatusChanged({
    walletId,
  }: {
    walletId: string;
  }): Promise<void> {
    const networkIds = await this.getLocalWalletNetworkIds();
    if (!networkIds.length) return;
    const { accounts } =
      await this.backgroundApi.serviceAccount.getAllAccounts();
    const accountIds = accounts
      .map(({ id }) => id)
      .filter(
        (accountId) =>
          accountUtils.getWalletIdFromAccountId({ accountId }) === walletId,
      );
    if (!accountIds.length) return;
    for (const networkId of networkIds) {
      appEventBus.emit(EAppEventBusNames.LocalWalletAccountsChanged, {
        networkId,
        accountIds,
      });
    }
    // Only accounts that already hold privacy state can start or stop scanning.
    if (
      !(await this.backgroundApi.simpleDb.privacyChainState.hasWalletAccountRecords(
        { walletId },
      ))
    ) {
      return;
    }
    await this.init();
    this.shortenStartupQuietWindow();
    this.scheduleBackgroundSync(0);
  }

  private async assertNotTempWalletAccount(accountId: string): Promise<void> {
    if (await this.isTempWalletAccount({ accountId })) {
      throw new OneKeyLocalError({
        message: localWalletText(
          ETranslations.privacy_temp_wallet_unavailable__desc,
        ),
        autoToast: true,
      });
    }
  }

  private async listScannableAccounts(capability: ILocalWalletCapability) {
    const { accounts } = await capability.listAccounts();
    const isTempByWalletId = new Map<string, boolean>();
    const scannable: typeof accounts = [];
    for (const account of accounts) {
      if (!account.syncEnabled) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId: account.accountId,
      });
      let isTemp = isTempByWalletId.get(walletId);
      if (isTemp === undefined) {
        // eslint-disable-next-line no-await-in-loop
        isTemp = await this.isTempWallet(walletId);
        isTempByWalletId.set(walletId, isTemp);
      }
      if (!isTemp) {
        scannable.push(account);
      }
    }
    return scannable;
  }

  /**
   * Whether this account can use local-wallet scanning at all. Wallet type
   * is checked via the chain's keyringMap, so hardware/watch-only/imported
   * accounts aren't offered a toggle their keyring would refuse.
   */
  @backgroundMethod()
  async getLocalWalletAccountSupport({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<ILocalWalletAccountSupport> {
    return this.coalesceInFlightLocalWalletRead(
      `support:${networkId}:${accountId}`,
      async () => {
        const settings = await getVaultSettings({ networkId });
        if (!settings.localWallet) {
          return 'unsupported';
        }
        const vault = await vaultFactory.getChainOnlyVault({ networkId });
        if (!vault.supportsAccountWalletType({ accountId })) {
          return 'unsupported';
        }
        if (await this.isTempWalletAccount({ accountId })) {
          return 'tempWallet';
        }
        return 'supported';
      },
    );
  }

  @backgroundMethod()
  async getLocalWalletAccountState({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<ILocalWalletAccountState> {
    return this.coalesceInFlightLocalWalletRead(
      `state:${networkId}:${accountId}`,
      async () => {
        await this.backgroundApi.serviceCustomRpc.ensureLocalWalletRemoteConfigLoaded();
        const capability = await this.requireAccountCapability(networkId);
        const state = await capability.getAccountState({ accountId });
        // Reads as off: the scheduler skips it, so nothing would back "on".
        if (
          (state.enabled || state.paused) &&
          (await this.isTempWalletAccount({ accountId }))
        ) {
          return { ...state, enabled: false, paused: false };
        }
        // A server disable is unavailable, not a user pause that offers Resume.
        if (isLocalWalletPrivacyDisabled(networkId)) {
          return {
            ...state,
            enabled: false,
            paused: false,
            pendingOperation: undefined,
            privacyDisabled: true,
          };
        }
        return state;
      },
    );
  }

  enableMutexByNetwork = new Map<string, Mutex>();

  private accountDeletionJobs?: Map<string, Promise<void>>;
  private accountDeletionMutexByNetwork?: Map<string, Mutex>;

  async resumePendingAccountDeletions(): Promise<void> {
    try {
      const pending =
        await this.backgroundApi.simpleDb.privacyChainState.listPendingAccountDeletions();
      if (pending.length === 0) return;
      // A delisted network's deletions still run; a network this platform
      // does not ship is never loaded.
      const knownNetworkIds = await this.getKnownLocalWalletNetworkIds();
      await Promise.allSettled(
        pending
          .filter((request) => knownNetworkIds.includes(request.networkId))
          .map((request) => this.processPendingAccountDeletion(request)),
      );
    } catch (error) {
      console.error('[privacy-chain] could not read pending deletions', {
        ...describePrivacyChainError(error),
      });
    }
  }

  private processPendingAccountDeletion(
    request: IPrivacyChainPendingAccountDeletion,
    capability?: ILocalWalletCapability,
  ): Promise<void> {
    const jobs = (this.accountDeletionJobs ??= new Map<
      string,
      Promise<void>
    >());
    const key = `${request.networkId}:${request.accountId}:${request.requestId}`;
    const running = jobs.get(key);
    if (running) return running;
    const lanes = (this.accountDeletionMutexByNetwork ??= new Map<
      string,
      Mutex
    >());
    let lane = lanes.get(request.networkId);
    if (!lane) {
      lane = new Mutex();
      lanes.set(request.networkId, lane);
    }
    const job = lane
      .runExclusive(() =>
        this.finishPendingAccountDeletion(request, capability),
      )
      .catch((error: unknown) => {
        console.error('[privacy-chain] account deletion deferred', {
          networkId: request.networkId,
          accountId: request.accountId,
          ...describePrivacyChainError(error),
        });
        throw error;
      })
      .finally(() => {
        if (jobs.get(key) === job) jobs.delete(key);
      });
    jobs.set(key, job);
    return job;
  }

  // Only host writes share the enable mutex. A long runtime transaction must
  // not hold up saving a newly authorized user intent.
  private async finishPendingAccountDeletion(
    request: IPrivacyChainPendingAccountDeletion,
    providedCapability?: ILocalWalletCapability,
  ): Promise<void> {
    if (resetUtils.getIsResetting() || (await this.isPersistenceMasked()))
      return;
    const { networkId, accountId } = request;
    const stateDb = this.backgroundApi.simpleDb.privacyChainState;
    const readPending = async () =>
      (await stateDb.listPendingAccountDeletions()).find(
        (item) =>
          item.accountId === accountId &&
          item.networkId === networkId &&
          item.requestId === request.requestId,
      );
    const readTwinDeletions = () =>
      stateDb.listIdentityDeletions({ networkId, accountId });
    // Earlier authorization finishes before destructive work begins.
    const before = await this.getEnableMutex(networkId).runExclusive(
      async () => ({
        pending: await readPending(),
        twinDeletions: await readTwinDeletions(),
      }),
    );
    if (!before.pending) return;
    const capability =
      providedCapability ?? (await this.requireAccountCapability(networkId));
    const { orphaned } = await capability.deleteRuntimeAccount({
      accountId,
      deletionRequestId: request.requestId,
    });
    if (orphaned) await stateDb.markRuntimeOrphans({ networkId });
    await this.getEnableMutex(networkId).runExclusive(async () => {
      const current = await readPending();
      if (!current) return;
      // Twins deleted since before the runtime step kept no data alive there,
      // so it covered them. One re-enabled or deleted later runs its own.
      const twins = (await readTwinDeletions()).filter((twin) =>
        before.twinDeletions.some(
          (earlier) =>
            earlier.accountId === twin.accountId &&
            earlier.requestId === twin.requestId,
        ),
      );
      const twinIds = twins.map((twin) => twin.accountId);
      const targets: ILocalWalletLifecycleTarget[] = [
        {
          scope: 'accounts',
          networkId,
          capability,
          accountIds: [accountId],
          runtimeAccountIds: [],
          preserveAuthorization: current.reenabled,
        },
      ];
      const notices = [
        { accountIds: [accountId], backfillActive: !!current.reenabled },
      ];
      if (twinIds.length > 0) {
        targets.push({
          scope: 'accounts',
          networkId,
          capability,
          accountIds: twinIds,
          runtimeAccountIds: [],
        });
        notices.push({ accountIds: twinIds, backfillActive: false });
      }
      await this.runLocalWalletLifecycle({ event: 'deleteLocalData', targets });
      for (const done of [request, ...twins]) {
        // eslint-disable-next-line no-await-in-loop
        await stateDb.completeAccountDeletion(done);
      }
      for (const notice of notices) {
        void this.onLocalWalletAccountsChanged({ networkId, ...notice }).catch(
          (error: unknown) => {
            console.error(
              '[privacy-chain] deletion completion notification failed',
              {
                ...describePrivacyChainError(error),
              },
            );
          },
        );
      }
    });
  }

  private getEnableMutex(networkId: string): Mutex {
    let mutex = this.enableMutexByNetwork.get(networkId);
    if (!mutex) {
      mutex = new Mutex();
      this.enableMutexByNetwork.set(networkId, mutex);
    }
    return mutex;
  }

  // Rotation spans networks, so enables queue here before any network lock.
  private syncSlotMutex?: Mutex;

  private getSyncSlotMutex(): Mutex {
    this.syncSlotMutex ??= new Mutex();
    return this.syncSlotMutex;
  }

  // Past the shared ceiling, pauses the least recently used accounts; their
  // data and resume position stay. Callers hold the sync slot mutex.
  private async releaseSyncSlots({
    keep,
  }: {
    keep?: { networkId: string; accountId: string };
  } = {}): Promise<void> {
    const stateDb = this.backgroundApi.simpleDb.privacyChainState;
    const slots = new Map<string, IPrivacyChainSyncSlot>();
    let keepKey: string | undefined;
    for (const networkId of await this.getLocalWalletNetworkIds()) {
      // eslint-disable-next-line no-await-in-loop
      const capability = await this.requireAccountCapability(networkId);
      // eslint-disable-next-line no-await-in-loop
      const { accounts } = await capability.listAccounts();
      for (const account of accounts) {
        if (!(account.slotEnabled ?? account.syncEnabled)) {
          // eslint-disable-next-line no-continue
          continue;
        }
        const key = `${networkId}|${account.accountRuntimeKey}`;
        if (
          keep?.networkId === networkId &&
          keep.accountId === account.accountId
        ) {
          keepKey = key;
        }
        // eslint-disable-next-line no-await-in-loop
        const times = await stateDb.getAccountSyncSlotTimes({
          networkId,
          accountId: account.accountId,
        });
        const slot = slots.get(key) ?? {
          key,
          networkId,
          accountIds: [],
          releasable: true,
        };
        slot.accountIds.push(account.accountId);
        // Aliases share the slot, so it is as recent as its most recent alias.
        slot.refreshedAt = Math.max(
          slot.refreshedAt ?? 0,
          times.refreshedAt ?? 0,
        );
        slot.enabledAt = Math.max(slot.enabledAt ?? 0, times.enabledAt ?? 0);
        slots.set(key, slot);
      }
    }
    // A re-enabled account holds its slot while old runtime cleanup finishes.
    for (const request of await stateDb.listPendingAccountDeletions()) {
      if (!request.reenabled) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const key = `${request.networkId}|${
        // eslint-disable-next-line no-await-in-loop
        (await stateDb.getAccountVkFp(request)) ?? request.accountId
      }`;
      const slot = slots.get(key);
      if (slot) {
        slot.releasable = false;
      } else {
        slots.set(key, {
          key,
          networkId: request.networkId,
          accountIds: [],
          releasable: false,
        });
      }
    }
    for (const slot of pickSyncSlotsToRelease({
      slots: Array.from(slots.values()),
      keepKey,
    })) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await this.getEnableMutex(slot.networkId).runExclusive(async () => {
          const capability = await this.requireAccountCapability(
            slot.networkId,
          );
          for (const accountId of slot.accountIds) {
            // eslint-disable-next-line no-await-in-loop
            await this.disableLocalWalletAccountUnlocked({
              networkId: slot.networkId,
              accountId,
              capability,
            });
          }
        });
      } catch (error) {
        console.error('[privacy-chain] could not release a sync slot', {
          networkId: slot.networkId,
          ...describePrivacyChainError(error),
        });
      }
    }
  }

  // What a full network can delete from: only deleting local data frees a place.
  @backgroundMethod()
  async getLocalWalletNetworkPlaces({
    networkId,
  }: {
    networkId: string;
  }): Promise<ILocalWalletNetworkPlaces> {
    const holders =
      await this.backgroundApi.simpleDb.privacyChainState.listNetworkDataHolders(
        { networkId },
      );
    const accountIdsByIdentity = new Map<string, string[]>();
    for (const { accountId, identity } of holders) {
      accountIdsByIdentity.set(identity, [
        ...(accountIdsByIdentity.get(identity) ?? []),
        accountId,
      ]);
    }
    // Same wallets the account list names: one not open now (a hidden wallet
    // no longer kept) shows neither its accounts nor their address.
    const { wallets } = await this.backgroundApi.serviceAccount.getWallets({
      nestedHiddenWallets: false,
    });
    const listedWalletIds = new Set(wallets.map(({ id }) => id));
    const groups = await Promise.all(
      Array.from(accountIdsByIdentity.values(), async (accountIds) => ({
        accountIds,
        address: await this.findLocalWalletGroupAddress(
          accountIds.filter((accountId) =>
            listedWalletIds.has(
              accountUtils.getWalletIdFromAccountId({ accountId }),
            ),
          ),
        ),
      })),
    );
    return { groups };
  }

  // Accounts sharing a key share their address; the first one still in the
  // account store gives it, as one removed but not yet cleaned up has none.
  private async findLocalWalletGroupAddress(
    accountIds: string[],
  ): Promise<string | undefined> {
    for (const accountId of accountIds) {
      // eslint-disable-next-line no-await-in-loop
      const account = await this.backgroundApi.serviceAccount.getDBAccountSafe({
        accountId,
      });
      if (account?.address) return account.address;
    }
    return undefined;
  }

  // Asked before the birthday form, so a full network refuses before any input.
  @backgroundMethod()
  async assertLocalWalletAccountAdmission(params: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    await this.backgroundApi.serviceCustomRpc.ensureLocalWalletRemoteConfigLoaded();
    assertLocalWalletPrivacyEnabled(params.networkId);
    await this.assertNetworkAccountCeiling(params);
  }

  // Asked before the birthday form: an account whose twin already holds the
  // scan data starts where the twin does, so it asks for nothing again.
  @backgroundMethod()
  async getLocalWalletTwinBirthday({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<
    { birthdayHeight: number; birthdayTimestamp?: number } | undefined
  > {
    const [twinId] = await this.listLocalWalletAccountTwins({
      networkId,
      accountId,
    });
    if (!twinId) return undefined;
    const capability = await this.requireAccountCapability(networkId);
    const twin = await capability.getAccountState({ accountId: twinId });
    if (typeof twin.birthdayHeight !== 'number') return undefined;
    return {
      birthdayHeight: twin.birthdayHeight,
      birthdayTimestamp: twin.birthdayTimestamp,
    };
  }

  private async listLocalWalletAccountTwins({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<string[]> {
    const stateDb = this.backgroundApi.simpleDb.privacyChainState;
    const [holders, identity] = await Promise.all([
      stateDb.listNetworkDataHolders({ networkId }),
      stateDb.getAccountVkFp({ networkId, accountId }),
    ]);
    return this.findLocalWalletAccountTwins({ accountId, identity, holders });
  }

  // Other accounts holding this one's scan identity. A first-time alias
  // (e.g. the hardware twin of a software account) has no key yet; the same
  // address says it shares a holder's identity.
  private async findLocalWalletAccountTwins({
    accountId,
    identity,
    holders,
  }: {
    accountId: string;
    identity: string | undefined;
    holders: { accountId: string; identity: string }[];
  }): Promise<string[]> {
    const others = holders.filter((holder) => holder.accountId !== accountId);
    if (others.length === 0) return [];
    if (identity !== undefined) {
      return others
        .filter((holder) => holder.identity === identity)
        .map((holder) => holder.accountId);
    }
    const { serviceAccount } = this.backgroundApi;
    const address = (await serviceAccount.getDBAccountSafe({ accountId }))
      ?.address;
    if (!address) return [];
    const otherAddresses = await Promise.all(
      others.map(
        async (holder) =>
          (
            await serviceAccount.getDBAccountSafe({
              accountId: holder.accountId,
            })
          )?.address,
      ),
    );
    return others
      .filter((_holder, index) => otherAddresses[index] === address)
      .map((holder) => holder.accountId);
  }

  // Only deleting an account's local data makes room; the page explains that.
  private async assertNetworkAccountCeiling({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    const stateDb = this.backgroundApi.simpleDb.privacyChainState;
    const [holders, identity] = await Promise.all([
      stateDb.listNetworkDataHolders({ networkId }),
      stateDb.getAccountVkFp({ networkId, accountId }),
    ]);
    if (canAdmitNetworkAccount({ holders, accountId, identity })) return;
    const twins = await this.findLocalWalletAccountTwins({
      accountId,
      identity,
      holders,
    });
    if (twins.length > 0) return;
    throw new OneKeyLocalError({
      key: ETranslations.privacy_slots_delete__desc,
      message: localWalletText(ETranslations.privacy_slots_delete__desc),
      autoToast: false,
    });
  }

  // The account is already on: a rotation failure must not report it as failed.
  private async claimSyncSlot({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    try {
      await this.backgroundApi.simpleDb.privacyChainState.touchAccountSyncSlot({
        networkId,
        accountId,
        enabled: true,
      });
      await this.releaseSyncSlots({ keep: { networkId, accountId } });
    } catch (error) {
      console.error('[privacy-chain] sync slot rotation failed', {
        networkId,
        ...describePrivacyChainError(error),
      });
    }
  }

  @backgroundMethod()
  @toastLocalWalletError()
  async enableLocalWalletAccount(params: {
    networkId: string;
    accountId: string;
    birthdayHeight?: number;
    birthdayTimestamp?: number;
  }): Promise<void> {
    const { networkId, accountId } = params;
    await this.backgroundApi.serviceCustomRpc.ensureLocalWalletRemoteConfigLoaded();
    assertLocalWalletPrivacyEnabled(networkId);
    // Resuming a paused account is not an activation.
    const before = await this.getLocalWalletAccountState({
      networkId,
      accountId,
    }).catch(() => undefined);
    const isActivation = !before?.enabled && !before?.paused;
    const tracked = {
      networkId,
      walletType: getPrivacyChainWalletType(accountId),
    };
    const key = `${networkId}:${accountId}`;
    if (isActivation) {
      // Before the enable: its first pass may start while it returns. In
      // memory only, so a restart before the first sync ends reports nothing.
      (this.firstSyncPending ??= new Map()).set(key, {
        enabledAt: Date.now(),
        failureReported: false,
      });
    }
    try {
      await this.getSyncSlotMutex().runExclusive(async () => {
        await this.enableLocalWalletAccountInSlot(params);
        await this.claimSyncSlot(params);
      });
    } catch (error) {
      if (isActivation) {
        this.firstSyncPending?.delete(key);
        defaultLogger.wallet.privacyChain.privacyEnableFailed({
          ...tracked,
          reason: getPrivacyEnableFailureReason(error),
        });
      }
      throw error;
    }
    if (isActivation) {
      defaultLogger.wallet.privacyChain.privacyEnabled(tracked);
    }
    // Enabling or resuming is a Sync: the chain switch turns on with the account's. The account
    // is already on, so a failure to start must not report the enable as failed.
    await this.startUserSync({ networkId, accountId }).catch(
      (error: unknown) => {
        console.error(
          '[privacy-chain] could not start the scan after enabling',
          {
            networkId,
            ...describePrivacyChainError(error),
          },
        );
      },
    );
  }

  private async enableLocalWalletAccountInSlot({
    networkId,
    accountId,
    birthdayHeight,
    birthdayTimestamp,
  }: {
    networkId: string;
    accountId: string;
    birthdayHeight?: number;
    birthdayTimestamp?: number;
  }): Promise<void> {
    assertLocalWalletPrivacyEnabled(networkId);
    await this.getEnableMutex(networkId).runExclusive(async () => {
      await this.pendingLocalDataDropRetry;
      assertLocalWalletPrivacyEnabled(networkId);
      const capability = await this.requireAccountCapability(networkId);
      await this.assertNotTempWalletAccount(accountId);
      // Before any key prompt: a refusal must not follow a password entry.
      await this.assertNetworkAccountCeiling({ networkId, accountId });
      assertLocalWalletPrivacyEnabled(networkId);
      // Read before the enable below changes the account's state.
      const twinIdsToResume = await this.listResumableLocalWalletTwins({
        networkId,
        accountId,
        capability,
      });
      const pendingDeletion = (
        await this.backgroundApi.simpleDb.privacyChainState.listPendingAccountDeletions()
      ).find(
        (request) =>
          request.networkId === networkId && request.accountId === accountId,
      );
      if (pendingDeletion) {
        await this.backgroundApi.simpleDb.privacyChainState.beginAccountReenable(
          pendingDeletion,
        );
      }
      // A chain whose key comes from the mnemonic stores it from enable on,
      // never for an account that was only derived.
      const viewingKey = capability.deriveViewingKey
        ? await this.obtainLocalWalletViewingKey({
            networkId,
            accountId,
            forceDerivation: !!pendingDeletion,
          })
        : undefined;
      if (capability.deriveViewingKey && !viewingKey) {
        throw new OneKeyLocalError(
          'privacy chain: viewing authorization was not saved',
        );
      }
      try {
        assertLocalWalletPrivacyEnabled(networkId);
        await capability.enableAccount({
          accountId,
          birthdayHeight,
          birthdayTimestamp,
          ...(pendingDeletion ? { forceViewingKeyDerivation: true } : {}),
        });
      } catch (error) {
        if (viewingKey?.created) {
          await this.forgetUnusedLocalWalletViewingKey({
            capability,
            accountId,
          });
        }
        await this.noteStorageUnsupported(networkId, error);
        throw error;
      }
      if (pendingDeletion) {
        void this.processPendingAccountDeletion(
          pendingDeletion,
          capability,
        ).catch(() => undefined);
      }
      for (const twinId of twinIdsToResume) {
        if (isLocalWalletPrivacyDisabled(networkId)) break;
        try {
          // eslint-disable-next-line no-await-in-loop
          await capability.enableAccount({ accountId: twinId });
        } catch (error) {
          // The account itself is already on.
          console.error('[privacy-chain] could not resume a twin', {
            networkId,
            ...describePrivacyChainError(error),
          });
        }
      }
    });
  }

  // Resuming a paused account resumes its paused twins too. A twin keeps its
  // own viewing key while paused, so this asks for nothing; one without it
  // stays paused.
  private async listResumableLocalWalletTwins({
    networkId,
    accountId,
    capability,
  }: {
    networkId: string;
    accountId: string;
    capability: ILocalWalletCapability;
  }): Promise<string[]> {
    const twinIds = await this.listLocalWalletAccountTwins({
      networkId,
      accountId,
    });
    if (twinIds.length === 0) return [];
    if (!(await capability.getAccountState({ accountId })).paused) return [];
    const stateDb = this.backgroundApi.simpleDb.privacyChainState;
    const resumable = await Promise.all(
      twinIds.map(async (twinId) => {
        const [state, key, identity, isTemp] = await Promise.all([
          capability.getAccountState({ accountId: twinId }),
          getLocalWalletViewingKey({
            backgroundApi: this.backgroundApi,
            networkId,
            accountId: twinId,
          }),
          stateDb.getAccountVkFp({ networkId, accountId: twinId }),
          this.isTempWalletAccount({ accountId: twinId }),
        ]);
        const hasOwnKey = key !== undefined && key.vkFp === identity;
        return state.paused && hasOwnKey && !isTemp;
      }),
    );
    return twinIds.filter((_twinId, index) => resumable[index]);
  }

  // An enable that never started leaves no key behind; one journaled as
  // pending keeps it for the retry.
  private async forgetUnusedLocalWalletViewingKey({
    capability,
    accountId,
  }: {
    capability: ILocalWalletCapability;
    accountId: string;
  }): Promise<void> {
    try {
      const state = await capability.getAccountState({ accountId });
      if (!state.enabled && state.pendingOperation === undefined) {
        await removeLocalWalletViewingKeys({
          backgroundApi: this.backgroundApi,
          accountIds: [accountId],
        });
      }
    } catch (e) {
      console.error('[privacy-chain] could not drop an unused viewing key', {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Everything the sync settings page shows about a network: data footprint
  // and sync source. A chain that can't answer omits the row, not a false zero.
  @backgroundMethod()
  async getLocalWalletNetworkInfo({
    networkId,
  }: {
    networkId: string;
  }): Promise<{
    storageBytes: number | null | undefined;
    endpointUrl: string | undefined;
    endpointDefaultUrl: string | undefined;
    endpointIsCustom: boolean;
    endpointHealth:
      | { ok: boolean; latencyMs: number | null; atMs: number }
      | undefined;
  }> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const capability = requireLocalWalletCapability(vault);
    const { getStorageUsage } = capability;
    const [storage, endpoint] = await Promise.all([
      // Not answered in time is unknown, not absent: absent hides the section and its reset button.
      getStorageUsage
        ? readLocalWalletForDisplay({
            key: `${networkId}:storage`,
            // Unreadable is shown as unknown, not hidden: a database that cannot be
            // read is exactly when the reset button is needed.
            read: () =>
              getStorageUsage().catch((e) => {
                console.error('[privacy-chain] storage usage unavailable', {
                  networkId,
                  error: e instanceof Error ? e.message : String(e),
                });
                return { bytes: null };
              }),
          }).then((usage) => usage ?? { bytes: null })
        : undefined,
      capability.getSyncEndpoint?.().catch(() => undefined),
    ]);
    const rpc = this.backgroundApi.serviceCustomRpc;
    const [defaultUrl, custom] = await Promise.all([
      rpc.resolveDefaultRpcUrl({ networkId }),
      rpc.getCustomRpcForNetwork(networkId),
    ]);
    return {
      storageBytes: storage?.bytes,
      endpointUrl: endpoint?.url,
      endpointDefaultUrl: defaultUrl,
      endpointIsCustom:
        !!endpoint &&
        !!custom?.enabled &&
        !!custom.rpc &&
        isSameServiceBaseURL(endpoint.url, custom.rpc),
      // Only meaningful while it describes the node now in use: after a switch
      // the last sample still belongs to the previous one.
      endpointHealth:
        endpoint?.health && endpoint.health.ok !== undefined
          ? endpoint.health
          : undefined,
    };
  }

  @backgroundMethod()
  @toastLocalWalletError()
  async disableLocalWalletAccount({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    await this.getEnableMutex(networkId).runExclusive(async () => {
      await this.disableLocalWalletAccountWithTwins({
        networkId,
        accountId,
        capability: await this.requireAccountCapability(networkId),
      });
    });
  }

  // Enable stores the key before turning an account on, so an enabled account without one has a
  // damaged record. It is turned off, keeping its data and start; the next enable derives the key
  // again and continues where the scan stopped.
  async turnOffLocalWalletAccountWithoutKey({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    await this.getEnableMutex(networkId).runExclusive(async () => {
      if (resetUtils.getIsResetting() || (await this.isPersistenceMasked())) {
        return;
      }
      const capability = await this.requireAccountCapability(networkId);
      const state = await capability.getAccountState({ accountId });
      if (!state.enabled || state.pendingOperation !== undefined) return;
      const [key, identity] = await Promise.all([
        getLocalWalletViewingKey({
          backgroundApi: this.backgroundApi,
          networkId,
          accountId,
        }),
        this.backgroundApi.simpleDb.privacyChainState.getAccountVkFp({
          networkId,
          accountId,
        }),
      ]);
      if (key && (identity === undefined || key.vkFp === identity)) return;
      console.error('[privacy-chain] viewing key missing; turning off', {
        networkId,
      });
      await this.disableLocalWalletAccountWithTwins({
        networkId,
        accountId,
        capability,
      });
    });
  }

  // Twins share one scan, so turning one off turns all of them off.
  private async disableLocalWalletAccountWithTwins({
    networkId,
    accountId,
    capability,
  }: {
    networkId: string;
    accountId: string;
    capability: ILocalWalletCapability;
  }): Promise<void> {
    const twins = await this.listLocalWalletAccountTwins({
      networkId,
      accountId,
    });
    const twinStates = await Promise.all(
      twins.map((twinId) => capability.getAccountState({ accountId: twinId })),
    );
    const enabledTwins = twins.filter(
      (_twinId, index) => twinStates[index].enabled,
    );
    for (const id of [accountId, ...enabledTwins]) {
      // eslint-disable-next-line no-await-in-loop
      await this.disableLocalWalletAccountUnlocked({
        networkId,
        accountId: id,
        capability,
      });
    }
  }

  private async disableLocalWalletAccountUnlocked({
    networkId,
    accountId,
    capability,
  }: {
    networkId: string;
    accountId: string;
    capability: ILocalWalletCapability;
  }): Promise<void> {
    await this.runLocalWalletLifecycle({
      event: 'disable',
      targets: [
        { scope: 'accounts', networkId, capability, accountIds: [accountId] },
      ],
    });
  }

  // Developer diagnostics only: setup metadata can include a viewing key, so it
  // must not be reachable through an ordinary background method.
  @backgroundMethodForDev()
  async getLocalWalletAccountMetaForDebug({
    networkId,
    accountId,
  }: {
    $$devOnlyPassword: string;
    networkId: string;
    accountId: string;
  }): Promise<unknown> {
    if (!platformEnv.isDev) {
      throw new OneKeyLocalError(
        'Privacy chain diagnostics are only available in development',
      );
    }
    const capability = await this.requireAccountCapability(networkId);
    return capability.getDebugAccountMeta?.({ accountId });
  }

  @backgroundMethod()
  async getLocalWalletAccountAddresses({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<ILocalWalletAccountAddresses | undefined> {
    return this.coalesceInFlightLocalWalletRead(
      `addresses:${networkId}:${accountId}`,
      async () => {
        const settings = await getVaultSettings({ networkId });
        if (!settings.localWallet) {
          return undefined;
        }
        const capability = await this.requireAccountCapability(networkId);
        const addresses = await capability.getAccountAddresses({ accountId });
        if (!addresses) {
          return undefined;
        }
        // Paused accounts and chains still hold address material, but handing it out would
        // let a payment land in a pool nothing is scanning -- gate on scan state.
        const state = await this.getLocalWalletAccountState({
          networkId,
          accountId,
        });
        if (!state.enabled || this.boostPausedByNetwork[networkId]) {
          return { ...addresses, privateAddress: undefined };
        }
        return addresses;
      },
    );
  }

  // Private addresses of every scanning account on the network, in one call
  // for account pickers. Only scanning accounts are read (a handful), under
  // the same gate as getLocalWalletAccountAddresses.
  @backgroundMethod()
  async getLocalWalletPrivateAddresses({
    networkId,
  }: {
    networkId: string;
  }): Promise<Record<string, string>> {
    const settings = await getVaultSettings({ networkId });
    if (!settings.localWallet || this.boostPausedByNetwork[networkId]) {
      return {};
    }
    const capability = await this.requireAccountCapability(networkId);
    const accounts = await this.listScannableAccounts(capability);
    const privateAddresses: Record<string, string> = {};
    await Promise.all(
      accounts.map(async ({ accountId }) => {
        const addresses = await this.getLocalWalletAccountAddresses({
          networkId,
          accountId,
        }).catch(() => undefined);
        if (addresses?.privateAddress) {
          privateAddresses[accountId] = addresses.privateAddress;
        }
      }),
    );
    return privateAddresses;
  }

  @backgroundMethod()
  async getLocalWalletAccountBalance({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<ILocalWalletAccountBalance | null> {
    return this.coalesceInFlightLocalWalletRead(
      `balance:${networkId}:${accountId}`,
      async () => {
        const capability = await this.requireAccountCapability(networkId);
        return capability.getAccountBalance({ accountId });
      },
    );
  }

  @backgroundMethod()
  async getLocalWalletAccountTotalForDisplay({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<string> {
    const capability = await this.requireAccountCapability(networkId);
    if (!capability.getAccountTotalForDisplay) {
      throw new OneKeyLocalError(
        `privacyChain: local-wallet display total unavailable for ${networkId}`,
      );
    }
    return capability.getAccountTotalForDisplay({ accountId });
  }

  @backgroundMethod()
  async getLocalWalletHasPendingSend({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<boolean> {
    const capability = await this.requireAccountCapability(networkId);
    if (!capability.hasPendingSend) {
      throw new OneKeyLocalError(
        localWalletText(ETranslations.global_not_available),
      );
    }
    return capability.hasPendingSend({ accountId });
  }

  // Persist the stopped intent before handing cleanup to the background.
  // In-flight writes finish under the chain's normal database ordering.
  @backgroundMethod()
  @toastLocalWalletError()
  async deleteLocalWalletAccountData({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    const capability = await this.requireAccountCapability(networkId);
    if (await this.isPersistenceMasked()) {
      throw new OneKeyLocalError(
        'privacy-chain: local scan data cannot change in Travel Mode',
      );
    }
    // Twins share the scan data, so deleting one deletes all of them.
    const accountIds = [
      accountId,
      ...(await this.listLocalWalletAccountTwins({ networkId, accountId })),
    ];
    this.clearInFlightLocalWalletReads({ networkId, accountIds });
    const requests: IPrivacyChainPendingAccountDeletion[] = [];
    for (const id of accountIds) {
      requests.push(
        // eslint-disable-next-line no-await-in-loop
        await this.backgroundApi.simpleDb.privacyChainState.requestAccountDeletion(
          { networkId, accountId: id },
        ),
      );
    }
    // The runtime delete may wait behind a running scan; its scan state goes now, not when it lands.
    await this.forgetAccountScanState({ networkId, accountIds });
    for (const request of requests) {
      void this.processPendingAccountDeletion(request, capability).catch(
        () => undefined,
      );
    }
    void this.onLocalWalletAccountsChanged({
      networkId,
      accountIds,
      backfillActive: false,
    }).catch((error: unknown) => {
      console.error('[privacy-chain] deletion notification deferred', {
        ...describePrivacyChainError(error),
      });
    });
  }

  // The shared token and account-value caches hold the composed balance,
  // private part included; deleting local privacy data must not leave it for
  // the next cold start to show.
  private async forgetCachedLocalWalletBalance({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<void> {
    const dbAccount = await this.backgroundApi.serviceAccount.getDBAccountSafe({
      accountId,
    });
    if (!dbAccount) return;
    const account = await this.backgroundApi.serviceAccount.getAccount({
      accountId,
      networkId,
    });
    const owner = {
      networkId,
      accountAddress: account.address,
      xpub: 'xpub' in account ? account.xpub : undefined,
    };
    await this.backgroundApi.simpleDb.localTokens.removeAccountTokenList(owner);
    await this.backgroundApi.simpleDb.accountValue.removeAccountNetworkValue(
      owner,
    );
  }

  // Settings "Clear cache": saved balances, tips and in-memory copies. Never
  // the runtime's data: rescanning from the birthday can take days.
  @toastLocalWalletError()
  async clearLocalWalletCaches(): Promise<void> {
    await this.runLocalWalletLifecycle({
      event: 'clearCache',
      targets: [{ scope: 'app', accountIds: [] }],
    });
  }

  // Travel Mode restarts the app next: nothing scans until then, and no
  // in-memory copy outlives the switch.
  async haltLocalWalletForTravelMode(): Promise<void> {
    await this.runLocalWalletLifecycle({
      event: 'travelMode',
      targets: [{ scope: 'app', accountIds: [] }],
    });
  }

  // HD accounts on any local-wallet network, optionally within one wallet.
  @backgroundMethod()
  async listLocalWalletAccounts({
    walletId,
  }: {
    walletId?: string;
  } = {}): Promise<ILocalWalletAccountListItem[]> {
    const networkIds = await this.getLocalWalletNetworkIds();
    if (networkIds.length === 0) {
      return [];
    }
    const networkIdByImpl = new Map<string, string>();
    for (const networkId of networkIds) {
      networkIdByImpl.set(
        networkUtils.getNetworkImpl({ networkId }),
        networkId,
      );
    }
    const [{ accounts }, { wallets }] = await Promise.all([
      this.backgroundApi.serviceAccount.getAllAccounts({ filterRemoved: true }),
      this.backgroundApi.serviceAccount.getWallets({
        nestedHiddenWallets: false,
      }),
    ]);
    const walletNames = new Map(wallets.map((w) => [w.id, w.name]));
    // Derive type label and display rank by template, only for networks with
    // more than one. Rank follows the derive type order (default first).
    const deriveLabelByNetwork = new Map<string, Map<string, string>>();
    const deriveRankByNetwork = new Map<string, Map<string, number>>();
    for (const networkId of networkIds) {
      // eslint-disable-next-line no-await-in-loop
      const items = await this.backgroundApi.serviceNetwork
        .getDeriveInfoItemsOfNetwork({ networkId })
        .catch(() => []);
      if (items.length > 1) {
        deriveLabelByNetwork.set(
          networkId,
          new Map(items.map((item) => [item.item.template, item.label])),
        );
        deriveRankByNetwork.set(
          networkId,
          new Map(items.map((item, rank) => [item.item.template, rank])),
        );
      }
    }
    const tempWalletIds = new Set(
      wallets.flatMap((w) => (w.isTemp ? [w.id] : [])),
    );
    const items: (ILocalWalletAccountListItem & {
      deriveRank: number;
      accountIndex: number;
    })[] = [];
    accounts.forEach((account) => {
      const accountWalletId = accountUtils.getWalletIdFromAccountId({
        accountId: account.id,
      });
      const networkId =
        account.createAtNetwork ?? networkIdByImpl.get(account.impl);
      const isCandidate =
        !!networkId &&
        networkIds.includes(networkId) &&
        // Same set the enable path asserts on: HD or hardware, never an
        // imported key or a watching account.
        (accountUtils.isHdAccount({ accountId: account.id }) ||
          accountUtils.isHwAccount({ accountId: account.id })) &&
        walletNames.has(accountWalletId) &&
        (!walletId || accountWalletId === walletId);
      if (isCandidate) {
        items.push({
          accountId: account.id,
          accountName: account.name,
          walletId: accountWalletId,
          walletName: walletNames.get(accountWalletId) ?? '',
          networkId,
          walletIsTemp: tempWalletIds.has(accountWalletId),
          deriveLabel: account.template
            ? deriveLabelByNetwork.get(networkId)?.get(account.template)
            : undefined,
          deriveRank:
            (account.template &&
              deriveRankByNetwork.get(networkId)?.get(account.template)) ||
            0,
          accountIndex: account.indexedAccountId
            ? accountUtils.parseIndexedAccountId({
                indexedAccountId: account.indexedAccountId,
              }).index
            : Number.MAX_SAFE_INTEGER,
        });
      }
    });
    // Group accounts of one derive type together rather than interleaving by index.
    const firstSeen = (keys: string[]) => {
      const order = new Map<string, number>();
      keys.forEach((key) => {
        if (!order.has(key)) order.set(key, order.size);
      });
      return order;
    };
    const walletOrder = firstSeen(items.map((item) => item.walletId));
    const networkOrder = firstSeen(items.map((item) => item.networkId));
    return items
      .toSorted(
        (a, b) =>
          (walletOrder.get(a.walletId) ?? 0) -
            (walletOrder.get(b.walletId) ?? 0) ||
          (networkOrder.get(a.networkId) ?? 0) -
            (networkOrder.get(b.networkId) ?? 0) ||
          a.deriveRank - b.deriveRank ||
          a.accountIndex - b.accountIndex,
      )
      .map(({ deriveRank: _rank, accountIndex: _index, ...item }) => item);
  }

  @backgroundMethod()
  async hasLocalWalletAccounts({
    walletId,
  }: {
    walletId?: string;
  } = {}): Promise<boolean> {
    return (await this.listLocalWalletAccounts({ walletId })).length > 0;
  }

  @backgroundMethod()
  async getLocalWalletSendPools({
    networkId,
    accountId,
    toAddress,
  }: {
    networkId: string;
    accountId: string;
    toAddress?: string;
  }): Promise<ILocalWalletSendPool[] | undefined> {
    const settings = await getVaultSettings({ networkId });
    if (!settings.localWallet) {
      return undefined;
    }
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const pools = await vault
      .getLocalWalletCapability()
      ?.listSendPools?.({ accountId, toAddress });
    if (!pools || !isLocalWalletPrivacyDisabled(networkId)) {
      return pools;
    }
    // Privacy switched off by the server: only public pools send. A chain with
    // none keeps its list; its send readiness refuses instead.
    const publicKeys = new Set(
      settings.localWallet.pools
        .filter((pool) => pool.source === 'backend')
        .map((pool) => pool.key),
    );
    return publicKeys.size
      ? pools.filter((pool) => publicKeys.has(pool.key))
      : pools;
  }

  @backgroundMethod()
  async prewarmLocalWalletSend({
    networkId,
    ...params
  }: {
    networkId: string;
    accountId: string;
    sourcePool: string;
    toAddress: string;
  }): Promise<void> {
    const settings = await getVaultSettings({ networkId });
    if (!settings.localWallet) return;
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    await vault.getLocalWalletCapability()?.prewarmSend?.(params);
  }

  // What a privacy-chain transaction pays, from the chain's strict parse.
  // Amounts are base units; `decimals` converts them for display.
  async reviewLocalWalletTransaction({
    networkId,
    encodedTx,
  }: {
    networkId: string;
    encodedTx: unknown;
  }): Promise<ILocalWalletReviewedTransaction & { decimals: number }> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const reviewed =
      requireLocalWalletCapability(vault).reviewTransaction(encodedTx);
    const { decimals } = await vault.getNetwork();
    return { ...reviewed, decimals };
  }

  // For the send page: how far this account's scan still has to go, and
  // whether that blocks sending. Undefined if the chain doesn't gate sends on sync.
  @backgroundMethod()
  async getLocalWalletSendReadiness({
    networkId,
    accountId,
    sourcePool,
  }: {
    networkId: string;
    accountId: string;
    sourcePool?: string;
  }): Promise<ILocalWalletSendReadiness | undefined> {
    const settings = await getVaultSettings({ networkId });
    if (!settings.localWallet) return undefined;
    await this.backgroundApi.serviceCustomRpc.ensureLocalWalletRemoteConfigLoaded();
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const sendMaxBlocksLeft =
      vault.getLocalWalletCapability()?.syncPolicy.sendMaxBlocksLeft;
    if (sendMaxBlocksLeft === undefined) {
      return this.getLocalWalletSendSyncReadiness({
        networkId,
        accountId,
        sourcePool,
      });
    }
    const progress = await this.getLocalWalletSyncProgress({
      networkId,
      accountId,
    }).catch(() => undefined);
    const view = await this.getLocalWalletAccountSyncView({
      networkId,
      accountId,
      progress,
    }).catch(() => undefined);
    // An account that never scanned has no balance to wait for.
    if (!view || view.status === 'off') return undefined;
    // Nothing scanning cannot vouch for the balance, however close it got before stopping.
    const blocksLeft = isLocalWalletScanStopped(view.status)
      ? null
      : getPrivacyChainBlocksLeft(view.progress);
    return {
      blocksLeft,
      canSend: blocksLeft !== null && blocksLeft < sendMaxBlocksLeft,
      status: view.status,
      syncError: view.syncError,
    };
  }

  private async getLocalWalletAccountSyncView({
    networkId,
    accountId,
    progress,
  }: {
    networkId: string;
    accountId: string;
    progress?: ILocalWalletSyncProgress;
  }): Promise<ILocalWalletSyncStatusView> {
    const [account, settings, scan] = await Promise.all([
      this.getLocalWalletAccountState({ networkId, accountId }),
      getVaultSettings({ networkId }),
      privacyChainAtom.get(),
    ]);
    return getLocalWalletAccountSyncStatus({
      scan,
      networkId,
      accountId,
      account,
      progress,
      syncedBelowBlocks: settings.localWallet?.syncedBelowBlocks ?? 1,
      blockTime: settings.localWallet,
    });
  }

  // Caught up means a pass that ended after the send page's request reported
  // the account in caughtUpAccountIds; published progress is display only.
  private async getLocalWalletSendSyncReadiness({
    networkId,
    accountId,
    sourcePool,
  }: {
    networkId: string;
    accountId: string;
    sourcePool: string | undefined;
  }): Promise<ILocalWalletSendReadiness | undefined> {
    if (!(await this.isSendSyncRequired({ networkId, sourcePool }))) {
      return undefined;
    }
    const view = await this.getLocalWalletAccountSyncView({
      networkId,
      accountId,
    }).catch(() => undefined);
    if (!view || isLocalWalletScanStopped(view.status)) {
      return {
        blocksLeft: null,
        canSend: false,
        status: view?.status ?? 'off',
      };
    }
    const key = `${networkId}:${accountId}`;
    const blocksLeft = getPrivacyChainBlocksLeft(view.progress);
    if (this.isSendSyncSatisfied(key)) {
      return { blocksLeft, canSend: true };
    }
    return {
      blocksLeft,
      canSend: false,
      status: view.status,
      syncError: view.syncError,
    };
  }

  @backgroundMethod()
  async getLocalWalletSyncProgress({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }): Promise<ILocalWalletSyncProgress | undefined> {
    return this.coalesceInFlightLocalWalletRead(
      `progress:${networkId}:${accountId}`,
      async () => {
        // Reading progress never starts a boost session. Returns the last published value first: a live
        // read queues behind the scan.
        const published = (await privacyChainAtom.get()).progress[
          `${networkId}:${accountId}`
        ];
        if (published) {
          return published;
        }
        // Nothing published yet (cold start, or an account still preparing). The runtime may be starting
        // or busy: ask it, but never wait longer than a page may; the scheduler publishes from then on.
        const vault = await vaultFactory.getChainOnlyVault({ networkId });
        const capability = requireLocalWalletCapability(vault);
        return readLocalWalletForDisplay({
          key: `${networkId}:${accountId}:progress`,
          read: () => capability.getSyncProgress({ accountId }),
          remember: false,
        });
      },
    );
  }

  // Progress for a chain held back by metered data. No network call: reads
  // the runtime's own status so the light has something to render for consent.
  async publishHeldScanProgress(): Promise<void> {
    try {
      for (const networkId of await this.getLocalWalletNetworkIds()) {
        const vault = await vaultFactory.getChainOnlyVault({ networkId });
        const capability = requireLocalWalletCapability(vault);
        const enabled = await this.listScannableAccounts(capability);
        if (enabled.length === 0) {
          // eslint-disable-next-line no-continue
          continue;
        }
        const entries = await Promise.all(
          enabled.map(async ({ accountId }) => {
            const progress = await capability
              .getSyncProgress({ accountId })
              .catch(() => undefined);
            return [`${networkId}:${accountId}`, progress] as const;
          }),
        );
        await privacyChainAtom.set((v) => {
          const progress = { ...v.progress };
          for (const [key, value] of entries) {
            if (value) {
              progress[key] = value;
            }
          }
          return { ...v, progress };
        });
        // Marks the network as wanting to run, turning the light into its "held
        // on mobile data" state (only networks with work left).
        const hasWorkLeft = entries.some(
          ([, progress]) =>
            !!progress &&
            (!progress.isTipCaughtUp || !progress.isBackfillComplete),
        );
        if (hasWorkLeft) {
          this.foregroundBoostRequestedByNetwork[networkId] = true;
        }
      }
      await this.publishBoostingNetworks();
    } catch (e) {
      console.error('[privacy-chain] held progress publish failed', {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  async publishScanProgress(
    candidate: IPrivacyChainSyncCandidate,
    successfulEpochs?: ReadonlyMap<string, string | undefined>,
  ) {
    await this.publishAccountsScanProgress({
      networkId: candidate.networkId,
      accountIds: candidate.accountIds,
      capability: candidate.capability,
      successfulEpochs,
    });
  }

  /**
   * Same publish, callable by a chain mid-turn. Step-based chains (Monero)
   * call it per step; self-bounding chains (Zcash) rely on the per-pass
   * publish above. Not a background method -- reached in-process.
   */
  async publishLocalWalletSyncProgress({
    networkId,
    accountIds,
  }: {
    networkId: string;
    accountIds: string[];
  }): Promise<void> {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    // Called per scan step with the one account being scanned: the other
    // accounts on this network are still live and keep their published rows.
    await this.publishAccountsScanProgress({
      networkId,
      accountIds,
      capability: requireLocalWalletCapability(vault),
      pruneOthers: false,
    });
  }

  // `pruneOthers`: `accountIds` is the network's whole live set, so rows for
  // any other account on it are stale and dropped.
  private async publishAccountsScanProgress({
    networkId,
    accountIds,
    capability,
    pruneOthers = true,
    successfulEpochs,
  }: {
    networkId: string;
    accountIds: string[];
    capability: ILocalWalletCapability;
    pruneOthers?: boolean;
    successfulEpochs?: ReadonlyMap<string, string | undefined>;
  }) {
    try {
      const syncedAtByKey = new Map<string, number>();
      const entries = await Promise.all(
        accountIds.map(async (accountId) => {
          const key = `${networkId}:${accountId}`;
          const epoch = successfulEpochs?.get(accountId);
          if (epoch !== undefined) {
            const syncedAt = Date.now();
            await this.backgroundApi.simpleDb.privacyChainCache
              .setLastSync({
                accountId,
                record: { networkId, epoch, syncedAt },
                isCurrent: async () => {
                  const current =
                    await this.backgroundApi.simpleDb.privacyChainState.isAccountSyncCurrent(
                      { accountId, epoch },
                    );
                  if (current) syncedAtByKey.set(key, syncedAt);
                  return current;
                },
              })
              .catch(() => undefined);
          }
          const progress = await capability
            .getSyncProgress({ accountId })
            .catch((error: unknown) => {
              console.error('[privacy-chain] progress read failed', {
                networkId,
                accountId,
                ...describePrivacyChainError(error),
              });
              return undefined;
            });
          return [key, progress] as const;
        }),
      );
      // The one place speed is measured, so every surface shows the same time left.
      const now = Date.now();
      this.scanRateSamples ??= new Map();
      const samples = this.scanRateSamples;
      const rated = entries.map(([key, progress]) => {
        if (!progress) return [key, progress] as const;
        const sample = nextPrivacyChainScanRate({
          previous: samples.get(key),
          progress,
          now,
        });
        if (!sample) {
          samples.delete(key);
          return [key, progress] as const;
        }
        samples.set(key, sample);
        return [
          key,
          sample.blocksPerSec === null
            ? progress
            : {
                ...progress,
                blocksPerSec: sample.blocksPerSec,
                blocksPerSecSince: sample.since,
              },
        ] as const;
      });
      const invalidCompletionKeys = new Set<string>();
      const completedSequences = await Promise.all(
        [...(successfulEpochs ?? [])].map(async ([accountId, epoch]) => {
          const key = `${networkId}:${accountId}`;
          const current =
            epoch !== undefined &&
            (await this.backgroundApi.simpleDb.privacyChainState.isAccountSyncCurrent(
              { accountId, epoch },
            ));
          if (!current) invalidCompletionKeys.add(key);
          return [
            key,
            current ? this.caughtUpSequenceByAccount?.get(key) : undefined,
          ] as const;
        }),
      );
      const sessionId = this.getScanCompletionSessionId();
      await privacyChainAtom.set((v) => {
        const progress = { ...v.progress };
        const completedScanByAccount = { ...v.completedScanByAccount };
        const liveKeys = new Set(
          accountIds.map((accountId) => `${networkId}:${accountId}`),
        );
        for (const key of Object.keys(progress)) {
          if (
            pruneOthers &&
            key.startsWith(`${networkId}:`) &&
            !liveKeys.has(key)
          ) {
            delete progress[key];
          }
        }
        for (const key of Object.keys(completedScanByAccount)) {
          if (
            invalidCompletionKeys.has(key) ||
            (pruneOthers &&
              key.startsWith(`${networkId}:`) &&
              !liveKeys.has(key))
          ) {
            delete completedScanByAccount[key];
          }
        }
        for (const [key, sequence] of completedSequences) {
          if (sequence !== undefined) {
            completedScanByAccount[key] = { sessionId, sequence };
          }
        }
        for (const [key, value] of rated) {
          // A display read can fail after the scan succeeds. Retain the last position while
          // publishing that authoritative completion, so a refresh does not wait forever.
          const next =
            value ?? (syncedAtByKey.has(key) ? v.progress[key] : undefined);
          if (next) {
            const lastSyncedAt =
              syncedAtByKey.get(key) ?? v.progress[key]?.lastSyncedAt;
            progress[key] = {
              ...next,
              ...(lastSyncedAt === undefined ? {} : { lastSyncedAt }),
            };
          }
        }
        return {
          ...v,
          progress,
          completedScanByAccount,
          preparingAccountKeys: v.preparingAccountKeys.filter(
            (key) => !liveKeys.has(key),
          ),
        };
      });
    } catch (e) {
      // Completion must reach subscribers. Let the scheduler retry an unchanged tip, even when
      // this pass caught up no accounts. Mid-turn progress remains best-effort.
      if (successfulEpochs !== undefined) {
        throw e;
      }
      console.error('[privacy-chain] publish progress failed', {
        networkId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  private async clearAccountsPreparing({
    networkId,
    accountIds,
  }: {
    networkId: string;
    accountIds: string[];
  }) {
    const keys = new Set(
      accountIds.map((accountId) => `${networkId}:${accountId}`),
    );
    await privacyChainAtom.set((value) => ({
      ...value,
      preparingAccountKeys: value.preparingAccountKeys.filter(
        (key) => !keys.has(key),
      ),
    }));
  }

  // From an explicit start (Sync, enable) until each account's next published position.
  async setAccountsPreparing({
    networkId,
    accountIds,
  }: {
    networkId: string;
    accountIds: string[];
  }) {
    await privacyChainAtom.set((value) => ({
      ...value,
      preparingAccountKeys: uniq([
        ...value.preparingAccountKeys,
        ...accountIds.map((accountId) => `${networkId}:${accountId}`),
      ]),
    }));
  }

  // A waiting user shortens the startup quiet window to its 30s floor.
  shortenStartupQuietWindow() {
    this.earliestTickAt = Math.min(
      this.earliestTickAt,
      this.serviceBootAt + timerUtils.getTimeDurationMs({ seconds: 30 }),
    );
  }

  // Two published lists: a wanted-but-refused boost is actionable (offers
  // the consent toggle) while a paused one is not; neither implies the other.
  async publishBoostingNetworks() {
    // The server's privacy switch is not a request; accounts show it as unavailable.
    const remotePausedNetworkIds = listPrivacyDisabledNetworkIds();
    const requested = Object.keys(
      this.foregroundBoostRequestedByNetwork,
    ).filter((id) => !remotePausedNetworkIds.includes(id));
    const { progress } = await privacyChainAtom.get();
    const lit = (this.boostLitNetworkIds ??= new Set());
    for (const id of lit) {
      if (!this.foregroundBoostRequestedByNetwork[id]) lit.delete(id);
    }
    for (const id of requested) {
      if (
        isPrivacyChainLongCatchUp(
          getPrivacyChainFurthestBlocksLeft(progress, id),
        )
      ) {
        lit.add(id);
      }
    }
    // Pace and light differ: only a lit boost is shown (and keeps the screen awake).
    const boostingNetworkIds = requested.filter(
      (id) => this.isNetworkForegroundHot(id) && lit.has(id),
    );
    // All paused networks, regardless of whether a boost was ever requested:
    // pausing must stay visible even after that request clears.
    const pausedNetworkIds = Object.keys(this.boostPausedByNetwork).filter(
      (id) => !!this.boostPausedByNetwork[id],
    );
    // A paused network is never also waiting for data consent.
    const dataBlockedNetworkIds = requested.filter(
      (id) =>
        !this.boostPausedByNetwork[id] && this.isNetworkBoostBlockedByData(id),
    );
    const scanAllowed = isPrivacySyncSchedulingAllowed({
      deviceIsCellular: this.deviceIsCellular,
      allowPrivacySyncOnCellular: this.allowCellularSyncCache,
    });
    await privacyChainAtom.set((v) => {
      if (
        v.scanAllowed === scanAllowed &&
        isEqual(v.boostingNetworkIds, boostingNetworkIds) &&
        isEqual(v.dataBlockedNetworkIds, dataBlockedNetworkIds) &&
        isEqual(v.pausedNetworkIds, pausedNetworkIds)
      ) {
        return v;
      }
      return {
        ...v,
        boostingNetworkIds,
        dataBlockedNetworkIds,
        pausedNetworkIds,
        scanAllowed,
      };
    });
  }

  // Foreground pace derived from the just-published position. Skips the metered-data check: a boost
  // refused by gate two must stay requested, or the consent prompt never appears.
  async refreshAutoBoost(
    candidate: Pick<IPrivacyChainSyncCandidate, 'networkId' | 'capability'>,
  ): Promise<void> {
    const { networkId } = candidate;
    const generation = this.orphanCleanupGeneration.get(networkId) ?? 0;
    // A completed turn can describe accounts deleted or replaced while it ran.
    const accounts = await this.listScannableAccounts(candidate.capability);
    const { progress } = await privacyChainAtom.get();
    const settings = await getVaultSettings({ networkId });
    if ((this.orphanCleanupGeneration.get(networkId) ?? 0) !== generation) {
      return;
    }
    const wasRequested = !!this.foregroundBoostRequestedByNetwork[networkId];
    if (!accounts.length) {
      if (wasRequested || this.boostPausedByNetwork[networkId]) {
        delete this.foregroundBoostRequestedByNetwork[networkId];
        await this.setChainPaused(networkId, false);
        await this.publishBoostingNetworks();
      }
      return;
    }
    if (this.boostPausedByNetwork[networkId]) {
      return;
    }
    // The account furthest behind decides: the light means "not usable yet",
    // and one account that cannot send yet is enough to say so.
    let mostRemaining: number | null = null;
    // Scales the synced window at the same height the status row uses.
    let mostRemainingTip: number | null = null;
    let hasUnknownProgress = false;
    for (const { accountId } of accounts) {
      const entry = progress[`${networkId}:${accountId}`];
      const remaining = getPrivacyChainBlocksLeft(entry);
      if (remaining === null) {
        hasUnknownProgress = true;
      } else if (mostRemaining === null || remaining > mostRemaining) {
        mostRemaining = remaining;
        mostRemainingTip = entry?.chainTip ?? null;
      }
    }
    // Once on, the light stays until the chain counts as synced.
    const isNearlyDone =
      !hasUnknownProgress &&
      (mostRemaining ?? 0) <
        getPrivacyChainTimeWindowBlocks(
          settings.localWallet,
          settings.localWallet?.syncedBelowBlocks ?? 1,
          mostRemainingTip,
        );
    const wanted = wasRequested
      ? !isNearlyDone
      : shouldStartBoost({
          trigger: 'auto-backfill',
          networkId,
          remainingBlocks: mostRemaining,
        });
    if (wanted === wasRequested) {
      // A Sync that turned out long lights the light now, not on the next request.
      if (
        wanted &&
        !this.boostLitNetworkIds?.has(networkId) &&
        isPrivacyChainLongCatchUp(mostRemaining)
      ) {
        await this.publishBoostingNetworks();
      }
      return;
    }
    if (wanted) {
      this.foregroundBoostRequestedByNetwork[networkId] = true;
    } else {
      delete this.foregroundBoostRequestedByNetwork[networkId];
    }
    await this.publishBoostingNetworks();
  }

  // Viewing-level repair; no keyring/password needed, so a chain-only vault
  // suffices.
  @backgroundMethod()
  @toastLocalWalletError()
  async rescanFromDaysAgo({
    networkId,
    accountId,
    daysAgo,
  }: {
    networkId: string;
    accountId: string;
    daysAgo: number;
  }): Promise<void> {
    await this.repairLocalChainDataImpl({
      networkId,
      accountId,
      mode: 'days',
      daysAgo,
    });
  }
}

export default ServicePrivacyChain;
