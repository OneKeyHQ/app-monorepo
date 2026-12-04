/** @jest-environment jsdom */

import type { PointerEvent } from 'react';

import { renderHook } from '@testing-library/react';

import { useReferenceLineInteraction } from './useReferenceLineInteraction';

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
    const coveredRectRef: {
      current: ITradingViewNativeReferenceLineHitRegion['rect'] | undefined;
    } = { current: { x: 5, y: 5, width: 100, height: 100 } };
    const { result } = renderHook(() =>
      useReferenceLineInteraction({
        components: [],
        coveredRectRef,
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
    coveredRectRef.current = undefined;
    expect(result.current.onPointerMove(eventAt(10))).toBe(true);
  });
});
