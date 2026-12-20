import { colord } from 'colord';

import {
  buildNativeChartCrosshair,
  buildNativeChartScene,
  fitNativeScrubSessionLabels,
  formatNativeChartPrice,
  getNativeChartHover,
} from './chartScene';

import type { ITradingViewNativeSkiaCommand } from '../../TradingView/TradingViewNative/native/chartSkiaRenderer';
import type { ILightweightChartConfig, ILightweightChartTime } from '../types';

const series = (values: number[]) =>
  values.map((value, index) => ({
    time: ((index + 1) * 100) as ILightweightChartTime,
    value,
  }));
const config: ILightweightChartConfig = {
  theme: {
    bgColor: 'transparent',
    textSubduedColor: '#666',
    lineColor: '#008347',
    topColor: '#00834726',
    bottomColor: '#00834700',
  },
  lineWidth: 2,
  showPriceScale: true,
  showTimeScale: true,
  priceScaleFormat: 'stock',
  data: series([100, 110, 105]),
};
const scene = (
  overrides: Partial<ILightweightChartConfig> = {},
  width = 402,
  height = 280,
) =>
  buildNativeChartScene({
    config: { ...config, ...overrides },
    width,
    height,
    measureText: (text) => text.length * 6,
  });

it('fits compact badges to each price without letting short labels stretch to the full axis', () => {
  const chart = scene({
    compactPriceAxis: true,
    priceFormatter: String,
    showLastValue: true,
    referenceLine: { price: 101.234_56, axisLabelVisible: true, color: '#666' },
  });
  const widths = chart.commands.flatMap((c) =>
    c.kind === 'rect' && c.x === chart.plot.width ? [c.width] : [],
  );
  expect(widths).toEqual(['101.23456'.length * 6 + 8, '105'.length * 6 + 8]);
  expect(chart.axisWidth).toBe(Math.max(...widths));
});

it('reserves the measured axis and keeps the last point away from its labels', () => {
  const chart = scene({ timeScaleRightOffsetPixels: 16 });
  expect(chart.lastPoint?.x).toBe(chart.plot.width - 18);
  expect(chart.plot.height).toBe(252);
  expect(
    chart.commands.filter((c) => c.kind === 'text' && c.font === 'priceAxis')
      .length,
  ).toBeGreaterThan(1);
  const left = scene({ priceScalePosition: 'left' });
  expect(left.plot.x).toBe(left.axisWidth);
  expect(getNativeChartHover(left, 1, 30)).toEqual({});
  const aligned = scene({
    data: series([-0.002, 0.001, 0]),
    priceFormatter: (value) => `${value.toFixed(4)}%`,
    priceScaleMinimumWidth: 60,
    priceScaleLabelAlign: 'right',
  });
  const labels = aligned.commands.filter(
    (command) => command.kind === 'text' && command.font === 'priceAxis',
  );
  expect(labels.length).toBeGreaterThan(1);
  labels.forEach((command) => {
    if (command.kind !== 'text') return;
    expect(command.x + command.text.length * 6).toBe(400);
    expect(command.x).toBeGreaterThan(aligned.plot.width);
  });
});

it('keeps stock formatting, custom precision and full-price tick formatting', () => {
  expect(formatNativeChartPrice(341.7, config)).toBe('$341.70');
  expect(formatNativeChartPrice(0.000_000_123_45, config)).toContain('₆');
  expect(
    formatNativeChartPrice(-0.012_34, {
      ...config,
      priceScaleFormat: undefined,
      priceFormatter: (price) => `${price.toFixed(4)}%`,
    }),
  ).toBe('-0.0123%');
  const chart = scene({
    priceScaleFormat: 'full',
    data: series([2400, 2500]),
  });
  expect(chart.commands).toContainEqual(
    expect.objectContaining({
      kind: 'text',
      font: 'priceAxis',
      text: expect.stringMatching(/^\$2,\d{3}$/),
    }),
  );
});

it('clips the stock dot pattern under the curve and preserves the previous-close tag', () => {
  const chart = scene({
    seriesType: 'dotted-area',
    referenceLine: {
      price: 90,
      color: '#aaa',
      title: 'Previous close',
      axisLabelVisible: true,
      includeInAutoscale: true,
    },
    showLastValue: true,
    showLastValuePriceLine: false,
  });
  expect(chart.commands).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'clipPolygon' }),
      expect.objectContaining({
        kind: 'circle',
        customPaintId: expect.stringMatching(/^pattern-/),
      }),
      expect.objectContaining({ kind: 'line', customPaintId: 'referenceLine' }),
      expect.objectContaining({ kind: 'text', text: 'Previous close' }),
      expect.objectContaining({ kind: 'text', text: '$105.00' }),
    ]),
  );
  expect(chart.commands).not.toContainEqual(
    expect.objectContaining({
      kind: 'line',
      customPaintId: 'lastValueLine',
    }),
  );
});

