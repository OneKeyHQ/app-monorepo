import {
  formatTradingViewNativePriceChange,
  formatTradingViewNativeVolume,
  getTradingViewNativeChartLegend,
  getTradingViewNativeChartLegendRowLayout,
  getTradingViewNativeChartLegendRowLayouts,
  getTradingViewNativeDataPanelRows,
  getTradingViewNativeVolumeAxisLabel,
} from './chartLegend';

const CANDLE_LABELS = {
  close: '收',
  high: '高',
  low: '低',
  open: '开',
};

describe('TradingViewNative chart legend', () => {
  it.each([6, 4])(
    'does not pad candle values to the maximum precision of %s',
    (priceDecimalPlaces) => {
      const legend = getTradingViewNativeChartLegend(
        { o: 101.73, h: 101.74, l: 101.72, c: 101.73, t: 1, v: 10 },
        CANDLE_LABELS,
        'candlestick',
        undefined,
        priceDecimalPlaces,
      );
      expect(legend.priceItems.slice(0, 4).map((item) => item.value)).toEqual([
        '101.73',
        '101.74',
        '101.72',
        '101.73',
      ]);
    },
  );

  it('builds colored price and volume values from an up candle', () => {
    expect(
      getTradingViewNativeChartLegend(
        {
          c: 123.456_789,
          h: 125,
          l: 119.5,
          o: 120,
          t: 1,
          v: 1_250_000,
        },
        CANDLE_LABELS,
      ),
    ).toEqual({
      isUp: true,
      priceItems: [
        { label: '开', value: '120' },
        { label: '高', value: '125' },
        { label: '低', value: '119.5' },
        { label: '收', value: '123.46' },
        {
          label: '',
          value: '+3.45679 (+2.88%)',
          valueColorRole: 'trend',
        },
      ],
      volumeItem: { label: 'Volume', value: '1.25M' },
    });
  });

  it('uses the down direction when the candle closes below its open', () => {
    expect(
      getTradingViewNativeChartLegend(
        {
          c: 9,
          h: 11,
          l: 8,
          o: 10,
          t: 1,
          v: 500,
        },
        CANDLE_LABELS,
      ).isUp,
    ).toBe(false);
  });

  it('shows close price and price change for a line series', () => {
    const buildLegend = (chartType: 'area' | 'line') =>
      getTradingViewNativeChartLegend(
        {
          c: 9,
          h: 20,
          l: 1,
          o: 10,
          t: 1,
          v: 500,
        },
        CANDLE_LABELS,
        chartType,
      );
    const expectedLegend = {
      isUp: false,
      priceItems: [
        { label: 'Price', value: '9' },
        { label: '', value: '-1 (-10%)', valueColorRole: 'trend' },
      ],
      volumeItem: { label: 'Volume', value: '500' },
    };

    expect(buildLegend('line')).toEqual(expectedLegend);
    expect(buildLegend('area')).toEqual(expectedLegend);
  });

  it('uses the previous close for the TradingView bar-change value and color', () => {
    const legend = getTradingViewNativeChartLegend(
      {
        c: 101,
        h: 103,
        l: 99,
        o: 102,
        t: 1,
        v: 10,
      },
      CANDLE_LABELS,
      'candlestick',
      100,
    );

    expect(legend.isUp).toBe(true);
    expect(legend.priceItems.at(-1)).toEqual({
      label: '',
      value: '+1 (+1%)',
      valueColorRole: 'trend',
    });
  });

  it.each([
    [11.123, 4, '11.123'],
    [110, 4, '110'],
    [0, 4, '0'],
    [0.000_000_123_4, 12, '0.0000001234'],
    [11.123_456, 4, '11.1235'],
    [Number.NaN, 4, '--'],
  ])(
    'trims legend padding while preserving price precision: %s',
    (price, decimals, expected) => {
      const legend = getTradingViewNativeChartLegend(
        { c: price, h: price, l: price, o: price, t: 1, v: 0 },
        CANDLE_LABELS,
        'candlestick',
        undefined,
        decimals,
      );
      expect(legend.priceItems.slice(0, 4).map(({ value }) => value)).toEqual([
        expected,
        expected,
        expected,
        expected,
      ]);
    },
  );

  it('formats signed candle price and percentage changes', () => {
    expect(
      formatTradingViewNativePriceChange({
        close: 22_866,
        open: 22_200,
      }),
    ).toBe('+666 (+3%)');
    expect(
      formatTradingViewNativePriceChange({
        close: 95,
        open: 100,
      }),
    ).toBe('-5 (-5%)');
    expect(
      formatTradingViewNativePriceChange({
        close: 100,
        open: 100,
      }),
    ).toBe('0 (0%)');
    expect(
      formatTradingViewNativePriceChange({
        close: 101,
        open: 102,
        previousClose: 100,
      }),
    ).toBe('+1 (+1%)');
    expect(
      formatTradingViewNativePriceChange({
        close: 0.000_012_39,
        open: 0.000_012_34,
      }),
    ).toBe('+0.00000005 (+0.41%)');
    expect(
      formatTradingViewNativePriceChange({
        close: 100 + 1e-7,
        open: 100,
      }),
    ).toBe('+0.0000001 (0%)');
  });

  it('rejects a price change with an invalid open', () => {
    expect(
      formatTradingViewNativePriceChange({
        close: 100,
        open: 0,
      }),
    ).toBe('--');
  });

  it('formats volume compactly and rejects invalid values', () => {
    expect(formatTradingViewNativeVolume(1500)).toBe('1.5K');
    expect(formatTradingViewNativeVolume(2_500_000_000)).toBe('2.5B');
    expect(formatTradingViewNativeVolume(0)).toBe('0');
    expect(formatTradingViewNativeVolume(Number.NaN)).toBe('--');
    expect(formatTradingViewNativeVolume(-1)).toBe('--');
  });

  it('reserves a stable volume-axis label across compact units', () => {
    expect(
      getTradingViewNativeVolumeAxisLabel([
        { c: 1, h: 1, l: 1, o: 1, t: 1, v: 1500 },
      ]),
    ).toBe('888.888');
    expect(
      getTradingViewNativeVolumeAxisLabel([
        { c: 1, h: 1, l: 1, o: 1, t: 1, v: 0 },
      ]),
    ).toBe('');
  });

  it('lays out a renderer-independent legend row', () => {
    expect(
      getTradingViewNativeChartLegendRowLayout({
        items: [
          { label: 'O', value: '1' },
          { label: 'H', value: '2' },
        ],
        maxX: 100,
        measureTextWidth: (text) => text.length * 5,
        top: 2,
      }),
    ).toEqual({
      backgroundRect: {
        height: 15,
        width: 42,
        x: 4,
        y: 0,
      },
      clipRect: {
        height: 15,
        width: 96,
        x: 4,
        y: 0,
      },
      segments: [
        { label: 'O', labelX: 8, value: '1', valueX: 16 },
        { label: 'H', labelX: 29, value: '2', valueX: 37 },
      ],
      textBaselineY: 13,
    });
  });

  it('wraps overflowing legend items into bounded rows', () => {
    const rows = getTradingViewNativeChartLegendRowLayouts({
      items: [
        { label: 'O', value: '123456' },
        { label: 'H', value: '234567' },
        { label: 'L', value: '123456' },
        { label: 'C', value: '234567' },
        { label: '', value: '+111111 (+12.34%)' },
      ],
      maxX: 150,
      measureTextWidth: (text) => text.length * 6,
      top: 2,
    });

    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const right = row.clipRect.x + row.clipRect.width;
      for (const segment of row.segments) {
        expect(segment.valueX + segment.value.length * 6).toBeLessThanOrEqual(
          right,
        );
      }
    }
    expect(rows.at(-1)?.segments).toEqual([
      { label: '', value: '+111111 (+12.34%)', labelX: 8, valueX: 11 },
    ]);
  });

  it('scales the picker badge geometry around the same vertical center', () => {
    const rows = getTradingViewNativeChartLegendRowLayouts({
      items: [
        { label: 'Perp', badge: 'market', value: '' },
        { label: 'xyz', badge: 'dex', value: '' },
      ],
      measureTextWidth: (text) => text.length * 5.5,
      maxX: 64,
      top: 2,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].segments.map((segment) => segment.badgeRect)).toEqual([
      { x: 8, y: 0.5, width: 24.5, height: 14 },
      { x: 37.75, y: 0.5, width: 23.625, height: 14 },
    ]);
  });

  it('moves overflowing legend items to a visible second row', () => {
    const layout = getTradingViewNativeChartLegendRowLayout({
      items: [
        { label: 'O', value: '123456' },
        { label: 'H', value: '123457' },
        { label: 'L', value: '123455' },
        { label: 'C', value: '123456' },
        { label: '', value: '+0.00000005 (+0.41%)' },
      ],
      maxX: 210,
      measureTextWidth: (text) => text.length * 5,
      top: 2,
    });

    expect(layout).not.toBeNull();
    expect(layout?.backgroundRect.height).toBe(30);
    expect(layout?.clipRect.height).toBe(30);
    const priceChangeSegment = layout?.segments.at(-1);
    expect(priceChangeSegment?.textBaselineY).toBe(28);
    expect(
      (priceChangeSegment?.valueX ?? 0) +
        (priceChangeSegment ? priceChangeSegment.value.length * 5 : 0),
    ).toBeLessThanOrEqual(
      (layout?.clipRect.x ?? 0) + (layout?.clipRect.width ?? 0),
    );
  });

  it.each([320, 360])(
    'keeps a long price-change segment visible at %ipx',
    (width) => {
      const layout = getTradingViewNativeChartLegendRowLayout({
        items: [
          { label: 'O', value: '123456' },
          { label: 'H', value: '123457' },
          { label: 'L', value: '123455' },
          { label: 'C', value: '123456' },
          { label: '', value: '+0.00000005 (+0.41%)' },
        ],
        maxX: width - 64,
        measureTextWidth: (text) => text.length * 6,
        top: 2,
      });

      expect(layout).not.toBeNull();
      const priceChangeSegment = layout?.segments.at(-1);
      expect(priceChangeSegment?.textBaselineY).toBe(28);
      expect(
        (priceChangeSegment?.valueX ?? 0) +
          (priceChangeSegment ? priceChangeSegment.value.length * 6 : 0),
      ).toBeLessThanOrEqual(
        (layout?.clipRect.x ?? 0) + (layout?.clipRect.width ?? 0),
      );
    },
  );
});

