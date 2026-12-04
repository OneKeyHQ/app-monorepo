// Draws the floating chart, as the iOS and Android windows draw theirs.

import {
  FloatingChartFormat,
  getFloatingChartTicks,
  getLocalUtcOffsetMinutes,
} from './floatingChartFormat';
import { countDecimals } from './floatingChartModel';

import type { IFloatingChartCandle } from './floatingChartModel';
import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
} from '../types';

/** The window's layout size; drawing is scaled from it. */
export const FLOATING_CHART_SIZE = { width: 170, height: 260 };

const LAYOUT = {
  padding: 12,
  logoTop: 12,
  logoSize: 14,
  brandBaseline: 23.5,
  titleBaseline: 46,
  badgeTop: 34.5,
  badgeHeight: 15,
  priceBaseline: 71,
  changeBaseline: 89,
  chartTop: 102,
  chartBottom: 238,
  timeBaseline: 251,
  /** Room for the labels of the highest and the lowest price. */
  extremumPadding: 13,
  candleStep: 4,
  candleBody: 3,
  /** Between the last candle and the edge, as on the app's chart. */
  rightPadding: 20,
  timeLabelGap: 48,
};

type IFontRole = 'regular' | 'medium' | 'semibold';
const FONT_WEIGHTS: Record<IFontRole, number> = {
  regular: 400,
  medium: 500,
  semibold: 600,
};

export type IFloatingChartContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface IFloatingChartContent {
  instrument: IFloatingChartInstrument;
  appearance: IFloatingChartAppearance;
  candles: IFloatingChartCandle[];
  /** For when no candle has the latest price. */
  lastTradePrice?: string;
  changePercent: number | undefined;
  isStale: boolean;
}

interface IRgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(hex: string): IRgba {
  const digits = hex.replace('#', '');
  const value = Number.parseInt(digits, 16);
  if (digits.length === 8) {
    return {
      r: Math.floor(value / 0x1_00_00_00) % 256,
      g: (value >> 16) & 255,
      b: (value >> 8) & 255,
      a: (value & 255) / 255,
    };
  }
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
    a: 1,
  };
}

function toCss({ r, g, b, a }: IRgba) {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;
}

/**
 * Half way to the background, as one opaque color: dimmed bodies and wicks
 * drawn over each other then do not show through.
 */
function dim(color: string, background: string) {
  const front = parseColor(color);
  const back = parseColor(background);
  const mix = (channel: 'r' | 'g' | 'b') => {
    const composed = front[channel] * front.a + back[channel] * (1 - front.a);
    return (composed + back[channel]) / 2;
  };
  return toCss({ r: mix('r'), g: mix('g'), b: mix('b'), a: 1 });
}

function pixelAligned(value: number) {
  return Math.round(value * 4) / 4;
}

class FloatingChartPainter {
  private readonly format: FloatingChartFormat;

  constructor(
    private readonly ctx: IFloatingChartContext,
    private readonly content: IFloatingChartContent,
    private readonly utcOffsetMinutes: (time: number) => number,
  ) {
    this.format = new FloatingChartFormat(content.appearance.locale);
  }

  private useFont(role: IFontRole, size: number, color: string) {
    const family = this.content.appearance.fonts[role];
    this.ctx.font = `${FONT_WEIGHTS[role]} ${size}px "${family}", sans-serif`;
    this.ctx.fillStyle = color;
  }

  private width(text: string) {
    return this.ctx.measureText(text).width;
  }

  private drawText(text: string, x: number, baseline: number) {
    this.ctx.fillText(text, x, baseline);
  }

