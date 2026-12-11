import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { buildTradingViewNativeChartScene } from '../utils/chartScene';
import { getTradingViewNativeCandleX } from '../utils/chartViewport';

import {
  followTradingViewNativeHoveredCompareLegend,
  getTradingViewNativeCompareLegendRegionAtPoint,
} from './compareLegendHover';

import type { ITradingViewNativeCompareLegendHitRegion } from '../utils/compareScene';

const ETH: ITradingViewNativeCompareLegendHitRegion = {
  key: 'eth',
  rect: { height: 15, width: 60, x: 4, y: 15 },
};
const SOL: ITradingViewNativeCompareLegendHitRegion = {
  key: 'sol',
  rect: { height: 15, width: 60, x: 4, y: 30 },
};

describe('the hovered compare legend row on web', () => {
  it('finds the row under a point in the main legend or a compare pane', () => {
    const subIndicatorRegions = [
      {
        compareKey: 'btc',
        indicator: 'COMPARE' as const,
        instanceId: 'compare:btc',
        rect: { height: 15, width: 60, x: 4, y: 200 },
      },
    ];
    const at = (x: number, y: number) =>
      getTradingViewNativeCompareLegendRegionAtPoint({
        compareRegions: [ETH, SOL],
        subIndicatorRegions,
        x,
        y,
      });

    expect(at(10, 20)).toBe(ETH);
    expect(at(10, 40)).toBe(SOL);
    expect(at(10, 205)).toEqual({
      key: 'btc',
      rect: subIndicatorRegions[0].rect,
    });
    expect(at(10, 100)).toBeNull();
  });

  it('follows the row under the pointer after a redraw, and closes where none is', () => {
    expect(followTradingViewNativeHoveredCompareLegend(ETH, { ...ETH })).toBe(
      ETH,
    );
    expect(followTradingViewNativeHoveredCompareLegend(ETH, SOL)).toBe(SOL);
    const moved = { ...ETH, rect: { ...ETH.rect, y: 0 } };
    expect(followTradingViewNativeHoveredCompareLegend(ETH, moved)).toBe(moved);
    expect(followTradingViewNativeHoveredCompareLegend(ETH, null)).toBeNull();
    // A redraw opens no card.
    expect(followTradingViewNativeHoveredCompareLegend(null, ETH)).toBeNull();
  });

  it('moves the card to the symbol drawn under the pointer when the crosshair takes the price row away', () => {
    const points: IMarketTokenKLineDataPoint[] = [
      { c: 101, h: 103, l: 98, o: 100, t: 1_700_000_000, v: 10 },
      { c: 99, h: 102, l: 97, o: 101, t: 1_700_003_600, v: 20 },
      { c: 104, h: 105, l: 98, o: 99, t: 1_700_007_200, v: 15 },
    ];
    const compareSeries = ['ETH', 'SOL'].map((label, index) => ({
      color: index ? '#9945FF' : '#3179F5',
      key: label.toLowerCase(),
      label,
      mode: 'percent' as const,
      title: label,
      values: [10 + index, 11 + index, 12 + index],
    }));
    const buildScene = (crosshairX?: number) =>
      buildTradingViewNativeChartScene({
        candleIntervalSeconds: 3600,
        candleLabels: {
          close: 'C',
          dataPanel: {
            amplitude: 'Amplitude',
            change: 'Change',
            changePercent: 'Change %',
            close: 'Close',
            high: 'High',
            low: 'Low',
            open: 'Open',
            price: 'Price',
            time: 'Time',
            volume: 'Volume',
          },
          high: 'H',
          low: 'L',
          open: 'O',
        },
        chartType: 'candlestick',
        compareSeries,
        crosshair:
          crosshairX === undefined
            ? { visible: false, x: 0, y: 0 }
            : { visible: true, x: crosshairX, y: 80 },
        hasVolume: false,
        height: 320,
        measureTextWidth: (text) => text.length * 6,
        points,
        viewport: { offset: 0, zoomScale: 1 },
        watermarkOpacity: 0,
        width: 360,
      });
    const idle = buildScene();
    const [firstRow] = idle.compareLegendHitRegions ?? [];
    // The lower half of the first compared symbol's row, before the pointer
    // brings the crosshair.
    const pointer = {
      x: firstRow.rect.x + 4,
      y: firstRow.rect.y + firstRow.rect.height * 0.75,
    };
    const hoveredBefore = getTradingViewNativeCompareLegendRegionAtPoint({
      compareRegions: idle.compareLegendHitRegions ?? [],
      subIndicatorRegions: [],
      ...pointer,
    });
    const held = buildScene(
      getTradingViewNativeCandleX({
        index: 1,
        offset: idle.viewport.offset,
        pointCount: points.length,
        priceAxisX: idle.layout!.priceAxisX,
        zoomScale: idle.viewport.zoomScale,
      }),
    );
    const regionAtPointer = getTradingViewNativeCompareLegendRegionAtPoint({
      compareRegions: held.compareLegendHitRegions ?? [],
      subIndicatorRegions: [],
      ...pointer,
    });

    expect(hoveredBefore?.key).toBe('eth');
    // The rows moved up with the price row gone: SOL is drawn there now.
    expect(regionAtPointer?.key).toBe('sol');
    expect(
      followTradingViewNativeHoveredCompareLegend(
        hoveredBefore,
        regionAtPointer,
      ),
    ).toEqual(regionAtPointer);
  });
});
