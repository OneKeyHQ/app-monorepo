import { HttpRequestError } from '@nktkas/hyperliquid';

import type { ICandle } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { TradingViewNativeHyperliquidGateway } from './tradingViewNativeHyperliquidGateway';

type ICandleListener = (candle: ICandle) => void;

interface IHyperliquidMockBag {
  candle: jest.Mock;
  candleListeners: ICandleListener[];
  candleSnapshot: jest.Mock;
  closeFunctions: jest.Mock[];
  readyFunctions: jest.Mock[];
  unsubscribeFunctions: jest.Mock[];
}

const globalMockBag = globalThis as typeof globalThis & {
  __tradingViewNativeHyperliquidGatewayMocks?: IHyperliquidMockBag;
};

jest.mock('@nktkas/hyperliquid', () => {
  const bag: IHyperliquidMockBag = {
    candle: jest.fn(),
    candleListeners: [],
    candleSnapshot: jest.fn(),
    closeFunctions: [],
    readyFunctions: [],
    unsubscribeFunctions: [],
  };
  bag.candle.mockImplementation(
    async (_request: unknown, listener: ICandleListener) => {
      bag.candleListeners.push(listener);
      const unsubscribe = jest.fn().mockResolvedValue(undefined);
      bag.unsubscribeFunctions.push(unsubscribe);
      return { unsubscribe };
    },
  );
  (
    globalThis as typeof globalThis & {
      __tradingViewNativeHyperliquidGatewayMocks?: IHyperliquidMockBag;
    }
  ).__tradingViewNativeHyperliquidGatewayMocks = bag;

  return {
    HttpRequestError: class extends Error {
      response?: Response;

      constructor({
        detail = 'HTTP request failed',
        response,
      }: {
        detail?: string;
        response?: Response;
      }) {
        super(detail);
        this.name = 'HttpRequestError';
        this.response = response;
      }
    },
    HttpTransport: jest.fn(),
    InfoClient: jest.fn(() => ({ candleSnapshot: bag.candleSnapshot })),
    SubscriptionClient: jest.fn(() => ({ candle: bag.candle })),
    WebSocketTransport: jest.fn(() => {
      const close = jest.fn().mockResolvedValue(undefined);
      const ready = jest.fn().mockResolvedValue(undefined);
      bag.closeFunctions.push(close);
      bag.readyFunctions.push(ready);
      return { close, ready };
    }),
  };
});

const mockLog = jest.fn<void, ['info' | 'warn', { info: string }]>();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    networkDoctor: {
      log: {
        error: jest.fn(),
        info: (log: { info: string }) => mockLog('info', log),
        warn: (log: { info: string }) => mockLog('warn', log),
      },
    },
  },
}));

function buildCandle(overrides: Partial<ICandle> = {}): ICandle {
  return {
    t: 1_720_000_000_000,
    T: 1_720_003_599_999,
    s: 'BTC',
    i: '1h',
    o: '63000',
    h: '64000',
    l: '62000',
    c: '63500',
    v: '15',
    n: 10,
    ...overrides,
  };
}

function createDeferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

