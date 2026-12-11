import {
  FloatingChartSeries,
  parseFloatingChartCandle,
} from './floatingChartModel';

import type { IFloatingChartCandle } from './floatingChartModel';
import type { IFloatingChartInstrument } from '../types';

const INFO_URL = 'https://api.hyperliquid.xyz/info';
const SOCKET_URL = 'wss://api.hyperliquid.xyz/ws';
const CHECK_INTERVAL_MS = 5000;
const PING_INTERVAL_MS = 10_000;
/** The socket answers every ping, so silence means it is gone. */
const SILENCE_LIMIT_MS = 20_000;
const RETRY_LIMIT_MS = 30_000;

/**
 * The timers of the window the chart is drawn in. A browser slows the timers
 * of a tab in the background, but not those of a visible picture in picture.
 */
export interface IFloatingChartTimers {
  setTimeout: (handler: () => void, delay: number) => number;
  clearTimeout: (id: number) => void;
  setInterval: (handler: () => void, delay: number) => number;
  clearInterval: (id: number) => void;
}

export interface IFloatingChartSocket {
  send: (data: string) => void;
  close: () => void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

export interface IFloatingChartFeedOptions {
  onChange: () => void;
  timers: IFloatingChartTimers;
  now?: () => number;
  createSocket?: (url: string) => IFloatingChartSocket;
  /** Answers the parsed JSON body, or throws. */
  postInfo?: (body: unknown) => Promise<unknown>;
}

async function postInfoRequest(body: unknown): Promise<unknown> {
  const response = await fetch(INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    // Retried by the caller.
    return undefined;
  }
  return response.json();
}

function retryDelay(attempts: number) {
  return Math.min(1000 * 2 ** Math.min(attempts, 5), RETRY_LIMIT_MS);
}

/** The price of the coin's latest trade among the exchange's recent ones. */
function readLatestTradePrice(trades: unknown, coin: string) {
  if (!Array.isArray(trades)) return undefined;
  let latest: { time: number; price: string } | undefined;
  trades.forEach((trade: { coin?: unknown; px?: unknown; time?: unknown }) => {
    const { coin: tradeCoin, px, time } = trade ?? {};
    if (
      tradeCoin === coin &&
      typeof px === 'string' &&
      Number(px) > 0 &&
      typeof time === 'number' &&
      (!latest || time > latest.time)
    ) {
      latest = { time, price: px };
    }
  });
  return latest?.price;
}

/**
 * The live candles and 24h change of one instrument, straight from the
 * exchange, the same as the iOS and Android windows get them.
 */
export class FloatingChartFeed {
  private readonly onChange: () => void;

  private readonly timers: IFloatingChartTimers;

  private readonly now: () => number;

  private readonly createSocket: (url: string) => IFloatingChartSocket;

  private readonly postInfo: (body: unknown) => Promise<unknown>;

  private instrument: IFloatingChartInstrument | undefined;

  private series: FloatingChartSeries | undefined;

  private previousDayPrice: number | undefined;

  private markPrice: number | undefined;

  private tradePrice: string | undefined;

  private socket: IFloatingChartSocket | undefined;

  private checkTimer: number | undefined;

  private retryTimer: number | undefined;

  /** Callbacks of a socket or a history request that was replaced are ignored. */
  private socketGeneration = 0;

  private historyGeneration = 0;

  private startedAt = 0;

  private lastMessageAt = 0;

  private lastPingAt = 0;

  private connectAt = 0;

  private connectAttempts = 0;

  private historyAttempts = 0;

  constructor(options: IFloatingChartFeedOptions) {
    this.onChange = options.onChange;
    this.timers = options.timers;
    this.now = options.now ?? Date.now;
    this.createSocket =
      options.createSocket ??
      ((url) => new WebSocket(url) as unknown as IFloatingChartSocket);
    this.postInfo = options.postInfo ?? postInfoRequest;
  }

  get candles(): IFloatingChartCandle[] {
    return this.series?.candles ?? [];
  }

  /** Against the mark price, as in the header of the app's chart page. */
  get changePercent(): number | undefined {
    if (
      this.markPrice === undefined ||
      this.previousDayPrice === undefined ||
      this.previousDayPrice <= 0
    ) {
      return undefined;
    }
    return (
      ((this.markPrice - this.previousDayPrice) / this.previousDayPrice) * 100
    );
  }

  /**
   * The latest trade's price as the exchange sent it, for a market with no
   * trade in the candles' time. The app's price header shows it too.
   */
  get lastTradePrice(): string | undefined {
    return this.tradePrice;
  }

  /** The prices may have moved on since: nothing has arrived for a while. */
  get isStale(): boolean {
    return (
      this.now() - Math.max(this.lastMessageAt, this.startedAt) >
      SILENCE_LIMIT_MS
    );
  }

  start(instrument: IFloatingChartInstrument) {
    this.stop();
    this.instrument = instrument;
    this.series = new FloatingChartSeries(
      instrument.interval,
      instrument.historyBoundary,
    );
    this.startedAt = this.now();
    this.connect();
    this.checkTimer = this.timers.setInterval(
      () => this.check(),
      CHECK_INTERVAL_MS,
    );
  }

