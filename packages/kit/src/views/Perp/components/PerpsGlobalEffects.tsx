import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';

import { isEqual, noop } from 'lodash';
import { AppState } from 'react-native';

import { useUpdateEffect } from '@onekeyhq/components';
import {
  useAccountIsAutoCreatingAtom,
  useAppIsLockedAtom,
  useIndexedAccountAddressCreationStateAtom,
  usePasswordAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsActiveOrderBookOptionsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/perps';
import {
  perpsActiveOrderBookOptionsAtom,
  usePerpsAccountDisplayReadyAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountRefreshHookAtom,
  usePerpsActiveAssetAtom,
  usePerpsActiveOrderBookOptionsAtom,
  usePerpsBalanceNeedsMarksAtom,
  usePerpsWebSocketConnectedAtom,
  useTradingModeAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/perps';
import { useSpotActiveAssetAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/spot';
import {
  PERPS_EMPTY_ADDRESS,
  PERPS_NETWORK_ID,
} from '@onekeyhq/shared/src/consts/perp';
import { COINTYPE_ETH } from '@onekeyhq/shared/src/engine/engineConsts';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';
import {
  markPerpsColdStartPerf,
  markPerpsColdStartPerfOnce,
  resetPerpsColdStartPerfSession,
} from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import {
  recordPerpsCensus,
  startPerpsCensusTimer,
} from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { useDebugHooksDepsChangedChecker } from '@onekeyhq/shared/src/utils/debug/debugUtils';
import {
  type IPerpsAllDexsAssetCtxsSyncState,
  type IPerpsAllDexsAssetCtxsUpdate,
  reducePerpsAllDexsAssetCtxsUpdate,
} from '@onekeyhq/shared/src/utils/perpsAllDexsAssetCtxsSync';
import { isPerpsUniverseCacheComplete } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import { getPerpsOrderBookTickOptionsWithCache } from '@onekeyhq/shared/src/utils/perpsOrderBookTickOptionsCache';
import { normalizePerpsAccountAddress } from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IBook,
  IWsAllDexsAssetCtxs,
  IWsAllDexsClearinghouseState,
  IWsAllMids,
  IWsBbo,
  IWsOpenOrders,
  IWsTwapStates,
  IWsUserNonFundingLedgerUpdates,
  IWsUserTwapHistory,
  IWsUserTwapSliceFills,
  IWsWebData2,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type {
  EPerpsSubscriptionCategory,
  IPerpsPositionSession,
} from '@onekeyhq/shared/types/hyperliquid/types';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useListenTabFocusState from '../../../hooks/useListenTabFocusState';
import { useLocaleVariant } from '../../../hooks/useLocaleVariant';
import { useNetworkRestore } from '../../../hooks/useNetworkRestore';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import {
  type IActiveTradeInstrument,
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
  useTradeRouteViewStateAtom,
} from '../../../states/jotai/contexts/hyperliquid';
import { capturePerpsInstrumentChangeGuard } from '../../../states/jotai/contexts/hyperliquid/actions';
import {
  getPerpsPositionSession,
  useEffectiveOrderBookTickOptionsAtom,
  usePerpsActiveAssetCtxColdCacheAtom,
} from '../../../states/jotai/contexts/hyperliquid/atoms';
import { markPerpsL2BookReceived } from '../../../states/jotai/contexts/hyperliquid/utils/l2BookUtils';
import { useIsPerpsAccountSelectionResolved } from '../hooks/usePerpsAccountScopedCacheAddress';
import { upsertPerpsActiveAssetCtxColdCacheEntry } from '../hooks/usePerpsActiveAssetCtxDisplay';
import { usePrewarmPerpsTokenSelectorImages } from '../hooks/usePrewarmPerpsTokenSelectorImages';
import {
  getIsPerpPairOverOtherTab,
  useIsPerpPairOverOtherTab,
  useIsPerpTabInFront,
} from '../PerpTabLayout/perpTabLayoutState';
import {
  isTradeInstrumentBackedBySubscriptionState,
  planTradeSubscriptions,
} from '../utils/subscriptionPlanner';

import {
  buildInitialTradeInstrumentSwitchParams,
  requestPerpsAssetCtxsSnapshot,
  resolveInitialPreferredInstrument,
  shouldCheckPerpsAccountStatusOnFocus,
  shouldRunPerpsAccountSelect,
} from './PerpsGlobalEffects.utils';
import { usePerpTokenUrlSync } from './usePerpTokenUrlSync';

const shouldTreatPerpAsFocusedOnMount = !!(
  platformEnv.isExtensionUiExpandTab ||
  platformEnv.isExtensionUiStandaloneWindow
);

let lastRecoveredPerpsLocaleVariant: string | undefined;
let lastRouteSubscriptionStateVersion = 0;

function nextRouteSubscriptionStateVersion() {
  const timeVersion = Date.now() * 1000;
  lastRouteSubscriptionStateVersion = Math.max(
    lastRouteSubscriptionStateVersion + 1,
    timeVersion,
  );
  return lastRouteSubscriptionStateVersion;
}

function resolvePerpRouteFocused(isFocus: boolean) {
  return (
    shouldTreatPerpAsFocusedOnMount || isFocus || getIsPerpPairOverOtherTab()
  );
}

function usePerpRouteFocused() {
  const [isLocked] = useAppIsLockedAtom();
  const isPairOverOtherTab = useIsPerpPairOverOtherTab();
  const isRouteFocused = useRouteIsFocused();
  return isRouteFocused || (isPairOverOtherTab && !isLocked);
}

function hasTradingUniverseCache(data: { universesByDex?: unknown[][] }) {
  return isPerpsUniverseCacheComplete(data.universesByDex);
}

type IActiveInstrumentTarget = Awaited<
  ReturnType<
    typeof backgroundApiProxy.serviceHyperliquid.getActiveTradeInstrumentTarget
  >
>;

// Read the authoritative side rather than this runtime's mirrors: the mirror is
// refreshed by a broadcast whose delivery is not confirmed, and a resync that
// reads a drifted copy switches the user off the pair they picked.
async function resolveActiveInstrumentTarget(): Promise<IActiveInstrumentTarget> {
  return backgroundApiProxy.serviceHyperliquid.getActiveTradeInstrumentTarget();
}

function buildSwitchParamsFromTarget(
  target: IActiveInstrumentTarget,
  options?: {
    force?: boolean;
    allowPerpFallback?: boolean;
    preferredInstrument?: IActiveTradeInstrument;
  },
) {
  return buildInitialTradeInstrumentSwitchParams({
    mode: target.mode,
    spotAsset: target.spotAsset,
    perpAsset: target.perpAsset,
    force: options?.force,
    allowPerpFallback: options?.allowPerpFallback,
    preferredInstrument: options?.preferredInstrument,
  });
}

async function buildActiveInstrumentSwitchParamsFromGlobal(options?: {
  force?: boolean;
  allowPerpFallback?: boolean;
  preferredInstrument?: IActiveTradeInstrument;
}) {
  return buildSwitchParamsFromTarget(
    await resolveActiveInstrumentTarget(),
    options,
  );
}

function useSyncContextOrderBookOptionsToGlobal() {
  const actions = useHyperliquidActions();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [orderBookTickOptions] = useEffectiveOrderBookTickOptionsAtom();

  const orderBookTickOptionsRef = useRef(orderBookTickOptions);
  orderBookTickOptionsRef.current = orderBookTickOptions;
  const activeTradeInstrumentRef = useRef(activeTradeInstrument);
  activeTradeInstrumentRef.current = activeTradeInstrument;

  const isFocusedRef = useRef(shouldTreatPerpAsFocusedOnMount);

  const updateGlobalOrderBookOptions = useCallback(async () => {
    if (!isFocusedRef.current) {
      return;
    }
    const prev = await perpsActiveOrderBookOptionsAtom.get();
    const _activeInstrument = activeTradeInstrumentRef.current;
    const effectiveOrderBookTickOptions = getPerpsOrderBookTickOptionsWithCache(
      orderBookTickOptionsRef.current,
    );

    const l2SubscriptionOptions = (() => {
      const coin = _activeInstrument?.coin;
      if (!coin) {
        return { nSigFigs: null, mantissa: null };
      }
      const stored = effectiveOrderBookTickOptions[coin];
      const nSigFigs = stored?.nSigFigs ?? null;
      const mantissa =
        stored?.mantissa === undefined ? undefined : stored.mantissa;
      return { nSigFigs: nSigFigs ?? null, mantissa: mantissa ?? null };
    })();

    const next: NonNullable<IPerpsActiveOrderBookOptionsAtom> = {
      coin: _activeInstrument?.coin,
      assetId: _activeInstrument?.assetId,
      ...l2SubscriptionOptions,
    };
    if (isEqual(prev, next)) {
      return;
    }
    // Through the service, which takes it only from the page that holds
    // the market: the target of a page another one took it from, e.g. an
    // extension tab, would stop that page's subscriptions.
    await actions.current.publishOrderBookOptions(next);
  }, [actions]);

  useEffect(() => {
    noop(orderBookTickOptions);
    noop(activeTradeInstrument?.coin);
    void updateGlobalOrderBookOptions();
  }, [
    orderBookTickOptions,
    activeTradeInstrument?.coin,
    activeTradeInstrument?.assetId,
    updateGlobalOrderBookOptions,
  ]);

  useListenTabFocusState(
    ETabRoutes.Perp,
    (isFocus: boolean, _isHiddenByModal: boolean) => {
      const nextFocused = resolvePerpRouteFocused(isFocus);
      const isFocusedPrev = isFocusedRef.current;
      isFocusedRef.current = nextFocused;
      if (nextFocused !== isFocusedPrev) {
        void updateGlobalOrderBookOptions();
      }
    },
  );
}

function useTradeRouteViewStateSync() {
  const actions = useHyperliquidActions();
  const prevRouteFocusedRef = useRef<boolean | undefined>(
    shouldTreatPerpAsFocusedOnMount ? true : undefined,
  );

  useListenTabFocusState(
    ETabRoutes.Perp,
    (isFocus: boolean, isHiddenByModal: boolean) => {
      const nextRouteFocused =
        resolvePerpRouteFocused(isFocus) && !isHiddenByModal;
      if (prevRouteFocusedRef.current === nextRouteFocused) {
        return;
      }
      prevRouteFocusedRef.current = nextRouteFocused;
      actions.current.setTradeRouteViewState({
        routeFocused: nextRouteFocused,
      });
      if (nextRouteFocused) {
        resetPerpsColdStartPerfSession();
        markPerpsColdStartPerf('route_focused');
      } else {
        markPerpsColdStartPerf('route_blurred', {
          isFocus,
          isHiddenByModal,
        });
      }
    },
  );

  useEffect(() => {
    const actionsRef = actions.current;
    if (shouldTreatPerpAsFocusedOnMount) {
      resetPerpsColdStartPerfSession();
      markPerpsColdStartPerf('route_focused_on_mount');
      actionsRef.setTradeRouteViewState({
        routeFocused: true,
      });
    }
    return () => {
      actionsRef.setTradeRouteViewState({
        routeFocused: false,
        tokenSelectorOpen: false,
        tradeHistoryDetailsOpen: false,
      });
    };
  }, [actions]);
}

// Caps the perp UI at ~20 Hz for high-frequency channels. Hyperliquid pushes
// l2Book / bbo / allMids many times per second; without this every push
// cascades through every memoized Perp surface (OrderBook, price labels,
// ticker, Wallet USD totals). Leading edge fires instantly so the first value
// after idle lands without delay; trailing edge guarantees the final value
// always lands once the burst stops.
const HIGH_FREQ_CHANNEL_THROTTLE_MS = 50;

// ALL_DEXS_ASSET_CTXS fires ~every 500ms; 1s coalesces token-selector row re-renders.
const ASSET_CTXS_THROTTLE_MS = 1000;

function armThrottledDispatchTimer<T>(
  dirtyRef: { current: T | null },
  timerRef: { current: ReturnType<typeof setTimeout> | null },
  intervalMs: number,
  dispatch: (data: T) => void,
): void {
  timerRef.current = setTimeout(() => {
    timerRef.current = null;
    if (dirtyRef.current) {
      const trailing = dirtyRef.current;
      dirtyRef.current = null;
      startTransition(() => dispatch(trailing));
    }
  }, intervalMs);
}

function scheduleThrottledDispatch<T>(
  dirtyRef: { current: T | null },
  timerRef: { current: ReturnType<typeof setTimeout> | null },
  intervalMs: number,
  dispatch: (data: T) => void,
  data: T,
): void {
  dirtyRef.current = data;
  if (timerRef.current) return;
  const pending = dirtyRef.current;
  dirtyRef.current = null;
  startTransition(() => dispatch(pending));
  armThrottledDispatchTimer(dirtyRef, timerRef, intervalMs, dispatch);
}

function useHydrateFavoritesBarMarketCache() {
  const actions = useHyperliquidActions();

  useEffect(() => {
    void actions.current.hydrateAllDexsAssetCtxsSnapshotCache();
  }, [actions]);
}

function useHyperliquidEventBusListener() {
  const actions = useHyperliquidActions();

  // Throttle ALL_DEXS_ASSET_CTXS to 1s (leading + trailing) — fires every
  // ~500ms and causes high fan-out market row updates.
  const assetCtxsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const assetCtxsDirtyRef = useRef<IWsAllDexsAssetCtxs | null>(null);
  // Snapshot rebuilt from bg's full/patch pushes; see perpsAllDexsAssetCtxsSync.
  const assetCtxsSyncRef = useRef<IPerpsAllDexsAssetCtxsSyncState | null>(null);
  const assetCtxsResyncRef = useRef<{ requestedAt: number; loggedAt?: number }>(
    {
      requestedAt: 0,
    },
  );

  const previousL2BookRef = useRef<IBook | null>(null);
  const l2BookTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const l2BookDirtyRef = useRef<IBook | null>(null);
  const bboTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bboDirtyRef = useRef<IWsBbo | null>(null);
  const allMidsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allMidsDirtyRef = useRef<IWsAllMids | null>(null);

  useEffect(() => {
    const requestAssetCtxsSnapshot = (stage: 'mount' | 'patchMismatch') => {
      void requestPerpsAssetCtxsSnapshot({
        state: assetCtxsResyncRef.current,
        stage,
        request: () =>
          backgroundApiProxy.serviceHyperliquidSubscription.requestAllDexsAssetCtxsSnapshot(),
        reportFailure: (params) =>
          defaultLogger.perp.common.assetCtxsSnapshotRequestFailed(params),
      });
    };
    const dispatchL2Book = (book: IBook) => {
      recordPerpsCensus(`main.dispatch.${ESubscriptionType.L2_BOOK}`);
      void actions.current.updateL2Book(book);
    };
    const handleDataUpdate = (payload: unknown) => {
      const eventPayload = payload as {
        type: EPerpsSubscriptionCategory;
        subType: ESubscriptionType;
        data: any;
        metadata?: { source?: string; timestamp?: number };
        positionSession?: IPerpsPositionSession;
        positionConfirmation?: string;
      };
      const { subType, data } = eventPayload;
      markPerpsColdStartPerfOnce(`event_bus_first_${subType}`, {
        source: eventPayload.metadata?.source,
      });
      const stopHandlerTimer = startPerpsCensusTimer(
        `main.handlerMs.${subType}`,
      );

      try {
        switch (subType) {
          case ESubscriptionType.ALL_MIDS:
            scheduleThrottledDispatch(
              allMidsDirtyRef,
              allMidsTimerRef,
              HIGH_FREQ_CHANNEL_THROTTLE_MS,
              (mids) => {
                recordPerpsCensus(
                  `main.dispatch.${ESubscriptionType.ALL_MIDS}`,
                );
                void actions.current.updateAllMids(mids);
              },
              data as IWsAllMids,
            );
            break;

          case ESubscriptionType.WEB_DATA2: {
            const webData2 = data as IWsWebData2;
            void actions.current.updateWebData2(webData2);
            break;
          }
          case ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE: {
            void actions.current.updateAllDexsClearinghouseState(
              data as IWsAllDexsClearinghouseState,
              eventPayload.positionSession,
              eventPayload.positionConfirmation,
            );
            break;
          }

          case ESubscriptionType.OPEN_ORDERS: {
            void actions.current.updateOpenOrders(data as IWsOpenOrders);
            break;
          }

          case ESubscriptionType.TWAP_STATES: {
            void actions.current.updateTwapStates(data as IWsTwapStates);
            break;
          }

          case ESubscriptionType.USER_TWAP_HISTORY: {
            void actions.current.updateTwapHistory(data as IWsUserTwapHistory);
            break;
          }

          case ESubscriptionType.USER_TWAP_SLICE_FILLS: {
            void actions.current.updateTwapSliceFills(
              data as IWsUserTwapSliceFills,
            );
            break;
          }

          case ESubscriptionType.ALL_DEXS_ASSET_CTXS: {
            const update = data as IPerpsAllDexsAssetCtxsUpdate;
            const nextSync = reducePerpsAllDexsAssetCtxsUpdate(
              assetCtxsSyncRef.current,
              update,
            );
            if (!nextSync) {
              requestAssetCtxsSnapshot('patchMismatch');
              break;
            }
            assetCtxsSyncRef.current = nextSync;
            scheduleThrottledDispatch(
              assetCtxsDirtyRef,
              assetCtxsTimerRef,
              ASSET_CTXS_THROTTLE_MS,
              (ctxs) => {
                recordPerpsCensus(
                  `main.dispatch.${ESubscriptionType.ALL_DEXS_ASSET_CTXS}`,
                );
                void actions.current.updateAllDexsAssetCtxs(ctxs);
              },
              nextSync.snapshot,
            );
            break;
          }

          case ESubscriptionType.L2_BOOK: {
            const rawBook = data as IBook | null;
            if (!rawBook) break;
            const book = markPerpsL2BookReceived(rawBook);
            const previous = previousL2BookRef.current;
            previousL2BookRef.current = book;
            if (
              previous &&
              (previous.coin !== book.coin ||
                previous.nSigFigs !== book.nSigFigs ||
                previous.mantissa !== book.mantissa ||
                Boolean(previous.levels?.[0]?.length) !==
                  Boolean(book.levels?.[0]?.length) ||
                Boolean(previous.levels?.[1]?.length) !==
                  Boolean(book.levels?.[1]?.length))
            ) {
              if (l2BookTimerRef.current) clearTimeout(l2BookTimerRef.current);
              l2BookTimerRef.current = null;
              l2BookDirtyRef.current = null;
              dispatchL2Book(book);
              armThrottledDispatchTimer(
                l2BookDirtyRef,
                l2BookTimerRef,
                HIGH_FREQ_CHANNEL_THROTTLE_MS,
                dispatchL2Book,
              );
              break;
            }
            scheduleThrottledDispatch(
              l2BookDirtyRef,
              l2BookTimerRef,
              HIGH_FREQ_CHANNEL_THROTTLE_MS,
              dispatchL2Book,
              book,
            );
            break;
          }

          case ESubscriptionType.BBO:
            if (data === null) {
              if (bboTimerRef.current) {
                clearTimeout(bboTimerRef.current);
                bboTimerRef.current = null;
              }
              bboDirtyRef.current = null;
              void actions.current.updateBbo(null);
              break;
            }
            scheduleThrottledDispatch(
              bboDirtyRef,
              bboTimerRef,
              HIGH_FREQ_CHANNEL_THROTTLE_MS,
              (bbo) => {
                recordPerpsCensus(`main.dispatch.${ESubscriptionType.BBO}`);
                void actions.current.updateBbo(bbo);
              },
              data as IWsBbo,
            );
            break;

          case ESubscriptionType.USER_NON_FUNDING_LEDGER_UPDATES:
            void actions.current.updateLedgerUpdates(
              data as IWsUserNonFundingLedgerUpdates,
            );
            break;

          case ESubscriptionType.ACTIVE_ASSET_CTX:
            // move to global jotai, updateActiveAssetCtx() in background
            // void actions.current.updateActiveAssetCtx(
            //   data as IWsActiveAssetCtx,
            //   eventPayload.metadata.coin,
            // );
            break;

          case ESubscriptionType.ACTIVE_ASSET_DATA:
            // move to global jotai, updateActiveAssetData() in background
            // void actions.current.updateActiveAssetData(
            //   data as IActiveAssetData,
            //   eventPayload.metadata.coin,
            // );
            break;

          // case ESubscriptionType.BBO:
          //   break;

          default:
        }
      } catch (error) {
        console.error('Failed to process data update:', error);
      }
      stopHandlerTimer();
    };

    const handleConnectionChange = (payload: unknown) => {
      const eventPayload = payload as {
        type: 'connection';
        subType: string;
        data: {
          status: 'connected' | 'disconnected';
          lastConnected: number;
          service: string;
          activeSubscriptions: number;
        };
      };
      const { data } = eventPayload;

      try {
        void actions.current.updateConnectionState({
          isConnected: data.status === 'connected',
        });
      } catch (error) {
        console.error('Failed to process connection change:', error);
      }
    };

    appEventBus.on(EAppEventBusNames.HyperliquidDataUpdate, handleDataUpdate);
    appEventBus.on(
      EAppEventBusNames.HyperliquidConnectionChange,
      handleConnectionChange,
    );
    // bg only sends patches after its first push; a listener that mounts
    // later needs the current snapshot to apply them to.
    assetCtxsSyncRef.current = null;
    requestAssetCtxsSnapshot('mount');

    // Capture actions at effect setup so the cleanup path does not access
    // ref.current directly (react-hooks lint). The store-recreation case
    // (see comment in useHyperliquidActions) only matters for the long-lived
    // event handlers above, which keep reading actions.current.
    const cleanupActions = actions.current;

    return () => {
      if (assetCtxsTimerRef.current) {
        clearTimeout(assetCtxsTimerRef.current);
        assetCtxsTimerRef.current = null;
      }
      if (assetCtxsDirtyRef.current) {
        try {
          void cleanupActions.updateAllDexsAssetCtxs(assetCtxsDirtyRef.current);
        } catch {
          // unmount path; swallow
        }
      }
      assetCtxsDirtyRef.current = null;
      if (l2BookTimerRef.current) {
        clearTimeout(l2BookTimerRef.current);
        l2BookTimerRef.current = null;
      }
      if (l2BookDirtyRef.current) {
        try {
          void cleanupActions.updateL2Book(l2BookDirtyRef.current);
        } catch {
          // unmount path; swallow
        }
      }
      l2BookDirtyRef.current = null;
      if (bboTimerRef.current) {
        clearTimeout(bboTimerRef.current);
        bboTimerRef.current = null;
      }
      if (bboDirtyRef.current) {
        try {
          void cleanupActions.updateBbo(bboDirtyRef.current);
        } catch {
          // unmount path; swallow
        }
      }
      bboDirtyRef.current = null;
      if (allMidsTimerRef.current) {
        clearTimeout(allMidsTimerRef.current);
        allMidsTimerRef.current = null;
      }
      if (allMidsDirtyRef.current) {
        try {
          void cleanupActions.updateAllMids(allMidsDirtyRef.current);
        } catch {
          // unmount path; swallow
        }
      }
      allMidsDirtyRef.current = null;
      appEventBus.off(
        EAppEventBusNames.HyperliquidDataUpdate,
        handleDataUpdate,
      );
      appEventBus.off(
        EAppEventBusNames.HyperliquidConnectionChange,
        handleConnectionChange,
      );
    };
  }, [actions]);
}

function useRefreshHyperLiquidAgentPasswordStatus() {
  useEffect(() => {
    void backgroundApiProxy.servicePassword.refreshHyperLiquidAgentPasswordStatus();
  }, []);
}

function useHyperliquidAccountSelect() {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const actions = useHyperliquidActions();
  const [accountIsAutoCreating] = useAccountIsAutoCreatingAtom();
  const isFocused = usePerpRouteFocused();
  const [indexedAccountAddressCreationState] =
    useIndexedAccountAddressCreationStateAtom();
  // Keep the account live under a Perps modal, on a pair over another tab,
  // and in the desktop/web floating chart.
  const tabInFront = useIsPerpTabInFront();
  const hasFloatingChart = useHasFloatingChart();
  const inUse =
    shouldTreatPerpAsFocusedOnMount ||
    tabInFront ||
    isFocused ||
    hasFloatingChart;
  const hasUsedPerps = useRef(inUse);
  const boundId =
    activePerpsAccount.indexedAccountId ||
    activePerpsAccount.accountId ||
    activePerpsAccount.unavailableForAccountId ||
    null;
  const perpsAccountAddressRef = useRef(activePerpsAccount.accountAddress);
  perpsAccountAddressRef.current = activePerpsAccount.accountAddress;

  const selectionResolved = useIsPerpsAccountSelectionResolved();
  const [{ statusReady }] = usePerpsAccountDisplayReadyAtom();
  const statusReadyRef = useRef(statusReady);
  statusReadyRef.current = statusReady;
  const lastCheckTimeRef = useRef(0);
  const checkPerpsAccountStatus = useCallback(
    async (accountAddress?: string | null) => {
      if (!accountAddress && !perpsAccountAddressRef.current) {
        return;
      }
      await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
      lastCheckTimeRef.current = Date.now();
    },
    [],
  );

  const { result: globalDeriveType, run: refreshGlobalDeriveType } =
    usePromiseResult(
      async () => {
        const driveType =
          await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId: PERPS_NETWORK_ID,
          });
        return driveType;
      },
      [],
      {
        checkIsFocused: false,
      },
    );

  useEffect(() => {
    const fn = async () => {
      await refreshGlobalDeriveType();
    };
    appEventBus.on(EAppEventBusNames.GlobalDeriveTypeUpdate, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.GlobalDeriveTypeUpdate, fn);
    };
  }, [refreshGlobalDeriveType]);

  const [{ refreshHook: activeAccountRefreshHook }] =
    usePerpsActiveAccountRefreshHookAtom();

  // HD addresses can arrive after the account ID. Only an external wallet
  // can change address in place under the same ID (OK-56744).
  const lastSelectParamsRef = useRef<string | null>(null);
  const lastSelectAddressRef = useRef<string | null>(null);
  const isSelectingAccountRef = useRef(false);
  const selectAccountRunIdRef = useRef(0);

  const accountId = activeAccount.account?.id || null;
  const indexedAccountId = activeAccount.indexedAccount?.id || null;
  const isExternalAccount = accountId
    ? accountUtils.isExternalAccount({ accountId })
    : false;
  const currentAddress = isExternalAccount
    ? normalizePerpsAccountAddress(activeAccount.account?.address)
    : null;

  const boundExternalAddress = isExternalAccount
    ? normalizePerpsAccountAddress(activePerpsAccount.accountAddress)
    : null;

  const selectPerpsAccount = useCallback(async () => {
    if (!globalDeriveType || !activeAccount.ready) {
      return;
    }
    const selectedId = indexedAccountId || accountId;
    if (!selectedId && !boundId && !isSelectingAccountRef.current) {
      return;
    }
    // Avoid eager work on startup. Once used, Perps must follow the wallet
    // even on Home, where a deposit or market can change the same binding.
    if (
      !hasUsedPerps.current &&
      selectedId &&
      (!boundId ||
        !accountUtils.isExternalAccount({ accountId: boundId }) ||
        (boundId === selectedId && currentAddress === boundExternalAddress))
    ) {
      return;
    }
    // Home's network-specific account can change while the indexed account
    // still resolves to exactly the same Perps address.
    const params = JSON.stringify({
      selectedId,
      walletId: activeAccount?.wallet?.id || null,
      deriveType: globalDeriveType,
      refreshHook: activeAccountRefreshHook,
    });
    // Home can bind B for a deposit while A's selection or status check
    // is still pending. A cached request key only applies to its own binding.
    if (
      boundId === selectedId &&
      (!currentAddress ||
        !boundExternalAddress ||
        currentAddress === boundExternalAddress) &&
      !shouldRunPerpsAccountSelect({
        lastParams: lastSelectParamsRef.current,
        currentParams: params,
        isExternalAccount,
        lastAddress: lastSelectAddressRef.current,
        currentAddress,
      })
    ) {
      return;
    }
    lastSelectParamsRef.current = params;
    lastSelectAddressRef.current = currentAddress;

    const runId = selectAccountRunIdRef.current + 1;
    selectAccountRunIdRef.current = runId;
    isSelectingAccountRef.current = true;
    try {
      const perpsAccount = await actions.current.changeActivePerpsAccount({
        indexedAccountId,
        accountId,
        walletId: activeAccount?.wallet?.id || null,
        deriveType: globalDeriveType,
      });
      if (selectAccountRunIdRef.current !== runId) return;
      if (!perpsAccount) {
        lastSelectParamsRef.current = null;
        return;
      }
      if (perpsAccount.accountAddress) {
        await checkPerpsAccountStatus(perpsAccount.accountAddress);
      }
    } catch (error) {
      if (selectAccountRunIdRef.current === runId) {
        lastSelectParamsRef.current = null;
        lastSelectAddressRef.current = null;
      }
      throw error;
    } finally {
      if (selectAccountRunIdRef.current === runId) {
        isSelectingAccountRef.current = false;
      }
    }
  }, [
    actions,
    activeAccount.ready,
    activeAccount?.wallet?.id,
    accountId,
    indexedAccountId,
    isExternalAccount,
    currentAddress,
    checkPerpsAccountStatus,
    globalDeriveType,
    activeAccountRefreshHook,
    boundId,
    boundExternalAddress,
  ]);

  const selectPerpsAccountRef = useRef(selectPerpsAccount);
  selectPerpsAccountRef.current = selectPerpsAccount;

  useEffect(() => {
    void selectPerpsAccount();
  }, [selectPerpsAccount]);

  useUpdateEffect(() => {
    if (!inUse) return;
    hasUsedPerps.current = true;
    // Retry interrupted bindings on entry. A healthy selection is deduplicated.
    if (!isSelectingAccountRef.current) void selectPerpsAccountRef.current();
  }, [inUse]);

  useEffect(() => {
    const fn = async (
      payload: IAppEventBusPayload[EAppEventBusNames.AddDBAccountsToWallet],
    ) => {
      await timerUtils.wait(600);
      if (
        !perpsAccountAddressRef.current &&
        payload?.accounts?.some((item) => item.coinType === COINTYPE_ETH)
      ) {
        // An indexed account gaining its ETH address keeps the same dedup key.
        lastSelectParamsRef.current = null;
        await selectPerpsAccountRef.current();
      }
    };
    appEventBus.on(EAppEventBusNames.AddDBAccountsToWallet, fn);
    return () => {
      appEventBus.off(EAppEventBusNames.AddDBAccountsToWallet, fn);
    };
  }, []);

  useUpdateEffect(() => {
    if (!accountIsAutoCreating && !indexedAccountAddressCreationState) {
      void selectPerpsAccountRef.current();
    }
  }, [accountIsAutoCreating, indexedAccountAddressCreationState]);

  useUpdateEffect(() => {
    if (!isFocused || !selectionResolved) return;
    const timer = setTimeout(() => {
      if (
        shouldCheckPerpsAccountStatusOnFocus({
          isFocused,
          hasSelectedAccountParams: Boolean(perpsAccountAddressRef.current),
          isSelectingAccount: isSelectingAccountRef.current,
          // Home may have switched away and back, disposing the live status
          // without changing the final account or its last check timestamp.
          lastCheckTimeMs: statusReadyRef.current
            ? lastCheckTimeRef.current
            : 0,
          nowMs: Date.now(),
          staleMs: timerUtils.getTimeDurationMs({ hour: 1 }),
        })
      ) {
        void checkPerpsAccountStatus();
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [
    isFocused,
    selectionResolved,
    activePerpsAccount.accountAddress,
    checkPerpsAccountStatus,
  ]);
}

// The floating window of the web and the desktop app shows the account's
// positions, orders and fills wherever the user is in the app, so the data
// keeps flowing while it is open, as on the Perp route.
function useHasFloatingChart() {
  return Boolean(
    useSyncExternalStore(floatingChart.subscribe, floatingChart.getState).host,
  );
}

function WebSocketSubscriptionUpdate() {
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [activeOrderBookOptions] = usePerpsActiveOrderBookOptionsAtom();
  const [perpsActiveAsset] = usePerpsActiveAssetAtom();
  const [spotActiveAsset] = useSpotActiveAssetAtom();
  const [tradingMode] = useTradingModeAtom();
  const [tradeRouteViewState] = useTradeRouteViewStateAtom();
  const actions = useHyperliquidActions();
  const [isWebSocketConnected] = usePerpsWebSocketConnectedAtom();

  const { checkDeps } = useDebugHooksDepsChangedChecker(
    'PerpsGlobalEffects.WebSocketSubscriptionUpdate',
  );

  // Primitives as deps — avoids re-running on same-value object changes
  const instrumentCoin = activeTradeInstrument?.coin;
  const instrumentMode = activeTradeInstrument.mode;
  const instrumentAssetId = activeTradeInstrument?.assetId;
  const orderBookCoin = activeOrderBookOptions?.coin;
  const orderBookMantissa = activeOrderBookOptions?.mantissa;
  const orderBookNSigFigs = activeOrderBookOptions?.nSigFigs;
  const routeFocused = tradeRouteViewState.routeFocused;
  const tokenSelectorOpen = tradeRouteViewState.tokenSelectorOpen;
  const tokenSelectorTab = tradeRouteViewState.tokenSelectorTab;
  const infoPanelTab = tradeRouteViewState.infoPanelTab;
  const favoritesBarSpotActive = tradeRouteViewState.favoritesBarSpotActive;
  const accountAddress = activePerpsAccount?.accountAddress;
  const perpsActiveAssetCoin = perpsActiveAsset?.coin;
  const spotActiveAssetCoin = spotActiveAsset?.coin;

  // Refs for reading inside effect body without triggering it
  const activeTradeInstrumentRef = useRef(activeTradeInstrument);
  activeTradeInstrumentRef.current = activeTradeInstrument;
  const activeOrderBookOptionsRef = useRef(activeOrderBookOptions);
  activeOrderBookOptionsRef.current = activeOrderBookOptions;
  const tradeRouteViewStateRef = useRef(tradeRouteViewState);
  tradeRouteViewStateRef.current = tradeRouteViewState;
  const syncSequenceRef = useRef(0);

  const [balanceNeedsMarks] = usePerpsBalanceNeedsMarksAtom();
  const hasFloatingChart = useHasFloatingChart();
  const subscriptionPlan = planTradeSubscriptions({
    activeInstrument: activeTradeInstrumentRef.current,
    hasAccount: !!accountAddress,
    hasFloatingChart,
    balanceNeedsMarks,
    orderBookOptions: activeOrderBookOptionsRef.current,
    viewState: tradeRouteViewStateRef.current,
  });

  const isInstrumentBackedBySubscriptionState =
    isTradeInstrumentBackedBySubscriptionState({
      activeInstrument: activeTradeInstrumentRef.current,
      tradingMode,
      perpCoin: perpsActiveAssetCoin,
      spotCoin: spotActiveAssetCoin,
    });

  useEffect(() => {
    checkDeps({
      isWebSocketConnected,
      actions,
      address: accountAddress,
      coin: instrumentCoin,
      tradingMode: instrumentMode,
      assetId: instrumentAssetId,
      mantissa: orderBookMantissa,
      nSigFigs: orderBookNSigFigs,
      orderBookCoin,
      routeFocused,
      tokenSelectorOpen,
      tokenSelectorTab,
      infoPanelTab,
      favoritesBarSpotActive,
      perpsActiveAssetCoin,
      spotActiveAssetCoin,
      subscriptionTradingMode: tradingMode,
      subscriptionStateKey: subscriptionPlan.subscriptionStateKey,
      shouldSyncSubscriptions: subscriptionPlan.shouldSyncSubscriptions,
    });

    syncSequenceRef.current += 1;
    const sequence = syncSequenceRef.current;
    const routeStateVersion = nextRouteSubscriptionStateVersion();
    void (async () => {
      try {
        const routeStateApplied =
          await backgroundApiProxy.serviceHyperliquidSubscription.setRouteSubscriptionState(
            {
              enableLedgerUpdates: subscriptionPlan.enableLedgerUpdates,
              orderBookEnabled: subscriptionPlan.orderBookEnabled,
              routeStateVersion,
              spotAssetCtxsEnabled: subscriptionPlan.spotAssetCtxsEnabled,
              spotEnabled: subscriptionPlan.spotEnabled,
            },
          );

        if (!routeStateApplied || syncSequenceRef.current !== sequence) {
          return;
        }

        if (
          subscriptionPlan.shouldSyncSubscriptions &&
          isInstrumentBackedBySubscriptionState
        ) {
          markPerpsColdStartPerf('ui_update_subscriptions_call', {
            accountAddress: accountAddress ? 'set' : 'empty',
            coin: instrumentCoin,
            mode: instrumentMode,
            routeFocused,
            tokenSelectorOpen,
            infoPanelTab,
          });
          await actions.current.updateSubscriptions();
        }
      } catch (error) {
        console.error('Failed to sync Perps subscriptions:', error);
      }
    })();
  }, [
    checkDeps,
    isWebSocketConnected,
    actions,
    accountAddress,
    instrumentCoin,
    instrumentMode,
    instrumentAssetId,
    orderBookCoin,
    orderBookMantissa,
    orderBookNSigFigs,
    routeFocused,
    tokenSelectorOpen,
    tokenSelectorTab,
    infoPanelTab,
    favoritesBarSpotActive,
    perpsActiveAssetCoin,
    spotActiveAssetCoin,
    tradingMode,
    isInstrumentBackedBySubscriptionState,
    subscriptionPlan.enableLedgerUpdates,
    subscriptionPlan.orderBookEnabled,
    subscriptionPlan.spotAssetCtxsEnabled,
    subscriptionPlan.spotEnabled,
    subscriptionPlan.subscriptionStateKey,
    subscriptionPlan.shouldSyncSubscriptions,
  ]);
  return null;
}

export function useHyperliquidSymbolSelect() {
  const actions = useHyperliquidActions();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [, setActiveAssetCtxColdCache] = usePerpsActiveAssetCtxColdCacheAtom();
  const activeTradeInstrumentRef = useRef(activeTradeInstrument);
  activeTradeInstrumentRef.current = activeTradeInstrument;
  const isInitializingRef = useRef(false);

  const selectInitialSymbol = useCallback(async () => {
    if (isInitializingRef.current) {
      markPerpsColdStartPerf('initial_symbol_skip_initializing');
      return;
    }
    isInitializingRef.current = true;
    const isInstrumentCurrent = capturePerpsInstrumentChangeGuard();
    markPerpsColdStartPerf('initial_symbol_start', {
      activeCoin: activeTradeInstrumentRef.current?.coin,
    });
    try {
      // OK-53208: latch lives in ServiceHyperliquid (singleton) so that
      // Perp tab detach/remount does not re-trigger this init.
      //
      // The intent is consumed on every run, claiming or not, so one left
      // behind by a deeplink that never reached this page cannot hijack a
      // later init. instrumentTarget is resolved once and reused below: two
      // independent reads can straddle the background's own two-step write,
      // and a divergence seen only in that gap would force a switch onto the
      // current pair, wiping the order form.
      const prepareStartedAt = Date.now();
      const {
        claimed,
        pendingInitialTradeInstrument,
        instrumentTarget,
        tradingUniverse,
      } =
        await backgroundApiProxy.serviceHyperliquid.prepareInitialSymbolSelect();
      markPerpsColdStartPerf('initial_symbol_prepare', {
        elapsedMs: Date.now() - prepareStartedAt,
      });
      markPerpsColdStartPerf('initial_symbol_claimed', {
        claimed,
        activeCoin: activeTradeInstrumentRef.current?.coin,
      });
      if (pendingInitialTradeInstrument) {
        markPerpsColdStartPerf('initial_symbol_pending_instrument', {
          coin: pendingInitialTradeInstrument.coin,
          mode: pendingInitialTradeInstrument.mode,
        });
      }
      if (!claimed && activeTradeInstrumentRef.current?.coin) {
        // The latch is process-wide, so this skip doubles as the only
        // remount-time resync: skipping unconditionally would strand the page
        // on the previous coin when the event bus message was dropped.
        const bgSwitchParams = buildSwitchParamsFromTarget(instrumentTarget);
        const ctxInstrument = activeTradeInstrumentRef.current;
        const diverged =
          !bgSwitchParams ||
          bgSwitchParams.coin !== ctxInstrument?.coin ||
          bgSwitchParams.mode !== ctxInstrument?.mode;
        markPerpsColdStartPerf('initial_symbol_latch_skip', {
          diverged,
        });
        if (!diverged) {
          return;
        }
      }
      if (claimed) {
        markPerpsColdStartPerf('initial_symbol_refresh_meta_background_start');
        let refreshTradingMetaPromise: Promise<void> | undefined;
        const refreshTradingMeta = () => {
          if (refreshTradingMetaPromise) {
            return refreshTradingMetaPromise;
          }
          refreshTradingMetaPromise = (async () => {
            markPerpsColdStartPerf('initial_symbol_refresh_trading_meta_start');
            await backgroundApiProxy.serviceHyperliquid.refreshTradingMeta();
            markPerpsColdStartPerf('initial_symbol_refresh_trading_meta_end');
          })().catch((error) => {
            // Offline entry should still hydrate UI context from persisted BG atoms.
            markPerpsColdStartPerf('initial_symbol_refresh_trading_meta_error');
            defaultLogger.perp.hyperliquid.coldStartInitializationError({
              type: 'refresh_trading_meta',
              error,
            });
          });
          return refreshTradingMetaPromise;
        };
        const refreshSpotMeta = (delayMs: number) => {
          void (async () => {
            if (delayMs > 0) {
              markPerpsColdStartPerf('initial_symbol_defer_spot_meta_refresh', {
                delayMs,
              });
              await timerUtils.wait(delayMs);
            }
            try {
              markPerpsColdStartPerf('initial_symbol_refresh_spot_meta_start');
              await backgroundApiProxy.serviceHyperliquid.refreshSpotMeta();
              markPerpsColdStartPerf('initial_symbol_refresh_spot_meta_end');
            } catch (e) {
              markPerpsColdStartPerf('initial_symbol_refresh_spot_meta_error');
              defaultLogger.perp.hyperliquid.coldStartInitializationError({
                type: 'refresh_spot_meta',
                error: e,
              });
            }
          })();
        };
        const deferTradingMetaRefresh = (delayMs: number) => {
          void (async () => {
            markPerpsColdStartPerf(
              'initial_symbol_defer_trading_meta_refresh',
              {
                delayMs,
              },
            );
            await timerUtils.wait(delayMs);
            await refreshTradingMeta();
          })();
        };

        // Fetched in the same hop as the latch claim above; the background
        // only reads it on a claiming run, which is the only branch that
        // reaches here.
        const hasCachedTradingUniverse = tradingUniverse
          ? hasTradingUniverseCache(tradingUniverse)
          : false;
        markPerpsColdStartPerf('initial_symbol_trading_universe_cache', {
          hasCachedTradingUniverse,
          universeCounts: tradingUniverse?.universesByDex?.map(
            (items) => items?.length ?? 0,
          ),
        });
        if (!hasCachedTradingUniverse) {
          markPerpsColdStartPerf('initial_symbol_wait_trading_meta_no_cache');
          await refreshTradingMeta();
        } else {
          deferTradingMetaRefresh(1200);
        }
        refreshSpotMeta(1800);
      }
      markPerpsColdStartPerf('initial_symbol_build_switch_params_start');
      const switchParams = buildSwitchParamsFromTarget(instrumentTarget, {
        force: true,
        // Only the claiming run is a real cold start, where bailing out
        // strands the page for good. The diverged resync falls through here
        // too, and there the fallback would abort an in-flight spot switch.
        allowPerpFallback: claimed,
        // Resolved here rather than earlier: the claiming run can await a
        // trading-meta fetch above, and a pair the user picks during that wait
        // has to be the one restored, not the pair that was open before it.
        preferredInstrument: claimed
          ? resolveInitialPreferredInstrument({
              pendingInstrument: pendingInitialTradeInstrument,
              restoredInstrument: activeTradeInstrumentRef.current,
            })
          : undefined,
      });
      markPerpsColdStartPerf('initial_symbol_build_switch_params_end', {
        hasSwitchParams: !!switchParams,
        coin: switchParams?.coin,
        mode: switchParams?.mode,
        claimed,
        instrumentMode: activeTradeInstrumentRef.current?.mode,
        instrumentCoin: activeTradeInstrumentRef.current?.coin,
      });
      if (!isInstrumentCurrent()) {
        if (claimed) {
          await actions.current.hydrateUnresolvedActivePerp();
        }
        return;
      }
      if (!switchParams) {
        return;
      }
      if (switchParams.mode === 'perp') {
        void backgroundApiProxy.serviceHyperliquid
          .refreshActiveAssetCtxSnapshot({ coin: switchParams.coin })
          .catch((error) => {
            markPerpsColdStartPerf('initial_symbol_active_ctx_snapshot_error', {
              coin: switchParams.coin,
            });
            defaultLogger.perp.hyperliquid.coldStartInitializationError({
              type: 'active_asset_ctx_snapshot',
              coin: switchParams.coin,
              error,
            });
          });
      }
      markPerpsColdStartPerf('initial_symbol_switch_trade_instrument_start', {
        coin: switchParams.coin,
        mode: switchParams.mode,
      });
      await actions.current.switchTradeInstrument(switchParams);
      markPerpsColdStartPerf('initial_symbol_switch_trade_instrument_end', {
        coin: switchParams.coin,
        mode: switchParams.mode,
      });
      if (switchParams.mode === 'perp') {
        void backgroundApiProxy.serviceHyperliquid
          .hydrateActiveAssetCtxSnapshotCache({ coin: switchParams.coin })
          .then((entry) => {
            if (!entry?.data) {
              return;
            }
            markPerpsColdStartPerf('initial_symbol_active_ctx_cold_cache_set', {
              coin: entry.data.coin,
              ageMs: Date.now() - entry.updatedAt,
            });
            setActiveAssetCtxColdCache((prev) =>
              upsertPerpsActiveAssetCtxColdCacheEntry({
                cache: prev,
                data: entry.data,
                updatedAt: entry.updatedAt,
              }),
            );
          })
          .catch((error) => {
            markPerpsColdStartPerf('initial_symbol_active_ctx_cache_error', {
              coin: switchParams.coin,
            });
            defaultLogger.perp.hyperliquid.coldStartInitializationError({
              type: 'active_asset_ctx_cache',
              coin: switchParams.coin,
              error,
            });
          });
      }
    } finally {
      markPerpsColdStartPerf('initial_symbol_end');
      isInitializingRef.current = false;
    }
  }, [actions, setActiveAssetCtxColdCache]);

  // Without the transition dedupe, the token selector's `popStack()` — which
  // runs before its own `switchTradeInstrument()` resolves — re-enters
  // mid-switch and forces the previous coin back over the user's selection.
  const isRouteFocusedRef = useRef(shouldTreatPerpAsFocusedOnMount);
  useListenTabFocusState(ETabRoutes.Perp, (isFocus: boolean) => {
    const nextFocused = resolvePerpRouteFocused(isFocus);
    const wasFocused = isRouteFocusedRef.current;
    isRouteFocusedRef.current = nextFocused;
    if (!nextFocused || wasFocused) return;
    void selectInitialSymbol();
  });

  useEffect(() => {
    if (!shouldTreatPerpAsFocusedOnMount) {
      return;
    }
    void selectInitialSymbol();
  }, [selectInitialSymbol]);
}

function useHyperliquidScreenLockHandler() {
  const [{ unLock }] = usePasswordAtom();
  const prevUnLockRef = useRef<boolean | null>(null);
  const isFocused = useRouteIsFocused();
  const isFocusedRef = useRef(isFocused);
  isFocusedRef.current = isFocused;
  const checkPerpsAccountStatus = useCallback(async () => {
    await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
  }, []);

  useEffect(() => {
    if (prevUnLockRef.current === null) {
      prevUnLockRef.current = unLock;
      return;
    }

    if (prevUnLockRef.current !== unLock) {
      if (unLock) {
        // Screen unlocked - restore status
        if (isFocusedRef.current) {
          void checkPerpsAccountStatus();
          // Force reload TradingView Candles WebView to fix data gap after screen unlock
          void backgroundApiProxy.serviceHyperliquidSubscription.forceReloadCandlesWebview();
        }
      } else {
        // Screen locked - dispose clients
        void backgroundApiProxy.serviceHyperliquid.disposeExchangeClients();
      }
      prevUnLockRef.current = unLock;
    }
  }, [unLock, checkPerpsAccountStatus]);
}

function useHyperliquidLocaleChangeRecovery() {
  const localeVariant = useLocaleVariant();
  const actions = useHyperliquidActions();
  const isRouteFocused = useRouteIsFocused();
  const isFocusedRef = useRef(resolvePerpRouteFocused(isRouteFocused));
  const pendingRecoveryRef = useRef(false);
  const recoveryPromiseRef = useRef<Promise<void> | null>(null);
  const localeVariantRef = useRef(localeVariant);
  localeVariantRef.current = localeVariant;

  const recoverSubscriptions = useCallback(async () => {
    if (recoveryPromiseRef.current) {
      await recoveryPromiseRef.current;
      return;
    }
    recoveryPromiseRef.current = (async () => {
      await backgroundApiProxy.serviceHyperliquidSubscription.enableSubscriptionsHandler();
      await backgroundApiProxy.serviceHyperliquidSubscription.resumeSubscriptions(
        {
          forceRebuild: true,
        },
      );
      await actions.current.updateSubscriptions();
      await backgroundApiProxy.serviceHyperliquidSubscription.forceReloadCandlesWebview();
      lastRecoveredPerpsLocaleVariant = localeVariantRef.current;
    })().finally(() => {
      recoveryPromiseRef.current = null;
    });
    await recoveryPromiseRef.current;
  }, [actions]);

  useListenTabFocusState(
    ETabRoutes.Perp,
    (isFocus: boolean, isHiddenByModal: boolean) => {
      isFocusedRef.current =
        getIsPerpPairOverOtherTab() ||
        (resolvePerpRouteFocused(isFocus) && !isHiddenByModal);
      if (isFocusedRef.current && pendingRecoveryRef.current) {
        pendingRecoveryRef.current = false;
        void recoverSubscriptions();
      }
    },
  );

  useEffect(() => {
    const currentLocaleVariant = localeVariantRef.current;
    if (lastRecoveredPerpsLocaleVariant === undefined) {
      lastRecoveredPerpsLocaleVariant = currentLocaleVariant;
      return;
    }
    if (lastRecoveredPerpsLocaleVariant === currentLocaleVariant) {
      return;
    }
    if (!isFocusedRef.current) {
      pendingRecoveryRef.current = true;
      return;
    }
    void recoverSubscriptions();
  }, [localeVariant, recoverSubscriptions]);
}

function AutoPauseSubscriptions() {
  const pauseSubscriptionsTimerRef = useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);

  // Dedup: visibilitychange + window.focus can fire back-to-back
  const lastFocusStateRef = useRef<boolean | null>(null);

  const onFocusHandler = useCallback(
    async ({
      isFocus,
      nativeResume,
      pauseDelay,
    }: {
      isFocus: boolean;
      nativeResume?: boolean;
      pauseDelay?: number;
    }) => {
      if (lastFocusStateRef.current === isFocus && pauseDelay === undefined) {
        return;
      }
      lastFocusStateRef.current = isFocus;

      if (isFocus) {
        clearTimeout(pauseSubscriptionsTimerRef.current);
        if (nativeResume) {
          // The provider's snapshot RPC can arrive after resume on the other JS thread.
          void backgroundApiProxy.serviceHyperliquidSubscription.resumeSubscriptions(
            {
              positionSession: getPerpsPositionSession(),
            },
          );
        } else {
          void backgroundApiProxy.serviceHyperliquidSubscription.enableSubscriptionsHandler();
          void backgroundApiProxy.serviceHyperliquidSubscription.resumeSubscriptions();
        }
      } else {
        void backgroundApiProxy.serviceHyperliquidSubscription.disableSubscriptionsHandler();
        clearTimeout(pauseSubscriptionsTimerRef.current);
        // eslint-disable-next-line no-param-reassign
        pauseDelay =
          pauseDelay ??
          timerUtils.getTimeDurationMs({
            minute: 5,
            seconds: 30,
          });
        pauseSubscriptionsTimerRef.current = setTimeout(() => {
          void backgroundApiProxy.serviceHyperliquidSubscription.pauseSubscriptions();
        }, pauseDelay);
      }
    },
    [],
  );

  const isFocusedRef = useRef(shouldTreatPerpAsFocusedOnMount);
  // BG confirmed a liveness recovery while the focus derivation still read
  // blurred; unlock/app-resume then treat Perp as focused until a real edge.
  const recoveredWhileBlurredRef = useRef(false);
  const hasFloatingChart = useHasFloatingChart();
  const hasFloatingChartRef = useRef(hasFloatingChart);
  hasFloatingChartRef.current = hasFloatingChart;
  useListenTabFocusState(ETabRoutes.Perp, (isFocus: boolean) => {
    const nextFocused = resolvePerpRouteFocused(isFocus);
    const isFocusPrev = isFocusedRef.current;
    isFocusedRef.current = nextFocused;
    if (isFocusPrev !== nextFocused) {
      recoveredWhileBlurredRef.current = false;
      void onFocusHandler({
        isFocus: isFocusedRef.current || hasFloatingChartRef.current,
      });
    }
  });

  const [isLocked] = useAppIsLockedAtom();
  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;

  useEffect(() => {
    if (!platformEnv.isNative) return;
    let backgrounded = AppState.currentState === 'background';
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background' && !backgrounded) {
        backgrounded = true;
        if (isFocusedRef.current || recoveredWhileBlurredRef.current) {
          void backgroundApiProxy.serviceHyperliquidSubscription.disableSubscriptionsHandler(
            { nativeBackground: true },
          );
        }
      } else if (state === 'active' && backgrounded) {
        backgrounded = false;
        if (
          !isLockedRef.current &&
          (isFocusedRef.current || recoveredWhileBlurredRef.current)
        ) {
          lastFocusStateRef.current = false;
          void onFocusHandler({ isFocus: true, nativeResume: true });
        }
      }
    });
    return () => listener.remove();
  }, [onFocusHandler]);

  useEffect(() => {
    if (isLocked) {
      void onFocusHandler({ isFocus: false });
    } else {
      void onFocusHandler({
        isFocus:
          isFocusedRef.current ||
          recoveredWhileBlurredRef.current ||
          hasFloatingChartRef.current,
      });
    }
  }, [isLocked, onFocusHandler]);

  // The lock closes the floating window, and the lock's own pause stands.
  useEffect(() => {
    if (isLockedRef.current) return;
    void onFocusHandler({
      isFocus:
        isFocusedRef.current ||
        recoveredWhileBlurredRef.current ||
        hasFloatingChart,
    });
  }, [hasFloatingChart, onFocusHandler]);

  useEffect(() => {
    // Drop the pending pause timer so it cannot tear the recovery down, and
    // update the dedup state so the next real blur/lock disable gets through.
    const handleRecovered = () => {
      // The announce and the lock disable cross the bridge unordered; a lock
      // already in effect outranks it, so keep its freshly armed pause timer.
      if (isLockedRef.current) {
        return;
      }
      clearTimeout(pauseSubscriptionsTimerRef.current);
      lastFocusStateRef.current = true;
      if (!isFocusedRef.current) {
        recoveredWhileBlurredRef.current = true;
      }
    };
    appEventBus.on(
      EAppEventBusNames.PerpsSubscriptionsRecovered,
      handleRecovered,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.PerpsSubscriptionsRecovered,
        handleRecovered,
      );
    };
  }, []);

  useEffect(() => {
    return () => {
      // OK-53208: unmount ≠ user left Perp. Mobile modal push detaches this
      // tab; a 300ms pauseSubscriptions timer scheduled here would survive
      // in the event loop, fire after remount, and kill WS data flow.
      // Real tab-focus-loss owns the pause timer via useListenTabFocusState.
      clearTimeout(pauseSubscriptionsTimerRef.current);
    };
  }, []);

  return null;
}

