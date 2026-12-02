import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTradingViewSettingsThemeColors } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import type {
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeLiquidationMapHover,
  ITradingViewNativePriceUpdateData,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import {
  getMockPerpLiquidationMap,
  getMockPerpLiquidationMapSnapshot,
  getPerpLiquidationMapBucketGroups,
  getPerpLiquidationMapSnapshotMinutes,
} from '../utils/perpLiquidationMap';

import { useActivePerpsChartInstrument } from './usePerpsChartInstrument';

import type { IPerpsChartInstrument } from './usePerpsChartInstrument';
import type { IPerpLiquidationMapCardHandle } from '../components/PerpLiquidationMapCard';
import type {
  IHydromancerLiquidationMapSnapshot,
  IPerpLiquidationMapBucketGroup,
} from '../utils/perpLiquidationMap';

const EMPTY_COMPONENTS: ITradingViewNativeLiquidationMapComponent[] = [];
const EMPTY_GROUPS: IPerpLiquidationMapBucketGroup[] = [];
const SNAPSHOT_REFRESH_MS = 15_000;

// Placeholder copy in English, as the rest of the card.
function getSnapshotLabel(
  snapshot: IHydromancerLiquidationMapSnapshot,
  now: number,
) {
  const { interval, untilNext } = getPerpLiquidationMapSnapshotMinutes(
    snapshot,
    now,
  );
  return `Snapshot every ${interval} min · next ~${untilNext} min`;
}

/**
 * The liquidation map of a perp market for the desktop-layout chart: the chart
 * component that draws it, and what `PerpLiquidationMapCard` needs to describe
 * the range under the pointer. `PerpLiquidationMapToggle` switches it; only dev
 * mode offers it, and it is drawn from mock data until the backend serves the
 * real map.
 *
 * Defaults to the active trade instrument; a split-view panel passes its own.
 */
export function usePerpsNativeChartLiquidationMap(
  target?: IPerpsChartInstrument,
) {
  const [devSettings] = useDevSettingsPersistAtom();
  const [{ showLiquidationMap = false }] = usePerpsCustomSettingsAtom();
  const themeColors = useTradingViewSettingsThemeColors();
  const activeInstrument = useActivePerpsChartInstrument();
  const { coin, mode } = target ?? activeInstrument;
  const isOffered = devSettings.enabled && mode === 'perp' && !!coin;
  const isEnabled = isOffered && showLiquidationMap;

  const [mapSource, setMapSource] = useState<{
    coin: string;
    markPrice: number;
    snapshotId: string;
  }>();
  const [snapshotLabel, setSnapshotLabel] = useState<string>();
  // The chart reports its price only as it changes, so the latest one is kept
  // while the map is off: switched on, the map is there at once.
  const latestPriceRef = useRef<{ coin: string; price: number } | undefined>(
    undefined,
  );
  const refreshSnapshot = useCallback(() => {
    const now = Date.now();
    const snapshot = getMockPerpLiquidationMapSnapshot(now);
    // Counts down to the next snapshot, minute by minute.
    setSnapshotLabel(getSnapshotLabel(snapshot, now));
    const latestPrice = latestPriceRef.current;
    if (latestPrice?.coin !== coin) return;
    // A snapshot stays anchored on the price at the time it was taken.
    setMapSource((current) =>
      current?.coin === coin && current.snapshotId === snapshot.snapshotId
        ? current
        : {
            coin,
            markPrice: latestPrice.price,
            snapshotId: snapshot.snapshotId,
          },
    );
  }, [coin]);
  useEffect(() => {
    if (!isEnabled) return undefined;
    refreshSnapshot();
    const timer = setInterval(refreshSnapshot, SNAPSHOT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isEnabled, refreshSnapshot]);
  const handlePriceUpdate = useCallback(
    ({ price }: ITradingViewNativePriceUpdateData) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const isFirstPrice = latestPriceRef.current?.coin !== coin;
      latestPriceRef.current = { coin, price };
      if (isFirstPrice && isEnabled) refreshSnapshot();
    },
    [coin, isEnabled, refreshSnapshot],
  );

  // The chart hands the hovered range straight to the card, so a pointer move
  // does not render the chart's owner.
  const cardRef = useRef<IPerpLiquidationMapCardHandle>(null);
  const handleHover = useCallback(
    (hover: ITradingViewNativeLiquidationMapHover | null) =>
      cardRef.current?.setHover(hover),
    [],
  );

  const longColor = themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.negative];
  const shortColor = themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.positive];
  const groups = useMemo(
    () =>
      isEnabled && mapSource?.coin === coin
        ? getPerpLiquidationMapBucketGroups(
            getMockPerpLiquidationMap(mapSource),
          )
        : EMPTY_GROUPS,
    [coin, isEnabled, mapSource],
  );
  const hoveredRowColor = themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.band];
  const chartComponents = useMemo(() => {
    if (groups.length === 0) return EMPTY_COMPONENTS;
    const component: ITradingViewNativeLiquidationMapComponent = {
      id: `perp-liquidation-map-${coin}`,
      type: 'liquidationMap',
      // Liquidated longs are forced sells and liquidated shorts forced buys.
      props: { groups, hoveredRowColor, longColor, shortColor },
    };
    return [component];
  }, [coin, groups, hoveredRowColor, longColor, shortColor]);
  const card = useMemo(
    () => ({ ref: cardRef, groups, longColor, shortColor, snapshotLabel }),
    [groups, longColor, shortColor, snapshotLabel],
  );

  return {
    /** Props of `PerpLiquidationMapCard`, to render beside the chart. */
    card,
    chartComponents,
    onLiquidationMapHover: handleHover,
    onPriceUpdate: isOffered ? handlePriceUpdate : undefined,
  };
}