it('centers the previous-close tag on its axis badge, even when nudged', () => {
  const tagAndBadge = (price: number) => {
    const chart = scene({
      showLastValue: true,
      referenceLine: {
        price,
        color: '#aaa',
        title: 'Previous close',
        axisLabelVisible: true,
      },
    });
    const [badge, tag] = chart.commands
      .filter((c) => c.kind === 'rect')
      .filter((c) => c.customPaintId === 'referenceLabel');
    return { badge, tag };
  };
  for (const price of [102, 105.1]) {
    const { badge, tag } = tagAndBadge(price);
    expect(tag.y).toBe(badge.y);
    expect(tag.height).toBe(badge.height);
  }
});

it('preserves overlay-only timestamps, gaps, isolated points and hover values', () => {
  const chart = scene({
    secondaryLineData: [
      { time: 100 as ILightweightChartTime, value: 102 },
      { time: 150 as ILightweightChartTime, value: 104 },
      { time: 175 as ILightweightChartTime },
      { time: 250 as ILightweightChartTime, value: 107 },
    ],
  });
  expect(chart.secondarySegments.map((s) => s.length)).toEqual([2, 1]);
  const overlay = chart.hoverPoints.find((p) => p.time === 150);
  expect(overlay).toBeDefined();
  expect(getNativeChartHover(chart, overlay!.x, overlay!.y)).toEqual(
    expect.objectContaining({
      time: 150 as ILightweightChartTime,
      price: undefined,
      secondaryPrice: 104,
    }),
  );
  expect(chart.commands).toContainEqual(
    expect.objectContaining({
      kind: 'circle',
      customPaintId: 'secondaryPoint',
    }),
  );
});

it('fills baseline lobes toward zero and preserves both line colors', () => {
  const chart = scene({
    seriesType: 'baseline',
    priceScalePosition: 'left',
    data: series([-1, 2]),
    baselineOptions: {
      baseValue: { type: 'price', price: 0 },
      topLineColor: '#0f0',
      bottomLineColor: '#f00',
    },
  });
  const clip = chart.commands.find((c) => c.kind === 'clipPolygon');
  expect(clip?.points[0].y).toBeGreaterThan(chart.points[1].y);
  expect(clip?.points[0].y).toBeLessThan(chart.points[0].y);
  expect(chart.customPaintStyles.positive.color).toBe('#0f0');
  expect(chart.customPaintStyles.negative.color).toBe('#f00');
});

it.each([0, 2])(
  'draws signed histogram bars with radius %s and leaves exact zero empty',
  (borderRadius) => {
    const chart = scene({
      seriesType: 'histogram',
      data: series([-1, 0, 2]),
      histogramOptions: {
        positiveColor: '#0f0',
        negativeColor: '#f00',
        maxBarWidth: 4,
        borderRadius,
      },
    });
    const bars = chart.commands.filter(
      (c) => c.kind === 'rect' || c.kind === 'roundRect',
    );
    expect(bars).toHaveLength(2);
    expect(bars.every((c) => c.width <= 4 && c.height > 0)).toBe(true);
    if (borderRadius > 0) {
      expect(bars.every((c) => c.kind === 'roundRect' && c.radius <= 2)).toBe(
        true,
      );
      const clips = chart.commands
        .filter((c) => c.kind === 'clip')
        .filter((c) => c.rect.width <= 4);
      expect(clips).toHaveLength(2);
      expect(bars[0].y).toBeLessThan(clips[0].rect.y);
      expect(bars[1].y).toBe(clips[1].rect.y);
    }

    const sparse = scene(
      {
        seriesType: 'histogram',
        data: series([-1, 2]),
        histogramOptions: {
          positiveColor: '#0f0',
          negativeColor: '#f00',
          maxBarWidth: 22,
          barWidthRatio: 0.5,
          borderRadius,
        },
      },
      350,
    );
    const sparseBars = sparse.commands.filter(
      (c) => c.kind === 'rect' || c.kind === 'roundRect',
    );
    expect(sparseBars).toHaveLength(2);
    sparseBars.forEach((bar, index) => {
      expect(bar.width).toBe(22);
      expect(bar.x).toBeGreaterThanOrEqual(sparse.plot.x);
      expect(bar.x + bar.width).toBeLessThanOrEqual(
        sparse.plot.x + sparse.plot.width,
      );
      const center = bar.x + bar.width / 2;
      expect(center).toBe(sparse.points[index].x);
      expect(center).toBe(sparse.hoverPoints[index].x);
      expect(getNativeChartHover(sparse, center, 50).price).toBe(
        index === 0 ? -1 : 2,
      );
    });
  },
);