  /** Shrinks the text to the width, and cuts it short only past `minimum`. */
  private drawFitted(
    text: string,
    role: IFontRole,
    size: number,
    minimum: number,
    available: number,
    color: string,
    x: number,
    baseline: number,
  ): number {
    this.useFont(role, size, color);
    const natural = this.width(text);
    let shown = text;
    if (natural > available && natural > 0) {
      this.useFont(
        role,
        Math.max(minimum, Math.floor(((size * available) / natural) * 2) / 2),
        color,
      );
      if (this.width(text) > available) {
        let low = 0;
        let high = text.length;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (this.width(`${text.slice(0, middle)}…`) <= available) {
            low = middle;
          } else {
            high = middle - 1;
          }
        }
        shown = `${text.slice(0, low)}…`;
      }
    }
    this.drawText(shown, x, baseline);
    return this.width(shown);
  }

  draw() {
    const { ctx } = this;
    const { colors } = this.content.appearance;
    const { width } = FLOATING_CHART_SIZE;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, FLOATING_CHART_SIZE.height);
    this.drawBrand();
    this.drawTitle();
    this.drawQuote();
    ctx.fillStyle = colors.border;
    ctx.fillRect(0, LAYOUT.chartBottom, width, 0.5);
    const plotWidth = width - LAYOUT.rightPadding;
    const capacity = Math.floor((plotWidth - 2) / LAYOUT.candleStep);
    const candles = this.content.candles.slice(-capacity);
    const x = (index: number) =>
      plotWidth -
      (candles.length - 1 - index) * LAYOUT.candleStep -
      LAYOUT.candleBody / 2;
    this.drawTimes(candles, x);
    this.drawCandles(candles, x);
  }

  // Header

  private drawBrand() {
    const { ctx } = this;
    ctx.save();
    ctx.translate(LAYOUT.padding, LAYOUT.logoTop);
    ctx.scale(LAYOUT.logoSize / 24, LAYOUT.logoSize / 24);
    drawLogo(ctx);
    ctx.restore();
    this.useFont('semibold', 12, this.content.appearance.colors.text);
    this.drawText(
      'OneKey',
      LAYOUT.padding + LAYOUT.logoSize + 5,
      LAYOUT.brandBaseline,
    );
  }

  private drawTitle() {
    const { instrument, appearance } = this.content;
    const { colors } = appearance;
    const { ctx } = this;
    this.useFont('regular', 10, colors.textSubdued);
    const badgeWidth = this.width(instrument.badge) + 8;
    const interval = `· ${instrument.interval.label}`;
    this.useFont('medium', 12, colors.text);
    const space =
      FLOATING_CHART_SIZE.width -
      2 * LAYOUT.padding -
      badgeWidth -
      this.width(interval) -
      8;
    let x = LAYOUT.padding;
    const titleWidth = this.drawFitted(
      instrument.title,
      'semibold',
      13,
      9,
      space,
      colors.text,
      x,
      LAYOUT.titleBaseline,
    );
    x += Math.min(titleWidth, space) + 4;
    ctx.fillStyle = colors.badgeBackground;
    ctx.beginPath();
    ctx.roundRect(x, LAYOUT.badgeTop, badgeWidth, LAYOUT.badgeHeight, 3);
    ctx.fill();
    this.useFont('regular', 10, colors.textSubdued);
    this.drawText(instrument.badge, x + 4, LAYOUT.badgeTop + 11);
    x += badgeWidth + 4;
    this.useFont('medium', 12, colors.text);
    this.drawText(interval, x, LAYOUT.titleBaseline);
  }

  private drawQuote() {
    const { appearance, candles, changePercent, isStale } = this.content;
    const { colors } = appearance;
    const price = candles.at(-1)?.closeText ?? this.content.lastTradePrice;
    this.drawFitted(
      price === undefined ? '--' : this.format.price(price),
      'semibold',
      22,
      12,
      FLOATING_CHART_SIZE.width - 2 * LAYOUT.padding,
      isStale ? colors.textSubdued : colors.text,
      LAYOUT.padding,
      LAYOUT.priceBaseline,
    );
    let x = LAYOUT.padding;
    if (changePercent !== undefined) {
      let color = changePercent < 0 ? colors.negative : colors.positive;
      if (isStale) color = colors.textSubdued;
      const change = `${this.format.percent(changePercent)} `;
      this.useFont('medium', 11, color);
      this.drawText(change, x, LAYOUT.changeBaseline);
      x += this.width(change);
    }
    this.drawFitted(
      `${x > LAYOUT.padding ? '· ' : ''}${appearance.labels.price}`,
      'regular',
      11,
      8,
      FLOATING_CHART_SIZE.width - LAYOUT.padding - x,
      colors.textSubdued,
      x,
      LAYOUT.changeBaseline,
    );
  }

  // Chart

  private drawCandles(
    candles: IFloatingChartCandle[],
    x: (index: number) => number,
  ) {
    const last = candles.at(-1);
    if (!last) return;
    const { ctx } = this;
    const { appearance, isStale } = this.content;
    const colors = appearance.colors;
    const color = (value: string) =>
      isStale ? dim(value, colors.background) : value;
    const high = Math.max(...candles.map((candle) => candle.high));
    const low = Math.min(...candles.map((candle) => candle.low));
    const top = LAYOUT.chartTop + LAYOUT.extremumPadding;
    const bottom = LAYOUT.chartBottom - LAYOUT.extremumPadding;
    // A market that has not moved is drawn in the middle.
    const range = high > low ? high - low : Math.max(Math.abs(high), 1) * 0.001;
    const middle = (high + low) / 2;
    const y = (price: number) =>
      (top + bottom) / 2 - ((price - middle) / range) * (bottom - top);

    const lineY = pixelAligned(y(last.close));
    ctx.save();
    ctx.strokeStyle = color(
      last.close < last.open ? colors.priceLineDown : colors.priceLineUp,
    );
    ctx.lineWidth = 0.75;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, lineY);
    ctx.lineTo(FLOATING_CHART_SIZE.width, lineY);
    ctx.stroke();
    ctx.restore();

    candles.forEach((candle, index) => {
      const isDown = candle.close < candle.open;
      const center = x(index);
      ctx.fillStyle = color(isDown ? colors.wickDown : colors.wickUp);
      ctx.fillRect(
        center - 0.4,
        y(candle.high),
        0.8,
        Math.max(y(candle.low) - y(candle.high), 0.8),
      );
      const bodyTop = y(Math.max(candle.open, candle.close));
      ctx.fillStyle = color(isDown ? colors.candleDown : colors.candleUp);
      ctx.fillRect(
        center - LAYOUT.candleBody / 2,
        bodyTop,
        LAYOUT.candleBody,
        Math.max(y(Math.min(candle.open, candle.close)) - bodyTop, 0.8),
      );
    });

    const decimals = Math.max(
      ...candles.map((candle) => countDecimals(candle.closeText)),
    );
    const highIndex = candles.findIndex((candle) => candle.high === high);
    this.drawExtremum(
      this.format.level(high, decimals),
      x(highIndex),
      y(high),
      true,
      color(colors.text),
    );
    if (high > low) {
      const lowIndex = candles.findIndex((candle) => candle.low === low);
      this.drawExtremum(
        this.format.level(low, decimals),
        x(lowIndex),
        y(low),
        false,
        color(colors.text),
      );
    }
  }

  /** A short line to the candle and the price beside it, on the side with room. */
  private drawExtremum(
    label: string,
    pointX: number,
    pointY: number,
    isAbove: boolean,
    color: string,
  ) {
    const { ctx } = this;
    this.useFont('regular', 10, color);
    const labelWidth = this.width(label);
    const isRight = pointX < FLOATING_CHART_SIZE.width / 2;
    const lineY = pixelAligned(pointY + (isAbove ? -2 : 2));
    const end = pointX + (isRight ? 8 : -8);
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(pointX, lineY);
    ctx.lineTo(end, lineY);
    ctx.stroke();
    const labelX = isRight ? end + 3 : end - 3 - labelWidth;
    this.drawText(
      label,
      Math.max(2, Math.min(labelX, FLOATING_CHART_SIZE.width - labelWidth - 2)),
      lineY + 3.5,
    );
  }

  private drawTimes(
    candles: IFloatingChartCandle[],
    x: (index: number) => number,
  ) {
    const { interval } = this.content.instrument;
    let seconds = interval.sourceSeconds;
    if (interval.calendar === 'week') seconds = 7 * 86_400;
    if (interval.calendar === 'month') seconds = 30 * 86_400;
    const ticks = getFloatingChartTicks(
      candles.map((candle) => candle.time),
      seconds,
      Math.ceil(LAYOUT.timeLabelGap / LAYOUT.candleStep),
      this.utcOffsetMinutes,
    );
    this.useFont('regular', 10, this.content.appearance.colors.textSubdued);
    let free = 2;
    ticks.forEach((tick) => {
      const labelWidth = this.width(tick.label);
      const left = x(tick.index) - labelWidth / 2;
      if (left < free || left + labelWidth > FLOATING_CHART_SIZE.width - 2) {
        return;
      }
      this.drawText(tick.label, left, LAYOUT.timeBaseline);
      free = left + labelWidth + 8;
    });
  }
}

