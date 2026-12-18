import { createDottedAreaSeriesPaneView } from './dottedAreaSeries';

import type {
  IDottedAreaData,
  IDottedAreaSeriesOptions,
} from './dottedAreaSeries';
import type {
  Coordinate,
  ICustomSeriesPaneRenderer,
  PaneRendererCustomData,
  Time,
} from 'lightweight-charts';

function renderRange(
  visibleRange: { from: number; to: number } | null,
  logicalTimes = [0, 1, 2, 3],
  options: Partial<IDottedAreaSeriesOptions> = {},
) {
  const pane = createDottedAreaSeriesPaneView();
  const context = {
    save: jest.fn(),
    restore: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    bezierCurveTo: jest.fn(),
    closePath: jest.fn(),
    clip: jest.fn(),
    arc: jest.fn(),
    fill: jest.fn(),
    stroke: jest.fn(),
    fillRect: jest.fn(),
    createLinearGradient: jest.fn(() => ({ addColorStop: jest.fn() })),
  };
  // Outside the visible range, the library retains coordinates from before resize.
  const data: PaneRendererCustomData<Time, IDottedAreaData> = {
    bars: [100, 0, 80, 300].map((x, index) => ({
      x,
      time: logicalTimes[index],
      originalData: { time: index as Time, value: index + 10 },
      barColor: '#008000',
    })),
    visibleRange,
    barSpacing: 80,
    conflationFactor: 1,
  };
  pane.update(data, {
    ...pane.defaultOptions(),
    patternSpacing: 1000,
    ...options,
  });
  const renderer = pane.renderer();
  const target = {
    useBitmapCoordinateSpace: (draw: (scope: unknown) => void) =>
      draw({
        context,
        horizontalPixelRatio: 1,
        verticalPixelRatio: 1,
        bitmapSize: { width: 160, height: 100 },
      }),
  } as unknown as Parameters<ICustomSeriesPaneRenderer['draw']>[0];
  renderer.draw(target, (price) => price as Coordinate, false);
  return context;
}

describe('dotted area resize', () => {
  it('rebuilds neighboring coordinates so the line and fill reach the pane edges', () => {
    const context = renderRange({ from: 1, to: 3 });
    expect(context.moveTo.mock.calls).toEqual([
      [-80, 100],
      [-80, 10],
    ]);
    expect(context.lineTo.mock.calls).toEqual([
      [-80, 10],
      [0, 11],
      [80, 12],
      [160, 13],
      [160, 100],
      [0, 11],
      [80, 12],
      [160, 13],
    ]);
    // The last visible point is not the actual series tail.
    expect(context.arc).not.toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      5.5,
      0,
      Math.PI * 2,
    );
  });

  it('draws crossing segments when only one point is visible', () => {
    const context = renderRange({ from: 1, to: 2 });
    expect(context.moveTo).toHaveBeenCalledWith(-80, 10);
    expect(context.lineTo).toHaveBeenCalledWith(80, 12);
    expect(context.stroke).toHaveBeenCalledTimes(1);
  });

  it('uses logical time gaps when rebuilding neighboring coordinates', () => {
    const context = renderRange({ from: 1, to: 3 }, [0, 3, 4, 7]);
    expect(context.moveTo).toHaveBeenCalledWith(-240, 10);
    expect(context.lineTo).toHaveBeenCalledWith(320, 13);
  });

  it('draws the tail marker only when the series tail is in the visible range', () => {
    const context = renderRange({ from: 2, to: 4 });
    expect(context.arc).toHaveBeenCalledWith(300, 13, 5.5, 0, Math.PI * 2);
  });

  it.each([null, { from: 2, to: 2 }])(
    'does not draw retained coordinates when no points are visible (%j)',
    (range) => {
      const context = renderRange(range);
      expect(context.stroke).not.toHaveBeenCalled();
      expect(context.clip).not.toHaveBeenCalled();
      expect(context.arc).not.toHaveBeenCalled();
    },
  );
});

describe('dotted area curve', () => {
  it('draws the line and the fill edge as curves through every point', () => {
    const context = renderRange({ from: 0, to: 4 }, undefined, {
      curved: true,
    });
    // Three segments for the fill edge and three for the stroke.
    expect(context.bezierCurveTo).toHaveBeenCalledTimes(6);
    expect(context.bezierCurveTo).toHaveBeenLastCalledWith(
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      300,
      13,
    );
  });

  it('stops the line at the cut time but keeps the full-series curve', () => {
    const full = renderRange({ from: 0, to: 4 }, undefined, {
      curved: true,
      showPattern: false,
    });
    const cut = renderRange({ from: 0, to: 4 }, undefined, {
      curved: true,
      showPattern: false,
      drawUntilTime: 1,
    });
    expect(cut.bezierCurveTo.mock.calls).toEqual(
      full.bezierCurveTo.mock.calls.slice(0, 1),
    );
  });

  it('skips the fill when the pattern is off', () => {
    const context = renderRange({ from: 0, to: 4 }, undefined, {
      curved: true,
      showPattern: false,
    });
    expect(context.clip).not.toHaveBeenCalled();
    expect(context.bezierCurveTo).toHaveBeenCalledTimes(3);
  });
});

