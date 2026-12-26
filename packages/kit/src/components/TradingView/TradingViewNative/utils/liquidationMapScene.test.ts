import { TRADING_VIEW_NATIVE_CHART_TOP_PADDING } from '../chartConstants';

import {
  type ITradingViewNativeLiquidationMapPointer,
  TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH,
  clearTradingViewNativeLiquidationMapTotals,
  formatTradingViewNativeLiquidationMapUsd,
  getTradingViewNativeLiquidationMapAxisInset,
  getTradingViewNativeLiquidationMapScene,
  isTradingViewNativeLiquidationMapBucketOpen,
} from './liquidationMapScene';

import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartScenePaintStyle,
} from './chartScene';
import type {
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeLiquidationMapBucket,
  ITradingViewNativeLiquidationMapComponent,
} from '../types';

const PLOT_LEFT = 0;
const PLOT_WIDTH = 400;
const PLOT_RIGHT = PLOT_LEFT + PLOT_WIDTH;
const CANVAS_WIDTH = 480;
const PRICE_AXIS_X = PLOT_RIGHT;
// OK-70096: the price button takes the end of the plot, at any height.
const LABEL_RIGHT = PLOT_RIGHT - 26;
const PRICE_CHART_HEIGHT = 200;
const PANE_TOP = TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
const PANE_BOTTOM = PANE_TOP + PRICE_CHART_HEIGHT;
// Every character is 6px wide.
const CHAR_WIDTH = 6;
// The button of the collapsed drawing tools, in the corner of the plot.
const CORNER = { bottom: PANE_BOTTOM + 40, right: PLOT_LEFT + 26 };

type IMapProps = ITradingViewNativeLiquidationMapComponent['props'];

function createMap(
  buckets:
    | ITradingViewNativeLiquidationMapBucket[]
    | ITradingViewNativeLiquidationMapBucket[][],
  props: Partial<Omit<IMapProps, 'groups'>> = {},
  group: Omit<IMapProps['groups'][number], 'buckets'> = {},
): ITradingViewNativeChartLeafComponent {
  const groups = (
    Array.isArray(buckets[0]) ? buckets : [buckets]
  ) as ITradingViewNativeLiquidationMapBucket[][];
  return {
    id: 'map',
    type: 'liquidationMap',
    props: {
      groups: groups.map((groupBuckets) => ({
        buckets: groupBuckets,
        ...group,
      })),
      longColor: '#ff0000',
      shortColor: '#00ff00',
      ...props,
    },
  };
}

// The pane shows prices 100 to 200 over 200px: 2px per unit of price, with
// the current price at 150, 100px into the pane.
function buildScene(
  components: ITradingViewNativeChartLeafComponent[],
  pointer?: ITradingViewNativeLiquidationMapPointer,
  {
    canvasWidth = CANVAS_WIDTH,
    cornerControl,
    edgeControl,
    referencePrice = 150,
  }: {
    canvasWidth?: number;
    cornerControl?: { top: number; bottom: number; right: number };
    edgeControl?: { left: number; top: number; bottom: number };
    referencePrice?: number;
  } = {},
) {
  const customPaintStyles: Record<
    string,
    ITradingViewNativeChartScenePaintStyle
  > = {};
  const scene = getTradingViewNativeLiquidationMapScene({
    canvasWidth,
    components,
    cornerControl,
    customPaintStyles,
    edgeControl,
    maxPrice: 200,
    measureTextWidth: (text) => text.length * CHAR_WIDTH,
    minPrice: 100,
    plotLeft: PLOT_LEFT,
    plotWidth: PLOT_WIDTH,
    pointer,
    priceAxisX: PRICE_AXIS_X,
    priceChartHeight: PRICE_CHART_HEIGHT,
    priceScaleMode: 'linear',
    referencePrice,
  });
  const paintOf = (command: ITradingViewNativeChartSceneCommand) =>
    'customPaintId' in command && command.customPaintId
      ? customPaintStyles[command.customPaintId]
      : undefined;
  const rectsOf = (commands: ITradingViewNativeChartSceneCommand[]) =>
    commands.flatMap((command) => (command.kind === 'rect' ? [command] : []));
  return { customPaintStyles, paintOf, rectsOf, scene };
}

const yOf = (price: number) => PANE_TOP + (200 - price) * 2;
// Widths are shares of the plot, so they carry rounding error.
const near = (value: number) => expect.closeTo(value, 6) as number;