it('renders step segments and their area with matching geometry', () => {
  const chart = scene({ lineType: 'steps' });
  const stroke = chart.commands.find((c) => c.kind === 'polyline');
  expect(stroke?.points[1]).toEqual({
    x: chart.points[1].x,
    y: chart.points[0].y,
  });
  const clip = chart.commands.find((c) => c.kind === 'clipPolygon');
  expect(clip?.points.slice(1, -1)).toEqual(stroke?.points);
});

it('draws a native scrub card and cuts only the solid overlay at the cursor', () => {
  const chart = scene({
    secondaryLineData: config.data,
    secondaryLineColor: '#0f0',
    hideCrosshairPriceLabel: true,
  });
  const point = chart.points[1];
  const overlay = buildNativeChartCrosshair(chart, point.x, 100, {
    labels: { 200: { time: '2026/10/22 12:00', price: '$110.00' } },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#888',
    largePrice: false,
  });
  expect(overlay.customPaintStyles.hoverDot.color).toBe('#0f0');
  expect(overlay.commands.find((c) => c.kind === 'polyline')).toEqual(
    expect.objectContaining({ points: chart.secondarySegments[0].slice(0, 2) }),
  );
  expect(overlay.commands).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'text', text: '$110.00' }),
      expect.objectContaining({
        kind: 'roundRect',
        customPaintId: 'tooltip',
        radius: 8,
      }),
    ]),
  );
  expect(overlay.commands).not.toContainEqual(
    expect.objectContaining({
      kind: 'rect',
      customPaintId: 'hoverBackground',
    }),
  );
  expect(buildNativeChartCrosshair(chart, -1, 20).commands).toHaveLength(0);
});

it.each(['left', 'right'] as const)(
  'keeps the scrub guide under the finger on the %s price scale',
  (priceScalePosition) => {
    const chart = scene({ priceScalePosition, hideCrosshairPriceLabel: true });
    const point = chart.hoverPoints[1];
    const scrub = {
      labels: { 200: { time: 'selected point', price: '$110.00' } },
      backgroundColor: '#fff',
      borderColor: '#ddd',
      textColor: '#000',
      timeColor: '#888',
      largePrice: false,
    };
    for (const x of [point.x - 4, point.x + 4]) {
      const overlay = buildNativeChartCrosshair(chart, x, 100, scrub);
      expect(overlay.commands).toContainEqual(
        expect.objectContaining({ kind: 'line', x1: x, x2: x }),
      );
      expect(overlay.commands).toContainEqual(
        expect.objectContaining({ kind: 'circle', cx: point.x, cy: point.y }),
      );
      expect(overlay.commands).toContainEqual(
        expect.objectContaining({ kind: 'text', text: '$110.00' }),
      );
      expect(buildNativeChartCrosshair(chart, x, 100).commands).toContainEqual(
        expect.objectContaining({ kind: 'line', x1: point.x, x2: point.x }),
      );
    }
  },
);

it('localizes axis dates in the configured timezone including year boundaries', () => {
  const chart = scene({
    data: [
      {
        time: (Date.UTC(2025, 11, 31, 23) / 1000) as ILightweightChartTime,
        value: 1,
      },
      {
        time: (Date.UTC(2026, 0, 1, 2) / 1000) as ILightweightChartTime,
        value: 2,
      },
    ],
    locale: 'en-US',
    timeZone: 'UTC',
  });
  expect(chart.commands).toContainEqual(
    expect.objectContaining({
      kind: 'text',
      text: '2026',
    }),
  );
});

