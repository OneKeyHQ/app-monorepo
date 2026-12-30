import { useRef } from 'react';

import { BigNumber } from 'bignumber.js';
import { isEqual, isNil } from 'lodash';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ContextJotaiActionsBase } from '@onekeyhq/kit/src/states/jotai/utils/ContextJotaiActionsBase';
import { getOrderBookTickPriceBand } from '@onekeyhq/kit/src/views/Perp/components/OrderBook/tickSizeUtils';
import { readPerpsMarketSnapshot } from '@onekeyhq/kit/src/views/Perp/utils/perpsCachedData';
import { isPerpsOrderFormDataOfInstrument } from '@onekeyhq/kit/src/views/Perp/utils/perpsMarketDataFreshness';
import { buildPerpsAssetCtxsByDexFromAllDexsSnapshot } from '@onekeyhq/kit/src/views/Perp/utils/tokenSelectorInitialListCache';
import {
  appIsLocked,
  perpsActiveAccountAtom,
  perpsActiveAccountStatusAtom,
  perpsActiveAssetAtom,
  perpsActiveAssetCtxAtom,
  perpsActiveAssetDataAtom,
  perpsActiveOrderBookOptionsAtom,
  perpsCommonConfigPersistAtom,
  perpsDepositOrderAtom,
  perpsTradingPreferencesAtom,
  spotActiveAssetAtom,
  spotActiveAssetCtxAtom,
  spotActiveOpenOrdersAtom,
  spotAssetCtxsMapAtom,
  spotBalancesAtom,
  tradingModeAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IPerpsActiveOrderBookOptionsAtom,
  IPerpsOrderSigner,
  ISpotActiveAssetCtxAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import { makeTimeoutPromise } from '@onekeyhq/shared/src/background/backgroundUtils';
import { PERPS_FILTERED_LEDGER_TYPES } from '@onekeyhq/shared/src/consts/perp';
import {
  PERPS_L2_BOOK_SNAPSHOT_CACHE_WRITE_INTERVAL_MS,
  PERPS_L2_BOOK_SWR_CACHE_MAX_AGE_MS,
} from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { normalizeErrorProps } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { redactErrorMessageForLocalLog } from '@onekeyhq/shared/src/logger/utils/redactErrorMessage';
import {
  markPerpsColdStartPerf,
  markPerpsColdStartPerfOnce,
} from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { getCurrentVisibilityState } from '@onekeyhq/shared/src/utils/appVisibility';
import { memoFn } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  getReduceOnlyOrderGuardError,
  getReduceOnlyPositionMaxSize,
  getReduceOnlyPositionSnapshotError,
  getScaleOrderReferencePrice,
  getScaleOrderSizeSkew,
} from '@onekeyhq/shared/src/utils/hyperliquidScaleOrderUtils';
import {
  TWAP_MAX_DURATION_MINUTES,
  TWAP_MIN_DURATION_MINUTES,
  TWAP_MIN_ORDER_NOTIONAL,
  isTwapTotalNotionalValid,
  isValidTwapDuration,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import {
  getPerpsOrderBookTickOptionWithCache,
  getPerpsOrderBookTickOptionsWithCache,
  setPerpsOrderBookTickOptionsCache,
} from '@onekeyhq/shared/src/utils/perpsOrderBookTickOptionsCache';
import {
  getPerpsChaseOrderAmendKind,
  getPerpsOrderAmendKind,
} from '@onekeyhq/shared/src/utils/perpsTpSlUtils';
import {
  computeMaxTradeSize,
  formatPriceToSignificantDigits,
  formatSpotAssetCtx,
  getTriggerEffectivePrice,
  getValidPerpsPrice,
  inferTpsl,
  isSpotInstrument,
  resolveTradingSize,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import {
  getPerpsL2BookSnapshotCacheKeys,
  swrCacheUtils,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IPerpsAssetPosition,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';
import { SUB_DEX_LIST } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type * as HL from '@onekeyhq/shared/types/hyperliquid/sdk';
import {
  EPerpsSizeInputMode,
  ETriggerOrderType,
  type IL2BookOptions,
  type IOrderCloseParams,
  type IOrderOpenParams,
  type IPerpOrderBookTickOptionPersist,
  type IPerpsPositionSession,
  type IPerpsTradeAnalyticsContext,
  type IPerpsTradingUiMode,
  type IPlaceOrderByCoinParams,
  type IWithdrawParams,
} from '@onekeyhq/shared/types/hyperliquid/types';

import {
  activeTradeInstrumentAtom,
  bboAtom,
  confirmedTradeInstrumentAtom,
  connectionStateAtom,
  contextAtomMethod,
  effectiveOrderBookTickOptionsAtom,
  emptyPerpsPositions,
  getPerpsPositionSession,
  isCurrentPerpsPositionSession,
  isSamePerpsPositionSession,
  l2BookAtom,
  limitPriceSeedAtom,
  openTokenSelectorsAtom,
  orderBookTickOptionsAtom,
  orderBookTickPriceAtom,
  orderFormBeforeSwitchAtom,
  perpsActiveOpenOrdersAtom,
  perpsActivePositionAtom,
  perpsActiveTwapOrdersAtom,
  perpsAllAssetCtxsAtom,
  perpsAllMidsAtom,
  perpsL2BookColdCacheAtom,
  perpsLedgerUpdatesAtom,
  perpsResumeSnapshotAtom,
  perpsTwapHistoryAtom,
  perpsTwapSliceFillsAtom,
  subscriptionActiveAtom,
  tradeRouteViewStateAtom,
  tradingFormAtom,
  tradingFormEnvAtom,
  tradingLoadingAtom,
  unsettledAssetChangeRequestIdsAtom,
} from './atoms';
import { EActionType, formatErrorKind, withToast } from './utils';
import {
  createPerpsAccountCleanupFilter,
  normalizePerpsAccountAddress,
} from './utils/accountSwitchCleanup';
import {
  filterCanceledOpenOrders,
  getActivePerpsPositions,
  isPerpOpenOrder,
  shouldResetOpenOrdersForAccount,
  sortActivePerpsPositions,
} from './utils/coldStartMergeUtils';
import {
  getPerpsActiveAccountChangedMessage,
  getPerpsOrderChangedMessage,
  getPerpsOrderNoLongerEligibleForChaseMessage,
  getPerpsPositionOrAccountChangedMessage,
  getPerpsTargetMarketDataChangedMessage,
  getPerpsTokenInfoNotFoundMessage,
  getPerpsTradingNotEnabledMessage,
} from './utils/config';
import {
  captureSubscriptionRecoveryProof,
  isTradeInstrumentLoaded,
  publishLatestOrderBookOptions,
  recoverSubscriptionsWithProof,
  shouldSyncSubscriptionsAfterInstrumentChange,
} from './utils/instrumentSwitch';
import {
  shouldClearPerpsMarketDataForInstrument,
  shouldUpdatePerpsBbo,
  shouldUpdatePerpsL2Book,
  shouldWritePerpsL2BookColdCacheTarget,
  upsertPerpsL2BookColdCacheTarget,
  withPerpsBboLocalReceivedAt,
  withPerpsL2BookLocalReceivedAt,
} from './utils/l2BookUtils';

import type {
  IActiveTradeInstrument,
  IPerpsActiveOpenOrdersAtom,
  IPerpsActiveTwapOrder,
  ITradeRouteViewState,
  ITradingFormData,
} from './atoms';
import type {
  ISubscriptionRecoveryProof,
  ISubscriptionRecoveryProofSource,
} from './utils/instrumentSwitch';

type IChStateLite = {
  assetPositions?: HL.IPerpsAssetPosition[];
};

type IChPositionLite = HL.IPerpsAssetPosition;
type IAccountModeAbstraction = 'unifiedAccount' | 'portfolioMargin';
type IRunEnableTradingFlow = () => Promise<unknown>;

const MAX_LEDGER_UPDATES = 200;
// More switches than this without one landing or being put back do not
// happen by hand.
const UNSETTLED_ASSET_CHANGE_REQUESTS_KEPT = 16;
const ACCOUNT_MODE_USER_WALLET_TIMEOUT_MS = platformEnv.isNative
  ? 60_000
  : 15_000;
const TWAP_SLICE_FILLS_MAX_COUNT = 2000;

const setAbstractionWithUserWalletTimeout = makeTimeoutPromise<
  void,
  {
    abstraction: IAccountModeAbstraction;
    userAccountId: string;
    userAddress: string;
  }
>({
  asyncFunc: (params) =>
    backgroundApiProxy.serviceHyperliquidExchange.setAbstractionWithUserWallet(
      params,
    ),
  timeout: ACCOUNT_MODE_USER_WALLET_TIMEOUT_MS,
  timeoutRejectError: new OneKeyLocalError(
    'Wallet did not respond. Please reconnect your wallet and try again.',
  ),
});

type ITwapHistoryLoadResult =
  | {
      ok: true;
      data: HL.ITwapHistoryRecord[];
    }
  | {
      ok: false;
    };

type ITwapSliceFillsLoadResult =
  | {
      ok: true;
      data: HL.ITwapSliceFill[];
    }
  | {
      ok: false;
    };

type ITwapDataLoadPromises = {
  webData2Promise: Promise<
    Pick<HL.IWsWebData2, 'user' | 'twapStates'> | undefined
  >;
  historyPromise: Promise<ITwapHistoryLoadResult>;
  fillsPromise: Promise<ITwapSliceFillsLoadResult>;
};

// Read this page's selection before any asynchronous pricing or order lookup.
// Another extension page may already have switched the background signer.
function getOrderSigner(): IPerpsOrderSigner | undefined {
  const { accountId } = jotaiDefaultStore.get(perpsActiveAccountAtom.atom());
  const mode = jotaiDefaultStore.get(perpsActiveAccountStatusAtom.atom())
    .details?.signingMode;
  return accountId && mode ? { accountId, mode } : undefined;
}

function captureOrderSigner(): IPerpsOrderSigner {
  const signer = getOrderSigner();
  if (!signer) {
    throw new OneKeyLocalError(getPerpsActiveAccountChangedMessage());
  }
  return signer;
}

// Only the submitted snapshot has a reviewed size. Keep slider mode so the
// order still checks the owner of the live capacity before using it.
type IOrderFormData = ITradingFormData & { reviewedSize?: string };

function resolveOrderSize(
  form: IOrderFormData,
  context: Omit<Parameters<typeof computeMaxTradeSize>[0], 'side'> & {
    spot?: IActiveTradeInstrument;
  },
) {
  const { side, sizeInputMode, sizePercent, reviewedSize } = form;
  const { spot } = context;
  if (
    sizeInputMode !== EPerpsSizeInputMode.SLIDER ||
    reviewedSize === undefined
  ) {
    return resolveTradingSize({
      ...context,
      // Spot limits in the form are already expressed in base tokens.
      maxSize: spot
        ? context.maxTradeSzs?.[side === 'long' ? 0 : 1]
        : context.maxSize,
      side,
      sizeInputMode,
      manualSize: form.size,
      sizePercent,
    });
  }

  const size = new BigNumber(reviewedSize);
  let maxSize: BigNumber;
  if (spot) {
    // The base balance is already in tokens. Only a buy converts quote to base.
    const universe = spot.mode === 'spot' ? spot.universe : undefined;
    const buy = side === 'long';
    const coin = buy ? universe?.quoteName : universe?.baseName;
    const { balances } = jotaiDefaultStore.get(spotBalancesAtom.atom());
    const balance = balances.find((item) => item.coin === coin);
    const available = new BigNumber(balance?.total ?? 0).minus(
      balance?.hold ?? 0,
    );
    maxSize = buy ? available.dividedBy(context.price || 0) : available;
  } else {
    maxSize = computeMaxTradeSize({ ...context, side });
  }
  if (
    !size.isFinite() ||
    !size.gt(0) ||
    !maxSize.isFinite() ||
    !size.lte(maxSize)
  ) {
    throw new OneKeyLocalError(getPerpsTargetMarketDataChangedMessage());
  }
  return reviewedSize;
}

function resolveSubmittedSize(
  form: IOrderFormData,
  {
    openingPerp,
    capacityMarkPrice,
    ...context
  }: Omit<Parameters<typeof computeMaxTradeSize>[0], 'side'> & {
    openingPerp: boolean;
    spot?: IActiveTradeInstrument;
    capacityMarkPrice?: string;
  },
) {
  const reviewed =
    form.sizeInputMode === EPerpsSizeInputMode.SLIDER &&
    form.reviewedSize !== undefined;
  const size = resolveOrderSize(
    form,
    reviewed && !context.spot && capacityMarkPrice !== undefined
      ? { ...context, markPrice: capacityMarkPrice }
      : context,
  );
  return openingPerp && reviewed ? { size, fromPerpSlider: true } : { size };
}

function resolveSubmitOrderTradeInstrument({
  activeTradeInstrument,
  assetId,
}: {
  activeTradeInstrument: IActiveTradeInstrument;
  assetId: number;
}) {
  if (
    typeof activeTradeInstrument.assetId === 'number' &&
    activeTradeInstrument.assetId === assetId
  ) {
    return activeTradeInstrument;
  }
  return undefined;
}

function hasAnyAssetCtxs(ctxsByDex: HL.IPerpsAssetCtx[][] | undefined) {
  return Boolean(ctxsByDex?.some((ctxs) => ctxs?.length > 0));
}

function getLedgerUpdateKey(update: HL.IUserNonFundingLedgerUpdate): string {
  return (
    update.hash ||
    `${update.time}:${update.delta.type}:${JSON.stringify(update.delta)}`
  );
}

function hasL2BookCacheableLevels(data: HL.IBook | undefined) {
  return Boolean(data?.levels?.[0]?.length && data?.levels?.[1]?.length);
}

function sortAndLimitLedgerUpdates(
  updates: HL.IUserNonFundingLedgerUpdate[],
): HL.IUserNonFundingLedgerUpdate[] {
  return updates
    .toSorted((a, b) => b.time - a.time)
    .slice(0, MAX_LEDGER_UPDATES);
}

function mergeLedgerUpdates(
  incomingUpdates: HL.IUserNonFundingLedgerUpdate[],
  existingUpdates: HL.IUserNonFundingLedgerUpdate[],
): HL.IUserNonFundingLedgerUpdate[] {
  const seenKeys = new Set<string>();
  const mergedUpdates: HL.IUserNonFundingLedgerUpdate[] = [];

  for (const update of [...incomingUpdates, ...existingUpdates]) {
    const key = getLedgerUpdateKey(update);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      mergedUpdates.push(update);
    }
  }

  return sortAndLimitLedgerUpdates(mergedUpdates);
}

function buildTwapOrdersByCoinMap(
  orders: IPerpsActiveTwapOrder[],
): Record<string, IPerpsActiveTwapOrder[]> {
  return orders.reduce<Record<string, IPerpsActiveTwapOrder[]>>(
    (acc, order) => {
      if (!acc[order.state.coin]) {
        acc[order.state.coin] = [];
      }
      acc[order.state.coin].push(order);
      return acc;
    },
    {},
  );
}

function sortTwapOrders(
  orders: IPerpsActiveTwapOrder[],
): IPerpsActiveTwapOrder[] {
  return orders.toSorted(
    (a, b) => b.state.timestamp - a.state.timestamp || b.twapId - a.twapId,
  );
}

function getTwapHistoryKey(record: HL.ITwapHistoryRecord): string {
  return `${record.twapId ?? 'unknown'}:${record.time}:${record.state.coin}`;
}

function sortAndDedupeTwapHistory(
  records: HL.ITwapHistoryRecord[],
): HL.ITwapHistoryRecord[] {
  const map = new Map<string, HL.ITwapHistoryRecord>();
  for (const record of records) {
    map.set(getTwapHistoryKey(record), record);
  }
  return Array.from(map.values()).toSorted(
    (a, b) => b.time - a.time || (b.twapId ?? 0) - (a.twapId ?? 0),
  );
}

function getTwapSliceFillKey(record: HL.ITwapSliceFill): string {
  const { fill } = record;
  if (typeof fill.tid === 'number') {
    return `tid:${fill.tid}:${record.twapId}`;
  }
  return `${record.twapId}:${fill.hash}:${fill.oid}:${fill.time}:${fill.coin}:${fill.side}:${fill.px}:${fill.sz}`;
}

function sortAndDedupeTwapSliceFills(
  records: HL.ITwapSliceFill[],
): HL.ITwapSliceFill[] {
  const map = new Map<string, HL.ITwapSliceFill>();
  for (const record of records) {
    map.set(getTwapSliceFillKey(record), record);
  }
  return Array.from(map.values())
    .toSorted(
      (a, b) =>
        b.fill.time - a.fill.time ||
        (b.fill.tid ?? 0) - (a.fill.tid ?? 0) ||
        b.twapId - a.twapId,
    )
    .slice(0, TWAP_SLICE_FILLS_MAX_COUNT);
}

async function clearMatchedDepositOrders(
  updates: HL.IUserNonFundingLedgerUpdate[],
) {
  const depositUpdates = updates.filter(
    (update) =>
      update.delta.type === 'deposit' ||
      (update.delta.type as string) === 'send',
  );
  if (depositUpdates.length === 0) {
    return;
  }

  const perpDepositOrder = await perpsDepositOrderAtom.get();
  const pendingOrders = perpDepositOrder.orders.filter(
    (order) => order.toTxId && !order.keepForHistoryConfirmation,
  );
  if (pendingOrders.length === 0) {
    return;
  }

  const matchedOrderIds = new Set<string>();
  for (const depositUpdate of depositUpdates) {
    const matchedOrder = pendingOrders.find(
      (order) => order.toTxId === depositUpdate.hash,
    );

    if (matchedOrder) {
      matchedOrderIds.add(matchedOrder.fromTxId);
    }
  }

  if (matchedOrderIds.size > 0) {
    await perpsDepositOrderAtom.set((prev) => ({
      ...prev,
      orders: prev.orders.filter(
        (order) => !matchedOrderIds.has(order.fromTxId),
      ),
    }));
  }
}

// Account pushes (webData2 / clearinghouse / openOrders) arrive every block and
// usually carry the same orders or positions as before. Rewriting the atom with
// a structurally equal value still changes its reference and re-renders every
// subscriber, so skip writes whose content did not change.
function isSameAccountScopedList<T>(
  prev: { accountAddress?: string | null } | undefined,
  prevList: T[] | undefined,
  nextAccountAddress: string,
  nextList: T[],
): boolean {
  return (
    normalizePerpsAccountAddress(prev?.accountAddress) === nextAccountAddress &&
    isEqual(prevList, nextList)
  );
}

class ContextJotaiActionsHyperliquid extends ContextJotaiActionsBase {
  private orderBookTickOptionsLoaded = false;

  private canceledOrderIds = new Set<number>();

  private canceledTwapIds = new Set<number>();

  private openOrdersByDexCache = new Map<string, HL.IPerpsFrontendOrder[]>();

  private openOrdersCacheAccountAddress: string | undefined;

  private activeAccountChangeRequestId = 0;

  private activeInstrumentChangeRequestId = 0;

  // Every switch asked for, also a spot pick still looking up its token. The
  // newest one asked wins, but a pick owns the page only once it begins, so
  // one turned down on lookup never cuts short the switch on its way.
  private activeInstrumentSwitchAskId = 0;

  private pendingSpotInstrumentLookupId: number | undefined;

  // The service's request for the page's latest switch, which the switches
  // of every page share: while it is the service's current one, this page
  // holds the market. Kept from the moment it is asked for, so that what the
  // page publishes meanwhile waits for its id.
  private assetChangeRequest: Promise<number | undefined> | undefined;
  private activeInstrumentChangeTarget:
    | Pick<IActiveTradeInstrument, 'mode' | 'coin'>
    | undefined;

  private pendingPerpChange:
    | { requestId: number; settled: Promise<void> }
    | undefined;

  private loadTwapDataRequestId = 0;

  private ledgerRequestId = 0;

  private loadTwapDataInFlightByAccount = new Map<
    string,
    ITwapDataLoadPromises
  >();

  private askActiveInstrumentSwitch(): number {
    this.activeInstrumentSwitchAskId += 1;
    return this.activeInstrumentSwitchAskId;
  }

  private beginActiveInstrumentChange(
    target: Pick<IActiveTradeInstrument, 'mode' | 'coin'>,
  ): number {
    this.askActiveInstrumentSwitch();
    this.pendingSpotInstrumentLookupId = undefined;
    this.activeInstrumentChangeRequestId += 1;
    this.activeInstrumentChangeTarget = target;
    return this.activeInstrumentChangeRequestId;
  }

  private isLatestActiveInstrumentChange(requestId: number): boolean {
    return requestId === this.activeInstrumentChangeRequestId;
  }

  // Cuts short the change on its way in the service, and takes the request
  // id every write of this switch to the shared market goes by.
  private beginAssetChangeRequest(): Promise<number> {
    const request =
      backgroundApiProxy.serviceHyperliquid.cancelPendingActiveAssetChange();
    this.assetChangeRequest = request.catch(() => undefined);
    return request;
  }

  /**
   * Publishes what the order book subscription is for from the token on the
   * page, e.g. as its tick size changes. The service takes it only while the
   * page's latest switch holds the market, or for the token the market is on:
   * a page another one took the market from, e.g. an extension tab, would
   * stop that page's subscriptions with a token of its own.
   */
  publishOrderBookOptions = contextAtomMethod(
    async (
      _get,
      _set,
      options: NonNullable<IPerpsActiveOrderBookOptionsAtom>,
    ): Promise<boolean> => {
      const requestId = await this.assetChangeRequest;
      return backgroundApiProxy.serviceHyperliquid.setActiveOrderBookOptions({
        requestId,
        options,
      });
    },
  );

  captureActiveInstrumentChangeGuard(
    expectedTarget?: Pick<IActiveTradeInstrument, 'mode' | 'coin'>,
  ): () => boolean {
    const requestId = this.activeInstrumentChangeRequestId;
    // Initial page hydration may start another request for the same target.
    return () =>
      this.isLatestActiveInstrumentChange(requestId) ||
      Boolean(
        expectedTarget &&
        this.activeInstrumentChangeTarget?.mode === expectedTarget.mode &&
        this.activeInstrumentChangeTarget.coin === expectedTarget.coin,
      );
  }

  private filterCanceledTwapOrders(
    orders: IPerpsActiveTwapOrder[],
  ): IPerpsActiveTwapOrder[] {
    return orders.filter((order) => !this.canceledTwapIds.has(order.twapId));
  }

  private getTwapDataLoadPromises(
    accountAddress: string,
  ): ITwapDataLoadPromises {
    const inFlight = this.loadTwapDataInFlightByAccount.get(accountAddress);
    if (inFlight) {
      return inFlight;
    }

    const promises = this.fetchTwapData(accountAddress);
    void Promise.all([
      promises.webData2Promise,
      promises.historyPromise,
      promises.fillsPromise,
    ]).finally(() => {
      if (this.loadTwapDataInFlightByAccount.get(accountAddress) === promises) {
        this.loadTwapDataInFlightByAccount.delete(accountAddress);
      }
    });
    this.loadTwapDataInFlightByAccount.set(accountAddress, promises);
    return promises;
  }

  private fetchTwapData(accountAddress: string): ITwapDataLoadPromises {
    return {
      webData2Promise: backgroundApiProxy.serviceHyperliquid
        .getTwapStates({
          user: accountAddress as HL.IHex,
        })
        .catch(() => undefined),
      historyPromise: backgroundApiProxy.serviceHyperliquid
        .getTwapHistory({
          user: accountAddress as HL.IHex,
        })
        .then((history) => ({
          ok: true as const,
          data: history,
        }))
        .catch(() => ({
          ok: false as const,
        })),
      fillsPromise: backgroundApiProxy.serviceHyperliquid
        .getUserTwapSliceFills({
          user: accountAddress as HL.IHex,
        })
        .then((fills) => ({
          ok: true as const,
          data: fills,
        }))
        .catch(() => ({
          ok: false as const,
        })),
    };
  }

  private async waitForActiveInstrumentChangeSettle(
    requestId: number,
  ): Promise<boolean> {
    return this.isLatestActiveInstrumentChange(requestId);
  }

  private async syncSubscriptionsAfterInstrumentChange(params: {
    instrument: IActiveTradeInstrument;
    orderBookTickOptions: Record<string, IPerpOrderBookTickOptionPersist>;
    requestId: number;
    /** The service's request id for the switch, shared across pages. */
    assetChangeRequestId: number;
    viewState: ITradeRouteViewState;
    subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
    reconcileAfterMetadataHydration?: boolean;
  }): Promise<void> {
    if (!this.isLatestActiveInstrumentChange(params.requestId)) {
      return;
    }

    // Unconditional: the BG reconcile aborts every channel while this atom
    // still names the previous coin, so gating the publish on route focus
    // stranded context-less switches (notification / banner / tray).
    const stored = getPerpsOrderBookTickOptionsWithCache(
      params.orderBookTickOptions,
    )[params.instrument.coin];
    const nextOrderBookOptions = {
      coin: params.instrument.coin,
      assetId: params.instrument.assetId,
      nSigFigs: stored?.nSigFigs ?? null,
      mantissa: stored?.mantissa ?? null,
    };
    const isLatest = await publishLatestOrderBookOptions({
      read: () => perpsActiveOrderBookOptionsAtom.get(),
      // The service takes it only while this switch holds the market: one
      // begun since on another page, e.g. an extension tab, has its own.
      write: async (value) => {
        await backgroundApiProxy.serviceHyperliquid.setActiveOrderBookOptions({
          requestId: params.assetChangeRequestId,
          options: value,
        });
      },
      next: nextOrderBookOptions,
      isLatest: () => this.isLatestActiveInstrumentChange(params.requestId),
    });
    if (!isLatest) {
      return;
    }

    // Best-effort saving only: extension and native reconcile off the atom
    // watcher regardless. Desktop and web have no watcher, so this is their
    // only gate.
    if (
      !params.reconcileAfterMetadataHydration &&
      !shouldSyncSubscriptionsAfterInstrumentChange({
        viewState: params.viewState,
        recoveryProof: params.subscriptionRecoveryProof,
      })
    ) {
      return;
    }

    try {
      if (params.subscriptionRecoveryProof) {
        const recovered =
          await backgroundApiProxy.serviceHyperliquidSubscription.recoverSubscriptionsAfterLivenessProof(
            {
              disabledCount: params.subscriptionRecoveryProof.disabledCount,
              switchingToCoin: params.instrument.coin,
            },
          );
        if (recovered) {
          return;
        }
        // A rejected proof only means it went stale; the handler may have
        // been re-enabled meanwhile, so fall back to the normal reconcile.
      }
      await backgroundApiProxy.serviceHyperliquidSubscription.updateSubscriptions();
    } catch (error) {
      console.error(
        '[HyperliquidActions.syncSubscriptionsAfterInstrumentChange] Failed to update subscriptions:',
        error,
      );
    }
  }

  private async findChartOrder(
    get: (
      atom: ReturnType<typeof perpsActiveOpenOrdersAtom>,
    ) => IPerpsActiveOpenOrdersAtom,
    oid: number,
    expectedAccountAddress?: string,
  ): Promise<HL.IPerpsFrontendOrder | undefined> {
    const activeAccount = await perpsActiveAccountAtom.get();
    const activeAccountAddress = normalizePerpsAccountAddress(
      activeAccount?.accountAddress,
    );
    if (
      expectedAccountAddress !== undefined &&
      activeAccountAddress !==
        normalizePerpsAccountAddress(expectedAccountAddress)
    ) {
      throw new OneKeyLocalError(getPerpsActiveAccountChangedMessage());
    }
    if (!activeAccountAddress) {
      return undefined;
    }
    const activeOpenOrdersState = get(perpsActiveOpenOrdersAtom());
    const isPerpsOpenOrdersScoped =
      normalizePerpsAccountAddress(activeOpenOrdersState.accountAddress) ===
      activeAccountAddress;
    if (isPerpsOpenOrdersScoped) {
      const perpOrder = activeOpenOrdersState.openOrders.find(
        (order) => order.oid === oid,
      );
      if (perpOrder) {
        return perpOrder;
      }
    }

    const { openOrders: spotOpenOrders, accountAddress: spotAccountAddress } =
      await spotActiveOpenOrdersAtom.get();
    const isLiveSpotOrdersScoped =
      normalizePerpsAccountAddress(spotAccountAddress) === activeAccountAddress;
    if (isLiveSpotOrdersScoped) {
      const spotOrder = spotOpenOrders.find((order) => order.oid === oid);
      if (spotOrder) {
        return spotOrder;
      }
    }

    return undefined;
  }

  private buildOpenOrdersByCoinMap(
    openOrders: HL.IPerpsFrontendOrder[],
    prevMap?: Record<string, HL.IPerpsFrontendOrder[]>,
  ) {
    const grouped = openOrders.reduce<Record<string, HL.IPerpsFrontendOrder[]>>(
      (acc, order) => {
        if (!acc[order.coin]) {
          acc[order.coin] = [];
        }
        acc[order.coin].push(order);
        return acc;
      },
      {},
    );

    if (!prevMap) {
      return grouped;
    }

    Object.keys(grouped).forEach((coin) => {
      const prevList = prevMap[coin];
      const nextList = grouped[coin];

      if (!prevList || prevList.length !== nextList.length) {
        return;
      }

      let isSame = true;
      for (let i = 0; i < nextList.length; i += 1) {
        const prev = prevList[i];
        const next = nextList[i];

        if (
          prev.oid !== next.oid ||
          prev.sz !== next.sz ||
          prev.limitPx !== next.limitPx ||
          prev.triggerPx !== next.triggerPx
        ) {
          isSame = false;
          break;
        }
      }

      if (isSame) {
        grouped[coin] = prevList;
      }
    });

    return grouped;
  }

  private resetOpenOrdersByDexCache() {
    this.openOrdersByDexCache.clear();
    this.openOrdersCacheAccountAddress = undefined;
  }

  private ensureOpenOrdersCacheAccount(accountAddress: string | undefined) {
    if (this.openOrdersCacheAccountAddress !== accountAddress) {
      this.openOrdersByDexCache.clear();
      this.openOrdersCacheAccountAddress = accountAddress;
    }
  }

  updateAllMids = contextAtomMethod((_, set, data: HL.IWsAllMids) => {
    markPerpsColdStartPerfOnce('atom_set_all_mids_first', {
      midsCount: Object.keys(data?.mids ?? {}).length,
    });
    set(perpsAllMidsAtom(), data);
  });

  allAssetCtxsRequiredNumber = 0;

  markAllAssetCtxsRequired = contextAtomMethod((_, _set) => {
    this.allAssetCtxsRequiredNumber += 1;
  });

  markAllAssetCtxsNotRequired = contextAtomMethod((_, _set) => {
    this.allAssetCtxsRequiredNumber -= 1;
    if (this.allAssetCtxsRequiredNumber <= 0) {
      this.allAssetCtxsRequiredNumber = 0;
    }
  });

  updateAllAssetCtxs = contextAtomMethod((_, set, data: HL.IWsWebData2) => {
    if (this.allAssetCtxsRequiredNumber <= 0) {
      // skip update if not required for better performance
      markPerpsColdStartPerfOnce('atom_set_web_data2_asset_ctxs_skipped_first');
      return;
    }
    // just save raw ctxs here
    // use usePerpsAssetCtx() for single asset ctx with ctx formatted
    markPerpsColdStartPerfOnce('atom_set_web_data2_asset_ctxs_first', {
      ctxCount: data.assetCtxs?.length ?? 0,
    });
    set(perpsAllAssetCtxsAtom(), {
      assetCtxsByDex: [data.assetCtxs || []],
    });
  });

  updateWebData2 = contextAtomMethod(async (get, set, data: HL.IWsWebData2) => {
    this.updateAllAssetCtxs.call(set, data);

    const activeAccount = await perpsActiveAccountAtom.get();
    const dataUser = normalizePerpsAccountAddress(data?.user);
    const activeAccountAddress = normalizePerpsAccountAddress(
      activeAccount?.accountAddress,
    );

    if (!dataUser) {
      return;
    }
    if (activeAccountAddress && activeAccountAddress === dataUser) {
      // Update active positions from webData2
      if (data?.clearinghouseState && getPerpsPositionSession() === undefined) {
        const positions = data.clearinghouseState.assetPositions || [];
        const activePositions = sortActivePerpsPositions(
          getActivePerpsPositions(positions),
        );

        const prevPositionState = get(perpsActivePositionAtom());
        if (
          prevPositionState.positionSession !== undefined ||
          !isSameAccountScopedList(
            prevPositionState,
            prevPositionState.activePositions,
            activeAccountAddress,
            activePositions,
          )
        ) {
          set(perpsActivePositionAtom(), {
            accountAddress: activeAccountAddress,
            activePositions,
          });
        }
      }

      if (Array.isArray(data?.openOrders)) {
        const prevOpenOrdersState = get(perpsActiveOpenOrdersAtom());
        const allOrders = data.openOrders.filter(
          (order) => !this.canceledOrderIds.has(order.oid),
        );
        const perpOrders = allOrders.filter(isPerpOpenOrder);
        const spotOrders = allOrders.filter((order) =>
          isSpotInstrument(order.coin),
        );
        this.ensureOpenOrdersCacheAccount(activeAccountAddress);
        this.openOrdersByDexCache.clear();
        this.openOrdersByDexCache.set('', allOrders);
        this.setActiveOpenOrdersIfChanged(set, {
          accountAddress: activeAccountAddress,
          perpOrders,
          spotOrders,
          prevOpenOrdersState,
        });
      }
      if (Array.isArray(data?.twapStates)) {
        const prevTwapOrders = get(perpsActiveTwapOrdersAtom());
        const twapOrders = this.filterCanceledTwapOrders(
          sortTwapOrders([
            ...(normalizePerpsAccountAddress(prevTwapOrders.accountAddress) ===
            activeAccountAddress
              ? prevTwapOrders.twapOrders.filter(
                  (order) => (order.dex ?? '') !== '',
                )
              : []),
            ...data.twapStates.map(
              ([twapId, state]): IPerpsActiveTwapOrder => ({
                twapId,
                state,
                dex: '',
              }),
            ),
          ]),
        );
        if (
          !isSameAccountScopedList(
            prevTwapOrders,
            prevTwapOrders.twapOrders,
            activeAccountAddress,
            twapOrders,
          )
        ) {
          set(perpsActiveTwapOrdersAtom(), {
            accountAddress: activeAccountAddress,
            twapOrders,
            twapOrdersByCoin: buildTwapOrdersByCoinMap(twapOrders),
          });
        }
      }
    } else {
      if (!activeAccountAddress) {
        return;
      }
      const activePosition = get(perpsActivePositionAtom());
      if (
        normalizePerpsAccountAddress(activePosition?.accountAddress) !==
        activeAccountAddress
      ) {
        set(perpsActivePositionAtom(), emptyPerpsPositions);
      }
      const activeOpenOrders = get(perpsActiveOpenOrdersAtom());
      if (
        shouldResetOpenOrdersForAccount({
          activeAccountAddress,
          currentOpenOrdersAccountAddress: activeOpenOrders?.accountAddress,
        })
      ) {
        this.resetOpenOrdersByDexCache();
        set(perpsActiveOpenOrdersAtom(), {
          accountAddress: activeAccountAddress,
          openOrders: [],
          openOrdersByCoin: {},
        });
        void spotActiveOpenOrdersAtom.set({
          accountAddress: activeAccountAddress,
          openOrders: [],
        });
      }
      const activeTwapOrders = get(perpsActiveTwapOrdersAtom());
      if (
        normalizePerpsAccountAddress(activeTwapOrders?.accountAddress) !==
        activeAccountAddress
      ) {
        set(perpsActiveTwapOrdersAtom(), {
          accountAddress: activeAccountAddress,
          twapOrders: [],
          twapOrdersByCoin: {},
        });
      }
    }
  });

  updateAllDexsClearinghouseState = contextAtomMethod(
    async (
      get,
      set,
      data: HL.IWsAllDexsClearinghouseState,
      positionSession?: IPerpsPositionSession,
      positionConfirmation?: string,
    ) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      if (!isCurrentPerpsPositionSession(positionSession)) return;
      const activeAccountAddress = normalizePerpsAccountAddress(
        activeAccount?.accountAddress,
      );
      const dataUser = normalizePerpsAccountAddress(data?.user);
      if (!activeAccountAddress) {
        return;
      }
      if (!dataUser) {
        return;
      }
      if (activeAccountAddress !== dataUser) {
        // cleanup if account switched
        const activePosition = get(perpsActivePositionAtom());
        if (
          normalizePerpsAccountAddress(activePosition?.accountAddress) !==
          activeAccountAddress
        ) {
          set(perpsActivePositionAtom(), emptyPerpsPositions);
        }
        return;
      }

      const statesRaw =
        (data?.clearinghouseStates as Array<
          [string, HL.IPerpsClearinghouseState | undefined]
        >) || [];
      const states: Array<[string, IChStateLite]> = statesRaw.map(
        ([dexName, state]) => [dexName, (state as IChStateLite) || {}],
      );

      const stateMap = new Map<string, IChStateLite>();
      states.forEach(([dexName, state]) => {
        stateMap.set(dexName, state);
      });

      const primaryState =
        stateMap.get('') ?? stateMap.get('perps') ?? states[0]?.[1];
      const getPositions = (state?: IChStateLite): IChPositionLite[] =>
        state?.assetPositions || [];

      const combinedPositions: IChPositionLite[] = [
        ...getPositions(primaryState),
        ...SUB_DEX_LIST.flatMap((item) =>
          getPositions(stateMap.get(item.prefix)),
        ),
      ];

      const activePositions = getActivePerpsPositions(
        combinedPositions,
      ).toSorted((a, b) => {
        const af = parseFloat(a.position?.cumFunding?.allTime ?? '0');
        const bf = parseFloat(b.position?.cumFunding?.allTime ?? '0');
        if (bf !== af) return bf - af;
        return (
          parseFloat(b.position?.positionValue ?? '0') -
          parseFloat(a.position?.positionValue ?? '0')
        );
      });

      const prevPositionState = get(perpsActivePositionAtom());
      if (
        !isSamePerpsPositionSession(
          prevPositionState.positionSession,
          positionSession,
        ) ||
        !isSameAccountScopedList(
          prevPositionState,
          prevPositionState.activePositions,
          activeAccountAddress,
          activePositions,
        )
      ) {
        set(perpsActivePositionAtom(), {
          accountAddress: activeAccountAddress,
          positionSession,
          activePositions,
        });
      }
      if (positionSession && positionConfirmation) {
        set(perpsResumeSnapshotAtom(), undefined);
        // The background keeps retrying until the current owner is accepted in main.
        await backgroundApiProxy.serviceHyperliquidSubscription
          .acknowledgePositionSnapshot(positionConfirmation)
          .catch(() => undefined);
      }
    },
  );

  updateOpenOrders = contextAtomMethod(
    async (get, set, data: HL.IWsOpenOrders) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      const activeAccountAddress = normalizePerpsAccountAddress(
        activeAccount?.accountAddress,
      );
      const dataUser = normalizePerpsAccountAddress(data?.user);
      if (!activeAccountAddress) {
        return;
      }
      if (!dataUser) {
        return;
      }
      if (activeAccountAddress !== dataUser) {
        // A late frame from the previous account must not erase live DEX orders.
        this.ensureOpenOrdersCacheAccount(activeAccountAddress);
        const activeOpenOrders = get(perpsActiveOpenOrdersAtom());
        if (
          normalizePerpsAccountAddress(activeOpenOrders?.accountAddress) !==
          activeAccountAddress
        ) {
          set(perpsActiveOpenOrdersAtom(), {
            accountAddress: activeAccountAddress,
            openOrders: [],
            openOrdersByCoin: {},
          });
          void spotActiveOpenOrdersAtom.set({
            accountAddress: activeAccountAddress,
            openOrders: [],
          });
        }
        return;
      }
      if (!Array.isArray(data?.orders)) {
        return;
      }

      const prevOpenOrdersState = get(perpsActiveOpenOrdersAtom());
      const allOrders = data.orders;
      this.ensureOpenOrdersCacheAccount(activeAccountAddress);
      this.openOrdersByDexCache.set(data?.dex ?? '', allOrders);
      const mergedOrders = filterCanceledOpenOrders(
        Array.from(this.openOrdersByDexCache.values()).flat(),
        this.canceledOrderIds,
      );

      const perpOrders = mergedOrders.filter(isPerpOpenOrder);
      const spotOrders = mergedOrders.filter((order) =>
        isSpotInstrument(order.coin),
      );
      this.setActiveOpenOrdersIfChanged(set, {
        accountAddress: activeAccountAddress,
        perpOrders,
        spotOrders,
        prevOpenOrdersState,
      });
    },
  );

  private setActiveOpenOrdersIfChanged(
    set: (
      atom: ReturnType<typeof perpsActiveOpenOrdersAtom>,
      value: IPerpsActiveOpenOrdersAtom,
    ) => void,
    {
      accountAddress,
      perpOrders,
      spotOrders,
      prevOpenOrdersState,
    }: {
      accountAddress: string;
      perpOrders: HL.IPerpsFrontendOrder[];
      spotOrders: HL.IPerpsFrontendOrder[];
      prevOpenOrdersState: IPerpsActiveOpenOrdersAtom | undefined;
    },
  ) {
    if (
      !isSameAccountScopedList(
        prevOpenOrdersState,
        prevOpenOrdersState?.openOrders,
        accountAddress,
        perpOrders,
      )
    ) {
      set(perpsActiveOpenOrdersAtom(), {
        accountAddress,
        openOrders: perpOrders,
        openOrdersByCoin: this.buildOpenOrdersByCoinMap(
          perpOrders,
          prevOpenOrdersState?.openOrdersByCoin,
        ),
      });
    }
    // Global atom: reading it back needs a background round trip, so keep
    // the original fire-and-forget write here.
    void spotActiveOpenOrdersAtom.set({
      accountAddress,
      openOrders: spotOrders,
    });
  }

  hydrateAllDexsAssetCtxsSnapshotCache = contextAtomMethod(async (get, set) => {
    const current = get(perpsAllAssetCtxsAtom());
    if (hasAnyAssetCtxs(current.assetCtxsByDex)) {
      markPerpsColdStartPerf('favorites_bar_all_dexs_asset_ctxs_cache_skip', {
        reason: 'atom_ready',
      });
      return false;
    }

    markPerpsColdStartPerf('favorites_bar_all_dexs_asset_ctxs_cache_start');
    const entry = await readPerpsMarketSnapshot();
    if (!entry?.data) {
      markPerpsColdStartPerf('favorites_bar_all_dexs_asset_ctxs_cache_miss');
      return false;
    }

    const latest = get(perpsAllAssetCtxsAtom());
    if (hasAnyAssetCtxs(latest.assetCtxsByDex)) {
      markPerpsColdStartPerf('favorites_bar_all_dexs_asset_ctxs_cache_skip', {
        reason: 'live_data_ready',
      });
      return false;
    }

    const ctxsByDex = buildPerpsAssetCtxsByDexFromAllDexsSnapshot(entry.data);
    if (!hasAnyAssetCtxs(ctxsByDex)) {
      markPerpsColdStartPerf('favorites_bar_all_dexs_asset_ctxs_cache_miss', {
        reason: 'empty_snapshot',
      });
      return false;
    }
    const ctxCountsByDex = ctxsByDex.map((ctxs) => ctxs.length);

    set(perpsAllAssetCtxsAtom(), {
      assetCtxsByDex: ctxsByDex,
      updatedAt: entry.updatedAt,
    });
    markPerpsColdStartPerfOnce('atom_set_all_dexs_asset_ctxs_first', {
      source: 'cache',
      ctxCountsByDex,
    });
    markPerpsColdStartPerf('favorites_bar_all_dexs_asset_ctxs_cache_hit', {
      ageMs: Date.now() - entry.updatedAt,
      ctxCountsByDex,
    });
    return true;
  });

  updateTwapStates = contextAtomMethod(
    async (get, set, data: HL.IWsTwapStates) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      const activeAccountAddress = activeAccount?.accountAddress?.toLowerCase();
      const dataUser = data?.user?.toLowerCase();
      if (!activeAccountAddress || activeAccountAddress !== dataUser) {
        const current = get(perpsActiveTwapOrdersAtom());
        if (current.accountAddress?.toLowerCase() !== activeAccountAddress) {
          set(perpsActiveTwapOrdersAtom(), {
            accountAddress: activeAccountAddress,
            twapOrders: [],
            twapOrdersByCoin: {},
          });
        }
        return;
      }

      const dex = data.dex ?? '';
      const prev = get(perpsActiveTwapOrdersAtom());
      const nextForDex = this.filterCanceledTwapOrders(
        (data.states ?? []).map(
          ([twapId, state]): IPerpsActiveTwapOrder => ({
            twapId,
            state,
            dex,
          }),
        ),
      );
      const previousOtherDex =
        prev.accountAddress?.toLowerCase() === activeAccountAddress
          ? prev.twapOrders.filter((order) => (order.dex ?? '') !== dex)
          : [];
      const twapOrders = sortTwapOrders([...previousOtherDex, ...nextForDex]);
      set(perpsActiveTwapOrdersAtom(), {
        accountAddress: activeAccountAddress,
        twapOrders,
        twapOrdersByCoin: buildTwapOrdersByCoinMap(twapOrders),
      });
    },
  );

  updateTwapHistory = contextAtomMethod(
    async (get, set, data: HL.IWsUserTwapHistory) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      const activeAccountAddress = activeAccount?.accountAddress?.toLowerCase();
      const dataUser = data?.user?.toLowerCase();
      if (!activeAccountAddress) {
        set(perpsTwapHistoryAtom(), {
          accountAddress: activeAccountAddress,
          history: [],
          isLoaded: false,
        });
        return;
      }
      if (activeAccountAddress !== dataUser) {
        return;
      }
      const prev = get(perpsTwapHistoryAtom());
      // Merge: WS snapshots only carry the ~30 most recent records, replacing
      // would discard the full HTTP-loaded history.
      const previousHistory =
        prev.accountAddress?.toLowerCase() === activeAccountAddress
          ? prev.history
          : [];
      set(perpsTwapHistoryAtom(), {
        accountAddress: activeAccountAddress,
        history: sortAndDedupeTwapHistory([
          ...previousHistory,
          ...(data.history ?? []),
        ]),
        isLoaded: true,
      });
    },
  );

  updateTwapSliceFills = contextAtomMethod(
    async (get, set, data: HL.IWsUserTwapSliceFills) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      const activeAccountAddress = activeAccount?.accountAddress?.toLowerCase();
      const dataUser = data?.user?.toLowerCase();
      if (!activeAccountAddress) {
        set(perpsTwapSliceFillsAtom(), {
          accountAddress: activeAccountAddress,
          fills: [],
          isLoaded: false,
          latestTime: 0,
        });
        return;
      }
      if (activeAccountAddress !== dataUser) {
        return;
      }
      const prev = get(perpsTwapSliceFillsAtom());
      // Merge: WS snapshots only carry the ~30 most recent fills, replacing
      // would discard the full HTTP-loaded history.
      const previousFills =
        prev.accountAddress?.toLowerCase() === activeAccountAddress
          ? prev.fills
          : [];
      const fills = sortAndDedupeTwapSliceFills([
        ...previousFills,
        ...(data.twapSliceFills ?? []),
      ]);
      set(perpsTwapSliceFillsAtom(), {
        accountAddress: activeAccountAddress,
        fills,
        isLoaded: true,
        latestTime: fills[0]?.fill.time ?? 0,
      });
    },
  );

  updateAllDexsAssetCtxs = contextAtomMethod(
    (_, set, data: HL.IWsAllDexsAssetCtxs) => {
      const ctxsByDex = buildPerpsAssetCtxsByDexFromAllDexsSnapshot(data);
      markPerpsColdStartPerfOnce('atom_set_all_dexs_asset_ctxs_first', {
        source: 'ws',
        ctxCountsByDex: ctxsByDex.map((ctxs) => ctxs.length),
      });
      set(perpsAllAssetCtxsAtom(), {
        assetCtxsByDex: ctxsByDex,
        updatedAt: Date.now(),
      });
    },
  );

  updateLedgerUpdates = contextAtomMethod(
    async (get, set, data: HL.IWsUserNonFundingLedgerUpdates) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      const dataUser = data?.user?.toLowerCase();
      const activeAccountAddress = activeAccount?.accountAddress?.toLowerCase();

      if (!activeAccountAddress || !dataUser) {
        return;
      }

      if (activeAccountAddress === dataUser) {
        const isSnapshot = data?.isSnapshot === true;
        const incomingUpdates = (data?.nonFundingLedgerUpdates || []).filter(
          (update) =>
            !PERPS_FILTERED_LEDGER_TYPES.has(update.delta.type as string),
        );

        const current = get(perpsLedgerUpdatesAtom());
        const existingUpdates =
          current.accountAddress === activeAccountAddress
            ? current.updates || []
            : [];
        const existingKeys = new Set(
          existingUpdates.map((update) => getLedgerUpdateKey(update)),
        );
        const newUpdates = incomingUpdates.filter((update) => {
          return !existingKeys.has(getLedgerUpdateKey(update));
        });
        const sameAccount = current.accountAddress === activeAccountAddress;
        set(perpsLedgerUpdatesAtom(), {
          accountAddress: activeAccountAddress,
          updates: mergeLedgerUpdates(incomingUpdates, existingUpdates),
          isLoaded: isSnapshot || (sameAccount && current.isLoaded),
          isError: !isSnapshot && sameAccount && current.isError,
          pendingRequestId: sameAccount ? current.pendingRequestId : undefined,
        });

        await clearMatchedDepositOrders(newUpdates);
      }
    },
  );

  loadLedgerUpdatesByRest = contextAtomMethod(
    async (get, set, params?: { force?: boolean }) => {
      const activeAccount = await perpsActiveAccountAtom.get();
      const activeAccountAddress = activeAccount?.accountAddress;
      const normalizedAccountAddress = activeAccountAddress?.toLowerCase();
      const current = get(perpsLedgerUpdatesAtom());

      if (!activeAccountAddress || !normalizedAccountAddress) {
        set(perpsLedgerUpdatesAtom(), {
          accountAddress: undefined,
          updates: [],
          isLoaded: true,
        });
        return;
      }

      if (
        current.accountAddress === normalizedAccountAddress &&
        (current.pendingRequestId || (!params?.force && current.isLoaded))
      ) {
        return;
      }

      this.ledgerRequestId += 1;
      const requestId = this.ledgerRequestId;
      set(perpsLedgerUpdatesAtom(), {
        accountAddress: normalizedAccountAddress,
        pendingRequestId: requestId,
        updates:
          current.accountAddress === normalizedAccountAddress
            ? current.updates
            : [],
        isLoaded: false,
      });

      try {
        const updates =
          await backgroundApiProxy.serviceHyperliquid.getUserNonFundingLedgerUpdates(
            activeAccountAddress,
          );
        const latestActiveAccount = await perpsActiveAccountAtom.get();
        // Preserve any WS updates received while REST was pending.
        const latestCurrent = get(perpsLedgerUpdatesAtom());
        if (latestCurrent.pendingRequestId !== requestId) return;
        if (
          latestActiveAccount?.accountAddress?.toLowerCase() !==
          normalizedAccountAddress
        ) {
          set(perpsLedgerUpdatesAtom(), {
            ...latestCurrent,
            pendingRequestId: undefined,
          });
          return;
        }
        const mergedUpdates = mergeLedgerUpdates(
          updates,
          latestCurrent.updates,
        );

        set(perpsLedgerUpdatesAtom(), {
          accountAddress: normalizedAccountAddress,
          updates: mergedUpdates,
          isLoaded: true,
        });
        await clearMatchedDepositOrders(mergedUpdates);
      } catch (error) {
        defaultLogger.app.error.log(
          `Failed to load perp account history: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        const latest = get(perpsLedgerUpdatesAtom());
        if (latest.pendingRequestId !== requestId) return;
        // A full snapshot can have completed the load while REST was pending.
        set(perpsLedgerUpdatesAtom(), {
          ...latest,
          pendingRequestId: undefined,
          isError: !latest.isLoaded,
        });
      }
    },
  );

  private async _getActiveCoin(): Promise<string> {
    const mode = await tradingModeAtom.get();
    if (mode === 'spot') {
      const spotAsset = await spotActiveAssetAtom.get();
      return spotAsset?.coin ?? '';
    }
    const perpAsset = await perpsActiveAssetAtom.get();
    return perpAsset?.coin ?? '';
  }

  private async _buildActiveTradeInstrument(
    mode?: 'perp' | 'spot',
  ): Promise<IActiveTradeInstrument> {
    const nextMode = mode ?? (await tradingModeAtom.get()) ?? 'perp';
    if (nextMode === 'spot') {
      const spotAsset = await spotActiveAssetAtom.get();
      return {
        mode: 'spot',
        coin: spotAsset?.coin ?? '',
        assetId: spotAsset?.assetId,
        universe: spotAsset?.universe,
      };
    }

    const perpAsset = await perpsActiveAssetAtom.get();
    return {
      mode: 'perp',
      coin: perpAsset?.coin ?? '',
      assetId: perpAsset?.assetId,
      universe: perpAsset?.universe,
    };
  }

  /**
   * The limit price a perp token's order starts from: its mid, if any, at
   * the precision of the token's market once that has loaded. None when that
   * leaves no valid price.
   */
  private static _formatMidAsLimitPrice(
    mid: string | undefined,
    szDecimals?: number,
  ): string {
    const midValue = new BigNumber(mid || '');
    if (!mid || !midValue.isFinite() || !midValue.gt(0)) return '';
    const price = formatPriceToSignificantDigits(mid, szDecimals);
    return new BigNumber(price).gt(0) ? price : '';
  }

  /**
   * Refuses sizing data from another market or account.
   * The asset, the quote and the size data passed in are the ones the order
   * is built from, read after any earlier check: another page can have moved
   * the shared market on in between, e.g. an extension tab.
   */
  private static _assertOrderMarketOfAsset({
    assetId,
    activeAsset,
    activeAssetCtx,
    activeAssetData,
    expectedAccountAddress,
    usesTradeCapacity,
  }: {
    assetId: number;
    activeAsset: { coin: string; assetId: number | undefined } | undefined;
    activeAssetCtx: { coin: string } | undefined;
    activeAssetData: HL.IPerpsActiveAssetData | undefined;
    expectedAccountAddress?: string;
    usesTradeCapacity: boolean;
  }): void {
    if (
      activeAsset?.assetId !== assetId ||
      (activeAssetCtx && activeAssetCtx.coin !== activeAsset.coin) ||
      (usesTradeCapacity && !activeAssetData) ||
      (activeAssetData && activeAssetData.coin !== activeAsset.coin)
    ) {
      throw new OneKeyLocalError(getPerpsTargetMarketDataChangedMessage());
    }
    if (!usesTradeCapacity) return;
    const owner = normalizePerpsAccountAddress(
      jotaiDefaultStore.get(perpsActiveAccountAtom.atom()).accountAddress,
    );
    if (
      !owner ||
      normalizePerpsAccountAddress(activeAssetData?.accountAddress) !== owner ||
      (expectedAccountAddress !== undefined &&
        normalizePerpsAccountAddress(expectedAccountAddress) !== owner)
    ) {
      throw new OneKeyLocalError(getPerpsActiveAccountChangedMessage());
    }
  }

  /** The same token in the same mode, loaded or not. */
  private static _isSameToken(
    a: IActiveTradeInstrument | null,
    b: IActiveTradeInstrument,
  ): boolean {
    return a?.mode === b.mode && a.coin === b.coin;
  }

  /** Skip redundant atom writes to avoid downstream re-renders. */
  private static _isTradeInstrumentEqual(
    a: IActiveTradeInstrument,
    b: IActiveTradeInstrument,
  ): boolean {
    return a.mode === b.mode && a.coin === b.coin && a.assetId === b.assetId;
  }

  updateL2Book = contextAtomMethod(async (get, set, data: HL.IBook) => {
    const activeInstrument = get(activeTradeInstrumentAtom());
    const activeCoin = activeInstrument.coin || (await this._getActiveCoin());
    if (!data) {
      return;
    }
    if (activeCoin !== data.coin) {
      // Diagnostic only: a book dropped here never reaches the order book, and
      // the two coin spellings are the only way to tell a genuine mismatch from
      // a representation difference.
      markPerpsColdStartPerfOnce('action_l2_book_dropped_coin_mismatch', {
        activeCoin,
        dataCoin: data.coin,
        instrumentMode: activeInstrument.mode,
      });
    }
    if (activeCoin === data.coin) {
      const currentBook = get(l2BookAtom());
      // While the mid lags a live crossing, replacing the book with a
      // snapshot would switch the subscription back to the old price band.
      if (
        'isCachedSnapshot' in data &&
        data.isCachedSnapshot &&
        currentBook?.coin === data.coin &&
        get(orderBookTickPriceAtom()) !==
          getOrderBookTickPriceBand(get(perpsAllMidsAtom())?.mids?.[data.coin])
      ) {
        return;
      }
      if (
        !shouldUpdatePerpsL2Book({
          currentBook,
          nextBook: data,
        })
      ) {
        markPerpsColdStartPerfOnce('action_l2_book_dropped_not_fresher', {
          coin: data.coin,
          instrumentMode: activeInstrument.mode,
          currentIsCached: Boolean(
            (currentBook as { isCachedSnapshot?: boolean } | null)
              ?.isCachedSnapshot,
          ),
        });
        return;
      }
      markPerpsColdStartPerfOnce('atom_set_l2_book_first', {
        coin: data.coin,
        bidLevels: data.levels?.[0]?.length ?? 0,
        askLevels: data.levels?.[1]?.length ?? 0,
      });
      const nextBook = withPerpsL2BookLocalReceivedAt(data);
      set(l2BookAtom(), nextBook);
      const now = Date.now();
      const storedTickOptions = getPerpsOrderBookTickOptionWithCache({
        coin: data.coin,
        options: get(effectiveOrderBookTickOptionsAtom()),
      });
      const keys = getPerpsL2BookSnapshotCacheKeys({
        coin: data.coin,
        nSigFigs: nextBook.nSigFigs ?? storedTickOptions?.nSigFigs ?? null,
        mantissa:
          nextBook.mantissa === undefined &&
          storedTickOptions?.mantissa === undefined
            ? undefined
            : (nextBook.mantissa ?? storedTickOptions?.mantissa),
      });
      const currentColdCache = get(perpsL2BookColdCacheAtom());
      const targetKey = keys[0];
      if (
        hasL2BookCacheableLevels(nextBook) &&
        targetKey &&
        shouldWritePerpsL2BookColdCacheTarget({
          cache: currentColdCache,
          targetKey,
          now,
          minWriteIntervalMs: PERPS_L2_BOOK_SNAPSHOT_CACHE_WRITE_INTERVAL_MS,
        })
      ) {
        const updatedAt = nextBook.localReceivedAt ?? now;
        set(
          perpsL2BookColdCacheAtom(),
          upsertPerpsL2BookColdCacheTarget({
            cache: currentColdCache,
            targetKeys: keys,
            data: nextBook,
            updatedAt,
          }),
        );
      }
    } else {
      const currentBook = get(l2BookAtom());
      if (
        shouldClearPerpsMarketDataForInstrument({
          dataCoin: currentBook?.coin,
          activeCoin,
        })
      ) {
        set(l2BookAtom(), null);
      }
    }
  });

  updateBbo = contextAtomMethod(async (get, set, data: HL.IWsBbo | null) => {
    if (!data) {
      set(bboAtom(), null);
      return;
    }
    const activeInstrument = get(activeTradeInstrumentAtom());
    const activeCoin = activeInstrument.coin || (await this._getActiveCoin());
    if (activeCoin !== data.coin) {
      const currentBbo = get(bboAtom());
      if (
        shouldClearPerpsMarketDataForInstrument({
          dataCoin: currentBbo?.coin,
          activeCoin,
        })
      ) {
        set(bboAtom(), null);
      }
      return;
    }

    const currentBbo = get(bboAtom());
    if (
      !shouldUpdatePerpsBbo({
        currentBbo,
        nextBbo: data,
      })
    ) {
      return;
    }

    set(bboAtom(), withPerpsBboLocalReceivedAt(data));
  });

  ensureOrderBookTickOptionsLoaded = contextAtomMethod(async (_get, set) => {
    if (this.orderBookTickOptionsLoaded) return;
    try {
      const stored =
        await backgroundApiProxy.simpleDb.perp.getOrderBookTickOptions();
      set(orderBookTickOptionsAtom(), stored);
      setPerpsOrderBookTickOptionsCache(stored);
    } catch (error) {
      console.error('Failed to load order book tick options:', error);
    } finally {
      this.orderBookTickOptionsLoaded = true;
    }
  });

  getPersistedL2BookOptions = contextAtomMethod(
    async (get, set, coin: string): Promise<IL2BookOptions | null> => {
      await this.ensureOrderBookTickOptionsLoaded.call(set);
      const persistedOptions = get(orderBookTickOptionsAtom());
      const persistedForSymbol = persistedOptions?.[coin];
      if (!persistedForSymbol) {
        return null;
      }
      return {
        nSigFigs: persistedForSymbol.nSigFigs ?? null,
        ...(persistedForSymbol.mantissa !== null &&
        persistedForSymbol.mantissa !== undefined
          ? { mantissa: persistedForSymbol.mantissa }
          : {}),
      };
    },
  );

  setOrderBookTickOption = contextAtomMethod(
    async (
      get,
      set,
      payload: null | {
        symbol: string;
        option: IPerpOrderBookTickOptionPersist | null;
        source?: 'seed';
      },
    ) => {
      if (!payload?.symbol) return;
      const { symbol, option, source } = payload;
      const prev = getPerpsOrderBookTickOptionsWithCache(
        get(orderBookTickOptionsAtom()),
      );
      if (source === 'seed' && option && prev[symbol]) {
        return;
      }
      const next: Record<string, IPerpOrderBookTickOptionPersist> = {
        ...prev,
      };

      if (!option) {
        delete next[symbol];
      } else {
        next[symbol] = option;
      }

      set(orderBookTickOptionsAtom(), next);
      setPerpsOrderBookTickOptionsCache(next);

      try {
        await backgroundApiProxy.simpleDb.perp.setOrderBookTickOption({
          symbol,
          option,
        });
      } catch (error) {
        console.error('Failed to persist order book tick option:', error);
      }
    },
  );

  updateConnectionState = contextAtomMethod(
    (
      get,
      set,
      payload: Partial<{ isConnected: boolean; reconnectCount: number }>,
    ) => {
      const current = get(connectionStateAtom());
      set(connectionStateAtom(), {
        ...current,
        ...payload,
        lastConnected: payload.isConnected ? Date.now() : current.lastConnected,
      });
    },
  );

  changeActiveAsset = contextAtomMethod(
    async (
      get,
      set,
      {
        coin,
        force,
        requestId: existingRequestId,
        subscriptionRecoveryProof,
        restorationSignal,
        reconcileAfterMetadataHydration,
      }: {
        coin: string;
        force?: boolean;
        requestId?: number;
        restorationSignal?: AbortSignal;
        subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
        reconcileAfterMetadataHydration?: boolean;
      },
    ) => {
      const requestId =
        existingRequestId ??
        this.beginActiveInstrumentChange({ mode: 'perp', coin });
      if (restorationSignal?.aborted) return false;
      const isCurrent = () =>
        !restorationSignal?.aborted &&
        this.isLatestActiveInstrumentChange(requestId);
      let finishChange!: () => void;
      const pendingPerpChange = {
        requestId,
        settled: new Promise<void>((resolve) => {
          finishChange = resolve;
        }),
      };
      this.pendingPerpChange = pendingPerpChange;
      let assetChangeRequestId: number | undefined;
      let committed = false;
      try {
        const optimisticInstrument: IActiveTradeInstrument = {
          mode: 'perp',
          coin,
          assetId: undefined,
          universe: undefined,
        };
        const hydrateL2BookFromSwr = (targetCoin: string) => {
          const storedTickOptions = getPerpsOrderBookTickOptionWithCache({
            coin: targetCoin,
            options: get(effectiveOrderBookTickOptionsAtom()),
          });
          const cachedEntry = swrCacheUtils.getFreshPerpsL2BookSnapshot({
            coin: targetCoin,
            nSigFigs: storedTickOptions?.nSigFigs ?? null,
            mantissa:
              storedTickOptions?.mantissa === undefined
                ? undefined
                : storedTickOptions.mantissa,
            maxAgeMs: PERPS_L2_BOOK_SWR_CACHE_MAX_AGE_MS,
            reloadIfOlderThanMs: PERPS_L2_BOOK_SNAPSHOT_CACHE_WRITE_INTERVAL_MS,
          });
          const cachedBook = cachedEntry
            ? withPerpsL2BookLocalReceivedAt(
                cachedEntry.data,
                cachedEntry.updatedAt,
                true,
              )
            : undefined;
          // Cache is a first-frame fallback only; a late read must never replace
          // a live snapshot for the same coin and precision.
          if (
            cachedBook &&
            shouldUpdatePerpsL2Book({
              currentBook: get(l2BookAtom()),
              nextBook: cachedBook,
            })
          ) {
            set(l2BookAtom(), cachedBook);
            markPerpsColdStartPerfOnce('action_l2_book_swr_hydrated_first', {
              coin: cachedBook.coin,
              bidLevels: cachedBook.levels?.[0]?.length ?? 0,
              askLevels: cachedBook.levels?.[1]?.length ?? 0,
            });
          }
        };
        const publishInstrument = (next: IActiveTradeInstrument) => {
          const previous = get(activeTradeInstrumentAtom());
          if (previous.mode !== next.mode || previous.coin !== next.coin) {
            set(l2BookAtom(), null);
            set(bboAtom(), null);
          }
          set(activeTradeInstrumentAtom(), next);
          if (previous.mode !== next.mode || previous.coin !== next.coin) {
            this.beginOrderDraft.call(set, {
              instrument: next,
              shown: previous,
            });
          }
        };
        const prevInstrument = get(activeTradeInstrumentAtom());
        // Before the first switch, the instrument on screen is the confirmed one.
        if (!get(confirmedTradeInstrumentAtom())) {
          set(confirmedTradeInstrumentAtom(), prevInstrument);
        }
        const shouldSetOptimisticInstrument =
          prevInstrument.mode !== 'perp' || prevInstrument.coin !== coin;
        const isPageOnToken =
          !shouldSetOptimisticInstrument &&
          ContextJotaiActionsHyperliquid._isSameToken(
            get(confirmedTradeInstrumentAtom()),
            optimisticInstrument,
          );
        if (!restorationSignal) {
          if (
            shouldSetOptimisticInstrument &&
            !ContextJotaiActionsHyperliquid._isTradeInstrumentEqual(
              prevInstrument,
              optimisticInstrument,
            )
          ) {
            set(activeTradeInstrumentAtom(), optimisticInstrument);
            set(l2BookAtom(), null);
            set(bboAtom(), null);
            this.beginOrderDraft.call(set, {
              instrument: optimisticInstrument,
              shown: prevInstrument,
            });
          } else if (force) {
            // Loads the token anew, with a new order.
            this.beginOrderDraft.call(set, {
              instrument: optimisticInstrument,
              shown: prevInstrument,
            });
          }
          hydrateL2BookFromSwr(coin);
        }
        // A call of the switch to the service. When one fails the page never
        // stays on a token no switch reached: it goes back, through the service
        // once the switch has its request id there, before the failure is
        // passed on.
        const orGoBack = async <T>(
          call: Promise<T>,
          knownAssetChangeRequestId?: number,
        ): Promise<T> => {
          try {
            return await call;
          } catch (error) {
            await this.restoreTradeInstrumentAfterFailedCall.call(set, {
              requestId,
              assetChangeRequestId: knownAssetChangeRequestId,
              subscriptionRecoveryProof,
            });
            throw error;
          }
        };
        // Shared with the switches of other pages, e.g. extension tabs: only
        // while this switch holds it does the service take what it writes to
        // the market, or put the market back after a failure.
        assetChangeRequestId = await orGoBack(this.beginAssetChangeRequest());
        this.noteAssetChangeRequest.call(set, assetChangeRequestId);
        const activeAsset = await perpsActiveAssetAtom.get();
        // The service names the coin before its metadata has loaded, e.g. for
        // a switch this one superseded; only a loaded asset is a done switch.
        // And only for a page already on the token: one that takes up a market
        // the service was moved to elsewhere, e.g. by another extension tab,
        // switches like any other, so the order begun for its own token goes.
        if (
          isPageOnToken &&
          activeAsset?.coin === coin &&
          isTradeInstrumentLoaded(activeAsset) &&
          !force &&
          !reconcileAfterMetadataHydration
        ) {
          // Mirror changeActiveSpotAsset: short-circuit ONLY when the current
          // mode already matches, otherwise the trading panel keeps the
          // previous mode's layout when switching back with an unchanged coin.
          const currentMode = await tradingModeAtom.get();
          if (currentMode === 'perp') {
            const next = await this._buildActiveTradeInstrument('perp');
            if (!isCurrent()) {
              return false;
            }
            committed = true;
            const prev = get(activeTradeInstrumentAtom());
            if (
              !ContextJotaiActionsHyperliquid._isTradeInstrumentEqual(
                prev,
                next,
              )
            ) {
              publishInstrument(next);
              if (restorationSignal) hydrateL2BookFromSwr(coin);
            }
            if (isTradeInstrumentLoaded(next)) {
              set(confirmedTradeInstrumentAtom(), next);
              set(orderFormBeforeSwitchAtom(), undefined);
              this.settleAssetChangeRequests.call(set);
            }
            // This branch skips syncSubscriptionsAfterInstrumentChange, so
            // consume the proof here or the stale disable survives.
            await recoverSubscriptionsWithProof({
              recoveryProof: subscriptionRecoveryProof,
              recover: (disabledCount) =>
                backgroundApiProxy.serviceHyperliquidSubscription.recoverSubscriptionsAfterLivenessProof(
                  { disabledCount },
                ),
            });
            return true;
          }
        }

        if (
          !(await this.waitForActiveInstrumentChangeSettle(requestId)) ||
          !isCurrent()
        ) {
          return false;
        }
        // Keep the BG subscription target ahead of slower UI cleanup/work; after
        // the native UI/BG split, the subscription service only reads BG atoms.
        // The service sets the mode only while this switch holds the market.
        let holdsMarket = await orGoBack(
          backgroundApiProxy.serviceHyperliquid.setTradingModeForActiveAssetChange(
            { requestId: assetChangeRequestId },
          ),
          assetChangeRequestId,
        );
        if (!isCurrent()) {
          return false;
        }
        if (holdsMarket) {
          holdsMarket = await orGoBack(
            this.clearActiveAssetData.call(set, { assetChangeRequestId }),
            assetChangeRequestId,
          );
          if (!isCurrent()) {
            return false;
          }
        }
        if (!holdsMarket) {
          // The market is that page's now, with nothing of this one's left.
          this.settleAssetChangeRequests.call(set);
          await this.restoreTradeInstrumentWithoutMarket.call(set, {
            requestId,
            subscriptionRecoveryProof,
          });
          return false;
        }
        const assetRequest = { requestId: assetChangeRequestId };
        const cancelRestoration = () => {
          void backgroundApiProxy.serviceHyperliquid.cancelPendingActiveAssetChange(
            assetRequest,
          );
        };
        restorationSignal?.addEventListener('abort', cancelRestoration);
        const nextActiveAsset = await orGoBack(
          backgroundApiProxy.serviceHyperliquid.changeActiveAsset({
            coin,
            ...assetRequest,
            isRestoration: !!restorationSignal,
          }),
          assetChangeRequestId,
        ).finally(() =>
          restorationSignal?.removeEventListener('abort', cancelRestoration),
        );
        if (!isCurrent()) {
          return false;
        }

        const nextInstrument: IActiveTradeInstrument = {
          mode: 'perp',
          coin: nextActiveAsset?.coin || coin,
          assetId: nextActiveAsset?.assetId,
          universe: nextActiveAsset?.universe,
        };
        // A token the service found no trading metadata for, e.g. one no longer
        // listed or asked for by a request superseded on another page, is no
        // switch: the page goes back as after a failed one, and its caller
        // learns the switch is not done.
        if (!isTradeInstrumentLoaded(nextInstrument)) {
          await this.restoreTradeInstrumentAfterFailedSwitch.call(set, {
            requestId,
            assetChangeRequestId,
            subscriptionRecoveryProof,
          });
          return false;
        }
        committed = true;
        publishInstrument(nextInstrument);
        set(confirmedTradeInstrumentAtom(), nextInstrument);
        set(orderFormBeforeSwitchAtom(), undefined);
        this.settleAssetChangeRequests.call(set);
        this.seedLimitPrice.call(set, nextInstrument);
        void this.syncSubscriptionsAfterInstrumentChange({
          instrument: nextInstrument,
          orderBookTickOptions: get(effectiveOrderBookTickOptionsAtom()),
          requestId,
          assetChangeRequestId,
          viewState: get(tradeRouteViewStateAtom()),
          subscriptionRecoveryProof,
          reconcileAfterMetadataHydration,
        });
        hydrateL2BookFromSwr(nextInstrument.coin);
        return true;
      } finally {
        try {
          if (restorationSignal?.aborted && !committed) {
            await this.restoreTradeInstrumentAfterFailedCall.call(set, {
              requestId,
              assetChangeRequestId,
              subscriptionRecoveryProof,
            });
          }
        } finally {
          finishChange();
          if (this.pendingPerpChange === pendingPerpChange) {
            this.pendingPerpChange = undefined;
          }
        }
      }
    },
  );

  // Puts the page back after a perp switch failed or found no trading
  // metadata, unless a newer switch owns the page by then: on the spot token
  // of the last switch that landed, or else on the perp asset the service
  // holds once it is back on the last one loaded. The subscriptions follow
  // the background's mode and assets, which a switch cut short can have moved
  // on, so they go back with the page. The service puts the mode and assets
  // back, clears the contexts and takes the order book target only while this
  // switch holds the market: one begun since on another page, e.g. an
  // extension tab, owns them, and the page goes back alone. So it does when
  // none of the page's switches since the last one that landed wrote to the
  // market, which the service knows by their requests: the market is then as
  // the switch found it, another page's maybe, and stays. None of them is
  // read from the UI's copies, which follow broadcasts that can still be on
  // their way.
  restoreTradeInstrumentAfterFailedSwitch = contextAtomMethod(
    async (
      get,
      set,
      {
        requestId,
        assetChangeRequestId,
        subscriptionRecoveryProof,
      }: {
        requestId: number;
        /** The service's request id for the switch, shared across pages. */
        assetChangeRequestId: number;
        subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
      },
    ) => {
      const isLatest = () => this.isLatestActiveInstrumentChange(requestId);
      if (!isLatest()) return;
      const confirmed = get(confirmedTradeInstrumentAtom());
      const confirmedSpot =
        confirmed?.mode === 'spot' && confirmed.coin ? confirmed : undefined;
      const { restored: isRestored, perpAsset } =
        await backgroundApiProxy.serviceHyperliquid.restoreActiveAssetAfterFailedChange(
          {
            requestId: assetChangeRequestId,
            spotAsset: confirmedSpot
              ? {
                  coin: confirmedSpot.coin,
                  assetId: confirmedSpot.assetId,
                  universe: confirmedSpot.universe,
                }
              : undefined,
            unsettledRequestIds: get(unsettledAssetChangeRequestIdsAtom()),
          },
        );
      if (!isLatest()) return;
      // Put back by the service, another page's by now, or as the switch
      // found it.
      this.settleAssetChangeRequests.call(set);
      if (!isRestored) {
        await this.restoreTradeInstrumentWithoutMarket.call(set, {
          requestId,
          subscriptionRecoveryProof,
        });
        return;
      }
      const restored: IActiveTradeInstrument = confirmedSpot ?? {
        mode: 'perp',
        coin: perpAsset?.coin ?? '',
        assetId: perpAsset?.assetId,
        universe: perpAsset?.universe,
      };
      const shown = get(activeTradeInstrumentAtom());
      set(activeTradeInstrumentAtom(), restored);
      if (isTradeInstrumentLoaded(restored)) {
        set(confirmedTradeInstrumentAtom(), restored);
      }
      // Along with the page: the market data loaded for the failed token, and
      // the order begun for it while it showed.
      this.clearOtherTokenMarketData.call(set);
      if (!ContextJotaiActionsHyperliquid._isSameToken(shown, restored)) {
        this.beginOrderDraft.call(set, { instrument: restored, shown });
      }
      // Whatever the page left is behind it now.
      set(orderFormBeforeSwitchAtom(), undefined);
      // The contexts and the order book target are the market's as well: a
      // switch another page finished meanwhile keeps its own.
      await this.clearActiveAssetCtx.call(set, { assetChangeRequestId });
      if (!isLatest()) return;
      void this.syncSubscriptionsAfterInstrumentChange({
        instrument: restored,
        orderBookTickOptions: get(effectiveOrderBookTickOptionsAtom()),
        requestId,
        assetChangeRequestId,
        viewState: get(tradeRouteViewStateAtom()),
        subscriptionRecoveryProof,
      });
    },
  );

  // Puts the page alone back on the token of the last switch that landed,
  // after a switch lost the market to one begun on another page, e.g. an
  // extension tab. That switch owns the mode, the assets, their contexts and
  // the order book target, so none of them is written, and the service takes
  // no order book target from this page until it switches again.
  restoreTradeInstrumentWithoutMarket = contextAtomMethod(
    async (
      get,
      set,
      {
        requestId,
        subscriptionRecoveryProof,
      }: {
        requestId: number;
        subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
      },
    ) => {
      if (!this.isLatestActiveInstrumentChange(requestId)) return;
      const confirmed = get(confirmedTradeInstrumentAtom());
      const shown = get(activeTradeInstrumentAtom());
      if (
        confirmed &&
        !ContextJotaiActionsHyperliquid._isTradeInstrumentEqual(
          shown,
          confirmed,
        )
      ) {
        set(activeTradeInstrumentAtom(), confirmed);
      }
      // Along with the page: the market data loaded for the failed token, and
      // the order begun for it while it showed.
      this.clearOtherTokenMarketData.call(set);
      if (
        confirmed &&
        !ContextJotaiActionsHyperliquid._isSameToken(shown, confirmed)
      ) {
        this.beginOrderDraft.call(set, { instrument: confirmed, shown });
      }
      // The subscriptions follow the switch that owns the market now, but
      // this one still consumes its proof, or the stale disable survives.
      await recoverSubscriptionsWithProof({
        recoveryProof: subscriptionRecoveryProof,
        recover: (disabledCount) =>
          backgroundApiProxy.serviceHyperliquidSubscription.recoverSubscriptionsAfterLivenessProof(
            { disabledCount },
          ),
      });
    },
  );

  // After a call of a switch to the service failed: the page goes back
  // through the service, where the switch got its request id and which
  // knows what the page's switches wrote to the market. A service that
  // cannot be reached for that leaves the page to go back alone, and
  // without the request: the page cannot tell whether it holds the market,
  // so nothing it publishes from here on goes by it.
  restoreTradeInstrumentAfterFailedCall = contextAtomMethod(
    async (
      _get,
      set,
      {
        requestId,
        assetChangeRequestId,
        subscriptionRecoveryProof,
      }: {
        requestId: number;
        /** None when the service gave the switch no request id. */
        assetChangeRequestId: number | undefined;
        subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
      },
    ) => {
      if (assetChangeRequestId !== undefined) {
        try {
          await this.restoreTradeInstrumentAfterFailedSwitch.call(set, {
            requestId,
            assetChangeRequestId,
            subscriptionRecoveryProof,
          });
          return;
        } catch {
          // The page still goes back below.
          if (this.isLatestActiveInstrumentChange(requestId)) {
            this.assetChangeRequest = undefined;
          }
        }
      }
      await this.restoreTradeInstrumentWithoutMarket.call(set, {
        requestId,
        subscriptionRecoveryProof,
      });
    },
  );

  hydrateUnresolvedActivePerp = contextAtomMethod(async (get, set) => {
    const requestId = this.activeInstrumentChangeRequestId;
    const target = this.activeInstrumentChangeTarget;
    const current = get(activeTradeInstrumentAtom());
    if (
      this.pendingSpotInstrumentLookupId !== undefined ||
      target?.mode !== 'perp' ||
      current.mode !== 'perp' ||
      !current.coin ||
      current.coin !== target.coin
    ) {
      return false;
    }
    const pending = this.pendingPerpChange;
    if (pending?.requestId === requestId) {
      // Let the original switch finish so its caller can still navigate.
      await pending.settled;
    }
    if (!this.isLatestActiveInstrumentChange(requestId)) {
      return false;
    }
    const instrument = get(activeTradeInstrumentAtom());
    if (instrument.mode !== 'perp' || instrument.coin !== target.coin) {
      return false;
    }
    if (isTradeInstrumentLoaded(instrument)) {
      const assetChangeRequestId = await this.assetChangeRequest;
      if (assetChangeRequestId === undefined) return false;
      await this.syncSubscriptionsAfterInstrumentChange({
        instrument,
        orderBookTickOptions: get(effectiveOrderBookTickOptionsAtom()),
        requestId,
        assetChangeRequestId,
        viewState: get(tradeRouteViewStateAtom()),
        reconcileAfterMetadataHydration: true,
      });
      return false;
    }
    return this.changeActiveAsset.call(set, {
      coin: instrument.coin,
      reconcileAfterMetadataHydration: true,
    });
  });

  changeActiveSpotAsset = contextAtomMethod(
    async (
      get,
      set,
      {
        coin,
        spotUniverse,
        force,
        requestId: existingRequestId,
        subscriptionRecoveryProof,
      }: {
        coin: string;
        spotUniverse: ISpotUniverse | undefined;
        force?: boolean;
        requestId?: number;
        subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
      },
    ) => {
      const requestId =
        existingRequestId ??
        this.beginActiveInstrumentChange({ mode: 'spot', coin });
      const optimisticInstrument: IActiveTradeInstrument = {
        mode: 'spot',
        coin,
        assetId: spotUniverse?.assetId,
        universe: spotUniverse,
      };
      const prevInstrument = get(activeTradeInstrumentAtom());
      // Before the first switch, the instrument on screen is the confirmed one.
      if (!get(confirmedTradeInstrumentAtom())) {
        set(confirmedTradeInstrumentAtom(), prevInstrument);
      }
      const shouldSetOptimisticInstrument =
        prevInstrument.mode !== 'spot' || prevInstrument.coin !== coin;
      const isPageOnToken =
        !shouldSetOptimisticInstrument &&
        ContextJotaiActionsHyperliquid._isSameToken(
          get(confirmedTradeInstrumentAtom()),
          optimisticInstrument,
        );
      if (
        shouldSetOptimisticInstrument &&
        !ContextJotaiActionsHyperliquid._isTradeInstrumentEqual(
          prevInstrument,
          optimisticInstrument,
        )
      ) {
        set(activeTradeInstrumentAtom(), optimisticInstrument);
        set(l2BookAtom(), null);
        set(bboAtom(), null);
        this.beginOrderDraft.call(set, {
          instrument: optimisticInstrument,
          shown: prevInstrument,
        });
      } else if (force) {
        // Loads the token anew, with a new order.
        this.beginOrderDraft.call(set, {
          instrument: optimisticInstrument,
          shown: prevInstrument,
        });
      }
      // As for a perp switch: a failed call of the switch to the service
      // never leaves the page on a token no switch reached.
      const orGoBack = async <T>(
        call: Promise<T>,
        knownAssetChangeRequestId?: number,
      ): Promise<T> => {
        try {
          return await call;
        } catch (error) {
          await this.restoreTradeInstrumentAfterFailedCall.call(set, {
            requestId,
            assetChangeRequestId: knownAssetChangeRequestId,
            subscriptionRecoveryProof,
          });
          throw error;
        }
      };
      // Shared with the switches of other pages, e.g. extension tabs: only
      // while this switch holds it does the service take what it writes to
      // the market.
      const assetChangeRequestId = await orGoBack(
        this.beginAssetChangeRequest(),
      );
      this.noteAssetChangeRequest.call(set, assetChangeRequestId);
      const currentSpotAsset = await spotActiveAssetAtom.get();
      // A token named before the spot markets had loaded has no metadata yet;
      // only a loaded one is a done switch, so picking it again loads it.
      // And only for a page already on the token, as for a perp one.
      if (
        !force &&
        isPageOnToken &&
        currentSpotAsset?.coin === coin &&
        currentSpotAsset.universe
      ) {
        const currentMode = await tradingModeAtom.get();
        if (currentMode === 'spot') {
          const next = await this._buildActiveTradeInstrument('spot');
          if (!this.isLatestActiveInstrumentChange(requestId)) {
            return false;
          }
          const prev = get(activeTradeInstrumentAtom());
          if (
            !ContextJotaiActionsHyperliquid._isTradeInstrumentEqual(prev, next)
          ) {
            set(activeTradeInstrumentAtom(), next);
          }
          if (isTradeInstrumentLoaded(next)) {
            set(confirmedTradeInstrumentAtom(), next);
            set(orderFormBeforeSwitchAtom(), undefined);
            this.settleAssetChangeRequests.call(set);
          }
          // This branch skips syncSubscriptionsAfterInstrumentChange, so
          // consume the proof here or the stale disable survives.
          await recoverSubscriptionsWithProof({
            recoveryProof: subscriptionRecoveryProof,
            recover: (disabledCount) =>
              backgroundApiProxy.serviceHyperliquidSubscription.recoverSubscriptionsAfterLivenessProof(
                { disabledCount },
              ),
          });
          return true;
        }
      }

      await this.ensureOrderBookTickOptionsLoaded.call(set);
      if (!this.isLatestActiveInstrumentChange(requestId)) {
        return false;
      }
      if (!(await this.waitForActiveInstrumentChangeSettle(requestId))) {
        return false;
      }
      // Keep the BG subscription target ahead of slower UI cleanup/work; after
      // the native UI/BG split, the subscription service only reads BG atoms.
      // The service sets them only while this switch holds the market.
      let holdsMarket = await orGoBack(
        backgroundApiProxy.serviceHyperliquid.setTradingModeForActiveAssetChange(
          {
            requestId: assetChangeRequestId,
            spotAsset: {
              coin,
              assetId: spotUniverse?.assetId,
              universe: spotUniverse,
            },
          },
        ),
        assetChangeRequestId,
      );
      if (!this.isLatestActiveInstrumentChange(requestId)) {
        return false;
      }
      if (holdsMarket) {
        void this.syncSubscriptionsAfterInstrumentChange({
          instrument: optimisticInstrument,
          orderBookTickOptions: get(effectiveOrderBookTickOptionsAtom()),
          requestId,
          assetChangeRequestId,
          viewState: get(tradeRouteViewStateAtom()),
          subscriptionRecoveryProof,
        });
        // Seed ticker bar from cached data to avoid skeleton flash
        const cached = (await spotAssetCtxsMapAtom.get())[coin];
        if (!this.isLatestActiveInstrumentChange(requestId)) {
          return false;
        }
        holdsMarket = await orGoBack(
          this.clearActiveAssetData.call(set, {
            assetChangeRequestId,
            spotAssetCtx: cached
              ? {
                  coin,
                  assetId: spotUniverse?.assetId,
                  baseName: spotUniverse?.baseName,
                  ctx: formatSpotAssetCtx({
                    markPx: cached.markPx,
                    midPx: null,
                    prevDayPx: cached.prevDayPx ?? '0',
                    dayNtlVlm: cached.dayNtlVlm ?? '0',
                    circulatingSupply: cached.circulatingSupply ?? '0',
                    totalSupply: cached.totalSupply ?? '0',
                    dayBaseVlm: '0',
                    coin,
                  }),
                }
              : undefined,
          }),
          assetChangeRequestId,
        );
        if (!this.isLatestActiveInstrumentChange(requestId)) {
          return false;
        }
      }
      if (!holdsMarket) {
        // The market is that page's now, with nothing of this one's left.
        this.settleAssetChangeRequests.call(set);
        await this.restoreTradeInstrumentWithoutMarket.call(set, {
          requestId,
          subscriptionRecoveryProof,
        });
        return false;
      }

      // Spot doesn't have margin mode -- force to usd if currently set to margin
      const currentPrefs = await perpsTradingPreferencesAtom.get();
      if (!this.isLatestActiveInstrumentChange(requestId)) {
        return false;
      }
      if (currentPrefs.sizeInputUnit === 'margin') {
        await perpsTradingPreferencesAtom.set({
          ...currentPrefs,
          sizeInputUnit: 'usd',
        });
        if (!this.isLatestActiveInstrumentChange(requestId)) {
          return false;
        }
      }
      // As this switch gave it to the service: the UI's copy of the spot
      // asset follows a broadcast that can still be on its way.
      const nextInstrument = optimisticInstrument;
      set(activeTradeInstrumentAtom(), nextInstrument);
      // Without the spot markets loaded the token shows without its
      // metadata, and its caller learns the switch is not done.
      const isLoaded = isTradeInstrumentLoaded(nextInstrument);
      if (isLoaded) {
        set(confirmedTradeInstrumentAtom(), nextInstrument);
        set(orderFormBeforeSwitchAtom(), undefined);
        this.settleAssetChangeRequests.call(set);
      }
      return isLoaded;
    },
  );

  switchTradeInstrument = contextAtomMethod(
    async (
      _get,
      set,
      params: {
        mode: 'perp' | 'spot';
        coin: string;
        force?: boolean;
        restorationSignal?: AbortSignal;
        spotUniverse?: ISpotUniverse;
        /**
         * For a caller that goes back when the switch is not done, e.g. a
         * chart panel: a spot token whose markets have not loaded is then no
         * switch, instead of showing without its metadata.
         */
        requireSpotMetadata?: boolean;
        subscriptionRecoveryProof?: ISubscriptionRecoveryProof;
      },
    ) => {
      markPerpsColdStartPerf('action_switch_trade_instrument_start', {
        mode: params.mode,
        coin: params.coin,
        force: !!params.force,
      });
      if (params.mode === 'spot') {
        let spotUniverse = params.spotUniverse;
        if (!spotUniverse) {
          // Looked up before the switch begins: a token turned down here
          // leaves the switch on its way to land.
          const askId = this.askActiveInstrumentSwitch();
          this.pendingSpotInstrumentLookupId = askId;
          let universes: ISpotUniverse[];
          try {
            ({ universes } =
              await backgroundApiProxy.serviceHyperliquid.getSpotMeta());
          } finally {
            if (this.pendingSpotInstrumentLookupId === askId) {
              this.pendingSpotInstrumentLookupId = undefined;
            }
          }
          if (askId !== this.activeInstrumentSwitchAskId) {
            return false;
          }
          spotUniverse = universes.find((item) => item.name === params.coin);
          // A token the loaded spot markets do not list, e.g. one no longer
          // listed, is no switch: the page stays where it is. Nor is any
          // token before the markets have loaded, for a caller that needs
          // its metadata.
          if (
            !spotUniverse &&
            (universes.length > 0 || params.requireSpotMetadata)
          ) {
            markPerpsColdStartPerf('action_switch_trade_instrument_end', {
              mode: params.mode,
              coin: params.coin,
              result: false,
            });
            return false;
          }
        }
        const requestId = this.beginActiveInstrumentChange({
          mode: params.mode,
          coin: params.coin,
        });
        const result = await this.changeActiveSpotAsset.call(set, {
          coin: params.coin,
          spotUniverse,
          force: params.force,
          requestId,
          subscriptionRecoveryProof: params.subscriptionRecoveryProof,
        });
        markPerpsColdStartPerf('action_switch_trade_instrument_end', {
          mode: params.mode,
          coin: params.coin,
          result,
        });
        return result;
      }

      const requestId = this.beginActiveInstrumentChange({
        mode: params.mode,
        coin: params.coin,
      });
      const result = await this.changeActiveAsset.call(set, {
        restorationSignal: params.restorationSignal,
        coin: params.coin,
        force: params.force,
        requestId,
        subscriptionRecoveryProof: params.subscriptionRecoveryProof,
      });
      markPerpsColdStartPerf('action_switch_trade_instrument_end', {
        mode: params.mode,
        coin: params.coin,
        result,
      });
      return result;
    },
  );

  captureInstrumentSwitchSubscriptionProof = contextAtomMethod(
    (
      get,
      _set,
      params: {
        source: Extract<
          ISubscriptionRecoveryProofSource,
          'route-focused' | 'token-selector' | 'trade-history-details'
        >;
      },
    ) =>
      captureSubscriptionRecoveryProof({
        source: params.source,
        isSourceLive: () => {
          const state = get(tradeRouteViewStateAtom());
          if (params.source === 'trade-history-details') {
            return state.tradeHistoryDetailsOpen;
          }
          return params.source === 'token-selector'
            ? state.tokenSelectorOpen
            : state.routeFocused;
        },
        isAppVisible: getCurrentVisibilityState,
        isAppLocked: () => appIsLocked.get(),
        readDisabledCount: () =>
          backgroundApiProxy.serviceHyperliquidSubscription.getSubscriptionsHandlerDisabledCount(),
      }),
  );

  setTradeRouteViewState = contextAtomMethod(
    (get, set, patch: Partial<ITradeRouteViewState>) => {
      const current = get(tradeRouteViewStateAtom());
      // Avoid new object reference when nothing actually changed
      const keys = Object.keys(patch) as Array<keyof ITradeRouteViewState>;
      const hasChange = keys.some((k) => current[k] !== patch[k]);
      if (!hasChange) {
        return;
      }
      set(tradeRouteViewStateAtom(), {
        ...current,
        ...patch,
      });
    },
  );

  /** Token pickers report here; the flag stays on while any is open. */
  setTokenSelectorOpen = contextAtomMethod(
    (get, set, params: { owner: string; open: boolean }) => {
      const owners = get(openTokenSelectorsAtom());
      if (owners.includes(params.owner) === params.open) return;
      const next = params.open
        ? [...owners, params.owner]
        : owners.filter((owner) => owner !== params.owner);
      set(openTokenSelectorsAtom(), next);
      this.setTradeRouteViewState.call(set, {
        tokenSelectorOpen: next.length > 0,
      });
    },
  );

  changeActivePerpsAccount = contextAtomMethod(
    async (
      _get,
      set,
      params: {
        accountId: string | null;
        walletId: string | null;
        indexedAccountId: string | null;
        deriveType: IAccountDeriveTypes;
      },
    ) => {
      this.activeAccountChangeRequestId += 1;
      const requestId = this.activeAccountChangeRequestId;
      const account =
        await backgroundApiProxy.serviceHyperliquid.changeActivePerpsAccount(
          params,
        );
      if (!account || requestId !== this.activeAccountChangeRequestId) {
        return undefined;
      }
      this.clearActiveAccountData.call(set, account.accountAddress);

      // Let the caller check account status while TWAP data loads.
      void this.loadTwapData.call(set).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        defaultLogger.app.error.log(
          `Failed to load TWAP data after account selection: ${redactErrorMessageForLocalLog(message)}`,
        );
      });
      return account;
    },
  );

  updateSubscriptions = contextAtomMethod(async (_get, _set) => {
    markPerpsColdStartPerf('action_update_subscriptions_start');
    try {
      // UI/BG split means this UI-local flag can be stale while the BG socket
      // is already open. Let the BG service own socket recovery; calling
      // connect() here turns a normal token switch into a resume rebuild.
      await backgroundApiProxy.serviceHyperliquidSubscription.updateSubscriptions();
    } catch (error) {
      console.error(
        '[HyperliquidActions.updateSubscriptions] Failed to update subscriptions:',
        error,
      );
    } finally {
      markPerpsColdStartPerf('action_update_subscriptions_end');
    }
  });

  startSubscriptions = contextAtomMethod(async (get, set) => {
    set(subscriptionActiveAtom(), true);

    try {
      await backgroundApiProxy.serviceHyperliquidSubscription.connect();

      this.updateConnectionState.call(set, {
        isConnected: true,
        reconnectCount: 0,
      });
    } catch (error) {
      console.error(
        '[HyperliquidActions.startSubscriptions] Failed to start subscriptions:',
        error,
      );
      this.updateConnectionState.call(set, {
        isConnected: false,
      });
    }
  });

  stopSubscriptions = contextAtomMethod(async (get, set) => {
    set(subscriptionActiveAtom(), false);

    try {
      await backgroundApiProxy.serviceHyperliquidSubscription.disconnect();

      this.updateConnectionState.call(set, {
        isConnected: false,
      });
    } catch (error) {
      console.error(
        '[HyperliquidActions.stopSubscriptions] Failed to stop subscriptions:',
        error,
      );
    }
  });

  reconnectSubscriptions = contextAtomMethod(async (get, set) => {
    const current = get(connectionStateAtom());

    this.updateConnectionState.call(set, {
      reconnectCount: current.reconnectCount + 1,
    });

    try {
      await backgroundApiProxy.serviceHyperliquidSubscription.reconnect();
      await this.updateSubscriptions.call(set);

      this.updateConnectionState.call(set, {
        isConnected: true,
      });
    } catch (error) {
      console.error(
        '[HyperliquidActions.reconnectSubscriptions] Failed to reconnect subscriptions:',
        error,
      );
      this.updateConnectionState.call(set, {
        isConnected: false,
      });
    }
  });

  enableTrading = contextAtomMethod(async (_get, _set) => {
    try {
      return await backgroundApiProxy.serviceHyperliquid.enableTrading();
    } catch (error) {
      console.error('Failed to enable trading:', error);
      return { success: false };
    }
  });

  loadTwapData = contextAtomMethod(async (get, set) => {
    this.loadTwapDataRequestId += 1;
    const requestId = this.loadTwapDataRequestId;
    const activeAccount = await perpsActiveAccountAtom.get();
    const accountAddress = normalizePerpsAccountAddress(
      activeAccount?.accountAddress,
    );
    if (!accountAddress) {
      set(perpsActiveTwapOrdersAtom(), {
        accountAddress: undefined,
        twapOrders: [],
        twapOrdersByCoin: {},
      });
      set(perpsTwapHistoryAtom(), {
        accountAddress: undefined,
        history: [],
        isLoaded: false,
      });
      set(perpsTwapSliceFillsAtom(), {
        accountAddress: undefined,
        fills: [],
        isLoaded: false,
        latestTime: 0,
      });
      return;
    }

    const { webData2Promise, historyPromise, fillsPromise } =
      this.getTwapDataLoadPromises(accountAddress);

    const isStillCurrent = async () => {
      if (requestId !== this.loadTwapDataRequestId) {
        return false;
      }
      const latestActiveAccount = await perpsActiveAccountAtom.get();
      return (
        normalizePerpsAccountAddress(latestActiveAccount?.accountAddress) ===
        accountAddress
      );
    };

    // Apply per request so history/fills don't wait for the much larger
    // webData2 payload.
    const applyWebData2 = webData2Promise.then(async (webData2) => {
      if (!(await isStillCurrent())) {
        return;
      }
      const currentTwapOrders = get(perpsActiveTwapOrdersAtom());
      if (webData2?.user?.toLowerCase() === accountAddress) {
        const twapOrders = this.filterCanceledTwapOrders(
          sortTwapOrders([
            ...(currentTwapOrders.accountAddress?.toLowerCase() ===
            accountAddress
              ? currentTwapOrders.twapOrders.filter(
                  (order) => (order.dex ?? '') !== '',
                )
              : []),
            ...(webData2.twapStates ?? []).map(
              ([twapId, state]): IPerpsActiveTwapOrder => ({
                twapId,
                state,
                dex: '',
              }),
            ),
          ]),
        );
        set(perpsActiveTwapOrdersAtom(), {
          accountAddress,
          twapOrders,
          twapOrdersByCoin: buildTwapOrdersByCoinMap(twapOrders),
        });
      } else if (
        webData2 ||
        currentTwapOrders.accountAddress?.toLowerCase() !== accountAddress
      ) {
        set(perpsActiveTwapOrdersAtom(), {
          accountAddress,
          twapOrders: [],
          twapOrdersByCoin: {},
        });
      }
    });

    const applyHistory = historyPromise.then(async (historyResult) => {
      if (!(await isStillCurrent())) {
        return;
      }
      const currentHistory = get(perpsTwapHistoryAtom());
      const canReuseCurrentHistory =
        currentHistory.accountAddress?.toLowerCase() === accountAddress;
      set(perpsTwapHistoryAtom(), {
        accountAddress,
        history: sortAndDedupeTwapHistory([
          ...(canReuseCurrentHistory ? currentHistory.history : []),
          ...(historyResult.ok ? historyResult.data : []),
        ]),
        isLoaded:
          historyResult.ok ||
          (canReuseCurrentHistory && currentHistory.isLoaded),
      });
    });

    const applyFills = fillsPromise.then(async (fillsResult) => {
      if (!(await isStillCurrent())) {
        return;
      }
      const currentSliceFills = get(perpsTwapSliceFillsAtom());
      const canReuseCurrentSliceFills =
        currentSliceFills.accountAddress?.toLowerCase() === accountAddress;
      const sortedFills = sortAndDedupeTwapSliceFills([
        ...(canReuseCurrentSliceFills ? currentSliceFills.fills : []),
        ...(fillsResult.ok ? fillsResult.data : []),
      ]);
      set(perpsTwapSliceFillsAtom(), {
        accountAddress,
        fills: sortedFills,
        isLoaded:
          fillsResult.ok ||
          (canReuseCurrentSliceFills && currentSliceFills.isLoaded),
        latestTime: sortedFills[0]?.fill.time ?? 0,
      });
    });

    await Promise.all([applyWebData2, applyHistory, applyFills]);
  });

  /**
   * What a switch leaves behind of the token before: its market data on the
   * page, and the active asset's contexts in the service. The order begun
   * for that token went as the page showed this one (`beginOrderDraft`).
   * Resolves to whether the switch still holds the market.
   */
  clearActiveAssetData = contextAtomMethod(
    async (
      _get,
      set,
      params: {
        assetChangeRequestId: number;
        spotAssetCtx?: ISpotActiveAssetCtxAtom;
      },
    ) => {
      this.clearOtherTokenMarketData.call(set);
      return this.clearActiveAssetCtx.call(set, params);
    },
  );

  /** The order book and best prices of a token other than the trade one. */
  clearOtherTokenMarketData = contextAtomMethod((get, set) => {
    const activeInstrument = get(activeTradeInstrumentAtom());
    const currentBook = get(l2BookAtom());
    if (
      shouldClearPerpsMarketDataForInstrument({
        dataCoin: currentBook?.coin,
        activeCoin: activeInstrument.coin,
      })
    ) {
      set(l2BookAtom(), null);
    }
    const currentBbo = get(bboAtom());
    if (
      shouldClearPerpsMarketDataForInstrument({
        dataCoin: currentBbo?.coin,
        activeCoin: activeInstrument.coin,
      })
    ) {
      set(bboAtom(), null);
    }
  });

  /**
   * The active asset's contexts, which the subscriptions fill in again; a
   * spot switch gives the context it shows meanwhile. The service clears
   * them only while the switch holds the market: one begun since, on this
   * page or another, e.g. an extension tab, may have its own in by then.
   * Resolves to whether the switch still holds the market.
   */
  clearActiveAssetCtx = contextAtomMethod(
    async (
      _get,
      _set,
      {
        assetChangeRequestId,
        spotAssetCtx,
      }: {
        /** The service's request id for the switch, shared across pages. */
        assetChangeRequestId: number;
        spotAssetCtx?: ISpotActiveAssetCtxAtom;
      },
    ) =>
      backgroundApiProxy.serviceHyperliquid.clearActiveAssetCtxForActiveAssetChange(
        { requestId: assetChangeRequestId, spotAssetCtx },
      ),
  );

  /** The size, TP/SL and leverage of the order begun for the last token. */
  resetOrderDraft = contextAtomMethod((_get, set) => {
    set(
      tradingFormAtom(),
      (prev): ITradingFormData => ({
        ...prev,
        size: '',
        tpTriggerPx: '',
        tpGainPercent: '',
        slTriggerPx: '',
        slLossPercent: '',
        leverage: undefined,
      }),
    );
  });

  /**
   * The prices of the order begun for another token than the one the page
   * settles on: the token before a switch that landed, or one whose switch
   * did not land, e.g. a limit price typed while it loaded. None of them is
   * this token's price. A perp limit price starts from this token's mid.
   */
  resetOrderDraftPrices = contextAtomMethod(
    (get, set, restored: IActiveTradeInstrument) => {
      const form = get(tradingFormAtom());
      this.updateTradingForm.call(set, {
        price:
          form.type === 'limit' && restored.mode === 'perp'
            ? ContextJotaiActionsHyperliquid._formatMidAsLimitPrice(
                get(perpsAllMidsAtom())?.mids?.[restored.coin],
                // Of a market that has loaded, e.g. one the page goes back
                // to; one that only shows gets it as its switch lands.
                restored.universe?.szDecimals,
              )
            : '',
        // A TP/SL given as a gain or loss holds for any token.
        ...(form.tpType === 'percentage' ? {} : { tpValue: '' }),
        ...(form.slType === 'percentage' ? {} : { slValue: '' }),
        triggerPrice: '',
        executionPrice: '',
        scaleLowerPrice: '',
        scaleUpperPrice: '',
        twapTriggerPrice: '',
        twapStopPrice: '',
      });
    },
  );

  /**
   * The order on the page is the one of the token the page shows. So it
   * begins anew whenever the page shows another token: as a switch shows its
   * token, before it has landed, and as a failed switch puts the page back
   * on another one. The order begun for the token before goes then: its
   * size, TP/SL and leverage, and the prices typed for it. What is typed
   * from here on is this token's, also while its switch is on its way, and
   * stays when that lands, as does the order of a page a switch leaves on
   * its token, e.g. one that takes the market back from another page.
   */
  beginOrderDraft = contextAtomMethod(
    (
      get,
      set,
      {
        instrument,
        shown,
      }: {
        instrument: IActiveTradeInstrument;
        /** The token the page showed until now. */
        shown: IActiveTradeInstrument;
      },
    ) => {
      const kept = get(orderFormBeforeSwitchAtom());
      // The page leaves the token of its last switch that landed: the order
      // form it had there is kept for when it comes back, e.g. as this
      // switch fails.
      if (
        !kept &&
        !ContextJotaiActionsHyperliquid._isSameToken(shown, instrument) &&
        ContextJotaiActionsHyperliquid._isSameToken(
          get(confirmedTradeInstrumentAtom()),
          shown,
        )
      ) {
        set(orderFormBeforeSwitchAtom(), {
          mode: shown.mode,
          coin: shown.coin,
          form: get(tradingFormAtom()),
        });
      }
      if (
        kept &&
        kept.mode === instrument.mode &&
        kept.coin === instrument.coin
      ) {
        // Back on the token it left: an order begins with the settings the
        // one there had, not with the ones of a token that only showed. Its
        // size and prices went with it, below; nor does it begin with a
        // share of what can be traded as its size.
        set(orderFormBeforeSwitchAtom(), undefined);
        set(tradingFormAtom(), {
          ...kept.form,
          sizeInputMode: EPerpsSizeInputMode.MANUAL,
          sizePercent: 0,
        });
        this.resetOrderDraft.call(set);
      } else if (instrument.mode === 'spot') {
        this.resetOrderDraft.call(set);
        // A spot order begins as a standard market order without TP/SL.
        // Only here: the order of a page a switch leaves on its spot token
        // keeps the type it was given.
        this.updateTradingForm.call(set, {
          orderMode: 'standard',
          type: 'market',
          bboPriceMode: null,
          hasTpsl: false,
          sizeInputMode: EPerpsSizeInputMode.MANUAL,
          sizePercent: 0,
        });
      } else {
        this.resetOrderDraft.call(set);
        this.updateTradingForm.call(set, { triggerReduceOnly: true });
      }
      // With the order type settled: a limit price starts from the mid.
      this.resetOrderDraftPrices.call(set, instrument);
      // After the updates above, which are not the user's.
      const begun = get(tradingFormAtom());
      set(
        limitPriceSeedAtom(),
        instrument.mode === 'perp' && begun.type === 'limit'
          ? { coin: instrument.coin, price: begun.price }
          : undefined,
      );
    },
  );

  /**
   * The limit price of an order as its switch lands, while it is still the
   * one the order began with when the page showed the token: set from the
   * mid at the precision of the loaded market, which the price it began
   * with did not have, and which an order is cut to when it is placed. Also
   * for a price that found no mid then. Not once the price was set
   * meanwhile, e.g. typed or cleared by the user.
   */
  seedLimitPrice = contextAtomMethod(
    (get, set, instrument: IActiveTradeInstrument) => {
      const seed = get(limitPriceSeedAtom());
      if (!seed) return;
      set(limitPriceSeedAtom(), undefined);
      const form = get(tradingFormAtom());
      if (
        instrument.mode !== 'perp' ||
        seed.coin !== instrument.coin ||
        form.type !== 'limit' ||
        form.price !== seed.price
      ) {
        return;
      }
      const price = ContextJotaiActionsHyperliquid._formatMidAsLimitPrice(
        get(perpsAllMidsAtom())?.mids?.[instrument.coin],
        instrument.universe?.szDecimals,
      );
      if (price !== form.price) set(tradingFormAtom(), { ...form, price });
    },
  );

  /** A switch of the page took a request from the service. */
  noteAssetChangeRequest = contextAtomMethod(
    (get, set, assetChangeRequestId: number) => {
      set(
        unsettledAssetChangeRequestIdsAtom(),
        [
          ...get(unsettledAssetChangeRequestIdsAtom()),
          assetChangeRequestId,
        ].slice(-UNSETTLED_ASSET_CHANGE_REQUESTS_KEPT),
      );
    },
  );

  /**
   * The market is settled for the page's switches: on the token of one that
   * landed, put back by the service, left as they found it, or another
   * page's by now.
   */
  settleAssetChangeRequests = contextAtomMethod((get, set) => {
    if (get(unsettledAssetChangeRequestIdsAtom()).length > 0) {
      set(unsettledAssetChangeRequestIdsAtom(), []);
    }
  });

  // Home can already have selected the new account in the background. Match
  // each local cache to its owner so the first new frames survive the switch.
  clearActiveAccountData = contextAtomMethod(
    (get, set, keepAddress?: string | null) => {
      const shouldClear = createPerpsAccountCleanupFilter(keepAddress);
      if (shouldClear(get(perpsActivePositionAtom()))) {
        set(perpsActivePositionAtom(), emptyPerpsPositions);
      }
      if (shouldClear(get(perpsActiveOpenOrdersAtom()))) {
        this.canceledOrderIds.clear();
        set(perpsActiveOpenOrdersAtom(), {
          accountAddress: undefined,
          openOrders: [],
          openOrdersByCoin: {},
        });
      }
      this.ensureOpenOrdersCacheAccount(
        normalizePerpsAccountAddress(keepAddress) ?? undefined,
      );
      if (shouldClear(get(perpsActiveTwapOrdersAtom()))) {
        this.canceledTwapIds.clear();
        set(perpsActiveTwapOrdersAtom(), {
          accountAddress: undefined,
          twapOrders: [],
          twapOrdersByCoin: {},
        });
      }
      if (shouldClear(get(perpsTwapHistoryAtom()))) {
        set(perpsTwapHistoryAtom(), {
          accountAddress: undefined,
          history: [],
          isLoaded: false,
        });
      }
      if (shouldClear(get(perpsTwapSliceFillsAtom()))) {
        set(perpsTwapSliceFillsAtom(), {
          accountAddress: undefined,
          fills: [],
          isLoaded: false,
          latestTime: 0,
        });
      }
      if (shouldClear(get(perpsLedgerUpdatesAtom()))) {
        set(perpsLedgerUpdatesAtom(), {
          accountAddress: undefined,
          updates: [],
          isLoaded: false,
        });
      }
    },
  );

  // reset all data
  clearAllData = contextAtomMethod(async (get, set) => {
    set(perpsAllMidsAtom(), null);
    set(perpsAllAssetCtxsAtom(), {
      assetCtxsByDex: [],
    });
    set(l2BookAtom(), null);
    set(subscriptionActiveAtom(), false);
    set(connectionStateAtom(), {
      isConnected: false,
      lastConnected: null,
      reconnectCount: 0,
    });
    set(perpsLedgerUpdatesAtom(), {
      accountAddress: undefined,
      updates: [],
      isLoaded: false,
    });
    set(perpsActiveTwapOrdersAtom(), {
      accountAddress: undefined,
      twapOrders: [],
      twapOrdersByCoin: {},
    });
    set(perpsTwapHistoryAtom(), {
      accountAddress: undefined,
      history: [],
      isLoaded: false,
    });
    set(perpsTwapSliceFillsAtom(), {
      accountAddress: undefined,
      fills: [],
      isLoaded: false,
      latestTime: 0,
    });
    this.canceledOrderIds.clear();
    this.canceledTwapIds.clear();
    await this.changeActiveAsset.call(set, { coin: 'xyz:NVDA', force: true });
  });

  updateTradingForm = contextAtomMethod(
    (get, set, updates: Partial<ITradingFormData>) => {
      // The price is set, so none is filled in for it later.
      if (updates.price !== undefined && get(limitPriceSeedAtom())) {
        set(limitPriceSeedAtom(), undefined);
      }
      const current = get(tradingFormAtom());
      const nextUpdates =
        updates.side !== undefined &&
        updates.side !== current.side &&
        updates.twapStopPrice === undefined
          ? { ...updates, twapStopPrice: '' }
          : updates;
      const updateKeys = Object.keys(nextUpdates) as Array<
        keyof ITradingFormData
      >;
      if (
        updateKeys.length === 0 ||
        updateKeys.every((key) => current[key] === nextUpdates[key])
      ) {
        return;
      }
      set(tradingFormAtom(), { ...current, ...nextUpdates });
    },
  );

  resetTradingForm = contextAtomMethod((get, set) => {
    const current = get(tradingFormAtom());
    set(tradingFormAtom(), {
      ...current,
      size: '',
      sizeInputMode: EPerpsSizeInputMode.MANUAL,
      sizePercent: 0,
      hasTpsl: false,
      tpTriggerPx: '',
      tpGainPercent: '',
      slTriggerPx: '',
      slLossPercent: '',
      tpType: 'price',
      tpValue: '',
      slType: 'price',
      slValue: '',
      triggerPrice: '',
      executionPrice: '',
      twapTriggerPrice: '',
      twapStopPrice: '',
    });
  });

  setTradingLoading = contextAtomMethod((get, set, loading: boolean) => {
    set(tradingLoadingAtom(), loading);
  });

  placeOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        formData?: ITradingFormData;
        slippage?: number;
      },
    ) => {
      const formData = params.formData || get(tradingFormAtom());
      const slippage = params.slippage;

      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const [
              activeAssetValue,
              activeAssetCtxValue,
              activeAssetDataValue,
            ] = await Promise.all([
              perpsActiveAssetAtom.get(),
              perpsActiveAssetCtxAtom.get(),
              perpsActiveAssetDataAtom.get(),
            ]);
            ContextJotaiActionsHyperliquid._assertOrderMarketOfAsset({
              assetId: params.assetId,
              activeAsset: activeAssetValue,
              activeAssetCtx: activeAssetCtxValue,
              activeAssetData: activeAssetDataValue,
              usesTradeCapacity:
                formData.sizeInputMode === EPerpsSizeInputMode.SLIDER,
            });

            const resolvedSize = resolveTradingSize({
              sizeInputMode: formData.sizeInputMode,
              manualSize: formData.size,
              sizePercent: formData.sizePercent,
              side: formData.side,
              price: formData.type === 'limit' ? formData.price : '',
              markPrice: activeAssetCtxValue?.ctx?.markPrice,
              maxTradeSzs: activeAssetDataValue?.maxTradeSzs,
              leverageValue: activeAssetDataValue?.leverage?.value,
              fallbackLeverage: activeAssetValue?.universe?.maxLeverage,
              szDecimals: activeAssetValue?.universe?.szDecimals,
            });

            const result =
              await backgroundApiProxy.serviceHyperliquidExchange.placeOrder({
                assetId: params.assetId,
                isBuy: formData.side === 'long',
                sz: resolvedSize,
                limitPx: formData.price,
                orderType:
                  formData.type === 'limit'
                    ? { limit: { tif: formData.limitTif ?? 'Gtc' } }
                    : { market: {} },
                slippage,
              });
            return result;
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.PLACE_ORDER,
      });
    },
  );

  orderOpen = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        expectedAccountAddress?: string;
        expectedSigner?: IPerpsOrderSigner;
        reviewedMarket?: IOrderOpenParams['reviewedMarket'];
        tradingUiMode?: IPerpsTradingUiMode;
        formData?: IOrderFormData;
        slippage?: number;
        price: string;
      },
    ) => {
      const formData: IOrderFormData =
        params.formData || get(tradingFormAtom());
      const slippage = params.slippage;

      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const [
              activeAssetValue,
              activeAssetCtxValue,
              activeAssetDataValue,
            ] = await Promise.all([
              perpsActiveAssetAtom.get(),
              perpsActiveAssetCtxAtom.get(),
              perpsActiveAssetDataAtom.get(),
            ]);
            ContextJotaiActionsHyperliquid._assertOrderMarketOfAsset({
              assetId: params.assetId,
              activeAsset: activeAssetValue,
              activeAssetCtx: activeAssetCtxValue,
              activeAssetData: activeAssetDataValue,
              expectedAccountAddress: params.expectedAccountAddress,
              usesTradeCapacity:
                formData.sizeInputMode === EPerpsSizeInputMode.SLIDER,
            });

            const openingPerp =
              params.tradingUiMode !== 'simple' && !formData.reduceOnly;
            const checkMarket =
              openingPerp &&
              formData.type === 'market' &&
              formData.sizeInputMode === EPerpsSizeInputMode.SLIDER &&
              formData.reviewedSize !== undefined;
            const capacityPrice = checkMarket
              ? (getValidPerpsPrice(activeAssetCtxValue?.ctx?.midPrice) ??
                getValidPerpsPrice(
                  get(perpsAllMidsAtom())?.mids?.[activeAssetValue.coin],
                ))
              : params.price;
            if (checkMarket && !capacityPrice) {
              throw new OneKeyLocalError(
                getPerpsTargetMarketDataChangedMessage(),
              );
            }
            const orderSize = resolveSubmittedSize(formData, {
              openingPerp,
              capacityMarkPrice: activeAssetDataValue?.markPx,
              price: capacityPrice,
              markPrice: activeAssetCtxValue?.ctx?.markPrice,
              maxTradeSzs: activeAssetDataValue?.maxTradeSzs,
              leverageValue: activeAssetDataValue?.leverage?.value,
              fallbackLeverage: activeAssetValue?.universe?.maxLeverage,
              szDecimals: activeAssetValue?.universe?.szDecimals,
            });

            const result =
              await backgroundApiProxy.serviceHyperliquidExchange.orderOpen({
                assetId: params.assetId,
                reviewedMarket: params.reviewedMarket,
                tradingUiMode: params.tradingUiMode,
                expectedAccountAddress: params.expectedAccountAddress,
                expectedSigner: params.expectedSigner,
                isBuy: formData.side === 'long',
                ...orderSize,
                price: params.price,
                type: formData.type,
                tif:
                  formData.type === 'limit'
                    ? (formData.limitTif ?? 'Gtc')
                    : undefined,
                tpTriggerPx: formData.hasTpsl
                  ? formData.tpTriggerPx
                  : undefined,
                slTriggerPx: formData.hasTpsl
                  ? formData.slTriggerPx
                  : undefined,
                reduceOnly: formData.reduceOnly,
                slippage,
              });
            return result;
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.ORDER_OPEN,
      });
    },
  );

  placeOrderByCoin = contextAtomMethod(
    async (
      _get,
      _set,
      params: IPlaceOrderByCoinParams & { expectedSigner: IPerpsOrderSigner },
    ) => {
      return withToast({
        asyncFn: () =>
          backgroundApiProxy.serviceHyperliquidExchange.placeOrderByCoin(
            params,
          ),
        actionType: EActionType.ORDER_OPEN,
      });
    },
  );

  triggerOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        expectedAccountAddress?: string;
        expectedSigner?: IPerpsOrderSigner;
        formData?: IOrderFormData;
        slippage?: number;
      },
    ) => {
      const formData: IOrderFormData =
        params.formData || get(tradingFormAtom());
      const slippage = params.slippage;
      const triggerOrderType =
        formData.triggerOrderType ?? ETriggerOrderType.TRIGGER_MARKET;

      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const [
              activeAssetValue,
              activeAssetCtxValue,
              activeAssetDataValue,
            ] = await Promise.all([
              perpsActiveAssetAtom.get(),
              perpsActiveAssetCtxAtom.get(),
              perpsActiveAssetDataAtom.get(),
            ]);
            ContextJotaiActionsHyperliquid._assertOrderMarketOfAsset({
              assetId: params.assetId,
              activeAsset: activeAssetValue,
              activeAssetCtx: activeAssetCtxValue,
              activeAssetData: activeAssetDataValue,
              expectedAccountAddress: params.expectedAccountAddress,
              usesTradeCapacity:
                formData.sizeInputMode === EPerpsSizeInputMode.SLIDER,
            });

            // Match the form's reference price for both size and TP/SL direction.
            const midPrice =
              getValidPerpsPrice(activeAssetCtxValue?.ctx?.midPrice) ??
              getValidPerpsPrice(
                get(perpsAllMidsAtom())?.mids?.[activeAssetValue.coin],
              );
            if (!midPrice) {
              throw new OneKeyLocalError(
                getPerpsTargetMarketDataChangedMessage(),
              );
            }
            const reviewedMid = getValidPerpsPrice(formData.price);
            const reduceOnly = formData.triggerReduceOnly ?? true;
            const effectivePrice = getTriggerEffectivePrice({
              triggerOrderType,
              triggerPrice: formData.triggerPrice,
              executionPrice: formData.executionPrice,
              // Reductions have no opening-margin check. A quote update
              // alone must not reprice their percentage after confirmation.
              midPrice: reduceOnly ? (reviewedMid ?? midPrice) : midPrice,
            });

            const balance = activeAssetDataValue?.availableToTrade;
            // A reduction can still use the position-side limit without free
            // margin. Opening triggers must never fall back to a stale size.
            const usePositionLimit =
              reduceOnly &&
              !new BigNumber(
                balance?.[formData.side === 'long' ? 0 : 1] ?? 0,
              ).gt(0);
            const positions = get(perpsActivePositionAtom());
            let positionLimit: BigNumber | undefined;
            if (
              reduceOnly &&
              formData.reviewedSize !== undefined &&
              formData.sizeInputMode === EPerpsSizeInputMode.SLIDER &&
              positions.accountAddress
            ) {
              if (
                positions.accountAddress.toLowerCase() !==
                params.expectedAccountAddress?.toLowerCase()
              ) {
                throw new OneKeyLocalError(
                  getPerpsTargetMarketDataChangedMessage(),
                );
              }
              const position = positions.activePositions.find(
                (pos) => pos.position.coin === activeAssetValue.coin,
              )?.position;
              const closable = getReduceOnlyPositionMaxSize({
                reduceOnly,
                side: formData.side,
                positionSize: position?.szi,
                szDecimals: activeAssetValue.universe?.szDecimals,
              });
              // A fully covered reduction needs no opening margin. Otherwise
              // retain the original trigger sizing checks and reduce-only flag.
              if (closable?.gte(formData.reviewedSize))
                positionLimit = closable;
            }
            const orderSize = resolveSubmittedSize(formData, {
              openingPerp: !reduceOnly,
              maxSize: positionLimit,
              price: effectivePrice.toFixed(),
              // The position-side limit is quoted at the account's mark.
              markPrice:
                getValidPerpsPrice(activeAssetDataValue?.markPx) ??
                activeAssetCtxValue?.ctx?.markPrice,
              availableToTrade: usePositionLimit ? undefined : (balance ?? []),
              maxTradeSzs: activeAssetDataValue?.maxTradeSzs,
              leverageValue: activeAssetDataValue?.leverage?.value,
              fallbackLeverage: activeAssetValue?.universe?.maxLeverage,
              szDecimals: activeAssetValue?.universe?.szDecimals,
            });

            const isLimitTrigger =
              triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT;

            const midPriceBN = new BigNumber(midPrice);
            const triggerPriceBN = new BigNumber(formData.triggerPrice ?? 0);
            if (triggerPriceBN.eq(midPriceBN)) {
              throw new OneKeyLocalError(
                'Trigger price must differ from current price',
              );
            }
            const tpsl = inferTpsl({
              side: formData.side,
              triggerPrice: triggerPriceBN,
              currentPrice: midPriceBN,
            });
            if (
              reviewedMid &&
              triggerPriceBN.comparedTo(reviewedMid) !==
                triggerPriceBN.comparedTo(midPriceBN)
            ) {
              throw new OneKeyLocalError(
                getPerpsTargetMarketDataChangedMessage(),
              );
            }

            const result =
              await backgroundApiProxy.serviceHyperliquidExchange.orderTrigger({
                assetId: params.assetId,
                expectedAccountAddress: params.expectedAccountAddress,
                expectedSigner: params.expectedSigner,
                isBuy: formData.side === 'long',
                ...orderSize,
                triggerPx: formData.triggerPrice ?? '',
                triggerOrderType,
                tpsl,
                executionPx: isLimitTrigger
                  ? formData.executionPrice
                  : undefined,
                reduceOnly,
                slippage,
              });
            return result;
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.PLACE_ORDER,
      });
    },
  );

  placeScaleOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        expectedAccountAddress?: string;
        expectedSigner?: IPerpsOrderSigner;
        formData?: IOrderFormData;
      },
    ) => {
      const formData = params.formData || get(tradingFormAtom());

      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const [
              activeAccount,
              activeTradeInstrument,
              activeAssetValue,
              activeAssetCtxValue,
              activeAssetDataValue,
              activePositionsValue,
              env,
            ] = await Promise.all([
              perpsActiveAccountAtom.get(),
              Promise.resolve(get(activeTradeInstrumentAtom())),
              perpsActiveAssetAtom.get(),
              perpsActiveAssetCtxAtom.get(),
              perpsActiveAssetDataAtom.get(),
              Promise.resolve(get(perpsActivePositionAtom())),
              Promise.resolve(get(tradingFormEnvAtom())),
            ]);

            const isSpot = activeTradeInstrument.mode === 'spot';
            if (
              isSpot &&
              (typeof params.assetId !== 'number' ||
                !Number.isFinite(params.assetId))
            ) {
              throw new OneKeyLocalError(
                'Spot asset metadata not loaded. Please try again.',
              );
            }
            if (!isSpot) {
              ContextJotaiActionsHyperliquid._assertOrderMarketOfAsset({
                assetId: params.assetId,
                activeAsset: activeAssetValue,
                activeAssetCtx: activeAssetCtxValue,
                activeAssetData: activeAssetDataValue,
                expectedAccountAddress: params.expectedAccountAddress,
                // A reduce-only scale order sizes from its position instead.
                usesTradeCapacity:
                  !formData.scaleReduceOnly &&
                  formData.sizeInputMode === EPerpsSizeInputMode.SLIDER,
              });
            }
            const szDecimals = isSpot
              ? (activeTradeInstrument.universe?.baseSzDecimals ??
                env.szDecimals ??
                2)
              : (activeAssetValue?.universe?.szDecimals ?? env.szDecimals ?? 2);

            const referencePrice = getScaleOrderReferencePrice({
              lowerPrice: formData.scaleLowerPrice,
              upperPrice: formData.scaleUpperPrice,
            });
            if (!referencePrice.isFinite() || referencePrice.lte(0)) {
              throw new OneKeyLocalError('Invalid scale price range');
            }

            const reduceOnly = isSpot
              ? false
              : Boolean(formData.scaleReduceOnly);
            const position = activePositionsValue.activePositions.find(
              (pos) => pos.position.coin === activeTradeInstrument.coin,
            )?.position;
            const reduceOnlyMaxSize = getReduceOnlyPositionMaxSize({
              reduceOnly,
              side: formData.side,
              positionSize: position?.szi,
              szDecimals,
            });
            const orderSize = resolveSubmittedSize(formData, {
              openingPerp: !isSpot && !reduceOnly,
              capacityMarkPrice: activeAssetDataValue?.markPx,
              spot: isSpot ? activeTradeInstrument : undefined,
              price: referencePrice.toFixed(),
              markPrice: activeAssetCtxValue?.ctx?.markPrice,
              maxSize: reduceOnlyMaxSize,
              maxTradeSzs: isSpot
                ? env.maxTradeSzs
                : activeAssetDataValue?.maxTradeSzs,
              leverageValue: isSpot ? 1 : activeAssetDataValue?.leverage?.value,
              fallbackLeverage: isSpot
                ? 1
                : activeAssetValue?.universe?.maxLeverage,
              szDecimals,
            });
            if (reduceOnly) {
              const snapshotError = getReduceOnlyPositionSnapshotError({
                reduceOnly,
                accountAddress: activeAccount?.accountAddress,
                positionsAccountAddress: activePositionsValue.accountAddress,
              });
              if (snapshotError) {
                throw new OneKeyLocalError(snapshotError);
              }
              const reduceOnlyError = getReduceOnlyOrderGuardError({
                reduceOnly,
                side: formData.side,
                size: orderSize.size,
                positionSize: position?.szi,
                missingPositionMessage:
                  'Reduce-only scale requires an opposite open position',
                exceedsPositionMessage:
                  'Reduce-only scale size exceeds the current position',
              });
              if (reduceOnlyError) {
                throw new OneKeyLocalError(reduceOnlyError);
              }
            }

            const result =
              await backgroundApiProxy.serviceHyperliquidExchange.placeScaleOrder(
                {
                  assetId: params.assetId,
                  expectedAccountAddress: params.expectedAccountAddress,
                  expectedSigner: params.expectedSigner,
                  coin: activeTradeInstrument.coin,
                  isBuy: formData.side === 'long',
                  ...orderSize,
                  lowerPrice: formData.scaleLowerPrice ?? '',
                  upperPrice: formData.scaleUpperPrice ?? '',
                  orderCount: Number(formData.scaleOrderCount ?? 0),
                  reduceOnly,
                  tif: isSpot ? 'Gtc' : (formData.scaleTif ?? 'Gtc'),
                  szDecimals,
                  sizeSkew: getScaleOrderSizeSkew(
                    formData.scaleSizeDistribution,
                  ),
                  assetType: isSpot ? 'spot' : 'perp',
                },
              );
            return result;
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.PLACE_ORDER,
      });
    },
  );

  placeTwapOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        expectedAccountAddress?: string;
        expectedSigner?: IPerpsOrderSigner;
        formData?: IOrderFormData;
        price?: string;
        triggerAbove?: boolean;
      },
    ) => {
      const formData = params.formData || get(tradingFormAtom());

      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const [
              activeAccount,
              activeTradeInstrument,
              activeAssetValue,
              activeAssetCtxValue,
              activeAssetDataValue,
              activePositionsValue,
              env,
            ] = await Promise.all([
              perpsActiveAccountAtom.get(),
              Promise.resolve(get(activeTradeInstrumentAtom())),
              perpsActiveAssetAtom.get(),
              perpsActiveAssetCtxAtom.get(),
              perpsActiveAssetDataAtom.get(),
              Promise.resolve(get(perpsActivePositionAtom())),
              Promise.resolve(get(tradingFormEnvAtom())),
            ]);

            const isSpot = activeTradeInstrument.mode === 'spot';
            const spotActiveAssetCtxValue = isSpot
              ? await spotActiveAssetCtxAtom.get()
              : undefined;
            if (isSpot) {
              // The quote read here is the order's as well.
              if (
                spotActiveAssetCtxValue &&
                spotActiveAssetCtxValue.coin !== activeTradeInstrument.coin
              ) {
                throw new OneKeyLocalError(
                  getPerpsTargetMarketDataChangedMessage(),
                );
              }
            } else {
              ContextJotaiActionsHyperliquid._assertOrderMarketOfAsset({
                assetId: params.assetId,
                activeAsset: activeAssetValue,
                activeAssetCtx: activeAssetCtxValue,
                activeAssetData: activeAssetDataValue,
                expectedAccountAddress: params.expectedAccountAddress,
                usesTradeCapacity:
                  formData.sizeInputMode === EPerpsSizeInputMode.SLIDER,
              });
            }
            if (
              isSpot &&
              (typeof params.assetId !== 'number' ||
                !Number.isFinite(params.assetId))
            ) {
              throw new OneKeyLocalError(
                'Spot asset metadata not loaded. Please try again.',
              );
            }

            const minutes = Number(formData.twapDurationMinutes ?? 0);
            if (!isValidTwapDuration(minutes)) {
              throw new OneKeyLocalError(
                `TWAP duration must be ${TWAP_MIN_DURATION_MINUTES}-${TWAP_MAX_DURATION_MINUTES} minutes`,
              );
            }

            const markPriceBN = new BigNumber(
              isSpot
                ? (spotActiveAssetCtxValue?.ctx?.markPrice ?? '')
                : (activeAssetCtxValue?.ctx?.markPrice ??
                    activeAssetDataValue?.markPx ??
                    env.markPrice ??
                    ''),
            );
            const sizePriceBN = isSpot
              ? new BigNumber(params.price ?? env.markPrice ?? '')
              : markPriceBN;
            if (
              !sizePriceBN.isFinite() ||
              sizePriceBN.lte(0) ||
              ((formData.twapTriggerPrice?.trim() ||
                formData.twapStopPrice?.trim()) &&
                (!markPriceBN.isFinite() || markPriceBN.lte(0)))
            ) {
              throw new OneKeyLocalError(
                'Market price unavailable, please try again',
              );
            }

            const szDecimals = isSpot
              ? (activeTradeInstrument.universe?.baseSzDecimals ??
                env.szDecimals ??
                2)
              : (activeAssetValue?.universe?.szDecimals ?? env.szDecimals ?? 2);
            const reduceOnly = !isSpot && Boolean(formData.twapReduceOnly);
            const position = reduceOnly
              ? activePositionsValue.activePositions.find(
                  (pos) => pos.position.coin === activeTradeInstrument.coin,
                )?.position
              : undefined;
            const orderSize = resolveSubmittedSize(formData, {
              spot: isSpot ? activeTradeInstrument : undefined,
              openingPerp: !isSpot && !reduceOnly,
              maxSize:
                params.formData?.reviewedSize !== undefined
                  ? getReduceOnlyPositionMaxSize({
                      reduceOnly,
                      side: formData.side,
                      positionSize: position?.szi,
                      szDecimals,
                    })
                  : undefined,
              price: sizePriceBN.toFixed(),
              markPrice: sizePriceBN.toFixed(),
              maxTradeSzs: isSpot
                ? env.maxTradeSzs
                : activeAssetDataValue?.maxTradeSzs,
              leverageValue: isSpot ? 1 : activeAssetDataValue?.leverage?.value,
              fallbackLeverage: isSpot
                ? 1
                : activeAssetValue?.universe?.maxLeverage,
              szDecimals,
            });
            const resolvedSizeBN = new BigNumber(orderSize.size);
            if (!resolvedSizeBN.isFinite() || resolvedSizeBN.lte(0)) {
              throw new OneKeyLocalError('Order size is required');
            }

            if (
              !isTwapTotalNotionalValid({
                size: resolvedSizeBN,
                price: sizePriceBN,
                szDecimals,
              })
            ) {
              throw new OneKeyLocalError(
                normalizeErrorProps({
                  key: ETranslations.perp_twap_min_order_notional__msg,
                  info: { amount: TWAP_MIN_ORDER_NOTIONAL },
                }),
              );
            }

            if (reduceOnly) {
              const snapshotError = getReduceOnlyPositionSnapshotError({
                reduceOnly,
                accountAddress: activeAccount?.accountAddress,
                positionsAccountAddress: activePositionsValue.accountAddress,
              });
              if (snapshotError) {
                throw new OneKeyLocalError(snapshotError);
              }
              const reduceOnlyError = getReduceOnlyOrderGuardError({
                reduceOnly,
                side: formData.side,
                size: resolvedSizeBN,
                positionSize: position?.szi,
                missingPositionMessage:
                  'Reduce-only TWAP requires an opposite open position',
                exceedsPositionMessage:
                  'Reduce-only TWAP size exceeds the current position',
              });
              if (reduceOnlyError) {
                throw new OneKeyLocalError(reduceOnlyError);
              }
            }

            const result =
              await backgroundApiProxy.serviceHyperliquidExchange.placeTwapOrder(
                {
                  assetId: params.assetId,
                  expectedAccountAddress: params.expectedAccountAddress,
                  expectedSigner: params.expectedSigner,
                  isBuy: formData.side === 'long',
                  ...orderSize,
                  reduceOnly,
                  minutes,
                  randomize: formData.twapRandomize ?? true,
                  triggerPrice: formData.twapTriggerPrice?.trim(),
                  triggerAbove: params.triggerAbove,
                  stopPrice: formData.twapStopPrice?.trim(),
                  referencePrice: sizePriceBN.toFixed(),
                  markPrice: markPriceBN.toFixed(),
                  szDecimals,
                },
              );
            void this.loadTwapData.call(set);
            return result;
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.PLACE_ORDER,
      });
    },
  );

  placeSpotOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        expectedAccountAddress?: string;
        expectedSigner?: IPerpsOrderSigner;
        formData?: IOrderFormData;
        price: string;
        slippage?: number;
      },
    ) => {
      const formData: IOrderFormData =
        params.formData || get(tradingFormAtom());
      const env = get(tradingFormEnvAtom());

      // If spot meta failed to load, assetId is undefined —
      // we must not forward that to the exchange.
      if (
        typeof params.assetId !== 'number' ||
        !Number.isFinite(params.assetId)
      ) {
        throw new OneKeyLocalError(
          'Spot asset metadata not loaded. Please try again.',
        );
      }

      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const resolvedSize = resolveOrderSize(formData, {
              spot: get(activeTradeInstrumentAtom()),
              price: params.price,
              maxTradeSzs: env.maxTradeSzs,
              szDecimals: env.szDecimals,
            });

            return await backgroundApiProxy.serviceHyperliquidExchange.placeSpotOrder(
              {
                assetId: params.assetId,
                expectedAccountAddress: params.expectedAccountAddress,
                expectedSigner: params.expectedSigner,
                isBuy: formData.side === 'long',
                sz: resolvedSize,
                ...(formData.type === 'limit' &&
                  formData.sizeInputMode === EPerpsSizeInputMode.SLIDER &&
                  formData.reviewedSize !== undefined && {
                    fromSpotSlider: true,
                  }),
                limitPx: params.price,
                orderType: formData.type,
                slippage: params.slippage,
                szDecimals: env.szDecimals,
              },
            );
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.PLACE_ORDER,
      });
    },
  );

  submitOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        expectedAccountAddress: string | undefined;
        expectedSigner: IPerpsOrderSigner | undefined;
        reviewedMarket?: IOrderOpenParams['reviewedMarket'];
        tradingUiMode?: IPerpsTradingUiMode;
        formData?: IOrderFormData;
        slippage?: number;
        price: string;
        twapTriggerAbove?: boolean;
      },
    ) => {
      const formData = params.formData || get(tradingFormAtom());
      // Dispatchers below own exchange feedback. Only wrap preflight here so
      // callers also see failures that occur before an order is dispatched.
      const submitInstrument = await withToast({
        actionType: EActionType.ORDER_OPEN,
        shouldShowSuccess: () => false,
        asyncFn: async () => {
          if (!params.expectedAccountAddress || !params.expectedSigner) {
            throw new OneKeyLocalError(getPerpsActiveAccountChangedMessage());
          }
          const activeTradeInstrument = get(activeTradeInstrumentAtom());
          const instrument = resolveSubmitOrderTradeInstrument({
            activeTradeInstrument,
            assetId: params.assetId,
          });
          if (!instrument) {
            throw new OneKeyLocalError(
              'Trading market changed. Please review and submit again.',
            );
          }
          // The order takes this token's asset with the price and sizes of the
          // market the background holds, which another page can have moved to
          // another token, e.g. an extension tab that took the market: the asset,
          // the quote and the size data must all be this token's.
          if (!(await isPerpsOrderFormDataOfInstrument(instrument))) {
            throw new OneKeyLocalError(
              getPerpsTargetMarketDataChangedMessage(),
            );
          }
          const tradingMode = instrument.mode;

          const { perpConfigCommon } = await perpsCommonConfigPersistAtom.get();
          if (
            perpConfigCommon?.ipDisablePerp ||
            (tradingMode === 'perp' && perpConfigCommon?.disablePerpActionPerp)
          ) {
            throw new OneKeyLocalError(
              normalizeErrorProps({
                key: perpConfigCommon?.ipDisablePerp
                  ? ETranslations.trading_unavailable__action
                  : ETranslations.perp_button_disable_perp,
              }),
            );
          }

          if (tradingMode === 'spot' && formData.orderMode === 'trigger') {
            throw new OneKeyLocalError(
              'This order type is not supported in spot mode',
            );
          }
          if (
            !ContextJotaiActionsHyperliquid._isTradeInstrumentEqual(
              instrument,
              get(activeTradeInstrumentAtom()),
            )
          ) {
            throw new OneKeyLocalError(
              getPerpsTargetMarketDataChangedMessage(),
            );
          }
          return instrument;
        },
      });
      const tradingMode = submitInstrument.mode;
      const order = {
        assetId: params.assetId,
        expectedAccountAddress: params.expectedAccountAddress,
        expectedSigner: params.expectedSigner,
        formData,
      };

      if (formData.orderMode === 'twap') {
        return this.placeTwapOrder.call(set, {
          ...order,
          price: params.price,
          triggerAbove: params.twapTriggerAbove,
        });
      }

      if (formData.orderMode === 'scale') {
        return this.placeScaleOrder.call(set, order);
      }

      if (tradingMode === 'spot') {
        return this.placeSpotOrder.call(set, {
          ...order,
          slippage: params.slippage,
          price: params.price,
        });
      }

      if (formData.orderMode === 'trigger') {
        return this.triggerOrder.call(set, {
          ...order,
          // Use the reviewed mid, never a limit input left over from another mode.
          // The trigger and its execution price have their own fields.
          formData: { ...formData, price: params.price },
          slippage: params.slippage,
        });
      }

      return this.orderOpen.call(set, {
        ...order,
        reviewedMarket: params.reviewedMarket,
        tradingUiMode: params.tradingUiMode,
        slippage: params.slippage,
        price: params.price,
      });
    },
  );

  updateLeverage = contextAtomMethod(
    async (
      get,
      set,
      params: {
        tradingUiMode?: IPerpsTradingUiMode;
        asset: number;
        expectedAccountAddress?: string;
        leverage: number;
        isCross: boolean;
      },
    ): Promise<{ leverage: number; isCross: boolean }> => {
      return withToast({
        asyncFn: async () => {
          await backgroundApiProxy.serviceHyperliquidExchange.updateLeverage(
            {
              asset: params.asset,
              leverage: params.leverage,
              isCross: params.isCross,
            },
            {
              expectedAccountAddress: params.expectedAccountAddress,
              tradingUiMode: params.tradingUiMode,
            },
          );

          const formData = get(tradingFormAtom());
          set(tradingFormAtom(), { ...formData, leverage: params.leverage });

          return { leverage: params.leverage, isCross: params.isCross };
        },
        actionType: EActionType.UPDATE_LEVERAGE,
        args: [params.isCross ? 'Cross' : 'Isolated', params.leverage],
      });
    },
  );

  updateIsolatedMargin = contextAtomMethod(
    async (
      get,
      set,
      params: {
        tradingUiMode?: IPerpsTradingUiMode;
        asset: number;
        expectedAccountAddress?: string;
        isBuy: boolean;
        ntli: number;
      },
    ): Promise<void> => {
      return withToast({
        asyncFn: async () => {
          await backgroundApiProxy.serviceHyperliquidExchange.updateIsolatedMargin(
            {
              asset: params.asset,
              isBuy: params.isBuy,
              ntli: params.ntli,
            },
            {
              expectedAccountAddress: params.expectedAccountAddress,
              tradingUiMode: params.tradingUiMode,
            },
          );
        },
        actionType: EActionType.UPDATE_ISOLATED_MARGIN,
      });
    },
  );

  // Account params come from the React layer: perpsActiveAccountAtom reads null
  // here under PerpsProviderMirror.
  updateAccountAbstractionMode = contextAtomMethod(
    async (
      _,
      _set,
      params: {
        userAccountId: string;
        userAddress: string;
        abstraction: IAccountModeAbstraction;
      },
    ): Promise<void> => {
      return withToast({
        asyncFn: async () => {
          // External signatures expire in the background before submission.
          // A shorter UI deadline would allow a retry while signing is still active.
          if (
            accountUtils.isExternalAccount({ accountId: params.userAccountId })
          ) {
            await backgroundApiProxy.serviceHyperliquidExchange.setAbstractionWithUserWallet(
              params,
            );
          } else {
            await setAbstractionWithUserWalletTimeout(params);
          }
          await backgroundApiProxy.serviceHyperliquid.refreshUserAbstractionMode(
            params.userAddress as HL.IHex,
            params.abstraction,
          );
        },
        actionType: EActionType.SET_ACCOUNT_MODE,
      });
    },
  );

  ordersClose = contextAtomMethod(
    async (
      _get,
      _set,
      params: IOrderCloseParams[],
      context: IPerpsTradeAnalyticsContext & {
        expectedAccountAddress: string;
        expectedSigner: IPerpsOrderSigner;
      },
    ) => {
      return withToast({
        asyncFn: () =>
          backgroundApiProxy.serviceHyperliquidExchange.ordersClose(
            params,
            context,
          ),
        actionType: params[0]?.limitPx
          ? EActionType.LIMIT_ORDER_CLOSE
          : EActionType.ORDERS_CLOSE,
      });
    },
  );

  // The open order that amendChartOrder and cancelChartOrder act on.
  getChartOrder = contextAtomMethod(
    async (
      get,
      _set,
      params: { oid: number; expectedAccountAddress?: string },
    ) => this.findChartOrder(get, params.oid, params.expectedAccountAddress),
  );

  amendChartOrder = contextAtomMethod(
    async (
      get,
      _set,
      params: {
        coin: string;
        oid: number;
        newPrice: string;
        expectedAccountAddress?: string;
        // The order as the user approved it. A fill or another change since
        // then must not be signed, since the request carries the live size.
        expectedOrder?: Pick<
          HL.IPerpsFrontendOrder,
          'sz' | 'reduceOnly' | 'orderType'
        >;
      },
    ) => {
      // Side stays as placed — HL rejects modify that flips isBuy.
      return withToast({
        asyncFn: async () => {
          const expectedSigner = captureOrderSigner();
          const existing = await this.findChartOrder(get, params.oid);
          if (!existing) {
            throw new OneKeyLocalError(getPerpsOrderChangedMessage());
          }
          if (existing.coin !== params.coin) {
            throw new OneKeyLocalError(getPerpsOrderChangedMessage());
          }
          const { expectedOrder } = params;
          if (
            expectedOrder &&
            (!new BigNumber(existing.sz).eq(expectedOrder.sz) ||
              existing.reduceOnly !== expectedOrder.reduceOnly ||
              existing.orderType !== expectedOrder.orderType)
          ) {
            throw new OneKeyLocalError(getPerpsOrderChangedMessage());
          }
          if (params.expectedAccountAddress) {
            const activeAccount = await perpsActiveAccountAtom.get();
            if (
              normalizePerpsAccountAddress(activeAccount.accountAddress) !==
              normalizePerpsAccountAddress(params.expectedAccountAddress)
            ) {
              throw new OneKeyLocalError(getPerpsOrderChangedMessage());
            }
          }
          const amendKind = getPerpsOrderAmendKind(existing);
          if (!amendKind) {
            throw new OneKeyLocalError(getPerpsOrderChangedMessage());
          }
          return backgroundApiProxy.serviceHyperliquidExchange.amendOrderPriceByOid(
            {
              coin: params.coin,
              oid: params.oid,
              newPrice: params.newPrice,
              isBuy: existing.side === 'B',
              size: existing.sz,
              reduceOnly: existing.reduceOnly,
              amendKind,
              cloid: existing.cloid,
              expectedSigner,
              ...(params.expectedAccountAddress
                ? { expectedAccountAddress: params.expectedAccountAddress }
                : {}),
            },
          );
        },
        actionType: EActionType.MODIFY_ORDER,
      });
    },
  );

  chaseOrder = contextAtomMethod(
    async (
      get,
      _set,
      params: {
        tradingUiMode?: IPerpsTradingUiMode;
        coin: string;
        oid: number;
        newPrice: string;
        expiresAfter: number;
        expectedAccountAddress: string;
        expectedSigner: IPerpsOrderSigner;
      },
    ) => {
      return withToast({
        asyncFn: async () => {
          const existing = await this.findChartOrder(
            get,
            params.oid,
            params.expectedAccountAddress,
          );
          if (!existing) {
            throw new OneKeyLocalError(getPerpsOrderChangedMessage());
          }
          const amendKind = getPerpsChaseOrderAmendKind(existing);
          const remainingSize = new BigNumber(existing.sz);
          if (
            existing.coin !== params.coin ||
            isSpotInstrument(existing.coin) ||
            !amendKind ||
            !remainingSize.isFinite() ||
            remainingSize.lte(0)
          ) {
            throw new OneKeyLocalError(
              getPerpsOrderNoLongerEligibleForChaseMessage(),
            );
          }
          // Preserve queue priority for unchanged ALO orders; same-price GTC orders
          // still need amendment to enforce post-only execution.
          if (
            existing.tif === 'Alo' &&
            new BigNumber(existing.limitPx).eq(params.newPrice)
          ) {
            return undefined;
          }
          return backgroundApiProxy.serviceHyperliquidExchange
            .amendOrderPriceByOid({
              coin: params.coin,
              tradingUiMode: params.tradingUiMode,
              oid: params.oid,
              newPrice: params.newPrice,
              expiresAfter: params.expiresAfter,
              isBuy: existing.side === 'B',
              size: existing.sz,
              reduceOnly: existing.reduceOnly,
              amendKind,
              cloid: existing.cloid,
              expectedAccountAddress: params.expectedAccountAddress,
              expectedSigner: params.expectedSigner,
            })
            .catch((error: unknown) => {
              if (
                (error as OneKeyLocalError | null)?.key ===
                ETranslations.buy_error_quote_expired__msg
              ) {
                return 'expired' as const;
              }
              throw error;
            });
        },
        actionType: EActionType.MODIFY_ORDER,
        shouldShowSuccess: (result) =>
          result !== undefined && result !== 'expired',
      });
    },
  );

  cancelChartOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        oid: number;
        coin?: string;
        expectedAccountAddress?: string;
      },
    ) => {
      // Inner cancelOrder owns the CANCEL_ORDER toast; emit our own
      // error toast for pre-network validation so failures aren't silent.
      const expectedSigner = captureOrderSigner();
      const existing = await this.findChartOrder(get, params.oid);
      if (!existing || (params.coin && existing.coin !== params.coin)) {
        Toast.error({
          title: getPerpsOrderChangedMessage(),
        });
        return undefined;
      }
      // A lookup that fails ends like one that finds nothing: with the
      // toast below, so the order is not taken for cancelled.
      const symbolMeta = await backgroundApiProxy.serviceHyperliquid
        .getSymbolMeta({ coin: existing.coin })
        .catch((error: unknown) => {
          defaultLogger.app.error.log(
            `[HyperliquidActions.cancelChartOrder] failed at loadSymbolMeta: ${formatErrorKind(
              error,
            )}`,
          );
          return undefined;
        });
      if (!symbolMeta) {
        Toast.error({
          title: getPerpsTokenInfoNotFoundMessage(),
        });
        return undefined;
      }
      return this.cancelOrder.call(set, {
        orders: [{ assetId: symbolMeta.assetId, oid: params.oid }],
        expectedAccountAddress: params.expectedAccountAddress,
        expectedSigner,
      });
    },
  );

  cancelOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        tradingUiMode?: IPerpsTradingUiMode;
        orders: Array<{
          assetId: number;
          oid: number;
        }>;
        showToast?: boolean;
        expectedAccountAddress?: string;
        expectedSigner: IPerpsOrderSigner;
      },
    ) => {
      return withToast({
        asyncFn: async () => {
          const cancels = params.orders.map((order) => ({
            assetId: order.assetId,
            oid: order.oid,
          }));
          const result =
            await backgroundApiProxy.serviceHyperliquidExchange.cancelOrder(
              cancels,
              {
                expectedAccountAddress: params.expectedAccountAddress,
                expectedSigner: params.expectedSigner,
                tradingUiMode: params.tradingUiMode,
              },
            );
          if (params.expectedAccountAddress) {
            const activeAccount = await perpsActiveAccountAtom.get();
            if (
              normalizePerpsAccountAddress(activeAccount.accountAddress) !==
              normalizePerpsAccountAddress(params.expectedAccountAddress)
            )
              return result;
          }

          // Track canceled order ids so UI can remove them immediately
          for (const o of params.orders) {
            this.canceledOrderIds.add(o.oid);
          }

          // Optimistically remove canceled orders from atom
          const prev = get(perpsActiveOpenOrdersAtom());
          const openOrders = prev.openOrders.filter(
            (o) => !this.canceledOrderIds.has(o.oid),
          );
          const openOrdersByCoin = this.buildOpenOrdersByCoinMap(
            openOrders,
            prev.openOrdersByCoin,
          );
          this.openOrdersByDexCache.forEach((orders, dex) => {
            this.openOrdersByDexCache.set(
              dex,
              filterCanceledOpenOrders(orders, this.canceledOrderIds),
            );
          });
          set(perpsActiveOpenOrdersAtom(), {
            ...prev,
            openOrders,
            openOrdersByCoin,
          });

          const prevSpot = await spotActiveOpenOrdersAtom.get();
          if (
            params.expectedAccountAddress &&
            normalizePerpsAccountAddress(prevSpot.accountAddress) !==
              normalizePerpsAccountAddress(params.expectedAccountAddress)
          )
            return result;
          const nextSpotOpenOrders = prevSpot.openOrders.filter(
            (o) => !this.canceledOrderIds.has(o.oid),
          );
          await spotActiveOpenOrdersAtom.set({
            ...prevSpot,
            openOrders: nextSpotOpenOrders,
          });

          return result;
        },
        actionType: EActionType.CANCEL_ORDER,
        args: [params.orders.length],
      });
    },
  );

  cancelTwapOrder = contextAtomMethod(
    async (
      get,
      set,
      params: {
        assetId: number;
        twapId: number;
        expectedAccountAddress: string;
        expectedSigner: IPerpsOrderSigner;
      },
    ) => {
      return withToast({
        asyncFn: async () => {
          const result =
            await backgroundApiProxy.serviceHyperliquidExchange.cancelTwapOrder(
              {
                assetId: params.assetId,
                twapId: params.twapId,
              },
              {
                expectedAccountAddress: params.expectedAccountAddress,
                expectedSigner: params.expectedSigner,
              },
            );

          if (params.expectedAccountAddress) {
            const activeAccount = await perpsActiveAccountAtom.get();
            if (
              normalizePerpsAccountAddress(activeAccount.accountAddress) !==
              normalizePerpsAccountAddress(params.expectedAccountAddress)
            )
              return result;
          }

          const prev = get(perpsActiveTwapOrdersAtom());
          if (
            params.expectedAccountAddress &&
            normalizePerpsAccountAddress(prev.accountAddress) !==
              normalizePerpsAccountAddress(params.expectedAccountAddress)
          )
            return result;

          this.canceledTwapIds.add(params.twapId);

          const twapOrders = this.filterCanceledTwapOrders(prev.twapOrders);
          set(perpsActiveTwapOrdersAtom(), {
            ...prev,
            twapOrders,
            twapOrdersByCoin: buildTwapOrdersByCoinMap(twapOrders),
          });
          void this.loadTwapData.call(set);
          return result;
        },
        actionType: EActionType.CANCEL_ORDER,
        args: [1],
      });
    },
  );

  setPositionTpsl = contextAtomMethod(
    async (
      get,
      set,
      params: {
        tradingUiMode?: IPerpsTradingUiMode;
        assetId: number;
        expectedAccountAddress: string;
        positionSize: string;
        isBuy: boolean;
        tpTriggerPx?: string;
        slTriggerPx?: string;
        slippage?: number;
        showToast?: boolean;
      },
    ) => {
      return withToast({
        asyncFn: async () => {
          set(tradingLoadingAtom(), true);
          try {
            const result =
              await backgroundApiProxy.serviceHyperliquidExchange.setPositionTpsl(
                {
                  assetId: params.assetId,
                  tradingUiMode: params.tradingUiMode,
                  expectedAccountAddress: params.expectedAccountAddress,
                  expectedSigner: captureOrderSigner(),
                  positionSize: params.positionSize,
                  isBuy: params.isBuy,
                  tpTriggerPx: params.tpTriggerPx,
                  slTriggerPx: params.slTriggerPx,
                  slippage: params.slippage,
                },
              );
            return result;
          } finally {
            set(tradingLoadingAtom(), false);
          }
        },
        actionType: EActionType.SET_POSITION_TPSL,
      });
    },
  );

  withdraw = contextAtomMethod(async (get, set, params: IWithdrawParams) => {
    return withToast({
      asyncFn: async () => {
        await backgroundApiProxy.serviceHyperliquidExchange.withdraw(params);
      },
      actionType: EActionType.WITHDRAW,
      args: [params.amount],
    });
  });

  ensureTradingEnabled = contextAtomMethod(
    async (_get, _set, runEnableTradingFlow: IRunEnableTradingFlow) => {
      const info = await perpsActiveAccountStatusAtom.get();
      if (!info.canTrade) {
        await runEnableTradingFlow();
        throw new OneKeyLocalError(getPerpsTradingNotEnabledMessage());
      }
    },
  );

  tokenSzDecimalsCache: {
    [coin: string]: number | null | undefined;
  } = {};

  getTokenSzDecimals = contextAtomMethod(
    async (get, _set, params: { coin: string }) => {
      const { coin } = params;
      const cached = this.tokenSzDecimalsCache[coin];
      if (cached !== undefined) {
        return cached;
      }

      let szDecimals: number | null = null;
      try {
        const tokenInfo =
          await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
            coin,
          });
        szDecimals = tokenInfo?.universe?.szDecimals ?? null;
      } finally {
        this.tokenSzDecimalsCache[coin] = szDecimals;
      }
      return szDecimals;
    },
  );

  getMidPrice = contextAtomMethod(
    async (get, set, params: { coin: string }) => {
      const { coin } = params;
      const allMids = get(perpsAllMidsAtom());
      const szDecimals = await this.getTokenSzDecimals.call(set, { coin });
      const mid = allMids?.mids?.[coin];
      const midValue = new BigNumber(mid || '');

      let midFormattedByDecimals = mid;
      if (isNil(szDecimals) || Number.isNaN(szDecimals)) {
        midFormattedByDecimals = mid;
      } else {
        midFormattedByDecimals = formatPriceToSignificantDigits(
          mid,
          szDecimals,
        );
      }

      if (midValue.isNaN() || midValue.isLessThanOrEqualTo(0)) {
        return { mid: undefined, midFormattedByDecimals: undefined };
      }

      return {
        mid,
        midFormattedByDecimals,
      };
    },
  );

  closeAllPositions = contextAtomMethod(
    async (
      get,
      set,
      type: 'market' | 'limit' = 'market',
      filterByCoin: string | undefined,
      expectedAccountAddress: string,
    ) => {
      return withToast({
        asyncFn: async () => {
          const session = getPerpsPositionSession();
          const expectedSigner = captureOrderSigner();
          const { activePositions: positions, accountAddress } = get(
            perpsActivePositionAtom(),
          );
          if (
            !expectedAccountAddress ||
            normalizePerpsAccountAddress(accountAddress) !==
              normalizePerpsAccountAddress(expectedAccountAddress)
          ) {
            const message = getPerpsActiveAccountChangedMessage();
            Toast.error({ title: message });
            throw new OneKeyLocalError(message);
          }

          // Apply filter if specified
          const filteredPositions = filterByCoin
            ? positions.filter((p) => p.position.coin === filterByCoin)
            : positions;

          if (filteredPositions.length === 0) {
            console.warn('No positions to close');
            return;
          }

          // Get symbol metadata for all positions
          const symbolsMetaMap =
            await backgroundApiProxy.serviceHyperliquid.getSymbolsMetaMap({
              coins: filteredPositions.map((p) => p.position.coin),
            });

          // The main-runtime atom carries no age marker, so every coin is
          // priced by the background owner (fresh snapshot or per-dex REST),
          // matching the single close submit path.
          const midPrices = await Promise.all(
            filteredPositions.map(async (p) => {
              const { coin } = p.position;
              try {
                return {
                  coin,
                  midPrice:
                    await backgroundApiProxy.serviceHyperliquid.getMarketOrderReferencePrice(
                      coin,
                    ),
                };
              } catch (error) {
                console.warn(`Failed to get mid price for ${coin}:`, error);
                return { coin, midPrice: null };
              }
            }),
          );

          const midPriceMap = Object.fromEntries(
            midPrices.map((item) => [item.coin, item.midPrice]),
          );

          // Never close a subset silently: a position without a price would
          // be dropped while the rest reports success.
          const unpricedCoins = filteredPositions
            .map((p) => p.position.coin)
            .filter((coin) => !symbolsMetaMap[coin] || !midPriceMap[coin]);
          if (unpricedCoins.length > 0) {
            // TODO(i18n): same pre-existing literal as ClosePositionModal.
            const message = 'Unable to get current market price';
            Toast.error({ title: message });
            throw new OneKeyLocalError(
              `${message}: ${unpricedCoins.join(', ')}`,
            );
          }

          // Prepare close orders for all positions
          const positionsToClose = filteredPositions
            .map((positionItem) => {
              const position = positionItem.position;
              const tokenInfo = symbolsMetaMap[position.coin];
              const midPrice = midPriceMap[position.coin];

              if (!tokenInfo || !midPrice) {
                console.warn(`Missing data for position ${position.coin}`);
                return null;
              }

              const positionSize = new BigNumber(position.szi || '0')
                .abs()
                .toFixed();
              const isLongPosition = new BigNumber(position.szi || '0').gte(0);

              if (type === 'limit') {
                return {
                  assetId: tokenInfo.assetId,
                  isBuy: isLongPosition,
                  size: positionSize,
                  limitPx: formatPriceToSignificantDigits(
                    midPrice,
                    tokenInfo.universe?.szDecimals,
                  ),
                };
              }

              return {
                assetId: tokenInfo.assetId,
                isBuy: isLongPosition,
                size: positionSize,
                midPx: midPrice,
              };
            })
            .filter(Boolean);

          if (positionsToClose.length === 0) {
            console.warn('No valid positions to close or data unavailable');
            return;
          }

          if (session !== getPerpsPositionSession()) {
            const message = getPerpsPositionOrAccountChangedMessage();
            Toast.error({ title: message });
            throw new OneKeyLocalError(message);
          }
          await this.ordersClose.call(set, positionsToClose, {
            expectedAccountAddress,
            expectedSigner,
          });
        },
      });
    },
  );

  showSetPositionTpslUI = contextAtomMethod(
    async (
      _get,
      _set,
      params: {
        tradingUiMode?: IPerpsTradingUiMode;
        position: IPerpsAssetPosition['position'];
        expectedAccountAddress: string;
        isMobile: boolean;
        onShowDialog: (params: {
          expectedAccountAddress: string;
          tradingUiMode?: IPerpsTradingUiMode;
          coin: string;
          szDecimals: number;
          assetId: number;
        }) => void;
        navigation: IAppNavigation;
      },
    ) => {
      const { position, isMobile, onShowDialog } = params;

      let tokenInfo;
      try {
        tokenInfo = await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
          coin: position.coin,
        });
      } catch (error) {
        defaultLogger.app.error.log(
          `[HyperliquidActions.showSetPositionTpslUI] Failed to load symbol meta for ${position.coin}: ${String(error)}`,
        );
        Toast.error({
          title: getPerpsTokenInfoNotFoundMessage(),
        });
        return;
      }

      if (!tokenInfo) {
        defaultLogger.app.error.log(
          `[HyperliquidActions.showSetPositionTpslUI] Token info not found for ${position.coin}`,
        );
        Toast.error({
          title: getPerpsTokenInfoNotFoundMessage(),
        });
        return;
      }

      const tpslParams = {
        expectedAccountAddress: params.expectedAccountAddress,
        tradingUiMode: params.tradingUiMode,
        coin: position.coin,
        szDecimals: tokenInfo.universe?.szDecimals ?? 2,
        assetId: tokenInfo.assetId,
      };

      if (isMobile) {
        params.navigation.pushModal(EModalRoutes.PerpModal, {
          screen: EModalPerpRoutes.MobileSetTpsl,
          params: tpslParams,
        });
      } else {
        onShowDialog(tpslParams);
      }
    },
  );

  lastRefreshAllPerpsDataTime = 0;

  refreshAllPerpsData = contextAtomMethod(async (_get, _set) => {
    const now = Date.now();
    if (
      now - this.lastRefreshAllPerpsDataTime <
      timerUtils.getTimeDurationMs({ seconds: 15 })
    ) {
      if (!platformEnv.isNative) {
        Toast.message({
          // eslint-disable-next-line onekey/no-app-locale-main-thread
          title: appLocale.intl.formatMessage({
            id: ETranslations.global_request_limit,
          }),
        });
      }
      return;
    }
    const [primary, publicTrades] = await Promise.allSettled([
      backgroundApiProxy.serviceHyperliquidSubscription.refreshAllPerpsData(),
      import('@onekeyhq/kit/src/views/Perp/hooks/usePerpPublicTrades').then(
        ({ refreshPerpPublicTrades }) => refreshPerpPublicTrades(),
      ),
    ]);
    if (primary.status === 'rejected') throw primary.reason;
    if (publicTrades.status === 'rejected') throw publicTrades.reason;
    if (primary.value) {
      this.lastRefreshAllPerpsDataTime = now;
    }
  });
}

const createActions = memoFn(() => new ContextJotaiActionsHyperliquid());

export function capturePerpsInstrumentChangeGuard(
  expectedTarget?: Pick<IActiveTradeInstrument, 'mode' | 'coin'>,
): () => boolean {
  return createActions().captureActiveInstrumentChangeGuard(expectedTarget);
}

export function useHyperliquidActions() {
  const actions = createActions();

  const updateAllMids = actions.updateAllMids.use();
  const updateWebData2 = actions.updateWebData2.use();
  const updateLedgerUpdates = actions.updateLedgerUpdates.use();
  const loadLedgerUpdatesByRest = actions.loadLedgerUpdatesByRest.use();
  const markAllAssetCtxsRequired = actions.markAllAssetCtxsRequired.use();
  const markAllAssetCtxsNotRequired = actions.markAllAssetCtxsNotRequired.use();
  const updateL2Book = actions.updateL2Book.use();
  const updateBbo = actions.updateBbo.use();
  const updateConnectionState = actions.updateConnectionState.use();

  const updateSubscriptions = actions.updateSubscriptions.use();
  const startSubscriptions = actions.startSubscriptions.use();
  const stopSubscriptions = actions.stopSubscriptions.use();
  const reconnectSubscriptions = actions.reconnectSubscriptions.use();

  const enableTrading = actions.enableTrading.use();

  const clearAllData = actions.clearAllData.use();
  const loadTwapData = actions.loadTwapData.use();

  const updateTradingForm = actions.updateTradingForm.use();
  const resetTradingForm = actions.resetTradingForm.use();
  const setTradingLoading = actions.setTradingLoading.use();

  const placeOrder = actions.placeOrder.use();
  const placeSpotOrder = actions.placeSpotOrder.use();
  const orderOpen = actions.orderOpen.use();
  const placeOrderByCoin = actions.placeOrderByCoin.use();
  const triggerOrder = actions.triggerOrder.use();
  const placeScaleOrder = actions.placeScaleOrder.use();
  const placeTwapOrder = actions.placeTwapOrder.use();
  const submitOrder = actions.submitOrder.use();
  const updateLeverage = actions.updateLeverage.use();
  const updateIsolatedMargin = actions.updateIsolatedMargin.use();
  const updateAccountAbstractionMode =
    actions.updateAccountAbstractionMode.use();
  const ordersClose = actions.ordersClose.use();
  const getChartOrder = actions.getChartOrder.use();
  const amendChartOrder = actions.amendChartOrder.use();
  const chaseOrder = actions.chaseOrder.use();
  const cancelChartOrder = actions.cancelChartOrder.use();
  const cancelOrder = actions.cancelOrder.use();
  const cancelTwapOrder = actions.cancelTwapOrder.use();
  const setPositionTpsl = actions.setPositionTpsl.use();
  const withdraw = actions.withdraw.use();
  const closeAllPositions = actions.closeAllPositions.use();
  const showSetPositionTpslUI = actions.showSetPositionTpslUI.use();

  const ensureOrderBookTickOptionsLoaded =
    actions.ensureOrderBookTickOptionsLoaded.use();
  const setOrderBookTickOption = actions.setOrderBookTickOption.use();
  const changeActiveAsset = actions.changeActiveAsset.use();
  const hydrateUnresolvedActivePerp = actions.hydrateUnresolvedActivePerp.use();
  const changeActiveSpotAsset = actions.changeActiveSpotAsset.use();
  const switchTradeInstrument = actions.switchTradeInstrument.use();
  const publishOrderBookOptions = actions.publishOrderBookOptions.use();
  const captureInstrumentSwitchSubscriptionProof =
    actions.captureInstrumentSwitchSubscriptionProof.use();
  const setTradeRouteViewState = actions.setTradeRouteViewState.use();
  const setTokenSelectorOpen = actions.setTokenSelectorOpen.use();
  const changeActivePerpsAccount = actions.changeActivePerpsAccount.use();
  const ensureTradingEnabled = actions.ensureTradingEnabled.use();
  const refreshAllPerpsData = actions.refreshAllPerpsData.use();
  const getTokenSzDecimals = actions.getTokenSzDecimals.use();
  const getMidPrice = actions.getMidPrice.use();
  const updateAllDexsClearinghouseState =
    actions.updateAllDexsClearinghouseState.use();
  const updateOpenOrders = actions.updateOpenOrders.use();
  const updateTwapStates = actions.updateTwapStates.use();
  const updateTwapHistory = actions.updateTwapHistory.use();
  const updateTwapSliceFills = actions.updateTwapSliceFills.use();
  const updateAllDexsAssetCtxs = actions.updateAllDexsAssetCtxs.use();
  const hydrateAllDexsAssetCtxsSnapshotCache =
    actions.hydrateAllDexsAssetCtxsSnapshotCache.use();

  const currentActions = {
    updateAllMids,
    markAllAssetCtxsRequired,
    markAllAssetCtxsNotRequired,
    updateWebData2,
    updateLedgerUpdates,
    loadLedgerUpdatesByRest,
    updateL2Book,
    updateBbo,
    updateConnectionState,
    changeActiveAsset,
    hydrateUnresolvedActivePerp,
    changeActiveSpotAsset,
    changeActivePerpsAccount,
    updateAllDexsClearinghouseState,
    updateOpenOrders,
    updateAllDexsAssetCtxs,
    hydrateAllDexsAssetCtxsSnapshotCache,

    updateSubscriptions,
    startSubscriptions,
    stopSubscriptions,
    reconnectSubscriptions,
    enableTrading,
    clearAllData,
    loadTwapData,

    updateTradingForm,
    resetTradingForm,
    setTradingLoading,

    placeOrder,
    placeSpotOrder,
    orderOpen,
    placeOrderByCoin,
    triggerOrder,
    placeScaleOrder,
    placeTwapOrder,
    getOrderSigner,
    captureOrderSigner,
    submitOrder,
    updateLeverage,
    updateIsolatedMargin,
    updateAccountAbstractionMode,
    ordersClose,
    getChartOrder,
    amendChartOrder,
    chaseOrder,
    cancelChartOrder,
    cancelOrder,
    cancelTwapOrder,
    setPositionTpsl,
    withdraw,
    closeAllPositions,
    showSetPositionTpslUI,
    ensureTradingEnabled,
    ensureOrderBookTickOptionsLoaded,
    setOrderBookTickOption,
    refreshAllPerpsData,
    getTokenSzDecimals,
    getMidPrice,
    switchTradeInstrument,
    publishOrderBookOptions,
    captureInstrumentSwitchSubscriptionProof,
    setTradeRouteViewState,
    setTokenSelectorOpen,
    updateTwapStates,
    updateTwapHistory,
    updateTwapSliceFills,
  };

  const actionsRef = useRef(currentActions);

  // The Perps context store can be recreated during native restart/route
  // recovery. Keep long-lived event handlers writing to the currently mounted
  // store instead of the one captured on first render.
  actionsRef.current = currentActions;

  return actionsRef;
}
