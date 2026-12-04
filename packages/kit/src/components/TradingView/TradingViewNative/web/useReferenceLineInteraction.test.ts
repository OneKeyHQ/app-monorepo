/** @jest-environment jsdom */

import type { PointerEvent } from 'react';

import { renderHook } from '@testing-library/react';

import { useReferenceLineInteraction } from './useReferenceLineInteraction';

import type { IDrawingProjection } from '../drawings/model';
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
