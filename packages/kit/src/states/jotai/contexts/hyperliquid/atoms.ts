import { useCallback, useRef, useSyncExternalStore } from 'react';

import { BigNumber } from 'bignumber.js';
import { selectAtom } from 'jotai/utils';
import { groupBy } from 'lodash';

import { createJotaiContext } from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
import {
  buildReferenceTickOptions,
  getOrderBookTickPriceBand,
  selectTickOption,
} from '@onekeyhq/kit/src/views/Perp/components/OrderBook/tickSizeUtils';
import { isPerpsL2BookInteractive } from '@onekeyhq/kit/src/views/Perp/utils/l2BookFreshness';
import { perpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ISpotAssetCtxsMap } from '@onekeyhq/kit-bg/src/states/jotai/atoms/spot';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getReduceOnlyPositionMaxSize,
  getScaleOrderReferencePrice,
} from '@onekeyhq/shared/src/utils/hyperliquidScaleOrderUtils';
import {
  getDexIndexByAssetId,
  toCtxIndex,
} from '@onekeyhq/shared/src/utils/perpsDexUtils';
import { getPerpsOrderBookTickOptionWithCache } from '@onekeyhq/shared/src/utils/perpsOrderBookTickOptionsCache';
import {
  computeMaxTradeSize,
  getTriggerEffectivePrice,
  isSpotInstrument,
  resolveTradingSizeBN,
  sanitizeManualSize,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import type * as HL from '@onekeyhq/shared/types/hyperliquid/sdk';
import {
  EPerpsSizeInputMode,
  ETriggerOrderType,
  type IConnectionState,
  type IPerpOrderBookTickOptionPersist,
  type IPerpsFormattedAssetCtx,
  type IPerpsPositionSession,
  type IScaleOrderSizeDistribution,
  type IScaleOrderTif,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { isPerpOpenOrder } from './utils/coldStartMergeUtils';

import type {
  IPerpsBboWithLocalReceivedAt,
  IPerpsL2BookWithLocalReceivedAt,
} from './utils/l2BookUtils';

const {
  Provider: ProviderJotaiContextHyperliquid,
  contextAtom,
  contextAtomComputed,
  contextAtomMethod,
  useContextData: useHyperliquidContextData,
} = createJotaiContext();
export { contextAtomMethod, ProviderJotaiContextHyperliquid };

export const { atom: perpsAllMidsAtom, use: usePerpsAllMidsAtom } =
  contextAtom<HL.IWsAllMids | null>(null);

export const perpsMidByCoinAtomCache = new Map<
  string,
  ReturnType<typeof contextAtomComputed<string | undefined>>
>();

function getOrCreatePerpsMidByCoinAtom(coin: string) {
  const key = coin || '';
  let entry = perpsMidByCoinAtomCache.get(key);
  if (!entry) {
    const selectedAtom = selectAtom(perpsAllMidsAtom(), (allMids) =>
      key ? allMids?.mids?.[key] : undefined,
    );
    entry = contextAtomComputed((get) => get(selectedAtom));
    perpsMidByCoinAtomCache.set(key, entry);
  }
  return entry;
}

export function usePerpsMidByCoin(coin: string): string | undefined {
  const { use } = getOrCreatePerpsMidByCoinAtom(coin);
  const [mid] = use();
  return mid;
}

export const { use: usePerpsTokenSelectorUniverseAtom } = contextAtom<
  HL.IPerpsUniverse[][]
>([]);

export type IPerpsAllAssetCtxsAtomValue = {
  assetCtxsByDex: HL.IPerpsAssetCtx[][];
  updatedAt?: number;
};

export const { atom: perpsAllAssetCtxsAtom, use: usePerpsAllAssetCtxsAtom } =
  contextAtom<IPerpsAllAssetCtxsAtomValue>({
    assetCtxsByDex: [],
  });

// Retained pager pages can read a fresh snapshot for a swipe without
// subscribing every category to every quote update.
export function useSimpleMarketAssetCtxs(active: boolean) {
  const { store } = useHyperliquidContextData();
  const subscribe = useCallback(
    (notify: () => void) =>
      active && store ? store.sub(perpsAllAssetCtxsAtom(), notify) : () => {},
    [active, store],
  );
  const getSnapshot = useCallback(
    () => store?.get(perpsAllAssetCtxsAtom()).assetCtxsByDex,
    [store],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const EMPTY_PERPS_ASSET_CTXS_BY_DEX: HL.IPerpsAssetCtx[][] = [];

function hasAnyPerpsAssetCtxs(assetCtxsByDex?: HL.IPerpsAssetCtx[][]) {
  return Boolean(assetCtxsByDex?.some((ctxs) => ctxs?.length > 0));
}

// Re-renders on quote pushes only while `live` (or until the first data
// arrives). Renders caused by anything else still read the latest snapshot,
// so callers that only need prices at a user action skip the push renders.
export function usePerpsAllAssetCtxsByDex(live: boolean) {
  const { store } = useHyperliquidContextData();
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!store) {
        return () => {};
      }
      let hasData = hasAnyPerpsAssetCtxs(
        store.get(perpsAllAssetCtxsAtom()).assetCtxsByDex,
      );
      return store.sub(perpsAllAssetCtxsAtom(), () => {
        if (live || !hasData) {
          notify();
        }
        hasData =
          hasData ||
          hasAnyPerpsAssetCtxs(
            store.get(perpsAllAssetCtxsAtom()).assetCtxsByDex,
          );
      });
    },
    [live, store],
  );
  const getSnapshot = useCallback(
    () =>
      store?.get(perpsAllAssetCtxsAtom()).assetCtxsByDex ??
      EMPTY_PERPS_ASSET_CTXS_BY_DEX,
    [store],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export const { use: usePerpSelectorRankingAtom } = contextAtom<
  HL.IPerpsAssetCtx[][]
>([]);
export const { use: useSpotSelectorRankingAtom } =
  contextAtom<ISpotAssetCtxsMap>({});

export const {
  atom: perpsTokenSearchAliasesAtom,
  use: usePerpsTokenSearchAliasesAtom,
} = contextAtom<ITokenSearchAliases | undefined>(undefined, {
  coldStartCache: true,
  coldStartCacheKey:
    CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsTokenSearchAliasesAtom,
});

export const { atom: perpsMaxBuilderFeeAtom, use: usePerpsMaxBuilderFeeAtom } =
  contextAtom<number | undefined>(undefined, {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsMaxBuilderFeeAtom,
  });

export type IPerpsActiveAssetCtxColdCacheAtom = Record<
  string,
  {
    data: {
      coin: string;
      assetId: number | undefined;
      ctx: IPerpsFormattedAssetCtx;
    };
    updatedAt: number;
  }
>;

export const {
  atom: perpsActiveAssetCtxColdCacheAtom,
  use: usePerpsActiveAssetCtxColdCacheAtom,
} = contextAtom<IPerpsActiveAssetCtxColdCacheAtom>(
  {},
  {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsActiveAssetCtxColdCacheAtom,
  },
);

export const { atom: l2BookAtom, use: useL2BookAtom } =
  contextAtom<IPerpsL2BookWithLocalReceivedAt | null>(null);

export type IPerpsL2BookColdCacheAtom = Record<
  string,
  {
    data: IPerpsL2BookWithLocalReceivedAt;
    updatedAt: number;
  }
>;

export const {
  atom: perpsL2BookColdCacheAtom,
  use: usePerpsL2BookColdCacheAtom,
} = contextAtom<IPerpsL2BookColdCacheAtom>(
  {},
  {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsL2BookColdCacheAtom,
  },
);

export const { atom: bboAtom, use: useBboAtom } =
  contextAtom<IPerpsBboWithLocalReceivedAt | null>(null);

export const bboForOrderPriceAtomCache = new Map<
  string,
  ReturnType<typeof contextAtomComputed<IPerpsBboWithLocalReceivedAt | null>>
>();

function getOrCreateBboForOrderPriceAtom(enabled: boolean) {
  const key = enabled ? 'enabled' : 'disabled';
  let entry = bboForOrderPriceAtomCache.get(key);
  if (!entry) {
    const selectedAtom = selectAtom(bboAtom(), (bbo) => (enabled ? bbo : null));
    entry = contextAtomComputed((get) => get(selectedAtom));
    bboForOrderPriceAtomCache.set(key, entry);
  }
  return entry;
}

export function useBboForOrderPrice(
  enabled: boolean,
): IPerpsBboWithLocalReceivedAt | null {
  const { use } = getOrCreateBboForOrderPriceAtom(enabled);
  const [bbo] = use();
  return bbo;
}

export function useGetBboForOrderPrice() {
  const { store } = useHyperliquidContextData();
  return useCallback(
    (): IPerpsBboWithLocalReceivedAt | null => store?.get(bboAtom()) ?? null,
    [store],
  );
}

// TODO remove
export const { atom: connectionStateAtom, use: useConnectionStateAtom } =
  contextAtom<IConnectionState>({
    isConnected: false,
    lastConnected: null,
    reconnectCount: 0,
  });

export const {
  atom: orderBookTickOptionsAtom,
  use: useOrderBookTickOptionsAtom,
} = contextAtom<Record<string, IPerpOrderBookTickOptionPersist>>({});

export const { atom: subscriptionActiveAtom, use: useSubscriptionActiveAtom } =
  contextAtom<boolean>(false);

export type IActiveTradeInstrument =
  | {
      mode: 'perp';
      coin: string;
      assetId: number | undefined;
      universe: HL.IPerpsUniverse | undefined;
    }
  | {
      mode: 'spot';
      coin: string;
      assetId: number | undefined;
      universe: HL.ISpotUniverse | undefined;
    };

export const {
  atom: activeTradeInstrumentAtom,
  use: useActiveTradeInstrumentAtom,
} = contextAtom<IActiveTradeInstrument>(
  {
    mode: 'perp',
    coin: '',
    assetId: undefined,
    universe: undefined,
  },
  {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsActiveTradeInstrumentAtom,
  },
);

// Tick mapping changes only at powers of ten. Share the price band so the
// book and the subscription cannot choose different steps during a switch.
export const { atom: orderBookTickPriceAtom, use: useOrderBookTickPriceAtom } =
  contextAtomComputed((get) => {
    const { coin } = get(activeTradeInstrumentAtom());
    if (!coin) return undefined;
    const midBand = getOrderBookTickPriceBand(
      get(perpsAllMidsAtom())?.mids?.[coin],
    );
    const book = get(l2BookAtom());
    // Without a mid, match the last displayed live book. A cold snapshot
    // must never override an instrument's current subscription.
    if (
      book?.coin !== coin ||
      book.isCachedSnapshot ||
      (midBand &&
        !isPerpsL2BookInteractive({
          bookTime: book.time,
          bookReceivedAt: book.localReceivedAt,
        }))
    ) {
      return midBand;
    }
    return getOrderBookTickPriceBand(
      midBand,
      book.levels[0]?.[0]?.px,
      book.levels[1]?.[0]?.px,
    );
  });

export const {
  atom: effectiveOrderBookTickOptionsAtom,
  use: useEffectiveOrderBookTickOptionsAtom,
} = contextAtomComputed((get) => {
  const instrument = get(activeTradeInstrumentAtom());
  const { coin } = instrument;
  const options = get(orderBookTickOptionsAtom());
  const saved = getPerpsOrderBookTickOptionWithCache({ coin, options });
  if (!saved) return options;
  const data = buildReferenceTickOptions({
    symbol: coin,
    price: get(orderBookTickPriceAtom()),
    szDecimals:
      instrument.mode === 'spot'
        ? instrument.universe?.baseSzDecimals
        : instrument.universe?.szDecimals,
    isSpot: instrument.mode === 'spot',
  });
  if (!data) return options;

  const { value, nSigFigs, mantissa } = selectTickOption(data, saved);
  if (
    saved.value === value &&
    saved.nSigFigs === nSigFigs &&
    (saved.mantissa ?? null) === (mantissa ?? null)
  )
    return options;
  // Keep the stored step intact, including when it is temporarily unavailable.
  return {
    ...options,
    [coin]: { value, nSigFigs, mantissa: mantissa ?? null },
  };
});

/**
 * The instrument the last switch that landed published, with its trade mode;
 * null before the first switch. A switch the background fails puts it back,
 * as switches it superseded may have changed the mode or instrument halfway.
 */
export const { atom: confirmedTradeInstrumentAtom } =
  contextAtom<IActiveTradeInstrument | null>(null);

/**
 * The service's requests of the page's switches since the last one landed or
 * was put back. The service knows which requests wrote to the shared market,
 * and puts the market back for a failed switch only when one of these did:
 * until then the market is as the switch found it, which can be another
 * page's, e.g. an extension tab's.
 */
export const { atom: unsettledAssetChangeRequestIdsAtom } = contextAtom<
  readonly number[]
>([]);

/**
 * The order form as it was for the token of the page's last switch that
 * landed, kept while a switch shows another token. Showing a spot pair
 * begins a standard market order without TP/SL, and whatever is chosen for
 * a token that only shows is that token's. A page that comes back to the
 * token it left, e.g. as that switch fails, begins an order there with the
 * settings the one it left had, all of them: its side, type and mode, its
 * trigger, scale and TWAP choices, and whether it only reduces.
 */
export interface IOrderFormBeforeSwitch {
  mode: 'perp' | 'spot';
  coin: string;
  form: ITradingFormData;
}

export const { atom: orderFormBeforeSwitchAtom } = contextAtom<
  IOrderFormBeforeSwitch | undefined
>(undefined);

/**
 * The limit price an order began with as the page showed its perp token: the
 * token's mid then, without the precision its market loads with, or none for
 * want of a mid. While the price is still that one as the switch lands, it
 * is set again from the mid at the loaded precision.
 */
export const { atom: limitPriceSeedAtom } = contextAtom<
  { coin: string; price: string } | undefined
>(undefined);

/**
 * The split-view chart panel selected on this page, kept beside the page's
 * trade instrument: the saved chart layout is shared with other pages, e.g.
 * extension tabs, and the panel one of them selects goes with its own
 * instrument. Undefined until the chart has taken it from the saved layout.
 */
export const {
  atom: chartSelectedPanelIdAtom,
  use: useChartSelectedPanelIdAtom,
} = contextAtom<string | undefined>(undefined);

export interface ITradeRouteViewState {
  routeFocused: boolean;
  tokenSelectorOpen: boolean;
  tradeHistoryDetailsOpen: boolean;
  tokenSelectorTab: string;
  infoPanelTab: string;
  openOrdersSubTab?: 'basic' | 'twap';
  favoritesBarSpotActive: boolean;
  desktopOrderBookCollapsed?: boolean;
  desktopDepthChartActive?: boolean;
  /** A split-view chart that is not trading shows a spot token's quote. */
  chartPanelsSpotActive: boolean;
  /** A split-view chart of the floating window shows a spot token's quote. */
  floatingChartPanelsSpotActive: boolean;
}

export const {
  atom: tradeRouteViewStateAtom,
  use: useTradeRouteViewStateAtom,
} = contextAtom<ITradeRouteViewState>({
  routeFocused: false,
  tokenSelectorOpen: false,
  tradeHistoryDetailsOpen: false,
  tokenSelectorTab: 'all',
  infoPanelTab: 'Positions',
  favoritesBarSpotActive: false,
  chartPanelsSpotActive: false,
  floatingChartPanelsSpotActive: false,
});

// Token pickers open right now. `tokenSelectorOpen` follows it, so closing one
// picker cannot drop the live prices another open picker relies on.
export const { atom: openTokenSelectorsAtom } = contextAtom<readonly string[]>(
  [],
);

export type IBBOPriceMode =
  | null
  | { type: 'counterparty'; offsetTicks: 0 | 5 }
  | { type: 'queue'; offsetTicks: 0 | 5 };

export interface ITradingFormData {
  side: 'long' | 'short';
  type: 'market' | 'limit';
  price: string;
  size: string;
  sizeInputMode: EPerpsSizeInputMode;
  sizePercent: number;
  leverage?: number;

  // BBO limit price mode
  bboPriceMode?: IBBOPriceMode;
  bboUsdAmount?: string;
  limitTif?: HL.ITIF;

  // Standard-limit reduce-only; trigger/scale/twap have their own fields below.
  reduceOnly?: boolean;

  // Take Profit / Stop Loss
  hasTpsl: boolean;
  tpTriggerPx: string; // TP Price
  tpGainPercent: string; // Gain %
  slTriggerPx: string; // SL Price
  slLossPercent: string; // Loss %

  // New TPSL fields for form input
  tpType?: 'price' | 'percentage';
  tpValue?: string;
  slType?: 'price' | 'percentage';
  slValue?: string;

  // ── Standalone Trigger Order Fields ──
  orderMode: 'standard' | 'trigger' | 'scale' | 'twap';
  triggerOrderType?: ETriggerOrderType;
  triggerPrice?: string;
  executionPrice?: string;
  triggerReduceOnly?: boolean;

  // ── Scale Order Fields ──
  scaleLowerPrice?: string;
  scaleUpperPrice?: string;
  scaleOrderCount?: string;
  scaleReduceOnly?: boolean;
  scaleTif?: IScaleOrderTif;
  scaleSizeDistribution?: IScaleOrderSizeDistribution;

  // ── TWAP Order Fields ──
  twapDurationMinutes?: string;
  twapRandomize?: boolean;
  twapReduceOnly?: boolean;
  twapTriggerPrice?: string;
  twapStopPrice?: string;
}

export const { atom: tradingFormAtom, use: useTradingFormAtom } =
  contextAtom<ITradingFormData>({
    side: 'long',
    type: 'market',
    price: '',
    size: '',
    sizeInputMode: EPerpsSizeInputMode.MANUAL,
    sizePercent: 0,
    leverage: 1,
    bboPriceMode: null,
    limitTif: 'Gtc',
    reduceOnly: false,
    hasTpsl: false,
    tpTriggerPx: '',
    tpGainPercent: '',
    slTriggerPx: '',
    slLossPercent: '',
    tpType: 'price',
    tpValue: '',
    slType: 'price',
    slValue: '',
    // Standalone trigger defaults
    orderMode: 'standard',
    triggerOrderType: ETriggerOrderType.TRIGGER_MARKET,
    triggerPrice: '',
    executionPrice: '',
    triggerReduceOnly: true,
    scaleLowerPrice: '',
    scaleUpperPrice: '',
    scaleOrderCount: '5',
    scaleReduceOnly: false,
    scaleTif: 'Gtc',
    scaleSizeDistribution: 'fixed',
    twapDurationMinutes: '10',
    twapRandomize: true,
    twapReduceOnly: false,
    twapTriggerPrice: '',
    twapStopPrice: '',
  });

export type ITradingFormOrderPriceParams = Pick<
  ITradingFormData,
  | 'type'
  | 'price'
  | 'bboPriceMode'
  | 'orderMode'
  | 'triggerOrderType'
  | 'triggerPrice'
  | 'executionPrice'
  | 'scaleLowerPrice'
  | 'scaleUpperPrice'
>;

export type ITradingFormCalculationParams = Pick<
  ITradingFormData,
  | 'orderMode'
  | 'sizeInputMode'
  | 'size'
  | 'bboUsdAmount'
  | 'sizePercent'
  | 'triggerReduceOnly'
  | 'scaleReduceOnly'
  | 'twapReduceOnly'
>;

export type ITradingFormEmptySizeParams = Pick<
  ITradingFormData,
  'orderMode' | 'bboPriceMode' | 'sizeInputMode' | 'size' | 'sizePercent'
>;

function isBboPriceModeEqual(
  a: IBBOPriceMode | undefined,
  b: IBBOPriceMode | undefined,
) {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a.type === b.type && a.offsetTicks === b.offsetTicks;
}

function isTradingFormOrderPriceParamsEqual(
  a: ITradingFormOrderPriceParams,
  b: ITradingFormOrderPriceParams,
) {
  return (
    a.type === b.type &&
    a.price === b.price &&
    isBboPriceModeEqual(a.bboPriceMode, b.bboPriceMode) &&
    a.orderMode === b.orderMode &&
    a.triggerOrderType === b.triggerOrderType &&
    a.triggerPrice === b.triggerPrice &&
    a.executionPrice === b.executionPrice &&
    a.scaleLowerPrice === b.scaleLowerPrice &&
    a.scaleUpperPrice === b.scaleUpperPrice
  );
}

function isTradingFormCalculationParamsEqual(
  a: ITradingFormCalculationParams,
  b: ITradingFormCalculationParams,
) {
  return (
    a.orderMode === b.orderMode &&
    a.sizeInputMode === b.sizeInputMode &&
    a.size === b.size &&
    a.bboUsdAmount === b.bboUsdAmount &&
    a.sizePercent === b.sizePercent &&
    a.triggerReduceOnly === b.triggerReduceOnly &&
    a.scaleReduceOnly === b.scaleReduceOnly &&
    a.twapReduceOnly === b.twapReduceOnly
  );
}

function isTradingFormEmptySizeParamsEqual(
  a: ITradingFormEmptySizeParams,
  b: ITradingFormEmptySizeParams,
) {
  return (
    a.orderMode === b.orderMode &&
    isBboPriceModeEqual(a.bboPriceMode, b.bboPriceMode) &&
    a.sizeInputMode === b.sizeInputMode &&
    a.size === b.size &&
    a.sizePercent === b.sizePercent
  );
}

const tradingFormSideSelectedAtom = selectAtom(
  tradingFormAtom(),
  (form) => form.side,
);

const tradingFormOrderPriceParamsSelectedAtom = selectAtom(
  tradingFormAtom(),
  (form, prev?: ITradingFormOrderPriceParams) => {
    const next = {
      type: form.type,
      price: form.price,
      bboPriceMode: form.bboPriceMode,
      orderMode: form.orderMode,
      triggerOrderType: form.triggerOrderType,
      triggerPrice: form.triggerPrice,
      executionPrice: form.executionPrice,
      scaleLowerPrice: form.scaleLowerPrice,
      scaleUpperPrice: form.scaleUpperPrice,
    };
    return prev && isTradingFormOrderPriceParamsEqual(prev, next) ? prev : next;
  },
);

const tradingFormCalculationParamsSelectedAtom = selectAtom(
  tradingFormAtom(),
  (form, prev?: ITradingFormCalculationParams) => {
    const next = {
      orderMode: form.orderMode,
      sizeInputMode: form.sizeInputMode,
      size: form.size,
      bboUsdAmount: form.bboUsdAmount,
      sizePercent: form.sizePercent,
      triggerReduceOnly: form.triggerReduceOnly,
      scaleReduceOnly: form.scaleReduceOnly,
      twapReduceOnly: form.twapReduceOnly,
    };
    return prev && isTradingFormCalculationParamsEqual(prev, next)
      ? prev
      : next;
  },
);

const tradingFormEmptySizeParamsSelectedAtom = selectAtom(
  tradingFormAtom(),
  (form, prev?: ITradingFormEmptySizeParams) => {
    const next = {
      orderMode: form.orderMode,
      bboPriceMode: form.bboPriceMode,
      sizeInputMode: form.sizeInputMode,
      size: form.size,
      sizePercent: form.sizePercent,
    };
    return prev && isTradingFormEmptySizeParamsEqual(prev, next) ? prev : next;
  },
);

const { use: useTradingFormSideAtom } = contextAtomComputed((get) =>
  get(tradingFormSideSelectedAtom),
);

const { use: useTradingFormOrderPriceParamsAtom } = contextAtomComputed((get) =>
  get(tradingFormOrderPriceParamsSelectedAtom),
);

const { use: useTradingFormCalculationParamsAtom } = contextAtomComputed(
  (get) => get(tradingFormCalculationParamsSelectedAtom),
);

const { use: useTradingFormEmptySizeParamsAtom } = contextAtomComputed((get) =>
  get(tradingFormEmptySizeParamsSelectedAtom),
);

export function useTradingFormSide(): ITradingFormData['side'] {
  const [side] = useTradingFormSideAtom();
  return side;
}

export function useTradingFormOrderPriceParams(): ITradingFormOrderPriceParams {
  const [params] = useTradingFormOrderPriceParamsAtom();
  return params;
}

export function useTradingFormCalculationParams(): ITradingFormCalculationParams {
  const [params] = useTradingFormCalculationParamsAtom();
  return params;
}

export function useTradingFormEmptySizeParams(): ITradingFormEmptySizeParams {
  const [params] = useTradingFormEmptySizeParamsAtom();
  return params;
}

export const { atom: tradingLoadingAtom, use: useTradingLoadingAtom } =
  contextAtom<boolean>(false);

// Allocate before native provider hydration, including the first render after
// main restarts while background and its old subscriptions are still alive.
let nativePositionSession: IPerpsPositionSession | undefined;

export function getPerpsPositionSession() {
  if (!platformEnv.isNative) return undefined;
  nativePositionSession ??= { runtimeId: appEventBus.nodeId, revision: 1 };
  return nativePositionSession;
}

export function beginPerpsPositionSession() {
  const previous = getPerpsPositionSession();
  if (previous)
    nativePositionSession = { ...previous, revision: previous.revision + 1 };
}

export function isCurrentPerpsPositionSession(
  candidate?: IPerpsPositionSession,
) {
  const current = getPerpsPositionSession();
  return (
    current?.runtimeId === candidate?.runtimeId &&
    current?.revision === candidate?.revision
  );
}

// Sessions cross the bg -> main bridge as fresh objects on every frame, so
// compare them by value.
export function isSamePerpsPositionSession(
  a?: IPerpsPositionSession,
  b?: IPerpsPositionSession,
) {
  return a?.runtimeId === b?.runtimeId && a?.revision === b?.revision;
}

export function usePerpsPositionSessionGuard() {
  const openedInSession = useRef(getPerpsPositionSession());
  return useCallback(
    () => openedInSession.current === getPerpsPositionSession(),
    [],
  );
}

export type IPerpsActivePositionAtom = {
  positionSession?: IPerpsPositionSession;
  accountAddress: string | undefined;
  activePositions: HL.IPerpsAssetPosition[];
};
// Only the previous screen may paint these rows during a short native resume.
// Never persist them or make them available to consumers of the trading atom.
export const {
  atom: perpsResumeSnapshotAtom,
  use: usePerpsResumeSnapshotAtom,
} = contextAtom<
  | {
      accountAddress: string;
      activePositions: HL.IPerpsAssetPosition[];
    }
  | undefined
>(undefined);

export const emptyPerpsPositions: IPerpsActivePositionAtom = {
  accountAddress: undefined,
  activePositions: [],
};
export const {
  atom: perpsActivePositionAtom,
  use: usePerpsActivePositionAtom,
} = contextAtom<IPerpsActivePositionAtom>(emptyPerpsPositions, {
  coldStartCache: true,
  coldStartCacheKey: CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsActivePositionAtom,
  coldStartCacheTransform: (snapshot) =>
    isCurrentPerpsPositionSession(snapshot.positionSession)
      ? snapshot
      : emptyPerpsPositions,
});
export const {
  atom: perpsActivePositionLengthAtom,
  use: usePerpsActivePositionLengthAtom,
} = contextAtomComputed((get) => {
  const activePositions = get(perpsActivePositionAtom());
  return activePositions?.activePositions?.length ?? 0;
});

const { atom: filterByCurrentTokenAtom, use: useFilterByCurrentTokenAtom } =
  contextAtom<boolean>(false);

export const positionFilterByCurrentTokenAtom = filterByCurrentTokenAtom;
export const usePositionFilterByCurrentTokenAtom = useFilterByCurrentTokenAtom;
export const orderFilterByCurrentTokenAtom = filterByCurrentTokenAtom;
export const useOrderFilterByCurrentTokenAtom = useFilterByCurrentTokenAtom;

export type IPerpsActiveOpenOrdersAtom = {
  accountAddress: string | undefined;
  openOrders: HL.IPerpsFrontendOrder[];
  openOrdersByCoin: Record<string, HL.IPerpsFrontendOrder[]>;
};
export const {
  atom: perpsActiveOpenOrdersAtom,
  use: usePerpsActiveOpenOrdersAtom,
} = contextAtom<IPerpsActiveOpenOrdersAtom>(
  {
    accountAddress: undefined,
    openOrders: [],
    openOrdersByCoin: {},
  },
  {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.perpsActiveOpenOrdersAtom,
    coldStartCacheTransform: (snapshot) => {
      const { openOrders = [] } = snapshot;
      if (openOrders.every(isPerpOpenOrder)) return snapshot;
      const perpOrders = openOrders.filter(isPerpOpenOrder);
      return {
        ...snapshot,
        openOrders: perpOrders,
        openOrdersByCoin: groupBy(perpOrders, (order) => order.coin),
      };
    },
  },
);

export type IPerpsActiveTwapOrder = {
  twapId: number;
  state: HL.ITwapState;
  dex?: string;
};

export type IPerpsActiveTwapOrdersAtom = {
  accountAddress: string | undefined;
  twapOrders: IPerpsActiveTwapOrder[];
  twapOrdersByCoin: Record<string, IPerpsActiveTwapOrder[]>;
};
export const {
  atom: perpsActiveTwapOrdersAtom,
  use: usePerpsActiveTwapOrdersAtom,
} = contextAtom<IPerpsActiveTwapOrdersAtom>({
  accountAddress: undefined,
  twapOrders: [],
  twapOrdersByCoin: {},
});

export type IPerpsTwapHistoryAtom = {
  accountAddress: string | undefined;
  history: HL.ITwapHistoryRecord[];
  isLoaded: boolean;
};
export const { atom: perpsTwapHistoryAtom, use: usePerpsTwapHistoryAtom } =
  contextAtom<IPerpsTwapHistoryAtom>({
    accountAddress: undefined,
    history: [],
    isLoaded: false,
  });

export type IPerpsTwapSliceFillsAtom = {
  accountAddress: string | undefined;
  fills: HL.ITwapSliceFill[];
  isLoaded: boolean;
  latestTime: number;
};
export const {
  atom: perpsTwapSliceFillsAtom,
  use: usePerpsTwapSliceFillsAtom,
} = contextAtom<IPerpsTwapSliceFillsAtom>({
  accountAddress: undefined,
  fills: [],
  isLoaded: false,
  latestTime: 0,
});

export const {
  atom: perpsActiveOpenOrdersLengthAtom,
  use: usePerpsActiveOpenOrdersLengthAtom,
} = contextAtomComputed((get) => {
  const { openOrders } = get(perpsActiveOpenOrdersAtom());
  const filteredOpenOrders = openOrders.filter(
    (o) => !isSpotInstrument(o.coin),
  );
  return filteredOpenOrders.length ?? 0;
});

export const {
  atom: perpsActiveTwapOrdersLengthAtom,
  use: usePerpsActiveTwapOrdersLengthAtom,
} = contextAtomComputed((get) => {
  const { twapOrders } = get(perpsActiveTwapOrdersAtom());
  return twapOrders.length;
});

export const {
  atom: perpsActiveOpenOrdersMapAtom,
  use: usePerpsActiveOpenOrdersMapAtom,
} = contextAtomComputed<
  Partial<{
    [coin: string]: number[];
  }>
>((get) => {
  const { openOrders } = get(perpsActiveOpenOrdersAtom());
  const filteredOpenOrders = openOrders.filter((o) => !o.coin.startsWith('@'));
  return filteredOpenOrders.reduce(
    (acc, order, index) => {
      acc[order.coin] = [...(acc[order.coin] || []), index];
      return acc;
    },
    {} as { [coin: string]: number[] },
  );
});

export type IPerpsLedgerUpdatesAtom = {
  accountAddress: string | undefined;
  updates: HL.IUserNonFundingLedgerUpdate[];
  isLoaded: boolean;
  isError?: boolean;
  pendingRequestId?: number;
};
export const { atom: perpsLedgerUpdatesAtom, use: usePerpsLedgerUpdatesAtom } =
  contextAtom<IPerpsLedgerUpdatesAtom>({
    accountAddress: undefined,
    updates: [],
    isLoaded: false,
  });

export interface ITradingFormEnv {
  markPrice?: string;
  availableToTrade?: Array<number | string>;
  maxTradeSzs?: Array<number | string>;
  leverageValue?: number;
  fallbackLeverage?: number;
  szDecimals?: number;
}

export const { atom: tradingFormEnvAtom, use: useTradingFormEnvAtom } =
  contextAtom<ITradingFormEnv>({});

export const {
  atom: tradingFormComputedAtom,
  use: useTradingFormComputedAtom,
} = contextAtomComputed((get) => {
  const form = get(tradingFormAtom());
  const env = get(tradingFormEnvAtom());
  const activeTradeInstrument = get(activeTradeInstrumentAtom());
  const activeAccount = get(perpsActiveAccountAtom.atom());
  const activePositionsValue = get(perpsActivePositionAtom());

  const mode = form.sizeInputMode ?? EPerpsSizeInputMode.MANUAL;
  const percent = form.sizePercent ?? 0;

  // In trigger mode, use trigger effective price for size/margin computations
  let price: string;
  if (form.orderMode === 'trigger' && form.triggerOrderType) {
    const triggerEffective = getTriggerEffectivePrice({
      triggerOrderType: form.triggerOrderType,
      triggerPrice: form.triggerPrice,
      executionPrice: form.executionPrice,
      midPrice: env.markPrice,
    });
    price = triggerEffective.gt(0) ? triggerEffective.toFixed() : '';
  } else if (form.orderMode === 'scale') {
    const referencePrice = getScaleOrderReferencePrice({
      lowerPrice: form.scaleLowerPrice,
      upperPrice: form.scaleUpperPrice,
    });
    price = referencePrice.gt(0) ? referencePrice.toFixed() : '';
  } else {
    price = form.type === 'limit' ? form.price : '';
  }

  const triggerBalance =
    form.orderMode === 'trigger' &&
    (form.triggerReduceOnly === false ||
      new BigNumber(
        env.availableToTrade?.[form.side === 'long' ? 0 : 1] ?? 0,
      ).gt(0))
      ? (env.availableToTrade ?? [])
      : undefined;

  const activeAccountAddress = activeAccount?.accountAddress?.toLowerCase();
  const positionsAccountAddress =
    activePositionsValue.accountAddress?.toLowerCase();
  const isPositionSnapshotReady = activeAccountAddress
    ? positionsAccountAddress === activeAccountAddress
    : !positionsAccountAddress;
  const scaleReduceOnlyPositionSize = isPositionSnapshotReady
    ? activePositionsValue.activePositions.find(
        (pos) => pos.position.coin === activeTradeInstrument.coin,
      )?.position.szi
    : undefined;
  const scaleReduceOnlyMaxSizeBN =
    form.orderMode === 'scale' &&
    form.scaleReduceOnly &&
    activeTradeInstrument.mode !== 'spot'
      ? getReduceOnlyPositionMaxSize({
          reduceOnly: form.scaleReduceOnly,
          side: form.side,
          positionSize: scaleReduceOnlyPositionSize,
          szDecimals: env.szDecimals,
        })
      : undefined;

  const maxSizeBN = computeMaxTradeSize({
    side: form.side,
    price,
    markPrice: env.markPrice,
    maxSize: scaleReduceOnlyMaxSizeBN,
    availableToTrade: triggerBalance,
    maxTradeSzs: env.maxTradeSzs,
    leverageValue: env.leverageValue,
    fallbackLeverage: env.fallbackLeverage,
    szDecimals: env.szDecimals,
  });

  const computedSizeBN = resolveTradingSizeBN({
    sizeInputMode: mode,
    manualSize: form.size,
    sizePercent: percent,
    side: form.side,
    maxSize: maxSizeBN,
    szDecimals: env.szDecimals,
  });

  let computedSizeString = '0';
  if (mode === 'slider') {
    computedSizeString = computedSizeBN.isFinite()
      ? computedSizeBN.toFixed()
      : '0';
  } else {
    computedSizeString = sanitizeManualSize(form.size);
  }

  return {
    sizeInputMode: mode,
    sizePercent: percent,
    computedSizeBN,
    computedSizeString,
    maxSizeBN,
    maxSize: maxSizeBN.isFinite() ? maxSizeBN.toNumber() : 0,
    sliderEnabled: maxSizeBN.isFinite() && maxSizeBN.gte(0),
  };
});

export interface ITradingFormSizeInputComputed {
  sizeInputMode: EPerpsSizeInputMode;
  sizePercent: number;
  sliderEnabled: boolean;
}

function isTradingFormSizeInputComputedEqual(
  a: ITradingFormSizeInputComputed,
  b: ITradingFormSizeInputComputed,
) {
  return (
    a.sizeInputMode === b.sizeInputMode &&
    a.sizePercent === b.sizePercent &&
    a.sliderEnabled === b.sliderEnabled
  );
}

function isBigNumberValueEqual(a: BigNumber, b: BigNumber) {
  return a.toFixed() === b.toFixed();
}

const tradingFormSizeInputComputedSelectedAtom = selectAtom(
  tradingFormComputedAtom(),
  (computed, prev?: ITradingFormSizeInputComputed) => {
    const next = {
      sizeInputMode: computed.sizeInputMode,
      sizePercent: computed.sizePercent,
      sliderEnabled: computed.sliderEnabled,
    };
    return prev && isTradingFormSizeInputComputedEqual(prev, next)
      ? prev
      : next;
  },
);

const { use: useTradingFormSizeInputComputedAtom } = contextAtomComputed(
  (get) => get(tradingFormSizeInputComputedSelectedAtom),
);

export function useTradingFormSizeInputComputed(): ITradingFormSizeInputComputed {
  const [computed] = useTradingFormSizeInputComputedAtom();
  return computed;
}

const tradingFormComputedSizeSelectedAtom = selectAtom(
  tradingFormComputedAtom(),
  (computed, prev?: BigNumber) => {
    const next = computed.computedSizeBN;
    return prev && isBigNumberValueEqual(prev, next) ? prev : next;
  },
);

const { use: useTradingFormComputedSizeAtom } = contextAtomComputed((get) =>
  get(tradingFormComputedSizeSelectedAtom),
);

export function useTradingFormComputedSize(): BigNumber {
  const [computedSize] = useTradingFormComputedSizeAtom();
  return computedSize;
}

// Field-by-field equality for IPerpsAssetCtx (all primitive strings + one string[] | null).
// Used by selectAtom to return the previous reference when data is unchanged,
// which causes Jotai to skip the notification chain → derived atoms not
// re-evaluated → row components not re-rendered.
function isPerpsCtxEqual(
  a: HL.IPerpsAssetCtx | null,
  b: HL.IPerpsAssetCtx | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.markPx !== b.markPx ||
    a.midPx !== b.midPx ||
    a.funding !== b.funding ||
    a.openInterest !== b.openInterest ||
    a.prevDayPx !== b.prevDayPx ||
    a.dayNtlVlm !== b.dayNtlVlm ||
    a.oraclePx !== b.oraclePx ||
    a.premium !== b.premium ||
    a.dayBaseVlm !== b.dayBaseVlm
  ) {
    return false;
  }
  // impactPxs: string[] | null
  const ai = a.impactPxs;
  const bi = b.impactPxs;
  if (ai === bi) return true;
  if (!ai || !bi || ai.length !== bi.length) return false;
  for (let i = 0; i < ai.length; i += 1) {
    if (ai[i] !== bi[i]) return false;
  }
  return true;
}

export const perpsCtxByCoinAtomCache = new Map<
  string,
  ReturnType<typeof contextAtomComputed<HL.IPerpsAssetCtx | null>>
>();

function getOrCreateCtxByCoinAtom(dexIndex: number, assetId: number) {
  const key = `${dexIndex}-${assetId}`;
  let entry = perpsCtxByCoinAtomCache.get(key);
  if (!entry) {
    const ctxIndex = toCtxIndex(assetId, dexIndex);
    // selectAtom passes prevSlice to the selector. Returning prevSlice when
    // fields are unchanged makes Jotai's Object.is check pass, so the derived
    // atom's value stays the same reference → dependents skip re-evaluation.
    const selectedAtom = selectAtom(
      perpsAllAssetCtxsAtom(),
      (
        { assetCtxsByDex }: { assetCtxsByDex: HL.IPerpsAssetCtx[][] },
        prevCtx?: HL.IPerpsAssetCtx | null,
      ) => {
        const newCtx = assetCtxsByDex?.[dexIndex]?.[ctxIndex] ?? null;
        if (prevCtx !== undefined && isPerpsCtxEqual(prevCtx, newCtx)) {
          return prevCtx;
        }
        return newCtx;
      },
    );
    entry = contextAtomComputed((get) => get(selectedAtom));
    perpsCtxByCoinAtomCache.set(key, entry);
  }
  return entry;
}

export function usePerpsCtxByCoin(
  dexIndex: number,
  assetId: number,
  active = true,
): HL.IPerpsAssetCtx | null {
  const { store } = useHyperliquidContextData();
  const atom = getOrCreateCtxByCoinAtom(dexIndex, assetId).atom();
  // A retained row can reappear or be recycled before the tab is active.
  const subscribe = useCallback(
    (notify: () => void) =>
      active && store ? store.sub(atom, notify) : () => {},
    [active, atom, store],
  );
  const getSnapshot = useCallback(
    () => store?.get(atom) ?? null,
    [atom, store],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useGetPerpsCtxByAssetId() {
  const { store } = useHyperliquidContextData();
  return useCallback(
    (assetId: number) =>
      store?.get(
        getOrCreateCtxByCoinAtom(getDexIndexByAssetId(assetId), assetId).atom(),
      ) ?? null,
    [store],
  );
}

export type IPerpsSimplePendingLeverage = {
  target: Pick<HL.IActiveAssetData['leverage'], 'type' | 'value'>;
  writing: boolean;
  frameAtAck?: HL.IPerpsActiveAssetData;
};
export const {
  atom: perpsSimplePendingLeverageAtom,
  use: usePerpsSimplePendingLeverageAtom,
} = contextAtom<Partial<Record<string, IPerpsSimplePendingLeverage>>>({});

export type IPerpsSimpleDraft = {
  inputUnit: 'token' | 'usd' | 'margin';
  scope: string;
  side: 'long' | 'short';
} & (
  | { source: 'manual'; inputAmount: string }
  | { source: 'percent'; sizePercent: number }
);
export const { atom: perpsSimpleDraftAtom, use: usePerpsSimpleDraftAtom } =
  contextAtom<IPerpsSimpleDraft | undefined>(undefined);