function useHyperliquidNetworkReachabilityRecovery() {
  const { isInternetReachable } = useNetworkRestore();
  const actions = useHyperliquidActions();
  const isRouteFocused = usePerpRouteFocused();
  const isFocused = shouldTreatPerpAsFocusedOnMount || isRouteFocused;
  const isFocusedRef = useRef(isFocused);
  const wasOfflineRef = useRef(isInternetReachable === false);
  const recoveryPromiseRef = useRef<Promise<void> | null>(null);

  isFocusedRef.current = isFocused;

  const recoverSubscriptions = useCallback(async (): Promise<boolean> => {
    if (recoveryPromiseRef.current) {
      try {
        await recoveryPromiseRef.current;
        return true;
      } catch {
        return false;
      }
    }

    const recoveryPromise = (async () => {
      const switchParams = await buildActiveInstrumentSwitchParamsFromGlobal();
      await Promise.all([
        (async () => {
          await backgroundApiProxy.serviceHyperliquidSubscription.enableSubscriptionsHandler();
          // Network restoration can leave server-side streams missing while the
          // socket still looks open.
          await backgroundApiProxy.serviceHyperliquidSubscription.resumeSubscriptions(
            {
              forceReconnect: true,
            },
          );
        })(),
        switchParams
          ? actions.current.switchTradeInstrument(switchParams)
          : Promise.resolve(false),
      ]);
      await actions.current.updateSubscriptions();
      await backgroundApiProxy.serviceHyperliquidSubscription.forceReloadCandlesWebview();
    })();
    recoveryPromiseRef.current = recoveryPromise;
    try {
      await recoveryPromise;
      return true;
    } catch (error) {
      console.error('perps network reachability recovery failed:', error);
      return false;
    } finally {
      if (recoveryPromiseRef.current === recoveryPromise) {
        recoveryPromiseRef.current = null;
      }
    }
  }, [actions]);

  const handleReachabilityChange = useCallback(
    (nextReachable: boolean | null) => {
      if (nextReachable === null) {
        return;
      }
      if (nextReachable === false) {
        if (isFocusedRef.current) {
          wasOfflineRef.current = true;
        }
        return;
      }
      if (isFocusedRef.current && wasOfflineRef.current) {
        void (async () => {
          const recovered = await recoverSubscriptions();
          if (recovered) {
            wasOfflineRef.current = false;
          }
        })();
      }
    },
    [recoverSubscriptions],
  );

  useEffect(() => {
    handleReachabilityChange(isInternetReachable);
  }, [handleReachabilityChange, isInternetReachable]);

  useEffect(() => {
    if (isFocused) {
      handleReachabilityChange(isInternetReachable);
    }
  }, [handleReachabilityChange, isFocused, isInternetReachable]);
}

