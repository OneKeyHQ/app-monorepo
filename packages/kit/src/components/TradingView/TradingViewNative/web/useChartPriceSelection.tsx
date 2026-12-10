import { useCallback, useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent, RefObject } from 'react';

import { useTheme } from '@onekeyhq/components';

import { TRADING_VIEW_NATIVE_CHART_TOP_PADDING } from '../chartConstants';
import { getTradingViewNativePriceAtY } from '../utils/chartLayout';

import type { IDrawingProjection } from '../drawings/model';
import type { ITradingViewNativePriceSelection } from '../types';
import type { ITradingViewNativeChartLayout } from '../utils/chartLayout';

const CONTROL_DISPLAY = 'block';
const CONTROL_SIZE = 22;
// From the control's left edge to the price axis.
const CONTROL_AXIS_OFFSET = 24;
const CONTROL_RADIUS = 4;
const CONTROL_ICON_REACH = 4.5;
const MENU_SELECTOR =
  '[data-testid="popover-panel"], [data-testid="TMPopover-ScrollView"], [role="menu"], [role="dialog"]';

function forwardPointerMove(
  canvas: HTMLCanvasElement,
  event: Pick<
    globalThis.PointerEvent,
    | 'buttons'
    | 'clientX'
    | 'clientY'
    | 'isPrimary'
    | 'pointerId'
    | 'pointerType'
    | 'screenX'
    | 'screenY'
  >,
) {
  if (typeof globalThis.PointerEvent !== 'function') return;
  canvas.dispatchEvent(
    new globalThis.PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
      buttons: event.buttons,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      isPrimary: event.isPrimary,
    }),
  );
}

