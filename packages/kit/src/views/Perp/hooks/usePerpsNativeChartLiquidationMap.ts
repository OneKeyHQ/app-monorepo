import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import { useTheme } from '@onekeyhq/components';
import { useTradingViewSettingsThemeColors } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import type {
  ITradingViewNativeChartComponentNode,
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeLiquidationMapHover,
  ITradingViewNativePriceUpdateData,
  ITradingViewNativeReferenceLineAction,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import {
  formatPerpLiquidationMapWhatIfLabel,
  getMockPerpLiquidationMap,
  getMockPerpLiquidationMapSnapshot,
  getPerpLiquidationMapBucketGroups,
  getPerpLiquidationMapSettings,
  getPerpLiquidationMapSnapshotMinutes,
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
import type { IntlShape } from 'react-intl';

const EMPTY_COMPONENTS: ITradingViewNativeChartComponentNode[] = [];
const EMPTY_GROUPS: IPerpLiquidationMapBucketGroup[] = [];
const SNAPSHOT_REFRESH_MS = 15_000;
// The what-if line starts 1% above the price, as the provider's does.
const WHAT_IF_START_RATIO = 1.01;
// The what-if label measures from a price kept within this share of the
// latest one, so price ticks do not render the chart's owner each time.
const WHAT_IF_REFERENCE_TOLERANCE = 0.0005;
const WHAT_IF_LABEL_OFFSET = 10;

function getSnapshotLabel(
  intl: IntlShape,
  snapshot: IHydromancerLiquidationMapSnapshot,
  now: number,
) {
  const { interval, untilNext } = getPerpLiquidationMapSnapshotMinutes(
    snapshot,
    now,
  );
  return intl.formatMessage(
    { id: ETranslations.perp_liquidation_map_snapshot__desc },
    { interval, minutes: untilNext },
  );
}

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

/**
 * The map's colors for liquidated longs and shorts. Liquidated longs are
 * forced sells and liquidated shorts forced buys; the color-blind palette
 * trades red and green for orange and blue.
 */
export function usePerpLiquidationMapSideColors(
  palette: Required<IPerpsLiquidationMapSettings>['palette'],
) {
  const themeColors = useTradingViewSettingsThemeColors();
  const isColorBlind = palette === 'colorBlind';
  return {
    longColor:
      themeColors[
        isColorBlind
          ? TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary
          : TRADING_VIEW_NATIVE_THEME_COLORS.negative
      ],
    shortColor:
      themeColors[
        isColorBlind
          ? TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary
          : TRADING_VIEW_NATIVE_THEME_COLORS.positive
      ],
  };
}

/**
 * The liquidation map of a perp market for the desktop-layout chart: the chart
 * components that draw it and its what-if line, and what
 * `PerpLiquidationMapCard` needs to describe the range under the pointer.
 * Its section of the chart settings (`PerpLiquidationMapSettings`) switches
 * and sets it up; only dev mode offers it. It draws sample data, or, on web
 * once the user has entered a publishable key there, the provider's live map.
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
  const themeColors = useTradingViewSettingsThemeColors();
  const theme = useTheme();
  const guideColor = theme.text.val;
  const activeInstrument = useActivePerpsChartInstrument();
  const { coin, mode } = target ?? activeInstrument;
  const isOffered = devSettings.enabled && mode === 'perp' && !!coin;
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
  useEffect(() => {
    mapSourceRef.current = mapSource;
  }, [mapSource]);
  const [snapshotLabel, setSnapshotLabel] = useState<string>();
  // The lowest and highest price since the snapshot: ranges the price went
  // through are faded, their positions already liquidated.
  const [tradedPriceRange, setTradedPriceRange] = useState<{
    coin: string;
    snapshotId: string;
    low: number;
    high: number;
  }>();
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

  const refreshSnapshot = useCallback(() => {
    const now = Date.now();
    const snapshot = getMockPerpLiquidationMapSnapshot(now);
    // Counts down to the next snapshot, minute by minute.
    setSnapshotLabel(getSnapshotLabel(intl, snapshot, now));
    const latestPrice = latestPriceRef.current;
    if (latestPrice?.coin !== coin) return;
    // A snapshot stays anchored on the price at the time it was taken.
    setMockSource((current) =>
      current?.coin === coin &&
      current.snapshot.snapshotId === snapshot.snapshotId
        ? current
        : { coin, markPrice: latestPrice.price, snapshot },
    );
  }, [coin, intl]);
  useEffect(() => {
    if (!isEnabled || isLive) return undefined;
    refreshSnapshot();
    const timer = setInterval(refreshSnapshot, SNAPSHOT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isEnabled, isLive, refreshSnapshot]);
  // Never the label of one coin's snapshot on the chart of another.
  const liveSnapshot =
    liveSource?.coin === coin ? liveSource.snapshot : undefined;
  useEffect(() => {
    if (!isEnabled || !isLive) return undefined;
    if (!liveSnapshot) {
      setSnapshotLabel(undefined);
      return undefined;
    }
    // Counts down to the next snapshot, minute by minute.
    const updateLabel = () =>
      setSnapshotLabel(getSnapshotLabel(intl, liveSnapshot, Date.now()));
    updateLabel();
    const timer = setInterval(updateLabel, SNAPSHOT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [intl, isEnabled, isLive, liveSnapshot]);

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
    ({ price }: ITradingViewNativePriceUpdateData) => {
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
        // Updates only when the price reaches a new low or high, so most
        // ticks leave the state as it is.
        setTradedPriceRange((current) => {
          const base =
            current?.coin === coin &&
            current.snapshotId === source.snapshot.snapshotId
              ? current
              : {
                  coin,
                  // A snapshot starts from its mark and from where the price
                  // was when it arrived.
                  high: Math.max(source.markPrice, priceBefore),
                  low: Math.min(source.markPrice, priceBefore),
                  snapshotId: source.snapshot.snapshotId,
                };
          if (price >= base.low && price <= base.high) return base;
          return {
            ...base,
            high: Math.max(base.high, price),
            low: Math.min(base.low, price),
          };
        });
      }
      if (isWhatIfShown) {
        setWhatIfReference((current) =>
          current?.coin === coin &&
          Math.abs(price - current.price) / current.price <=
            WHAT_IF_REFERENCE_TOLERANCE
            ? current
            : { coin, price },
        );
      }
    },
    [coin, isEnabled, isLive, isWhatIfShown, refreshSnapshot],
  );

  // The chart hands the hovered range straight to the card, so a pointer move
  // does not render the chart's owner.
  const cardRef = useRef<IPerpLiquidationMapCardHandle>(null);
  const handleHover = useCallback(
    (hover: ITradingViewNativeLiquidationMapHover | null) =>
      cardRef.current?.setHover(hover),
    [],
  );

  const { longColor, shortColor } = usePerpLiquidationMapSideColors(
    settings.palette,
  );
  const whatIfColor =
    themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary];
  const backgroundColor =
    themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.background];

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
            ? { style: settings.cumulativeStyle, ...totalLabels }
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

  const card = useMemo(
    () => ({
      ref: cardRef,
      groups,
      isEnabled: settings.tooltip,
      longColor,
      shortColor,
      snapshotLabel,
      tradedPriceRange: tradedPrices,
    }),
    [
      groups,
      longColor,
      settings.tooltip,
      shortColor,
      snapshotLabel,
      tradedPrices,
    ],
  );

  return {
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
