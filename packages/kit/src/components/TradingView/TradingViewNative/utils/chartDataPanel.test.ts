import {
  appendTradingViewNativeDataPanelCommands,
  getTradingViewNativeDataPanelLayout,
} from './chartDataPanel';

import type { ITradingViewNativeDataPanelRow } from './chartLegend';
import type { ITradingViewNativeChartSceneCommand } from './chartScene';

const ROWS: ITradingViewNativeDataPanelRow[] = [
  { key: 'time', label: 'Time', value: '12-03 08:00' },
  { key: 'open', label: 'Open', value: '58934.83' },
  {
    key: 'change',
    label: 'Change',
    value: '-5894.23',
    valueColorRole: 'trend',
  },
];
const measureTextWidth = (text: string) => text.length * 6;
const PLOT = { plotLeft: 0, plotRight: 320 };

describe('TradingViewNative crosshair data panel layout', () => {
  it('sits in the left corner while the crosshair is in the right half', () => {
    const layout = getTradingViewNativeDataPanelLayout({
      ...PLOT,
      crosshairX: 240,
      maxBottom: 300,
      measureTextWidth,
      rows: ROWS,
      top: 20,
    });

    // "Time" + gap + "12-03 08:00" is the widest row: 24 + 12 + 66 + padding.
    expect(layout?.rect).toEqual({ height: 56, width: 114, x: 8, y: 20 });
    expect(layout?.rows.map((row) => row.labelX)).toEqual([14, 14, 14]);
    // Values end at the same right edge.
    expect(
      layout?.rows.map((row) => row.valueX + measureTextWidth(row.value)),
    ).toEqual([116, 116, 116]);
    expect(layout?.rows.map((row) => row.textBaselineY)).toEqual([
      35.5, 51.5, 67.5,
    ]);
  });

  it('moves to the right corner while the crosshair is in the left half', () => {
    const layout = getTradingViewNativeDataPanelLayout({
      ...PLOT,
      crosshairX: 159,
      maxBottom: 300,
      measureTextWidth,
      rows: ROWS,
      top: 20,
    });

    expect(layout?.rect).toEqual({ height: 56, width: 114, x: 198, y: 20 });
    expect(
      getTradingViewNativeDataPanelLayout({
        ...PLOT,
        crosshairX: 160,
        maxBottom: 300,
        measureTextWidth,
        rows: ROWS,
        top: 20,
      })?.rect.x,
    ).toBe(8);
  });

  it('keeps its width while the digits under the crosshair change', () => {
    // A font whose "1" is narrower than its other digits.
    const measureProportionalWidth = (text: string) =>
      Array.from(text).reduce(
        (width, character) => width + (character === '1' ? 3 : 6),
        0,
      );
    const widthFor = (value: string) =>
      getTradingViewNativeDataPanelLayout({
        ...PLOT,
        crosshairX: 240,
        maxBottom: 300,
        measureTextWidth: measureProportionalWidth,
        rows: [{ key: 'time', label: 'Time', value }],
        top: 0,
      })?.rect.width;

    expect(widthFor('11-11 11:11')).toBe(widthFor('08-28 08:28'));
    expect(widthFor('11-11 11:11')).toBe(114);
  });

  it('never gets narrower than its minimum width', () => {
    expect(
      getTradingViewNativeDataPanelLayout({
        ...PLOT,
        crosshairX: 240,
        maxBottom: 300,
        measureTextWidth,
        rows: [{ key: 'low', label: 'Low', value: '98' }],
        top: 0,
      })?.rect.width,
    ).toBe(96);
  });

  it('moves up to stay above the time axis', () => {
    expect(
      getTradingViewNativeDataPanelLayout({
        ...PLOT,
        crosshairX: 240,
        maxBottom: 60,
        measureTextWidth,
        rows: ROWS,
        top: 20,
      })?.rect.y,
    ).toBe(4);
  });

  it('is left out of a plot it does not fit', () => {
    const options = {
      crosshairX: 240,
      measureTextWidth,
      rows: ROWS,
      top: 20,
    };

    expect(
      getTradingViewNativeDataPanelLayout({
        ...options,
        ...PLOT,
        maxBottom: 55,
      }),
    ).toBeNull();
    expect(
      getTradingViewNativeDataPanelLayout({
        ...options,
        maxBottom: 300,
        plotLeft: 0,
        plotRight: 129,
      }),
    ).toBeNull();
    expect(
      getTradingViewNativeDataPanelLayout({
        ...options,
        ...PLOT,
        maxBottom: 300,
        rows: [],
      }),
    ).toBeNull();
  });

  it('draws the card under its rows and colors the change by trend', () => {
    const layout = getTradingViewNativeDataPanelLayout({
      ...PLOT,
      crosshairX: 240,
      maxBottom: 300,
      measureTextWidth,
      rows: ROWS,
      top: 20,
    });
    const commands: ITradingViewNativeChartSceneCommand[] = [];
    appendTradingViewNativeDataPanelCommands({
      commands,
      layout: layout!,
      trendValuePaint: 'down',
    });

    expect(commands.slice(0, 3)).toEqual([
      {
        height: 56,
        kind: 'roundRect',
        paint: 'dataPanelBackground',
        radius: 4,
        width: 114,
        x: 8,
        y: 20,
      },
      {
        height: 56,
        kind: 'roundRect',
        paint: 'dataPanelTint',
        radius: 4,
        width: 114,
        x: 8,
        y: 20,
      },
      {
        height: 55,
        kind: 'roundRect',
        paint: 'dataPanelBorder',
        radius: 4,
        width: 113,
        x: 8.5,
        y: 20.5,
      },
    ]);
    expect(
      commands
        .slice(3)
        .map((command) =>
          command.kind === 'text'
            ? `${command.text}:${command.paint}:${command.font}`
            : command.kind,
        ),
    ).toEqual([
      'Time:axisText:legend',
      '12-03 08:00:dataPanelText:legend',
      'Open:axisText:legend',
      '58934.83:dataPanelText:legend',
      'Change:axisText:legend',
      '-5894.23:down:legend',
    ]);
  });
});