/** The OneKey mark in a 24 by 24 box. */
function drawLogo(ctx: IFloatingChartContext) {
  ctx.fillStyle = '#44d62c';
  ctx.beginPath();
  ctx.moveTo(23, 12);
  ctx.bezierCurveTo(23, 19.5939, 19.5939, 23, 12, 23);
  ctx.bezierCurveTo(4.406_08, 23, 1, 19.5939, 1, 12);
  ctx.bezierCurveTo(1, 4.406_08, 4.406_08, 1, 12, 1);
  ctx.bezierCurveTo(19.5939, 1, 23, 4.406_08, 23, 12);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#000000';
  ctx.beginPath();
  [
    [12.994, 5.664_55],
    [9.933_87, 5.664_55],
    [9.397_01, 7.287_92],
    [11.0967, 7.287_92],
    [11.0967, 10.7074],
    [12.994, 10.7074],
  ].forEach(([pointX, pointY], index) => {
    if (index === 0) ctx.moveTo(pointX, pointY);
    else ctx.lineTo(pointX, pointY);
  });
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  [3.489_95, 1.5844].forEach((radius) => {
    ctx.moveTo(12.0002 + radius, 14.8458);
    ctx.arc(12.0002, 14.8458, radius, 0, Math.PI * 2);
  });
  ctx.fill('evenodd');
}

/**
 * Draws the window in layout units: the caller scales the context from
 * {@link FLOATING_CHART_SIZE} to the canvas.
 */
export function drawFloatingChart(
  ctx: IFloatingChartContext,
  content: IFloatingChartContent,
  utcOffsetMinutes: (time: number) => number = getLocalUtcOffsetMinutes,
) {
  new FloatingChartPainter(ctx, content, utcOffsetMinutes).draw();
}