it('uses a distinct month label only at the month boundary', () => {
  const chart = scene({
    data: [
      Date.UTC(2026, 9, 31),
      Date.UTC(2026, 10, 1),
      Date.UTC(2026, 10, 2),
    ].map((time, index) => ({
      time: (time / 1000) as ILightweightChartTime,
      value: index + 1,
    })),
    locale: 'en',
    timeZone: 'UTC',
  });
  const labels = chart.commands.flatMap((command) =>
    command.kind === 'text' &&
    command.font === 'axis' &&
    command.y > chart.plot.y + chart.plot.height
      ? [{ text: command.text, x: command.x }]
      : [],
  );
  expect(
    labels.toSorted((a, b) => a.x - b.x).map((label) => label.text),
  ).toEqual(['31', 'Nov', '02']);
});

it.each([104.99, 105.01])(
  'keeps a nearby protection badge on its dashed line at %s',
  (price) => {
    const chart = scene(
      {
        showLastValue: true,
        seriesType: 'dotted-area',
        priceZone: { price, side: 'below', color: '#888' },
        referenceLine: { price, color: '#666', axisLabelVisible: true },
      },
      342,
    );
    const badges = chart.commands.filter((c) => c.kind === 'rect');
    const last = badges.find((c) => c.customPaintId === 'lastLabel')!;
    const badge = badges.find((c) => c.customPaintId === 'referenceLabel')!;
    const line = chart.commands
      .filter((c) => c.kind === 'line')
      .find((c) => c.customPaintId === 'referenceLine')!;
    expect(badge.y + badge.height / 2).toBeCloseTo(line.y1);
    expect(Math.abs(last.y - badge.y)).toBeGreaterThanOrEqual(
      badge.height - 1e-6,
    );
  },
);

it('separates nearby last-price and previous-close badges and clamps time labels without overlap', () => {
  const chart = scene(
    {
      showLastValue: true,
      referenceLine: { price: 105.1, color: '#aaa', axisLabelVisible: true },
    },
    180,
  );
  const badges = chart.commands.filter((c) => c.kind === 'rect');
  const last = badges.find((c) => c.customPaintId === 'lastLabel')!;
  const reference = badges.find((c) => c.customPaintId === 'referenceLabel')!;
  expect(Math.abs(last.y - reference.y)).toBeGreaterThanOrEqual(last.height);
  const times = chart.commands
    .filter((c) => c.kind === 'text')
    .filter((c) => c.font === 'axis')
    .toSorted((a, b) => a.x - b.x);
  for (let i = 1; i < times.length; i += 1) {
    const previous = times[i - 1];
    expect(times[i].x).toBeGreaterThanOrEqual(
      previous.x + previous.text.length * 6 + 20,
    );
  }
});

it('keeps unitless time labels without creating unused timezone formatters', () => {
  const formatter = jest.spyOn(Intl, 'DateTimeFormat');
  try {
    const chart = scene({
      useTimeScaleTickMarkWithoutUnit: true,
      data: Array.from({ length: 288 }, (_, index) => ({
        time: (Date.UTC(2026, 9, 22) / 1000 +
          index * 300) as ILightweightChartTime,
        value: 100 + index / 10,
      })),
    });
    const labels = chart.commands.filter(
      (command) => command.kind === 'text' && command.font === 'axis',
    );
    expect(labels.length).toBeGreaterThan(1);
    expect(
      labels.every(
        (command) =>
          command.kind === 'text' && /^(\d{2}|\d{2}:\d{2})$/.test(command.text),
      ),
    ).toBe(true);
    expect(formatter).not.toHaveBeenCalled();
  } finally {
    formatter.mockRestore();
  }
});

it('resolves the default timezone once while preserving explicit-zone labels', () => {
  const data = Array.from({ length: 48 }, (_, index) => ({
    time: (Date.UTC(2026, 9, 22) / 1000 +
      index * 1800) as ILightweightChartTime,
    value: 100 + index,
  }));
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const expected = scene({ data, timeZone: timezone, locale: 'en-US' });
  const formatter = jest.spyOn(Intl, 'DateTimeFormat');
  try {
    expect(scene({ data, locale: 'en-US' })).toEqual(expected);
    expect(formatter).toHaveBeenCalledTimes(1);
  } finally {
    formatter.mockRestore();
  }
});

it('preserves fixed precision for default percent readouts', () => {
  expect(
    formatNativeChartPrice(4, {
      ...config,
      priceScaleFormat: undefined,
      priceFormatterType: 'percent',
    }),
  ).toBe('4.00%');
  expect(
    formatNativeChartPrice(4.5, {
      ...config,
      priceScaleFormat: undefined,
      priceFormatterType: 'percent',
      priceFormatterPrecision: 4,
    }),
  ).toBe('4.5000%');
});