describe('dotted area gradient ranges', () => {
  function renderGradient(
    gradientRanges: IDottedAreaSeriesOptions['gradientRanges'] | undefined,
  ) {
    const pane = createDottedAreaSeriesPaneView();
    const context = {
      save: jest.fn(),
      restore: jest.fn(),
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      bezierCurveTo: jest.fn(),
      closePath: jest.fn(),
      clip: jest.fn(),
      arc: jest.fn(),
      fill: jest.fn(),
      stroke: jest.fn(),
      fillRect: jest.fn(),
      createLinearGradient: jest.fn(() => ({ addColorStop: jest.fn() })),
    };
    // Like the library, each point reaches the renderer without its `time`.
    const data = {
      bars: [0, 40, 80, 120].map((x, index) => ({
        x,
        time: index,
        originalData: { value: 10 + index, chartTime: 1000 + index * 60 },
        barColor: '#008000',
      })),
      visibleRange: { from: 0, to: 4 },
      barSpacing: 40,
      conflationFactor: 1,
    } as unknown as PaneRendererCustomData<Time, IDottedAreaData>;
    pane.update(data, {
      ...pane.defaultOptions(),
      patternSpacing: 10,
      showGradient: gradientRanges !== undefined,
      gradientRanges: gradientRanges ?? [],
      gradientTopColor: 'strong',
      dottedGradientTopColor: 'faint',
    });
    const target = {
      useBitmapCoordinateSpace: (draw: (scope: unknown) => void) =>
        draw({
          context,
          horizontalPixelRatio: 1,
          verticalPixelRatio: 1,
          bitmapSize: { width: 160, height: 100 },
        }),
    } as unknown as Parameters<ICustomSeriesPaneRenderer['draw']>[0];
    pane.renderer().draw(target, (price) => price as Coordinate, false);
    return context;
  }

  it('fills the whole area with the gradient and leaves dots out of ranges', () => {
    const context = renderGradient([{ from: 1060, to: 1120 }]);
    const spans = context.fillRect.mock.calls.map(
      ([x, , width]) => [x, (x as number) + (width as number)] as number[],
    );
    // The range at full strength, then the dotted rest at its own strength.
    expect(spans).toEqual([
      [40, 80],
      [0, 40],
      [80, 120],
    ]);
    // Two area gradients, then the dots' own fade.
    expect(context.createLinearGradient).toHaveBeenCalledTimes(3);
    const stops = context.createLinearGradient.mock.results.flatMap(
      (result) =>
        (result.value as { addColorStop: jest.Mock<void, [number, string]> })
          .addColorStop.mock.calls,
    );
    expect(stops).toEqual(
      expect.arrayContaining([
        [0, 'strong'],
        [0, 'faint'],
      ]),
    );
    const dotXs = context.arc.mock.calls.map(([dotX]) => dotX as number);
    expect(dotXs.some((dotX) => dotX < 40)).toBe(true);
    expect(dotXs.some((dotX) => dotX >= 80)).toBe(true);
    expect(dotXs.some((dotX) => dotX >= 40 && dotX < 80)).toBe(false);
  });

  it('keeps the gradient under dots everywhere with an empty range list', () => {
    const context = renderGradient([]);
    expect(context.fillRect).toHaveBeenCalledTimes(1);
    expect(context.arc).toHaveBeenCalled();
  });

  it('draws the dots alone without ranges', () => {
    const context = renderGradient(undefined);
    expect(context.fillRect).not.toHaveBeenCalled();
    expect(context.arc).toHaveBeenCalled();
  });
});

describe('dotted area dot fade', () => {
  it('fades the dots from the pattern opacity down to the bottom one', () => {
    const context = renderRange({ from: 0, to: 4 }, undefined, {
      patternColor: '#008000',
      patternOpacity: 0.28,
      patternBottomOpacity: 0.08,
    });
    const stops = context.createLinearGradient.mock.results.flatMap(
      (result) =>
        (result.value as { addColorStop: jest.Mock<void, [number, string]> })
          .addColorStop.mock.calls,
    );
    expect(stops).toEqual([
      [0, 'rgba(0, 128, 0, 0.28)'],
      [1, 'rgba(0, 128, 0, 0.08)'],
    ]);
  });
});
