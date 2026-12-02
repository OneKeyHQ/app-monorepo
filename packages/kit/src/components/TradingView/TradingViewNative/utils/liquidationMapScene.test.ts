import { TRADING_VIEW_NATIVE_CHART_TOP_PADDING } from '../chartConstants';

import { appendTradingViewNativeLiquidationMapCommands } from './liquidationMapScene';

import type {
  ITradingViewNativeChartSceneCommand,
  ITradingViewNativeChartScenePaintStyle,
} from './chartScene';
import type {
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeLiquidationMapBucket,
} from '../types';

const PLOT_LEFT = 4;
const PLOT_WIDTH = 400;
const PRICE_CHART_HEIGHT = 200;
const PANE_TOP = TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
const PANE_BOTTOM = PANE_TOP + PRICE_CHART_HEIGHT;

type IMapProps = Extract<
  ITradingViewNativeChartLeafComponent,
  { type: 'liquidationMap' }
>['props'];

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

// By default the pane shows prices 100 to 200 over 200px: 2px per unit of
// price, with the current price at 150.
function buildScene(
  components: ITradingViewNativeChartLeafComponent[],
  pointer?: { x: number; y: number },
  {
    maxPrice = 200,
    minPrice = 100,
  }: { maxPrice?: number; minPrice?: number } = {},
) {
  const commands: ITradingViewNativeChartSceneCommand[] = [];
  const customPaintStyles: Record<
    string,
    ITradingViewNativeChartScenePaintStyle
  > = {};
  const hover = appendTradingViewNativeLiquidationMapCommands({
    commands,
    components,
    crosshair: pointer ? { ...pointer, visible: true } : undefined,
    customPaintStyles,
    maxPrice,
    minPrice,
    plotLeft: PLOT_LEFT,
    plotWidth: PLOT_WIDTH,
    priceChartHeight: PRICE_CHART_HEIGHT,
    priceScaleMode: 'linear',
    referencePrice: 150,
  });
  const rects = commands.flatMap((command) =>
    command.kind === 'rect' ? [command] : [],
  );
  return { commands, customPaintStyles, hover, rects };
}

