import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { StockPriceLineChart } from '@onekeyhq/kit/src/components/StockPriceLineChart';
import { TradingViewChartLoadingMask } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask';
import {
  TRADING_VIEW_NATIVE_INLINE_MOBILE_PLOT_PROPS,
  TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartConstants';
import { tradingViewNativeHyperliquidGateway } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway';
import { getTradingViewNativeVisibleSubIndicatorCount } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/indicatorSettingsAdapter';
import { TradingViewNativeTokenHeader } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader';
import type {
  ITradingViewNativeProps,
  ITradingViewNativeSource,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/types';
import {
  TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT,
  TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { TOKEN_SIMPLE_CHART_RANGES } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart';
import {
  STOCK_SIMPLE_CHART_POLLING_MS,
  mergeStockSimpleChartLivePrice,
  resolveStockSimpleChartMinRefreshMs,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import {
  ChartModeButton,
  MobileSimpleChartFrame,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart';
import type { IMobileSimpleChartRange } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart';
import {
  useAppIsLockedAtom,
  usePerpsCustomSettingsAtom,
  usePerpsTradingViewIndicatorSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  getDexIndexByAssetId,
  toCtxIndex,
} from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  getHyperliquidTokenImageUris,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { SUB_DEX_LIST } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IWsAllDexsAssetCtxs,
  IWsAllMids,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

import { usePerpsMarketDataFreshness } from '../../hooks/usePerpsMarketDataFreshness';
import {
  getSimpleChartPerformance,
  getSimpleChartPoints,
  getSimpleChartRequest,
} from '../../utils/simpleChart';
import { PerpsNativeChart } from '../PerpsNativeChart';

import {
  SIMPLE_CHART_ACTION_STYLE,
  SIMPLE_CHART_CONTROLS,
  SIMPLE_CHART_SEGMENT_STYLE,
} from './SimpleChartControls';

import type { ISimpleChartPerformance } from '../../utils/simpleChart';

const BASE_CHART_HEIGHT = 392;

const PRO_CHART_CONTROLS = {
  fullscreenButton: SIMPLE_CHART_CONTROLS.fullscreenButton,
  denseIndicators: SIMPLE_CHART_CONTROLS.denseIndicators,
};

type ISimpleMarketChartHistory = {
  coin: string;
  range: IMobileSimpleChartRange;
  data: ReturnType<typeof getSimpleChartPoints>;
  intervalSeconds: number;
  fetchedAt: number;
  error: boolean;
};

// Public history lives in the UI runtime. Live quotes and positions have their
// own freshness and instrument checks.
const historyCache = new LRUCache<string, ISimpleMarketChartHistory>({
  max: 20,
});
const pendingHistory = new Map<string, Promise<ISimpleMarketChartHistory>>();

function getFreshHistory(
  coin: string,
  range: IMobileSimpleChartRange,
  local?: ISimpleMarketChartHistory,
) {
  const history = historyCache.get(`${coin}:${range}`) ?? local;
  if (history?.coin !== coin || history.range !== range) return undefined;
  const age = Date.now() - history.fetchedAt;
  return age >= 0 && age < resolveStockSimpleChartMinRefreshMs({ range })
    ? history
    : undefined;
}

function fetchHistory(coin: string, range: IMobileSimpleChartRange) {
  const key = `${coin}:${range}`;
  const pending = pendingHistory.get(key);
  if (pending) return pending;

  const request = getSimpleChartRequest(range, Math.floor(Date.now() / 1000));
  const promise = tradingViewNativeHyperliquidGateway
    .fetchCandles({
      coin,
      environment: 'mainnet',
      interval: request.interval,
      timeFrom: request.timeFrom,
      timeTo: request.timeTo,
    })
    .then(({ points }) => {
      const history = {
        coin,
        range,
        data: getSimpleChartPoints({ points, ...request }),
        intervalSeconds: request.intervalSeconds,
        fetchedAt: Date.now(),
        error: false,
      };
      if (history.data.length) historyCache.set(key, history);
      else historyCache.delete(key);
      return history;
    })
    .finally(() => pendingHistory.delete(key));
  pendingHistory.set(key, promise);
  return promise;
}

function SimpleMarketLineChart({
  backgroundColor,
  coin,
  height,
  range,
  active,
  assetId,
  onPerformanceChange,
  onScrubChange,
}: {
  backgroundColor?: string;
  coin: string;
  height: number;
  range: IMobileSimpleChartRange;
  active: boolean;
  assetId?: number;
  onScrubChange?: (active: boolean) => void;
  onPerformanceChange?: (
    performance: ISimpleChartPerformance | undefined,
  ) => void;
}) {
  const intl = useIntl();
  const [initialHistory] = useState(() => getFreshHistory(coin, range));
  const lastSuccessfulHistory = useRef(initialHistory);
  const requestId = useRef(0);
  const forceRefresh = useRef(false);
  const refreshFailed = useRef(false);
  useEffect(
    () => () => {
      // Late results from a hidden or replaced chart cannot seed its fallback.
      requestId.current += 1;
    },
    [active, coin, range],
  );
  const { result, isLoading, run } = usePromiseResult<
    ISimpleMarketChartHistory | undefined
  >(
    async () => {
      const force = forceRefresh.current;
      forceRefresh.current = false;
      if (!force && !refreshFailed.current) {
        const cached = getFreshHistory(
          coin,
          range,
          lastSuccessfulHistory.current,
        );
        if (cached) {
          lastSuccessfulHistory.current = cached;
          return cached;
        }
      }
      requestId.current += 1;
      const currentRequestId = requestId.current;
      try {
        const history = await fetchHistory(coin, range);
        if (requestId.current === currentRequestId) {
          lastSuccessfulHistory.current = history;
          refreshFailed.current = false;
        }
        return history;
      } catch {
        if (requestId.current === currentRequestId)
          refreshFailed.current = true;
        // Retain only this coin/range's display history. Trading readiness is
        // checked separately and must never be inferred from this fallback.
        const latest = lastSuccessfulHistory.current;
        if (latest?.coin === coin && latest.range === range)
          return { ...latest, error: true };
        return {
          coin,
          range,
          data: [],
          intervalSeconds: getSimpleChartRequest(range, 0).intervalSeconds,
          fetchedAt: 0,
          error: true,
        };
      }
    },
    [coin, range],
    {
      initResult: initialHistory,
      watchLoading: true,
      // Each range mounts a new chart. Start its request before the next timer tick.
      runImmediatelyOnMount: true,
      pollingInterval: STOCK_SIMPLE_CHART_POLLING_MS,
      overrideIsFocused: (isFocused) => isFocused && active,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  const retry = useCallback(() => {
    forceRefresh.current = true;
    void run();
  }, [run]);
  const current =
    result?.coin === coin && result.range === range ? result : undefined;
  const { isReady } = usePerpsMarketDataFreshness();
  const [quote, setQuote] = useState<{ price: string; receivedAt: number }>();
  // Candle timestamps identify bucket starts. Even an update within the same
  // open bucket must not replace a REST close fetched after that update.
  const latestHistoryAt = Math.max(
    current?.fetchedAt ?? 0,
    (current?.data?.at(-1)?.[0] ?? 0) * 1000,
  );
  useEffect(() => {
    if (!active || !isReady || assetId === undefined) {
      setQuote(undefined);
      return;
    }
    const dexIndex = getDexIndexByAssetId(assetId);
    const dex = dexIndex > 0 ? SUB_DEX_LIST[dexIndex - 1]?.prefix : '';
    const ctxIndex = toCtxIndex(assetId, dexIndex);
    let latestReceivedAt = latestHistoryAt;
    const onQuote = (
      event: IAppEventBusPayload[EAppEventBusNames.HyperliquidDataUpdate],
    ) => {
      const { receivedAt } = event;
      if (!receivedAt || receivedAt < latestReceivedAt) return;
      let price: string | null | undefined;
      if (event.subType === ESubscriptionType.ALL_MIDS) {
        price = (event.data as IWsAllMids).mids?.[coin];
      } else if (
        event.subType === ESubscriptionType.ALL_DEXS_ASSET_CTXS &&
        ctxIndex >= 0
      ) {
        const ctxs = (event.data as IWsAllDexsAssetCtxs).ctxs?.find(
          ([name]) => name === dex || (!dex && name === 'perps'),
        )?.[1];
        price = ctxs?.[ctxIndex]?.midPx;
      }
      if (!price || !Number.isFinite(Number(price)) || Number(price) <= 0)
        return;
      latestReceivedAt = receivedAt;
      const next = { receivedAt, price };
      setQuote((prev) =>
        prev &&
        (prev.receivedAt > receivedAt ||
          (prev.price === next.price && prev.receivedAt >= latestHistoryAt))
          ? prev
          : next,
      );
    };
    appEventBus.on(EAppEventBusNames.HyperliquidDataUpdate, onQuote);
    return () => {
      appEventBus.off(EAppEventBusNames.HyperliquidDataUpdate, onQuote);
    };
  }, [active, assetId, coin, isReady, latestHistoryAt]);
  const data = useMemo(() => {
    const points = current?.data ?? [];
    if (!isReady || !quote || quote.receivedAt < latestHistoryAt) return points;
    return mergeStockSimpleChartLivePrice({
      points,
      intervalSeconds: current?.intervalSeconds,
      livePrice: quote.price,
      nowSeconds: Math.floor(quote.receivedAt / 1000),
    });
  }, [current, isReady, latestHistoryAt, quote]);
  const performance = useMemo(() => getSimpleChartPerformance(data), [data]);
  const change = performance?.change;
  const changePercent = performance?.changePercent;
  const priceLoading = !current || (!data.length && !!isLoading);
  useEffect(() => {
    onPerformanceChange?.(
      active
        ? { coin, range, change, changePercent, isLoading: priceLoading }
        : undefined,
    );
  }, [
    active,
    coin,
    range,
    change,
    changePercent,
    priceLoading,
    onPerformanceChange,
  ]);
  useEffect(
    () => () => onPerformanceChange?.(undefined),
    [onPerformanceChange],
  );

  if (!active) return null;
  if (!current) {
    return (
      <TradingViewChartLoadingMask
        backgroundColor={backgroundColor}
        testID="perps-simple-chart-loading"
      />
    );
  }
  if (!data.length) {
    return (
      <YStack
        testID={
          current.error
            ? 'perps-simple-chart-error'
            : 'perps-simple-chart-empty'
        }
        flex={1}
        alignItems="center"
        justifyContent="center"
        gap="$2"
      >
        <Icon name="ChartLine2Outline" size="$6" color="$iconSubdued" />
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({
            id: current.error
              ? ETranslations.global_unknown_error_retry_message
              : ETranslations.dexmarket_k_line_no_recent_transactions,
          })}
        </SizableText>
        {current.error ? (
          <Button
            testID="perps-simple-chart-retry"
            size="small"
            variant="tertiary"
            onPress={retry}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        ) : null}
      </YStack>
    );
  }
  return (
    <YStack flex={1}>
      <StockPriceLineChart
        key={`${coin}:${range}`}
        testID="perps-simple-price-line-chart"
        data={data}
        height={height}
        lineColorToken="bgAccent"
        pulseLastPoint
        showPriceScale={false}
        timeScaleRightOffsetPixels={20}
        hoverLabelLargePrice
        onScrubChange={onScrubChange}
        clearHoverOnTouchEnd
      />
      {current.error ? (
        <Button
          testID="perps-simple-chart-refresh-retry"
          position="absolute"
          bottom="$2"
          alignSelf="center"
          size="small"
          variant="secondary"
          onPress={retry}
        >
          {intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          })}
        </Button>
      ) : null}
    </YStack>
  );
}

type IMobileMarketChartProps = {
  coin: string;
  active: boolean;
  assetId?: number;
  onScrubChange?: (active: boolean) => void;
  onPerformanceChange?: (
    performance: ISimpleChartPerformance | undefined,
  ) => void;
};

export function SimpleMarketChart({
  hidden,
  ...props
}: IMobileMarketChartProps & {
  // Hidden but kept mounted, so showing it again needs no reload.
  hidden?: boolean;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const theme = useTheme();
  const themeVariant = useThemeVariant();
  const [{ simpleMarketChartMode }] = usePerpsCustomSettingsAtom();
  const showCandles = simpleMarketChartMode === 'candles';
  const [indicatorSettings] = usePerpsTradingViewIndicatorSettingsPersistAtom();
  const subIndicatorCount = useMemo(
    () => getTradingViewNativeVisibleSubIndicatorCount(indicatorSettings),
    [indicatorSettings],
  );
  const height = showCandles
    ? BASE_CHART_HEIGHT +
      subIndicatorCount * TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT +
      TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT
    : BASE_CHART_HEIGHT;

  return (
    <Stack height={height} mx="$-5" my="$-4" display={hidden ? 'none' : 'flex'}>
      <PerpsMobileMarketChart
        {...props}
        defaultBackgroundColor={
          !fullscreen && themeVariant === 'light'
            ? theme.bgSubdued.val
            : undefined
        }
        variant="simple"
        fullscreen={fullscreen}
        onFullscreenChange={setFullscreen}
        nativeChartGrowsWithSubIndicators
      />
    </Stack>
  );
}

export function PerpsMobileMarketChart({
  coin,
  active,
  assetId,
  onPerformanceChange,
  onScrubChange,
  variant,
  mobileToolbarExtra,
  fullscreen,
  onFullscreenChange,
  nativeChartFullscreenHeader,
  defaultBackgroundColor,
  ...chartProps
}: IMobileMarketChartProps & {
  variant: 'simple' | 'pro';
  fullscreen: boolean;
  onFullscreenChange: (fullscreen: boolean) => void;
} & Pick<
    ITradingViewNativeProps,
    | 'mobileToolbarExtra'
    | 'defaultBackgroundColor'
    | 'nativeChartFullscreenHeader'
    | 'onChartSwitch'
    | 'onInteractionChange'
    | 'nativeChartGrowsWithSubIndicators'
    | 'useFullscreenOverlay'
  >) {
  const intl = useIntl();
  const [range, setRange] = useState<IMobileSimpleChartRange>('1D');
  const [{ simpleMarketChartMode }, setSettings] = usePerpsCustomSettingsAtom();
  const simpleToolbar = variant === 'simple';
  const showCandles = !simpleToolbar || simpleMarketChartMode === 'candles';
  const isAppVisible = useSyncExternalStore(
    onVisibilityStateChange,
    getCurrentVisibilityState,
  );
  const [isLocked] = useAppIsLockedAtom();
  // iOS pushes a separate root route for this chart's fullscreen presentation.
  const candleActive =
    isAppVisible &&
    !isLocked &&
    (active || (platformEnv.isNativeIOS === true && fullscreen));
  const source = useMemo<ITradingViewNativeSource>(
    () => ({ kind: 'hyperliquid', coin, environment: 'mainnet' }),
    [coin],
  );
  const modeControl = (
    <ChartModeButton
      testID="perps-simple-chart-mode-toggle"
      buttonStyle={fullscreen ? undefined : SIMPLE_CHART_ACTION_STYLE}
      iconSize={fullscreen ? '$4.5' : '$3.5'}
      icon={
        showCandles ? 'TradingViewLineOutline' : 'TradingViewCandlesOutline'
      }
      label={intl.formatMessage({
        id: showCandles
          ? ETranslations.market_chart_mode_simple
          : ETranslations.dexmarket_pro,
      })}
      onPress={() => {
        onFullscreenChange(false);
        void setSettings((previous) => ({
          ...previous,
          simpleMarketChartMode:
            previous.simpleMarketChartMode === 'candles' ? 'line' : 'candles',
        }));
      }}
    />
  );

  if (!showCandles) {
    return (
      <MobileSimpleChartFrame
        testID="perps-simple-market-chart"
        controlsPaddingHorizontal={20}
        segmentControlStyle={SIMPLE_CHART_SEGMENT_STYLE}
        segmentLabelMinWidth={28}
        height={BASE_CHART_HEIGHT}
        range={range}
        chartRanges={TOKEN_SIMPLE_CHART_RANGES}
        onRangeChange={setRange}
        modeControl={modeControl}
      >
        <SimpleMarketLineChart
          backgroundColor={defaultBackgroundColor}
          key={`${coin}:${range}`}
          coin={coin}
          height={Math.max(
            0,
            BASE_CHART_HEIGHT - TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT,
          )}
          range={range}
          active={active}
          assetId={assetId}
          onPerformanceChange={onPerformanceChange}
          onScrubChange={onScrubChange}
        />
      </MobileSimpleChartFrame>
    );
  }
  if (simpleToolbar && assetId === undefined) {
    return (
      <TradingViewChartLoadingMask
        backgroundColor={defaultBackgroundColor}
        testID="perps-simple-chart-loading"
      />
    );
  }
  let toolbarExtra = mobileToolbarExtra;
  if (simpleToolbar) {
    toolbarExtra = fullscreen ? (
      modeControl
    ) : (
      <XStack ml="$1.5" minHeight={32} alignItems="center">
        {modeControl}
      </XStack>
    );
  }
  const controlsAppearance = simpleToolbar
    ? SIMPLE_CHART_CONTROLS
    : PRO_CHART_CONTROLS;
  return (
    <PerpsNativeChart
      active={candleActive}
      testID="perps-simple-native-chart"
      defaultBackgroundColor={defaultBackgroundColor}
      source={source}
      storageNamespace="perps"
      {...(!fullscreen && TRADING_VIEW_NATIVE_INLINE_MOBILE_PLOT_PROPS)}
      nativeChartFullscreenHeader={
        nativeChartFullscreenHeader ?? (
          <TradingViewNativeTokenHeader
            name={parseDexCoin(coin).displayName}
            tokenImageUris={getHyperliquidTokenImageUris(coin)}
          />
        )
      }
      nativeControlsLayoutMode="mobile"
      mobileControlsPaddingHorizontal={
        simpleToolbar && !fullscreen ? 20 : undefined
      }
      mobileToolbarExtra={toolbarExtra}
      mobileControlsAppearance={fullscreen ? undefined : controlsAppearance}
      enableNativeChartSettings
      nativeChartSettingsInToolbar={simpleToolbar || platformEnv.isNative}
      showNativeIndicatorQuickBar={!fullscreen || platformEnv.isNative}
      maxSelectableSubIndicatorCount={4}
      prioritizePageScroll
      isNativeChartFullscreen={fullscreen}
      onNativeChartFullscreenChange={onFullscreenChange}
      {...chartProps}
    />
  );
}
