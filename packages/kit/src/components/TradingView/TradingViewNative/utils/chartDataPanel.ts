import {
  TRADING_VIEW_NATIVE_DATA_PANEL_FONT_SIZE as FONT_SIZE,
  TRADING_VIEW_NATIVE_DATA_PANEL_HORIZONTAL_PADDING as HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_DATA_PANEL_LABEL_VALUE_GAP as LABEL_VALUE_GAP,
  TRADING_VIEW_NATIVE_DATA_PANEL_MARGIN as MARGIN,
  TRADING_VIEW_NATIVE_DATA_PANEL_MIN_WIDTH as MIN_WIDTH,
  TRADING_VIEW_NATIVE_DATA_PANEL_RADIUS as RADIUS,
  TRADING_VIEW_NATIVE_DATA_PANEL_ROW_HEIGHT as ROW_HEIGHT,
  TRADING_VIEW_NATIVE_DATA_PANEL_VERTICAL_PADDING as VERTICAL_PADDING,
} from '../chartConstants';

import type { ITradingViewNativeDataPanelRow } from './chartLegend';
import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartScenePaint,
  ITradingViewNativeChartSceneRect,
} from './chartScene';

export interface ITradingViewNativeDataPanelRowLayout extends ITradingViewNativeDataPanelRow {
  labelX: number;
  textBaselineY: number;
  valueX: number;
}

export interface ITradingViewNativeDataPanelLayout {
  rect: ITradingViewNativeChartSceneRect;
  rows: ITradingViewNativeDataPanelRowLayout[];
}

/**
 * Places the panel in the top corner of the plot away from the crosshair: at
 * the left while the crosshair is in the right half, at the right otherwise,
 * so the candle it describes stays in view. `measureTextWidth` measures with
 * the panel's own font (`dataPanel`).
 */
export function getTradingViewNativeDataPanelLayout({
  crosshairX,
  maxBottom,
  measureTextWidth,
  plotLeft,
  plotRight,
  rows,
  top,
}: {
  crosshairX: number;
  maxBottom: number;
  measureTextWidth: (text: string) => number;
  plotLeft: number;
  plotRight: number;
  rows: readonly ITradingViewNativeDataPanelRow[];
  top: number;
}): ITradingViewNativeDataPanelLayout | null {
  'worklet';

  if (!rows.length) {
    return null;
  }

  const valueWidths: number[] = [];
  let contentWidth = 0;
  for (const row of rows) {
    const valueWidth = measureTextWidth(row.value);
    valueWidths.push(valueWidth);
    contentWidth = Math.max(
      contentWidth,
      measureTextWidth(row.label) +
        LABEL_VALUE_GAP +
        // Reserve every digit at the widest one's width, so the panel keeps
        // its width while the crosshair moves over candles.
        Math.max(valueWidth, measureTextWidth(row.value.replace(/\d/g, '8'))),
    );
  }
  const width = Math.max(
    MIN_WIDTH,
    Math.ceil(contentWidth) + HORIZONTAL_PADDING * 2,
  );
  const height = rows.length * ROW_HEIGHT + VERTICAL_PADDING * 2;
  const y = Math.min(top, maxBottom - height);
  // A plot too small for the panel, e.g. a compact preview, shows none.
  if (y < 0 || width > plotRight - plotLeft - MARGIN * 2) {
    return null;
  }

  const x =
    crosshairX < (plotLeft + plotRight) / 2
      ? plotRight - MARGIN - width
      : plotLeft + MARGIN;
  return {
    rect: { height, width, x, y },
    rows: rows.map((row, index) => ({
      ...row,
      labelX: x + HORIZONTAL_PADDING,
      textBaselineY:
        y +
        VERTICAL_PADDING +
        index * ROW_HEIGHT +
        (ROW_HEIGHT + FONT_SIZE) / 2 -
        2,
      valueX: x + width - HORIZONTAL_PADDING - valueWidths[index],
    })),
  };
}

export function appendTradingViewNativeDataPanelCommands({
  commands,
  layout,
  trendValuePaint,
}: {
  commands: ITradingViewNativeChartSceneCommand[];
  layout: ITradingViewNativeDataPanelLayout;
  trendValuePaint: ITradingViewNativeChartScenePaint;
}) {
  'worklet';

  const { rect } = layout;
  commands.push(
    {
      ...rect,
      kind: 'roundRect',
      paint: 'dataPanelBackground',
      radius: RADIUS,
    },
    { ...rect, kind: 'roundRect', paint: 'dataPanelTint', radius: RADIUS },
    {
      // The 1px stroke stays inside the panel.
      height: rect.height - 1,
      kind: 'roundRect',
      paint: 'dataPanelBorder',
      radius: RADIUS,
      width: rect.width - 1,
      x: rect.x + 0.5,
      y: rect.y + 0.5,
    },
  );
  // Labels and values share one color; only the change rows take the trend's.
  for (const row of layout.rows) {
    commands.push(
      {
        font: 'dataPanel',
        kind: 'text',
        paint: 'dataPanelText',
        text: row.label,
        x: row.labelX,
        y: row.textBaselineY,
      },
      {
        font: 'dataPanel',
        kind: 'text',
        paint:
          row.valueColorRole === 'trend' ? trendValuePaint : 'dataPanelText',
        text: row.value,
        x: row.valueX,
        y: row.textBaselineY,
      },
    );
  }
}
