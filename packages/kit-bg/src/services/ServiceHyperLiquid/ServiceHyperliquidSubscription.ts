/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment */
/* spell-checker: disable */
// cspell:ignore rews
import { SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';
import { cloneDeep, debounce, isEqual, orderBy } from 'lodash';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import type { OneKeyError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  markPerpsColdStartPerf,
  markPerpsColdStartPerfOnce,
} from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import {
  recordPerpsCensus,
  startPerpsCensusTimer,
} from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { isAppVisible } from '@onekeyhq/shared/src/utils/appVisibility';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  type IPerpsAllDexsAssetCtxsSyncState,
  type IPerpsAllDexsAssetCtxsUpdate,
  buildPerpsAllDexsAssetCtxsPatch,
} from '@onekeyhq/shared/src/utils/perpsAllDexsAssetCtxsSync';
import {
  clearTrackedInterval,
  trackedSetInterval,
} from '@onekeyhq/shared/src/utils/timerRegistry';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS,
  HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS,
  PERPS_RECENT_TRADES_LIMIT,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IBook,
  IHex,
  IHyperliquidEventTarget,
  IPerpsActiveAssetDataRaw,
  IPerpsSubscription,
  IPerpsSubscriptionParams,
  IWebSocketTransportOptions,
  IWsActiveAssetCtx,
  IWsActiveSpotAssetCtx,
  IWsAllDexsAssetCtxs,
  IWsAllDexsClearinghouseState,
  IWsAllMids,
  IWsOpenOrders,
  IWsSpotAssetCtxs,
  IWsSpotState,
  IWsTrades,
  IWsTwapStates,
  IWsUserFills,
  IWsUserTwapHistory,
  IWsUserTwapSliceFills,
  IWsWebData2,
  IWsWebData3,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type {
  EHyperLiquidAbstractionMode,
  IL2BookOptions,
  IPerpsPositionSession,
} from '@onekeyhq/shared/types/hyperliquid/types';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

import { devSettingsPersistAtom } from '../../states/jotai/atoms';
import {
  perpsAbstractionModeAtom,
  perpsActiveAccountAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsActiveAssetAtom,
  perpsActiveOrderBookOptionsAtom,
  perpsCandlesWebviewReloadHookAtom,
  perpsNetworkStatusAtom,
  perpsTradesHistoryRefreshHookAtom,
  perpsWebSocketDataUpdateTimesAtom,
  perpsWebSocketReadyStateAtom,
  tradingModeAtom,
} from '../../states/jotai/atoms/perps';
import { spotActiveAssetAtom } from '../../states/jotai/atoms/spot';
import ServiceBase from '../ServiceBase';

import hyperLiquidCache from './hyperLiquidCache';
import {
  invalidatePerpsLiquidationRiskInputs,
  setPerpsAbstractionModeWithRiskInvalidation,
} from './liquidationRiskInputs';
import {
  FastL2Book,
  type IFastL2Frame,
  isFastL2RecoveryCurrent,
  isStaleFastL2TargetError,
  shouldResetFastL2RecoveryAfterFrame,
} from './utils/FastL2Book';
import {
  hasPositivePerpsBalance,
  shouldRefreshPerpsActivationFromFundedState,
} from './utils/perpsAccountStatusCheckUtils';
import {
  SUBSCRIPTION_TYPE_INFO,
  buildFastL2Params,
  calculateRequiredSubscriptionsMap,
  generateSubscriptionKey,
  getOrderBookSubscriptionCoin,
  getSubscriptionResumeAction,
  isOrderBookOptionsTargetReady,
  normalizeL2BookForSubscriptionSpec,
} from './utils/SubscriptionConfig';
import {
  PerKeyMutationQueue,
  executeOrderBookSubscriptionTransition,
  executeSubscriptionTasksWithOrderBookPriority,
} from './utils/SubscriptionMutationQueue';
import { LatestSubscriptionReconcileQueue } from './utils/SubscriptionReconcileQueue';

import type {
  ISubscriptionSpec,
  ISubscriptionState,
} from './utils/SubscriptionConfig';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type {
  IPerpsActiveOrderBookOptionsAtom,
  IPerpsNetworkStatus,
} from '../../states/jotai/atoms/perps';

interface IActiveSubscription {
  key: string;
  type: ESubscriptionType;
  createdAt: number;
  lastActivity: number;
  isActive: boolean;
  needsRenewal?: boolean;
  spec: ISubscriptionSpec<ESubscriptionType>;
}

// Position snapshots are renewed separately against the foreground session.
const NATIVE_ACCOUNT_SNAPSHOT_TYPES = new Set<ESubscriptionType>([
  ESubscriptionType.SPOT_STATE,
  ESubscriptionType.OPEN_ORDERS,
  ESubscriptionType.TWAP_STATES,
  ESubscriptionType.WEB_DATA3,
  ESubscriptionType.ACTIVE_ASSET_DATA,
]);

const SPOT_ASSET_CTXS_SUBSCRIPTION_KEY = generateSubscriptionKey(
  ESubscriptionType.SPOT_ASSET_CTXS,
  {},
);

const ALL_MIDS_SUBSCRIPTION_KEY = generateSubscriptionKey(
  ESubscriptionType.ALL_MIDS,
  { dex: 'ALL_DEXS' },
);
// All-dex mids can be quiet for longer than the 10s critical stream timeout.
const ALL_MIDS_SWITCH_STALE_MS = 30_000;
// The global feed can push about 30s apart. Allow one additional 10s
// health window only for idle checks after the subscription delivered data.
const ASSET_CONTEXTS_IDLE_TIMEOUT_MS = 40_000;
const CRITICAL_HEALTH_CHECK_MS =
  HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS + 1000;

const isOrderBookSpec = (spec: ISubscriptionSpec<ESubscriptionType>) =>
  spec.type === ESubscriptionType.L2 || spec.type === ESubscriptionType.L2_BOOK;

interface IPublicTradesConnection {
  transport: WebSocketTransport;
  client: SubscriptionClient;
  subscriptionCount: number;
}

interface IPublicTradesSubscription {
  connection: IPublicTradesConnection;
  recentTrades: IWsTrades;
  batchLimits: number[];
  connected: boolean;
  failure?: Error;
  subscriptionPromise: Promise<IPerpsSubscription>;
}

interface IPublicTradesBatch {
  trades: IWsTrades;
  timer: ReturnType<typeof setTimeout>;
}

type IPublicDepthBookRequest = { coin: string } & IL2BookOptions;
type IPublicDepthBookSnapshot = { book: IBook; receivedAt: number };
type IPublicDepthBookSubscription = {
  refs: number;
  latest?: IPublicDepthBookSnapshot;
  transport?: WebSocketTransport;
  retryTimer?: ReturnType<typeof setTimeout>;
  snapshotTimer?: ReturnType<typeof setTimeout>;
  retries: number;
  fastFailures: number;
};

const PUBLIC_TRADES_BATCH_INTERVAL_MS = 1000;
const PUBLIC_TRADES_BATCH_LIMIT = 10;

type IHyperliquidWsClient = {
  clientId: string;
  transport: WebSocketTransport;
  dispose: () => Promise<void>;
  hlEventTarget: IHyperliquidEventTarget;
  ping: (signal: AbortSignal) => Promise<void>;
  subscribe: <T extends ESubscriptionType>(
    type: T,
    params: IPerpsSubscriptionParams[T],
  ) => Promise<void>;
  unsubscribe: <T extends ESubscriptionType>(
    type: T,
    params: IPerpsSubscriptionParams[T],
  ) => Promise<void>;
};

interface ISubscriptionUpdateParams {
  currentUser?: IHex | null;
  currentSymbol?: string;
  currentSpotSymbol?: string;
  tradingMode?: 'perp' | 'spot';
  isConnected?: boolean;
  l2BookOptions?: IL2BookOptions | null;
  orderBookTransport?: 'l2' | 'l2Book';
}

interface IRequiredSubscriptionInfo {
  requiredSubSpecsMap: Record<string, ISubscriptionSpec<ESubscriptionType>>;
  params: ISubscriptionState;
}

