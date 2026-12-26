import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { colorTokens } from '@tamagui/themes';
import { useIntl } from 'react-intl';

import { useTheme, useThemeName } from '@onekeyhq/components';
import { useTradingViewSettingsThemeColors } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import type {
  ITradingViewNativeChartComponentNode,
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeLiquidationMapHover,
  ITradingViewNativePriceUpdateData,
  ITradingViewNativeProps,
  ITradingViewNativeReferenceLineAction,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { tradingViewNativeHyperliquidGateway } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway';
import { TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/utils/liquidationMapScene';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import { getPerpOiSource } from '../utils/fetchPerpOiHistory';
import {
  extendPerpLiquidationMapTradedRange,
  formatPerpLiquidationMapPrice,
  formatPerpLiquidationMapWhatIfLabels,
  getPerpLiquidationMapBucketGroups,
  getPerpLiquidationMapSettings,
  getPerpLiquidationMapSnapshotStart,
  getPerpLiquidationMapWhatIf,
} from '../utils/perpLiquidationMap';

import { usePerpLiquidationMapLiveData } from './usePerpLiquidationMapLiveData';
import { useActivePerpsChartInstrument } from './usePerpsChartInstrument';

import type { IPerpsChartInstrument } from './usePerpsChartInstrument';
import type { IPerpLiquidationMapCardHandle } from '../components/PerpLiquidationMapCard';
import type {
  IHydromancerLiquidationMap,
  IHydromancerLiquidationMapSnapshot,
  IPerpLiquidationMapBucketGroup,
  IPerpLiquidationMapTradedPriceRange,
} from '../utils/perpLiquidationMap';

// A chart that stays open gets each snapshot sooner than this. An older one was
// taken before the chart opened, or while the computer slept.
const MISSED_PRICES_MIN_AGE_MS = 60_000;
const EMPTY_COMPONENTS: ITradingViewNativeChartComponentNode[] = [];
const EMPTY_GROUPS: IPerpLiquidationMapBucketGroup[] = [];
// The what-if line starts 1% above the price, as the provider's does. Out of
// view there, it starts halfway from the price to the upper end of the view, or
// to the lower one where that is too near for both prices on the axis.
const WHAT_IF_START_RATIO = 1.01;
const WHAT_IF_MIN_ROOM_PX = 40;
const WHAT_IF_LABEL_OFFSET = 10;

type IRangeHandler = NonNullable<ITradingViewNativeProps['onPriceRangeDrawn']>;

interface IMapSource {
  coin: string;
  /** The price the snapshot was taken at. */
  markPrice: number;
  snapshot: IHydromancerLiquidationMapSnapshot;
  /** The provider's map. */
  map: IHydromancerLiquidationMap;
  /** The provider's map of the snapshot before, for change marks. */
  previousMap?: IHydromancerLiquidationMap;
}

export function usePerpLiquidationMapColors() {
  const themeColors = useTradingViewSettingsThemeColors();
  return {
    // Liquidated longs are forced sells and liquidated shorts are forced buys.
    longColor: themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.negative],
    shortColor: themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.positive],
    whatIfColor: themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary],
    backgroundColor: themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.background],
  };
}

/**
 * The liquidation map of a perp market for the desktop-layout chart: the chart
 * components that draw it and its what-if line, and what
 * `PerpLiquidationMapCard` needs to describe the range under the pointer.
 * Its section of the chart settings (`PerpLiquidationMapSettings`) switches
 * and sets it up. It reads the live map from OneKey's utility backend.
 *
 * Defaults to the active trade instrument; a split-view panel passes its own.
 * A hidden chart (`isVisible` false) keeps its map without refreshing it.
 */