describe('TradingViewNative liquidation map scene', () => {
  it('adds nothing for a chart without a liquidation map', () => {
    const { customPaintStyles, scene } = buildScene([
      {
        id: 'line',
        type: 'referenceLine',
        props: {
          anchor: { price: 150, type: 'price' },
          color: '#888888',
          interactive: false,
          style: 'dashed',
          title: 'line',
        },
      },
    ]);

    expect(scene).toEqual({
      axisCommands: [],
      coveredRects: [],
      hidesHorizontalGrid: false,
      overlayCommands: [],
      plotBackgroundCommands: [],
      plotCommands: [],
    });
    expect(customPaintStyles).toEqual({});
  });

  describe('docked bars', () => {
    it('sits on the right edge of the plot by default, the largest bar reaching across the column', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap([
          { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 },
          { priceLow: 110, priceHigh: 120, side: 'long', notionalUsd: 250 },
        ]),
      ]);

      expect(scene.hidesHorizontalGrid).toBe(true);
      const bars = rectsOf(scene.plotCommands);
      expect(bars).toHaveLength(2);
      // The column is 28% of the plot: 112px.
      expect(bars[0]).toMatchObject({
        x: PLOT_RIGHT - 112,
        width: near(112),
        y: yOf(190),
        // 20px tall, less the gap that separates it from the next level.
        height: 19.5,
      });
      expect(bars[1]).toMatchObject({ x: PLOT_RIGHT - 28, width: near(28) });
      expect(paintOf(bars[0])).toEqual({ color: '#00ff00', opacity: 0.75 });
      expect(paintOf(bars[1])).toEqual({ color: '#ff0000', opacity: 0.75 });
      // Inside a clip to the price pane.
      expect(scene.plotCommands[0]).toEqual({
        kind: 'clip',
        rect: { x: PLOT_LEFT, y: PANE_TOP, width: PLOT_WIDTH, height: 200 },
      });
      expect(scene.plotCommands.at(-1)).toEqual({ kind: 'restore' });
    });

    it('sits on the left edge on that side, at the width it is given', () => {
      const { rectsOf, scene } = buildScene([
        createMap(
          [{ priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 }],
          { maxWidthRatio: 0.5, side: 'left' },
        ),
      ]);

      expect(rectsOf(scene.plotCommands)[0]).toMatchObject({
        x: PLOT_LEFT,
        width: 200,
      });
    });

    it('stacks the position size tiers from the edge, darker for larger positions', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap([
          {
            priceLow: 180,
            priceHigh: 190,
            side: 'short',
            notionalUsd: 1000,
            tierNotionalUsd: [250, 0, 750],
          },
        ]),
      ]);

      const segments = rectsOf(scene.plotCommands);
      expect(segments.map(({ x, width }) => ({ x, width }))).toEqual([
        { x: near(PLOT_RIGHT - 28), width: near(28) },
        { x: near(PLOT_RIGHT - 112), width: near(84) },
      ]);
      expect(segments.map((segment) => paintOf(segment)?.opacity)).toEqual([
        0.35, 0.75,
      ]);
    });

    it('marks a mostly isolated range with a strip on its edge', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap([
          {
            priceLow: 180,
            priceHigh: 190,
            side: 'short',
            notionalUsd: 1000,
            isolatedUsd: 600,
          },
          {
            priceLow: 110,
            priceHigh: 120,
            side: 'long',
            notionalUsd: 1000,
            isolatedUsd: 400,
          },
        ]),
      ]);

      const strips = rectsOf(scene.plotCommands).filter(
        (rect) => rect.width === 2,
      );
      expect(strips).toEqual([
        expect.objectContaining({ x: PLOT_RIGHT - 2, y: yOf(190) }),
      ]);
      expect(paintOf(strips[0])).toEqual({ color: '#00ff00', opacity: 1 });
    });

    it('fades the ranges the price went through since the snapshot', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap(
          [
            // Shorts below 160 and longs above 140 are gone.
            {
              priceLow: 155,
              priceHigh: 158,
              side: 'short',
              notionalUsd: 1000,
              isolatedUsd: 900,
            },
            { priceLow: 160, priceHigh: 170, side: 'short', notionalUsd: 500 },
            { priceLow: 141, priceHigh: 145, side: 'long', notionalUsd: 500 },
            { priceLow: 130, priceHigh: 140, side: 'long', notionalUsd: 500 },
          ],
          { tradedPriceRange: { high: 159, low: 141 } },
        ),
      ]);

      const opacities = rectsOf(scene.plotCommands).map(
        (rect) => paintOf(rect)?.opacity,
      );
      // Bar, strip, then the bars of the other three ranges.
      expect(opacities).toEqual([0.1875, 0.25, 0.75, 0.1875, 0.75]);
    });

    it('fades what the price is already past before a traded range is in', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap([
          // The price, at 150, is past these two.
          { priceLow: 144, priceHigh: 148, side: 'short', notionalUsd: 500 },
          { priceLow: 152, priceHigh: 156, side: 'long', notionalUsd: 500 },
          { priceLow: 160, priceHigh: 170, side: 'short', notionalUsd: 500 },
          { priceLow: 130, priceHigh: 140, side: 'long', notionalUsd: 500 },
        ]),
      ]);

      expect(
        rectsOf(scene.plotCommands).map((rect) => paintOf(rect)?.opacity),
      ).toEqual([0.1875, 0.1875, 0.75, 0.75]);
    });

    it('scales against what the pane shows', () => {
      const { rectsOf, scene } = buildScene([
        createMap([
          { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 },
          // Off the pane, so it does not set the scale.
          { priceLow: 210, priceHigh: 220, side: 'short', notionalUsd: 9000 },
        ]),
      ]);

      expect(rectsOf(scene.plotCommands)).toEqual([
        expect.objectContaining({ width: near(112) }),
      ]);
    });

    it('shows the largest of the buckets that share a pixel row', () => {
      const { rectsOf, scene } = buildScene([
        createMap([
          { priceLow: 160, priceHigh: 160.2, side: 'short', notionalUsd: 100 },
          {
            priceLow: 160.2,
            priceHigh: 160.4,
            side: 'short',
            notionalUsd: 400,
          },
        ]),
      ]);

      expect(rectsOf(scene.plotCommands)).toEqual([
        expect.objectContaining({ height: 2, width: near(112) }),
      ]);
    });

    it('draws the finest grouping whose bars are tall enough, or the one it is given', () => {
      const fine = [
        {
          priceLow: 150,
          priceHigh: 151,
          side: 'short' as const,
          notionalUsd: 10,
        },
      ];
      const coarse = [
        {
          priceLow: 150,
          priceHigh: 160,
          side: 'short' as const,
          notionalUsd: 10,
        },
      ];
      // 1 of price is 2px: too thin; 10 is 20px.
      const auto = buildScene([createMap([fine, coarse])]);
      expect(auto.rectsOf(auto.scene.plotCommands)[0]).toMatchObject({
        y: yOf(160),
      });
      const fixed = buildScene([createMap([fine, coarse], { groupIndex: 0 })]);
      expect(fixed.rectsOf(fixed.scene.plotCommands)[0]).toMatchObject({
        y: yOf(151),
        height: 2,
      });
    });

    it('sizes a grouping by its cells, also when its first bucket is part of one', () => {
      const short = (priceLow: number, priceHigh: number) => ({
        priceLow,
        priceHigh,
        side: 'short' as const,
        notionalUsd: 10,
      });
      // Cells of 0.4%, 2% and 10%: 1.2px, 6px and 30px around the middle of
      // the pane. In the 2% one the only long shares its cell with shorts, so
      // it ends at the mark, 2.4px up, and comes first.
      const groups = [
        { buckets: [short(150, 150.6)], priceRatio: 1.004 },
        {
          buckets: [
            {
              priceLow: 147,
              priceHigh: 148.2,
              side: 'long' as const,
              notionalUsd: 10,
            },
            short(148.2, 149.94),
            short(149.94, 152.94),
            short(152.94, 156),
          ],
          priceRatio: 1.02,
        },
        { buckets: [short(147, 161.7)], priceRatio: 1.1 },
      ];
      const { rectsOf, scene } = buildScene([
        {
          id: 'map',
          type: 'liquidationMap',
          props: { groups, longColor: '#ff0000', shortColor: '#00ff00' },
        },
      ]);

      // The 2% grouping, the finest whose cells are tall enough.
      const tops = rectsOf(scene.plotCommands)
        .map((rect) => rect.y)
        .toSorted((a, b) => a - b);
      expect(tops).toEqual(
        [156, 152.94, 149.94, 148.2].map((price) => near(yOf(price))),
      );
    });

    it('skips buckets it cannot place', () => {
      const { rectsOf, scene } = buildScene([
        createMap([
          { priceLow: 0, priceHigh: 190, side: 'short', notionalUsd: 1000 },
          { priceLow: 180, priceHigh: 170, side: 'short', notionalUsd: 1000 },
          { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 0 },
          {
            priceLow: 180,
            priceHigh: 190,
            side: 'short',
            notionalUsd: Number.NaN,
          },
        ]),
      ]);

      expect(rectsOf(scene.plotCommands)).toEqual([]);
    });
  });

  describe('running totals', () => {
    const buckets: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 160, priceHigh: 170, side: 'short', notionalUsd: 1000 },
      { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 3000 },
      { priceLow: 130, priceHigh: 140, side: 'long', notionalUsd: 2000 },
    ];
    const cumulative = {
      longLabel: 'Longs',
      shortLabel: 'Shorts',
      style: 'line' as const,
    };

    it('steps away from the price, the larger total across the column', () => {
      const { paintOf, scene } = buildScene([
        createMap(buckets, {
          backgroundColor: '#ffffff',
          cumulative,
          guideColor: '#111111',
        }),
      ]);

      const lines = scene.plotCommands.flatMap((command) =>
        command.kind === 'polyline' ? [command] : [],
      );
      expect(lines).toHaveLength(2);
      const [longs, shorts] = lines;
      // Longs: $2,000 of the larger $4,000 total reach half the column.
      expect(longs.points.at(-1)).toEqual({
        x: PLOT_RIGHT - 56,
        y: PANE_BOTTOM,
      });
      expect(paintOf(longs)).toEqual({
        color: '#ff0000',
        opacity: 1,
        strokeWidth: 1.4,
      });
      // Shorts step out at the middle of each range: $1,000, then $4,000.
      expect(shorts.points).toEqual([
        { x: PLOT_RIGHT, y: yOf(165) },
        { x: PLOT_RIGHT, y: yOf(165) },
        { x: PLOT_RIGHT - 28, y: yOf(165) },
        { x: PLOT_RIGHT - 28, y: yOf(185) },
        { x: PLOT_RIGHT - 112, y: yOf(185) },
        { x: PLOT_RIGHT - 112, y: PANE_TOP },
      ]);
    });

    it('puts each side total at its end of the pane, beside the price button', () => {
      const { scene } = buildScene([
        createMap(buckets, {
          backgroundColor: '#ffffff',
          cumulative,
          guideColor: '#111111',
        }),
      ]);

      const texts = scene.plotCommands.flatMap((command) =>
        command.kind === 'text' ? [command] : [],
      );
      expect(texts.map(({ text }) => text)).toEqual([
        'Longs $2K',
        'Shorts $4K',
      ]);
      // A 9-character label is 54px, with 4px of padding each side and a 2px
      // marker at its end.
      expect(texts[0]).toMatchObject({ x: LABEL_RIGHT - 64 + 4 });
      const markers = scene.plotCommands.filter(
        (command) =>
          command.kind === 'rect' &&
          command.width === 2 &&
          command.height === 15,
      );
      expect(markers).toEqual([
        expect.objectContaining({ x: LABEL_RIGHT - 2, y: PANE_BOTTOM - 18 }),
        expect.objectContaining({ x: LABEL_RIGHT - 2, y: PANE_TOP + 3 }),
      ]);
    });

    it('keeps the start of a total in a plot too narrow for it and the button', () => {
      for (const [chars, x, end] of [
        [60, PLOT_LEFT, 394],
        // Too long without the button too.
        [70, PLOT_RIGHT - 454, PLOT_RIGHT],
      ]) {
        const labels = { longLabel: 'L'.repeat(chars), shortLabel: 'S' };
        const { scene } = buildScene([
          createMap(buckets, { cumulative: { ...labels, style: 'line' } }),
        ]);
        const [{ commands, rect }] = scene.plotTotals ?? [];
        expect(rect).toMatchObject({ x, width: end - x });
        expect(commands[0]).toMatchObject({ x: end - 2, width: 2 });
      }
    });

    it.each([
      { layout: 'rail', side: 'left', controlTop: -10, total: -28 },
      { layout: 'dock', side: 'left', controlTop: -10, total: -28 },
      { layout: 'dock', side: 'right', controlTop: -10, total: -18 },
      { layout: 'rail', side: 'left', controlTop: 8, total: -18 },
      // Above this one, it would cover the shorts total.
      {
        layout: 'rail',
        side: 'left',
        controlTop: 35 - PRICE_CHART_HEIGHT,
        total: -18,
      },
    ] as const)(
      'puts the longs total $total px from the end of the pane with a control $controlTop px from it ($layout, $side)',
      ({ layout, side, controlTop, total }) => {
        const top = PANE_BOTTOM + controlTop;
        const { scene } = buildScene(
          [createMap(buckets, { cumulative, layout, side })],
          undefined,
          { cornerControl: { ...CORNER, top } },
        );
        const markers = [
          ...scene.plotCommands,
          ...(scene.stripCommands ?? []),
        ].flatMap((command) =>
          command.kind === 'rect' && command.width === 2 ? [command.y] : [],
        );
        expect(markers).toEqual([PANE_BOTTOM + total, PANE_TOP + 3]);
      },
    );

    it.each([
      // The price at the top of the pane leaves it the room there.
      [200, PANE_TOP + 35 - 18],
      // Over the control it would stand past the price.
      [150, PANE_BOTTOM - 18],
    ])(
      'puts the longs total over a control in a low pane without shorts, up to the price (%s)',
      (referencePrice, total) => {
        const { scene } = buildScene(
          [
            createMap(
              buckets.filter(({ side }) => side === 'long'),
              { cumulative, layout: 'rail', side: 'left' },
            ),
          ],
          undefined,
          { cornerControl: { ...CORNER, top: PANE_TOP + 35 }, referencePrice },
        );
        const markers = scene.stripCommands?.flatMap((command) =>
          command.kind === 'rect' && command.width === 2 ? [command.y] : [],
        );
        expect(markers).toEqual([total]);
      },
    );

    it('keeps totals as wide as the plot off a control on its left edge', () => {
      const label = 'N'.repeat(60);
      const wide = { ...cumulative, longLabel: label, shortLabel: label };
      const top = PANE_BOTTOM - 10;
      const placesOf = (referencePrice?: number) => {
        // Docked on the right, where they usually end far from it.
        const { scene } = buildScene(
          [createMap(buckets, { cumulative: wide })],
          undefined,
          { cornerControl: { ...CORNER, top }, referencePrice },
        );
        return scene.plotTotals?.map(({ limitY, rect }) => [rect.y, limitY]);
      };
      // The longs over it. Each can move up to the price.
      expect(placesOf()).toEqual([
        [top - 18, yOf(150) - 15],
        [PANE_TOP + 3, yOf(150)],
      ]);
      // With the price beside it, the shorts can move down to it.
      expect(placesOf(101)).toEqual([[PANE_TOP + 3, top - 18]]);
    });

    it.each([
      // On the longs total, which goes above it.
      { layout: 'rail', top: PANE_BOTTOM - 20, height: 30, tops: [-38, 3] },
      // On the shorts total, which goes below it.
      { layout: 'rail', top: PANE_TOP - 10, height: 30, tops: [-18, 23] },
      // On a part of either total: it clears the control just the same.
      { layout: 'rail', top: PANE_BOTTOM - 10, height: 30, tops: [-28, 3] },
      { layout: 'rail', top: PANE_TOP - 20, height: 30, tops: [-18, 13] },
      // No room past either end of it: they stay.
      { layout: 'rail', top: PANE_TOP + 10, height: 180, tops: [-18, 3] },
      // Docked bars have their totals beside the plot, clear of it.
      { layout: 'dock', top: PANE_BOTTOM - 20, height: 30, tops: [-18, 3] },
    ] as const)(
      'keeps the totals off a control on the right edge ($layout, $top)',
      ({ layout, top, height, tops }) => {
        const control = { left: CANVAS_WIDTH - 15, top, bottom: top + height };
        const { rectsOf, scene } = buildScene(
          [createMap(buckets, { cumulative, layout })],
          undefined,
          { edgeControl: control },
        );
        const markers = rectsOf([
          ...scene.plotCommands,
          ...scene.overlayCommands,
        ])
          .filter((rect) => rect.width === 2)
          .map((rect) => rect.y);
        expect(markers).toEqual([PANE_BOTTOM + tops[0], PANE_TOP + tops[1]]);
      },
    );

    it.each([
      { price: 110, top: PANE_BOTTOM - 20 },
      { price: 185, top: PANE_TOP - 10 },
    ])(
      'leaves a total under a control on the right edge sooner than past the price ($price)',
      ({ price, top }) => {
        const { rectsOf, scene } = buildScene(
          [
            createMap(
              [
                { ...buckets[2], priceLow: 102, priceHigh: 104 },
                { ...buckets[0], priceLow: 196, priceHigh: 198 },
              ],
              { cumulative, layout: 'rail' },
            ),
          ],
          undefined,
          {
            edgeControl: { left: CANVAS_WIDTH - 15, top, bottom: top + 30 },
            referencePrice: price,
          },
        );
        const markers = rectsOf(scene.overlayCommands).filter(
          (rect) => rect.width === 2,
        );
        expect(markers.map((rect) => rect.y)).toEqual([
          PANE_BOTTOM - 18,
          PANE_TOP + 3,
        ]);
      },
    );

    it('fills under the line in the area style', () => {
      const { paintOf, scene } = buildScene([
        createMap(buckets, { cumulative: { ...cumulative, style: 'area' } }),
      ]);

      const areas = scene.plotBackgroundCommands.flatMap((command) =>
        command.kind === 'polygon' ? [command] : [],
      );
      expect(areas).toHaveLength(2);
      expect(paintOf(areas[1])).toEqual({ color: '#00ff00', opacity: 0.14 });
      expect(areas[1].points[0]).toEqual({ x: PLOT_RIGHT, y: yOf(165) });
      expect(areas[1].points.at(-1)).toEqual({ x: PLOT_RIGHT, y: PANE_TOP });
    });

    it.each(['dock', 'rail'] as const)(
      'draws the %s area colors below the bars without changing the lines',
      (layout) => {
        const { paintOf, scene } = buildScene([
          createMap(buckets, {
            layout,
            backgroundColor: '#ffffff',
            cumulative: {
              ...cumulative,
              style: 'area',
              areaColors: { long: '#ffeeee', short: '#eeffee' },
            },
          }),
        ]);
        const commands =
          layout === 'rail'
            ? scene.overlayCommands
            : [...scene.plotBackgroundCommands, ...scene.plotCommands];
        const areas = commands.filter((command) => command.kind === 'polygon');
        expect(areas.map(paintOf)).toEqual([
          { color: '#ffeeee', opacity: 1 },
          { color: '#eeffee', opacity: 1 },
        ]);
        const firstBar = commands.findIndex(
          (command) =>
            command.kind === 'rect' && command.paint !== 'background',
        );
        expect(commands.indexOf(areas[1])).toBeLessThan(firstBar);
        if (layout === 'rail') {
          expect(commands.indexOf(areas[0])).toBeGreaterThan(
            commands.findIndex((command) => command.kind === 'rect'),
          );
        }
        const lines = commands.filter((command) => command.kind === 'polyline');
        expect(lines.map((line) => paintOf(line)?.color)).toEqual([
          '#ff0000',
          '#00ff00',
        ]);
      },
    );

    describe.each(['left', 'right'] as const)('docked on the %s', (docked) => {
      const box = { width: PLOT_WIDTH, x: PLOT_LEFT };
      const rect = (y: number, end: number) => ({ ...box, height: end - y, y });
      // Both totals are 15 high, 3 from their end of the pane (24 to 224), with
      // the price at 124.
      const clear = (
        marks = [rect(24, 35), rect(210, 221)],
        candles: typeof marks = [],
        shown = buckets,
        referencePrice = 150,
      ) => {
        const style = { guideColor: '#111111', side: docked };
        const map = createMap(shown, { ...style, cumulative });
        const cornerControl = { ...CORNER, top: 260 };
        const { scene } = buildScene([map], undefined, {
          cornerControl,
          referencePrice,
        });
        clearTradingViewNativeLiquidationMapTotals({
          getCandles: () => candles,
          marks,
          totals: scene.plotTotals,
        });
        return scene.plotTotals?.map((total) => total.rect.y);
      };

      it('moves a total off marks, towards the price', () => {
        expect(clear([], [rect(20, 90)])).toEqual([206, 27]);
        expect(clear()).toEqual([192, 38]);
        // Past the candles too, each of which starts where the last one ends.
        const candles = [rect(20, 60), rect(58, 90), rect(180, 220)];
        expect(clear(undefined, candles)).toEqual([162, 93]);
        // Under the candles without room, in the pane, not past the other total.
        const marks = [rect(24, 35)];
        expect(clear(marks, [rect(20, 200)])).toEqual([206, 38]);
        expect(clear(marks, [rect(20, 230)], buckets.slice(0, 2))).toEqual([
          38,
        ]);
        expect(clear([rect(24, 200)])).toEqual([206, 27]);
        // The other corner is not free either while that side has no total.
        expect(clear([rect(24, 200)], [], buckets.slice(0, 2))).toEqual([27]);
      });

      it('moves a total under the candles sooner than past the price', () => {
        // Clear of the candles, both had a place on the other side.
        const candles = [rect(20, 130), rect(110, 221)];
        expect(clear([rect(24, 35)], candles.slice(0, 1))).toEqual([206, 38]);
        expect(clear([rect(210, 221)], candles.slice(1))).toEqual([192, 27]);
      });

      it('leaves a total in its corner without a place before the price', () => {
        // The last place ends beside the price, one pixel less has none.
        expect(clear([rect(24, 103)])).toEqual([206, 106]);
        expect(clear([rect(24, 104)])).toEqual([206, 27]);
        expect(clear([rect(145, 221)])).toEqual([127, 27]);
        expect(clear([rect(144, 221)])).toEqual([206, 27]);
      });

      it('leaves a total in its corner on a side lower than it', () => {
        const [short, long] = [
          { priceLow: 196, priceHigh: 198, side: 'short' as const },
          { priceLow: 102, priceHigh: 104, side: 'long' as const },
        ].map((bucket) => [{ ...bucket, notionalUsd: 1000 }]);
        // 10px from the price to the end of the pane.
        expect(clear([rect(24, 35)], [], short, 195)).toEqual([27]);
        expect(clear([rect(210, 221)], [], long, 105)).toEqual([206]);
      });
    });

    it('leaves out ranges already traded through', () => {
      const { scene } = buildScene([
        createMap(buckets, {
          cumulative,
          guideColor: '#111111',
          tradedPriceRange: { high: 171, low: 150 },
        }),
      ]);

      const texts = scene.plotCommands.flatMap((command) =>
        command.kind === 'text' ? [command.text] : [],
      );
      expect(texts).toEqual(['Longs $2K', 'Shorts $3K']);
    });
  });

  describe('layouts', () => {
    const buckets: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 },
      { priceLow: 110, priceHigh: 120, side: 'long', notionalUsd: 250 },
    ];

    it('draws a ribbon of cells shaded by notional', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap(buckets, {
          cumulative: { longLabel: 'L', shortLabel: 'S', style: 'line' },
          layout: 'ribbons',
        }),
      ]);

      const cells = rectsOf(scene.plotCommands);
      expect(cells).toEqual([
        expect.objectContaining({ x: PLOT_RIGHT - 11, width: 11 }),
        expect.objectContaining({ x: PLOT_RIGHT - 11, width: 11 }),
      ]);
      expect(cells.map((cell) => paintOf(cell)?.opacity)).toEqual([0.95, 0.24]);
      // No running totals on a ribbon.
      expect(
        scene.plotCommands.some((command) => command.kind === 'polyline'),
      ).toBe(false);
    });

    it('draws in the price axis under its labels', () => {
      const { rectsOf, scene } = buildScene([
        createMap(buckets, { layout: 'axis', side: 'left' }),
      ]);

      expect(scene.axisCommands[0]).toEqual({
        kind: 'clip',
        rect: {
          height: 200,
          width: CANVAS_WIDTH - PRICE_AXIS_X,
          x: PRICE_AXIS_X,
          y: PANE_TOP,
        },
      });
      // Always on the right, the whole axis wide for the largest.
      expect(rectsOf(scene.axisCommands)[0]).toMatchObject({
        x: PRICE_AXIS_X,
        width: CANVAS_WIDTH - PRICE_AXIS_X,
      });
    });

    it('draws a rail at the end of a grown price axis, over everything', () => {
      const { paintOf, rectsOf, scene } = buildScene([
        createMap(buckets, {
          backgroundColor: '#ffffff',
          cumulative: {
            longLabel: 'Longs',
            shortLabel: 'Shorts',
            style: 'line',
          },
          guideColor: '#111111',
          layout: 'rail',
        }),
      ]);

      const railLeft =
        CANVAS_WIDTH - TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH;
      expect(scene.plotCommands).toEqual([]);
      const [background, separator] = rectsOf(scene.overlayCommands);
      expect(background).toMatchObject({ x: railLeft, width: 64 });
      expect(paintOf(background)).toEqual({ color: '#ffffff', opacity: 1 });
      expect(separator).toMatchObject({ x: railLeft, width: 1 });
      expect(scene.coveredRects).toEqual([
        { height: PRICE_CHART_HEIGHT, width: 64, x: railLeft, y: PANE_TOP },
      ]);
      // A rail shows the amounts alone.
      expect(
        scene.overlayCommands.flatMap((command) =>
          command.kind === 'text' ? [command.text] : [],
        ),
      ).toEqual(['$250', '$1K']);
    });

    it('draws a rail before the plot on the left', () => {
      const { rectsOf, scene } = buildScene([
        createMap(buckets, {
          backgroundColor: '#ffffff',
          guideColor: '#111111',
          layout: 'rail',
          side: 'left',
        }),
      ]);

      const rects = rectsOf(scene.stripCommands ?? []);
      expect(rects[0]).toMatchObject({ x: PLOT_LEFT - 64, width: 64 });
      // The separator on its inner edge, bars from the outer one.
      expect(rects[1]).toMatchObject({ x: PLOT_LEFT - 1, width: 1 });
      expect(rects[2]).toMatchObject({ x: PLOT_LEFT - 64, width: 64 });
      expect([...scene.overlayCommands, ...scene.coveredRects]).toEqual([]);
    });

    it('covers the end of the plot with a rail on the right of a chart without a price axis', () => {
      const { scene } = buildScene(
        [createMap(buckets, { backgroundColor: '#ffffff', layout: 'rail' })],
        undefined,
        { canvasWidth: PRICE_AXIS_X },
      );

      expect(scene.coveredRects).toEqual([
        {
          height: PRICE_CHART_HEIGHT,
          width: 64,
          x: PLOT_LEFT + PLOT_WIDTH - 64,
          y: PANE_TOP,
        },
      ]);
    });

    it.each(['dock', 'ribbons', 'axis'] as const)(
      'covers nothing in the %s layout, drawn under the candles and lines',
      (layout) => {
        const { scene } = buildScene([
          createMap(buckets, { backgroundColor: '#ffffff', layout }),
        ]);

        expect(scene.overlayCommands).toEqual([]);
        expect(scene.coveredRects).toEqual([]);
      },
    );
  });

  describe('with the pointer in the column of the map', () => {
    const buckets: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 },
      { priceLow: 110, priceHigh: 120, side: 'long', notionalUsd: 250 },
    ];

    const map = createMap(buckets, { guideColor: '#111111' });
    const point = { x: PLOT_RIGHT - 10, y: yOf(115) };

    it('anchors the summary to the bar and never shades the hovered row or mirror', () => {
      const { scene, paintOf, rectsOf } = buildScene([map], point);
      expect(scene.hover).toMatchObject({
        anchor: { x: near(PLOT_RIGHT - 112), y: yOf(115) - 0.25 },
        bucket: buckets[1],
        componentId: 'map',
        groupIndex: 0,
        priceHigh: 120,
        priceLow: 110,
        referencePrice: 150,
        side: 'right',
      });
      const rects = rectsOf(scene.plotCommands);
      expect(rects).toHaveLength(3);
      expect(
        rects.find((rect) => paintOf(rect)?.drawStyle === 'stroke'),
      ).toMatchObject({
        x: near(PLOT_RIGHT - 28 - 0.5),
        width: near(29),
        y: yOf(120) - 0.5,
      });
      expect(
        scene.plotCommands.some((command) => command.kind === 'line'),
      ).toBe(false);
    });

    it('keeps the card aligned across bars and clears it when the pointer leaves', () => {
      const left = createMap(buckets, { side: 'left' });
      const first = buildScene([left], { x: 10, y: yOf(115) });
      const next = buildScene([left], { x: 50, y: yOf(185) });
      expect(first.scene.hover?.anchor.x).toEqual(near(112));
      expect(next.scene.hover?.anchor.x).toBe(first.scene.hover?.anchor.x);
      expect(buildScene([left]).scene.hover).toBeUndefined();
    });

    it('ignores both empty prices and the blank column beside a short bar', () => {
      const grid = createMap(buckets, {}, { priceRatio: 1.25 });
      expect(
        buildScene([grid], { ...point, y: yOf(160) }).scene.hover,
      ).toBeUndefined();
      expect(
        buildScene([grid], { ...point, x: PLOT_RIGHT - 100 }).scene.hover,
      ).toBeUndefined();
    });

    // OK-69766: at a fixed x the middle bar falls short of the pointer.
    it.each(['left', 'right'] as const)(
      'follows successive rows on the %s only after hitting a bar',
      (side) => {
        const rows = [1000, 250, 900].map((notionalUsd, index) => ({
          ...buckets[1],
          priceLow: 130 - index * 5,
          priceHigh: 135 - index * 5,
          notionalUsd,
        }));
        const column = createMap(rows, { side });
        // A hover on the previous symbol must not activate this map.
        let activeComponentId: string | undefined = 'other-map';
        const move = (price: number, distance = 40) => {
          const { hover } = buildScene([column], {
            x: side === 'left' ? distance : PLOT_RIGHT - distance,
            y: yOf(price),
            activeComponentId,
          }).scene;
          activeComponentId = hover?.componentId;
          return hover?.bucket;
        };
        expect(move(127)).toBeUndefined();
        expect(move(132)).toBe(rows[0]);
        expect(move(127)).toBe(rows[1]);
        expect(move(122)).toBe(rows[2]);
        expect(move(127)).toBe(rows[1]);
        expect(move(127, 113)).toBeUndefined();
        expect(move(127)).toBeUndefined();
        expect(move(127, 10)).toBe(rows[1]);
        expect(move(140)).toBeUndefined();
      },
    );

    it('starts a bar under a control on the right edge beside it', () => {
      const rail = createMap(buckets, {
        guideColor: '#111111',
        layout: 'rail',
      });
      // 20 px wide, on the rows of the longs: their bar would be 16 px.
      const edgeControl = {
        left: CANVAS_WIDTH - 20,
        top: yOf(118),
        bottom: yOf(112),
      };
      const build = (x: number, price = 115) =>
        buildScene([rail], { x, y: yOf(price) }, { edgeControl });
      const { rectsOf, scene } = build(CANVAS_WIDTH - 25);
      // A quarter of the 44 px left of the control, and the shorts as before.
      expect(rectsOf(scene.overlayCommands)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ x: CANVAS_WIDTH - 31, width: 11 }),
          expect.objectContaining({ x: CANVAS_WIDTH - 64, width: 64 }),
        ]),
      );
      expect(scene.hover).toMatchObject({ priceLow: 110, priceHigh: 120 });
      expect(
        rectsOf(scene.overlayCommands).find(
          (rect) => rect.y === yOf(120) - 0.5,
        ),
      ).toMatchObject({ x: CANVAS_WIDTH - 31.5, width: 12 });
      // Past its end, and on the control: no bar there.
      expect(build(CANVAS_WIDTH - 35).scene.hover).toBeUndefined();
      expect(build(CANVAS_WIDTH - 10).scene.hover).toBeUndefined();
      expect(
        buildScene(
          [rail],
          { x: CANVAS_WIDTH - 10, y: yOf(115), activeComponentId: 'map' },
          { edgeControl },
        ).scene.hover,
      ).toBeUndefined();
      expect(build(CANVAS_WIDTH - 10, 185).scene.hover).toBeDefined();
      // A ribbon has no width to give way with: it stays whole.
      const ribbons = [createMap(buckets, { layout: 'ribbons' })];
      const pointer = { x: PLOT_RIGHT - 2, y: yOf(115) };
      const beside = { edgeControl: { ...edgeControl, left: PLOT_RIGHT - 8 } };
      expect(buildScene(ribbons, pointer, beside).scene.hover).toBeDefined();
    });

    // OK-70095: the button of the drawing tools, open and collapsed. A bar of
    // 5% ends under it in every one of these columns.
    it.each([
      { layout: 'dock', columnWidth: 112, reach: 7, length: 5.25 },
      { layout: 'dock', columnWidth: 112, reach: 26, length: 4.3 },
      { layout: 'rail', columnWidth: 64, reach: 7, length: 2.85 },
      { layout: 'rail', columnWidth: 64, reach: 26, length: 1.9 },
      // Past a narrow column, for which half of its width counts.
      { layout: 'dock', columnWidth: 40, reach: 26, length: 1 },
    ] as const)(
      'starts a bar beside a control $reach px over the left edge ($layout, $columnWidth px)',
      ({ layout, columnWidth, reach, length }) => {
        const [short] = buckets;
        const long = { ...buckets[1], notionalUsd: 50 };
        const maxWidthRatio = columnWidth / PLOT_WIDTH;
        const props = { layout, maxWidthRatio, side: 'left' } as const;
        const edge = layout === 'rail' ? PLOT_LEFT - 64 : PLOT_LEFT;
        const cornerControl = {
          top: yOf(118),
          bottom: yOf(112),
          right: edge + reach,
        };
        const build = (x: number, price = 115) =>
          buildScene(
            [createMap([short, long], props)],
            { x: edge + x, y: yOf(price) },
            { cornerControl },
          );
        const { rectsOf, scene } = build(reach);
        expect(scene.hover).toMatchObject({ bucket: long });
        expect(
          rectsOf([...scene.plotCommands, ...(scene.stripCommands ?? [])]),
        ).toEqual([
          expect.objectContaining({ x: edge, width: near(columnWidth) }),
          expect.objectContaining({ x: edge + reach, width: near(length) }),
        ]);
        expect(build(reach + length - 0.1).scene.hover).toBeDefined();
        // Past its end, and on the control: no bar there.
        expect(build(reach + length + 0.1).scene.hover).toBeUndefined();
        expect(build(reach - 0.1).scene.hover).toBeUndefined();
        // Beside other rows the control is not in the way.
        expect(build(0, 185).scene.hover).toMatchObject({ bucket: short });
      },
    );

    it('reports nothing outside the column', () => {
      const { scene } = buildScene([createMap(buckets)], {
        x: PLOT_RIGHT - 200,
        y: yOf(115),
      });

      expect(scene.hover).toBeUndefined();
    });
  });

  describe('without liquidations', () => {
    const buildNote = (
      text: string,
      props: Pick<IMapProps, 'layout' | 'side'>,
      control = {},
    ) => {
      const colors = { backgroundColor: '#ffffff', color: '#999999' };
      return buildScene(
        [createMap([], { ...props, emptyNote: { ...colors, text } })],
        { x: PLOT_RIGHT - 5, y: PANE_BOTTOM - 10 },
        { cornerControl: { ...CORNER, top: PANE_BOTTOM - 10, ...control } },
      );
    };

    it.each([
      { layout: 'dock', side: 'right', x: LABEL_RIGHT - 50, y: -18 },
      { layout: 'axis', side: 'left', x: LABEL_RIGHT - 50, y: -18 },
      // Over the control in the corner.
      { layout: 'ribbons', side: 'left', x: PLOT_LEFT, y: -28 },
      { layout: 'rail', side: 'left', x: PLOT_LEFT, y: -28 },
    ] as const)(
      'says so under the candles, on the edge of the plot ($layout, $side)',
      ({ layout, side, x, y }) => {
        const { paintOf, scene } = buildNote('No data', { layout, side });
        const top = PANE_BOTTOM + y;
        const [box, text] = scene.plotCommands;
        expect(scene).toEqual({
          axisCommands: [],
          coveredRects: [],
          hidesHorizontalGrid: false,
          overlayCommands: [],
          plotBackgroundCommands: [],
          plotCommands: [
            expect.objectContaining({ height: 15, width: 50, x, y: top }),
            expect.objectContaining({ text: 'No data', x: x + 4, y: top + 11 }),
          ],
          plotTotals: [{ commands: [text], limitY: PANE_TOP, rect: box }],
          stripCommands: layout === 'rail' ? [] : undefined,
        });
        expect(paintOf(text)).toEqual({ color: '#999999', opacity: 1 });
      },
    );

    it('keeps its start in a narrow plot and its place in a low one or beside a strip', () => {
      // Too long, and under the control without being at the edge.
      for (const [chars, x] of [
        [160, PLOT_LEFT],
        [59, 12],
      ]) {
        const { scene } = buildNote('N'.repeat(chars), { side: 'right' });
        expect(scene.plotCommands[0]).toMatchObject({ x, y: PANE_BOTTOM - 28 });
      }
      for (const control of [
        { top: PANE_TOP + 9 },
        // Over the strip of a rail, before the plot.
        { right: PLOT_LEFT - 38 },
      ]) {
        const { scene } = buildNote('No data', { side: 'left' }, control);
        expect(scene.plotCommands[0]).toMatchObject({ y: PANE_BOTTOM - 18 });
      }
    });

    it('moves up off lines and their labels, not off candles and marks', () => {
      const all = { width: PLOT_WIDTH, x: PLOT_LEFT };
      const rect = (y: number, height: number) => ({
        ...all,
        height,
        y: PANE_BOTTOM + y,
      });
      const clear = (
        lines: ReturnType<typeof rect>[],
        others: typeof lines = [],
      ) => {
        const { scene } = buildNote('No data', { side: 'right' });
        clearTradingViewNativeLiquidationMapTotals({
          getCandles: () => others,
          lines,
          marks: [...lines, ...others],
          totals: scene.plotTotals,
        });
        const [box, text] = scene.plotCommands.flatMap((command) =>
          'y' in command ? [command.y - PANE_BOTTOM] : [],
        );
        // As one.
        expect(text).toBe(box + 11);
        return box;
      };
      expect(clear([])).toBe(-18);
      expect(clear([], [rect(-30, 20)])).toBe(-18);
      // 15 high and 3 over the line, or over the next one where it reaches it.
      expect(clear([rect(-10, 8)])).toBe(-28);
      expect(clear([rect(-10, 8)], [rect(-30, 20)])).toBe(-28);
      expect(clear([rect(-10, 8), rect(-40, 20)])).toBe(-58);
      // Beside it, and where they leave no room in the pane.
      expect(clear([{ ...rect(-10, 8), width: 20 }])).toBe(-18);
      expect(clear([rect(-PRICE_CHART_HEIGHT, 190)])).toBe(-18);
    });
  });

  describe('with levels, none of them in view', () => {
    const buildLevel = (
      level: { priceLow: number; priceHigh: number },
      props: Partial<IMapProps> = {},
      canvasWidth = CANVAS_WIDTH,
    ) => {
      const { scene } = buildScene(
        [
          createMap([{ ...level, notionalUsd: 1000, side: 'short' }], {
            backgroundColor: '#ffffff',
            cumulative: { longLabel: 'L', shortLabel: 'S', style: 'line' },
            emptyNote: { backgroundColor: '#fff', color: '#999', text: 'None' },
            guideColor: '#111111',
            ...props,
          }),
        ],
        undefined,
        { canvasWidth, cornerControl: { ...CORNER, top: PANE_BOTTOM - 10 } },
      );
      const texts = [
        ...scene.plotCommands,
        ...scene.axisCommands,
        ...scene.overlayCommands,
        ...(scene.stripCommands ?? []),
      ].flatMap((command) =>
        command.kind === 'text' ? [[command.text, command.x, command.y]] : [],
      );
      return { scene, texts };
    };

    it.each([
      { layout: 'dock', side: 'right', x: LABEL_RIGHT - 32 },
      { layout: 'axis', side: 'left', x: LABEL_RIGHT - 32 },
      { layout: 'ribbons', side: 'right', x: LABEL_RIGHT - 32 },
      { layout: 'rail', side: 'right', x: LABEL_RIGHT - 32 },
      // Without a price axis the rail covers the end of the plot.
      { layout: 'rail', side: 'right', x: LABEL_RIGHT - 64 - 32, axis: 0 },
      // Over the control in the corner.
      { layout: 'dock', side: 'left', x: PLOT_LEFT },
      { layout: 'ribbons', side: 'left', x: PLOT_LEFT },
      { layout: 'rail', side: 'left', x: PLOT_LEFT },
    ] as const)(
      'says so in place of the bars and the totals ($layout, $side, $x)',
      ({ layout, side, x, ...others }) => {
        const { scene, texts } = buildLevel(
          { priceLow: 210, priceHigh: 220 },
          { layout, side },
          'axis' in others ? PRICE_AXIS_X : undefined,
        );
        const y = PANE_BOTTOM - (x === PLOT_LEFT ? 28 : 18);
        expect(texts).toEqual([['None', x + 4, y + 11]]);
        expect(scene.plotCommands).toContainEqual(
          expect.objectContaining({ height: 15, width: 32, x, y }),
        );
      },
    );

    it.each([
      ['a bar', 155, 160],
      ['the end of a bar without a total', 199, 210],
      ['a row of pixels', 199.5, 199.6],
      ['a bar the price is past', 130, 140],
    ])('says nothing beside %s', (_, priceLow, priceHigh) => {
      const { scene, texts } = buildLevel({ priceLow, priceHigh });
      expect(scene.plotCommands).toContainEqual(
        expect.objectContaining({
          customPaintId: expect.stringContaining(':short') as string,
          kind: 'rect',
        }),
      );
      expect(texts.map(([text]) => text)).not.toContain('None');
    });
  });

  it('shades the plot between the price and a what-if price', () => {
    const { paintOf, scene } = buildScene([
      createMap(
        [{ priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 }],
        { whatIf: { color: '#0000ff', price: 170 } },
      ),
    ]);

    const shade = scene.plotCommands.find(
      (command) =>
        command.kind === 'rect' && paintOf(command)?.opacity === 0.08,
    );
    expect(shade).toMatchObject({
      x: PLOT_LEFT,
      width: PLOT_WIDTH,
      y: yOf(170),
      height: 40,
    });
  });

  describe('changes since the previous snapshot', () => {
    function drawChange(previousNotionalUsd: number) {
      return buildScene([
        createMap(
          [
            { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 },
            {
              priceLow: 160,
              priceHigh: 170,
              side: 'short',
              notionalUsd: 500,
              previousNotionalUsd,
            },
          ],
          { guideColor: '#111111', showChanges: true },
        ),
      ]);
    }

    it('darkens the length a range gained', () => {
      const { paintOf, scene } = drawChange(250);

      // The bar, then the 28px it gained at its end, solid and darkened.
      const rects = scene.plotCommands.filter(
        (command) => command.kind === 'rect' && command.y === yOf(170),
      );
      expect(
        rects.map((command) => ({
          paint: paintOf(command),
          width: command.kind === 'rect' ? command.width : 0,
          x: command.kind === 'rect' ? command.x : 0,
        })),
      ).toEqual([
        {
          paint: { color: '#00ff00', opacity: 0.75 },
          width: near(56),
          x: near(PLOT_RIGHT - 56),
        },
        {
          paint: { color: '#00ff00', opacity: 1 },
          width: near(28),
          x: near(PLOT_RIGHT - 56),
        },
        {
          paint: { color: '#111111', opacity: 0.4 },
          width: near(28),
          x: near(PLOT_RIGHT - 56),
        },
      ]);
    });

    it('fades the length a range gained once the price went through it', () => {
      // The price went up through the lower range, not the upper one.
      const { paintOf, scene } = buildScene([
        createMap(
          [
            {
              priceLow: 180,
              priceHigh: 190,
              side: 'short',
              notionalUsd: 1000,
              previousNotionalUsd: 500,
            },
            {
              priceLow: 160,
              priceHigh: 170,
              side: 'short',
              notionalUsd: 500,
              previousNotionalUsd: 250,
            },
          ],
          {
            guideColor: '#111111',
            showChanges: true,
            tradedPriceRange: { high: 171, low: 150 },
          },
        ),
      ]);

      // The bar, then what it gained, solid and darkened.
      const paintsAt = (price: number) =>
        scene.plotCommands
          .filter(
            (command) => command.kind === 'rect' && command.y === yOf(price),
          )
          .map((command) => paintOf(command));
      expect(paintsAt(190)).toEqual([
        { color: '#00ff00', opacity: 0.75 },
        { color: '#00ff00', opacity: 1 },
        { color: '#111111', opacity: 0.4 },
      ]);
      expect(paintsAt(170)).toEqual([
        { color: '#00ff00', opacity: 0.1875 },
        { color: '#00ff00', opacity: 0.25 },
        { color: '#111111', opacity: 0.1 },
      ]);
    });

    it('outlines the length a range had before it shrank', () => {
      const { paintOf, scene } = drawChange(1000);

      const outline = scene.plotCommands.find(
        (command) => command.kind === 'rect' && paintOf(command)?.dash,
      );
      expect(outline).toMatchObject({
        x: near(PLOT_RIGHT - 112),
        width: near(111.5),
        y: yOf(170) + 0.5,
      });
      expect(paintOf(outline!)).toMatchObject({
        drawStyle: 'stroke',
        opacity: 0.7,
      });
    });

    it.each([
      ['shrank', 3, 1],
      ['grew', 1, 3],
    ])(
      'marks nothing on a range under the shortest bar that %s',
      (_name, previousNotionalUsd, notionalUsd) => {
        // Both lengths are under a pixel of the 112px column, and both bars
        // draw one pixel long.
        const { paintOf, scene } = buildScene([
          createMap(
            [
              {
                priceLow: 180,
                priceHigh: 190,
                side: 'short',
                notionalUsd: 1000,
              },
              {
                priceLow: 160,
                priceHigh: 170,
                side: 'short',
                notionalUsd,
                previousNotionalUsd,
              },
            ],
            { guideColor: '#111111', showChanges: true },
          ),
        ]);

        const rects = scene.plotCommands.filter(
          (command) =>
            command.kind === 'rect' &&
            (command.y === yOf(170) || command.y === yOf(170) + 0.5),
        );
        expect(
          rects.map((command) => ({
            paint: paintOf(command),
            width: command.kind === 'rect' ? command.width : 0,
          })),
        ).toEqual([{ paint: { color: '#00ff00', opacity: 0.75 }, width: 1 }]);
      },
    );

    it('measures the length a range gained from the shortest bar', () => {
      // 3 of 1000 is a third of a pixel, drawn one pixel long; 500 is 56px.
      const { paintOf, scene } = drawChange(3);

      const gained = scene.plotCommands.filter(
        (command) =>
          command.kind === 'rect' &&
          command.y === yOf(170) &&
          paintOf(command)?.opacity === 1,
      );
      expect(gained).toEqual([
        expect.objectContaining({ width: near(55), x: near(PLOT_RIGHT - 56) }),
      ]);
    });

    it('puts a dot past a range that appeared', () => {
      const { scene } = drawChange(0);

      expect(scene.plotCommands).toContainEqual(
        expect.objectContaining({
          kind: 'circle',
          cx: PLOT_RIGHT - 56 - 5,
          radius: 2.2,
        }),
      );
    });

    it('marks nothing while the map does not show changes', () => {
      const { scene } = buildScene([
        createMap([
          {
            priceLow: 160,
            priceHigh: 170,
            side: 'short',
            notionalUsd: 500,
            previousNotionalUsd: 0,
          },
        ]),
      ]);

      expect(
        scene.plotCommands.some((command) => command.kind === 'circle'),
      ).toBe(false);
    });
  });
});