it.each(['baseline', 'histogram'] as const)(
  'uses signed %s colors for hover, the last value and its price line',
  (seriesType) => {
    const chart = scene({
      seriesType,
      showLastValue: true,
      data: series([1, -1]),
      baselineOptions: { topLineColor: '#0f0', bottomLineColor: '#f00' },
      histogramOptions: { positiveColor: '#0f0', negativeColor: '#f00' },
    });
    expect(chart.customPaintStyles.lastLabel.color).toBe('#f00');
    expect(chart.customPaintStyles.lastValueLine.color).toBe('#f00');
    for (const [index, color] of [
      [0, '#0f0'],
      [1, '#f00'],
    ] as const) {
      const point = chart.points[index];
      expect(
        buildNativeChartCrosshair(chart, point.x, point.y).customPaintStyles
          .hoverDot.color,
      ).toBe(color);
    }
    expect(
      scene({ seriesType, showLastValue: true, lastValueLabelColor: '#abc' })
        .customPaintStyles.lastLabel.color,
    ).toBe('#abc');
  },
);

it('uses the primary color at shared timestamps and the secondary color only for overlay-only points', () => {
  const chart = scene({
    secondaryLineColor: '#00f',
    secondaryLineData: [
      { time: 100 as ILightweightChartTime, value: 102 },
      { time: 150 as ILightweightChartTime, value: 104 },
    ],
  });
  for (const [time, color] of [
    [100, config.theme.lineColor],
    [150, '#00f'],
  ] as const) {
    const point = chart.hoverPoints.find((p) => p.time === time)!;
    expect(
      buildNativeChartCrosshair(chart, point.x, point.y).customPaintStyles
        .hoverDot.color,
    ).toBe(color);
  }
});

it.each([1, -1])(
  'autoscales narrow baseline data on the same side of zero (%s)',
  (sign) => {
    const chart = scene({
      seriesType: 'baseline',
      data: series([sign * 0.01, sign * 0.0101]),
    });
    expect(Math.abs(chart.points[0].y - chart.points[1].y)).toBeGreaterThan(
      chart.plot.height / 2,
    );
    const polygon = chart.commands.find((c) => c.kind === 'clipPolygon');
    expect(polygon?.points[0].y).toBe(sign > 0 ? chart.plot.height : 0);
  },
);

it.each([
  { priceScaleFormat: undefined, priceFormatterType: 'percent' as const },
  { priceFormatBase: 100 },
])('avoids duplicate tick labels on narrow ranges: %j', (overrides) => {
  const chart = scene({
    ...overrides,
    data: series([4.12, 4.121]),
  });
  const labels = chart.commands.flatMap((c) =>
    c.kind === 'text' && c.font === 'priceAxis' ? [c.text] : [],
  );
  expect(labels.length).toBeLessThanOrEqual(1);
});

it('draws a curved line, area and overlay through every data point', () => {
  const chart = scene({
    lineType: 'curved',
    seriesType: 'dotted-area',
    secondaryLineData: config.data,
  });
  const stroke = chart.commands.find((c) => c.kind === 'polyline');
  expect(stroke?.points.length).toBeGreaterThan(chart.points.length);
  chart.points.forEach(({ x, y }) => {
    expect(stroke?.points).toContainEqual(expect.objectContaining({ x, y }));
  });
  const clip = chart.commands.find((c) => c.kind === 'clipPolygon');
  expect(clip?.points.slice(1, -1)).toEqual(stroke?.points);
  expect(chart.secondarySegments[0]).toEqual(
    stroke?.points.map(({ x, y }) => ({ x, y })),
  );
});

it('leaves the hover dot to the pulse when asked', () => {
  const chart = scene();
  const point = chart.points[1];
  const circles = (hideHoverDot?: boolean) =>
    buildNativeChartCrosshair(
      chart,
      point.x,
      100,
      undefined,
      hideHoverDot,
    ).commands.filter((c) => c.kind === 'circle');
  expect(circles()).toHaveLength(2);
  expect(circles(true)).toHaveLength(0);
});

const overlayWithTrailingGaps = [
  ...config.data,
  { time: 400 as ILightweightChartTime },
  { time: 500 as ILightweightChartTime },
  { time: 600 as ILightweightChartTime },
];

