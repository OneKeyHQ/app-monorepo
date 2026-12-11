import { FloatingChartFeed } from './floatingChartFeed';

import type {
  IFloatingChartSocket,
  IFloatingChartTimers,
} from './floatingChartFeed';
import type { IFloatingChartInstrument } from '../types';

class FakeSocket implements IFloatingChartSocket {
  sent: unknown[] = [];

  isClosed = false;

  onopen: (() => void) | null = null;

  onmessage: ((event: { data: unknown }) => void) | null = null;

  onclose: (() => void) | null = null;

  onerror: (() => void) | null = null;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.isClosed = true;
  }

  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const instrument: IFloatingChartInstrument = {
  coin: 'BTC',
  title: 'BTCUSDC',
  badge: 'Perp',
  interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
};

function candleJson(time: number, close: string, trades = 1) {
  return {
    t: time,
    T: time + 3_599_999,
    s: 'BTC',
    i: '1h',
    o: '100.0',
    h: '200.0',
    l: '50.0',
    c: close,
    v: '1',
    n: trades,
  };
}

describe('floating chart feed (web)', () => {
  let now: number;
  let sockets: FakeSocket[];
  let history: Array<(value: unknown) => void>;
  let requests: unknown[];
  let onChange: jest.Mock;
  let timers: IFloatingChartTimers;

  // Lets the history request's promise settle.
  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };

  function createFeed() {
    return new FloatingChartFeed({
      onChange,
      timers,
      now: () => now,
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      postInfo: (body) => {
        requests.push(body);
        return new Promise((resolve) => history.push(resolve));
      },
    });
  }

  beforeEach(() => {
    jest.useFakeTimers();
    now = 1_796_140_000_000;
    sockets = [];
    history = [];
    requests = [];
    onChange = jest.fn();
    timers = {
      setTimeout: (handler, delay) =>
        setTimeout(handler, delay) as unknown as number,
      clearTimeout: (id) => clearTimeout(id),
      setInterval: (handler, delay) =>
        setInterval(handler, delay) as unknown as number,
      clearInterval: (id) => clearInterval(id),
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('subscribes and fills in the history', async () => {
    const feed = createFeed();
    feed.start(instrument);
    expect(sockets).toHaveLength(1);
    expect(requests).toEqual([
      {
        type: 'candleSnapshot',
        req: {
          coin: 'BTC',
          interval: '1h',
          startTime: now - 64 * 3_600_000,
          endTime: now,
        },
      },
    ]);
    sockets[0].onopen?.();
    expect(sockets[0].sent).toEqual([
      {
        method: 'subscribe',
        subscription: { type: 'candle', coin: 'BTC', interval: '1h' },
      },
      {
        method: 'subscribe',
        subscription: { type: 'activeAssetCtx', coin: 'BTC' },
      },
    ]);

    history[0]([candleJson(1000, '110.0', 3), candleJson(0, '105.0')]);
    await flush();
    expect(feed.candles.map(({ closeText }) => closeText)).toEqual([
      '105.0',
      '110.0',
    ]);

    sockets[0].receive({
      channel: 'candle',
      data: candleJson(1000, '111.5', 4),
    });
    // Another coin's or interval's candle is ignored.
    sockets[0].receive({
      channel: 'candle',
      data: { ...candleJson(1000, '1.0', 9), s: 'ETH' },
    });
    expect(feed.candles.at(-1)?.closeText).toBe('111.5');

    sockets[0].receive({
      channel: 'activeAssetCtx',
      data: { coin: 'BTC', ctx: { prevDayPx: '100', markPx: '102.5' } },
    });
    expect(feed.changePercent).toBeCloseTo(2.5);
    expect(onChange).toHaveBeenCalled();
  });

  it('dims after a silence and reconnects', () => {
    const feed = createFeed();
    feed.start(instrument);
    sockets[0].receive({ channel: 'pong' });
    expect(feed.isStale).toBe(false);

    now += 10_000;
    jest.advanceTimersByTime(10_000);
    // Pings the open socket.
    expect(sockets[0].sent).toContainEqual({ method: 'ping' });

    now += 15_000;
    jest.advanceTimersByTime(15_000);
    expect(feed.isStale).toBe(true);
    // A silent socket is replaced.
    expect(sockets).toHaveLength(2);
    expect(sockets[0].isClosed).toBe(true);
    expect(onChange).toHaveBeenCalled();
  });

  it('retries a failed history request', async () => {
    const feed = createFeed();
    feed.start(instrument);
    history[0](undefined);
    await flush();
    expect(requests).toHaveLength(1);
    jest.advanceTimersByTime(2000);
    expect(requests).toHaveLength(2);
    history[1]([candleJson(0, '1.0')]);
    await flush();
    expect(feed.candles).toHaveLength(1);
  });

  it('takes the price of the latest trade when no candle has one', async () => {
    const feed = createFeed();
    feed.start(instrument);
    // No trade in the candles' time, as on a quiet spot market.
    history[0]([]);
    await flush();
    expect(requests[1]).toEqual({ type: 'recentTrades', coin: 'BTC' });
    history[1]([
      { coin: 'BTC', px: '101.5', time: 2000 },
      { coin: 'BTC', px: '102.0', time: 3000 },
      { coin: 'ETH', px: '9.0', time: 4000 },
      { coin: 'BTC', px: '100.0', time: 1000 },
    ]);
    await flush();
    expect(feed.lastTradePrice).toBe('102.0');

    // A market that traded in the candles' time needs no trades.
    feed.start(instrument);
    history[2]([candleJson(0, '1.0')]);
    await flush();
    expect(requests).toHaveLength(3);
    expect(feed.lastTradePrice).toBeUndefined();
  });

  it('ignores what arrives after it stopped or moved on', async () => {
    const feed = createFeed();
    feed.start(instrument);
    const [first] = sockets;
    feed.start({ ...instrument, coin: 'ETH' });
    expect(first.isClosed).toBe(true);
    history[0]([candleJson(0, '1.0')]);
    first.receive({ channel: 'candle', data: candleJson(0, '1.0') });
    await flush();
    expect(feed.candles).toEqual([]);

    feed.stop();
    expect(sockets[1].isClosed).toBe(true);
    history[1]([{ ...candleJson(0, '2.0'), s: 'ETH' }]);
    await flush();
    expect(feed.candles).toEqual([]);
    jest.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
  });
});