export function usePerpsNativeChartLiquidationMap(
  target?: IPerpsChartInstrument,
  isVisible = true,
) {
  const intl = useIntl();
  const [devSettings] = useDevSettingsPersistAtom();
  const [{ liquidationMapSettings, showLiquidationMap = false }] =
    usePerpsCustomSettingsAtom();
  const settings = useMemo(
    () => getPerpLiquidationMapSettings(liquidationMapSettings),
    [liquidationMapSettings],
  );
  const theme = useTheme();
  const themeName = useThemeName();
  const guideColor = theme.text.val;
  const noteColor = theme.textSubdued.val;
  const activeInstrument = useActivePerpsChartInstrument();
  const { coin, mode } = target ?? activeInstrument;
  const isOffered = mode === 'perp' && !!coin;
  const isEnabled = isOffered && showLiquidationMap;
  const { endpoint } = getPerpOiSource(devSettings);
  const live = usePerpLiquidationMapLiveData({
    coin,
    endpoint,
    isEnabled,
    isVisible,
    withPrevious: settings.changes,
  });
  const mapSource = useMemo((): IMapSource | undefined => {
    if (live.status !== 'ready' || !live.coin || !live.map || !live.snapshot) {
      return undefined;
    }
    const markPrice = Number(live.map.markAtSnapshot);
    return Number.isFinite(markPrice) && markPrice > 0
      ? {
          coin: live.coin,
          map: live.map,
          markPrice,
          previousMap: live.previousMap,
          snapshot: live.snapshot,
        }
      : undefined;
  }, [live]);

  // For price updates, which arrive outside of rendering.
  const mapSourceRef = useRef(mapSource);
  // The lowest and highest price the chart reported while the map had no
  // snapshot to count them with: off, or its snapshot on its way again. Kept
  // for the market and snapshot the map had last, without a render, and
  // counted once that snapshot is back.
  const unseenPricesRef = useRef<
    | {
        coin: string;
        snapshotId: string;
        prices: number[];
        /** Whether `addMissedPrices` has looked, which it does once. */
        isChecked: boolean;
      }
    | undefined
  >(undefined);
  useLayoutEffect(() => {
    mapSourceRef.current = mapSource;
    if (!mapSource) return;
    const { snapshotId } = mapSource.snapshot;
    const unseen = unseenPricesRef.current;
    // Another market or snapshot: what came before it is not its own.
    if (unseen?.coin !== mapSource.coin || unseen.snapshotId !== snapshotId) {
      unseenPricesRef.current = {
        coin: mapSource.coin,
        snapshotId,
        prices: [],
        isChecked: false,
      };
    }
  }, [mapSource]);
  // The lowest and highest price since the snapshot: ranges the price went
  // through are faded, their positions already liquidated.
  const [tradedPriceRange, setTradedPriceRange] = useState<
    { coin: string; snapshotId: string } & IPerpLiquidationMapTradedPriceRange
  >();
  // The chart's candles also tell where the price went while the map was off.
  const candlesRef = useRef<readonly IMarketTokenKLineDataPoint[] | null>(null);
  // The chart reports its price only as it changes, so the latest one is kept
  // while the map is off: switched on, the range is measured from it.
  const latestPriceRef = useRef<{ coin: string; price: number } | undefined>(
    undefined,
  );
  const [whatIf, setWhatIf] = useState<{ coin: string; price: number }>();
  const [whatIfStart, setWhatIfStart] = useState<typeof whatIf>();
  // The prices in view, without a render: only another interval causes one.
  const priceRangeRef = useRef<Parameters<IRangeHandler>[0]>(undefined);
  const [drawnInterval, setDrawnInterval] = useState<number>();
  const handlePriceRangeDrawn = useCallback<IRangeHandler>(
    (range, interval) => {
      priceRangeRef.current = range;
      setDrawnInterval(interval);
    },
    [],
  );
  const [whatIfReference, setWhatIfReference] = useState<{
    coin: string;
    price: number;
  }>();
  useEffect(() => {
    if (isOffered) return;
    latestPriceRef.current = undefined;
  }, [isOffered]);

  const isWhatIfShown = isEnabled && settings.whatIf;
  // The reference follows the price only while the line shows, and the chart
  // reports a price only as it changes: shown, the line measures from the
  // latest price at once, or from the snapshot's mark before the first one.
  // Before paint, so no label measures from an old price.
  useLayoutEffect(() => {
    if (isWhatIfShown) {
      const latestPrice = latestPriceRef.current;
      setWhatIfReference(latestPrice?.coin === coin ? latestPrice : undefined);
    }
  }, [coin, isWhatIfShown]);
  const handlePriceUpdate = useCallback(
    ({
      price,
      source: priceSource,
    }: Pick<ITradingViewNativePriceUpdateData, 'price'> &
      Partial<ITradingViewNativePriceUpdateData>) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const latestPrice = latestPriceRef.current;
      // Where the price was until now, also while a snapshot was on its way.
      const priceBefore =
        latestPrice?.coin === coin ? latestPrice.price : price;
      latestPriceRef.current = { coin, price };
      const source = mapSourceRef.current;
      const unseen = unseenPricesRef.current;
      if (isEnabled && source?.coin === coin) {
        const candles = candlesRef.current ?? [];
        const prices = [priceBefore, price, ...(unseen?.prices ?? [])];
        if (unseen?.prices.length) unseen.prices = [];
        // Updates only when the price reaches a new low or high, so most
        // ticks leave the state as it is.
        setTradedPriceRange((current) => {
          const base =
            current?.coin === coin &&
            current.snapshotId === source.snapshot.snapshotId
              ? current
              : {
                  coin,
                  // A snapshot starts from its mark.
                  high: source.markPrice,
                  low: source.markPrice,
                  snapshotId: source.snapshot.snapshotId,
                };
          // A price that came while the snapshot was on its way reached only
          // `latestPriceRef`, so where the price was until now counts too,
          // also for a snapshot kept from before the map was off.
          const range = extendPerpLiquidationMapTradedRange({
            asOf: source.snapshot.asOf,
            candles,
            prices,
            range: base,
          });
          return range === base ? current : range;
        });
      } else if (unseen?.coin === coin && priceSource === 'realtime') {
        // Only a price of the live feed: the close the chart loads with a date
        // range far back is an old one, from before the snapshot.
        unseen.prices = [
          Math.min(price, ...unseen.prices),
          Math.max(price, ...unseen.prices),
        ];
      }
      if (isWhatIfShown) {
        // Every price counts: the smallest move can take it over the line.
        setWhatIfReference((current) =>
          current?.coin === coin && current.price === price
            ? current
            : { coin, price },
        );
      }
    },
    [coin, isEnabled, isWhatIfShown],
  );
  // A chart that opened after the snapshot was taken missed the prices in
  // between. Unless one of its candles opened with the snapshot, the exchange's
  // 1m candles tell them, asked for once for each market and snapshot. Their
  // own memory takes the answer, so a late one never reaches another map.
  const addMissedPrices = useCallback(async () => {
    const source = mapSourceRef.current;
    const candles = candlesRef.current;
    const unseen = unseenPricesRef.current;
    if (source?.coin !== coin || !candles?.length) return;
    if (!unseen || unseen.isChecked) return;
    unseen.isChecked = true;
    const { asOf } = source.snapshot;
    const now = Date.now();
    const timeFrom = getPerpLiquidationMapSnapshotStart(asOf);
    if (now - asOf < MISSED_PRICES_MIN_AGE_MS) return;
    if (candles.some(({ t }) => t === timeFrom)) return;
    try {
      const { points } = await tradingViewNativeHyperliquidGateway.fetchCandles(
        {
          coin,
          environment: 'mainnet',
          interval: '1m',
          timeFrom,
          timeTo: Math.floor(now / 1000),
          waitOutRateLimit: false,
        },
      );
      unseen.prices.push(...points.flatMap(({ h, l }) => [h, l]));
      const latestPrice = latestPriceRef.current;
      if (latestPrice?.coin === coin) handlePriceUpdate(latestPrice);
    } catch (error) {
      // The amounts stay as they are.
      defaultLogger.app.error.log(
        `Perps liquidation map candles failed: ${toPlainErrorObject(error).name}`,
      );
    }
  }, [coin, handlePriceUpdate]);
  // Switched on, or with a new snapshot, the map does not wait for a price to
  // leave out what was already traded through. Before paint, so no total
  // counts it.
  useLayoutEffect(() => {
    const latestPrice = latestPriceRef.current;
    if (mapSource && latestPrice?.coin === coin) handlePriceUpdate(latestPrice);
    void addMissedPrices();
  }, [addMissedPrices, coin, handlePriceUpdate, mapSource]);
  // The chart reports a price before it has the candle that came with it, so
  // a new high or low is taken from the candle once it is there.
  const handleCandles = useCallback(
    (candles: readonly IMarketTokenKLineDataPoint[] | null) => {
      candlesRef.current = candles;
      const latestPrice = latestPriceRef.current;
      if (candles && latestPrice?.coin === coin) handlePriceUpdate(latestPrice);
      void addMissedPrices();
    },
    [addMissedPrices, coin, handlePriceUpdate],
  );

  // The chart hands the hovered range straight to the card, so a pointer move
  // does not render the chart's owner.
  const cardRef = useRef<IPerpLiquidationMapCardHandle>(null);
  const handleHover = useCallback(
    (hover: ITradingViewNativeLiquidationMapHover | null) =>
      cardRef.current?.setHover(hover),
    [],
  );

  const { longColor, shortColor, whatIfColor, backgroundColor } =
    usePerpLiquidationMapColors();

  const isCurrentSource = isEnabled && mapSource?.coin === coin;
  const groups = useMemo(() => {
    if (!isCurrentSource || !mapSource) return EMPTY_GROUPS;
    return getPerpLiquidationMapBucketGroups(
      mapSource.map,
      settings.changes ? mapSource.previousMap : undefined,
    );
  }, [isCurrentSource, mapSource, settings.changes]);

  // A read of this market has ended and left nothing to draw. Not before the
  // first one ends, so a market that has data never says it has none.
  const hasNoData =
    isEnabled &&
    live.coin === coin &&
    live.status !== 'loading' &&
    groups.length === 0;
  const hasNoMarket = hasNoData && live.status === 'noMarket';

  const groupIndex =
    settings.grouping === 'auto'
      ? undefined
      : groups.findIndex((group) => group.groupSize === settings.grouping);
  const tradedRange =
    tradedPriceRange &&
    mapSource &&
    tradedPriceRange.coin === coin &&
    tradedPriceRange.snapshotId === mapSource.snapshot.snapshotId
      ? tradedPriceRange
      : undefined;
  const tradedLow = tradedRange?.low;
  const tradedHigh = tradedRange?.high;
  // Faded on the chart, and left out of the totals of the what-if line and
  // of the card.
  const tradedPrices = useMemo(
    (): IPerpLiquidationMapTradedPriceRange | undefined =>
      tradedLow !== undefined && tradedHigh !== undefined
        ? { high: tradedHigh, low: tradedLow }
        : undefined,
    [tradedHigh, tradedLow],
  );
  // Where a line nobody moved starts, found as it turns on and for another
  // interval. Zooming and panning leave it in place.
  useLayoutEffect(() => {
    const markPrice = mapSourceRef.current?.markPrice;
    const range = priceRangeRef.current;
    if (!isWhatIfShown || !isCurrentSource || !markPrice || !range) return;
    const { maxPrice, minPrice, priceChartHeight } = range;
    const usual = markPrice * WHAT_IF_START_RATIO;
    const isUsualInView = usual >= minPrice && usual <= maxPrice;
    const latest = latestPriceRef.current;
    const price = latest?.coin === coin ? latest.price : markPrice;
    // The axis can go on below zero, where no price is.
    const bottom = Math.max(0, minPrice);
    const from = Math.min(maxPrice, Math.max(bottom, price));
    const pixel = (maxPrice - minPrice) / priceChartHeight;
    const minRoom = Math.min(WHAT_IF_MIN_ROOM_PX * pixel, from - bottom);
    const start = (from + (maxPrice - from >= minRoom ? maxPrice : bottom)) / 2;
    setWhatIfStart(
      isUsualInView || start <= 0 ? undefined : { coin, price: start },
    );
  }, [coin, drawnInterval, isCurrentSource, isWhatIfShown]);
  let whatIfPrice: number | undefined;
  if (isWhatIfShown && isCurrentSource && mapSource) {
    whatIfPrice =
      [whatIf, whatIfStart].find((line) => line?.coin === coin)?.price ??
      mapSource.markPrice * WHAT_IF_START_RATIO;
  }
  const whatIfLineId = `perp-liquidation-map-what-if-${coin}`;
  const whatIfReferencePrice =
    whatIfReference?.coin === coin
      ? whatIfReference.price
      : mapSource?.markPrice;
  const whatIfLabels = useMemo(() => {
    if (whatIfPrice === undefined || whatIfReferencePrice === undefined) {
      return undefined;
    }
    const summary = getPerpLiquidationMapWhatIf({
      buckets: groups[0]?.buckets ?? [],
      price: whatIfPrice,
      referencePrice: whatIfReferencePrice,
      tradedPriceRange: tradedPrices,
    });
    return summary
      ? formatPerpLiquidationMapWhatIfLabels(intl, whatIfPrice, summary)
      : undefined;
  }, [groups, intl, tradedPrices, whatIfPrice, whatIfReferencePrice]);
  const totalLabels = useMemo(
    () => ({
      longLabel: intl.formatMessage({
        id: ETranslations.perp_liquidation_map_longs__title,
      }),
      shortLabel: intl.formatMessage({
        id: ETranslations.perp_liquidation_map_shorts__title,
      }),
    }),
    [intl],
  );

  const chartComponents =
    useMemo((): ITradingViewNativeChartComponentNode[] => {
      const id = `perp-liquidation-map-${coin}`;
      // A rail on the left keeps its strip while the map is on its way: the
      // candles beside it stay in place when the map arrives.
      const isLeftRail = settings.layout === 'rail' && settings.side === 'left';
      const emptyNote = {
        backgroundColor,
        color: noteColor,
        text: intl.formatMessage({
          id: hasNoData
            ? ETranslations.perp_liquidation_map_no_data__desc
            : ETranslations.perp_liquidation_map_none_in_view__desc,
        }),
      };
      if (hasNoData || (isEnabled && isLeftRail && groups.length === 0)) {
        return [
          {
            id,
            type: 'liquidationMap',
            props: {
              emptyNote: hasNoData ? emptyNote : undefined,
              groups,
              // No strip for a market without a map.
              layout: hasNoMarket ? undefined : settings.layout,
              longColor,
              shortColor,
              side: settings.side,
            },
          },
        ];
      }
      if (groups.length === 0) return EMPTY_COMPONENTS;
      const map: ITradingViewNativeLiquidationMapComponent = {
        id,
        type: 'liquidationMap',
        props: {
          backgroundColor,
          cumulative: settings.cumulative
            ? {
                style: settings.cumulativeStyle,
                ...totalLabels,
                // Match the depth fills in the order book.
                areaColors:
                  settings.cumulativeStyle === 'area'
                    ? {
                        long: colorTokens[themeName].red.red3,
                        short: colorTokens[themeName].green.green3,
                      }
                    : undefined,
              }
            : undefined,
          emptyNote,
          groupIndex:
            groupIndex !== undefined && groupIndex >= 0
              ? groupIndex
              : undefined,
          groups,
          guideColor,
          layout: settings.layout,
          longColor,
          maxWidthRatio: settings.widthPercent / 100,
          shortColor,
          showChanges: settings.changes,
          side: settings.side,
          tradedPriceRange: tradedPrices,
          whatIf:
            whatIfPrice === undefined
              ? undefined
              : { color: whatIfColor, price: whatIfPrice },
        },
      };
      if (whatIfPrice === undefined) return [map];
      // A line the trader drags; the chart owns its drag like an order line's.
      return [
        map,
        {
          id: whatIfLineId,
          type: 'referenceLine' as const,
          props: {
            anchor: { type: 'price' as const, price: whatIfPrice },
            color: whatIfColor,
            draggable: true,
            interactive: true,
            label: {
              backgroundColor,
              color: guideColor,
              offset: WHAT_IF_LABEL_OFFSET,
              shorterTitles: whatIfLabels?.slice(1),
              withoutPriceAxis: {
                // A rail on the right stands on the plot there.
                endInset:
                  settings.layout === 'rail' && settings.side === 'right'
                    ? TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH
                    : 0,
                prefix: `${formatPerpLiquidationMapPrice(whatIfPrice)} → `,
              },
              variant: 'order' as const,
            },
            // The price the trader set must read next to a compared symbol.
            reservesPriceLabel: true,
            style: 'dashed' as const,
            title: whatIfLabels?.[0] ?? '',
          },
        },
      ];
    }, [
      backgroundColor,
      coin,
      groupIndex,
      groups,
      guideColor,
      hasNoData,
      hasNoMarket,
      intl,
      isEnabled,
      longColor,
      noteColor,
      settings.changes,
      settings.cumulative,
      settings.cumulativeStyle,
      settings.layout,
      settings.side,
      settings.widthPercent,
      shortColor,
      themeName,
      totalLabels,
      tradedPrices,
      whatIfColor,
      whatIfLabels,
      whatIfLineId,
      whatIfPrice,
    ]);

  const handleWhatIfLineAction = useCallback(
    async (action: ITradingViewNativeReferenceLineAction) => {
      if (action.type === 'priceChange') {
        setWhatIf({ coin, price: action.price });
      }
    },
    [coin],
  );

  const snapshot = isCurrentSource ? mapSource?.snapshot : undefined;
  const card = useMemo(
    () => ({
      ref: cardRef,
      groups,
      isEnabled: settings.tooltip,
      snapshot,
      longColor,
      shortColor,
      tradedPriceRange: tradedPrices,
    }),
    [groups, longColor, settings.tooltip, shortColor, snapshot, tradedPrices],
  );

  return {
    /** For the chart to hand its candles to. */
    candlesRef: handleCandles,
    /** Props of `PerpLiquidationMapCard`, to render beside the chart. */
    card,
    chartComponents,
    onLiquidationMapHover: handleHover,
    onPriceRangeDrawn: handlePriceRangeDrawn,
    onPriceUpdate: isOffered ? handlePriceUpdate : undefined,
    /** The id of the what-if line while it shows, for routing its drag. */
    whatIfLineId: whatIfPrice === undefined ? undefined : whatIfLineId,
    onWhatIfLineAction: handleWhatIfLineAction,
  };
}
