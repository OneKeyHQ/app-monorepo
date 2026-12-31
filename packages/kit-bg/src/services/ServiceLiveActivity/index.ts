import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import {
  backgroundClass,
  backgroundMethod,
  backgroundMethodForDev,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import type { IBackgroundMethodWithDevOnlyPassword } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { endpointsMap } from '@onekeyhq/shared/src/config/endpointsMap';
import {
  OneKeyLocalError,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import liveActivity from '@onekeyhq/shared/src/modules/LiveActivity';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import {
  buildSwapLiveActivitySnapshot,
  canAdvanceLiveActivityStatus,
  getLiveActivityStatus,
  getSwapLiveActivityOrderKey,
  isLiveActivityTerminal,
} from '@onekeyhq/shared/src/utils/liveActivityUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  ILiveActivityInstance,
  ILiveActivityMockScenario,
  ILiveActivityPushFailureFallback,
  ILiveActivitySnapshot,
  ILiveActivityStartRequest,
  ILiveActivityStatus,
  ILiveActivitySubscriptionRequest,
  ILiveActivitySubscriptionResult,
  ILiveActivitySystemStatus,
} from '@onekeyhq/shared/types/liveActivity';
import type {
  IFetchSwapTxHistoryStatusResponse,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import { settingsPersistAtom } from '../../states/jotai/atoms/settings';
import ServiceBase from '../ServiceBase';

import { getLiveActivityLocalizedStrings } from './localizedStrings';
import { createLiveActivityMockScenario } from './mockScenarios';
import {
  getDepositKey,
  isBlockedOrder,
  isReplacedDeposit,
  markBlockedOrder,
  markReplacedDeposit,
} from './replacementGuard';
import {
  createMockLiveActivitySubscriptionTransport,
  createServerLiveActivitySubscriptionTransport,
  liveActivityCleanup,
  liveActivityRemoteTracking,
} from './subscriptionTransport';

const REGISTRATION_POLL_MS = 3000;
const RETRY_POLL_MS = 15_000;
const RECONCILE_POLL_MS = 60_000;
const MAX_ICON_RETRY_MS = 15 * RECONCILE_POLL_MS;

function hasFinalContent(content: ILiveActivityInstance['content']) {
  return (
    isLiveActivityTerminal(content.status) ||
    content.failureDetail === 'refundFailed'
  );
}

// TO_SUCCESS can precede a partial fill. Only the order's own settlement
// can retire a push subscription, never the projection of a single leg.
function isSettledSwap(
  order: Pick<ISwapTxHistory, 'status' | 'extraStatus' | 'crossChainStatus'>,
  display: ILiveActivityStatus,
) {
  // A provider may confirm a refund in the details while the order still
  // says success or failure. Check the current evidence, not cached display fields.
  if (display === 'refunded')
    return getLiveActivityStatus(order) === 'refunded';
  return (
    (order.status === ESwapTxHistoryStatus.SUCCESS && display === 'done') ||
    (order.status === ESwapTxHistoryStatus.CANCELED && display === 'canceled')
  );
}

// A failed or expired order can still progress to a refund.
function canPresentAfterPushFailure(status: ILiveActivityStatus) {
  return (
    isLiveActivityTerminal(status) ||
    status === 'failed' ||
    status === 'refunding'
  );
}

function findActivityHistory(
  histories: ISwapTxHistory[],
  order: ILiveActivityInstance['order'],
) {
  return histories.find(
    (item) =>
      getSwapLiveActivityOrderKey(item) === order.orderKey &&
      item.swapInfo.orderId === order.serviceOrderId &&
      item.baseInfo.fromToken.networkId === order.networkId,
  );
}

@backgroundClass()
class ServiceLiveActivity extends ServiceBase {
  private lastStatusRevision = 0;

  private mockSequence = 0;

  private mockRevision = 0;

  private mockSnapshots = new Map<string, ILiveActivitySnapshot>();

  private mockSubscriptions = createMockLiveActivitySubscriptionTransport();

  private mockTimers = new Map<string, ReturnType<typeof setTimeout>[]>();

  private subscriptions = new Map<
    string,
    ILiveActivitySubscriptionResult & {
      orderKey: string;
      isMock: boolean;
      remote: boolean;
      lastOrderStatus: ILiveActivityStatus;
      expiresAtMs: number;
    }
  >();

  private subscribing = new Map<string, Promise<void>>();

  private presenting = new Map<
    string,
    Promise<ILiveActivitySystemStatus | undefined>
  >();

  private ordersByDeposit = new Map<string, Map<string, number>>();

  private replacementCleanups = new Set<string>();

  private privacyHalted = false;

  private changingEndpoint = false;

  private testEndpointGeneration = 0;

  private get activityHalted() {
    return this.privacyHalted || this.changingEndpoint;
  }

  private remoteAttempts = new Map<
    string,
    {
      orderKey: string;
      expiresAtMs: number;
      retryAtMs: number;
      attempts: number;
      errorCode?: number;
    }
  >();

  private unsubscribing = new Map<string, Promise<void>>();

  private fallbackChecks = new Map<string, { nextRefundCheckAtMs: number }>();

  private iconRetries = new Map<
    string,
    { retryAtMs: number; delayMs: number }
  >();

  private remoteSyncTimer?: {
    handle: ReturnType<typeof setTimeout>;
    atMs: number;
  };

  private remoteReconcile?: { nextAtMs: number; cleanupPending: boolean };

  private remoteTransport?: ReturnType<
    typeof createServerLiveActivitySubscriptionTransport
  >;

  private async getRemoteTransport() {
    if (!this.remoteTransport) {
      const client = await appApiClient.getBasicClient({
        name: EServiceEndpointEnum.Notification,
        endpoint: endpointsMap.test.notification,
      });
      this.remoteTransport =
        createServerLiveActivitySubscriptionTransport(client);
    }
    return this.remoteTransport;
  }

  private scheduleRemoteSync(delayMs: number) {
    const atMs = Date.now() + delayMs;
    if (this.activityHalted || (this.remoteSyncTimer?.atMs ?? Infinity) <= atMs)
      return;
    this.cancelRemoteSync();
    this.remoteSyncTimer = {
      atMs,
      handle: setTimeout(() => {
        this.remoteSyncTimer = undefined;
        void this.syncRemoteSubscriptions(
          delayMs !== REGISTRATION_POLL_MS,
        ).catch(() => {
          this.scheduleRemoteSync(RETRY_POLL_MS);
        });
      }, delayMs),
    };
  }

  private cancelRemoteSync() {
    clearTimeout(this.remoteSyncTimer?.handle);
    this.remoteSyncTimer = undefined;
  }

  private scheduleNextRemoteSync(
    activities: ILiveActivityInstance[],
    cleanupPending = false,
  ) {
    const now = Date.now();
    const awaitingRegistration = activities.some(
      (item) =>
        item.order.expiresAtMs > now &&
        item.pushRegistration !== 'notRequested' &&
        !this.subscriptions.has(item.activityId) &&
        !this.subscribing.has(item.activityId) &&
        item.pushRegistration !== 'failed' &&
        !hasFinalContent(item.content) &&
        (this.remoteAttempts.get(item.activityId)?.retryAtMs ?? 0) <=
          now + REGISTRATION_POLL_MS,
    );
    const hasRetry = [...this.remoteAttempts.values()].some(
      (attempt) =>
        attempt.expiresAtMs > now && Number.isFinite(attempt.retryAtMs),
    );
    const retryDelay =
      cleanupPending || hasRetry ? RETRY_POLL_MS : RECONCILE_POLL_MS;
    this.scheduleRemoteSync(
      awaitingRegistration ? REGISTRATION_POLL_MS : retryDelay,
    );
  }

  @backgroundMethod()
  async resumeRemoteSubscriptions() {
    await this.syncRemoteSubscriptions(true);
  }

  private async syncRemoteSubscriptions(forceReconcile: boolean) {
    const generation = this.testEndpointGeneration;
    if (
      this.activityHalted ||
      travelModeManager.getRuntimeEnvironmentSync().walletEffects
        .isSuppressed ||
      !(await liveActivityRemoteTracking.isReady())
    ) {
      return;
    }
    const status = await liveActivity.getStatus();
    if (this.activityHalted || generation !== this.testEndpointGeneration) {
      return;
    }
    const trackedActivities = status.activities.filter(
      (item) => !item.order.isMock || item.order.isPushTest === true,
    );
    // A pending native registration needs a fresh status, not a full cleanup scan on every read.
    const reconcileNow =
      forceReconcile ||
      !trackedActivities.length ||
      Date.now() >= (this.remoteReconcile?.nextAtMs ?? 0);
    if (reconcileNow) {
      const [reconciliation, deferredCleanup] = await Promise.allSettled([
        this.reconcile(status),
        this.flushRemoteCleanup(status),
      ]);
      if (this.activityHalted || generation !== this.testEndpointGeneration) {
        return;
      }
      const cleanupPending =
        reconciliation.status === 'rejected' ||
        deferredCleanup.status === 'rejected' ||
        deferredCleanup.value;
      this.remoteReconcile = {
        cleanupPending,
        nextAtMs:
          Date.now() + (cleanupPending ? RETRY_POLL_MS : RECONCILE_POLL_MS),
      };
    }
    const cleanupPending = this.remoteReconcile?.cleanupPending ?? false;
    void this.recoverIconUrls(trackedActivities);
    const results = await Promise.allSettled(
      trackedActivities.map(async (item) => {
        if (item.order.expiresAtMs <= Date.now()) {
          await liveActivity.end(item.order.orderKey);
        } else if (item.pushRegistration !== 'notRequested') {
          await this.syncSubscription(item);
          await this.recoverSwapStatus(item, reconcileNow);
        }
      }),
    );
    const failed = results.find((item) => item.status === 'rejected');
    if (failed) {
      defaultLogger.notification.jpush.consoleError(
        'Live Activity reconciliation failed',
        {
          errorType:
            failed.reason instanceof Error
              ? failed.reason.name
              : 'UnknownError',
        },
      );
    }
    if (
      trackedActivities.length ||
      cleanupPending ||
      this.remoteAttempts.size ||
      [...this.subscriptions.values()].some(
        (subscription) => subscription.remote,
      )
    ) {
      this.scheduleNextRemoteSync(
        trackedActivities,
        cleanupPending || !!failed,
      );
    }
  }

  private pruneReplacementState() {
    const now = Date.now();
    for (const orderKey of this.replacementCleanups) {
      if (!isBlockedOrder(orderKey)) this.replacementCleanups.delete(orderKey);
    }
    for (const [txId, orders] of this.ordersByDeposit) {
      for (const [orderKey, expiresAt] of orders) {
        if (expiresAt <= now) orders.delete(orderKey);
      }
      if (!orders.size) this.ordersByDeposit.delete(txId);
    }
  }

  private blockReplacedOrder(orderKey: string, expiresAtMs: number) {
    markBlockedOrder(orderKey, expiresAtMs);
    if (this.replacementCleanups.has(orderKey)) return;
    this.replacementCleanups.add(orderKey);
    const previous = this.presenting.get(orderKey);
    const cleanup = (async () => {
      await previous?.catch(() => undefined);
      await liveActivity.end(orderKey);
      return undefined;
    })();
    this.presenting.set(orderKey, cleanup);
    void cleanup
      .catch((error: unknown) => {
        this.replacementCleanups.delete(orderKey);
        defaultLogger.notification.jpush.consoleError(
          'Live Activity replacement cleanup failed',
          {
            errorType: error instanceof Error ? error.name : 'UnknownError',
          },
        );
      })
      .finally(() => {
        if (this.presenting.get(orderKey) === cleanup)
          this.presenting.delete(orderKey);
      });
  }

  async onSwapDepositReplaced({
    networkId,
    oldTxId,
    orderKey,
    expiresAtMs,
  }: {
    networkId: string;
    oldTxId: string;
    orderKey?: string;
    expiresAtMs?: number;
  }) {
    if (!platformEnv.isNativeIOS) return;
    this.pruneReplacementState();
    const expiresAt = Math.max(
      expiresAtMs ?? 0,
      Date.now() + 8 * 60 * 60 * 1000,
    );
    markReplacedDeposit(networkId, oldTxId, expiresAt);
    const orders = this.ordersByDeposit.get(getDepositKey(networkId, oldTxId));
    if (orders)
      for (const [key, expiry] of orders)
        this.blockReplacedOrder(key, Math.max(expiry, expiresAt));
    if (orderKey) this.blockReplacedOrder(orderKey, expiresAt);

    // A new background runtime has no in-memory order map. Recover only exact
    // deposit matches from ActivityKit; unrelated or unknown activities stay.
    if (this.activityHalted) return;
    const status = await liveActivity.getStatus();
    if (this.activityHalted) return;
    for (const activity of status.activities) {
      if (
        !activity.order.isMock &&
        activity.order.networkId === networkId &&
        activity.order.depositTxId === oldTxId
      ) {
        this.blockReplacedOrder(
          activity.order.orderKey,
          Math.max(activity.order.expiresAtMs, expiresAt),
        );
      }
    }
  }

  private async reconcile(status: ILiveActivitySystemStatus) {
    const activeIds = new Set(status.activities.map((item) => item.activityId));
    for (const id of this.fallbackChecks.keys()) {
      if (!activeIds.has(id)) this.fallbackChecks.delete(id);
    }
    for (const id of this.iconRetries.keys()) {
      if (!activeIds.has(id)) this.iconRetries.delete(id);
    }
    const activeSubscriptions = new Map(
      status.activities.map((item) => [item.activityId, item]),
    );
    for (const [activityId, subscription] of this.subscriptions) {
      const item = activeSubscriptions.get(activityId);
      if (item) subscription.lastOrderStatus = item.content.status;
    }
    const knownIds = new Set([
      ...this.subscriptions.keys(),
      ...this.remoteAttempts.keys(),
    ]);
    await Promise.all(
      [...knownIds]
        .filter((activityId) => !activeIds.has(activityId))
        .map((activityId) => this.unsubscribe(activityId)),
    );
  }

  private async flushRemoteCleanup(
    status: ILiveActivitySystemStatus,
    signal?: AbortSignal,
  ) {
    if (this.privacyHalted || (!signal && this.changingEndpoint)) return false;
    const queue = await liveActivityCleanup.read();
    const active = new Set(status.activities.map((item) => item.activityId));
    const orphaned = [...queue].filter(
      ([activityId]) => !active.has(activityId),
    );
    await Promise.all(
      orphaned
        .filter(([, entry]) => entry.retryAtMs <= Date.now())
        .map(([activityId]) => this.unsubscribe(activityId, true, signal)),
    );
    return orphaned.length > 0;
  }

  private async unsubscribe(
    activityId: string,
    previouslyRemote = false,
    signal?: AbortSignal,
  ) {
    const existing = this.unsubscribing.get(activityId);
    if (existing) return existing;
    if (this.subscribing.has(activityId)) return;
    const subscription = this.subscriptions.get(activityId);
    const attempt = this.remoteAttempts.get(activityId);
    const orderKey = subscription?.orderKey ?? attempt?.orderKey;
    if (orderKey === undefined && !previouslyRemote) return;
    const remote = subscription?.remote || !!attempt || previouslyRemote;
    const operation = (async () => {
      const latest = await liveActivity.getStatus();
      if (
        latest.activities.some((activity) => activity.activityId === activityId)
      ) {
        return;
      }
      if (
        remote &&
        (this.privacyHalted ||
          (!signal && this.changingEndpoint) ||
          signal?.aborted)
      )
        return;
      const transport = remote
        ? await this.getRemoteTransport()
        : this.mockSubscriptions;
      let reason: 'dismissed' | 'terminal' | 'expired' = 'dismissed';
      if (attempt && attempt.expiresAtMs <= Date.now()) {
        reason = 'expired';
      } else if (subscription) {
        if (subscription.expiresAtMs <= Date.now()) reason = 'expired';
        else if (isLiveActivityTerminal(subscription.lastOrderStatus))
          reason = 'terminal';
      }
      if (
        remote &&
        (!(await liveActivityRemoteTracking.isReady()) ||
          this.privacyHalted ||
          (!signal && this.changingEndpoint) ||
          signal?.aborted)
      )
        return;
      const removed = await transport.unsubscribe({
        activityId,
        orderKey: orderKey ?? '',
        reason,
        ...(signal ? { signal } : {}),
      });
      if (remote && !this.privacyHalted) {
        await liveActivityCleanup.afterUnsubscribe(activityId, removed);
      }
      if (orderKey) {
        this.mockTimers.get(orderKey)?.forEach(clearTimeout);
        this.mockTimers.delete(orderKey);
      }
      this.subscriptions.delete(activityId);
      this.remoteAttempts.delete(activityId);
    })();
    this.unsubscribing.set(activityId, operation);
    try {
      await operation;
    } finally {
      this.unsubscribing.delete(activityId);
    }
  }

  private async present(
    snapshot: ILiveActivityStartRequest,
    create: boolean,
    settlement?: ISwapTxHistory['txInfo'],
  ) {
    if (!platformEnv.isNativeIOS || this.activityHalted) {
      return;
    }
    // Even without a subscription, a successful leg alone must not end a card.
    if (
      !snapshot.order.isMock &&
      snapshot.content.status === 'done' &&
      !settlement
    )
      return;
    this.pruneReplacementState();
    const generation = this.testEndpointGeneration;
    const { orderKey, depositTxId, expiresAtMs, networkId } = snapshot.order;
    if (isBlockedOrder(orderKey) || isReplacedDeposit(networkId, depositTxId))
      return;
    const depositKey = getDepositKey(networkId, depositTxId);
    const orders =
      this.ordersByDeposit.get(depositKey) ?? new Map<string, number>();
    orders.set(orderKey, expiresAtMs);
    this.ordersByDeposit.set(depositKey, orders);
    try {
      await appLocale.isReady;
      if (
        this.activityHalted ||
        generation !== this.testEndpointGeneration ||
        isBlockedOrder(orderKey) ||
        isReplacedDeposit(networkId, depositTxId)
      )
        return;
      const previous = this.presenting.get(orderKey);
      const presentation = (async () => {
        // An update may arrive before native creation has completed.
        await previous?.catch(() => undefined);
        const canPresent = () =>
          !this.activityHalted &&
          generation === this.testEndpointGeneration &&
          !isBlockedOrder(orderKey) &&
          !isReplacedDeposit(networkId, depositTxId);
        if (!canPresent()) return undefined;
        const localizedSnapshot: ILiveActivityStartRequest = {
          ...snapshot,
          content: {
            ...snapshot.content,
            strings: getLiveActivityLocalizedStrings({
              fromNetworkName: snapshot.order.fromToken.networkName,
              toNetworkName: snapshot.order.toToken.networkName,
              updatedAtMs: snapshot.content.updatedAtMs,
            }),
          },
        };
        if (create) return liveActivity.start(localizedSnapshot);
        if (
          !snapshot.order.isMock &&
          canPresentAfterPushFailure(snapshot.content.status)
        ) {
          const currentStatus = await liveActivity.getStatus();
          const instance = currentStatus.activities.find(
            ({ order }) =>
              order.orderKey === orderKey &&
              order.networkId === networkId &&
              order.serviceOrderId === snapshot.order.serviceOrderId,
          );
          if (!instance) return undefined;
          if (instance.pushRegistration !== 'notRequested') {
            const terminalFallback:
              | ILiveActivityPushFailureFallback
              | undefined =
              settlement &&
              this.canReconcileTerminal(instance) &&
              canAdvanceLiveActivityStatus(
                instance.content.status,
                snapshot.content.status,
              ) &&
              instance.order.provider === snapshot.order.provider &&
              (instance.order.depositTxId === depositTxId ||
                instance.order.depositTxId === settlement.walletTxId)
                ? { activityId: instance.activityId, reason: 'swapTerminal' }
                : await this.getPushFailureFallback(instance);
            if (!terminalFallback || !canPresent()) return undefined;
            // The provider may have normalized the deposit tx ID since the
            // card was created. Target the identity stored on the native card.
            const result = await liveActivity.update({
              ...localizedSnapshot,
              order: instance.order,
              terminalFallback,
            });
            const subscription = this.subscriptions.get(instance.activityId);
            if (
              subscription &&
              !result.activities.some(
                (item) => item.activityId === instance.activityId,
              )
            ) {
              subscription.lastOrderStatus = snapshot.content.status;
            }
            return result;
          }
          if (!canPresent()) return undefined;
        }
        return liveActivity.update(localizedSnapshot);
      })();
      this.presenting.set(orderKey, presentation);
      let status: ILiveActivitySystemStatus | undefined;
      try {
        status = await presentation;
      } finally {
        if (this.presenting.get(orderKey) === presentation) {
          this.presenting.delete(orderKey);
        }
      }
      if (
        !status ||
        this.activityHalted ||
        generation !== this.testEndpointGeneration ||
        isBlockedOrder(orderKey) ||
        isReplacedDeposit(networkId, depositTxId)
      )
        return;
      await this.reconcile(status);
      const instance = status.activities.find(
        (activity) => activity.order.orderKey === snapshot.order.orderKey,
      );
      if (instance) {
        if (create) void this.recoverIconUrls([instance]);
        await this.syncSubscription(instance);
        if (!instance.order.isMock || instance.order.isPushTest === true) {
          this.scheduleNextRemoteSync([instance]);
        }
      }
    } catch (error) {
      defaultLogger.notification.jpush.consoleError('Live Activity failed', {
        operation: create ? 'start' : 'update',
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
    }
  }

  async prefetchSwapIcons({
    protocol,
    fromToken,
    toToken,
  }: {
    protocol: EProtocolOfExchange;
    fromToken: ISwapToken;
    toToken: ISwapToken;
  }) {
    if (
      protocol !== EProtocolOfExchange.SWAP ||
      (!fromToken.logoURI && !toToken.logoURI) ||
      ![fromToken, toToken].some(
        (token) => token.networkId === 'btc--0' && token.isNative === true,
      ) ||
      !(await this.canTrackRealActivity())
    )
      return;
    await liveActivity.prefetchIcons({
      urls: { from: fromToken.logoURI, to: toToken.logoURI },
    });
  }

  private async resolveTokenIconUrl(token: ISwapToken) {
    if (token.logoURI) return token.logoURI;
    const { networkId } = token;
    const service = this.backgroundApi.serviceToken;
    if (token.isNative === true) {
      return (
        await service.getNativeToken({
          networkId,
          accountId: '',
          tokenInfoOnly: true,
        })
      )?.logoURI;
    }
    if (!token.contractAddress) return undefined;
    return (
      await service.getToken({
        networkId,
        tokenIdOnNetwork: token.contractAddress,
        accountId: '',
        tokenInfoOnly: true,
      })
    )?.logoURI;
  }

  private async recoverIconUrls(activities: ILiveActivityInstance[]) {
    const generation = this.testEndpointGeneration;
    const now = Date.now();
    const pending = activities.filter(
      ({ activityId, order, content, needsIconUrls }) =>
        needsIconUrls &&
        !order.isMock &&
        order.expiresAtMs > now &&
        !hasFinalContent(content) &&
        (this.iconRetries.get(activityId)?.retryAtMs ?? 0) <= now,
    );
    if (!pending.length || this.activityHalted) return;
    try {
      const histories =
        this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList({
          includePendingWrites: true,
        });
      await Promise.all(
        pending.map(async ({ activityId, order }) => {
          const previous = this.iconRetries.get(activityId);
          const attempt = {
            retryAtMs: Infinity,
            delayMs: previous
              ? Math.min(previous.delayMs * 2, MAX_ICON_RETRY_MS)
              : RECONCILE_POLL_MS,
          };
          this.iconRetries.set(activityId, attempt);
          const canRecover = () =>
            !this.activityHalted &&
            generation === this.testEndpointGeneration &&
            this.iconRetries.get(activityId) === attempt &&
            order.expiresAtMs > Date.now() &&
            !isBlockedOrder(order.orderKey);
          try {
            const history = findActivityHistory(await histories, order);
            if (!history || !canRecover()) return;
            const { fromToken, toToken } = history.baseInfo;
            const [from, to] = await Promise.all([
              this.resolveTokenIconUrl(fromToken),
              this.resolveTokenIconUrl(toToken),
            ]);
            if ((from || to) && canRecover()) {
              await liveActivity.prefetchIcons({
                activityId,
                urls: { from, to },
              });
            }
          } finally {
            // Native reports disk readiness on the next status snapshot.
            attempt.retryAtMs = Date.now() + attempt.delayMs;
          }
        }),
      );
    } catch (error) {
      defaultLogger.notification.jpush.consoleError(
        'Live Activity icon recovery failed',
        {
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
      );
    }
  }

  private async postRemoteSubscription(
    request: ILiveActivitySubscriptionRequest,
    generation: number,
  ) {
    const transport = await this.getRemoteTransport();
    if (this.activityHalted || generation !== this.testEndpointGeneration)
      return;
    const { activityId, order } = request;
    await liveActivityCleanup.beforeSubscribe(activityId, order.expiresAtMs);
    if (
      !(await liveActivityRemoteTracking.isReady()) ||
      this.activityHalted ||
      generation !== this.testEndpointGeneration
    )
      return;
    this.remoteAttempts.set(activityId, {
      orderKey: order.orderKey,
      expiresAtMs: order.expiresAtMs,
      retryAtMs: 0,
      attempts: (this.remoteAttempts.get(activityId)?.attempts ?? 0) + 1,
    });
    try {
      return await transport.subscribe(request);
    } catch (error) {
      // Validation rejects this POST before insertion. A binding conflict (80010)
      // or an earlier POST may still own a subscription for this ActivityKit ID.
      if (
        error instanceof OneKeyServerApiError &&
        error.code === 80_007 &&
        !this.activityHalted &&
        generation === this.testEndpointGeneration
      ) {
        await liveActivityCleanup.validationRejected(activityId);
      }
      throw error;
    }
  }

  private async syncSubscription(instance: ILiveActivityInstance) {
    const { activityId, order, content, pushRegistration } = instance;
    if (
      this.activityHalted ||
      this.subscriptions.has(activityId) ||
      this.subscribing.has(activityId) ||
      this.unsubscribing.has(activityId) ||
      (pushRegistration !== 'notRequested' && hasFinalContent(content))
    ) {
      return;
    }
    const remote = pushRegistration !== 'notRequested';
    if (!remote && (!order.isMock || order.isPushTest === true)) return;
    const generation = this.testEndpointGeneration;
    const attempt = this.remoteAttempts.get(activityId);
    if (
      remote &&
      (pushRegistration !== 'registered' ||
        order.expiresAtMs <= Date.now() ||
        (attempt && attempt.retryAtMs > Date.now()))
    ) {
      return;
    }
    const subscribe = (async () => {
      try {
        const request: ILiveActivitySubscriptionRequest = {
          schemaVersion: 1,
          activityId,
          order,
        };
        const result = remote
          ? await this.postRemoteSubscription(request, generation)
          : await this.mockSubscriptions.subscribe(request);
        if (
          !result ||
          this.activityHalted ||
          generation !== this.testEndpointGeneration
        ) {
          return;
        }
        this.subscriptions.set(activityId, {
          ...result,
          orderKey: order.orderKey,
          isMock: order.isMock,
          remote,
          lastOrderStatus: content.status,
          expiresAtMs: order.expiresAtMs,
        });
        this.remoteAttempts.delete(activityId);
        if (remote) {
          await liveActivityCleanup.subscribed(activityId);
        }
      } catch (error) {
        const failed = this.remoteAttempts.get(activityId);
        if (failed) {
          const code =
            error instanceof OneKeyServerApiError ? error.code : undefined;
          failed.errorCode = code;
          if (code === 80_007 || code === 80_010) {
            failed.retryAtMs = Number.POSITIVE_INFINITY;
          } else {
            const backoffMs =
              code === 80_012
                ? 60_000
                : Math.min(
                    60_000,
                    3000 * 2 ** Math.min(failed.attempts - 1, 5),
                  );
            failed.retryAtMs = Date.now() + backoffMs;
          }
        }
        defaultLogger.notification.jpush.consoleError(
          'Live Activity subscription failed',
          { errorType: error instanceof Error ? error.name : 'UnknownError' },
        );
      }
    })();
    this.subscribing.set(activityId, subscribe);
    try {
      await subscribe;
    } finally {
      this.subscribing.delete(activityId);
    }
    if (!this.activityHalted) {
      await this.reconcile(await liveActivity.getStatus());
    }
  }

  private async getPushFailureFallback(
    instance: ILiveActivityInstance,
  ): Promise<ILiveActivityPushFailureFallback | undefined> {
    const { activityId, order, content, pushRegistration } = instance;
    const jpushFailed = pushRegistration === 'failed';
    const rejectedCode = this.remoteAttempts.get(activityId)?.errorCode;
    if (rejectedCode === 80_010) return undefined;
    const subscriptionRejected = rejectedCode === 80_007;
    if (
      (!jpushFailed && !subscriptionRejected) ||
      order.isMock ||
      order.expiresAtMs <= Date.now() ||
      hasFinalContent(content) ||
      this.subscriptions.has(activityId) ||
      this.subscribing.has(activityId)
    )
      return undefined;
    const queue = await liveActivityCleanup.read();
    // A previous POST can have reached Notification even if its response was lost.
    if (
      queue.has(activityId) ||
      this.subscriptions.has(activityId) ||
      this.subscribing.has(activityId)
    )
      return undefined;
    return {
      activityId,
      reason: subscriptionRejected ? 'subscriptionRejected' : 'jpushFailed',
    };
  }

  // Registration acknowledges the binding, not delivery. The native shell
  // checks the latest APNs state again inside its serialized mutation.
  private canReconcileTerminal(instance: ILiveActivityInstance) {
    const { activityId, order, content, pushRegistration } = instance;
    return (
      instance.supportsSwapTerminal &&
      !order.isMock &&
      !!order.serviceOrderId &&
      order.expiresAtMs > Date.now() &&
      !hasFinalContent(content) &&
      (this.subscriptions.get(activityId)?.remote ||
        (pushRegistration === 'pending' &&
          !this.remoteAttempts.has(activityId)))
    );
  }

  private async recoverSwapStatus(
    instance: ILiveActivityInstance,
    reconcileNow: boolean,
  ) {
    const { activityId, order } = instance;
    const generation = this.testEndpointGeneration;
    if (!reconcileNow && this.fallbackChecks.has(activityId)) return;
    const checkTerminal = reconcileNow && this.canReconcileTerminal(instance);
    if (!checkTerminal && !(await this.getPushFailureFallback(instance)))
      return;
    // Swap stops polling at settlement. Reconcile on resume and at the normal
    // cleanup interval, never on every native registration poll.
    const histories =
      await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList();
    if (
      this.activityHalted ||
      generation !== this.testEndpointGeneration ||
      order.expiresAtMs <= Date.now() ||
      isBlockedOrder(order.orderKey)
    )
      return;
    const check = this.fallbackChecks.get(activityId) ?? {
      nextRefundCheckAtMs: 0,
    };
    this.fallbackChecks.set(activityId, check);
    const history = findActivityHistory(histories, order);
    if (!history || history.sourceTxFailed) return;
    const snapshot = buildSwapLiveActivitySnapshot(history);
    if (!snapshot || !canPresentAfterPushFailure(snapshot.content.status))
      return;
    const settled = isSettledSwap(history, snapshot.content.status);
    if (checkTerminal && !settled) return;
    if (
      reconcileNow &&
      instance.content.revision !== undefined &&
      (snapshot.content.status === 'failed' ||
        snapshot.content.status === 'refunding') &&
      instance.content.status === snapshot.content.status &&
      instance.content.failureDetail === snapshot.content.failureDetail &&
      !hasFinalContent(snapshot.content)
    ) {
      const startedAtMs = Date.now();
      if (startedAtMs < check.nextRefundCheckAtMs) return;
      // A slow provider must not hold up JPush registration for another card.
      check.nextRefundCheckAtMs = Infinity;
      void this.backgroundApi.serviceSwap
        .swapHistoryStatusRunFetch(history, {
          shouldScheduleNextFetch: false,
          shouldShowToast: false,
        })
        .catch((error: unknown) => {
          defaultLogger.notification.jpush.consoleError(
            'Live Activity refund status refresh failed',
            { errorType: error instanceof Error ? error.name : 'UnknownError' },
          );
        })
        .finally(() => {
          check.nextRefundCheckAtMs = startedAtMs + RECONCILE_POLL_MS;
        });
    } else {
      await this.present(snapshot, false, settled ? history.txInfo : undefined);
    }
  }

  @backgroundMethod()
  async onSwapBroadcast(history: ISwapTxHistory) {
    if (!(await this.canTrackRealActivity())) return;
    const snapshot = buildSwapLiveActivitySnapshot(history);
    if (snapshot?.order.serviceOrderId && !hasFinalContent(snapshot.content)) {
      this.lastStatusRevision = Math.max(
        this.lastStatusRevision,
        snapshot.content.revision,
      );
      const { fromToken, toToken } = history.baseInfo;
      await this.present(
        {
          ...snapshot,
          supportsBtcReceivingPush: true,
          iconUrls:
            fromToken.logoURI || toToken.logoURI
              ? { from: fromToken.logoURI, to: toToken.logoURI }
              : undefined,
        },
        true,
      );
    }
  }

  @backgroundMethod()
  async onSwapStatus({
    history,
    status,
  }: {
    history: ISwapTxHistory;
    status: IFetchSwapTxHistoryStatusResponse;
  }) {
    if (history.sourceTxFailed || !(await this.canTrackRealActivity())) return;
    const snapshot = buildSwapLiveActivitySnapshot(history, status);
    if (snapshot) {
      const settled = isSettledSwap(
        {
          status: status.state,
          extraStatus: status.extraStatus,
          crossChainStatus: status.crossChainStatus,
        },
        snapshot.content.status,
      );
      // Keep intermediate progress under APNs control.
      if (
        !settled &&
        [...this.subscriptions.values()].some(
          (subscription) =>
            subscription.remote &&
            subscription.orderKey === snapshot.order.orderKey,
        )
      )
        return;
      snapshot.content.updatedAtMs = Date.now();
      this.lastStatusRevision = Math.max(
        snapshot.content.updatedAtMs,
        this.lastStatusRevision + 1,
      );
      snapshot.content.revision = this.lastStatusRevision;
      await this.present(snapshot, false, settled ? history.txInfo : undefined);
    }
  }

  private async canTrackRealActivity() {
    if (this.activityHalted) return false;
    const generation = this.testEndpointGeneration;
    return (
      (await liveActivityRemoteTracking.isReady()) &&
      !this.activityHalted &&
      generation === this.testEndpointGeneration
    );
  }

  @backgroundMethod()
  async getStatus() {
    const status = await liveActivity.getStatus();
    await this.reconcile(status);
    return {
      ...status,
      // Version 1 native attributes have no reliable wallet ownership field.
      activities: status.activities.map((activity) => ({
        ...activity,
        ownershipStatus: 'needsConfirmation' as const,
      })),
      subscriptions: [...this.subscriptions.entries()].map(
        ([activityId, subscription]) => ({ activityId, ...subscription }),
      ),
      lastMockOrderKey: [...this.mockSnapshots.values()].findLast(
        ({ order }) => !order.isPushTest,
      )?.order.orderKey,
      subscriptionErrors: Array.from(
        this.remoteAttempts,
        ([activityId, attempt]) => ({
          activityId,
          code: attempt.errorCode,
        }),
      ),
    };
  }

  @backgroundMethod()
  async refreshLanguage() {
    if (!platformEnv.isNativeIOS || this.activityHalted) return;
    try {
      await Promise.allSettled(this.presenting.values());
      if (this.activityHalted) return;
      const status = await liveActivity.getStatus();
      if (this.activityHalted) return;
      const updates = status.activities.map((activity) => {
        const orderKey = activity.order.orderKey;
        const { revision, updatedAtMs } = activity.content;
        const needsRevision = activity.pushRegistration === 'notRequested';
        if (
          isBlockedOrder(orderKey) ||
          (needsRevision && revision === undefined)
        )
          return Promise.resolve();
        const previous = this.presenting.get(orderKey);
        const update = (async () => {
          await previous?.catch(() => undefined);
          if (this.activityHalted || isBlockedOrder(orderKey)) return undefined;
          return liveActivity.updateStrings({
            orderKey,
            revision,
            strings: getLiveActivityLocalizedStrings({
              fromNetworkName: activity.order.fromToken.networkName,
              toNetworkName: activity.order.toToken.networkName,
              updatedAtMs,
            }),
          });
        })();
        this.presenting.set(orderKey, update);
        return update.finally(() => {
          if (this.presenting.get(orderKey) === update) {
            this.presenting.delete(orderKey);
          }
        });
      });
      await Promise.all(updates);
    } catch (error) {
      defaultLogger.notification.jpush.consoleError(
        'Live Activity language refresh failed',
        {
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
      );
    }
  }

  private async closeActivitiesForTransition({
    testOnly,
  }: {
    testOnly: boolean;
  }) {
    await Promise.allSettled(this.presenting.values());
    const ownsActivity = ({ order }: ILiveActivityInstance) =>
      !testOnly || !order.isMock || order.isPushTest === true;
    const status = await liveActivity.getStatus();
    const closing = status.activities.filter(ownsActivity);
    for (const activity of closing) {
      await liveActivity.end(activity.order.orderKey);
    }
    const remaining = await liveActivity.getStatus();
    if (remaining.activities.some(ownsActivity)) {
      throw new OneKeyLocalError('Could not close Live Activities');
    }
    await liveActivity.clearTracking();
    return { closing, remaining };
  }

  async withTestEndpointDisabled<T>(update: () => Promise<T>): Promise<T> {
    this.changingEndpoint = true;
    this.testEndpointGeneration += 1;
    this.cancelRemoteSync();
    try {
      const { closing, remaining } = await this.closeActivitiesForTransition({
        testOnly: true,
      });
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Complete what can be removed while the old test host is authorized.
        // The durable queue also covers interrupted and response-lost requests.
        await Promise.race([
          (async () => {
            for (const { activityId, order, pushRegistration } of closing) {
              if (controller.signal.aborted || this.privacyHalted) return;
              if (pushRegistration !== 'notRequested') {
                await liveActivityCleanup.trackForCleanup(
                  activityId,
                  order.expiresAtMs,
                );
              }
            }
            await this.flushRemoteCleanup(remaining, controller.signal);
          })(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 2500);
          }),
        ]);
      } catch (error) {
        defaultLogger.notification.jpush.consoleError(
          'Live Activity endpoint cleanup failed',
          { errorType: error instanceof Error ? error.name : 'UnknownError' },
        );
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
      return await update();
    } finally {
      this.changingEndpoint = false;
      if (await liveActivityRemoteTracking.isReady()) {
        this.scheduleRemoteSync(REGISTRATION_POLL_MS);
      }
    }
  }

  @backgroundMethod()
  async stopForPrivacyTransition() {
    if (!platformEnv.isNativeIOS) return;
    this.privacyHalted = true;
    this.cancelRemoteSync();
    for (const timers of this.mockTimers.values()) timers.forEach(clearTimeout);
    this.mockTimers.clear();
    await this.closeActivitiesForTransition({ testOnly: false });
  }

  @backgroundMethod()
  async resolveOrderForDeepLink({ orderKey }: { orderKey: string }) {
    if (!orderKey || orderKey.length > 256) return undefined;
    const mock = (await liveActivity.getStatus()).activities.find(
      (item) => item.order.isMock && item.order.orderKey === orderKey,
    );
    if (mock && platformEnv.isDev)
      return { source: 'mock' as const, snapshot: mock };
    const history = (
      await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList({
        includePendingWrites: true,
      })
    ).find(
      (item) =>
        getSwapLiveActivityOrderKey(item) === orderKey &&
        !!buildSwapLiveActivitySnapshot(item),
    );
    return history ? { source: 'history' as const, history } : undefined;
  }

  @backgroundMethodForDev()
  async startPushTest(_params: IBackgroundMethodWithDevOnlyPassword) {
    if (!(await liveActivityRemoteTracking.isReady())) {
      throw new OneKeyLocalError('Enable the standard test endpoint on iOS');
    }
    const { instanceId } = await settingsPersistAtom.get();
    const current = (await liveActivity.getStatus()).activities.find(
      ({ order }) => order.isPushTest,
    );
    if (current) return { instanceId };
    this.mockSequence += 1;
    const nowMs = Date.now();
    const { snapshot } = createLiveActivityMockScenario({
      scenario: 'success',
      nowMs,
      sequence: this.mockSequence,
    });
    snapshot.order.isPushTest = true;
    snapshot.order.serviceOrderId = `live-activity-test-${nowMs}-${this.mockSequence}`;
    snapshot.order.fromToken.networkId = 'btc--0';
    snapshot.order.fromToken.isNative = true;
    snapshot.order.expiresAtMs = nowMs + 60 * 60_000;
    this.mockSnapshots.set(snapshot.order.orderKey, snapshot);
    await this.present(snapshot, true);
    const activity = (await liveActivity.getStatus()).activities.find(
      ({ order }) => order.orderKey === snapshot.order.orderKey,
    );
    if (!activity) {
      this.mockSnapshots.delete(snapshot.order.orderKey);
      throw new OneKeyLocalError('Could not create the iOS push test activity');
    }
    if (
      !activity.order.isPushTest ||
      activity.pushRegistration === 'notRequested'
    ) {
      this.mockSnapshots.delete(snapshot.order.orderKey);
      await liveActivity.end(snapshot.order.orderKey);
      await this.reconcile(await liveActivity.getStatus());
      throw new OneKeyLocalError(
        'Build and reinstall the iOS App to enable Live Activity push testing',
      );
    }
    return { instanceId };
  }

  @backgroundMethodForDev()
  async startMockScenario({
    scenario,
    automatic = false,
  }: IBackgroundMethodWithDevOnlyPassword & {
    scenario: ILiveActivityMockScenario;
    automatic?: boolean;
  }) {
    this.mockSequence += 1;
    const { snapshot, states } = createLiveActivityMockScenario({
      scenario,
      nowMs: Date.now(),
      sequence: this.mockSequence,
    });
    for (const [orderKey, previous] of this.mockSnapshots) {
      if (previous.order.expiresAtMs <= Date.now())
        this.mockSnapshots.delete(orderKey);
    }
    this.mockSnapshots.set(snapshot.order.orderKey, snapshot);
    await this.present(snapshot, true);
    if (automatic && !this.privacyHalted) {
      const timers = states.slice(1).map((status, index) =>
        setTimeout(
          () => {
            void this.updateMock({
              orderKey: snapshot.order.orderKey,
              status,
            }).catch(() => undefined);
          },
          (index + 1) * 10_000,
        ),
      );
      this.mockTimers.set(snapshot.order.orderKey, timers);
    }
    return this.getStatus();
  }

  @backgroundMethodForDev()
  async replayMockScenario({
    orderKey,
    operation,
  }: IBackgroundMethodWithDevOnlyPassword & {
    orderKey: string;
    operation: 'broadcast' | 'done';
  }) {
    const snapshot = this.mockSnapshots.get(orderKey);
    if (snapshot && !snapshot.order.isPushTest) {
      this.mockRevision = Math.max(this.mockRevision + 1, Date.now());
      await this.present(
        {
          order: snapshot.order,
          content: {
            ...snapshot.content,
            status: operation === 'done' ? 'done' : snapshot.content.status,
            revision: this.mockRevision,
            updatedAtMs: Date.now(),
          },
        },
        operation === 'broadcast',
      );
    }
    return this.getStatus();
  }

  private async updateMock({
    orderKey,
    status,
  }: {
    orderKey: string;
    status: ILiveActivityStatus;
  }) {
    const systemStatus = await liveActivity.getStatus();
    const current = systemStatus.activities.find(
      (activity) =>
        activity.order.orderKey === orderKey &&
        activity.order.isMock &&
        !activity.order.isPushTest,
    );
    if (
      current &&
      canAdvanceLiveActivityStatus(current.content.status, status)
    ) {
      this.mockRevision = Math.max(
        this.mockRevision + 1,
        Date.now(),
        (current.content.revision ?? 0) + 1,
      );
      await this.present(
        {
          order: current.order,
          content: {
            status,
            revision: this.mockRevision,
            updatedAtMs: Date.now(),
          },
        },
        false,
      );
    }
  }

  @backgroundMethodForDev()
  async updateMockScenario({
    orderKey,
    status,
  }: IBackgroundMethodWithDevOnlyPassword & {
    orderKey: string;
    status: ILiveActivityStatus;
  }) {
    this.mockTimers.get(orderKey)?.forEach(clearTimeout);
    this.mockTimers.delete(orderKey);
    await this.updateMock({ orderKey, status });
    return this.getStatus();
  }

  @backgroundMethodForDev()
  async clearMockScenarios(_: IBackgroundMethodWithDevOnlyPassword) {
    for (const timers of this.mockTimers.values()) timers.forEach(clearTimeout);
    this.mockTimers.clear();
    this.mockSnapshots.clear();
    const status = await liveActivity.getStatus();
    for (const activity of status.activities.filter(
      (item) => item.order.isMock,
    )) {
      this.mockTimers.get(activity.order.orderKey)?.forEach(clearTimeout);
      this.mockTimers.delete(activity.order.orderKey);
      await liveActivity.end(activity.order.orderKey);
    }
    return this.getStatus();
  }
}

export default ServiceLiveActivity;