export function useChartPriceSelection({
  canvasRef,
  enabled,
  label,
  onSelect,
  pointerLeaveRef,
  projectionRef,
  redrawRef,
  scopeKey,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  enabled: boolean;
  label?: string;
  onSelect?: (selection: ITradingViewNativePriceSelection) => void;
  // The chart's own pointer-leave handling.
  pointerLeaveRef: RefObject<() => void>;
  projectionRef: RefObject<IDrawingProjection | null>;
  // Asks the chart for a frame; the control's box is part of its canvas.
  redrawRef: RefObject<() => void>;
  scopeKey?: string;
}) {
  const theme = useTheme();
  const button = useRef<HTMLButtonElement>(null);
  const selectedY = useRef<number | null>(null);
  const openMenu = useRef<object | null>(null);
  // The control is drawn on the chart's canvas, in the frame that draws the
  // crosshair, and takes its presses on an element as tall as the price pane.
  // An element following the pointer costs the page a layout and a
  // compositing update on every pointer move, which holds the crosshair back.
  const box = useRef<{ x: number; y: number } | null>(null);
  // What the element was last told, so a style is written only on a change.
  // An element mounted anew starts hidden and unplaced.
  const hitArea = useRef<{
    control: HTMLButtonElement | null;
    left: number;
    top: number;
    height: number;
    shown: boolean;
  }>({ control: null, left: -1, top: -1, height: -1, shown: false });
  const hide = useCallback(() => {
    selectedY.current = null;
    const area = hitArea.current;
    if (area.shown) {
      area.shown = false;
      if (area.control) area.control.style.display = 'none';
    }
    if (box.current) {
      box.current = null;
      redrawRef.current();
    }
  }, [redrawRef]);
  /** Puts the control on the row at `y`; true when its box moved. */
  const place = useCallback(
    (layout: ITradingViewNativeChartLayout, y: number) => {
      const control = button.current;
      if (!control) return false;
      const x = Math.max(0, layout.priceAxisX - CONTROL_AXIS_OFFSET);
      // The rows that have a price.
      const top = layout.priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
      const height = layout.priceChartHeight;
      let area = hitArea.current;
      if (area.control !== control) {
        area = { control, left: -1, top: -1, height: -1, shown: false };
        hitArea.current = area;
      }
      if (area.left !== x) {
        area.left = x;
        control.style.left = `${x}px`;
      }
      if (area.top !== top) {
        area.top = top;
        control.style.top = `${top}px`;
      }
      if (area.height !== height) {
        area.height = height;
        control.style.height = `${height}px`;
      }
      if (!area.shown) {
        area.shown = true;
        control.style.display = CONTROL_DISPLAY;
      }
      // On whole device pixels, as the element's own box was: the pointer's
      // row can be a fraction of a pixel, which would blur the 1px border.
      const scale = globalThis.devicePixelRatio || 1;
      const boxX = Math.round(x * scale) / scale;
      const boxY =
        Math.round(Math.max(0, y - CONTROL_SIZE / 2) * scale) / scale;
      if (box.current?.x === boxX && box.current.y === boxY) return false;
      box.current = { x: boxX, y: boxY };
      return true;
    },
    [],
  );
  const reset = useCallback(() => {
    openMenu.current = null;
    hide();
  }, [hide]);
  useEffect(() => {
    reset();
    return reset;
  }, [enabled, onSelect, reset, scopeKey]);
  const select = useCallback(
    (price: number, screenX: number, screenY: number) => {
      const menu = {};
      openMenu.current = menu;
      onSelect?.({
        price,
        screenX,
        screenY,
        onClose: () => {
          if (openMenu.current === menu) openMenu.current = null;
        },
      });
    },
    [onSelect],
  );
  const getPrice = useCallback(
    ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      const canvas = canvasRef.current;
      const projection = projectionRef.current;
      if (!enabled || !onSelect || !canvas || !projection) return null;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || x > projection.layout.priceAxisX) return null;
      const price = getTradingViewNativePriceAtY({ ...projection.layout, y });
      return price !== null && Number.isFinite(price) && price > 0
        ? { price, y, layout: projection.layout }
        : null;
    },
    [canvasRef, enabled, onSelect, projectionRef],
  );
  useEffect(() => {
    if (!enabled || !onSelect) return;
    const onContextMenu = (event: globalThis.MouseEvent) => {
      if (!openMenu.current) return;
      if (
        event.target instanceof Element &&
        event.target.closest(MENU_SELECTOR)
      )
        return;
      const selection = getPrice(event);
      if (!selection) return;
      // The open menu's backdrop covers the canvas, so handle repeated right-clicks here.
      event.preventDefault();
      event.stopPropagation();
      select(selection.price, event.clientX, event.clientY);
    };
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const canvas = canvasRef.current;
      const layout = projectionRef.current?.layout;
      const { target } = event;
      if (
        !openMenu.current ||
        !canvas ||
        !layout ||
        !(target instanceof Element) ||
        canvas.parentElement?.contains(target) ||
        event.pointerType !== 'mouse' ||
        event.buttons !== 0
      )
        return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      // The backdrop also swallows hover, so pass plot hovers through it; over
      // the menu or anywhere else the pointer has left the chart.
      if (
        !target.closest(MENU_SELECTOR) &&
        x >= 0 &&
        x <= layout.priceAxisX &&
        y >= 0 &&
        y <= layout.timeAxisY
      ) {
        forwardPointerMove(canvas, event);
      } else {
        pointerLeaveRef.current();
      }
    };
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('pointermove', onPointerMove, true);
    return () => {
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('pointermove', onPointerMove, true);
    };
  }, [
    canvasRef,
    enabled,
    getPrice,
    onSelect,
    pointerLeaveRef,
    projectionRef,
    select,
  ]);
  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLCanvasElement>) => {
      if (event.pointerType !== 'mouse' || event.buttons !== 0) {
        hide();
        return;
      }
      const selection = getPrice(event);
      if (!selection || !button.current) {
        hide();
        return;
      }
      selectedY.current = selection.y;
      // Pointer movement must not rerender the chart: the control only asks
      // for the frame the crosshair is drawn in.
      if (place(selection.layout, selection.y)) redrawRef.current();
    },
    [getPrice, hide, place, redrawRef],
  );
  // The layout can change under a stationary pointer (resize, price axis
  // width). Called while the chart draws, before `draw`.
  const updateControl = useCallback(() => {
    const layout = projectionRef.current?.layout;
    if (layout && selectedY.current !== null) place(layout, selectedY.current);
  }, [place, projectionRef]);
  const borderColor = theme.borderSubdued.val;
  const iconColor = theme.text.val;
  const backgroundColor = theme.bgApp.val;
  /** Draws the control's box in the chart's frame, over everything else. */
  const draw = useCallback(
    (context: CanvasRenderingContext2D) => {
      const current = box.current;
      if (!current) return;
      const { x, y } = current;
      const center = CONTROL_SIZE / 2;
      context.save();
      context.globalAlpha = 1;
      context.setLineDash([]);
      context.fillStyle = backgroundColor;
      context.beginPath();
      context.roundRect(x, y, CONTROL_SIZE, CONTROL_SIZE, CONTROL_RADIUS);
      context.fill();
      // A 1px border inside the box, over its background.
      context.strokeStyle = borderColor;
      context.lineWidth = 1;
      context.beginPath();
      context.roundRect(
        x + 0.5,
        y + 0.5,
        CONTROL_SIZE - 1,
        CONTROL_SIZE - 1,
        CONTROL_RADIUS - 0.5,
      );
      context.stroke();
      context.strokeStyle = iconColor;
      context.lineWidth = 1.5;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(x + center, y + center - CONTROL_ICON_REACH);
      context.lineTo(x + center, y + center + CONTROL_ICON_REACH);
      context.moveTo(x + center - CONTROL_ICON_REACH, y + center);
      context.lineTo(x + center + CONTROL_ICON_REACH, y + center);
      context.stroke();
      context.restore();
    },
    [backgroundColor, borderColor, iconColor],
  );
  const onContextMenu = useCallback(
    (event: MouseEvent<HTMLCanvasElement>) => {
      const selection = getPrice(event);
      if (!selection) return;
      event.preventDefault();
      select(selection.price, event.clientX, event.clientY);
    },
    [getPrice, select],
  );
  const onClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const layout = projectionRef.current?.layout;
      const current = box.current;
      if (enabled && layout && current && selectedY.current !== null) {
        const price = getTradingViewNativePriceAtY({
          ...layout,
          y: selectedY.current,
        });
        const rect = event.currentTarget.getBoundingClientRect();
        // The menu opens under the box, wherever in the element it is drawn.
        if (price !== null && Number.isFinite(price) && price > 0)
          select(
            price,
            rect.left,
            rect.top - hitArea.current.top + current.y + CONTROL_SIZE,
          );
      }
    },
    [enabled, projectionRef, select],
  );
  // Only the box is the control: the rest of the element is there for the rows
  // the pointer may move to.
  const isOnBox = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    const current = box.current;
    if (!current) return false;
    const y =
      event.clientY -
      event.currentTarget.getBoundingClientRect().top +
      hitArea.current.top;
    return y >= current.y && y <= current.y + CONTROL_SIZE;
  }, []);
  const onControlPointerMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      // The control covers the canvas; forward hover moves so the crosshair,
      // price axis label and the control itself keep tracking the pointer.
      // A pressed move would hide the control before its click lands, unless
      // it leaves the box: that is a drag, not a press of the control.
      if (event.buttons === 0) forwardPointerMove(canvas, event);
      else if (!isOnBox(event)) hide();
    },
    [canvasRef, hide, isOnBox],
  );
  // A mouse is on the box when it presses; a touch can land anywhere on the
  // element, and off the box it gives the column back to the canvas.
  const onControlPointerDown = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (!isOnBox(event)) hide();
    },
    [hide, isOnBox],
  );
  // Axis and pane overlays next to the canvas take the pointer without reaching
  // the canvas handler, so leaving for anything but each other hides the control.
  const onPointerLeave = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const next = event.nativeEvent.relatedTarget;
      if (
        next instanceof Node &&
        (next === canvasRef.current || button.current?.contains(next))
      )
        return;
      hide();
    },
    [canvasRef, hide],
  );
  const control =
    enabled && onSelect ? (
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        data-testid="trading-view-native-price-action"
        onClick={onClick}
        onPointerDown={onControlPointerDown}
        onPointerLeave={onPointerLeave}
        onPointerMove={onControlPointerMove}
        style={{
          display: 'none',
          position: 'absolute',
          width: CONTROL_SIZE,
          padding: 0,
          border: 0,
          background: 'transparent',
          cursor: 'pointer',
        }}
      />
    ) : null;
  return {
    control,
    draw,
    onContextMenu,
    onPointerLeave,
    onPointerMove,
    hide,
    updateControl,
  };
}
