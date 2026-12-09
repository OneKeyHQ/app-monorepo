/** @jest-environment jsdom */

import type { PointerEvent } from 'react';

import { renderHook } from '@testing-library/react';

import { useReferenceLineInteraction } from './useReferenceLineInteraction';

import type { IDrawingProjection } from '../drawings/model';
import type { ITradingViewNativeReferenceLineAction } from '../types';
import type { ITradingViewNativeReferenceLineHitRegion } from '../utils/chartComponentScene';

describe('reference line interaction', () => {
  it('blocks interactions through loading and disabled labels', () => {
    const canvas = document.createElement('canvas');
    const hit: ITradingViewNativeReferenceLineHitRegion = {
      id: 'order-1',
      action: 'cancel',
      price: 100,
      rect: { x: 0, y: 0, width: 20, height: 20 },
    };
    const hitRegionsRef = { current: [hit] };
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [],
        enabled: true,
        hitRegionsRef,
        projectionRef: { current: null },
        redrawRef: { current: jest.fn() },
        onAction: jest.fn(),
      }),
    );
    const event = {
      currentTarget: canvas,
      clientX: 10,
      clientY: 10,
    } as PointerEvent<HTMLCanvasElement>;
    expect(result.current.onPointerMove(event)).toBe(true);
    expect(canvas.style.cursor).toBe('pointer');

    for (const pending of [{ loadingColor: '#00aa00' }, { disabled: true }]) {
      hitRegionsRef.current = [
        { ...hit, id: 'neighbor-order', action: 'drag' },
        { ...hit, ...pending },
      ];
      canvas.style.cursor = 'crosshair';
      expect(result.current.onPointerMove(event)).toBe(false);
      expect(canvas.style.cursor).toBe('crosshair');
    }
  });

  it('takes no press on what the candle summary covers', () => {
    const canvas = document.createElement('canvas');
    const hitRegionsRef = {
      current: [
        {
          id: 'order-1',
          action: 'cancel' as const,
          price: 100,
          rect: { x: 0, y: 0, width: 20, height: 20 },
        },
      ],
    };
    const coveredRectsRef: {
      current: ITradingViewNativeReferenceLineHitRegion['rect'][];
    } = { current: [{ x: 5, y: 5, width: 100, height: 100 }] };
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [],
        coveredRectsRef,
        enabled: true,
        hitRegionsRef,
        projectionRef: { current: null },
        redrawRef: { current: jest.fn() },
        onAction: jest.fn(),
      }),
    );
    const eventAt = (x: number) =>
      ({
        currentTarget: canvas,
        clientX: x,
        clientY: 10,
      }) as PointerEvent<HTMLCanvasElement>;

    canvas.style.cursor = 'crosshair';
    expect(result.current.onPointerMove(eventAt(10))).toBe(false);
    expect(canvas.style.cursor).toBe('crosshair');
    // The part of the label beside the summary still takes it.
    expect(result.current.onPointerMove(eventAt(2))).toBe(true);
    // And all of it once the summary is gone.
    coveredRectsRef.current = [];
    expect(result.current.onPointerMove(eventAt(10))).toBe(true);
  });

  it('gives a press between close lines to the nearest, and none on a tie', async () => {
    const canvas = document.createElement('canvas');
    canvas.setPointerCapture = jest.fn();
    canvas.hasPointerCapture = jest.fn(() => false);
    // A price of 200 - y on a 200 px plot.
    const projection = {
      layout: {
        maxPrice: 200,
        minPrice: 0,
        priceChartHeight: 200,
        priceChartTop: 0,
        priceScaleMode: 'linear',
      },
    } as unknown as IDrawingProjection;
    const order = (id: string, y: number) => ({
      component: {
        id,
        type: 'referenceLine' as const,
        props: {
          anchor: { type: 'price' as const, price: 200 - y },
          color: '#30A46C',
          interactive: true,
          cancelable: true,
          draggable: true,
          style: 'dotted' as const,
          title: id,
        },
      },
      line: {
        id,
        action: 'drag' as const,
        price: 200 - y,
        rect: { x: 0, y: y - 4, width: 300, height: 8 },
        isLine: true,
      },
    });
    // Three pixels apart; the second is drawn over the first.
    const first = order('first', 100);
    const second = order('second', 103);
    const label: ITradingViewNativeReferenceLineHitRegion = {
      ...first.line,
      rect: { x: 200, y: 90, width: 60, height: 20 },
      isLine: false,
    };
    const onAction = jest.fn(
      async (_action: ITradingViewNativeReferenceLineAction) => undefined,
    );
    const hitRegionsRef: {
      current: ITradingViewNativeReferenceLineHitRegion[];
    } = { current: [first.line, second.line, label] };
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [first.component, second.component],
        enabled: true,
        hitRegionsRef,
        projectionRef: { current: projection },
        redrawRef: { current: jest.fn() },
        onAction,
      }),
    );
    const eventAt = (x: number, y: number, type = 'pointermove') =>
      ({
        button: 0,
        clientX: x,
        clientY: y,
        currentTarget: canvas,
        isPrimary: true,
        pointerId: 1,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
        type,
      }) as unknown as PointerEvent<HTMLCanvasElement>;
    // Which order a drag starting at the point moves.
    const dragFrom = async (x: number, y: number) => {
      onAction.mockClear();
      if (!result.current.onPointerDown(eventAt(x, y, 'pointerdown')))
        return null;
      result.current.onPointerMove(eventAt(x, y - 20));
      result.current.onPointerUp(eventAt(x, y - 20, 'pointerup'));
      const [action] = onAction.mock.calls.at(-1) ?? [];
      // The order takes presses again once its change has been handled.
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
      return action?.id ?? null;
    };

    await expect(dragFrom(50, 100)).resolves.toBe('first');
    await expect(dragFrom(50, 103)).resolves.toBe('second');
    await expect(dragFrom(50, 101)).resolves.toBe('first');
    // Halfway between them.
    await expect(dragFrom(50, 101.5)).resolves.toBeNull();
    // The label is drawn over both.
    await expect(dragFrom(210, 103)).resolves.toBe('first');

    // A line that takes no press, e.g. a pending order's, is nearest.
    hitRegionsRef.current = [
      { ...first.line, disabled: true },
      second.line,
      label,
    ];
    await expect(dragFrom(50, 100)).resolves.toBeNull();
    await expect(dragFrom(50, 103)).resolves.toBe('second');
  });

  it.each([true, false])(
    'leaves a press with Shift to measuring on a chart with drawings: %s',
    (shiftMeasures) => {
      const canvas = document.createElement('canvas');
      const { result } = renderHook(() =>
        useReferenceLineInteraction({
          components: [],
          enabled: true,
          hitRegionsRef: {
            current: [
              {
                id: 'order-1',
                action: 'cancel',
                price: 100,
                rect: { x: 0, y: 0, width: 20, height: 20 },
              },
            ],
          },
          projectionRef: { current: null },
          redrawRef: { current: jest.fn() },
          shiftMeasures,
          onAction: jest.fn(),
        }),
      );
      const eventAt = (shiftKey: boolean) =>
        ({
          currentTarget: canvas,
          clientX: 10,
          clientY: 10,
          shiftKey,
        }) as PointerEvent<HTMLCanvasElement>;

      expect(result.current.onPointerMove(eventAt(false))).toBe(true);
      expect(result.current.onPointerMove(eventAt(true))).toBe(!shiftMeasures);
    },
  );

  it('takes no press where a drawing is', () => {
    const canvas = document.createElement('canvas');
    const label: ITradingViewNativeReferenceLineHitRegion = {
      id: 'order-1',
      action: 'cancel',
      price: 100,
      rect: { x: 0, y: 0, width: 60, height: 20 },
    };
    const line: ITradingViewNativeReferenceLineHitRegion = {
      ...label,
      action: 'drag',
      rect: { x: 0, y: 6, width: 300, height: 8 },
      isLine: true,
    };
    // A drawing over the left half of the label and the line.
    const hasCoverAt = jest.fn(({ x }: { x: number; y: number }) => x < 30);
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [],
        enabled: true,
        hasCoverAt,
        hitRegionsRef: { current: [line, label] },
        projectionRef: { current: null },
        redrawRef: { current: jest.fn() },
        onAction: jest.fn(),
      }),
    );
    const eventAt = (x: number, y: number) =>
      ({
        currentTarget: canvas,
        clientX: x,
        clientY: y,
      }) as PointerEvent<HTMLCanvasElement>;

    canvas.style.cursor = 'crosshair';
    expect(result.current.onPointerMove(eventAt(10, 10))).toBe(false);
    expect(result.current.onPointerMove(eventAt(10, 30 - 20))).toBe(false);
    expect(canvas.style.cursor).toBe('crosshair');
    expect(result.current.onPointerMove(eventAt(40, 10))).toBe(true);
    expect(canvas.style.cursor).toBe('pointer');
    expect(result.current.onPointerMove(eventAt(100, 10))).toBe(true);
    expect(canvas.style.cursor).toBe('ns-resize');
    // Nothing is asked away from the lines.
    hasCoverAt.mockClear();
    expect(result.current.onPointerMove(eventAt(10, 50))).toBe(false);
    expect(hasCoverAt).not.toHaveBeenCalled();
  });

  it('takes no press on a line under a fill marker, and one on its label', () => {
    const canvas = document.createElement('canvas');
    const setPointerCapture = jest.fn();
    canvas.setPointerCapture = setPointerCapture;
    canvas.hasPointerCapture = jest.fn(() => false);
    const line: ITradingViewNativeReferenceLineHitRegion = {
      id: 'order-1',
      action: 'drag',
      price: 100,
      rect: { x: 0, y: 6, width: 300, height: 8 },
      isLine: true,
    };
    const hitRegionsRef = {
      current: [
        line,
        {
          ...line,
          rect: { x: 200, y: 0, width: 60, height: 20 },
          isLine: false,
        },
      ],
    };
    // One marker on the line and one under the label.
    const lineCoveredRectsRef: {
      current: ITradingViewNativeReferenceLineHitRegion['rect'][];
    } = {
      current: [
        { x: 40, y: 3, width: 14, height: 14 },
        { x: 210, y: 3, width: 14, height: 14 },
      ],
    };
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [
          {
            id: 'order-1',
            type: 'referenceLine',
            props: {
              anchor: { type: 'price', price: 100 },
              color: '#30A46C',
              interactive: true,
              cancelable: true,
              draggable: true,
              style: 'dotted',
              title: 'Limit 100',
            },
          },
        ],
        enabled: true,
        hitRegionsRef,
        lineCoveredRectsRef,
        projectionRef: { current: {} as IDrawingProjection },
        redrawRef: { current: jest.fn() },
        onAction: jest.fn(),
      }),
    );
    const eventAt = (x: number) =>
      ({
        button: 0,
        clientX: x,
        clientY: 10,
        currentTarget: canvas,
        isPrimary: true,
        pointerId: 1,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
        type: 'pointerup',
      }) as unknown as PointerEvent<HTMLCanvasElement>;

    canvas.style.cursor = 'crosshair';
    expect(result.current.onPointerMove(eventAt(47))).toBe(false);
    expect(canvas.style.cursor).toBe('crosshair');
    // The press is the chart's, to pan with.
    expect(result.current.onPointerDown(eventAt(47))).toBe(false);
    expect(setPointerCapture).not.toHaveBeenCalled();
    // The label is drawn over its marker.
    expect(result.current.onPointerMove(eventAt(217))).toBe(true);
    // The line beside the marker takes the press.
    expect(result.current.onPointerDown(eventAt(100))).toBe(true);
    expect(setPointerCapture).toHaveBeenCalledTimes(1);
    result.current.onPointerUp(eventAt(100));

    lineCoveredRectsRef.current = [];
    expect(result.current.onPointerDown(eventAt(47))).toBe(true);
  });
});