describe('TradingViewNative liquidation map scene', () => {
  it('adds nothing for a chart without a liquidation map', () => {
    const { commands, customPaintStyles } = buildScene([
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

    expect(commands).toEqual([]);
    expect(customPaintStyles).toEqual({});
  });

  it('draws one bar per bucket at its price range, sized by notional', () => {
    const { customPaintStyles, rects } = buildScene([
      createMap([
        { priceLow: 180, priceHigh: 190, side: 'short', notionalUsd: 1000 },
        { priceLow: 110, priceHigh: 120, side: 'long', notionalUsd: 250 },
      ]),
    ]);

    expect(rects).toHaveLength(2);
    const [shortBar, longBar] = rects;
    // 190 is 10 below the top of a 100-wide range: 20px into the pane.
    expect(shortBar).toMatchObject({
      customPaintId: 'liquidationMap:map:short',
      x: PLOT_LEFT,
      y: PANE_TOP + 20,
      // 20px tall, less the gap that separates it from the next level.
      height: 19,
      width: PLOT_WIDTH * 0.3,
    });
    expect(longBar).toMatchObject({
      customPaintId: 'liquidationMap:map:long',
      x: PLOT_LEFT,
      y: PANE_TOP + 160,
      height: 19,
      width: PLOT_WIDTH * 0.3 * 0.25,
    });
    expect(customPaintStyles['liquidationMap:map:short']).toEqual({
      color: '#00ff00',
      opacity: 0.45,
    });
    expect(customPaintStyles['liquidationMap:map:long']).toEqual({
      color: '#ff0000',
      opacity: 0.45,
    });
  });

  it('applies the width ratio and opacity of the component', () => {
    const { customPaintStyles, rects } = buildScene([
      createMap(
        [{ priceLow: 140, priceHigh: 150, side: 'long', notionalUsd: 10 }],
        { maxWidthRatio: 0.5, opacity: 0.8 },
      ),
    ]);

    expect(rects[0]?.width).toBe(PLOT_WIDTH * 0.5);
    expect(customPaintStyles['liquidationMap:map:long']?.opacity).toBe(0.8);
  });

  it('keeps bar lengths when the largest bucket is outside the pane', () => {
    const { rects } = buildScene([
      createMap([
        { priceLow: 300, priceHigh: 310, side: 'short', notionalUsd: 1000 },
        { priceLow: 140, priceHigh: 150, side: 'long', notionalUsd: 500 },
      ]),
    ]);

    expect(rects).toHaveLength(1);
    expect(rects[0]?.width).toBe(PLOT_WIDTH * 0.3 * 0.5);
  });

  it('clips a bucket that crosses the edge of the price pane', () => {
    const { rects } = buildScene([
      createMap([
        { priceLow: 195, priceHigh: 220, side: 'short', notionalUsd: 100 },
        { priceLow: 80, priceHigh: 105, side: 'long', notionalUsd: 100 },
      ]),
    ]);

    expect(rects).toHaveLength(2);
    expect(rects[0]?.y).toBe(PANE_TOP);
    expect(rects[0]?.height).toBe(9);
    expect(rects[1]?.y).toBe(PANE_BOTTOM - 10);
    expect((rects[1]?.y ?? 0) + (rects[1]?.height ?? 0)).toBeLessThanOrEqual(
      PANE_BOTTOM,
    );
  });

  it('shows the largest of the buckets that share a pixel row', () => {
    // 0.25 of price is half a pixel: four buckets land on one 2px row.
    const buckets = [100, 400, 200, 300].map(
      (notionalUsd, index): ITradingViewNativeLiquidationMapBucket => ({
        priceLow: 150 + index * 0.25,
        priceHigh: 150 + (index + 1) * 0.25,
        side: 'short',
        notionalUsd,
      }),
    );
    const { rects } = buildScene([
      createMap([
        ...buckets,
        { priceLow: 110, priceHigh: 120, side: 'long', notionalUsd: 800 },
      ]),
    ]);

    const shortBars = rects.filter(
      (rect) => rect.customPaintId === 'liquidationMap:map:short',
    );
    expect(shortBars).toHaveLength(1);
    expect(shortBars[0]).toMatchObject({
      height: 2,
      width: PLOT_WIDTH * 0.3 * 0.5,
    });
  });

  it('draws the finest grouping whose bars are tall enough', () => {
    // At 2px per unit of price, a bucket 0.5 wide is 1px tall and one 2 wide
    // is 4px tall.
    const fine = [0, 1, 2, 3].map(
      (index): ITradingViewNativeLiquidationMapBucket => ({
        priceLow: 150 + index * 0.5,
        priceHigh: 150 + (index + 1) * 0.5,
        side: 'short',
        notionalUsd: 100,
      }),
    );
    const coarse: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 150, priceHigh: 152, side: 'short', notionalUsd: 400 },
    ];

    const zoomedOut = buildScene([createMap([fine, coarse])]);
    expect(zoomedOut.rects).toHaveLength(1);
    expect(zoomedOut.rects[0]).toMatchObject({
      height: 3,
      width: PLOT_WIDTH * 0.3,
    });

    // The same groupings with the fine one already tall enough.
    const tallFine = fine.map((bucket, index) => ({
      ...bucket,
      priceLow: 150 + index * 2,
      priceHigh: 150 + (index + 1) * 2,
    }));
    const zoomedIn = buildScene([
      createMap([
        tallFine,
        [{ priceLow: 150, priceHigh: 158, side: 'short', notionalUsd: 400 }],
      ]),
    ]);
    expect(zoomedIn.rects).toHaveLength(4);
  });

  it('falls back to the coarsest grouping when none is tall enough', () => {
    const fine: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 150, priceHigh: 150.1, side: 'long', notionalUsd: 10 },
    ];
    const coarse: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 150, priceHigh: 150.5, side: 'long', notionalUsd: 50 },
    ];

    const { rects } = buildScene([createMap([fine, coarse])]);

    expect(rects).toHaveLength(1);
    expect(rects[0]).toMatchObject({ height: 2, width: PLOT_WIDTH * 0.3 });
  });

  describe('with the pointer in the column of the map', () => {
    // Shorts at 160-170 and 170-180, a long at 120-130. Price 175 is 50px
    // into the pane, and the column is the first 120px of the plot.
    const farShort: ITradingViewNativeLiquidationMapBucket = {
      priceLow: 170,
      priceHigh: 180,
      side: 'short',
      notionalUsd: 1_000_000,
      positionCount: 2,
      isolatedUsd: 1_000_000,
    };
    const buckets: ITradingViewNativeLiquidationMapBucket[] = [
      { priceLow: 160, priceHigh: 170, side: 'short', notionalUsd: 2_000_000 },
      farShort,
      { priceLow: 120, priceHigh: 130, side: 'long', notionalUsd: 93_299 },
    ];
    const overFarShort = { x: PLOT_LEFT + 10, y: PANE_TOP + 50 };

    it('highlights the bar of the row and reports its range', () => {
      const { customPaintStyles, hover, rects } = buildScene(
        [createMap(buckets)],
        overFarShort,
      );

      // Three bars and the hovered one drawn again on top.
      expect(rects).toHaveLength(4);
      expect(rects[3]).toMatchObject({
        customPaintId: 'liquidationMap:map:hovered',
        y: PANE_TOP + 40,
        width: PLOT_WIDTH * 0.3 * 0.5,
      });
      expect(customPaintStyles['liquidationMap:map:hovered']).toEqual({
        color: '#00ff00',
        opacity: 0.9,
      });
      expect(hover).toEqual({
        componentId: 'map',
        groupIndex: 0,
        priceLow: 170,
        priceHigh: 180,
        bucket: farShort,
        referencePrice: 150,
        // Past the end of the 60px bar, at the pointer's height.
        anchor: { x: PLOT_LEFT + 60, y: PANE_TOP + 50 },
      });
    });

    it('selects the row from anywhere in the column', () => {
      // Past the end of the bar, still inside the column.
      const { hover, rects } = buildScene([createMap(buckets)], {
        x: PLOT_LEFT + 100,
        y: PANE_TOP + 50,
      });

      expect(rects).toHaveLength(4);
      expect(hover?.bucket).toBe(farShort);
      expect(hover?.anchor).toEqual({ x: PLOT_LEFT + 100, y: PANE_TOP + 50 });
    });

    it('tints the whole row when given a color for it', () => {
      const { customPaintStyles, rects } = buildScene(
        [createMap(buckets, { hoveredRowColor: '#888888' })],
        overFarShort,
      );

      expect(rects).toHaveLength(5);
      // Across the column, under the highlighted bar.
      expect(rects[3]).toMatchObject({
        customPaintId: 'liquidationMap:map:hoveredRow',
        x: PLOT_LEFT,
        y: PANE_TOP + 40,
        width: PLOT_WIDTH * 0.3,
        height: 20,
      });
      expect(rects[4]?.customPaintId).toBe('liquidationMap:map:hovered');
      expect(customPaintStyles['liquidationMap:map:hoveredRow']).toEqual({
        color: '#888888',
        opacity: 0.12,
      });
    });

    it('reports the grouping it draws', () => {
      // At 2px per unit of price the fine buckets are 1px tall, so the coarse
      // grouping is the one in view.
      const fine: ITradingViewNativeLiquidationMapBucket[] = [
        { priceLow: 175, priceHigh: 175.5, side: 'short', notionalUsd: 100 },
      ];
      const { hover } = buildScene(
        [createMap([fine, [farShort]])],
        overFarShort,
      );

      expect(hover?.groupIndex).toBe(1);
      expect(hover?.bucket).toBe(farShort);
    });

    describe('on a price range without a bucket', () => {
      // Buckets double in price: 128-256, 256-512, 512-1024. The pane shows
      // 100 to 1100, 5 units of price per pixel; 400 is 140px into it.
      const grid: ITradingViewNativeLiquidationMapBucket[] = [
        { priceLow: 512, priceHigh: 1024, side: 'short', notionalUsd: 4e6 },
        { priceLow: 128, priceHigh: 256, side: 'long', notionalUsd: 1e6 },
      ];
      const pane = { maxPrice: 1100, minPrice: 100 };
      const overEmptyRange = { x: PLOT_LEFT + 10, y: PANE_TOP + 140 };

      it('reports the grid cell under the pointer', () => {
        const { hover, rects } = buildScene(
          [createMap(grid, { hoveredRowColor: '#888888' }, { priceRatio: 2 })],
          overEmptyRange,
          pane,
        );

        expect(hover?.bucket).toBeUndefined();
        expect(hover?.priceLow).toBeCloseTo(256, 9);
        expect(hover?.priceHigh).toBeCloseTo(512, 9);
        expect(hover?.anchor).toEqual(overEmptyRange);
        // No bar to highlight, only the row: 512 down to 256 is 117.6px to
        // 168.8px into the pane.
        expect(rects).toHaveLength(3);
        expect(rects[2]?.customPaintId).toBe('liquidationMap:map:hoveredRow');
        expect(rects[2]?.y).toBeCloseTo(PANE_TOP + 117.6, 6);
        expect(rects[2]?.height).toBeCloseTo(51.2, 6);
      });

      it('reports nothing when the grouping names no grid', () => {
        const { hover, rects } = buildScene(
          [createMap(grid, { hoveredRowColor: '#888888' })],
          overEmptyRange,
          pane,
        );

        expect(hover).toBeUndefined();
        expect(rects).toHaveLength(2);
      });
    });

    it('reports nothing outside the column', () => {
      // To the right of the column, at the price of a bar.
      const outside = buildScene([createMap(buckets)], {
        x: PLOT_LEFT + 121,
        y: PANE_TOP + 50,
      });
      expect(outside.hover).toBeUndefined();
      expect(outside.rects).toHaveLength(3);
      // Under the price pane.
      expect(
        buildScene([createMap(buckets)], {
          x: PLOT_LEFT + 10,
          y: PANE_BOTTOM + 10,
        }).hover,
      ).toBeUndefined();
      // Without a pointer.
      expect(buildScene([createMap(buckets)]).hover).toBeUndefined();
    });
  });

  it('skips buckets it cannot place', () => {
    const { rects } = buildScene([
      createMap([
        { priceLow: 150, priceHigh: 150, side: 'long', notionalUsd: 100 },
        { priceLow: 160, priceHigh: 150, side: 'long', notionalUsd: 100 },
        { priceLow: 150, priceHigh: 160, side: 'long', notionalUsd: 0 },
        { priceLow: NaN, priceHigh: 160, side: 'long', notionalUsd: 100 },
        { priceLow: 150, priceHigh: 160, side: 'long', notionalUsd: NaN },
      ]),
    ]);

    expect(rects).toEqual([]);
  });
});