// Bridge for context-less callers (tray, notifications): the bg
// `changeActiveAsset` alone leaves this context's
// activeTradeInstrumentAtom / tradingModeAtom stale, so the UI keeps
// rendering the previous coin.
function useHyperliquidInstrumentSwitchRequest() {
  const actions = useHyperliquidActions();
  useEffect(() => {
    const handler = (
      payload: IAppEventBusPayload[EAppEventBusNames.PerpSwitchActiveInstrument],
    ) => {
      if (!payload?.coin) return;
      // Context-less callers (tray, notifications) update bg
      // perpsActiveAssetAtom before emitting. Without `force: true`,
      // changeActiveAsset hits its `activeAsset?.coin === coin` early-exit
      // and skips clearActiveAssetData / form reset / limit price update.
      void actions.current.switchTradeInstrument({
        mode: payload.mode,
        coin: payload.coin,
        force: true,
      });
    };
    appEventBus.on(EAppEventBusNames.PerpSwitchActiveInstrument, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.PerpSwitchActiveInstrument, handler);
    };
  }, [actions]);
}

function usePreloadUsdcWithdrawal() {
  const isFocused = usePerpRouteFocused();
  const [account] = usePerpsActiveAccountAtom();
  const resolved = useIsPerpsAccountSelectionResolved();
  const accountAddress =
    resolved && account.accountId ? account.accountAddress : undefined;
  useEffect(() => {
    if (isFocused && accountAddress && accountAddress !== PERPS_EMPTY_ADDRESS) {
      void backgroundApiProxy.serviceHyperliquidExchange
        .preloadUsdcWithdrawal({ accountAddress })
        .catch(noop);
    }
  }, [accountAddress, isFocused]);
}

function PerpsGlobalEffectsView() {
  usePreloadUsdcWithdrawal();
  usePrewarmPerpsTokenSelectorImages();
  useHydrateFavoritesBarMarketCache();
  useHyperliquidEventBusListener();
  useRefreshHyperLiquidAgentPasswordStatus();
  useHyperliquidAccountSelect();
  usePerpTokenUrlSync();
  useHyperliquidSymbolSelect();
  useHyperliquidInstrumentSwitchRequest();
  useHyperliquidScreenLockHandler();
  useHyperliquidLocaleChangeRecovery();
  useHyperliquidNetworkReachabilityRecovery();
  useSyncContextOrderBookOptionsToGlobal();
  useTradeRouteViewStateSync();

  return (
    <>
      <WebSocketSubscriptionUpdate />
      <AutoPauseSubscriptions />
    </>
  );
}

const PerpsGlobalEffectsMemo = memo(() => <PerpsGlobalEffectsView />);
PerpsGlobalEffectsMemo.displayName = 'PerpsGlobalEffectsMemo';

export function PerpsGlobalEffects() {
  return <PerpsGlobalEffectsMemo />;
}