it('keeps the scrub guide on the last price over blank future slots', () => {
  const chart = scene({
    hideCrosshairPriceLabel: true,
    secondaryLineBlankSlots: true,
    secondaryLineData: overlayWithTrailingGaps,
  });
  const last = chart.hoverPoints[chart.hoverPoints.length - 1];
  expect(last.time).toBe(300);
  const futureX = last.x + 60;
  const overlay = buildNativeChartCrosshair(chart, futureX, 100, {
    labels: { 300: { time: 'last point', price: '$105.00' } },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#888',
    largePrice: false,
  });
  expect(overlay.commands).toContainEqual(
    expect.objectContaining({ kind: 'line', x1: last.x, x2: last.x }),
  );
  expect(getNativeChartHover(chart, futureX, 100)).toEqual(
    expect.objectContaining({ time: 300, x: last.x - chart.plot.x }),
  );
});

it('keeps the finger x on charts without blank future slots', () => {
  const chart = scene({ data: series([4.2]) });
  const only = chart.hoverPoints[0];
  expect(chart.pricedEndX).toBeUndefined();
  for (const x of [only.x - 50, only.x + 50]) {
    expect(getNativeChartHover(chart, x, 100)).toEqual(
      expect.objectContaining({ x: x - chart.plot.x }),
    );
  }
});

it('leaves trailing overlay gaps alone on charts without blank slots', () => {
  // The Earn APY overlay can end in gaps past the base line in its Max range;
  // they are not time slots to come, so nothing about them changes.
  const axisTexts = (chart: ReturnType<typeof scene>) =>
    chart.commands.flatMap((command) =>
      command.kind === 'text' && command.font === 'axis' ? [command.text] : [],
    );
  const plain = scene({ secondaryLineData: overlayWithTrailingGaps });
  const last = plain.hoverPoints[plain.hoverPoints.length - 1];
  const futureX = last.x + 60;
  expect(plain.pricedEndX).toBeUndefined();
  expect(getNativeChartHover(plain, futureX, 100)).toEqual(
    expect.objectContaining({ time: 300, x: futureX - plain.plot.x }),
  );
  expect(axisTexts(plain)).toEqual(axisTexts(scene()));

  const withSlots = scene({
    secondaryLineBlankSlots: true,
    secondaryLineData: overlayWithTrailingGaps,
  });
  expect(axisTexts(withSlots).length).toBeGreaterThan(axisTexts(plain).length);
});

it('fills a dotted area with the gradient and leaves dots out of ranges', () => {
  const chart = scene({
    seriesType: 'dotted-area',
    data: series([100, 110, 105, 120, 115]),
    gradientAreaRanges: [{ from: 200, to: 400 }],
    dottedAreaGradientTopColor: '#0083470d',
  });
  const gradients = chart.commands.filter(
    (c) => c.kind === 'linearGradientRect',
  ) as Extract<ITradingViewNativeSkiaCommand, { kind: 'linearGradientRect' }>[];
  // The range at full strength, then the dotted stretches on either side.
  expect(gradients.map((g) => g.colors[0])).toEqual([
    '#00834726',
    '#0083470d',
    '#0083470d',
  ]);
  const dots = chart.commands.filter(
    (c) => c.kind === 'circle' && c.customPaintId?.startsWith('pattern-'),
  );
  const xs = chart.hoverPoints.map((point) => point.x);
  const [start, end] = [xs[1], xs[3]];
  const [strong, before] = gradients;
  expect(strong.rect.x).toBeCloseTo(start);
  expect(strong.rect.x + strong.rect.width).toBeCloseTo(end);
  expect(before.rect.x).toBeCloseTo(xs[0]);
  expect(before.rect.x + before.rect.width).toBeCloseTo(start);
  const dotXs = dots.flatMap((dot) => (dot.kind === 'circle' ? [dot.cx] : []));
  expect(dotXs.some((x) => x < start)).toBe(true);
  expect(dotXs.some((x) => x >= start && x < end)).toBe(false);
});

it.each(['above', 'below'] as const)(
  'tints the dotted fill %s the boundary without restarting the fade',
  (side) => {
    const chart = scene({
      seriesType: 'dotted-area',
      priceZone: { price: 105, color: '#888', side },
      gradientAreaRanges: [],
      dottedAreaGradientTopColor: '#00834714',
    });
    const gradients = chart.commands.flatMap((cmd) =>
      cmd.kind === 'linearGradientRect' ? [cmd] : [],
    );
    expect(gradients).toHaveLength(2);
    expect(gradients[0].rect).toEqual(gradients[1].rect);
    const muted = gradients[side === 'above' ? 0 : 1];
    const normal = gradients[side === 'above' ? 1 : 0];
    expect(normal.colors[0]).toBe('#00834714');
    expect(colord(muted.colors[0]).alpha(1).toHex()).toBe('#888888');
    expect(colord(muted.colors[0]).alpha()).toBeCloseTo(
      colord(normal.colors[0]).alpha(),
    );
    expect(colord(muted.colors[1]).alpha()).toBe(0);
  },
);