describe('isTradingViewNativeLiquidationMapBucketOpen', () => {
  const long: ITradingViewNativeLiquidationMapBucket = {
    priceLow: 95,
    priceHigh: 96,
    side: 'long',
    notionalUsd: 1000,
  };
  const short: ITradingViewNativeLiquidationMapBucket = {
    priceLow: 104,
    priceHigh: 105,
    side: 'short',
    notionalUsd: 1000,
  };

  it('closes a range once the price has gone through it', () => {
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(long, 100, undefined),
    ).toBe(true);
    // Into the range is not through it.
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(long, 100, {
        low: 95.5,
        high: 100,
      }),
    ).toBe(true);
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(long, 100, {
        low: 95,
        high: 100,
      }),
    ).toBe(false);

    expect(
      isTradingViewNativeLiquidationMapBucketOpen(short, 100, {
        low: 100,
        high: 104.5,
      }),
    ).toBe(true);
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(short, 100, {
        low: 100,
        high: 105,
      }),
    ).toBe(false);
  });

  it('closes a range on the wrong side of the price', () => {
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(long, 95, undefined),
    ).toBe(false);
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(long, 95.5, undefined),
    ).toBe(true);
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(short, 105, undefined),
    ).toBe(false);
    // Without a price only the traded range decides.
    expect(
      isTradingViewNativeLiquidationMapBucketOpen(short, undefined, undefined),
    ).toBe(true);
  });
});

