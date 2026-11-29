import assert from 'node:assert/strict';

import { TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT } from '../chartConstants';

import {
  createTradingViewNativeChartRuntimeState,
  getTradingViewNativeChartRuntimeVisiblePointRange,
  getTradingViewNativeViewportRequestEvent,
  reduceTradingViewNativeChartRuntime,
} from './chartRuntime';
import { getTradingViewNativeCandleX } from './chartViewport';

describe('TradingViewNative chart runtime', () => {
  it('starts at the newest candles with no active crosshair', () => {
    expect(createTradingViewNativeChartRuntimeState()).toEqual({
      crosshair: { visible: false, x: 0, y: 0 },
      viewport: { offset: 0, zoomScale: 1 },
    });
  });

  it('opens a denser viewport at the latest candle and retains manual zoom on updates', () => {
    const chartWidth = 320;
    const pointCount = 500;
    const state = reduceTradingViewNativeChartRuntime(
      createTradingViewNativeChartRuntimeState({ initialZoomScale: 0.45 }),
      { type: 'initialWidthMeasured', width: chartWidth },
    );
    const range = getTradingViewNativeChartRuntimeVisiblePointRange({
      state,
      chartWidth,
      pointCount,
    });
    expect(range.endIndex).toBe(pointCount);
    // At four hours per candle, a phone-sized plot covers over 19 days.
    expect((range.endIndex - range.startIndex) * 4).toBeGreaterThan(19 * 24);
    const zoomed = reduceTradingViewNativeChartRuntime(state, {
      type: 'zoomed',
      nextZoomScale: 1.5,
      anchorX: 120,
      chartWidth,
      pointCount,
    });
    expect(
      reduceTradingViewNativeChartRuntime(zoomed, {
        type: 'dataUpdated',
        appendedPointCount: 1,
        chartWidth,
        pointCount: pointCount + 1,
      }).viewport.zoomScale,
    ).toBe(1.5);
  });

  it('accepts a chart-width percentage as initial configuration', () => {
    expect(
      createTradingViewNativeChartRuntimeState({
        initialRightOffset: {
          type: 'chartWidthPercentage',
          value: 5,
        },
      }).viewport,
    ).toEqual({
      initialRightOffset: {
        type: 'chartWidthPercentage',
        value: 5,
      },
      initialRightOffsetResolved: true,
      offset: 0,
      zoomScale: 1,
    });
  });

  it('resolves the default from the first measured chart width only', () => {
    const state = createTradingViewNativeChartRuntimeState();
    const measuredState = reduceTradingViewNativeChartRuntime(state, {
      type: 'initialWidthMeasured',
      width: 500,
    });
    const resizedState = reduceTradingViewNativeChartRuntime(measuredState, {
      type: 'initialWidthMeasured',
      width: 1000,
    });

    expect(measuredState.viewport).toEqual({
      initialRightOffset: { type: 'pointCount', value: 2 },
      initialRightOffsetResolved: true,
      offset: 0,
      zoomScale: 1,
    });
    expect(resizedState).toBe(measuredState);
  });

  it('does not reset a user-adjusted viewport to the initial right offset', () => {
    const state = createTradingViewNativeChartRuntimeState({
      initialRightOffset: { type: 'pointCount', value: 2 },
    });
    const pannedState = reduceTradingViewNativeChartRuntime(state, {
      chartWidth: 100,
      hideCrosshair: false,
      offset: 10,
      pointCount: 40,
      type: 'panMoved',
      zoomScale: 1,
    });
    const updatedState = reduceTradingViewNativeChartRuntime(pannedState, {
      appendedPointCount: 1,
      chartWidth: 100,
      pointCount: 41,
      type: 'dataUpdated',
    });

    expect(state.viewport).toEqual({
      initialRightOffset: { type: 'pointCount', value: 2 },
      initialRightOffsetResolved: true,
      offset: 0,
      zoomScale: 1,
    });
    expect(pannedState.viewport).toEqual({
      initialRightOffset: { type: 'pointCount', value: 2 },
      initialRightOffsetResolved: true,
      offset: 10,
      zoomScale: 1,
    });
    expect(updatedState.viewport).toEqual({
      initialRightOffset: { type: 'pointCount', value: 2 },
      initialRightOffsetResolved: true,
      offset: 16,
      zoomScale: 1,
    });
  });

  it('preserves a historical viewport when candles are appended', () => {
    const state = {
      crosshair: { visible: false, x: 0, y: 0 },
      viewport: { offset: 24, zoomScale: 1 },
    };

    const nextState = reduceTradingViewNativeChartRuntime(state, {
      appendedPointCount: 2,
      chartWidth: 100,
      pointCount: 40,
      type: 'dataUpdated',
    });

    expect(nextState.viewport).toEqual({ offset: 36, zoomScale: 1 });
  });

  it('keeps a panned candle at its pixel position when a gap is filled to its right', () => {
    const chartWidth = 140;
    const points = [0, 1, 2, 3, 4, 5, 6].map((t) => ({
      t,
      o: 1,
      h: 1,
      l: 1,
      c: 1,
      v: 1,
    }));
    const request = {
      insertedAfterAnchor: 1,
      requestId: 1,
      target: { kind: 'timestamp' as const, timestamp: 2 },
    };
    const state = createTradingViewNativeChartRuntimeState({
      initialRightOffset: { type: 'pointCount', value: 4 },
    });
    const before = reduceTradingViewNativeChartRuntime(state, {
      type: 'panMoved',
      chartWidth,
      offset: 8,
      pointCount: 6,
    });
    expect(
      getTradingViewNativeChartRuntimeVisiblePointRange({
        chartWidth,
        pointCount: 6,
        state: before,
      }),
    ).toMatchObject({ endIndex: 6, followsLive: false });
    const event = getTradingViewNativeViewportRequestEvent({
      applied: { chartWidth: 0, requestId: 0 },
      chartWidth,
      points,
      request,
    });
    assert(event, 'Expected the gap repair to preserve the viewport');
    const after = reduceTradingViewNativeChartRuntime(before, event);
    const anchor = { index: 2, priceAxisX: chartWidth };
    expect(
      getTradingViewNativeCandleX({
        ...anchor,
        ...after.viewport,
        pointCount: 7,
      }),
    ).toBe(
      getTradingViewNativeCandleX({
        ...anchor,
        ...before.viewport,
        pointCount: 6,
      }),
    );
    expect(
      getTradingViewNativeViewportRequestEvent({
        applied: { chartWidth, requestId: 1 },
        chartWidth: chartWidth + 10,
        points,
        request,
      }),
    ).toBeUndefined();
  });

  it.each([
    {
      initialRightOffset: { type: 'chartWidthPercentage', value: 100 } as const,
      liveOffset: 6,
    },
    {
      initialRightOffset: { type: 'pointCount', value: 20 } as const,
      liveOffset: 26,
    },
  ])(
    'follows appended candles at a clamped live offset of $liveOffset until panned',
    ({ initialRightOffset, liveOffset }) => {
      const chartWidth = 100;
      let state = reduceTradingViewNativeChartRuntime(
        createTradingViewNativeChartRuntimeState({ initialRightOffset }),
        {
          appendedPointCount: 0,
          chartWidth,
          pointCount: 20,
          type: 'dataUpdated',
        },
      );
      expect(state.viewport.offset).toBe(liveOffset);

      for (const pointCount of [21, 22]) {
        state = reduceTradingViewNativeChartRuntime(state, {
          appendedPointCount: 1,
          chartWidth,
          pointCount,
          type: 'dataUpdated',
        });
        expect(state.viewport.offset).toBe(liveOffset);
        expect(
          getTradingViewNativeCandleX({
            ...state.viewport,
            index: pointCount - 1,
            pointCount,
            priceAxisX: chartWidth,
          }),
        ).toBe(2.5);
      }

      const pannedState = reduceTradingViewNativeChartRuntime(state, {
        chartWidth,
        offset: liveOffset + 12,
        pointCount: 22,
        type: 'panMoved',
      });
      const nextState = reduceTradingViewNativeChartRuntime(pannedState, {
        appendedPointCount: 1,
        chartWidth,
        pointCount: 23,
        type: 'dataUpdated',
      });
      expect(nextState.viewport.offset).toBe(liveOffset + 18);
      expect(
        getTradingViewNativeCandleX({
          ...nextState.viewport,
          index: 21,
          pointCount: 23,
          priceAxisX: chartWidth,
        }),
      ).toBe(
        getTradingViewNativeCandleX({
          ...pannedState.viewport,
          index: 21,
          pointCount: 22,
          priceAxisX: chartWidth,
        }),
      );
    },
  );

  it('allows panning past the latest candle and hides the crosshair when requested', () => {
    const state = {
      crosshair: { visible: true, x: 20, y: 30 },
      viewport: { offset: 10, zoomScale: 1 },
    };

    const nextState = reduceTradingViewNativeChartRuntime(state, {
      chartWidth: 100,
      hideCrosshair: true,
      offset: -50,
      pointCount: 40,
      type: 'panMoved',
      zoomScale: 2,
    });

    expect(nextState).toEqual({
      crosshair: { visible: false, x: 20, y: 30 },
      viewport: { offset: -50, zoomScale: 2 },
    });
  });

  it('applies a requested point range and clears the crosshair', () => {
    const state = {
      crosshair: { visible: true, x: 20, y: 30 },
      viewport: { offset: 0, zoomScale: 1 },
    };

    const nextState = reduceTradingViewNativeChartRuntime(state, {
      chartWidth: 240,
      pointCount: 100,
      pointRange: {
        firstIndex: 20,
        fitRange: true,
        lastIndex: 39,
      },
      type: 'viewportRequested',
    });

    expect(nextState.crosshair.visible).toBe(false);
    expect(nextState.viewport.offset).toBeGreaterThan(0);
    expect(nextState.viewport.zoomScale).toBeGreaterThan(1);
  });

  it('uses a stable gesture baseline while applying cumulative zoom', () => {
    const state = {
      crosshair: { visible: false, x: 0, y: 0 },
      viewport: { offset: 30, zoomScale: 2 },
    };
    const baseViewport = { offset: 10, zoomScale: 1 };

    const nextState = reduceTradingViewNativeChartRuntime(state, {
      anchorX: 100,
      baseViewport,
      chartWidth: 240,
      nextZoomScale: 1.5,
      pointCount: 100,
      type: 'zoomed',
    });
    const repeatedState = reduceTradingViewNativeChartRuntime(
      {
        ...state,
        viewport: nextState.viewport,
      },
      {
        anchorX: 100,
        baseViewport,
        chartWidth: 240,
        nextZoomScale: 1.5,
        pointCount: 100,
        type: 'zoomed',
      },
    );

    expect(repeatedState.viewport).toEqual(nextState.viewport);
  });

  it('normalizes crosshair bounds and derives the visible range', () => {
    const chartWidth = 256;
    const height = 240;
    const state = reduceTradingViewNativeChartRuntime(
      createTradingViewNativeChartRuntimeState(),
      {
        chartWidth,
        height,
        pointCount: 100,
        type: 'crosshairMoved',
        x: chartWidth - 1,
        y: height,
      },
    );

    expect(state.crosshair).toEqual({
      visible: true,
      x: chartWidth - 1,
      y: height - TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
    });
    const compactState = reduceTradingViewNativeChartRuntime(state, {
      chartWidth,
      height,
      pointCount: 100,
      timeAxisHeight: 20,
      type: 'crosshairMoved',
      x: chartWidth - 1,
      y: height,
    });
    expect(compactState.crosshair.y).toBe(220);
    expect(
      getTradingViewNativeChartRuntimeVisiblePointRange({
        chartWidth,
        pointCount: 100,
        state,
      }),
    ).toEqual({
      endIndex: 100,
      followsLive: true,
      startIndex: 57,
    });
  });
});

describe('crosshair beyond the data', () => {
  it('keeps the crosshair visible in empty chart space', () => {
    const state = {
      crosshair: { visible: false, x: 0, y: 0 },
      viewport: { offset: -1000, zoomScale: 1 },
    };
    const result = reduceTradingViewNativeChartRuntime(state, {
      type: 'crosshairMoved',
      chartWidth: 300,
      height: 200,
      pointCount: 3,
      x: 150,
      y: 100,
    });
    expect(result.crosshair).toEqual({ visible: true, x: 150, y: 100 });
  });
});