it('keeps the gradient under dots everywhere with an empty range list', () => {
  const chart = scene({
    seriesType: 'dotted-area',
    data: series([100, 110, 105, 120, 115]),
    gradientAreaRanges: [],
  });
  expect(
    chart.commands.filter((c) => c.kind === 'linearGradientRect'),
  ).toHaveLength(1);
  expect(chart.commands).toContainEqual(
    expect.objectContaining({
      kind: 'circle',
      customPaintId: expect.stringMatching(/^pattern-/),
    }),
  );
});

it('keeps the whole dotted area dotted without gradient ranges', () => {
  const chart = scene({
    seriesType: 'dotted-area',
    data: series([100, 110, 105, 120, 115]),
  });
  expect(chart.commands).not.toContainEqual(
    expect.objectContaining({ kind: 'linearGradientRect' }),
  );
});

it('draws the session row of the scrub tooltip between time and price', () => {
  const chart = scene({ seriesType: 'dotted-area' });
  const point = chart.hoverPoints[1];
  const overlay = buildNativeChartCrosshair(chart, point.x, point.y, {
    labels: {
      [point.time]: { time: '12/17 02:21', session: 'Overnight', price: '$1' },
    },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#999',
    largePrice: false,
  });
  const texts = overlay.commands.flatMap((c) =>
    c.kind === 'text' ? [{ text: c.text, y: c.y }] : [],
  );
  const time = texts.find((t) => t.text === '12/17 02:21');
  const session = texts.find((t) => t.text === 'Overnight');
  const price = texts.find((t) => t.text === '$1');
  expect(time && session && price).toBeTruthy();
  expect(session!.y).toBeGreaterThan(time!.y);
  expect(price!.y).toBeGreaterThan(session!.y);
});

it('fades the dot rows from the top of the area down', () => {
  const chart = scene({
    seriesType: 'dotted-area',
    data: series([100, 110, 105, 120, 115]),
  });
  const rows = Object.entries(chart.customPaintStyles)
    .filter(([id]) => id.startsWith('pattern-'))
    .map(([id, paint]) => ({ y: Number(id.slice(8)), opacity: paint.opacity }))
    .toSorted((a, b) => a.y - b.y);
  expect(rows.length).toBeGreaterThan(2);
  rows.slice(1).forEach((row, index) => {
    expect(row.opacity).toBeLessThanOrEqual(rows[index].opacity);
  });
  expect(rows[0].opacity).toBeLessThanOrEqual(0.28);
  expect(rows.at(-1)?.opacity).toBeGreaterThanOrEqual(0.08);
});

it('keeps the taller session card above the touch point in its own color', () => {
  const chart = scene({ seriesType: 'dotted-area' });
  const point = chart.hoverPoints[1];
  // A touch low in the plot, where the card used to reach past the finger.
  const touchY = chart.plot.height - 4;
  const overlay = buildNativeChartCrosshair(chart, point.x, touchY, {
    labels: {
      [point.time]: {
        time: '12/17 02:21',
        session: 'Overnight',
        sessionColor: '#8e4ec6',
        price: '$1',
      },
    },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#999',
    largePrice: false,
  });
  const card = overlay.commands.find(
    (c) => c.kind === 'roundRect' && c.customPaintId === 'tooltip',
  );
  expect(card?.kind).toBe('roundRect');
  if (card?.kind !== 'roundRect') return;
  expect(card.y + card.height).toBeLessThanOrEqual(touchY);
  expect(overlay.commands).toContainEqual(
    expect.objectContaining({
      kind: 'text',
      text: 'Overnight',
      customPaintId: 'tooltipSession',
    }),
  );
  expect(overlay.customPaintStyles.tooltipSession?.color).toBe('#8e4ec6');
});