describe('getTradingViewNativeLiquidationMapAxisInset', () => {
  const bucket = {
    priceLow: 180,
    priceHigh: 190,
    side: 'short' as const,
    notionalUsd: 1000,
  };

  it('makes room for a rail on the right, also inside a group', () => {
    expect(
      getTradingViewNativeLiquidationMapAxisInset([
        {
          id: 'group',
          type: 'group',
          children: [createMap([bucket], { layout: 'rail' })],
        },
      ]),
    ).toBe(TRADING_VIEW_NATIVE_LIQUIDATION_MAP_RAIL_WIDTH);
  });

  it('needs no room for other layouts, a rail on the left or an empty map', () => {
    expect(
      getTradingViewNativeLiquidationMapAxisInset([createMap([bucket])]),
    ).toBe(0);
    expect(
      getTradingViewNativeLiquidationMapAxisInset([
        createMap([bucket], { layout: 'rail', side: 'left' }),
      ]),
    ).toBe(0);
    expect(
      getTradingViewNativeLiquidationMapAxisInset([
        createMap([], { layout: 'rail' }),
      ]),
    ).toBe(0);
  });
});

describe('formatTradingViewNativeLiquidationMapUsd', () => {
  it('keeps three significant digits', () => {
    expect(formatTradingViewNativeLiquidationMapUsd(93_299)).toBe('$93.3K');
    expect(formatTradingViewNativeLiquidationMapUsd(46_123_000)).toBe('$46.1M');
    expect(formatTradingViewNativeLiquidationMapUsd(999_950)).toBe('$1M');
    expect(formatTradingViewNativeLiquidationMapUsd(250)).toBe('$250');
    expect(formatTradingViewNativeLiquidationMapUsd(-1)).toBe('--');
  });
});
