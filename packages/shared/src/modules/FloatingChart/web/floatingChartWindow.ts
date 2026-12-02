import { FloatingChartFeed } from './floatingChartFeed';
import {
  FLOATING_CHART_SIZE,
  drawFloatingChart,
} from './floatingChartRenderer';

import type { IFloatingChartTimers } from './floatingChartFeed';
import type { IFloatingChartContext } from './floatingChartRenderer';
import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
} from '../types';

/** Trades arrive many times a second; the window does not need to. */
const FRAME_INTERVAL_MS = 250;

export interface IFloatingChartWindowConfig {
  instrument: IFloatingChartInstrument;
  appearance: IFloatingChartAppearance;
}

export interface IFloatingChartWindowController {
  /** Moves the window to another instrument, or restyles it. */
  show: (config: IFloatingChartWindowConfig) => void;
  dispose: () => void;
}

function bindTimers(target: Window): IFloatingChartTimers {
  return {
    setTimeout: (handler, delay) => target.setTimeout(handler, delay),
    clearTimeout: (id) => target.clearTimeout(id),
    setInterval: (handler, delay) => target.setInterval(handler, delay),
    clearInterval: (id) => target.clearInterval(id),
  };
}

function isSameInstrument(
  first: IFloatingChartInstrument,
  second: IFloatingChartInstrument,
) {
  return JSON.stringify(first) === JSON.stringify(second);
}

/**
 * Draws the live chart into a picture-in-picture window. The drawing happens
 * in the app's document, whose web fonts the window does not have, and the
 * window shows the finished frames.
 */
export function mountFloatingChartWindow(
  pipWindow: Window,
  initial: IFloatingChartWindowConfig,
): IFloatingChartWindowController {
  let config = initial;
  const doc = pipWindow.document;
  const timers = bindTimers(pipWindow);
  const canvas = doc.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  doc.documentElement.style.height = '100%';
  doc.body.style.margin = '0';
  doc.body.style.height = '100%';
  doc.body.style.overflow = 'hidden';
  doc.body.append(canvas);
  const output = canvas.getContext('bitmaprenderer');
  const canDrawOffscreen =
    typeof OffscreenCanvas !== 'undefined' && output !== null;

  let frameTimer: number | undefined;
  let lastFrameAt = 0;
  let isDisposed = false;
  // Made once the drawing it calls back is defined.
  const feedRef: { current?: FloatingChartFeed } = {};

  const applyDocument = () => {
    doc.title = config.instrument.title;
    doc.documentElement.lang = config.appearance.locale;
    doc.body.style.background = config.appearance.colors.background;
  };

  const draw = () => {
    frameTimer = undefined;
    if (isDisposed) return;
    lastFrameAt = Date.now();
    const cssWidth = pipWindow.innerWidth;
    const cssHeight = pipWindow.innerHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;
    const ratio = pipWindow.devicePixelRatio || 1;
    const width = Math.round(cssWidth * ratio);
    const height = Math.round(cssHeight * ratio);
    // The whole window, in the chart's proportions, centered.
    const scale = Math.min(
      cssWidth / FLOATING_CHART_SIZE.width,
      cssHeight / FLOATING_CHART_SIZE.height,
    );
    const offsetX = (cssWidth - FLOATING_CHART_SIZE.width * scale) / 2;
    const offsetY = (cssHeight - FLOATING_CHART_SIZE.height * scale) / 2;
    const offscreen = canDrawOffscreen
      ? new OffscreenCanvas(width, height)
      : undefined;
    const surface = offscreen ?? canvas;
    surface.width = width;
    surface.height = height;
    const ctx = surface.getContext('2d') as IFloatingChartContext | null;
    if (!ctx) return;
    ctx.fillStyle = config.appearance.colors.background;
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(
      ratio * scale,
      0,
      0,
      ratio * scale,
      offsetX * ratio,
      offsetY * ratio,
    );
    drawFloatingChart(ctx, {
      instrument: config.instrument,
      appearance: config.appearance,
      candles: feedRef.current?.candles ?? [],
      lastTradePrice: feedRef.current?.lastTradePrice,
      changePercent: feedRef.current?.changePercent,
      isStale: feedRef.current?.isStale ?? false,
    });
    if (offscreen && output) {
      canvas.width = width;
      canvas.height = height;
      output.transferFromImageBitmap(offscreen.transferToImageBitmap());
    }
  };

  const schedule = () => {
    if (isDisposed || frameTimer !== undefined) return;
    frameTimer = timers.setTimeout(
      draw,
      Math.max(0, lastFrameAt + FRAME_INTERVAL_MS - Date.now()),
    );
  };

  const feed = new FloatingChartFeed({ onChange: schedule, timers });
  feedRef.current = feed;
  applyDocument();
  feed.start(config.instrument);
  pipWindow.addEventListener('resize', schedule);
  // Draws again with the app's font once it has loaded.
  void globalThis.document?.fonts?.ready.then(schedule);
  schedule();

  return {
    show(next) {
      const previous = config;
      config = next;
      applyDocument();
      if (!isSameInstrument(previous.instrument, next.instrument)) {
        feed.start(next.instrument);
      }
      schedule();
    },
    dispose() {
      if (isDisposed) return;
      isDisposed = true;
      feed.stop();
      if (frameTimer !== undefined) timers.clearTimeout(frameTimer);
      frameTimer = undefined;
      pipWindow.removeEventListener('resize', schedule);
    },
  };
}