it.each(['above', 'below'] as const)(
  'wraps the %s no-fill label inside a narrow plot',
  (side) => {
    const label = 'Tidak ada eksekusi di atas nilai tukar ini';
    const chart = scene(
      {
        seriesType: 'dotted-area',
        priceZone: { price: 105, color: '#888', side },
        referenceLine: {
          price: 105,
          color: '#888',
          lineStyle: 'dashed',
          axisLabelVisible: true,
          hoverZone: { label, side, labelColor: '#666' },
        },
      },
      240,
    );
    const overlay = buildNativeChartCrosshair(
      chart,
      chart.points[1].x,
      side === 'above' ? 5 : chart.plot.height - 5,
    );
    const rows = overlay.commands.flatMap((command) =>
      command.kind === 'text' && command.customPaintId === 'hoverZoneLabel'
        ? [command]
        : [],
    );
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.map((row) => row.text).join(' ')).toBe(label);
    for (const row of rows) {
      expect(row.x).toBeGreaterThanOrEqual(chart.plot.x + 6);
      expect(row.x + row.text.length * 6).toBeLessThanOrEqual(
        chart.points[2].x - 6,
      );
    }
  },
);

it.each([
  [160, 107, false],
  [180, 108, true],
  [280, 107, true],
] as const)(
  'keeps the scrub card inside a %spx chart with a wrapped no-fill caption',
  (height, price, showCaption) => {
    const chart = scene(
      {
        seriesType: 'dotted-area',
        priceZone: { price, color: '#888', side: 'below' },
        referenceLine: {
          price,
          color: '#888',
          hoverZone: {
            label: 'Tidak ada eksekusi di atas nilai tukar ini',
            side: 'below',
            labelColor: '#666',
          },
        },
      },
      240,
      height,
    );
    const point = chart.hoverPoints[1];
    const overlay = buildNativeChartCrosshair(
      chart,
      point.x,
      chart.plot.height - 5,
      {
        labels: { [point.time]: { time: '12:00', price: '110' } },
        backgroundColor: '#fff',
        borderColor: '#ddd',
        textColor: '#000',
        timeColor: '#999',
        largePrice: true,
      },
    );
    const card = overlay.commands.find(
      (c) => c.kind === 'roundRect' && c.customPaintId === 'tooltip',
    );
    expect(card?.kind).toBe('roundRect');
    if (card?.kind !== 'roundRect') return;
    expect(card.y + card.height).toBeLessThanOrEqual(chart.plot.height);
    expect(
      overlay.commands.some(
        (c) => c.kind === 'rect' && c.customPaintId === 'hoverZoneFill',
      ),
    ).toBe(true);
    expect(
      overlay.commands.some(
        (c) => c.kind === 'text' && c.customPaintId === 'hoverZoneLabel',
      ),
    ).toBe(showCaption);
  },
);

describe('fitNativeScrubSessionLabels', () => {
  const scrub = (session: string) => ({
    labels: { 100: { time: '12/17 11:00', session, price: '$1' } },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#999',
    largePrice: false,
  });
  const measure = (text: string) => text.length * 6;

  it('widens the card for a long translated session row', () => {
    const chart = scene({ seriesType: 'dotted-area' });
    const point = chart.hoverPoints[1];
    // A 26-character label: 156px at 6px each.
    const fitted = fitNativeScrubSessionLabels(
      {
        ...scrub('Trading halted for the day'),
        labels: {
          [point.time]: {
            time: '12/17 11:00',
            session: 'Trading halted for the day',
            price: '$1',
          },
        },
      },
      measure,
      chart.plot.width,
    );
    expect(fitted?.labels[point.time].sessionWidth).toBe(156);
    const overlay = buildNativeChartCrosshair(chart, point.x, point.y, fitted);
    const card = overlay.commands.find(
      (c) => c.kind === 'roundRect' && c.customPaintId === 'tooltip',
    );
    expect(card?.kind === 'roundRect' && card.width).toBe(156 + 16);
    if (card?.kind !== 'roundRect') return;
    expect(card.x).toBeGreaterThanOrEqual(8);
    expect(card.x + card.width).toBeLessThanOrEqual(
      chart.plot.x + chart.plot.width,
    );
  });

  it('cuts a row wider than the plot allows with an ellipsis', () => {
    const fitted = fitNativeScrubSessionLabels(
      scrub('Trading halted for the day'),
      measure,
      // Room for (100 - 32) / 6 = 11 characters.
      100,
    );
    const label = fitted?.labels[100];
    expect(label?.session).toBe('Trading ha…');
    expect(label?.sessionWidth).toBeLessThanOrEqual(100 - 32);
  });

  it('keeps a short row as it is and the card at its usual width', () => {
    const fitted = fitNativeScrubSessionLabels(scrub('Halted'), measure, 400);
    expect(fitted?.labels[100]).toEqual(
      expect.objectContaining({ session: 'Halted', sessionWidth: 36 }),
    );
  });
});