@backgroundClass()
export default class ServiceHyperliquidSubscription extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: IBackgroundApi }) {
    super({ backgroundApi });
    // Drop the heaviest per-account fills memo on critical memory
    // pressure. We deliberately keep the live WebSocket + per-route
    // subscriptions intact: a full disconnect() leaves the foreground
    // Perp page stuck on stale price/orderbook/userFlow data — nothing
    // re-arms updateSubscriptions() while connected=false, so the page
    // appears frozen until the user navigates away and back.
    appEventBus.on(EAppEventBusNames.MemoryPressureWarning, (event) => {
      if (event.level !== 'critical') return;
      this.backgroundApi.serviceHyperliquid._getUserFillsByTimeMemo.clear();
    });
  }

  private _client: IHyperliquidWsClient | null = null;

  private _clientInitPromise: Promise<IHyperliquidWsClient> | null = null;

  // Healthy markets share this connection. A retired connection serves its existing
  // subscriptions until their final release, but cannot accept a new market.
  private _publicTradesConnection: IPublicTradesConnection | null = null;

  private _publicTradesSubscriptions = new Map<
    string,
    IPublicTradesSubscription
  >();

  private _publicTradesBatches = new Map<string, IPublicTradesBatch>();

  private _publicDepthBooks = new Map<string, IPublicDepthBookSubscription>();

  private _currentState: ISubscriptionState = {
    currentUser: null,
    currentSymbol: '',
    isConnected: false,
    l2BookOptions: undefined,
    enableLedgerUpdates: false,
    spotEnabled: true, // default true — SPOT_STATE needed for total account value from first connection
    spotAssetCtxsEnabled: false,
    currentSpotSymbol: undefined,
    tradingMode: 'perp',
    orderBookTransport: 'l2',
  };

  private _networkTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

  private _offlineGraceTimer: ReturnType<typeof setTimeout> | null = null;

  private _pingIntervalTimer: ReturnType<typeof setInterval> | null = null;

  private _pingMeasurement: AbortController | null = null;

  private _lastMessageAt: number | null = null;

  // Raw pipe liveness, unlike _lastMessageAt which freezes while the handler
  // is disabled (blur mutes processing, not the stream).
  private _lastFrameAt: number | null = null;

  private _socketOpenedAt: number | null = null;

  private _requestedPositionSession?: IPerpsPositionSession;
  private _retiredPositionRuntimes = new Set<string>();
  private _positionStream?: {
    key: string;
    user: string;
    session?: IPerpsPositionSession;
    pendingConfirmation?: string;
  };

  private _reconnectTransportPromise: Promise<void> | null = null;

  private _postOpenDataCheckTimer: ReturnType<typeof setTimeout> | null = null;

  private _postOpenDataCheckRetries = 0;

  private static readonly POST_OPEN_DATA_CHECK_MAX_RETRIES = 3;

  private static readonly SUBSCRIPTION_UPDATE_OPEN_WAIT_MS = 3000;

  // A network-status timer firing later than this was frozen (app backgrounded,
  // system sleep), so the window it measured was not actually observed.
  private static readonly NETWORK_TIMER_DRIFT_TOLERANCE_MS = 2000;

  private _criticalSubscriptionHealthCheckTimer: ReturnType<
    typeof setTimeout
  > | null = null;

  private _reconcileInFlight = false;

  private _resumeRecoveryPromise: Promise<void> | null = null;

  private _subscriptionUpdateRecoveryPromise: Promise<void> | null = null;

  allSubSpecsMap: Record<string, ISubscriptionSpec<ESubscriptionType>> = {};

  pendingSubSpecsMap: Record<string, ISubscriptionSpec<ESubscriptionType>> = {};

  private _activeSubscriptions = new Map<string, IActiveSubscription>();

  private _activeL2BookSpec: ISubscriptionSpec<ESubscriptionType.L2_BOOK> | null =
    null;

  private _fastL2Book: FastL2Book | null = null;

  private _fastL2SubscriptionKey: string | null = null;

  private _fastL2SnapshotTimer: ReturnType<typeof setTimeout> | null = null;

  private _fastL2TargetKey: string | null = null;

  private _fastL2FallbackTargetKey: string | null = null;

  private _fastL2RecoveryAttempts = 0;

  private _fastL2ReconnectAttempted = false;

  private _fastL2RecoveryPromise: Promise<void> | null = null;

  private _fastL2RecoveryGeneration = 0;

  private static readonly FAST_L2_SNAPSHOT_TIMEOUT_MS = 3000;

  private static readonly FAST_L2_RECOVERY_DELAYS_MS = [0, 1000, 3000];

  private static readonly ORDER_BOOK_MUTATION_KEY = 'hyperliquid-order-book';

  private static readonly ORDER_BOOK_STRATEGY: 'fastL2Primary' | 'l2BookOnly' =
    'fastL2Primary';

  private static readonly FUNDED_ACTIVATION_REFRESH_COOLDOWN_MS = 10_000;

  private static readonly FUNDED_ACTIVATION_REFRESH_BUSY_RETRY_MS = 250;

  private static readonly FUNDED_ACTIVATION_REFRESH_MAX_ATTEMPTS = 6;

  // Cross-runtime atom sync can lag behind a reopened socket, leaving current
  // market subscriptions absent while the socket still looks healthy.
  private _subscriptionAtomsUnsubs: Array<() => void> = [];

  private _subscriptionLifecycleVersion = 0;

  private _subscriptionMutationQueue = new PerKeyMutationQueue();

  private _subscriptionReconcileQueue = new LatestSubscriptionReconcileQueue();

  private _destroyingSubscriptionKeys = new Set<string>();

  private _fundedActivationRefreshInFlightAddress: string | null = null;

  private _fundedActivationRefreshPendingAddress: string | null = null;

  private _fundedActivationRefreshLastAttempt:
    | { address: string; timestamp: number }
    | undefined;

  private _fundedActivationRefreshRetryTimer: ReturnType<
    typeof setTimeout
  > | null = null;

  private _fundedActivationConfirmedAddress: string | null = null;

  private _routeSubscriptionStateVersion = 0;

  private _routeOrderBookEnabled = true;

  private async _refreshActivationFromFundedState({
    eventAddress,
    hasFundedBalance,
    isRetry = false,
    refreshAttempt = 1,
  }: {
    eventAddress: string | null | undefined;
    hasFundedBalance: boolean;
    isRetry?: boolean;
    refreshAttempt?: number;
  }): Promise<void> {
    const normalizedEventAddress = eventAddress?.toLowerCase();
    if (!normalizedEventAddress || !hasFundedBalance) {
      return;
    }
    if (this._fundedActivationConfirmedAddress === normalizedEventAddress) {
      return;
    }
    if (
      !isRetry &&
      this._fundedActivationRefreshPendingAddress === normalizedEventAddress &&
      (this._fundedActivationRefreshRetryTimer ||
        this._fundedActivationRefreshInFlightAddress)
    ) {
      return;
    }
    if (this._fundedActivationRefreshInFlightAddress) {
      return;
    }

    // Claim synchronously before reading atoms so concurrent funded events
    // cannot start overlapping activation checks.
    this._fundedActivationRefreshInFlightAddress = normalizedEventAddress;
    let shouldScheduleRetry = true;
    try {
      const activeAccount = await perpsActiveAccountAtom.get();
      const activeAddress = activeAccount?.accountAddress?.toLowerCase();
      const statusInfo = await perpsActiveAccountStatusInfoAtom.get();
      const activeStatusInfo =
        activeAddress &&
        statusInfo?.accountAddress?.toLowerCase() === activeAddress
          ? statusInfo
          : undefined;
      if (activeAddress !== normalizedEventAddress) {
        this._clearFundedActivationRefreshRetry(normalizedEventAddress);
        return;
      }
      if (activeStatusInfo?.details.activatedOk === true) {
        this._fundedActivationConfirmedAddress = normalizedEventAddress;
        this._clearFundedActivationRefreshRetry(normalizedEventAddress);
        return;
      }
      const now = Date.now();
      const refreshCoolingDown = Boolean(
        this._fundedActivationRefreshLastAttempt?.address ===
          normalizedEventAddress &&
        now - this._fundedActivationRefreshLastAttempt.timestamp <
          ServiceHyperliquidSubscription.FUNDED_ACTIVATION_REFRESH_COOLDOWN_MS,
      );
      const shouldRefresh = shouldRefreshPerpsActivationFromFundedState({
        activeAddress,
        eventAddress: normalizedEventAddress,
        activatedOk: activeStatusInfo?.details.activatedOk,
        hasFundedBalance,
        refreshInFlight: false,
        refreshPending:
          this._fundedActivationRefreshPendingAddress ===
          normalizedEventAddress,
        refreshCoolingDown,
      });

      if (!shouldRefresh) {
        return;
      }

      const statusCheck =
        this.backgroundApi.serviceHyperliquid.startPerpsAccountStatusCheckIfIdle(
          { preserveFundedBalances: true },
        );
      if (!statusCheck) {
        shouldScheduleRetry = false;
        await this.backgroundApi.serviceHyperliquid.waitForPerpsAccountStatusCheckIdle();
        if (
          this._fundedActivationRefreshInFlightAddress !==
          normalizedEventAddress
        ) {
          return;
        }
        this._scheduleFundedActivationRefreshRetry({
          address: normalizedEventAddress,
          delayMs:
            ServiceHyperliquidSubscription.FUNDED_ACTIVATION_REFRESH_BUSY_RETRY_MS,
          refreshAttempt,
        });
        return;
      }
      this._fundedActivationRefreshPendingAddress = normalizedEventAddress;
      this._fundedActivationRefreshLastAttempt = {
        address: normalizedEventAddress,
        timestamp: now,
      };
      await statusCheck;
      const latestStatusInfo = await perpsActiveAccountStatusInfoAtom.get();
      if (
        latestStatusInfo?.accountAddress?.toLowerCase() ===
          normalizedEventAddress &&
        latestStatusInfo.details.activatedOk === true
      ) {
        this._fundedActivationConfirmedAddress = normalizedEventAddress;
        this._clearFundedActivationRefreshRetry(normalizedEventAddress);
      }
    } catch (error) {
      // Stop this automatic retry chain after a network/status-check failure.
      // A later real funded WebSocket event may start a fresh bounded chain.
      shouldScheduleRetry = false;
      defaultLogger.perp.hyperliquid.subscriptionHandlerError({
        type: 'fundedActivationRefresh',
        error,
      });
    } finally {
      if (
        this._fundedActivationRefreshInFlightAddress === normalizedEventAddress
      ) {
        this._fundedActivationRefreshInFlightAddress = null;
      }
      if (
        this._fundedActivationRefreshPendingAddress ===
          normalizedEventAddress &&
        this._fundedActivationConfirmedAddress !== normalizedEventAddress &&
        shouldScheduleRetry
      ) {
        const lastAttempt = this._fundedActivationRefreshLastAttempt;
        const remainingCooldown =
          lastAttempt?.address === normalizedEventAddress
            ? ServiceHyperliquidSubscription.FUNDED_ACTIVATION_REFRESH_COOLDOWN_MS -
              (Date.now() - lastAttempt.timestamp)
            : 0;
        this._scheduleFundedActivationRefreshRetry({
          address: normalizedEventAddress,
          delayMs: Math.max(
            remainingCooldown,
            ServiceHyperliquidSubscription.FUNDED_ACTIVATION_REFRESH_BUSY_RETRY_MS,
          ),
          refreshAttempt: refreshAttempt + 1,
        });
      }
    }
  }

  private _shouldInspectFundedActivation(eventAddress: string | undefined) {
    const normalizedEventAddress = eventAddress?.toLowerCase();
    if (
      !normalizedEventAddress ||
      this._fundedActivationConfirmedAddress === normalizedEventAddress
    ) {
      return false;
    }
    const currentUser = this._currentState.currentUser?.toLowerCase();
    return !currentUser || currentUser === normalizedEventAddress;
  }

  private _scheduleFundedActivationRefreshRetry({
    address,
    delayMs,
    refreshAttempt,
  }: {
    address: string;
    delayMs: number;
    refreshAttempt: number;
  }) {
    if (this._fundedActivationConfirmedAddress === address) {
      return;
    }
    if (
      refreshAttempt >
      ServiceHyperliquidSubscription.FUNDED_ACTIVATION_REFRESH_MAX_ATTEMPTS
    ) {
      this._clearFundedActivationRefreshRetry(address);
      return;
    }
    if (
      this._fundedActivationRefreshRetryTimer &&
      this._fundedActivationRefreshPendingAddress === address
    ) {
      return;
    }
    if (this._fundedActivationRefreshRetryTimer) {
      clearTimeout(this._fundedActivationRefreshRetryTimer);
    }
    this._fundedActivationRefreshPendingAddress = address;
    this._fundedActivationRefreshRetryTimer = setTimeout(() => {
      this._fundedActivationRefreshRetryTimer = null;
      if (this._fundedActivationRefreshPendingAddress !== address) {
        return;
      }
      void this._refreshActivationFromFundedState({
        eventAddress: address,
        hasFundedBalance: true,
        isRetry: true,
        refreshAttempt,
      });
    }, delayMs);
  }

  private _clearFundedActivationRefreshRetry(address?: string) {
    if (
      address &&
      this._fundedActivationRefreshPendingAddress &&
      this._fundedActivationRefreshPendingAddress !== address
    ) {
      return;
    }
    if (this._fundedActivationRefreshRetryTimer) {
      clearTimeout(this._fundedActivationRefreshRetryTimer);
      this._fundedActivationRefreshRetryTimer = null;
    }
    this._fundedActivationRefreshPendingAddress = null;
  }

  private _resetFundedActivationRefreshState() {
    this._clearFundedActivationRefreshRetry();
    this._fundedActivationRefreshInFlightAddress = null;
    this._fundedActivationRefreshLastAttempt = undefined;
    this._fundedActivationConfirmedAddress = null;
  }

  private _isSubscriptionSpecPending(
    spec: ISubscriptionSpec<ESubscriptionType>,
  ): boolean {
    return Boolean(this.pendingSubSpecsMap[spec.key]);
  }

  private _watchSubscriptionAtoms(): void {
    if (!platformEnv.isExtension && !platformEnv.isNativeBackgroundThread) {
      return;
    }
    this._unwatchSubscriptionAtoms();

    const handler = () => {
      const client = this._client;
      if (!client || client.transport?.socket?.readyState !== WebSocket.OPEN) {
        return;
      }
      console.log('updateSubscriptions__by__atomWatcher');
      void this.updateSubscriptions();
    };

    this._subscriptionAtomsUnsubs = [
      perpsActiveAccountAtom.sub(handler),
      perpsActiveAssetAtom.sub(handler),
      spotActiveAssetAtom.sub(handler),
      tradingModeAtom.sub(handler),
      perpsActiveOrderBookOptionsAtom.sub(handler),
    ];
  }

  private _resetFastL2Book(subscriptionKey?: string): void {
    if (subscriptionKey && this._fastL2SubscriptionKey !== subscriptionKey) {
      return;
    }
    if (this._fastL2SnapshotTimer) {
      clearTimeout(this._fastL2SnapshotTimer);
      this._fastL2SnapshotTimer = null;
    }
    this._fastL2Book = null;
    this._fastL2SubscriptionKey = null;
  }

  private _clearActiveL2BookSpec(subscriptionKey?: string): void {
    if (subscriptionKey && this._activeL2BookSpec?.key !== subscriptionKey) {
      return;
    }
    this._activeL2BookSpec = null;
  }

  private _resetFastL2Recovery(): void {
    this._invalidateFastL2RecoveryTask();
    this._fastL2TargetKey = null;
    this._fastL2FallbackTargetKey = null;
    this._fastL2RecoveryAttempts = 0;
    this._fastL2ReconnectAttempted = false;
  }

  private _invalidateFastL2RecoveryTask(): void {
    this._fastL2RecoveryGeneration += 1;
    this._fastL2RecoveryPromise = null;
  }

  private _prepareFastL2Book(
    spec: ISubscriptionSpec<ESubscriptionType.L2>,
  ): void {
    this._resetFastL2Book();
    if (this._fastL2TargetKey !== spec.key) {
      this._invalidateFastL2RecoveryTask();
      this._fastL2TargetKey = spec.key;
      this._fastL2FallbackTargetKey = null;
      this._fastL2RecoveryAttempts = 0;
      this._fastL2ReconnectAttempted = false;
    }
    this._fastL2SubscriptionKey = spec.key;
    this._fastL2Book = new FastL2Book(spec.params.c, {
      nSigFigs: spec.params.s ?? null,
      mantissa: spec.params.m ?? null,
    });
  }

  private _startFastL2SnapshotTimer(subscriptionKey: string): void {
    if (
      this._fastL2SubscriptionKey !== subscriptionKey ||
      this._fastL2Book?.hasSnapshot
    ) {
      return;
    }
    if (this._fastL2SnapshotTimer) {
      clearTimeout(this._fastL2SnapshotTimer);
    }
    this._fastL2SnapshotTimer = setTimeout(() => {
      if (
        this._fastL2SubscriptionKey === subscriptionKey &&
        !this._fastL2Book?.hasSnapshot
      ) {
        void this._recoverFastL2('snapshot_timeout');
      }
    }, ServiceHyperliquidSubscription.FAST_L2_SNAPSHOT_TIMEOUT_MS);
  }

  private async _recoverFastL2(reason: string): Promise<void> {
    if (this._fastL2RecoveryPromise || !this._fastL2TargetKey) {
      return;
    }

    const targetKey = this._fastL2TargetKey;
    const spec = this.pendingSubSpecsMap[targetKey] as
      | ISubscriptionSpec<ESubscriptionType.L2>
      | undefined;
    if (!spec) {
      return;
    }
    const startedGeneration = this._fastL2RecoveryGeneration;
    const isRecoveryCurrent = () =>
      isFastL2RecoveryCurrent({
        startedGeneration,
        currentGeneration: this._fastL2RecoveryGeneration,
        targetKey,
        currentTargetKey: this._fastL2TargetKey,
        isTargetPending: Boolean(this.pendingSubSpecsMap[targetKey]),
      });

    const recoveryPromise = (async () => {
      const delay =
        ServiceHyperliquidSubscription.FAST_L2_RECOVERY_DELAYS_MS[
          this._fastL2RecoveryAttempts
        ];
      if (delay !== undefined) {
        this._fastL2RecoveryAttempts += 1;
        if (delay > 0) {
          await timerUtils.wait(delay);
        }
        if (!isRecoveryCurrent()) {
          return;
        }
        console.warn(
          `[HyperLiquid WebSocket] Reset Fast L2 subscription: ${reason}`,
        );
        const resetSucceeded = await this._subscriptionMutationQueue.enqueue(
          ServiceHyperliquidSubscription.ORDER_BOOK_MUTATION_KEY,
          async () => {
            if (!isRecoveryCurrent()) {
              return true;
            }
            const destroyed = await this._destroySubscription(spec);
            if (!destroyed) {
              return false;
            }
            if (isRecoveryCurrent()) {
              await this._createSubscription(spec);
            }
            return true;
          },
        );
        if (
          !resetSucceeded &&
          isRecoveryCurrent() &&
          !this._fastL2ReconnectAttempted
        ) {
          this._fastL2ReconnectAttempted = true;
          await this._reconnectTransportOnce();
        }
        return;
      }

      if (!this._fastL2ReconnectAttempted) {
        this._fastL2ReconnectAttempted = true;
        console.warn(
          `[HyperLiquid WebSocket] Reconnect after Fast L2 recovery exhausted: ${reason}`,
        );
        await this._reconnectTransportOnce();
        return;
      }

      this._fastL2FallbackTargetKey = targetKey;
      this._resetFastL2Book(targetKey);
      console.warn(
        `[HyperLiquid WebSocket] Fast L2 fallback to l2Book for current target: ${reason}`,
      );
      await this.updateSubscriptions();
    })();
    this._fastL2RecoveryPromise = recoveryPromise;
    try {
      await recoveryPromise;
    } finally {
      if (this._fastL2RecoveryPromise === recoveryPromise) {
        this._fastL2RecoveryPromise = null;
      }
    }
  }

  private _unwatchSubscriptionAtoms(): void {
    for (const unsub of this._subscriptionAtomsUnsubs) {
      try {
        unsub();
      } catch (e) {
        console.error('unwatchSubscriptionAtoms failed', e);
      }
    }
    this._subscriptionAtomsUnsubs = [];
  }

  async buildRequiredSubscriptionsMap(): Promise<
    IRequiredSubscriptionInfo | undefined
  > {
    const client = await this.getWebSocketClient();
    if (client?.transport?.socket?.readyState !== WebSocket.OPEN) {
      return;
    }

    const activeAccount = await perpsActiveAccountAtom.get();
    const activeAsset = await perpsActiveAssetAtom.get();
    const spotActiveAsset = await spotActiveAssetAtom.get();
    const currentMode = (await tradingModeAtom.get()) ?? 'perp';
    const currentCoin =
      currentMode === 'spot' ? spotActiveAsset?.coin : activeAsset?.coin;
    const currentAssetId =
      currentMode === 'spot' ? spotActiveAsset?.assetId : activeAsset?.assetId;
    const activeOrderBookOptions = await perpsActiveOrderBookOptionsAtom.get();
    if (
      !isOrderBookOptionsTargetReady(currentCoin, activeOrderBookOptions?.coin)
    ) {
      return undefined;
    }
    const isOrderBookOptionsForCurrentCoin =
      Boolean(currentCoin) && activeOrderBookOptions?.coin === currentCoin;

    const isConnected =
      client?.transport?.socket?.readyState === WebSocket.OPEN;

    // Validate parameters before proceeding
    if (
      activeOrderBookOptions?.mantissa !== undefined &&
      activeOrderBookOptions?.mantissa !== null
    ) {
      if (![2, 5].includes(activeOrderBookOptions?.mantissa)) {
        console.warn(
          '[HyperLiquid WebSocket] Invalid mantissa parameter detected:',
          activeOrderBookOptions?.mantissa,
          'Valid values are: 2, 5, null, undefined. This may cause WebSocket connection issues.',
        );
      }
    }

    const l2BookOptions: IPerpsActiveOrderBookOptionsAtom | undefined =
      this._routeOrderBookEnabled && currentCoin
        ? {
            coin: currentCoin,
            assetId: currentAssetId,
            nSigFigs: isOrderBookOptionsForCurrentCoin
              ? (activeOrderBookOptions?.nSigFigs ?? null)
              : null,
            mantissa: isOrderBookOptionsForCurrentCoin
              ? (activeOrderBookOptions?.mantissa ?? null)
              : null,
          }
        : undefined;
    delete l2BookOptions?.assetId;
    const currentSpotSymbol = spotActiveAsset?.coin || undefined;
    const params: ISubscriptionState = {
      isConnected,
      l2BookOptions,
      currentSymbol: currentMode === 'spot' ? activeAsset?.coin : currentCoin,
      currentUser: activeAccount?.accountAddress,
      enableLedgerUpdates: this._currentState.enableLedgerUpdates,
      spotEnabled: this._currentState.spotEnabled,
      spotAssetCtxsEnabled: this._currentState.spotAssetCtxsEnabled,
      currentSpotSymbol,
      tradingMode: currentMode,
      orderBookTransport:
        ServiceHyperliquidSubscription.ORDER_BOOK_STRATEGY === 'l2BookOnly'
          ? 'l2Book'
          : 'l2',
    };

    let requiredSubSpecsMap = calculateRequiredSubscriptionsMap(params);
    const fastL2Spec = Object.values(requiredSubSpecsMap).find(
      (spec) => spec.type === ESubscriptionType.L2,
    );
    if (fastL2Spec?.key === this._fastL2FallbackTargetKey) {
      params.orderBookTransport = 'l2Book';
      requiredSubSpecsMap = calculateRequiredSubscriptionsMap(params);
    }

    return { requiredSubSpecsMap, params };
  }

  private _hasInitialSubscription = false;

  private _shouldUpdateSubscriptionsImmediately(
    params: ISubscriptionState,
  ): boolean {
    if (!this._hasInitialSubscription) {
      return true;
    }

    return (
      params.currentUser !== this._currentState.currentUser ||
      params.currentSymbol !== this._currentState.currentSymbol ||
      params.currentSpotSymbol !== this._currentState.currentSpotSymbol ||
      params.tradingMode !== this._currentState.tradingMode ||
      params.orderBookTransport !== this._currentState.orderBookTransport ||
      !isEqual(
        params.l2BookOptions ?? null,
        this._currentState.l2BookOptions ?? null,
      )
    );
  }

  // A pause followed by another resume can re-enable the handler while a
  // previous plan is still being read. Only the latest foreground can apply it.
  private _isSubscriptionHandlerCurrent(disabledCount: number): boolean {
    return (
      !this.subscriptionsHandlerDisabled &&
      this.subscriptionsHandlerDisabledCount === disabledCount
    );
  }

  private async _updateSubscriptionsCore(
    preparedRequiredSubInfo?: IRequiredSubscriptionInfo,
  ) {
    if (this.subscriptionsHandlerDisabled) {
      return;
    }
    const disabledCount = this.subscriptionsHandlerDisabledCount;
    const requiredSubInfo =
      preparedRequiredSubInfo ?? (await this.buildRequiredSubscriptionsMap());
    if (
      !requiredSubInfo ||
      !this._isSubscriptionHandlerCurrent(disabledCount)
    ) {
      return;
    }

    const staleCriticalTypes = this._getStaleCriticalOpenSubscriptionTypes(
      requiredSubInfo.requiredSubSpecsMap,
    );
    if (this._canRenewAssetContexts(staleCriticalTypes)) {
      // A new book key is expected when switching coin or precision.
      // Let the normal diff create it alongside the quiet feed renewal.
      for (const sub of this._activeSubscriptions.values()) {
        if (sub.type === ESubscriptionType.ALL_DEXS_ASSET_CTXS)
          sub.needsRenewal = true;
      }
    } else if (staleCriticalTypes.length > 0) {
      console.log(
        `updateSubscriptions__rebuild_stale_critical__${staleCriticalTypes.join(
          ',',
        )}`,
      );
      this._subscriptionLifecycleVersion += 1;
      this._updateSubscriptionsDebounced.cancel();
      this._clearPostOpenDataCheck();
      this._clearCriticalSubscriptionHealthCheck();
      this._hasInitialSubscription = false;
      await this._cleanupAllSubscriptions();
      await timerUtils.wait(50);
      if (!this._isSubscriptionHandlerCurrent(disabledCount)) return;
    }

    this.allSubSpecsMap = {
      ...this.allSubSpecsMap,
      ...requiredSubInfo.requiredSubSpecsMap,
    };
    this.pendingSubSpecsMap = {
      ...requiredSubInfo.requiredSubSpecsMap,
    };

    const newState: ISubscriptionState = { ...this._currentState };

    this._applyStateUpdates(newState, requiredSubInfo.params);

    this._currentState = newState;
    this._emitConnectionStatus();
    // Armed before the await: a hung subscribe ack keeps
    // _executeSubscriptionChanges pending, so a check scheduled after it never
    // gets armed at all. Must stay below the stale-critical branch above, which
    // bumps _subscriptionLifecycleVersion and would self-invalidate a timer
    // that captured the version before the bump.
    this._scheduleCriticalSubscriptionHealthCheck('update_subscriptions');
    this._reconcileInFlight = true;
    try {
      await this._executeSubscriptionChanges();
    } finally {
      this._reconcileInFlight = false;
      // _executeSubscriptionChanges can reach _forceReconnectTransport, which
      // clears the timer armed above; re-arm so the reconcile still ends with a
      // watchdog carrying the current lifecycle version.
      this._scheduleCriticalSubscriptionHealthCheck('update_subscriptions');
    }
    if (this._activeSubscriptions.size > 0) {
      this._startPostOpenDataCheck();
    }
  }

  private async _enqueueSubscriptionReconcile(): Promise<void> {
    await this._subscriptionReconcileQueue.enqueue(async () => {
      await this._updateSubscriptionsCore();
    });
  }

  _updateSubscriptionsDebounced = debounce(
    async () => {
      await this._enqueueSubscriptionReconcile();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  @backgroundMethod()
  async updateSubscriptions(): Promise<void> {
    markPerpsColdStartPerf('service_update_subscriptions_start');
    if (this.subscriptionsHandlerDisabled) {
      markPerpsColdStartPerf('service_update_subscriptions_skipped_disabled');
      return;
    }
    const client = await this.getWebSocketClient();
    markPerpsColdStartPerf('service_update_subscriptions_client_ready', {
      clientId: client.clientId,
      readyState: client.transport?.socket?.readyState,
    });
    if (client?.transport?.socket?.readyState !== WebSocket.OPEN) {
      markPerpsColdStartPerf('service_update_subscriptions_socket_not_open', {
        clientId: client.clientId,
        readyState: client.transport?.socket?.readyState,
      });
      await this._recoverNotOpenSocketBeforeSubscriptionUpdate({
        client,
        reason: 'update_subscriptions_not_open',
      });
      return;
    }
    // Skip debounce on first subscription to speed up initial load
    if (!this._hasInitialSubscription) {
      this._hasInitialSubscription = true;
      markPerpsColdStartPerf('service_update_subscriptions_core_first_start');
      await this._enqueueSubscriptionReconcile();
      markPerpsColdStartPerf('service_update_subscriptions_core_first_end');
      return;
    }

    const requiredSubInfo = await this.buildRequiredSubscriptionsMap();
    if (!requiredSubInfo) {
      return;
    }
    if (this._shouldUpdateSubscriptionsImmediately(requiredSubInfo.params)) {
      this._updateSubscriptionsDebounced.cancel();
      this._hasInitialSubscription = true;
      await this._enqueueSubscriptionReconcile();
      markPerpsColdStartPerf('service_update_subscriptions_end');
      return;
    }
    await this._updateSubscriptionsDebounced();
    markPerpsColdStartPerf('service_update_subscriptions_end');
  }

  @backgroundMethod()
  async refreshSubscriptionForUserFills(): Promise<void> {
    const lifecycleVersion = this._subscriptionLifecycleVersion;
    const now = Date.now();
    if (
      this.lastRefreshAllPerpsDataAt &&
      now - this.lastRefreshAllPerpsDataAt < 1000
    ) {
      return;
    }
    const requiredSubInfo = await this.buildRequiredSubscriptionsMap();
    if (!requiredSubInfo) {
      return;
    }
    const tasks = Object.values(requiredSubInfo.requiredSubSpecsMap || [])
      .filter((spec) => spec.type === ESubscriptionType.USER_FILLS)
      .map(async (spec) => {
        await this._destroySubscription(spec);
        await timerUtils.wait(50);
        if (
          this.subscriptionsHandlerDisabled ||
          lifecycleVersion !== this._subscriptionLifecycleVersion
        ) {
          return;
        }
        const latestRequiredSubInfo =
          await this.buildRequiredSubscriptionsMap();
        if (
          lifecycleVersion !== this._subscriptionLifecycleVersion ||
          !latestRequiredSubInfo?.requiredSubSpecsMap?.[spec.key]
        ) {
          return;
        }
        await this._createSubscription(spec);
      });
    await Promise.all(tasks);
  }

  lastRefreshAllPerpsDataAt: number | null = null;

  // OS suspension can leave the socket half-dead while readyState still says
  // OPEN; without recent traffic (or a recent open) the pipe cannot be
  // trusted on resume. No evidence at all keeps the legacy reuse path.
  private _isResumeStreamStale(): boolean {
    const lastLifeAt = Math.max(
      this._lastFrameAt ?? 0,
      this._socketOpenedAt ?? 0,
    );
    if (!lastLifeAt) {
      return false;
    }
    return Date.now() - lastLifeAt > HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS;
  }

  private _hasRecentDataFlow(): boolean {
    return (
      this._lastMessageAt !== null &&
      this._lastMessageAt !== undefined &&
      Date.now() - this._lastMessageAt <
        HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS
    );
  }

  private _markSubscriptionActivity(
    subscriptionType: ESubscriptionType,
    messageTimestamp: number,
  ): void {
    for (const sub of this._activeSubscriptions.values()) {
      if (sub.type === subscriptionType) {
        sub.lastActivity = messageTimestamp;
        sub.isActive = true;
      }
    }
  }

  private _getStaleCriticalOpenSubscriptionTypes(
    requiredSubSpecsMap?: Record<string, ISubscriptionSpec<ESubscriptionType>>,
  ): ESubscriptionType[] {
    if (!platformEnv.isNative && !platformEnv.isNativeBackgroundThread) {
      return [];
    }

    const criticalTypes = new Set<ESubscriptionType>([
      ESubscriptionType.ALL_DEXS_ASSET_CTXS,
      ESubscriptionType.L2_BOOK,
      ESubscriptionType.L2,
    ]);
    const now = Date.now();
    const staleTypes = new Set<ESubscriptionType>();

    for (const sub of this._activeSubscriptions.values()) {
      const isCurrentRequired =
        !requiredSubSpecsMap || Boolean(requiredSubSpecsMap[sub.key]);
      const isPastGracePeriod =
        now - sub.createdAt >= HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS;
      const isStale =
        now - sub.lastActivity > HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS;
      if (
        criticalTypes.has(sub.type) &&
        isCurrentRequired &&
        isPastGracePeriod &&
        isStale
      ) {
        staleTypes.add(sub.type);
      }
    }

    return Array.from(staleTypes);
  }

  private _getMissingCriticalOpenSubscriptionTypes(
    requiredSubSpecsMap?: Record<string, ISubscriptionSpec<ESubscriptionType>>,
  ): ESubscriptionType[] {
    if (!requiredSubSpecsMap) {
      return [];
    }

    const criticalTypes = new Set<ESubscriptionType>([
      ESubscriptionType.ALL_DEXS_ASSET_CTXS,
      ESubscriptionType.L2_BOOK,
      ESubscriptionType.L2,
    ]);
    const missingTypes = new Set<ESubscriptionType>();
    for (const spec of Object.values(requiredSubSpecsMap)) {
      if (
        criticalTypes.has(spec.type) &&
        !this._activeSubscriptions.has(spec.key)
      ) {
        missingTypes.add(spec.type);
      }
    }
    return Array.from(missingTypes);
  }

  private _hasMissingNativeAccountSnapshot(
    requiredSubInfo?: IRequiredSubscriptionInfo,
  ): boolean {
    return (
      Boolean(platformEnv.isNative || platformEnv.isNativeBackgroundThread) &&
      !!requiredSubInfo &&
      Object.values(requiredSubInfo.requiredSubSpecsMap).some(
        (spec) =>
          NATIVE_ACCOUNT_SNAPSHOT_TYPES.has(spec.type) &&
          !this._activeSubscriptions.has(spec.key),
      )
    );
  }

  private _getAssetContextsIdleDelayMs(): number {
    if (this._assetContextsReceivedAt === undefined) return 0;
    return Math.max(
      0,
      this._assetContextsReceivedAt +
        ASSET_CONTEXTS_IDLE_TIMEOUT_MS -
        Date.now(),
    );
  }

  private _hasHealthyOpenSocketDataFlow(
    requiredSubSpecsMap?: Record<string, ISubscriptionSpec<ESubscriptionType>>,
    allowQuietAssetContexts = false,
  ): boolean {
    return (
      this._hasRecentDataFlow() &&
      this._getStaleCriticalOpenSubscriptionTypes(requiredSubSpecsMap).every(
        (type) =>
          allowQuietAssetContexts &&
          type === ESubscriptionType.ALL_DEXS_ASSET_CTXS,
      ) &&
      this._getMissingCriticalOpenSubscriptionTypes(requiredSubSpecsMap)
        .length === 0
    );
  }

  // Global asset contexts can be quiet for tens of seconds while the book
  // and account streams are live. Refresh them independently.
  private _canRenewAssetContexts(stale: ESubscriptionType[]): boolean {
    return (
      stale.length === 1 &&
      stale[0] === ESubscriptionType.ALL_DEXS_ASSET_CTXS &&
      this._hasRecentDataFlow()
    );
  }

  private _shouldRebuildOpenSocketSubscriptionsOnResume(params?: {
    forceRebuild?: boolean;
    requiredSubSpecsMap?: Record<string, ISubscriptionSpec<ESubscriptionType>>;
  }): boolean {
    if (params?.forceRebuild) {
      return this._activeSubscriptions.size > 0;
    }

    if (!platformEnv.isNative && !platformEnv.isNativeBackgroundThread) {
      return false;
    }

    return (
      this._activeSubscriptions.size > 0 &&
      (!this._hasRecentDataFlow() ||
        this._getStaleCriticalOpenSubscriptionTypes(
          params?.requiredSubSpecsMap,
        ).some((type) => type !== ESubscriptionType.ALL_DEXS_ASSET_CTXS) ||
        this._getMissingCriticalOpenSubscriptionTypes(
          params?.requiredSubSpecsMap,
        ).length > 0)
    );
  }

  private _scheduleCriticalSubscriptionHealthCheck(
    reason: string,
    delayMs = CRITICAL_HEALTH_CHECK_MS,
  ): void {
    if (!platformEnv.isNative && !platformEnv.isNativeBackgroundThread) {
      return;
    }

    this._clearCriticalSubscriptionHealthCheck();

    const lifecycleVersion = this._subscriptionLifecycleVersion;
    this._criticalSubscriptionHealthCheckTimer = setTimeout(async () => {
      this._criticalSubscriptionHealthCheckTimer = null;
      if (
        this.subscriptionsHandlerDisabled ||
        lifecycleVersion !== this._subscriptionLifecycleVersion
      ) {
        return;
      }

      // The timer is armed before the reconcile awaits, so it can fire while
      // that same reconcile is still pending. Rebuilding here would queue every
      // destroy behind the stalled mutation on the same per-key queue and tear
      // down the healthy subscriptions in the meantime, so wait it out instead.
      if (this._reconcileInFlight) {
        this._scheduleCriticalSubscriptionHealthCheck(
          `${reason}__reconcile_in_flight`,
        );
        return;
      }

      const client = this._client;
      if (client?.transport?.socket?.readyState !== WebSocket.OPEN) {
        return;
      }

      const requiredSubInfo = await this.buildRequiredSubscriptionsMap();
      if (
        this.subscriptionsHandlerDisabled ||
        lifecycleVersion !== this._subscriptionLifecycleVersion ||
        !requiredSubInfo
      ) {
        return;
      }

      // A reconcile can also start while buildRequiredSubscriptionsMap awaits.
      // A plain reconcile does not bump _subscriptionLifecycleVersion, so the
      // guard above cannot catch it, and its subscribes have not landed yet,
      // which biases the checks below toward reporting them missing. The
      // remaining steps are synchronous, so this is the last point a concurrent
      // reconcile can slip in before the rebuild.
      if (this._reconcileInFlight) {
        this._scheduleCriticalSubscriptionHealthCheck(
          `${reason}__reconcile_in_flight`,
        );
        return;
      }

      const missingCriticalTypes =
        this._getMissingCriticalOpenSubscriptionTypes(
          requiredSubInfo.requiredSubSpecsMap,
        );
      const staleCriticalTypes = this._getStaleCriticalOpenSubscriptionTypes(
        requiredSubInfo.requiredSubSpecsMap,
      );

      const renewContexts = this._canRenewAssetContexts(staleCriticalTypes);
      if (
        missingCriticalTypes.length === 0 &&
        (staleCriticalTypes.length === 0 || renewContexts)
      ) {
        const positionSpec = Object.values(
          requiredSubInfo.requiredSubSpecsMap,
        ).find(
          (spec) =>
            spec.type === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE,
        );
        const renewPosition =
          positionSpec &&
          this._requestedPositionSession !== undefined &&
          (this._needsNewPositionStream(positionSpec) ||
            this._positionStream?.pendingConfirmation);
        if (renewPosition && this._positionStream) {
          this._positionStream.session = undefined;
        }
        const idleDelayMs = this._getAssetContextsIdleDelayMs();
        if (
          renewPosition ||
          this._hasMissingNativeAccountSnapshot(requiredSubInfo) ||
          (renewContexts && idleDelayMs === 0)
        ) {
          await this._enqueueSubscriptionReconcile();
        } else if (idleDelayMs > 0) {
          // A fresh feed still needs an idle check. Keep the existing shorter
          // book check while waiting for a quiet feed to recover.
          this._scheduleCriticalSubscriptionHealthCheck(
            reason,
            renewContexts
              ? Math.min(idleDelayMs, CRITICAL_HEALTH_CHECK_MS)
              : idleDelayMs,
          );
        }
        return;
      }

      console.log(
        `critical_subscription_health_check__rebuild__${reason}__missing=${missingCriticalTypes.join(
          ',',
        )}__stale=${staleCriticalTypes.join(',')}`,
      );
      this._subscriptionLifecycleVersion += 1;
      this._updateSubscriptionsDebounced.cancel();
      this._clearPostOpenDataCheck();
      this._hasInitialSubscription = false;
      await this._cleanupAllSubscriptions();
      await timerUtils.wait(50);
      await this.updateSubscriptions();
    }, delayMs);
  }

  private _clearCriticalSubscriptionHealthCheck(): void {
    if (this._criticalSubscriptionHealthCheckTimer) {
      clearTimeout(this._criticalSubscriptionHealthCheckTimer);
      this._criticalSubscriptionHealthCheckTimer = null;
    }
  }

  private async _reconcileOpenSocketSubscriptionsOnResume(params?: {
    forceRebuild?: boolean;
    reason?: string;
  }): Promise<void> {
    const client = await this.getWebSocketClient();
    if (client.transport?.socket?.readyState !== WebSocket.OPEN) {
      await this._recoverNotOpenSocketBeforeSubscriptionUpdate({
        client,
        reason: params?.reason ?? 'resumeSubscriptions',
      });
      return;
    }
    const disabledCount = this.subscriptionsHandlerDisabledCount;
    if (this._resumeRecoveryPromise) {
      await this._resumeRecoveryPromise;
      // A new pause can invalidate snapshots while the first resume is waiting
      // for ACKs. Only a subsequent foreground request should renew them.
      if (this._needsResumeSnapshots && !this.subscriptionsHandlerDisabled) {
        await this._reconcileOpenSocketSubscriptionsOnResume(params);
      } else {
        // Focus recovery may have installed the previous session before native resume.
        await this._reconcilePositionSession(disabledCount);
      }
      return;
    }

    this._resumeRecoveryPromise = (async () => {
      if (this._needsResumeSnapshots) {
        this._needsResumeSnapshots = false;
        this._hasInitialSubscription = false;
        this._emitHyperliquidDataUpdate(ESubscriptionType.BBO, null);
        // Quiet accounts may never repeat a state change missed while paused.
        const isNative =
          platformEnv.isNative || platformEnv.isNativeBackgroundThread;
        const snapshots = Object.values(this.allSubSpecsMap).filter(
          (spec) =>
            spec.type === ESubscriptionType.BBO ||
            (isNative && NATIVE_ACCOUNT_SNAPSHOT_TYPES.has(spec.type)),
        );
        const removals: Promise<boolean>[] = [];
        for (const spec of snapshots) {
          const active = this._activeSubscriptions.get(spec.key);
          if (isNative && active) {
            // Let the normal per-key queue drain and replace each stream.
            // Position sessions then wait only for their own unsubscribe ACK.
            active.needsRenewal = true;
          } else {
            removals.push(this._destroySubscription(spec));
          }
        }
        const removed = await Promise.all(removals);
        if (!this._isSubscriptionHandlerCurrent(disabledCount)) return;
        if (removed.includes(false)) {
          await this._reconnectTransportOnce();
          return;
        }
      }
      const requiredSubInfo = await this.buildRequiredSubscriptionsMap();
      if (!this._isSubscriptionHandlerCurrent(disabledCount)) return;
      if (
        this._shouldRebuildOpenSocketSubscriptionsOnResume({
          ...params,
          requiredSubSpecsMap: requiredSubInfo?.requiredSubSpecsMap,
        })
      ) {
        const reason = params?.reason ?? 'resumeSubscriptions';
        console.log(`resumeSubscriptions__rebuild_open_socket__${reason}`);
        this._subscriptionLifecycleVersion += 1;
        this._updateSubscriptionsDebounced.cancel();
        this._clearPostOpenDataCheck();
        this._clearCriticalSubscriptionHealthCheck();
        this._hasInitialSubscription = false;
        await this._cleanupAllSubscriptions();
        await timerUtils.wait(50);
        if (!this._isSubscriptionHandlerCurrent(disabledCount)) return;
      }
      // Keep socket recovery outside this single-flight to avoid re-entering it.
      this._hasInitialSubscription = true;
      await this._enqueueSubscriptionReconcile();
    })().finally(() => {
      this._resumeRecoveryPromise = null;
    });

    await this._resumeRecoveryPromise;
  }

  private _isSocketDisconnected(
    client: Pick<IHyperliquidWsClient, 'transport'> | null = this._client,
  ): boolean {
    const socket = client?.transport?.socket;
    const readyState = socket?.readyState;
    // rews v4 reports CONNECTING during retry backoff as well as connection setup.
    return (
      readyState === WebSocket.CLOSED ||
      readyState === WebSocket.CLOSING ||
      (readyState === WebSocket.CONNECTING && (socket?.retryCount ?? 0) > 0)
    );
  }

  private async _reconnectDisconnectedSocket(): Promise<boolean> {
    if (!this._isSocketDisconnected()) {
      return false;
    }
    console.log('updateSubscriptions__force_reconnect_closed_socket');
    await this._reconnectTransportOnce();
    return true;
  }

  private _refreshAllPerpsDataPromise: Promise<boolean> | null = null;

  private _assetContextsReceivedAt?: number;

  // Last allDexsAssetCtxs snapshot sent to the UI; later pushes go out as
  // field patches against it.
  private _allDexsAssetCtxsSync: IPerpsAllDexsAssetCtxsSyncState | null = null;

  private _emitAllDexsAssetCtxs(
    data: IWsAllDexsAssetCtxs,
    receivedAt: number | undefined,
  ): void {
    this._assetContextsReceivedAt = receivedAt;
    const prev = this._allDexsAssetCtxsSync;
    const patch = prev
      ? buildPerpsAllDexsAssetCtxsPatch(prev.snapshot, data)
      : undefined;
    if (prev && patch && !patch.length) {
      this._allDexsAssetCtxsSync = { seq: prev.seq, snapshot: data };
      return;
    }
    const seq = (prev?.seq ?? 0) + 1;
    this._allDexsAssetCtxsSync = { seq, snapshot: data };
    const update: IPerpsAllDexsAssetCtxsUpdate =
      prev && patch
        ? { kind: 'patch', seq, baseSeq: prev.seq, patch }
        : { kind: 'full', seq, snapshot: data };
    this._emitHyperliquidDataUpdate(
      ESubscriptionType.ALL_DEXS_ASSET_CTXS,
      update,
      { receivedAt },
    );
  }

  // A UI that mounted late or saw a seq gap asks for the whole snapshot.
  @backgroundMethod()
  async requestAllDexsAssetCtxsSnapshot(): Promise<void> {
    const sync = this._allDexsAssetCtxsSync;
    if (!sync) {
      return;
    }
    const update: IPerpsAllDexsAssetCtxsUpdate = {
      kind: 'full',
      seq: sync.seq,
      snapshot: sync.snapshot,
    };
    this._emitHyperliquidDataUpdate(
      ESubscriptionType.ALL_DEXS_ASSET_CTXS,
      update,
    );
  }

  @backgroundMethod()
  async refreshAllPerpsData(): Promise<boolean> {
    if (!this._refreshAllPerpsDataPromise) {
      this._refreshAllPerpsDataPromise = this._refreshAllPerpsData().finally(
        () => {
          this._refreshAllPerpsDataPromise = null;
        },
      );
    }
    return this._refreshAllPerpsDataPromise;
  }

  private async _refreshAllPerpsData(): Promise<boolean> {
    // Public trades can be shared with the ticker; keep those subscriptions intact.
    const publicConnections = new Set(
      [...this._publicTradesSubscriptions.values()].map(
        (entry) => entry.connection,
      ),
    );
    for (const connection of publicConnections) {
      if (this._isSocketDisconnected(connection)) {
        connection.transport.socket.reconnect();
      }
    }
    const client = await this.getWebSocketClient();
    const isSocketOpen =
      client?.transport?.socket?.readyState === WebSocket.OPEN;
    const requiredSubInfo = isSocketOpen
      ? await this.buildRequiredSubscriptionsMap()
      : undefined;
    const isDataFlowing = this._hasHealthyOpenSocketDataFlow(
      requiredSubInfo?.requiredSubSpecsMap,
    );

    void this.backgroundApi.serviceHyperliquid.updatePerpsConfigByServerSilently(
      {
        ignoreCache: true,
      },
    );
    if (isSocketOpen && isDataFlowing) {
      // Live quotes can coexist with a rejected account subscription.
      if (this._hasMissingNativeAccountSnapshot(requiredSubInfo)) {
        await this._enqueueSubscriptionReconcile();
      }
      await timerUtils.wait(3000);
      return false;
    }

    if (!isSocketOpen) {
      // socket is closed or not available, full reconnect needed
      await this.disconnect();
      await this.getWebSocketClient();
    } else {
      // socket is open but no recent data (possible half-open), rebuild subscriptions
      await this._cleanupAllSubscriptions();
      await timerUtils.wait(50);
      await this.updateSubscriptions();
    }

    this.backgroundApi.serviceHyperliquid._getUserFillsByTimeMemo.clear();
    await perpsTradesHistoryRefreshHookAtom.set({
      refreshHook: Date.now(),
    });
    await perpsCandlesWebviewReloadHookAtom.set({
      reloadHook: Date.now(),
    });
    this.lastRefreshAllPerpsDataAt = Date.now();
    await timerUtils.wait(3000);
    return true;
  }

  @backgroundMethod()
  async getSubscriptionStatus(): Promise<{
    currentUser: string | null;
    currentSymbol: string;
    isConnected: boolean;
    activeSubscriptions: Array<{
      key: string;
      type: ESubscriptionType;
      createdAt: number;
      lastActivity: number;
      isActive: boolean;
    }>;
  }> {
    return {
      currentUser: this._currentState.currentUser,
      currentSymbol: this._currentState.currentSymbol,
      isConnected: this._currentState.isConnected,
      activeSubscriptions: Array.from(this._activeSubscriptions.values() || [])
        .filter(Boolean)
        .map((sub) => ({
          key: sub.key,
          type: sub.type,
          createdAt: sub.createdAt,
          lastActivity: sub.lastActivity,
          isActive: sub.isActive,
        })),
    };
  }

  @backgroundMethod()
  async acknowledgePositionSnapshot(confirmation: string): Promise<void> {
    const stream = this._positionStream;
    if (stream?.pendingConfirmation === confirmation) {
      stream.pendingConfirmation = undefined;
    }
  }

  private _setPositionSession(session: IPerpsPositionSession) {
    const previous = this._requestedPositionSession;
    if (
      this._retiredPositionRuntimes.has(session.runtimeId) ||
      (previous?.runtimeId === session.runtimeId &&
        previous.revision >= session.revision)
    )
      return false;
    if (previous && previous.runtimeId !== session.runtimeId)
      this._retiredPositionRuntimes.add(previous.runtimeId);
    this._requestedPositionSession = session;
    return true;
  }

  @backgroundMethod()
  async requestPositionSnapshot(session: IPerpsPositionSession): Promise<void> {
    if (!this._setPositionSession(session)) return;
    await this._reconcilePositionSession(
      this.subscriptionsHandlerDisabledCount,
    );
  }

  private async _reconcilePositionSession(
    disabledCount: number,
  ): Promise<void> {
    // A paused route or disconnected socket will reconcile on its normal path.
    if (
      this._isSubscriptionHandlerCurrent(disabledCount) &&
      this._client?.transport.socket.readyState === WebSocket.OPEN &&
      Object.values(this.pendingSubSpecsMap).some((spec) =>
        this._needsNewPositionStream(spec),
      )
    ) {
      await this._enqueueSubscriptionReconcile();
    }
  }

  // The closing socket stays visible to connect and update until disposal
  // finishes. All recovery paths must join the same replacement.
  private async _reconnectTransportOnce(): Promise<void> {
    if (!this._reconnectTransportPromise) {
      this._reconnectTransportPromise = this._forceReconnectTransport().finally(
        () => {
          this._reconnectTransportPromise = null;
        },
      );
    }
    await this._reconnectTransportPromise;
  }

  @backgroundMethod()
  async resumeSubscriptions(params?: {
    forceRebuild?: boolean;
    forceReconnect?: boolean;
    positionSession?: IPerpsPositionSession;
  }): Promise<void> {
    if (params?.positionSession)
      this._setPositionSession(params.positionSession);
    await this.enableSubscriptionsHandler();
    this._postOpenDataCheckRetries = 0;
    console.log('updateSubscriptions__by__resumeSubscriptions');

    if (params?.forceReconnect) {
      console.log('resumeSubscriptions__force_reconnect_transport__requested');
      await this._reconnectTransportOnce();
      return;
    }

    const client = await this.getWebSocketClient();
    const readyState = client?.transport?.socket?.readyState;
    const action = getSubscriptionResumeAction({
      isOpen: readyState === WebSocket.OPEN,
      isClosedOrClosing: this._isSocketDisconnected(client),
      isStreamStale: this._isResumeStreamStale(),
    });
    if (action === 'reconnect') {
      console.log('resumeSubscriptions__force_reconnect_transport');
      await this._reconnectTransportOnce();
      return;
    }
    if (action === 'waitForOpen') {
      return;
    }

    // OK-53014: re-install atom watcher since pauseSubscriptions() tore
    // it down. The socket is already OPEN, so socketOpenHandler will not
    // fire again to reinstall it for us.
    this._watchSubscriptionAtoms();
    await this._reconcileOpenSocketSubscriptionsOnResume({
      forceRebuild: params?.forceRebuild,
      reason: params?.forceRebuild
        ? 'force_rebuild'
        : 'native_resume_stale_data',
    });
  }

  @backgroundMethod()
  async pauseSubscriptions(): Promise<void> {
    this._subscriptionLifecycleVersion += 1;
    this._updateSubscriptionsDebounced.cancel();
    this._unwatchSubscriptionAtoms();
    await this.disableSubscriptionsHandler();
    this._clearPostOpenDataCheck();
    this._clearCriticalSubscriptionHealthCheck();
    this._stopPingLoop();
    await this._cleanupAllSubscriptions();
    // No reloadHook change — iframe WS self-heals on resume
  }

  hasNewUserFills = false;

  subscriptionsHandlerDisabled = false;

  subscriptionsHandlerDisabledCount = 0;

  private _needsResumeSnapshots = false;

  @backgroundMethod()
  async disableSubscriptionsHandler(options?: {
    nativeBackground?: boolean;
  }): Promise<void> {
    this.subscriptionsHandlerDisabled = true;
    this.subscriptionsHandlerDisabledCount += 1;
    this._needsResumeSnapshots = true;
    this._emitHyperliquidDataUpdate(ESubscriptionType.BBO, null);

    const stream = this._positionStream;
    const client = this._client;
    if (
      !options?.nativeBackground ||
      (!platformEnv.isNative && !platformEnv.isNativeBackgroundThread) ||
      !stream ||
      !client
    )
      return;
    const active = this._activeSubscriptions.get(stream.key);
    if (!active || active.needsRenewal) return;

    // Return to the native bridge immediately. A same-key renewal waits for
    // the unsubscribe ACK in this queue.
    const disabledCount = this.subscriptionsHandlerDisabledCount;
    void this._subscriptionMutationQueue.enqueue(stream.key, async () => {
      if (
        !this.subscriptionsHandlerDisabled ||
        this.subscriptionsHandlerDisabledCount !== disabledCount ||
        this._positionStream !== stream ||
        this._client !== client ||
        client.transport.socket.readyState !== WebSocket.OPEN ||
        this._shouldRebuildOpenSocketSubscriptionsOnResume({
          requiredSubSpecsMap: this.pendingSubSpecsMap,
        })
      )
        return;
      active.needsRenewal = true;
      await this._destroySubscriptionLocked(active.spec, client);
    });
  }

  @backgroundMethod()
  async enableSubscriptionsHandler(options?: {
    ifDisabledCountAtMost?: number;
  }): Promise<void> {
    // Callers holding a liveness proof pass the disable count they observed
    // when it was captured; a disable landing after that (blur, lock) bumps
    // the count and wins over the now-stale proof. The count is monotonic in
    // this runtime, so no cross-runtime clock comparison is involved.
    if (
      options?.ifDisabledCountAtMost !== undefined &&
      this.subscriptionsHandlerDisabledCount > options.ifDisabledCountAtMost
    ) {
      return;
    }
    this.subscriptionsHandlerDisabled = false;
    if (this.hasNewUserFills) {
      this.hasNewUserFills = false;
      void perpsTradesHistoryRefreshHookAtom.set({
        refreshHook: Date.now(),
      });
    }
  }

  private _canReconcileCoinSwitch(
    coin: string,
    required: Record<string, ISubscriptionSpec<ESubscriptionType>>,
  ): boolean {
    const mids = this._activeSubscriptions.get(ALL_MIDS_SUBSCRIPTION_KEY);
    if (
      this._needsResumeSnapshots ||
      this._resumeRecoveryPromise ||
      this._client?.transport.socket.readyState !== WebSocket.OPEN ||
      this._socketOpenedAt === null ||
      this._lastMessageAt === null ||
      this._lastMessageAt < this._socketOpenedAt ||
      !mids ||
      Date.now() - mids.lastActivity > ALL_MIDS_SWITCH_STALE_MS
    ) {
      return false;
    }

    const target = Object.values(required).find(isOrderBookSpec);
    if (
      !target ||
      getOrderBookSubscriptionCoin(target) !== coin ||
      this._activeSubscriptions.has(target.key)
    ) {
      return false;
    }

    // A different coin can still be on the fallback feed. The new book only
    // joins the active set after its subscribe acknowledgement.
    const switching =
      (this._reconcileInFlight && this._isSubscriptionSpecPending(target)) ||
      Array.from(this._activeSubscriptions.values()).some(
        ({ spec }) =>
          isOrderBookSpec(spec) && getOrderBookSubscriptionCoin(spec) !== coin,
      );
    if (!switching) return false;

    const otherStreams = { ...required };
    delete otherStreams[target.key];
    return this._hasHealthyOpenSocketDataFlow(
      otherStreams,
      this._getAssetContextsIdleDelayMs() > 0,
    );
  }

  @backgroundMethod()
  async recoverSubscriptionsAfterLivenessProof(params: {
    disabledCount: number;
    switchingToCoin?: string;
  }): Promise<boolean> {
    if (this.subscriptionsHandlerDisabledCount > params.disabledCount) {
      return false;
    }
    const switchingToCoin =
      !this.subscriptionsHandlerDisabled &&
      (platformEnv.isNative || platformEnv.isNativeBackgroundThread)
        ? params.switchingToCoin
        : undefined;
    await this.enableSubscriptionsHandler({
      ifDisabledCountAtMost: params.disabledCount,
    });
    if (
      this.subscriptionsHandlerDisabled ||
      this.subscriptionsHandlerDisabledCount > params.disabledCount
    ) {
      return false;
    }
    // AutoPause in the UI runtime still reads a stale blur; announce so it
    // drops the pending pause timer that would tear this recovery down.
    appEventBus.emit(EAppEventBusNames.PerpsSubscriptionsRecovered, undefined);
    // A prior pauseSubscriptions() may have unwatched the atoms; reinstall
    // before the reconcile (OK-53014 ordering).
    this._watchSubscriptionAtoms();
    if (switchingToCoin) {
      const plan = await this.buildRequiredSubscriptionsMap();
      if (this.subscriptionsHandlerDisabledCount > params.disabledCount)
        return false;
      if (
        plan &&
        this._canReconcileCoinSwitch(switchingToCoin, plan.requiredSubSpecsMap)
      ) {
        // Keep a real resume or forced rebuild free to run while the book is pending.
        await this._enqueueSubscriptionReconcile();
        return true;
      }
    }
    await this._reconcileOpenSocketSubscriptionsOnResume();
    return true;
  }

  @backgroundMethod()
  async enableLedgerUpdatesSubscription(): Promise<void> {
    this._currentState.enableLedgerUpdates = true;
    await this.updateSubscriptions();
  }

  @backgroundMethod()
  async setRouteSubscriptionState(params: {
    enableLedgerUpdates: boolean;
    orderBookEnabled?: boolean;
    routeStateVersion?: number;
    spotAssetCtxsEnabled: boolean;
    spotEnabled: boolean;
  }): Promise<boolean> {
    // UI effects can overlap across the native bridge; ignore older route
    // flag writes so they cannot silently undo a newer subscription plan.
    if (
      params.routeStateVersion !== undefined &&
      params.routeStateVersion < this._routeSubscriptionStateVersion
    ) {
      return false;
    }
    if (params.routeStateVersion !== undefined) {
      this._routeSubscriptionStateVersion = params.routeStateVersion;
    }
    // enableLedgerUpdates is a one-way toggle (set true by enableLedgerUpdatesSubscription
    // when user visits Account tab). Never reset to false — planTradeSubscriptions cannot
    // reliably compute this since infoPanelTab is not synced to real tab state.
    this._currentState.enableLedgerUpdates =
      params.enableLedgerUpdates || this._currentState.enableLedgerUpdates;
    // Extension windows share this service. One hidden book cannot opt out for all of them.
    this._routeOrderBookEnabled =
      platformEnv.isExtension || (params.orderBookEnabled ?? true);
    this._currentState.spotAssetCtxsEnabled = params.spotAssetCtxsEnabled;
    this._currentState.spotEnabled = params.spotEnabled;
    return true;
  }

  @backgroundMethod()
  async forceReloadCandlesWebview(): Promise<void> {
    await perpsCandlesWebviewReloadHookAtom.set({
      reloadHook: Date.now(),
    });
  }

  @backgroundMethod()
  async getSubscriptionsHandlerDisabledCount(): Promise<number> {
    return this.subscriptionsHandlerDisabledCount;
  }

  @backgroundMethod()
  async connect(): Promise<void> {
    const client = await this.getWebSocketClient();
    if (await this._reconnectDisconnectedSocket()) {
      return;
    }
    const readyState = client.transport?.socket?.readyState;
    if (readyState === WebSocket.OPEN) {
      this._currentState.isConnected = true;
      this._watchSubscriptionAtoms();
      // connect() is an idempotent socket entrypoint; resume-specific rebuilds
      // would penalize normal token switches that only need a target diff.
      if (this._activeSubscriptions.size === 0) {
        await this.updateSubscriptions();
      }
    }
  }

  @backgroundMethod()
  async disconnect(): Promise<void> {
    await invalidatePerpsLiquidationRiskInputs();
    this.backgroundApi.serviceHyperliquidCache.flushPendingL2BookSnapshotCache();
    this._subscriptionLifecycleVersion += 1;
    this._resetFastL2Book();
    this._resetFastL2Recovery();
    this._updateSubscriptionsDebounced.cancel();
    this._unwatchSubscriptionAtoms();
    await this._cleanupAllSubscriptions();
    this._clearNetworkTimeout();
    this._clearPostOpenDataCheck();
    this._clearCriticalSubscriptionHealthCheck();
    this._stopPingLoop();
    await this._closeClient();
    // Deliberate teardown leaves no transport to judge. Closing a CONNECTING
    // socket dispatches a synchronous close, so clear after the client is gone.
    this._clearOfflineGrace();
    this._currentState.isConnected = false;
    // Reset so the first post-reconnect updateSubscriptions() skips debounce
    // for fast recovery (critical for iOS foreground resume).
    this._hasInitialSubscription = false;
    this._emitConnectionStatus();
  }

  @backgroundMethod()
  async reconnect(): Promise<void> {
    await this.disconnect();
    await timerUtils.wait(1000);
    await this.connect();
  }

  @backgroundMethod()
  async cleanup(): Promise<void> {
    this.backgroundApi.serviceHyperliquidCache.flushPendingL2BookSnapshotCache();
    this._subscriptionLifecycleVersion += 1;
    this._resetFastL2Book();
    this._resetFastL2Recovery();
    this._updateSubscriptionsDebounced.cancel();
    this._unwatchSubscriptionAtoms();
    this._stopPingLoop();
    this._clearPostOpenDataCheck();
    this._clearCriticalSubscriptionHealthCheck();
    await this._cleanupAllSubscriptions();
  }

  // Skip per-subscription unsubscribe to avoid async race where stale
  // _destroySubscription completion deletes newly created tracking entries
  private async _forceReconnectTransport(): Promise<void> {
    await invalidatePerpsLiquidationRiskInputs();
    this.backgroundApi.serviceHyperliquidCache.flushPendingL2BookSnapshotCache();
    this._subscriptionLifecycleVersion += 1;
    this._resetFastL2Book();
    this._updateSubscriptionsDebounced.cancel();
    this._unwatchSubscriptionAtoms();
    this._clearPostOpenDataCheck();
    this._clearCriticalSubscriptionHealthCheck();
    this._clearNetworkTimeout();
    this._stopPingLoop();
    this._forgetTransportSubscriptions();
    await this._closeClient();
    this._client = null;
    this._clientInitPromise = null;
    this._currentState.isConnected = false;
    this._hasInitialSubscription = false;
    this._markNetworkStatusPending();
    // The inactivity judge was just cleared, so bound the rebuild instead: the
    // new transport has one grace window to open before the UI hears offline.
    this._armOfflineGrace();
    this._emitConnectionStatus();
    await this.getWebSocketClient();
  }

  private async _recoverNotOpenSocketBeforeSubscriptionUpdate(params: {
    client: IHyperliquidWsClient;
    reason: string;
  }): Promise<void> {
    if (this._subscriptionUpdateRecoveryPromise) {
      await this._subscriptionUpdateRecoveryPromise;
      return;
    }

    this._subscriptionUpdateRecoveryPromise = (async () => {
      if (params.client !== this._client) {
        return;
      }
      if (this._isSocketDisconnected(params.client)) {
        await this._reconnectTransportOnce();
        return;
      }

      const isOpen = await this._waitForOpenSocket({
        client: params.client,
        timeoutMs:
          ServiceHyperliquidSubscription.SUBSCRIPTION_UPDATE_OPEN_WAIT_MS,
      });
      if (isOpen) {
        this._watchSubscriptionAtoms();
        await this._reconcileOpenSocketSubscriptionsOnResume({
          reason: params.reason,
        });
        await this._markNetworkStatusSocketOpen();
        this._currentState.isConnected = true;
        this._startPingLoop();
        return;
      }

      if (
        params.client === this._client &&
        (this._isSocketDisconnected(params.client) ||
          platformEnv.isNative ||
          platformEnv.isNativeBackgroundThread)
      ) {
        // Native main/BG restart can leave the first sync request racing a
        // stuck CONNECTING transport; recreating it lets socketOpenHandler own
        // the eventual subscription rebuild.
        console.log(
          `updateSubscriptions__force_reconnect_not_open__${params.reason}`,
        );
        await this._reconnectTransportOnce();
      }
    })().finally(() => {
      this._subscriptionUpdateRecoveryPromise = null;
    });

    await this._subscriptionUpdateRecoveryPromise;
  }

  private async _waitForOpenSocket(params: {
    client: IHyperliquidWsClient;
    timeoutMs: number;
  }): Promise<boolean> {
    const startedAt = Date.now();
    while (Date.now() - startedAt < params.timeoutMs) {
      if (params.client !== this._client) {
        return false;
      }
      const readyState = params.client.transport?.socket?.readyState;
      if (readyState === WebSocket.OPEN) {
        return true;
      }
      if (this._isSocketDisconnected(params.client)) {
        return false;
      }
      await timerUtils.wait(100);
    }
    return (
      params.client === this._client &&
      params.client.transport?.socket?.readyState === WebSocket.OPEN
    );
  }

  private _startPostOpenDataCheck(): void {
    this._clearPostOpenDataCheck();
    if (
      this._postOpenDataCheckRetries >=
      ServiceHyperliquidSubscription.POST_OPEN_DATA_CHECK_MAX_RETRIES
    ) {
      // Stop retrying — rely on transport's built-in backoff
      return;
    }
    const messageAtBefore = this._lastMessageAt;
    this._postOpenDataCheckTimer = setTimeout(async () => {
      this._postOpenDataCheckTimer = null;
      if (
        this._lastMessageAt === messageAtBefore &&
        !this.subscriptionsHandlerDisabled
      ) {
        this._postOpenDataCheckRetries += 1;
        console.log(
          `post_open_data_check__force_reconnect (${this._postOpenDataCheckRetries}/${ServiceHyperliquidSubscription.POST_OPEN_DATA_CHECK_MAX_RETRIES})`,
        );
        await this._reconnectTransportOnce();
      } else {
        this._postOpenDataCheckRetries = 0;
      }
    }, 5000);
  }

  private _clearPostOpenDataCheck(): void {
    if (this._postOpenDataCheckTimer) {
      clearTimeout(this._postOpenDataCheckTimer);
      this._postOpenDataCheckTimer = null;
    }
  }

  @backgroundMethod()
  async cancelSubscriptionByType(
    type: ESubscriptionType,
  ): Promise<{ cancelled: boolean }> {
    const specs = Array.from(this._activeSubscriptions.values()).filter(
      (sub) => sub.type === type,
    );

    if (specs.length === 0) {
      return { cancelled: false };
    }

    for (const sub of specs) {
      await this._destroySubscription(sub.spec);
    }

    return { cancelled: true };
  }

  private _applyStateUpdates(
    state: ISubscriptionState,
    params: ISubscriptionUpdateParams,
  ): void {
    if (params.currentUser !== undefined) {
      if (
        state.currentUser?.toLowerCase() !== params.currentUser?.toLowerCase()
      ) {
        this._resetFundedActivationRefreshState();
      }
      state.currentUser = params.currentUser;
    }
    if (params.currentSymbol !== undefined) {
      state.currentSymbol = params.currentSymbol;
    }
    if ('currentSpotSymbol' in params) {
      state.currentSpotSymbol = params.currentSpotSymbol;
    }
    if (params.tradingMode !== undefined) {
      state.tradingMode = params.tradingMode;
    }
    if (params.isConnected !== undefined) {
      state.isConnected = params.isConnected;
    }
    if ('l2BookOptions' in params) {
      state.l2BookOptions = params.l2BookOptions;
    }
    if ('orderBookTransport' in params) {
      state.orderBookTransport = params.orderBookTransport;
    }
  }

  // export interface ISubscriptionSpec<T extends ESubscriptionType> {
  //   readonly type: T;
  //   readonly key: string;
  //   readonly params: IPerpsSubscriptionParams[T];

  socketErrorHandler: (event: WebSocketEventMap['error']) => void = (
    event,
    ..._args
  ) => {
    const socket = event.target as WebSocket | undefined;
    const readyState = socket?.readyState;
    this._lastReadyState = readyState;
    void perpsWebSocketReadyStateAtom.set({ readyState });
    // WS error event — readyState tracked via perpsWebSocketReadyStateAtom
  };

  socketCloseHandler: (event: WebSocketEventMap['close']) => void = (
    event,
    ..._args
  ) => {
    const socket = event.target as WebSocket | undefined;
    const readyState = socket?.readyState;
    this._lastReadyState = readyState;
    void perpsWebSocketReadyStateAtom.set({ readyState });
    this._emitHyperliquidDataUpdate(ESubscriptionType.BBO, null);
    // WS close event — readyState tracked via perpsWebSocketReadyStateAtom
    void invalidatePerpsLiquidationRiskInputs();
    this._forgetTransportSubscriptions();
    this._invalidateFastL2RecoveryTask();
    this._resetFastL2Book();
    this._clearPostOpenDataCheck();
    this._stopPingLoop();
    // OK-53014: WS closed — drop any pending atom-change reconcile.  A new
    // watcher will be installed by socketOpenHandler on the next successful
    // open to catch late-arriving atom writes.
    this._unwatchSubscriptionAtoms();
    // Leave the published status alone: a drop that reconnects within the grace
    // window must not reach the UI at all. The transport re-dispatches close for
    // every failed retry, and only the first one may start the countdown.
    this._armOfflineGrace();
  };

  socketOpenHandler: (event: WebSocketEventMap['open']) => void = async (
    event,
    ..._args
  ) => {
    // OneKey: defensive try/catch around the entire async handler body.
    // This handler is registered as a WebSocket "open" event listener but its
    // body is async. Any rejection here would become an unhandled promise
    // rejection. While RN routes those to reportError (soft) rather than
    // reportFatalError (fatal), some downstream paths can re-throw on the
    // event loop and turn into a RuntimeScheduler task error → SIGABRT.
    // Catch-all here keeps the WS lifecycle robust regardless of which atom
    // write or update fails.
    try {
      markPerpsColdStartPerfOnce('service_ws_open_first');
      // Before the first await: the socket is back, so the pending offline
      // verdict must not land while the resubscribe below is still running.
      this._clearOfflineGrace();
      const socket = event.target as WebSocket | undefined;
      const readyState = socket?.readyState;
      this._lastReadyState = readyState;
      const { currentUser } = this._currentState;
      // Short or muted reconnects can also miss account fills, even when
      // they do not publish a network recovery event.
      if (
        currentUser &&
        this._lastMessageAt !== null &&
        this._client?.transport?.socket?.readyState === WebSocket.OPEN
      ) {
        this.backgroundApi.serviceHyperliquid.markTradesHistoryStale(
          currentUser,
        );
      }
      // Grace for the stale-stream resume check: a just-opened socket has no
      // messages yet but must not be judged dead.
      this._socketOpenedAt = Date.now();
      // An open socket is proof of life, and it owes its first frame within the
      // same window; the timer also covers sockets that open but stay silent.
      this._armNetworkTimeout(this._socketOpenedAt);
      // OK-53208: SDK transport wrapper reports readyState=undefined in the
      // open event, which keeps perpsWebSocketConnectedAtom false forever.
      await perpsWebSocketReadyStateAtom.set({
        readyState: readyState ?? WebSocket.OPEN,
      });
      // A new transport retries Fast L2 even if the previous connection had
      // temporarily degraded this target to l2Book.
      this._fastL2FallbackTargetKey = null;
      const prevNetworkStatus = await perpsNetworkStatusAtom.get();
      const wasConnected = prevNetworkStatus?.connected;
      const openClient = this._client;

      const currentClient = this._client;
      if (
        this.subscriptionsHandlerDisabled &&
        currentClient?.transport?.socket?.readyState === WebSocket.OPEN
      ) {
        // Muted (blur/lock/pause) skips the resubscribe below, but an open socket
        // still disproves an offline verdict left over from before the mute.
        await perpsNetworkStatusAtom.set(
          (prev): IPerpsNetworkStatus =>
            prev.connected === false ? { ...prev, connected: undefined } : prev,
        );
      }
      if (
        !currentClient ||
        currentClient !== openClient ||
        currentClient.transport?.socket?.readyState !== WebSocket.OPEN ||
        this.subscriptionsHandlerDisabled
      ) {
        return;
      }

      // OK-53014: Install atom watcher BEFORE initial updateSubscriptions so
      // that any atom change arriving in the gap between these two calls is
      // captured and re-triggers a reconcile.
      this._watchSubscriptionAtoms();

      // Network status may still be connected when the native socket reopens.
      await this.updateSubscriptions();

      // Mark connected after handling potential resubscribe.
      await this._markNetworkStatusSocketOpen();
      this._currentState.isConnected = true;
      this._startPingLoop();

      // Skip initial connect — only notify iframe on reconnection
      if (wasConnected === false && this._lastMessageAt !== null) {
        appEventBus.emit(EAppEventBusNames.PerpsWebSocketRecovered, undefined);
      }
    } catch (error) {
      defaultLogger.perp.hyperliquid.subscriptionSocketOpenError({ error });
    }
  };

  private _lastReadyState: number | undefined;

  socketMessageHandler: (event: WebSocketEventMap['message']) => void = (
    event,
    ..._args
  ) => {
    const socket = event.target as WebSocket | undefined;
    const readyState = socket?.readyState;
    // Only write readyState atom when it actually changes to avoid
    // triggering downstream re-renders on every WS message
    if (readyState !== this._lastReadyState) {
      this._lastReadyState = readyState;
      void perpsWebSocketReadyStateAtom.set({ readyState });
    }
  };

  @backgroundMethod()
  async subscribePublicDepthBook({
    coin,
    nSigFigs = null,
    mantissa = null,
  }: IPublicDepthBookRequest): Promise<IPublicDepthBookSnapshot | undefined> {
    if (!coin) return undefined;

    const options = { nSigFigs, mantissa };
    const params = { coin, ...options };
    const key = generateSubscriptionKey(ESubscriptionType.L2_BOOK, params);
    const current = this._publicDepthBooks.get(key);
    if (current) {
      current.refs += 1;
      return current.latest;
    }

    const entry: IPublicDepthBookSubscription = {
      refs: 1,
      retries: 0,
      fastFailures: 0,
    };
    this._publicDepthBooks.set(key, entry);
    const start = () => {
      const fast = entry.fastFailures < 2;
      let fastBook = new FastL2Book(coin, options);
      // L2 replies carry only the coin. Isolate different precisions so a
      // coarse snapshot can never be mistaken for a trading-book snapshot.
      const transport = new WebSocketTransport({
        url: 'wss://api.hyperliquid.xyz/ws',
        timeout: 5000,
        reconnect: {
          maxRetries: 999,
          connectionTimeout: 5000,
          reconnectionDelay: (attempt: number) =>
            Math.min(2 ** attempt * 150, 8000),
        },
        resubscribe: true,
      });
      entry.transport = transport;
      const isCurrent = () =>
        this._publicDepthBooks.get(key) === entry &&
        entry.transport === transport;
      const clearSnapshotTimer = () => {
        clearTimeout(entry.snapshotTimer);
        entry.snapshotTimer = undefined;
      };
      const handleFailure = () => {
        if (!isCurrent()) return;
        clearSnapshotTimer();
        entry.latest = undefined;
        entry.transport = undefined;
        transport.close();
        if (fast) entry.fastFailures += 1;
        appEventBus.emit(EAppEventBusNames.HyperliquidPublicDepthBook, {
          coin,
          options,
          status: 'error',
        });
        entry.retryTimer = setTimeout(
          start,
          Math.min(1000 * 2 ** entry.retries, 30_000),
        );
        entry.retries += 1;
      };
      const freshnessWindow = PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS + 1;
      const armSnapshotTimer = (delayMs: number) => {
        entry.snapshotTimer = setTimeout(() => {
          if (!isCurrent()) return;
          const latest = entry.latest;
          const remaining = latest
            ? freshnessWindow - Math.max(0, Date.now() - latest.receivedAt)
            : 0;
          // One timer follows the latest valid frame without reallocating on each update.
          if (remaining > 0) armSnapshotTimer(remaining);
          else handleFailure();
        }, delayMs);
      };
      transport.socket.addEventListener('close', () => {
        if (!isCurrent()) return;
        clearSnapshotTimer();
        fastBook = new FastL2Book(coin, options);
        entry.latest = undefined;
        appEventBus.emit(EAppEventBusNames.HyperliquidPublicDepthBook, {
          coin,
          options,
          status: 'disconnected',
        });
      });

      const publishBook = (book: IBook) => {
        if (!isCurrent() || book.coin !== coin) return;
        entry.retries = 0;
        entry.latest = {
          book: { ...book, nSigFigs, mantissa },
          receivedAt: Date.now(),
        };
        if (entry.snapshotTimer === undefined)
          armSnapshotTimer(freshnessWindow);
        appEventBus.emit(EAppEventBusNames.HyperliquidPublicDepthBook, {
          coin,
          options,
          status: 'ready',
          ...entry.latest,
        });
      };

      const expectSnapshot = () => {
        if (!isCurrent() || entry.latest) return;
        clearSnapshotTimer();
        armSnapshotTimer(
          fast
            ? ServiceHyperliquidSubscription.FAST_L2_SNAPSHOT_TIMEOUT_MS
            : PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS,
        );
      };
      transport.socket.addEventListener('open', expectSnapshot);
      if (fast) {
        const type = ESubscriptionType.L2;
        void transport
          .subscribe<IFastL2Frame>(
            type,
            { type, ...buildFastL2Params(coin, params) },
            ({ detail }) => {
              if (!isCurrent()) return;
              try {
                const book = fastBook.apply(detail);
                if (shouldResetFastL2RecoveryAfterFrame(detail, book)) {
                  entry.fastFailures = 0;
                }
                if (book) publishBook(book);
              } catch (error) {
                if (!isStaleFastL2TargetError(error)) handleFailure();
              }
            },
            { onError: handleFailure },
          )
          .then(expectSnapshot)
          .catch(handleFailure);
      } else {
        const client = new SubscriptionClient({ transport });
        void client
          .l2Book(
            params,
            (snapshot) => {
              if (!isCurrent()) return;
              try {
                const book = fastBook.apply({ s: snapshot });
                if (book) publishBook(book);
              } catch (error) {
                if (!isStaleFastL2TargetError(error)) handleFailure();
              }
            },
            { onError: handleFailure },
          )
          .then(expectSnapshot)
          .catch(handleFailure);
      }
    };
    start();
    return undefined;
  }

  @backgroundMethod()
  async unsubscribePublicDepthBook({
    coin,
    nSigFigs = null,
    mantissa = null,
  }: IPublicDepthBookRequest): Promise<void> {
    const key = generateSubscriptionKey(ESubscriptionType.L2_BOOK, {
      coin,
      nSigFigs,
      mantissa,
    });
    const entry = this._publicDepthBooks.get(key);
    if (!entry) return;
    entry.refs -= 1;
    if (entry.refs > 0) return;
    this._publicDepthBooks.delete(key);
    clearTimeout(entry.retryTimer);
    clearTimeout(entry.snapshotTimer);
    entry.transport?.close();
  }

  private _getPublicTradesConnection(): IPublicTradesConnection {
    if (this._publicTradesConnection) {
      return this._publicTradesConnection;
    }

    const transport = new WebSocketTransport({
      url: 'wss://api.hyperliquid.xyz/ws',
      reconnect: {
        maxRetries: 999,
        connectionTimeout: 5000,
        reconnectionDelay: (attempt: number) =>
          Math.min(2 ** attempt * 150, 8000),
      },
      resubscribe: true,
    });
    transport.socket.addEventListener('close', () => {
      this._publicTradesSubscriptions.forEach((entry, coin) => {
        if (entry.connection.transport !== transport) return;
        this._flushClosedPublicTradesBatch(coin);
        entry.connected = false;
        appEventBus.emit(EAppEventBusNames.HyperliquidPublicTradesStatus, {
          status: 'disconnected',
          coin,
        });
      });
    });
    // A reconnect opens the socket before the SDK restores each market. Observe
    // its parsed subscribe ack so even a quiet market can confirm recovery.
    const { _hlEvents: events } = transport as unknown as {
      _hlEvents: IHyperliquidEventTarget;
    };
    events.addEventListener('subscriptionResponse', (event) => {
      const { method, subscription } = (
        event as CustomEvent<{
          method: string;
          subscription: { type: string; coin: string };
        }>
      ).detail;
      if (
        method !== 'subscribe' ||
        subscription.type !== ESubscriptionType.TRADES
      )
        return;
      const entry = this._publicTradesSubscriptions.get(subscription.coin);
      if (
        entry?.connection.transport === transport &&
        !entry.connected &&
        !entry.failure
      ) {
        entry.connected = true;
        appEventBus.emit(EAppEventBusNames.HyperliquidPublicTradesStatus, {
          status: 'connected',
          coin: subscription.coin,
        });
      }
    });
    this._publicTradesConnection = {
      transport,
      client: new SubscriptionClient({ transport }),
      subscriptionCount: 0,
    };
    return this._publicTradesConnection;
  }

  private _retirePublicTradesConnection(connection: IPublicTradesConnection) {
    if (this._publicTradesConnection === connection) {
      this._publicTradesConnection = null;
    }
  }

  private _releasePublicTradesConnection(
    connection: IPublicTradesConnection,
    failedCoin?: string,
  ) {
    const { transport } = connection;
    connection.subscriptionCount -= 1;
    if (connection.subscriptionCount === 0) {
      this._retirePublicTradesConnection(connection);
      try {
        transport.close();
      } catch (error) {
        console.error(
          '[ServiceHyperliquidSubscription] Failed to close public trades transport:',
          error,
        );
      }
    } else if (failedCoin && transport.socket.readyState === WebSocket.OPEN) {
      // A failed SDK handle may still own a server-side slot on this connection.
      transport.socket.send(
        JSON.stringify({
          method: 'unsubscribe',
          subscription: { type: ESubscriptionType.TRADES, coin: failedCoin },
        }),
      );
    }
  }

  private _queuePublicTradesUpdate(
    coin: string,
    entry: IPublicTradesSubscription,
    trades: IWsTrades,
  ): void {
    if (
      this._publicTradesSubscriptions.get(coin) !== entry ||
      trades.length === 0
    ) {
      return;
    }

    // A ticker may consume only one row before the tape joins the same feed.
    const sorted = [...trades, ...entry.recentTrades].toSorted(
      (a, b) => b.time - a.time || b.tid - a.tid,
    );
    const recentTrades: IWsTrades = [];
    for (const trade of sorted) {
      const last = recentTrades.at(-1);
      if (
        trade.coin === coin &&
        (last?.time !== trade.time || last.tid !== trade.tid)
      ) {
        recentTrades.push(trade);
        if (recentTrades.length === PERPS_RECENT_TRADES_LIMIT) break;
      }
    }
    entry.recentTrades = recentTrades;

    const currentBatch = this._publicTradesBatches.get(coin);
    const limit = Math.min(
      PERPS_RECENT_TRADES_LIMIT,
      Math.max(...entry.batchLimits),
    );
    const batchedTrades = orderBy(
      [...(currentBatch?.trades ?? []), ...trades],
      ['time', 'tid'],
      ['desc', 'desc'],
    ).slice(0, limit);
    // The Perps tape requests the full window and follows the exchange's frame
    // cadence. Include any pending Swap batch when it joins the same market.
    if (limit === PERPS_RECENT_TRADES_LIMIT) {
      this._clearPublicTradesBatch(coin);
      this._emitHyperliquidDataUpdate(ESubscriptionType.TRADES, batchedTrades);
      return;
    }
    if (currentBatch) {
      currentBatch.trades = batchedTrades;
      return;
    }

    const batch: IPublicTradesBatch = {
      trades: batchedTrades,
      timer: setTimeout(() => {
        if (
          this._publicTradesSubscriptions.get(coin) !== entry ||
          this._publicTradesBatches.get(coin) !== batch
        ) {
          return;
        }
        this._publicTradesBatches.delete(coin);
        if (batch.trades.length > 0) {
          this._emitHyperliquidDataUpdate(
            ESubscriptionType.TRADES,
            batch.trades,
          );
        }
      }, PUBLIC_TRADES_BATCH_INTERVAL_MS),
    };
    this._publicTradesBatches.set(coin, batch);
  }

  private _clearPublicTradesBatch(coin: string) {
    const batch = this._publicTradesBatches.get(coin);
    if (batch) {
      clearTimeout(batch.timer);
      this._publicTradesBatches.delete(coin);
    }
    return batch;
  }

  private _flushClosedPublicTradesBatch(coin: string) {
    const batch = this._clearPublicTradesBatch(coin);
    if (batch) {
      this._emitHyperliquidDataUpdate(ESubscriptionType.TRADES, batch.trades, {
        displayOnly: true,
      });
    }
  }

  @backgroundMethod()
  async getRetainedPublicTrades({
    coin,
  }: {
    coin: string;
  }): Promise<IWsTrades> {
    return this._publicTradesSubscriptions.get(coin.trim())?.recentTrades ?? [];
  }

  @backgroundMethod()
  async subscribePublicTrades({
    coin,
    limit = PUBLIC_TRADES_BATCH_LIMIT,
  }: {
    coin: string;
    limit?: number;
  }): Promise<boolean> {
    const normalizedCoin = coin.trim();
    if (!normalizedCoin) {
      return false;
    }

    await this._subscriptionMutationQueue.enqueue(
      `public-trades:${normalizedCoin}`,
      async () => {
        const current = this._publicTradesSubscriptions.get(normalizedCoin);
        if (current) {
          if (current.failure) throw current.failure;
          current.batchLimits.push(limit);
          await current.subscriptionPromise;
          return;
        }

        const connection = this._getPublicTradesConnection();
        const entry: IPublicTradesSubscription = {
          connection,
          recentTrades: [],
          batchLimits: [limit],
          connected: false,
          subscriptionPromise: connection.client.trades(
            { coin: normalizedCoin },
            (trades: IWsTrades) => {
              this._queuePublicTradesUpdate(normalizedCoin, entry, trades);
            },
            {
              onError: (error) => {
                if (
                  this._publicTradesSubscriptions.get(normalizedCoin) === entry
                ) {
                  this._retirePublicTradesConnection(connection);
                  this._flushClosedPublicTradesBatch(normalizedCoin);
                  entry.connected = false;
                  entry.failure = error;
                  appEventBus.emit(
                    EAppEventBusNames.HyperliquidPublicTradesStatus,
                    {
                      status: 'failed',
                      coin: normalizedCoin,
                    },
                  );
                }
              },
            },
          ),
        };
        connection.subscriptionCount += 1;
        this._publicTradesSubscriptions.set(normalizedCoin, entry);

        try {
          await entry.subscriptionPromise;
        } catch (error) {
          if (this._publicTradesSubscriptions.get(normalizedCoin) === entry) {
            this._publicTradesSubscriptions.delete(normalizedCoin);
            this._clearPublicTradesBatch(normalizedCoin);
          }
          this._retirePublicTradesConnection(connection);
          this._releasePublicTradesConnection(connection, normalizedCoin);
          throw error;
        }
      },
    );
    return (
      this._publicTradesSubscriptions.get(normalizedCoin)?.connected ?? false
    );
  }

  @backgroundMethod()
  async unsubscribePublicTrades({
    coin,
    limit = PUBLIC_TRADES_BATCH_LIMIT,
  }: {
    coin: string;
    limit?: number;
  }): Promise<void> {
    const normalizedCoin = coin.trim();
    if (!normalizedCoin) {
      return;
    }

    await this._subscriptionMutationQueue.enqueue(
      `public-trades:${normalizedCoin}`,
      async () => {
        const entry = this._publicTradesSubscriptions.get(normalizedCoin);
        if (!entry) {
          return;
        }

        const index = entry.batchLimits.indexOf(limit);
        if (index < 0) return;
        entry.batchLimits.splice(index, 1);
        if (entry.batchLimits.length > 0) {
          return;
        }

        this._publicTradesSubscriptions.delete(normalizedCoin);
        this._clearPublicTradesBatch(normalizedCoin);
        const { connection } = entry;
        // A late subscribe reply carries only the coin, even after unsubscribe.
        // Never let it confirm a replacement on the same physical connection.
        if (!entry.connected) this._retirePublicTradesConnection(connection);
        if (entry.failure) {
          this._releasePublicTradesConnection(connection, normalizedCoin);
          return;
        }
        try {
          const subscription = await entry.subscriptionPromise;
          await subscription.unsubscribe();
        } catch (error) {
          this._retirePublicTradesConnection(connection);
          console.error(
            `[ServiceHyperliquidSubscription] Failed to unsubscribe public trades for ${normalizedCoin}:`,
            error,
          );
        }

        this._releasePublicTradesConnection(connection);
      },
    );
  }

  private async getWebSocketClient(): Promise<IHyperliquidWsClient> {
    if (this._client) {
      markPerpsColdStartPerfOnce('service_ws_client_reuse_first', {
        clientId: this._client.clientId,
        readyState: this._client.transport?.socket?.readyState,
      });
      return this._client;
    }
    if (this._clientInitPromise) {
      markPerpsColdStartPerf('service_ws_client_init_join');
      return this._clientInitPromise;
    }
    this._clientInitPromise = (async () => {
      const clientId = `hl-ws-${Date.now()}-${Math.random()
        .toString(16)
        .slice(2, 8)}`;
      markPerpsColdStartPerf('service_ws_client_create_start', {
        clientId,
      });
      const transportOptions: IWebSocketTransportOptions = {
        url: 'wss://api.hyperliquid.xyz/ws',
        // A dropped subscribe ack stalls the whole reconcile for the SDK's 10s
        // default, leaving the order book empty. Keep this at or above
        // reconnect.connectionTimeout so frames rews buffers while the socket
        // is reconnecting still get a chance to flush before aborting.
        timeout: 5000,
        /* spell-checker:disable */
        reconnect: {
          maxRetries: 999,
          connectionTimeout: 5000,

          // oxlint-disable-next-line @cspell/spellchecker
          reconnectionDelay: (
            attempt: number, // spell-checker:disable-line
          ) => Math.min(2 ** attempt * 150, 8000),
        },
        /* spell-checker:enable */
      };
      const transport = new WebSocketTransport(transportOptions);
      // transport.socket.readyState
      const removeAllSocketEventListeners = () => {
        transport?.socket?.removeEventListener(
          'close',
          this.socketCloseHandler,
        );
        transport?.socket?.removeEventListener(
          'error',
          this.socketErrorHandler,
        );
        transport?.socket?.removeEventListener('open', this.socketOpenHandler);
        transport?.socket?.removeEventListener(
          'message',
          this.socketMessageHandler,
        );
      };
      removeAllSocketEventListeners();
      transport.socket.addEventListener('close', this.socketCloseHandler);
      transport.socket.addEventListener('error', this.socketErrorHandler);
      transport.socket.addEventListener('open', this.socketOpenHandler);
      // transport.socket.addEventListener('message', this.socketMessageHandler);
      const innerClient = new SubscriptionClient({ transport });
      // OneKey reconciles subscriptions itself, so it needs the SDK's parsed
      // events and raw dispatcher without delegating ownership to the client.
      const { _hlEvents: hlEventTarget, _dispatcher: subscriptionDispatcher } =
        transport as unknown as {
          _hlEvents: IHyperliquidEventTarget;
          _dispatcher: {
            request: (
              method: 'subscribe' | 'unsubscribe',
              payload: unknown,
            ) => Promise<void>;
          };
        };

      const registerSubscriptionHandler = (type: ESubscriptionType) => {
        if (!this.subscriptionHandlerByType[type]) {
          const handleData = (data: unknown) => {
            // OneKey: defensive try/catch on the WS message hot path.
            // Hyperliquid streams up to ~10 L2 book updates per second; any
            // synchronous throw inside _handleSubscriptionData (e.g. from a
            // jotai atom setter or a downstream service call) would propagate
            // through SDK's HyperliquidEventTarget.dispatchEvent and surface
            // as a fatal RuntimeScheduler task error → SIGABRT. The void on
            // the inner promise covers async rejections, but a sync throw
            // before the first await can still escape — this catch handles it.
            recordPerpsCensus(`bg.ws.${type}`);
            try {
              void this._handleSubscriptionData(type, data as CustomEvent);
            } catch (error) {
              defaultLogger.perp.hyperliquid.subscriptionHandlerError({
                type,
                error,
              });
            }
          };
          this.subscriptionHandlerByType[type] = handleData;
        }
        hlEventTarget.removeEventListener(
          type,
          this.subscriptionHandlerByType[type],
        );
        hlEventTarget.addEventListener(
          type,
          this.subscriptionHandlerByType[type],
        );
      };
      const allTypes = [
        ESubscriptionType.ALL_MIDS,
        ESubscriptionType.BBO,
        ESubscriptionType.L2_BOOK,
        ESubscriptionType.L2,
        ESubscriptionType.ACTIVE_ASSET_CTX,
        ESubscriptionType.ACTIVE_ASSET_DATA,
        ESubscriptionType.WEB_DATA2,
        ESubscriptionType.WEB_DATA3,
        ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE,
        ESubscriptionType.OPEN_ORDERS,
        ESubscriptionType.ALL_DEXS_ASSET_CTXS,
        ESubscriptionType.TWAP_STATES,
        ESubscriptionType.USER_TWAP_HISTORY,
        ESubscriptionType.USER_TWAP_SLICE_FILLS,
        ESubscriptionType.USER_FILLS,
        ESubscriptionType.USER_NON_FUNDING_LEDGER_UPDATES,
        ESubscriptionType.TRADES,
        ESubscriptionType.ACTIVE_SPOT_ASSET_CTX,
        ESubscriptionType.SPOT_STATE,
        ESubscriptionType.SPOT_ASSET_CTXS,
      ];
      const removeAllSubscriptionHandlers = () => {
        allTypes.forEach((type) => {
          if (this.subscriptionHandlerByType[type]) {
            hlEventTarget.removeEventListener(
              type,
              this.subscriptionHandlerByType[type],
            );
          }
        });
      };
      removeAllSubscriptionHandlers();
      allTypes.forEach((type) => {
        registerSubscriptionHandler(type);
      });

      const subscribe = async <T extends ESubscriptionType>(
        type: T,
        params: IPerpsSubscriptionParams[T],
      ) => {
        return subscriptionDispatcher.request('subscribe', {
          type,
          ...params,
        });
      };
      const unsubscribe = async <T extends ESubscriptionType>(
        type: T,
        params: IPerpsSubscriptionParams[T],
      ) => {
        return subscriptionDispatcher.request('unsubscribe', {
          type,
          ...params,
        });
      };
      const ping = (signal: AbortSignal) =>
        new Promise<void>((resolve, reject) => {
          if (signal.aborted) {
            reject(new Error('Hyperliquid WebSocket ping cancelled'));
            return;
          }
          const listenerController = new AbortController();
          const timeout = setTimeout(() => {
            cleanup();
            reject(new Error('Hyperliquid WebSocket ping timed out'));
          }, transport.timeout ?? 10_000);
          function cleanup() {
            clearTimeout(timeout);
            listenerController.abort();
            signal.removeEventListener('abort', onAbort);
          }
          function onAbort() {
            cleanup();
            reject(new Error('Hyperliquid WebSocket ping cancelled'));
          }
          signal.addEventListener('abort', onAbort, { once: true });
          hlEventTarget.addEventListener(
            'pong',
            () => {
              cleanup();
              resolve();
            },
            { once: true, signal: listenerController.signal },
          );
          try {
            transport.socket.send('{"method":"ping"}');
          } catch (error) {
            cleanup();
            reject(error);
          }
        });
      this._client = {
        clientId,
        transport,
        hlEventTarget,
        ping,
        subscribe,
        unsubscribe,
        dispose: async () => {
          // Closing first lets the socket release reconnect timers before our
          // listeners are detached.
          defaultLogger.perp.hyperliquid.subscriptionTransportDispose({
            clientId,
          });
          try {
            transport.close();
          } catch (error) {
            console.error('dispose__transport.socket.close__error', error);
          }
          try {
            removeAllSocketEventListeners();
          } catch (error) {
            console.error(
              'dispose__removeAllSocketEventListeners__error',
              error,
            );
          }
          try {
            removeAllSubscriptionHandlers();
          } catch (error) {
            console.error(
              'dispose__removeAllSubscriptionHandlers__error',
              error,
            );
          }
          const disposer = (
            innerClient as unknown as {
              [Symbol.asyncDispose]?: () => Promise<void>;
            }
          )[Symbol.asyncDispose];
          if (disposer) {
            try {
              await disposer();
            } catch (error) {
              defaultLogger.perp.hyperliquid.subscriptionInnerClientDisposeError(
                { error },
              );
            }
          }
        },
      };
      markPerpsColdStartPerf('service_ws_client_create_end', {
        clientId,
        readyState: transport.socket?.readyState,
      });
      return this._client;
    })();
    return this._clientInitPromise;
  }

  private async _closeClient(): Promise<void> {
    this._emitHyperliquidDataUpdate(ESubscriptionType.BBO, null);
    await invalidatePerpsLiquidationRiskInputs();
    this._invalidateFastL2RecoveryTask();
    this._unwatchSubscriptionAtoms();
    this._clearActiveL2BookSpec();
    if (this._client) {
      try {
        // TODO remove all eventListeners
        await this._client.dispose();
      } catch (error) {
        console.error(
          '[ServiceHyperliquidSubscription.closeClient] Failed to close client:',
          error,
        );
      }

      this._client = null;
      this._clientInitPromise = null;
    }
  }

  private async _createSubscriptionDirect<T extends ESubscriptionType>(
    spec: ISubscriptionSpec<T>,
  ): Promise<IHyperliquidWsClient | undefined> {
    const client = await this.getWebSocketClient();
    if (!client) {
      return undefined;
    }
    if (spec.type === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE) {
      const { user } =
        spec.params as ISubscriptionSpec<ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE>['params'];
      // The initial snapshot can arrive before the subscribe ACK.
      this._positionStream = {
        key: spec.key,
        user: user.toLowerCase(),
        session: this._requestedPositionSession,
        pendingConfirmation: this._requestedPositionSession
          ? generateUUID()
          : undefined,
      };
    }
    if (spec.type === ESubscriptionType.ALL_DEXS_ASSET_CTXS) {
      this._assetContextsReceivedAt = undefined;
    }
    await client.subscribe(spec.type, spec.params);
    return client;
  }

  async destroyUnusedSubscriptions(): Promise<void> {
    const toDestroySubscriptions: ISubscriptionSpec<ESubscriptionType>[] = [];
    Object.values(this.allSubSpecsMap).forEach((spec) => {
      if (!this.pendingSubSpecsMap[spec.key]) {
        toDestroySubscriptions.push(spec);
      }
    });
    await Promise.all(
      toDestroySubscriptions.map((spec) => this._destroySubscription(spec)),
    );
  }

  private _needsNewPositionStream(spec: ISubscriptionSpec<ESubscriptionType>) {
    return (
      spec.type === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE &&
      this._requestedPositionSession !== undefined &&
      (this._positionStream?.key !== spec.key ||
        this._positionStream.session !== this._requestedPositionSession)
    );
  }

  // Recovery can finish subscribing after a backgrounded delta invalidated
  // the book. Check again inside the per-key queue before reusing that ACK.
  private _needsRenewal(active: IActiveSubscription): boolean {
    return (
      !!active.needsRenewal ||
      (active.type === ESubscriptionType.L2 && !this._fastL2SubscriptionKey)
    );
  }

  private async _executeSubscriptionChanges(): Promise<void> {
    const toDestroySubscriptions: ISubscriptionSpec<ESubscriptionType>[] = [];
    Object.values(this.allSubSpecsMap).forEach((spec) => {
      if (!this.pendingSubSpecsMap[spec.key]) {
        toDestroySubscriptions.push(spec);
      }
    });

    const toCreateSubscriptions: ISubscriptionSpec<ESubscriptionType>[] = [];
    Object.values(this.pendingSubSpecsMap).forEach((spec) => {
      const active = this._activeSubscriptions.get(spec.key);
      if (
        !active ||
        this._needsRenewal(active) ||
        this._destroyingSubscriptionKeys.has(spec.key) ||
        this._needsNewPositionStream(spec)
      ) {
        toCreateSubscriptions.push(spec);
      }
    });

    const orderBookToDestroy = toDestroySubscriptions.filter(isOrderBookSpec);
    const orderBookToCreate = toCreateSubscriptions.filter(isOrderBookSpec);
    const client = this._client;
    const lifecycleVersion = this._subscriptionLifecycleVersion;
    const reconnectIfCurrent = async () => {
      // A pause can start cleanup on the same socket while an old unsubscribe
      // is waiting for its ACK. Only the current lifecycle owns recovery.
      if (
        client === this._client &&
        lifecycleVersion === this._subscriptionLifecycleVersion
      ) {
        await this._reconnectTransportOnce();
      }
    };
    const otherTasks = [
      ...toDestroySubscriptions
        .filter((spec) => !isOrderBookSpec(spec))
        .map((spec) => async () => {
          // A switch while paused retires the old account keys without ever
          // entering the same-key renewal path in _createSubscriptionLocked.
          const active = this._activeSubscriptions.get(spec.key);
          const renewing = this._resumeRecoveryPromise && active?.needsRenewal;
          const removed = await this._destroySubscription(spec);
          if (
            !removed &&
            renewing &&
            !this.subscriptionsHandlerDisabled &&
            this._activeSubscriptions.get(spec.key) === active
          ) {
            await reconnectIfCurrent();
          }
        }),
      ...toCreateSubscriptions
        .filter((spec) => !isOrderBookSpec(spec))
        .map((spec) => () => this._createSubscription(spec)),
    ];

    const orderBookTask = () =>
      orderBookToDestroy.length > 0 || orderBookToCreate.length > 0
        ? executeOrderBookSubscriptionTransition({
            toDestroy: orderBookToDestroy,
            toCreate: orderBookToCreate,
            destroy: (spec) => this._destroySubscription(spec),
            create: (spec) => this._createSubscription(spec),
            isPending: (spec) => this._isSubscriptionSpecPending(spec),
            getConflictKey: (spec) => getOrderBookSubscriptionCoin(spec),
            runExclusive: (task) =>
              this._subscriptionMutationQueue.enqueue(
                ServiceHyperliquidSubscription.ORDER_BOOK_MUTATION_KEY,
                task,
              ),
            reconnect: reconnectIfCurrent,
          })
        : Promise.resolve(true);

    await executeSubscriptionTasksWithOrderBookPriority({
      orderBookTask,
      otherTasks,
    });
  }

  private async _createSubscription<T extends ESubscriptionType>(
    spec: ISubscriptionSpec<T>,
  ): Promise<void> {
    // eslint-disable-next-line no-param-reassign
    spec = cloneDeep(spec);
    const renewingPosition =
      spec.type === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE &&
      this._activeSubscriptions.get(spec.key)?.needsRenewal;
    const disabledCount = this.subscriptionsHandlerDisabledCount;
    const lifecycleVersion = this._subscriptionLifecycleVersion;
    await this._subscriptionMutationQueue.enqueue(spec.key, async () => {
      // An earlier foreground can still be waiting on the background ACK.
      if (
        renewingPosition &&
        (!this._isSubscriptionHandlerCurrent(disabledCount) ||
          lifecycleVersion !== this._subscriptionLifecycleVersion ||
          this._client?.transport.socket.readyState !== WebSocket.OPEN)
      )
        return;
      await this._createSubscriptionLocked(spec);
    });
  }

  private async _createSubscriptionLocked<T extends ESubscriptionType>(
    spec: ISubscriptionSpec<T>,
  ): Promise<void> {
    const addSubCache = () => {
      if (!this.allSubSpecsMap[spec.key]) {
        this.allSubSpecsMap[spec.key] = spec;
      }
      if (!this.pendingSubSpecsMap[spec.key]) {
        this.pendingSubSpecsMap[spec.key] = spec;
      }
    };

    if (!this._isSubscriptionSpecPending(spec)) {
      return;
    }

    const lifecycleVersion = this._subscriptionLifecycleVersion;
    const active = this._activeSubscriptions.get(spec.key);
    if (
      (active && this._needsRenewal(active)) ||
      (this._needsNewPositionStream(spec) &&
        (active || this._positionStream?.key === spec.key))
    ) {
      // A successful background unsubscribe would have removed this entry
      // before releasing the key. Avoid a second timeout on the same stream.
      const positionRemovalFailed =
        spec.type === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE &&
        active?.needsRenewal;
      const removed =
        !positionRemovalFailed && (await this._destroySubscriptionLocked(spec));
      if (
        this.subscriptionsHandlerDisabled ||
        lifecycleVersion !== this._subscriptionLifecycleVersion ||
        !this._isSubscriptionSpecPending(spec)
      )
        return;
      if (!removed) {
        if (this._activeSubscriptions.get(spec.key) === active)
          await this._reconnectTransportOnce();
        return;
      }
    }
    if (this._activeSubscriptions.has(spec.key)) {
      addSubCache();
      console.warn(
        `[ServiceHyperliquidSubscription.createSubscription] Subscription already exists: ${spec.key}`,
      );
      return;
    }

    try {
      if (spec.type === ESubscriptionType.L2) {
        this._prepareFastL2Book(
          spec as ISubscriptionSpec<ESubscriptionType.L2>,
        );
      }
      const client = await this._createSubscriptionDirect(spec);
      const isCreateResultStale =
        this.subscriptionsHandlerDisabled ||
        lifecycleVersion !== this._subscriptionLifecycleVersion ||
        client !== this._client ||
        !this._isSubscriptionSpecPending(spec);
      if (isCreateResultStale) {
        if (client) {
          await this._destroySubscriptionLocked(spec, client, {
            removeCache:
              this.subscriptionsHandlerDisabled ||
              !this._isSubscriptionSpecPending(spec),
          });
        }
        return;
      }
      this._activeSubscriptions.set(spec.key, {
        key: spec.key,
        type: spec.type,
        spec,
        createdAt: Date.now(),
        lastActivity: Date.now(),
        isActive: true,
      });
      if (spec.type === ESubscriptionType.L2_BOOK) {
        this._activeL2BookSpec =
          spec as ISubscriptionSpec<ESubscriptionType.L2_BOOK>;
      }
      if (spec.type === ESubscriptionType.L2) {
        this._startFastL2SnapshotTimer(spec.key);
      }
    } catch (error) {
      if (this._positionStream?.key === spec.key)
        this._positionStream.session = undefined;
      this._resetFastL2Book(spec.key);
      console.error(
        `[ServiceHyperliquidSubscription.createSubscription] Failed to create subscription ${spec.type}:`,
        error,
      );
      if (spec.type === ESubscriptionType.L2) {
        setTimeout(() => {
          void this._recoverFastL2('subscribe_failed');
        }, 0);
      }
    } finally {
      if (
        !this.subscriptionsHandlerDisabled &&
        this._isSubscriptionSpecPending(spec)
      ) {
        addSubCache();
      }
    }
  }

  private async _destroySubscription(
    spec: ISubscriptionSpec<ESubscriptionType>,
    targetClient?: IHyperliquidWsClient,
    options?: { removeCache?: boolean },
  ): Promise<boolean> {
    return this._subscriptionMutationQueue.enqueue(spec.key, async () =>
      this._destroySubscriptionLocked(spec, targetClient, options),
    );
  }

  private async _destroySubscriptionLocked(
    spec: ISubscriptionSpec<ESubscriptionType>,
    targetClient?: IHyperliquidWsClient,
    options?: { removeCache?: boolean },
  ): Promise<boolean> {
    try {
      if (spec) {
        if (spec.type === ESubscriptionType.L2) {
          this._resetFastL2Book(spec.key);
        }
        const shouldRemoveCache = options?.removeCache ?? true;
        const clearActiveL2BookSpec = () => {
          if (spec.type === ESubscriptionType.L2_BOOK) {
            this._clearActiveL2BookSpec(spec.key);
          }
        };
        const removeSubCache = () => {
          if (!shouldRemoveCache) {
            return;
          }
          delete this.allSubSpecsMap[spec.key];
          this._activeSubscriptions.delete(spec.key);
          if (this._positionStream?.key === spec.key)
            this._positionStream = undefined;
        };
        const active = this._activeSubscriptions.get(spec.key);
        try {
          this._destroyingSubscriptionKeys.add(spec.key);
          if (
            !targetClient &&
            !this.allSubSpecsMap[spec.key] &&
            !this._activeSubscriptions.has(spec.key)
          ) {
            // Never subscribed on the current transport. Asking anyway only waits
            // out the request timeout: the server does reply "Already
            // unsubscribed", but the SDK cannot match that reply for l2/l2Book,
            // and the failed order book destroy would then rebuild the transport.
            clearActiveL2BookSpec();
            removeSubCache();
            return true;
          }
          const client = targetClient ?? (await this.getWebSocketClient());
          if (!client) {
            clearActiveL2BookSpec();
            removeSubCache();
            return true;
          }
          // await sdkSub.unsubscribe();
          await client.unsubscribe(spec.type, spec.params);
          clearActiveL2BookSpec();
          removeSubCache();
          return true;
        } catch (error) {
          const e = error as OneKeyError | undefined;
          if (e?.message?.includes('Already unsubscribed')) {
            clearActiveL2BookSpec();
            removeSubCache();
            return true;
          }
          if (
            active &&
            !targetClient &&
            (platformEnv.isNative || platformEnv.isNativeBackgroundThread) &&
            (spec.type === ESubscriptionType.BBO ||
              spec.type === ESubscriptionType.ACTIVE_ASSET_CTX ||
              spec.type === ESubscriptionType.ACTIVE_ASSET_DATA)
          ) {
            active.needsRenewal = true;
          }
          console.log(
            `[HyperLiquid WebSocket] unsubscribe() failed for ${spec.key}:`,
            error,
          );
          return false;
        } finally {
          this._destroyingSubscriptionKeys.delete(spec.key);
        }
      }
    } catch (error) {
      console.error(
        `[ServiceHyperliquidSubscription.destroySubscription] Failed to destroy subscription ${spec.key}:`,
        error,
      );
    }
    return true;
  }

  private async _cleanupAllSubscriptions(): Promise<void> {
    await invalidatePerpsLiquidationRiskInputs();
    const allSpecsByKey = new Map<
      string,
      ISubscriptionSpec<ESubscriptionType>
    >();
    [
      ...Object.values(this.allSubSpecsMap),
      ...Object.values(this.pendingSubSpecsMap),
      ...Array.from(this._activeSubscriptions.values() || []).map(
        (subInfo) => subInfo.spec,
      ),
    ].forEach((spec) => {
      allSpecsByKey.set(spec.key, spec);
    });
    const allSpecs: ISubscriptionSpec<ESubscriptionType>[] = Array.from(
      allSpecsByKey.values(),
    );
    // Await all unsubscribes before clearing the active set so that the
    // server has fully acknowledged the teardown before we forget about them.
    const results = await Promise.all(
      allSpecs.map((spec) => this._destroySubscription(spec)),
    );
    const hasUnsubscribeFailure = results.some((success) => !success);
    if (hasUnsubscribeFailure) {
      console.warn(
        '[ServiceHyperliquidSubscription.cleanupAllSubscriptions] Some unsubscribes failed, closing transport to reset server-side subscriptions.',
      );
      await this._closeClient();
    }
    // Frames can arrive while unsubscribe is pending; none survive the rebuild.
    await invalidatePerpsLiquidationRiskInputs();
    this.allSubSpecsMap = {};
    this.pendingSubSpecsMap = {};
    this._activeSubscriptions.clear();
    this._markNetworkStatusPending();
  }

  subscriptionHandlerByType: Partial<
    Record<ESubscriptionType, (data: unknown) => void>
  > = {};

  private _showPerpsRenderStats = false;

  async updateDevSettings() {
    const devSettings = await devSettingsPersistAtom.get();
    this._showPerpsRenderStats = !!(
      devSettings.enabled && devSettings.settings?.showPerpsRenderStats
    );
  }

  private async _handleSubscriptionData(
    subscriptionType: ESubscriptionType,
    event: CustomEvent,
  ): Promise<void> {
    try {
      if (
        subscriptionType === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE &&
        event.currentTarget &&
        event.currentTarget !== this._client?.hlEventTarget
      )
        return;
      // Stamp before the disabled early-return: a muted-but-alive stream
      // must not be judged dead by the resume staleness check.
      this._lastFrameAt = Date.now();
      const shouldUpdateWsDataUpdateTimes = this._showPerpsRenderStats;

      if (shouldUpdateWsDataUpdateTimes) {
        void perpsWebSocketDataUpdateTimesAtom.set((prev) => ({
          ...prev,
          wsDataReceiveTimes: prev.wsDataReceiveTimes + 1,
        }));
      }

      if (this.subscriptionsHandlerDisabled) {
        // Fast L2 removes levels by index. Once a delta is skipped, the next
        // delta must wait for a new book instead of mutating the old levels.
        if (
          subscriptionType === ESubscriptionType.L2 &&
          (platformEnv.isNative || platformEnv.isNativeBackgroundThread) &&
          this._fastL2SubscriptionKey
        ) {
          this._invalidateFastL2RecoveryTask();
          this._resetFastL2Book();
        }
        if (subscriptionType === ESubscriptionType.USER_FILLS) {
          const userFills = event?.detail as IWsUserFills;
          const isSnapshot = userFills?.isSnapshot;
          const fillsLength = userFills?.fills?.length;
          if (userFills?.user && fillsLength > 0 && !isSnapshot) {
            this.hasNewUserFills = true;
          }
        }
        return;
      }

      if (shouldUpdateWsDataUpdateTimes) {
        void perpsWebSocketDataUpdateTimesAtom.set((prev) => ({
          ...prev,
          wsDataUpdateTimes: prev.wsDataUpdateTimes + 1,
        }));
      }

      const data = event?.detail as unknown;

      if (data === null || data === undefined) {
        console.warn(
          `[ServiceHyperliquidSubscription.handleSubscriptionData] Data validation failed for: ${subscriptionType}`,
        );
        return;
      }

      const messageTimestamp = Date.now();
      if (
        subscriptionType !== ESubscriptionType.L2 &&
        subscriptionType !== ESubscriptionType.L2_BOOK
      ) {
        this._markSubscriptionActivity(subscriptionType, messageTimestamp);
      }
      markPerpsColdStartPerfOnce(`service_ws_first_${subscriptionType}`, {
        subscriptionType,
      });

      if (subscriptionType === ESubscriptionType.ALL_MIDS) {
        // Cache allMids in background for spot balance USD calculation
        hyperLiquidCache.allMids = data as IWsAllMids;
        const allMidsData = data as { mids?: Record<string, string> };
        if (allMidsData?.mids) {
          // Pending specs are the wanted set, so this covers REST hydration
          // before the subscribe ACK and turns off as soon as it is unwanted.
          void this.backgroundApi.serviceHyperliquid.extractSpotPricesFromAllMids(
            allMidsData.mids,
            Boolean(this.pendingSubSpecsMap[SPOT_ASSET_CTXS_SUBSCRIPTION_KEY]),
          );
        }
        // Re-trigger spot calculation if it was deferred (SPOT_STATE arrived before ALL_MIDS)
        void this.backgroundApi.serviceHyperliquid.recalculateSpotTotalUsd();
        // Emit to frontend (PerpsGlobalEffects listens for allMids updates)
        this._emitHyperliquidDataUpdate(subscriptionType, data, {
          receivedAt: messageTimestamp,
        });
        this._updateNetworkLiveness();
        return;
      }
      if (subscriptionType === ESubscriptionType.WEB_DATA2) {
        void this.backgroundApi.serviceHyperliquid.updateActiveAccountSummary(
          data as IWsWebData2,
        );
        this._emitHyperliquidDataUpdate(subscriptionType, data);
        return;
      }
      if (subscriptionType === ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE) {
        const stateData = data as IWsAllDexsClearinghouseState;
        if (this._shouldInspectFundedActivation(stateData.user)) {
          void this._refreshActivationFromFundedState({
            eventAddress: stateData.user,
            hasFundedBalance: hasPositivePerpsBalance(
              (stateData.clearinghouseStates ?? []).map(
                ([, state]) => state?.marginSummary?.accountValue,
              ),
            ),
          });
        }
        const statePair =
          stateData.clearinghouseStates?.find(
            ([name]) => name === '', // Hyperliquid perps is empty string
          ) || stateData.clearinghouseStates?.[0];
        if (statePair) {
          void this.backgroundApi.serviceHyperliquid.updateActiveAccountSummaryFromClearinghouseState(
            stateData,
          );
        }
        const stream = this._positionStream;
        if (
          stream &&
          stream.user === stateData.user?.toLowerCase() &&
          Array.isArray(stateData.clearinghouseStates) &&
          stateData.clearinghouseStates.every(([, state]) =>
            Array.isArray(state?.assetPositions),
          )
        ) {
          this._emitHyperliquidDataUpdate(subscriptionType, data, {
            positionSession: stream.session,
            positionConfirmation: stream.pendingConfirmation,
          });
        } else {
          this._emitHyperliquidDataUpdate(subscriptionType, data);
        }
        return;
      }
      if (subscriptionType === ESubscriptionType.WEB_DATA3) {
        const webData3 = data as IWsWebData3;
        const { userState } = webData3;
        const userAddress = userState?.user;

        if (userAddress) {
          // SDK 0.32.2 added userState.abstraction field
          const wsAbstraction = userState.abstraction;

          // Account alignment check
          const activeAccount = await perpsActiveAccountAtom.get();
          if (
            activeAccount?.accountAddress?.toLowerCase() !==
            userAddress.toLowerCase()
          ) {
            return;
          }

          await this.backgroundApi.serviceHyperliquid.updateSpotDustingOptOutStatus(
            {
              accountAddress: userAddress,
              optOut: userState.optOutOfSpotDusting === true,
              source: 'live',
            },
          );

          if (wsAbstraction) {
            // mode rarely changes, skip redundant atom set + recomputation
            const currentAbstraction = await perpsAbstractionModeAtom.get();
            if (
              currentAbstraction?.mode !== wsAbstraction ||
              currentAbstraction?.accountAddress?.toLowerCase() !==
                userAddress.toLowerCase() ||
              currentAbstraction?.source !== 'live'
            ) {
              const isCurrent = () =>
                this.backgroundApi.serviceHyperliquid.isCurrentAccountBinding(
                  activeAccount,
                );
              await setPerpsAbstractionModeWithRiskInvalidation(isCurrent, {
                accountAddress: userAddress.toLowerCase() as IHex,
                mode: wsAbstraction as EHyperLiquidAbstractionMode,
                source: 'live',
              });
            }
            // Persist to SimpleDb only for non-watch-only accounts
            const isWatcher = activeAccount?.accountId
              ? accountUtils.isWatchingAccount({
                  accountId: activeAccount.accountId,
                })
              : false;
            if (!isWatcher) {
              await this.backgroundApi.simpleDb.perp.setUserAbstractionMode(
                userAddress,
                wsAbstraction,
              );
            }
          }

          // Mode correction (setAbstraction) requires user wallet signature,
          // not agent wallet. It will be handled in the enable trading flow
          // when the user explicitly initiates it. WEB_DATA3 only reads mode.
        }
        return;
      }

      if (subscriptionType === ESubscriptionType.SPOT_STATE) {
        const spotStateData = data as IWsSpotState;
        if (this._shouldInspectFundedActivation(spotStateData.user)) {
          void this._refreshActivationFromFundedState({
            eventAddress: spotStateData.user,
            hasFundedBalance: hasPositivePerpsBalance(
              (spotStateData.spotState?.balances ?? []).map(
                (balance) => balance.total,
              ),
            ),
          });
        }
        void this.backgroundApi.serviceHyperliquid.updateSpotBalances(
          spotStateData,
        );
        this._emitHyperliquidDataUpdate(subscriptionType, data);
        this._updateNetworkLiveness();
        return;
      }

      if (subscriptionType === ESubscriptionType.SPOT_ASSET_CTXS) {
        void this.backgroundApi.serviceHyperliquid.updateSpotAssetCtxsMap(
          data as IWsSpotAssetCtxs,
        );
        this._updateNetworkLiveness();
        return;
      }

      if (subscriptionType === ESubscriptionType.ACTIVE_SPOT_ASSET_CTX) {
        void this.backgroundApi.serviceHyperliquid.updateActiveSpotAssetCtx(
          data as IWsActiveSpotAssetCtx,
        );
        this._updateNetworkLiveness();
        return;
      }

      if (subscriptionType === ESubscriptionType.ACTIVE_ASSET_CTX) {
        const coinStr = (data as { coin?: string })?.coin ?? '';
        const isSpotData = coinStr.startsWith('@') || coinStr.includes('/');
        if (isSpotData) {
          // Fallback: some server versions may still send spot data on "activeAssetCtx"
          void this.backgroundApi.serviceHyperliquid.updateActiveSpotAssetCtx(
            data as IWsActiveSpotAssetCtx,
          );
        } else {
          void this.backgroundApi.serviceHyperliquid.updateActiveAssetCtx(
            data as IWsActiveAssetCtx,
          );
        }
      } else if (subscriptionType === ESubscriptionType.ACTIVE_ASSET_DATA) {
        void this.backgroundApi.serviceHyperliquid.updateActiveAssetData(
          data as IPerpsActiveAssetDataRaw,
        );
      } else if (subscriptionType === ESubscriptionType.USER_FILLS) {
        const userFills = data as IWsUserFills;
        if (!userFills.isSnapshot && userFills.fills?.length > 0) {
          void this.backgroundApi.serviceHyperliquid.appendTradesHistory(
            userFills.fills,
            userFills.user,
          );
        }
        this._emitHyperliquidDataUpdate(subscriptionType, data);
      } else if (subscriptionType === ESubscriptionType.OPEN_ORDERS) {
        this._emitHyperliquidDataUpdate(
          subscriptionType,
          data as IWsOpenOrders,
        );
      } else if (subscriptionType === ESubscriptionType.TWAP_STATES) {
        this._emitHyperliquidDataUpdate(
          subscriptionType,
          data as IWsTwapStates,
        );
      } else if (subscriptionType === ESubscriptionType.USER_TWAP_HISTORY) {
        this._emitHyperliquidDataUpdate(
          subscriptionType,
          data as IWsUserTwapHistory,
        );
      } else if (subscriptionType === ESubscriptionType.USER_TWAP_SLICE_FILLS) {
        this._emitHyperliquidDataUpdate(
          subscriptionType,
          data as IWsUserTwapSliceFills,
        );
      } else if (subscriptionType === ESubscriptionType.ALL_DEXS_ASSET_CTXS) {
        this.backgroundApi.serviceHyperliquidCache.cacheAllDexsAssetCtxsSnapshot(
          data as IWsAllDexsAssetCtxs,
        );
        this._emitAllDexsAssetCtxs(
          data as IWsAllDexsAssetCtxs,
          messageTimestamp,
        );
      } else if (subscriptionType === ESubscriptionType.L2) {
        const subscriptionKey = this._fastL2SubscriptionKey;
        const fastL2Book = this._fastL2Book;
        if (!subscriptionKey || !fastL2Book) {
          return;
        }
        // A late frame from a destroyed subscription must never mutate a
        // newly selected market's book.
        if (!this.pendingSubSpecsMap[subscriptionKey]) {
          return;
        }

        const fastL2Frame = data as IFastL2Frame;
        let normalizedBook: IBook | null;
        try {
          normalizedBook = fastL2Book.apply(fastL2Frame);
        } catch (error) {
          if (isStaleFastL2TargetError(error)) {
            return;
          }
          await this._recoverFastL2('invalid_frame');
          return;
        }
        if (!normalizedBook) {
          return;
        }
        this._markSubscriptionActivity(subscriptionType, messageTimestamp);
        if (this._fastL2SnapshotTimer && fastL2Book.hasSnapshot) {
          clearTimeout(this._fastL2SnapshotTimer);
          this._fastL2SnapshotTimer = null;
        }
        if (shouldResetFastL2RecoveryAfterFrame(fastL2Frame, normalizedBook)) {
          this._invalidateFastL2RecoveryTask();
          this._fastL2RecoveryAttempts = 0;
          this._fastL2ReconnectAttempted = false;
          this._fastL2FallbackTargetKey = null;
        }
        this.backgroundApi.serviceHyperliquidCache.cacheL2BookSnapshot({
          data: normalizedBook,
          activeBookCoin:
            this._currentState.tradingMode === 'spot'
              ? this._currentState.currentSpotSymbol
              : this._currentState.currentSymbol,
          activeOptions: this._currentState.l2BookOptions,
        });
        this._emitHyperliquidDataUpdate(
          ESubscriptionType.L2_BOOK,
          normalizedBook,
        );
      } else if (subscriptionType === ESubscriptionType.L2_BOOK) {
        const activeL2BookSpec = this._activeL2BookSpec;
        const normalizedBook = normalizeL2BookForSubscriptionSpec(
          data as IBook,
          activeL2BookSpec,
        );
        if (!normalizedBook || !activeL2BookSpec) {
          return;
        }
        this._markSubscriptionActivity(subscriptionType, messageTimestamp);
        this.backgroundApi.serviceHyperliquidCache.cacheL2BookSnapshot({
          data: normalizedBook,
          activeBookCoin: activeL2BookSpec.params.coin,
          activeOptions: {
            nSigFigs: activeL2BookSpec.params.nSigFigs,
            mantissa: activeL2BookSpec.params.mantissa,
          },
        });
        this._emitHyperliquidDataUpdate(subscriptionType, normalizedBook);
      } else {
        this._emitHyperliquidDataUpdate(subscriptionType, data);
      }

      // Route default-case messages through the same liveness path used by
      // ALL_MIDS / SPOT_STATE / SPOT_ASSET_CTXS etc. The throttled
      // _updateNetworkLiveness() variant updates perpsNetworkStatusAtom at
      // most once per 5 s — the prior unconditional set() here fired on
      // every WS message (10+/s for high-frequency streams), generating a
      // setAtomValue storm across the bg→ui bridge.
      this._updateNetworkLiveness();
    } catch (error) {
      console.error(
        `[ServiceHyperliquidSubscription.handleSubscriptionData] Failed to handle data for ${subscriptionType}:`,
        error,
      );
    }
  }

  private _lastLivenessAtomUpdate = 0;

  private _updateNetworkLiveness() {
    const now = Date.now();
    // A processed frame proves the stream is alive.
    this._clearOfflineGrace();
    if (!this._pingIntervalTimer) {
      this._startPingLoop();
    }
    // Throttle atom writes to at most once per 5 seconds to avoid
    // excessive re-renders from high-frequency events like ALL_MIDS
    if (now - this._lastLivenessAtomUpdate > 5000) {
      this._lastLivenessAtomUpdate = now;
      void perpsNetworkStatusAtom.set(
        (prev): IPerpsNetworkStatus => ({
          ...prev,
          connected: true,
          lastMessageAt: now,
        }),
      );
    }
    this._scheduleNetworkTimeout(now);
  }

  private _scheduleNetworkTimeout(messageTimestamp: number): void {
    this._lastMessageAt = messageTimestamp;
    this._postOpenDataCheckRetries = 0;
    this._armNetworkTimeout(messageTimestamp);
  }

  // Silence watchdog: fires once the stream has gone a full grace window
  // without proof of life. Catches sockets that stay OPEN while no traffic gets
  // through (upstream loss, captive portal, DevTools offline), which never
  // produce a close event.
  private _armNetworkTimeout(lastProofAt: number): void {
    if (this._networkTimeoutTimer) {
      return;
    }
    const dueAt = lastProofAt + HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS;
    this._networkTimeoutTimer = setTimeout(
      () => {
        this._handleNetworkTimeout(dueAt);
      },
      Math.max(0, dueAt - Date.now()),
    );
  }

  private _clearNetworkTimeout(): void {
    if (this._networkTimeoutTimer) {
      clearTimeout(this._networkTimeoutTimer);
      this._networkTimeoutTimer = null;
    }
  }

  private _markNetworkStatusPending(): void {
    void perpsNetworkStatusAtom.set(
      (prev): IPerpsNetworkStatus =>
        // Offline is only cleared by proof of a live connection (socket open or
        // a data frame), never by another teardown, rebuild or refresh.
        prev.connected === false
          ? prev
          : { ...prev, connected: undefined, pingMs: null },
    );
  }

  // An open socket settles a pending status. A published offline is left for
  // the first data frame to clear, since subscriptions can still fail here.
  private async _markNetworkStatusSocketOpen(): Promise<void> {
    await perpsNetworkStatusAtom.set(
      (prev): IPerpsNetworkStatus =>
        prev.connected === false ? prev : { ...prev, connected: true },
    );
  }

  private _markNetworkStatusOffline(): void {
    this._emitHyperliquidDataUpdate(ESubscriptionType.BBO, null);
    void invalidatePerpsLiquidationRiskInputs();
    void perpsNetworkStatusAtom.set(
      (prev): IPerpsNetworkStatus => ({
        ...prev,
        connected: false,
        pingMs: null,
      }),
    );
  }

  private _isNetworkTimerFrozen(dueAt: number): boolean {
    return (
      Date.now() - dueAt >
      ServiceHyperliquidSubscription.NETWORK_TIMER_DRIFT_TOLERANCE_MS
    );
  }

  // Countdown for transport failures (close, rebuild). First evidence wins:
  // closes from later failed retries neither restart nor cancel it.
  private _armOfflineGrace(): void {
    if (this._offlineGraceTimer) {
      return;
    }
    const dueAt = Date.now() + HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS;
    this._offlineGraceTimer = setTimeout(() => {
      this._offlineGraceTimer = null;
      if (this._isNetworkTimerFrozen(dueAt)) {
        // The outage window was not observed; let the resumed transport prove
        // itself within a fresh one.
        this._armOfflineGrace();
        return;
      }
      this._markNetworkStatusOffline();
    }, HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS);
  }

  private _clearOfflineGrace(): void {
    if (this._offlineGraceTimer) {
      clearTimeout(this._offlineGraceTimer);
      this._offlineGraceTimer = null;
    }
  }

  private _emitHyperliquidDataUpdate(
    subscriptionType: ESubscriptionType,
    data: unknown,
    {
      receivedAt,
      displayOnly,
      positionSession,
      positionConfirmation,
    }: {
      receivedAt?: number;
      displayOnly?: boolean;
      positionSession?: IPerpsPositionSession;
      positionConfirmation?: string;
    } = {},
  ): void {
    const stopEmitTimer = startPerpsCensusTimer(
      `bg.emitMs.${subscriptionType}`,
    );
    appEventBus.emit(EAppEventBusNames.HyperliquidDataUpdate, {
      ...(receivedAt === undefined ? {} : { receivedAt }),
      type: SUBSCRIPTION_TYPE_INFO[subscriptionType].eventType,
      subType: subscriptionType,
      data,
      ...(displayOnly && { displayOnly }),
      ...(positionSession !== undefined && { positionSession }),
      ...(positionConfirmation && { positionConfirmation }),
    });
    stopEmitTimer();
  }

  private _handleNetworkTimeout(dueAt: number): void {
    this._networkTimeoutTimer = null;

    // Muted frames (blur/lock/pause) never reach the liveness path, so silence
    // measured here says nothing about the network.
    if (this.subscriptionsHandlerDisabled) {
      return;
    }

    const now = Date.now();
    if (this._isNetworkTimerFrozen(dueAt)) {
      this._armNetworkTimeout(now);
      return;
    }

    const lastProofAt = Math.max(
      this._lastMessageAt ?? 0,
      this._socketOpenedAt ?? 0,
    );
    if (now - lastProofAt < HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS) {
      this._armNetworkTimeout(lastProofAt);
      return;
    }

    // The silence itself already spans the grace window.
    this._markNetworkStatusOffline();
  }

  // A replaced or reconnected socket starts with no server-side subscriptions,
  // so specs that are no longer wanted have nothing left to unsubscribe.
  private _forgetTransportSubscriptions(): void {
    this._positionStream = undefined;
    this._activeSubscriptions.clear();
    this.allSubSpecsMap = {};
  }

  private async _measurePing(): Promise<void> {
    const client = this._client;
    if (!client || this._pingMeasurement) {
      return;
    }
    const measurement = new AbortController();
    this._pingMeasurement = measurement;
    try {
      const start = Date.now();
      await client.ping(measurement.signal);
      // Guard: client may have been replaced/closed during await
      if (this._client !== client || measurement.signal.aborted) return;
      const pingMs = Date.now() - start;
      void perpsNetworkStatusAtom.set(
        (prev): IPerpsNetworkStatus => ({ ...prev, pingMs }),
      );
    } catch {
      if (this._client !== client || measurement.signal.aborted) return;
      // Ping failed — clear displayed value without marking disconnected
      void perpsNetworkStatusAtom.set(
        (prev): IPerpsNetworkStatus => ({ ...prev, pingMs: null }),
      );
    } finally {
      if (this._pingMeasurement === measurement) {
        this._pingMeasurement = null;
      }
    }
  }

  private _startPingLoop(): void {
    this._stopPingLoop();
    // Measure immediately on connect, then periodically
    void this._measurePing();
    this._pingIntervalTimer = trackedSetInterval(
      'hyperliquid:ping',
      () => {
        // Defense: skip when the app is not visible (desktop window
        // unfocused, web tab hidden, or RN app backgrounded). The pingMs
        // value drives a UI indicator the user can not see, and the WS
        // layer maintains its own liveness signal. Avoids ~1,200
        // allocation/atom-write cycles per hour of background uptime.
        if (!isAppVisible()) return;
        void this._measurePing();
      },
      3000,
    );
  }

  private _stopPingLoop(): void {
    this._pingMeasurement?.abort();
    this._pingMeasurement = null;
    if (this._pingIntervalTimer) {
      clearTrackedInterval(this._pingIntervalTimer);
      this._pingIntervalTimer = null;
    }
  }

  private _emitConnectionStatus(): void {
    appEventBus.emit(EAppEventBusNames.HyperliquidConnectionChange, {
      type: 'connection',
      subType: 'datastream',
      data: {
        status: this._currentState.isConnected ? 'connected' : 'disconnected',
        lastConnected: Date.now(),
        service: 'ServiceHyperliquidSubscription',
        activeSubscriptions: this._activeSubscriptions.size,
      },
      metadata: {
        timestamp: Date.now(),
        source: 'ServiceHyperliquidSubscription',
      },
    });
  }

  async dispose(): Promise<void> {
    const depthBooks = [...this._publicDepthBooks.values()];
    this._publicDepthBooks.clear();
    depthBooks.forEach((entry) => {
      clearTimeout(entry.retryTimer);
      clearTimeout(entry.snapshotTimer);
      entry.transport?.close();
    });
    this._resetFundedActivationRefreshState();
    await this.disconnect();
  }
}
