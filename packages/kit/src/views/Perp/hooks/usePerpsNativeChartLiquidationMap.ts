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
  ITradingViewNativeReferenceLineAction,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/utils/liquidationMapScene';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  getDevSettingsPerpsLiquidationMapEnabled,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import {
  extendPerpLiquidationMapTradedRange,
  formatPerpLiquidationMapWhatIfLabel,
  getMockPerpLiquidationMap,
  getMockPerpLiquidationMapSnapshot,
  getPerpLiquidationMapBucketGroups,
  getPerpLiquidationMapSettings,
  getPerpLiquidationMapWhatIf,
} from '../utils/perpLiquidationMap';
import { getPerpLiquidationMapLiveKey } from '../utils/perpLiquidationMapClient';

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

const EMPTY_COMPONENTS: ITradingViewNativeChartComponentNode[] = [];
const EMPTY_GROUPS: IPerpLiquidationMapBucketGroup[] = [];
const SNAPSHOT_REFRESH_MS = 15_000;
// The what-if line starts 1% above the price, as the provider's does.
const WHAT_IF_START_RATIO = 1.01;
const WHAT_IF_LABEL_OFFSET = 10;

interface IMapSource {
  coin: string;
  /** The price the snapshot was taken at. */
  markPrice: number;
  snapshot: IHydromancerLiquidationMapSnapshot;
  /** The provider's map. Left out for sample data, which is built from the rest. */
  map?: IHydromancerLiquidationMap;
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
 * and sets it up; only the developer setting `enablePerpsLiquidationMap`
 * offers it. It draws sample data, or, on web once the user has entered a
 * publishable key there, the provider's live map.
 *
 * Defaults to the active trade instrument; a split-view panel passes its own.
 */
export function usePerpsNativeChartLiquidationMap(
  target?: IPerpsChartInstrument,
) {
  const intl = useIntl();
  const [devSettings] = useDevSettingsPersistAtom();
  const [
    {
      liquidationMapPublishableKey,
      liquidationMapSettings,
      showLiquidationMap = false,
    },
  ] = usePerpsCustomSettingsAtom();
  const settings = useMemo(
    () => getPerpLiquidationMapSettings(liquidationMapSettings),
    [liquidationMapSettings],
  );
  const theme = useTheme();
  const themeName = useThemeName();
  const guideColor = theme.text.val;
  const activeInstrument = useActivePerpsChartInstrument();
  const { coin, mode } = target ?? activeInstrument;
  const isOffered =
    getDevSettingsPerpsLiquidationMapEnabled(devSettings) &&
    mode === 'perp' &&
    !!coin;
  const isEnabled = isOffered && showLiquidationMap;
  const publishableKey = getPerpLiquidationMapLiveKey(
    liquidationMapPublishableKey,
  );
  // With a key the map is the provider's, and sample data is never drawn in
  // its place: a key that fails leaves the chart without a map.
  const isLive = !!publishableKey;
  const live = usePerpLiquidationMapLiveData({
    coin,
    isEnabled: isEnabled && isLive,
    publishableKey,
    withPrevious: settings.changes,
  });
  const liveSource = useMemo((): IMapSource | undefined => {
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

  const [mockSource, setMockSource] = useState<IMapSource>();
  const mapSource = isLive ? liveSource : mockSource;
  // For price updates, which arrive outside of rendering.
  const mapSourceRef = useRef(mapSource);
  useLayoutEffect(() => {
    mapSourceRef.current = mapSource;
  }, [mapSource]);
  // The lowest and highest price since the snapshot: ranges the price went
  // through are faded, their positions already liquidated.
  const [tradedPriceRange, setTradedPriceRange] = useState<
    { coin: string; snapshotId: string } & IPerpLiquidationMapTradedPriceRange
  >();
  // The chart's candles also tell where the price went while the map was off.
  const candlesRef = useRef<readonly IMarketTokenKLineDataPoint[] | null>(null);
  // The chart reports its price only as it changes, so the latest one is kept
  // while the map is off: switched on, the map is there at once.
  const latestPriceRef = useRef<{ coin: string; price: number } | undefined>(
    undefined,
  );
  const [whatIf, setWhatIf] = useState<{ coin: string; price: number }>();
  const [whatIfReference, setWhatIfReference] = useState<{
    coin: string;
    price: number;
  }>();
  // No price reaches the map while it is not offered (see `onPriceUpdate`
  // below), and the chart does not repeat its price once it is offered again.
  // A price kept from before would anchor the next sample snapshot where the
  // market no longer is, so sample data starts over with the next price, as
  // on mount. The provider's snapshot comes back as it was, and with it the
  // range its price went through, which is matched by coin and snapshot.
  useEffect(() => {
    if (isOffered) return;
    latestPriceRef.current = undefined;
    setMockSource(undefined);
    if (!isLive) setTradedPriceRange(undefined);
  }, [isLive, isOffered]);

  const refreshSnapshot = useCallback(() => {
    const snapshot = getMockPerpLiquidationMapSnapshot(Date.now());
    const latestPrice = latestPriceRef.current;
    if (latestPrice?.coin !== coin) return;
    // A snapshot stays anchored on the price at the time it was taken.
    setMockSource((current) =>
      current?.coin === coin &&
      current.snapshot.snapshotId === snapshot.snapshotId
        ? current
        : { coin, markPrice: latestPrice.price, snapshot },
    );
  }, [coin]);
  useEffect(() => {
    if (!isEnabled || isLive) return undefined;
    refreshSnapshot();
    const timer = setInterval(refreshSnapshot, SNAPSHOT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isEnabled, isLive, refreshSnapshot]);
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
    }: Pick<ITradingViewNativePriceUpdateData, 'price'> &
      Partial<ITradingViewNativePriceUpdateData>) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const latestPrice = latestPriceRef.current;
      const isFirstPrice = latestPrice?.coin !== coin;
      // Where the price was until now, also while a snapshot was on its way.
      const priceBefore =
        latestPrice?.coin === coin ? latestPrice.price : price;
      latestPriceRef.current = { coin, price };
      if (isFirstPrice && isEnabled && !isLive) refreshSnapshot();
      const source = mapSourceRef.current;
      if (isEnabled && source?.coin === coin) {
        const candles = candlesRef.current ?? [];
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
            prices: [priceBefore, price],
            range: base,
          });
          return range === base ? current : range;
        });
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
    [coin, isEnabled, isLive, isWhatIfShown, refreshSnapshot],
  );
  // Switched on, or with a new snapshot, the map does not wait for a price to
  // leave out what was already traded through. Before paint, so no total
  // counts it.
  useLayoutEffect(() => {
    const latestPrice = latestPriceRef.current;
    if (mapSource && latestPrice?.coin === coin) handlePriceUpdate(latestPrice);
  }, [coin, handlePriceUpdate, mapSource]);
  // The chart reports a price before it has the candle that came with it, so
  // a new high or low is taken from the candle once it is there.
  const handleCandles = useCallback(
    (candles: readonly IMarketTokenKLineDataPoint[] | null) => {
      candlesRef.current = candles;
      const latestPrice = latestPriceRef.current;
      if (candles && latestPrice?.coin === coin) handlePriceUpdate(latestPrice);
    },
    [coin, handlePriceUpdate],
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
    if (mapSource.map) {
      return getPerpLiquidationMapBucketGroups(
        mapSource.map,
        settings.changes ? mapSource.previousMap : undefined,
      );
    }
    const map = getMockPerpLiquidationMap({
      coin: mapSource.coin,
      markPrice: mapSource.markPrice,
      snapshotId: mapSource.snapshot.snapshotId,
    });
    // Sample data only: the snapshot before comes from the same seeded mock.
    // The live map compares with the snapshot this page saw before.
    const previousMap = settings.changes
      ? getMockPerpLiquidationMap({
          coin: mapSource.coin,
          markPrice: mapSource.markPrice,
          snapshotId: getMockPerpLiquidationMapSnapshot(
            mapSource.snapshot.asOf - 1,
          ).snapshotId,
        })
      : undefined;
    return getPerpLiquidationMapBucketGroups(map, previousMap);
  }, [isCurrentSource, mapSource, settings.changes]);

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
  let whatIfPrice: number | undefined;
  if (isWhatIfShown && isCurrentSource && mapSource) {
    whatIfPrice =
      whatIf?.coin === coin
        ? whatIf.price
        : mapSource.markPrice * WHAT_IF_START_RATIO;
  }
  const whatIfLineId = `perp-liquidation-map-what-if-${coin}`;
  const whatIfReferencePrice =
    whatIfReference?.coin === coin
      ? whatIfReference.price
      : mapSource?.markPrice;
  const whatIfLabel = useMemo(() => {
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
      ? formatPerpLiquidationMapWhatIfLabel(intl, whatIfPrice, summary)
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
      if (groups.length === 0) return EMPTY_COMPONENTS;
      const map: ITradingViewNativeLiquidationMapComponent = {
        id: `perp-liquidation-map-${coin}`,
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
              // A rail on the left is drawn over the start of the plot.
              inset:
                settings.layout === 'rail' && settings.side === 'left'
                  ? TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH
                  : undefined,
              offset: WHAT_IF_LABEL_OFFSET,
              variant: 'order' as const,
            },
            style: 'dashed' as const,
            title: whatIfLabel ?? '',
          },
        },
      ];
    }, [
      backgroundColor,
      coin,
      groupIndex,
      groups,
      guideColor,
      longColor,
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
      whatIfLabel,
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
    onPriceUpdate: isOffered ? handlePriceUpdate : undefined,
    /** The id of the what-if line while it shows, for routing its drag. */
    whatIfLineId: whatIfPrice === undefined ? undefined : whatIfLineId,
    onWhatIfLineAction: handleWhatIfLineAction,
  };
}