  stop() {
    this.historyGeneration += 1;
    if (this.checkTimer !== undefined)
      this.timers.clearInterval(this.checkTimer);
    if (this.retryTimer !== undefined)
      this.timers.clearTimeout(this.retryTimer);
    this.checkTimer = undefined;
    this.retryTimer = undefined;
    this.closeSocket();
    this.instrument = undefined;
    this.series = undefined;
    this.previousDayPrice = undefined;
    this.markPrice = undefined;
    this.tradePrice = undefined;
    this.lastMessageAt = 0;
    this.connectAttempts = 0;
    this.historyAttempts = 0;
  }

  private closeSocket() {
    this.socketGeneration += 1;
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }

  // Live updates

  private connect() {
    const { instrument } = this;
    if (!instrument) return;
    this.closeSocket();
    this.connectAttempts += 1;
    this.connectAt = this.now();
    this.lastPingAt = this.connectAt;
    const current = this.socketGeneration;
    const socket = this.createSocket(SOCKET_URL);
    this.socket = socket;
    socket.onopen = () => {
      if (current !== this.socketGeneration) return;
      [
        {
          type: 'candle',
          coin: instrument.coin,
          interval: instrument.interval.source,
        },
        { type: 'activeAssetCtx', coin: instrument.coin },
      ].forEach((subscription) =>
        this.send({ method: 'subscribe', subscription }),
      );
    };
    socket.onmessage = (event) => {
      if (current !== this.socketGeneration) return;
      this.lastMessageAt = this.now();
      this.connectAttempts = 0;
      if (typeof event.data === 'string') this.handle(event.data);
    };
    const onEnded = () => {
      // The check reconnects, at a pace that backs off.
      if (current === this.socketGeneration) this.closeSocket();
    };
    socket.onclose = onEnded;
    socket.onerror = onEnded;
    // After every connection: the updates it missed are only in the history.
    this.historyGeneration += 1;
    this.historyAttempts = 0;
    void this.fetchHistory(this.historyGeneration);
  }

  private send(message: unknown) {
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      // Not open yet or already closed: the check reconnects.
    }
  }

  private handle(text: string) {
    const { instrument, series } = this;
    if (!instrument || !series) return;
    let message: { channel?: unknown; data?: Record<string, unknown> };
    try {
      message = JSON.parse(text) as typeof message;
    } catch {
      return;
    }
    const { channel, data } = message;
    if (!data) return;
    if (channel === 'candle') {
      if (data.s !== instrument.coin || data.i !== instrument.interval.source) {
        return;
      }
      const candle = parseFloatingChartCandle(data);
      if (!candle) return;
      series.apply(candle);
      this.onChange();
    } else if (
      channel === 'activeAssetCtx' ||
      channel === 'activeSpotAssetCtx'
    ) {
      if (data.coin !== instrument.coin) return;
      const context = (data.ctx ?? {}) as Record<string, unknown>;
      const previousDayPrice = Number(context.prevDayPx);
      const markPrice = Number(context.markPx);
      if (Number.isFinite(previousDayPrice)) {
        this.previousDayPrice = previousDayPrice;
      }
      if (Number.isFinite(markPrice)) this.markPrice = markPrice;
      this.onChange();
    }
  }

  private check() {
    if (!this.instrument) return;
    const now = this.now();
    const wasStale = this.isStale;
    if (this.socket && now - this.lastPingAt >= PING_INTERVAL_MS) {
      this.lastPingAt = now;
      this.send({ method: 'ping' });
    }
    // A new connection gets as long as an old one may stay silent.
    const isSilent =
      now - Math.max(this.lastMessageAt, this.connectAt) > SILENCE_LIMIT_MS;
    if (
      (!this.socket || isSilent) &&
      now - this.connectAt >= retryDelay(this.connectAttempts)
    ) {
      this.connect();
    }
    // Shows that the price stopped being live, with no update to do so.
    if (wasStale) this.onChange();
  }

  // History

  private async fetchHistory(current: number) {
    const { instrument, series } = this;
    if (!instrument || !series || current !== this.historyGeneration) return;
    const now = this.now();
    const span = series.sourceLimit * instrument.interval.sourceSeconds * 1000;
    let candles: IFloatingChartCandle[] | undefined;
    try {
      const response = await this.postInfo({
        type: 'candleSnapshot',
        req: {
          coin: instrument.coin,
          interval: instrument.interval.source,
          startTime: now - span,
          endTime: now,
        },
      });
      if (Array.isArray(response)) {
        candles = response
          .map(parseFloatingChartCandle)
          .filter((candle): candle is IFloatingChartCandle => !!candle);
      }
    } catch {
      candles = undefined;
    }
    if (current !== this.historyGeneration || this.series !== series) return;
    if (!candles) {
      this.historyAttempts += 1;
      this.retryTimer = this.timers.setTimeout(() => {
        this.retryTimer = undefined;
        void this.fetchHistory(current);
      }, retryDelay(this.historyAttempts));
      return;
    }
    this.historyAttempts = 0;
    series.merge(candles);
    this.onChange();
    if (!series.candles.length) void this.fetchLatestTrade(current);
  }

  private async fetchLatestTrade(current: number) {
    const { instrument } = this;
    if (!instrument) return;
    let trades: unknown;
    try {
      trades = await this.postInfo({
        type: 'recentTrades',
        coin: instrument.coin,
      });
    } catch {
      // The next trade arrives as a candle.
      return;
    }
    if (current !== this.historyGeneration) return;
    const price = readLatestTradePrice(trades, instrument.coin);
    if (price === undefined) return;
    this.tradePrice = price;
    this.onChange();
  }
}