describe('TradingViewNative Hyperliquid gateway', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    if (mocks) {
      mocks.candleListeners.length = 0;
      mocks.closeFunctions.length = 0;
      mocks.readyFunctions.length = 0;
      mocks.unsubscribeFunctions.length = 0;
      // Drops responses queued by an earlier test that did not use them.
      mocks.candleSnapshot.mockReset();
      mocks.candleSnapshot.mockResolvedValue([]);
    }
  });

  it('multiplexes subscribers for the same environment, coin, and interval', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const firstListener = jest.fn();
    const secondListener = jest.fn();
    const firstSubscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: firstListener,
      subscriberId: 'first',
    });
    const secondSubscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: secondListener,
      subscriberId: 'second',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;

    expect(mocks?.candle).toHaveBeenCalledTimes(1);
    mocks?.candleListeners[0]?.(buildCandle());
    expect(firstListener).toHaveBeenCalledTimes(1);
    expect(secondListener).toHaveBeenCalledTimes(1);

    await firstSubscription.unsubscribe();
    expect(mocks?.unsubscribeFunctions[0]).not.toHaveBeenCalled();
    await secondSubscription.unsubscribe();
    expect(mocks?.unsubscribeFunctions[0]).toHaveBeenCalledTimes(1);
    expect(mocks?.closeFunctions[0]).toHaveBeenCalledTimes(1);
  });

  it('does not let an obsolete lease remove a replacement subscriber', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const firstListener = jest.fn();
    const secondListener = jest.fn();
    const firstSubscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: firstListener,
      subscriberId: 'chart',
    });
    const secondSubscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: secondListener,
      subscriberId: 'chart',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;

    mocks?.candleListeners[0]?.(buildCandle());
    expect(firstListener).not.toHaveBeenCalled();
    expect(secondListener).toHaveBeenCalledTimes(1);

    await firstSubscription.unsubscribe();
    mocks?.candleListeners[0]?.(buildCandle());
    expect(secondListener).toHaveBeenCalledTimes(2);
    expect(mocks?.unsubscribeFunctions[0]).not.toHaveBeenCalled();

    await secondSubscription.unsubscribe();
    expect(mocks?.unsubscribeFunctions[0]).toHaveBeenCalledTimes(1);
  });

  it('keeps a healthy shared connection open while ensuring a quiet channel', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const listener = jest.fn();
    const subscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener,
      subscriberId: 'chart',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;

    await subscription.ensure();
    expect(mocks?.readyFunctions[0]).toHaveBeenCalledTimes(1);
    expect(mocks?.closeFunctions[0]).not.toHaveBeenCalled();
    expect(mocks?.candle).toHaveBeenCalledTimes(1);
    mocks?.candleListeners[0]?.(buildCandle());
    expect(listener).toHaveBeenCalledTimes(1);

    await subscription.unsubscribe();
    expect(mocks?.unsubscribeFunctions[0]).toHaveBeenCalledTimes(1);
    expect(mocks?.closeFunctions[0]).toHaveBeenCalledTimes(1);
  });

  it('restarts a shared connection only after transport readiness fails', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const listener = jest.fn();
    const subscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener,
      subscriberId: 'chart',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    mocks?.readyFunctions[0]?.mockRejectedValueOnce(
      new Error('transport terminated'),
    );

    await subscription.ensure();
    expect(mocks?.closeFunctions[0]).toHaveBeenCalledTimes(1);
    expect(mocks?.candle).toHaveBeenCalledTimes(2);
    mocks?.candleListeners[1]?.(buildCandle());
    expect(listener).toHaveBeenCalledTimes(1);

    await subscription.unsubscribe();
    expect(mocks?.unsubscribeFunctions[1]).toHaveBeenCalledTimes(1);
    expect(mocks?.closeFunctions[1]).toHaveBeenCalledTimes(1);
  });

  it('removes a lease that unsubscribes while its connection restarts', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const listener = jest.fn();
    const subscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener,
      subscriberId: 'chart',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    const closeRequest = createDeferred();
    const closeStarted = createDeferred();
    mocks?.readyFunctions[0]?.mockRejectedValueOnce(
      new Error('transport terminated'),
    );
    mocks?.closeFunctions[0]?.mockImplementationOnce(() => {
      closeStarted.resolve();
      return closeRequest.promise;
    });

    const ensureRequest = subscription.ensure();
    await closeStarted.promise;
    expect(mocks?.closeFunctions[0]).toHaveBeenCalledTimes(1);
    const unsubscribeRequest = subscription.unsubscribe();

    closeRequest.resolve();
    await ensureRequest;
    await unsubscribeRequest;

    expect(mocks?.candle).toHaveBeenCalledTimes(2);
    expect(mocks?.unsubscribeFunctions[1]).toHaveBeenCalledTimes(1);
    mocks?.candleListeners[1]?.(buildCandle());
    expect(listener).not.toHaveBeenCalled();
    expect(mocks?.closeFunctions[1]).toHaveBeenCalledTimes(1);
  });

  it('keeps a new lease on the shared connection during a restart', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const firstListener = jest.fn();
    const secondListener = jest.fn();
    const firstSubscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: firstListener,
      subscriberId: 'first',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    const closeRequest = createDeferred();
    const closeStarted = createDeferred();
    mocks?.readyFunctions[0]?.mockRejectedValueOnce(
      new Error('transport terminated'),
    );
    mocks?.closeFunctions[0]?.mockImplementationOnce(() => {
      closeStarted.resolve();
      return closeRequest.promise;
    });

    const ensureRequest = firstSubscription.ensure();
    await closeStarted.promise;
    expect(mocks?.closeFunctions[0]).toHaveBeenCalledTimes(1);
    const secondSubscriptionRequest = gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: secondListener,
      subscriberId: 'second',
    });

    closeRequest.resolve();
    await ensureRequest;
    const secondSubscription = await secondSubscriptionRequest;

    expect(mocks?.closeFunctions).toHaveLength(2);
    expect(mocks?.candle).toHaveBeenCalledTimes(2);
    mocks?.candleListeners[1]?.(buildCandle());
    expect(firstListener).toHaveBeenCalledTimes(1);
    expect(secondListener).toHaveBeenCalledTimes(1);

    await firstSubscription.unsubscribe();
    await secondSubscription.unsubscribe();
    expect(mocks?.closeFunctions[1]).toHaveBeenCalledTimes(1);
  });

  it('closes an unused connection even when channel cleanup fails', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const subscription = await gateway.subscribeCandle({
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      listener: jest.fn(),
      subscriberId: 'chart',
    });
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    mocks?.unsubscribeFunctions[0]?.mockRejectedValueOnce(
      new Error('unsubscribe failed'),
    );

    await expect(subscription.unsubscribe()).rejects.toThrow(
      'unsubscribe failed',
    );
    expect(mocks?.closeFunctions[0]).toHaveBeenCalledTimes(1);
  });

  it('normalizes history and forwards its abort signal', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const abortController = new AbortController();
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    mocks?.candleSnapshot.mockResolvedValue([
      buildCandle(),
      buildCandle({ c: 'invalid' }),
    ]);

    await expect(
      gateway.fetchCandles({
        coin: 'BTC',
        environment: 'mainnet',
        interval: '1h',
        signal: abortController.signal,
        timeFrom: 1_720_000_000,
        timeTo: 1_720_003_600,
      }),
    ).resolves.toEqual({
      points: [
        {
          o: 63_000,
          h: 64_000,
          l: 62_000,
          c: 63_500,
          v: 15,
          t: 1_720_000_000,
        },
      ],
      total: 1,
    });
    expect(mocks?.candleSnapshot).toHaveBeenCalledWith(
      {
        coin: 'BTC',
        interval: '1h',
        startTime: 1_720_000_000_000,
        endTime: 1_720_003_600_000,
      },
      abortController.signal,
    );
  });
  it('clamps mainnet BTC spot requests and normalizes the returned boundary day', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    mocks?.candleSnapshot.mockResolvedValue([
      buildCandle({
        s: '@142',
        i: '1d',
        t: 1_739_491_200_000,
        T: 1_739_577_599_999,
        o: '240000',
        h: '240000',
        l: '96000',
        c: '97578',
      }),
    ]);
    const result = await gateway.fetchCandles({
      coin: '@142',
      environment: 'mainnet',
      interval: '1d',
      timeFrom: 0,
      timeTo: 1_740_000_000,
    });
    expect(mocks?.candleSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ startTime: 1_739_556_000_000 }),
      undefined,
    );
    expect(result.points[0]).toMatchObject({
      t: 1_739_491_200,
      o: 98_998,
      h: 98_998,
      l: 96_000,
      c: 97_578,
    });
  });

  describe('rate-limited history', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const httpError = (status: number) =>
      new HttpRequestError({ response: new Response(null, { status }) });
    const request = {
      coin: 'BTC',
      environment: 'mainnet',
      interval: '1h',
      timeFrom: 1_720_000_000,
      timeTo: 1_720_003_600,
    } as const;
    // The log lines so far, with the id that pairs them taken out.
    const readLog = () =>
      mockLog.mock.calls.map(([level, { info }]) => {
        const [, id, state] =
          /^Hyperliquid candles BTC 1h #([0-9a-f]{8}): (.+)$/.exec(info) ?? [];
        return { id, line: `${level}: ${state}` };
      });

    it('waits five seconds after a 429 and requests the history again', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      mocks?.candleSnapshot
        .mockRejectedValueOnce(httpError(429))
        .mockRejectedValueOnce(httpError(429))
        .mockResolvedValueOnce([buildCandle()]);

      const result = gateway.fetchCandles({
        ...request,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(4999);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(2);
      await jest.advanceTimersByTimeAsync(5000);

      await expect(result).resolves.toMatchObject({ total: 1 });
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(3);
      // A range that ended long ago is asked for unchanged.
      expect(mocks?.candleSnapshot).toHaveBeenLastCalledWith(
        expect.objectContaining({ endTime: 1_720_003_600_000 }),
        expect.anything(),
      );
    });

    it('reports each retry right before sending it', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      mocks?.candleSnapshot
        .mockRejectedValueOnce(httpError(429))
        .mockRejectedValueOnce(httpError(429))
        .mockResolvedValueOnce([buildCandle()]);
      const sentBeforeRetry: (number | undefined)[] = [];

      const result = gateway.fetchCandles({
        ...request,
        onRateLimitRetry: () =>
          sentBeforeRetry.push(mocks?.candleSnapshot.mock.calls.length),
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(4999);
      // Not while the request still waits.
      expect(sentBeforeRetry).toEqual([]);
      await jest.advanceTimersByTimeAsync(5001);

      await expect(result).resolves.toMatchObject({ total: 1 });
      expect(sentBeforeRetry).toEqual([1, 2]);
    });

    it('asks a request for the latest candles again up to the retry time', async () => {
      jest.setSystemTime(1_720_003_600_500);
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      mocks?.candleSnapshot
        .mockRejectedValueOnce(httpError(429))
        .mockResolvedValueOnce([buildCandle()]);

      const result = gateway.fetchCandles({
        ...request,
        followsLatest: true,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(5000);

      await expect(result).resolves.toMatchObject({ total: 1 });
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(2);
      expect(mocks?.candleSnapshot).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ endTime: 1_720_003_600_000 }),
        expect.anything(),
      );
      expect(mocks?.candleSnapshot).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ endTime: 1_720_003_605_500 }),
        expect.anything(),
      );
    });

    it('keeps the end of a range that just ended, e.g. indicator warmup', async () => {
      // A new market's only candle opened at 1_720_003_601; the warmup before
      // it ends one second earlier, close to now.
      jest.setSystemTime(1_720_003_601_500);
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      mocks?.candleSnapshot
        .mockRejectedValueOnce(httpError(429))
        .mockResolvedValueOnce([]);

      const result = gateway.fetchCandles({
        ...request,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(5000);

      await expect(result).resolves.toMatchObject({ total: 0 });
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(2);
      expect(mocks?.candleSnapshot).toHaveBeenLastCalledWith(
        expect.objectContaining({ endTime: 1_720_003_600_000 }),
        expect.anything(),
      );
    });

    it('fails a rate limit at once for a request that does not wait it out', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValueOnce(rateLimit);

      await expect(
        gateway.fetchCandles({
          ...request,
          signal: new AbortController().signal,
          waitOutRateLimit: false,
        }),
      ).rejects.toBe(rateLimit);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(1);
    });

    it('retries a rate limit at most ten times in a row per chart', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const chart = { used: 0 };

      const result = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(9 * 5000);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(10);
      // The tenth wait ends in the final failure; handle it before it lands.
      await Promise.all([
        expect(result).rejects.toBe(rateLimit),
        jest.advanceTimersByTimeAsync(5000),
      ]);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(11);

      // Another request of the same chart, e.g. the K-line hook's own retry,
      // fails at once.
      await expect(
        gateway.fetchCandles({
          ...request,
          rateLimitRetries: chart,
          signal: new AbortController().signal,
        }),
      ).rejects.toBe(rateLimit);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);

      // Another chart, e.g. the next split-view panel, waits again.
      mocks?.candleSnapshot
        .mockRejectedValueOnce(rateLimit)
        .mockResolvedValueOnce([buildCandle()]);
      const otherChart = gateway.fetchCandles({
        ...request,
        rateLimitRetries: { used: 0 },
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(5000);
      await expect(otherChart).resolves.toMatchObject({ total: 1 });
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(14);
    });

    it('gives a chart all retries again after a request succeeds', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const chart = { used: 9 };
      const usedWhenSent: number[] = [];
      mocks?.candleSnapshot
        .mockRejectedValueOnce(httpError(429))
        .mockImplementationOnce(async () => {
          usedWhenSent.push(chart.used);
          return [buildCandle()];
        });

      const result = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(4999);
      // A retry counts when it is sent, not while it waits.
      expect(chart.used).toBe(9);
      await jest.advanceTimersByTimeAsync(1);

      await expect(result).resolves.toMatchObject({ total: 1 });
      // The chart's tenth retry.
      expect(usedWhenSent).toEqual([10]);
      expect(chart.used).toBe(0);
    });

    it('stops waiting once the request is aborted', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValueOnce(rateLimit);
      const abortController = new AbortController();
      const onRateLimitRetry = jest.fn();

      // Pending until the abort, so it has a handler before it can reject.
      const result = gateway.fetchCandles({
        ...request,
        onRateLimitRetry,
        signal: abortController.signal,
      });
      await jest.advanceTimersByTimeAsync(1000);
      abortController.abort();
      await expect(result).rejects.toBe(rateLimit);
      await jest.advanceTimersByTimeAsync(10_000);

      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(1);
      expect(onRateLimitRetry).not.toHaveBeenCalled();
    });

    it('does not count a retry whose wait an abort ended', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const chart = { used: 0 };

      // Twelve loads in a row that the next one replaces during its wait,
      // e.g. interval switches while the limit lasts.
      for (let load = 0; load < 12; load += 1) {
        const abortController = new AbortController();
        const result = gateway.fetchCandles({
          ...request,
          rateLimitRetries: chart,
          signal: abortController.signal,
        });
        await jest.advanceTimersByTimeAsync(1000);
        abortController.abort();
        await expect(result).rejects.toBe(rateLimit);
        expect(chart.used).toBe(0);
      }
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);

      // The load that stays still waits the limit out.
      mocks?.candleSnapshot
        .mockRejectedValueOnce(rateLimit)
        .mockResolvedValueOnce([buildCandle()]);
      const result = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(5000);
      await expect(result).resolves.toMatchObject({ total: 1 });
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(14);
    });

    it('keeps the retries other requests of the chart count', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const chart = { used: 0 };
      const abortController = new AbortController();

      const waiting = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: new AbortController().signal,
      });
      await jest.advanceTimersByTimeAsync(5000);
      expect(chart.used).toBe(1);
      const aborted = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: abortController.signal,
      });
      await jest.advanceTimersByTimeAsync(1000);
      abortController.abort();
      await expect(aborted).rejects.toBe(rateLimit);

      expect(chart.used).toBe(1);
      mocks?.candleSnapshot.mockResolvedValueOnce([buildCandle()]);
      await jest.advanceTimersByTimeAsync(4000);
      await expect(waiting).resolves.toMatchObject({ total: 1 });
    });

    it('counts only sent retries when a wait is aborted after the chart started over', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const chart = { used: 0 };
      const staleAbortController = new AbortController();
      const abortController = new AbortController();

      const stale = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: staleAbortController.signal,
      });
      await jest.advanceTimersByTimeAsync(1000);
      // The chart starts a new load while the earlier request still waits,
      // and that request is aborted only after the new one met the limit.
      chart.used = 0;
      const latest = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: abortController.signal,
        waitOutRateLimit: 'untilAborted',
      });
      await jest.advanceTimersByTimeAsync(1000);
      staleAbortController.abort();
      await expect(stale).rejects.toBe(rateLimit);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(2);

      // The new load has its ten retries five seconds apart, and no more.
      await jest.advanceTimersByTimeAsync(4000 + 9 * 5000);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);
      expect(chart.used).toBe(10);
      await jest.advanceTimersByTimeAsync(29_999);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);
      await jest.advanceTimersByTimeAsync(1);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(13);

      abortController.abort();
      await expect(latest).rejects.toBe(rateLimit);
    });

    it('sends at most ten retries in a row when requests of a chart wait together', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const chart = { used: 9 };

      const results = [0, 1].map(() =>
        gateway.fetchCandles({
          ...request,
          rateLimitRetries: chart,
          signal: new AbortController().signal,
        }),
      );
      // Both wait for the chart's last retry; one sends it, the other fails.
      await Promise.all([
        ...results.map((result) => expect(result).rejects.toBe(rateLimit)),
        jest.advanceTimersByTimeAsync(5000),
      ]);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(3);
      expect(chart.used).toBe(10);
    });

    it('keeps retrying a request that waits until aborted, every 30 seconds after ten retries', async () => {
      jest.setSystemTime(1_720_003_600_500);
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      mocks?.candleSnapshot.mockRejectedValue(httpError(429));
      const chart = { used: 0 };
      const onRateLimitWait = jest.fn<void, [number]>();

      const result = gateway.fetchCandles({
        ...request,
        followsLatest: true,
        onRateLimitWait,
        rateLimitRetries: chart,
        signal: new AbortController().signal,
        waitOutRateLimit: 'untilAborted',
      });
      // Ten retries five seconds apart, as for any request of the chart.
      await jest.advanceTimersByTimeAsync(10 * 5000);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(11);
      expect(chart.used).toBe(10);

      await jest.advanceTimersByTimeAsync(29_999);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(11);
      await jest.advanceTimersByTimeAsync(1);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);
      await jest.advanceTimersByTimeAsync(30_000);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(13);
      expect(chart.used).toBe(10);

      // The limit lifts: the next retry loads the candles up to its time.
      mocks?.candleSnapshot.mockResolvedValueOnce([buildCandle()]);
      await jest.advanceTimersByTimeAsync(30_000);
      await expect(result).resolves.toMatchObject({ total: 1 });
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(14);
      expect(mocks?.candleSnapshot).toHaveBeenLastCalledWith(
        expect.objectContaining({ endTime: 1_720_003_600_500 + 140_000 }),
        expect.anything(),
      );
      expect(chart.used).toBe(0);
      // Each wait is reported with its delay as it starts.
      expect(onRateLimitWait.mock.calls.map(([delay]) => delay)).toEqual([
        ...Array.from({ length: 10 }, () => 5000),
        30_000,
        30_000,
        30_000,
      ]);
    });

    it("fails the chart's other requests at once while one waits until aborted", async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const chart = { used: 0 };
      const abortController = new AbortController();

      const latest = gateway.fetchCandles({
        ...request,
        rateLimitRetries: chart,
        signal: abortController.signal,
        waitOutRateLimit: 'untilAborted',
      });
      await jest.advanceTimersByTimeAsync(10 * 5000);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(11);

      // E.g. older history, which keeps the chart's ten retries.
      await expect(
        gateway.fetchCandles({
          ...request,
          rateLimitRetries: chart,
          signal: new AbortController().signal,
        }),
      ).rejects.toBe(rateLimit);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);

      // An abort ends the slow wait as well, and nothing is sent after it.
      await jest.advanceTimersByTimeAsync(10_000);
      abortController.abort();
      await expect(latest).rejects.toBe(rateLimit);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);
      expect(chart.used).toBe(10);
    });

    it("stops at the chart's retries when nothing can abort the request", async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);

      const result = gateway.fetchCandles({
        ...request,
        waitOutRateLimit: 'untilAborted',
      });
      await jest.advanceTimersByTimeAsync(9 * 5000);
      await Promise.all([
        expect(result).rejects.toBe(rateLimit),
        jest.advanceTimersByTimeAsync(5000),
      ]);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(11);
    });

    it('logs a visible load when it first waits and when it ends, paired by an id', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      const abortController = new AbortController();

      // Two charts load the same coin and interval during the limit. One
      // switches away during its fast retries.
      const [cancelled, recovered] = [
        abortController,
        new AbortController(),
      ].map(({ signal }) =>
        gateway.fetchCandles({
          ...request,
          signal,
          waitOutRateLimit: 'untilAborted',
        }),
      );
      await jest.advanceTimersByTimeAsync(12_000);
      abortController.abort();
      await expect(cancelled).rejects.toBe(rateLimit);

      // The other one retries twelve times, two of them at the slow pace.
      // None of the retries adds a line.
      await jest.advanceTimersByTimeAsync(98_000);
      expect(mockLog).toHaveBeenCalledTimes(3);
      mocks?.candleSnapshot.mockResolvedValueOnce([buildCandle()]);
      await jest.advanceTimersByTimeAsync(30_000);
      await expect(recovered).resolves.toMatchObject({ total: 1 });

      const log = readLog();
      expect(log.map(({ line }) => line)).toEqual([
        'warn: rate limited, waiting to retry',
        'warn: rate limited, waiting to retry',
        'info: cancelled in the fast phase, 12 s after the first request',
        'info: loaded in the slow phase, 140 s after the first request',
      ]);
      const [cancelledId, recoveredId] = log.map(({ id }) => id);
      expect(recoveredId).not.toBe(cancelledId);
      expect(log.map(({ id }) => id)).toEqual([
        cancelledId,
        recoveredId,
        cancelledId,
        recoveredId,
      ]);
    });

    it.each([
      [
        'failed with HTTP 500',
        {
          detail: 'the response body',
          response: new Response(null, { status: 500 }),
        },
      ],
      [
        'failed with HttpRequestError',
        { detail: 'Request timed out after 10000 ms' },
      ],
      ['cancelled', { detail: 'Request aborted' }],
    ])(
      'logs "%s", without the message, when another error ends a visible load',
      async (outcome, options) => {
        const gateway = new TradingViewNativeHyperliquidGateway();
        const abortController = new AbortController();
        const error = new HttpRequestError(options);
        globalMockBag.__tradingViewNativeHyperliquidGatewayMocks?.candleSnapshot
          .mockRejectedValueOnce(httpError(429))
          .mockImplementationOnce(async () => {
            if (outcome === 'cancelled') {
              // The chart switches away while the retry is on its way.
              abortController.abort();
            }
            throw error;
          });

        await Promise.all([
          expect(
            gateway.fetchCandles({
              ...request,
              signal: abortController.signal,
              waitOutRateLimit: 'untilAborted',
            }),
          ).rejects.toBe(error),
          jest.advanceTimersByTimeAsync(5000),
        ]);

        expect(readLog().map(({ line }) => line)).toEqual([
          'warn: rate limited, waiting to retry',
          `info: ${outcome} in the fast phase, 5 s after the first request`,
        ]);
      },
    );

    it('logs neither background requests nor a load that meets no limit', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const { signal } = new AbortController();

      await gateway.fetchCandles({
        ...request,
        signal,
        waitOutRateLimit: 'untilAborted',
      });
      // Older history, for example, uses up the chart's ten retries.
      const rateLimit = httpError(429);
      mocks?.candleSnapshot.mockRejectedValue(rateLimit);
      await Promise.all([
        expect(gateway.fetchCandles({ ...request, signal })).rejects.toBe(
          rateLimit,
        ),
        jest.advanceTimersByTimeAsync(10 * 5000),
      ]);

      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(12);
      expect(mockLog).not.toHaveBeenCalled();
    });

    it('fails other request errors without waiting', async () => {
      const gateway = new TradingViewNativeHyperliquidGateway();
      const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
      const serverError = httpError(500);
      mocks?.candleSnapshot.mockRejectedValueOnce(serverError);

      await expect(gateway.fetchCandles(request)).rejects.toBe(serverError);
      expect(mocks?.candleSnapshot).toHaveBeenCalledTimes(1);
    });
  });

  it('does not request pre-boundary history, while testnet keeps its original range', async () => {
    const gateway = new TradingViewNativeHyperliquidGateway();
    const mocks = globalMockBag.__tradingViewNativeHyperliquidGatewayMocks;
    const request = {
      coin: '@142',
      interval: '1d',
      timeFrom: 0,
      timeTo: 1_739_556_000,
    } as const;
    await expect(
      gateway.fetchCandles({ ...request, environment: 'mainnet' }),
    ).resolves.toEqual({ points: [], total: 0 });
    expect(mocks?.candleSnapshot).not.toHaveBeenCalled();
    await gateway.fetchCandles({ ...request, environment: 'testnet' });
    expect(mocks?.candleSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ startTime: 0, endTime: 1_739_556_000_000 }),
      undefined,
    );
  });
});