describe('TradingViewNative crosshair data panel rows', () => {
  const labels = {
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
  };
  const point = { o: 58_934.83, h: 59_639.82, l: 52_200, c: 53_040.6, t: 1 };

  it('lists the candle against the previous close', () => {
    expect(
      getTradingViewNativeDataPanelRows({
        labels,
        point: { ...point, v: 49_144.53 },
        previousClose: 58_934.83,
        showVolume: true,
        time: '12-03',
      }),
    ).toEqual([
      { key: 'time', label: 'Time', value: '12-03' },
      { key: 'open', label: 'Open', value: '58934.83' },
      { key: 'high', label: 'High', value: '59639.82' },
      { key: 'low', label: 'Low', value: '52200' },
      { key: 'close', label: 'Close', value: '53040.6' },
      {
        key: 'change',
        label: 'Change',
        value: '-5894.23',
        valueColorRole: 'trend',
      },
      {
        key: 'changePercent',
        label: 'Change %',
        value: '-10.00%',
        valueColorRole: 'trend',
      },
      { key: 'amplitude', label: 'Amplitude', value: '12.62%' },
      { key: 'volume', label: 'Volume', value: '49.14K' },
    ]);
  });

  it('measures the first candle against its own open', () => {
    const rows = getTradingViewNativeDataPanelRows({
      labels,
      point: { o: 100, h: 110, l: 95, c: 105, t: 1, v: 0 },
      showVolume: false,
      time: '12-03 08:00',
    });

    expect(rows.map((row) => row.value)).toEqual([
      '12-03 08:00',
      '100',
      '110',
      '95',
      '105',
      '+5',
      '+5.00%',
      '15.00%',
    ]);
  });

  it('leaves the change rows out when the chart hides the price change', () => {
    expect(
      getTradingViewNativeDataPanelRows({
        labels,
        point: { ...point, v: 1 },
        previousClose: 58_934.83,
        showChange: false,
        showVolume: true,
        time: '',
      }).map((row) => row.key),
    ).toEqual(['time', 'open', 'high', 'low', 'close', 'amplitude', 'volume']);
  });

  it('reads a zero volume as not reported where the feed says so', () => {
    const volumeOf = (v: number, zeroVolumeIsMissing?: boolean) =>
      getTradingViewNativeDataPanelRows({
        labels,
        point: { ...point, v },
        showVolume: true,
        time: '',
        zeroVolumeIsMissing,
      }).at(-1)?.value;

    expect(volumeOf(0, true)).toBe('--');
    expect(volumeOf(12, true)).toBe('12');
    // Elsewhere a zero means nothing traded.
    expect(volumeOf(0)).toBe('0');
  });

  it('reads the change at the price precision and drops the sign of zero', () => {
    const valuesFor = (close: number, priceDecimalPlaces?: number) =>
      getTradingViewNativeDataPanelRows({
        labels,
        point: { o: 100, h: 101, l: 99, c: close, t: 1, v: 0 },
        previousClose: 100,
        priceDecimalPlaces,
        showVolume: false,
        time: '',
      })
        .slice(5, 7)
        .map((row) => row.value);

    expect(valuesFor(103.456_789)).toEqual(['+3.46', '+3.46%']);
    expect(valuesFor(100.3, 1)).toEqual(['+0.3', '+0.30%']);
    expect(valuesFor(99.999, 1)).toEqual(['0', '0.00%']);
    expect(valuesFor(100)).toEqual(['0', '0.00%']);
  });

  it('keeps the rows of a candle without a usable reference', () => {
    const rows = getTradingViewNativeDataPanelRows({
      labels,
      point: { o: 0, h: 1, l: 0, c: 1, t: 1, v: 0 },
      showVolume: true,
      time: '',
    });

    expect(rows.map((row) => `${row.label} ${row.value}`).slice(5)).toEqual([
      'Change --',
      'Change % --',
      'Amplitude --',
      'Volume 0',
    ]);
  });

  it('lists the close only for a chart type that draws closes', () => {
    expect(
      getTradingViewNativeDataPanelRows({
        chartType: 'line',
        labels,
        point: { o: 100, h: 110, l: 95, c: 98, t: 1, v: 1_250_000 },
        previousClose: 100,
        showVolume: true,
        time: '2026-12-03',
      }),
    ).toEqual([
      { key: 'time', label: 'Time', value: '2026-12-03' },
      { key: 'price', label: 'Price', value: '98' },
      { key: 'change', label: 'Change', value: '-2', valueColorRole: 'trend' },
      {
        key: 'changePercent',
        label: 'Change %',
        value: '-2.00%',
        valueColorRole: 'trend',
      },
      { key: 'volume', label: 'Volume', value: '1.25M' },
    ]);
  });
});
