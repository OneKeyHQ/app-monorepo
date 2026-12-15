import {
  HttpRequestError,
  HttpTransport,
  InfoClient,
  SubscriptionClient,
  WebSocketTransport,
} from '@nktkas/hyperliquid';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type {
  ICandle,
  IPerpsSubscription,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import type {
  IMarketTokenKLineDataPoint,
  IMarketTokenKLineResponse,
} from '@onekeyhq/shared/types/marketV2';

import {
  getHyperliquidCandleHistoryBoundary,
  normalizeHyperliquidCandle,
  normalizeHyperliquidHistoryCandle,
} from './hyperliquidCandleUtils';

import type { IHyperliquidCandleInterval } from './hyperliquidCandleUtils';
import type { ITradingViewNativeHyperliquidEnvironment } from '../../../types';
import type {
  ITradingViewNativeHistoryRequest,
  ITradingViewNativeRateLimitRetries,
} from '../types';

type IHyperliquidCandleListener = (point: IMarketTokenKLineDataPoint) => void;

interface IHyperliquidCandleListenerRegistration {
  listener: IHyperliquidCandleListener;
}

interface IHyperliquidCandleChannel {
  coin: string;
  interval: IHyperliquidCandleInterval;
  listeners: Map<string, IHyperliquidCandleListenerRegistration>;
  mutation: Promise<void>;
  subscription?: IPerpsSubscription;
}

interface IHyperliquidEnvironmentConnection {
  channels: Map<string, IHyperliquidCandleChannel>;
  client: SubscriptionClient;
  isActive: boolean;
  transport: WebSocketTransport;
}

interface ISubscribeHyperliquidCandleParams {
  coin: string;
  environment: ITradingViewNativeHyperliquidEnvironment;
  interval: IHyperliquidCandleInterval;
  listener: IHyperliquidCandleListener;
  subscriberId: string;
}

interface IFetchHyperliquidCandlesParams {
  coin: string;
  environment: ITradingViewNativeHyperliquidEnvironment;
  // A retry asks for candles up to the time it is sent.
  followsLatest?: boolean;
  interval: IHyperliquidCandleInterval;
  onRateLimitRetry?: () => void;
  onRateLimitWait?: ITradingViewNativeHistoryRequest['onRateLimitWait'];
  // The chart's count; without one, the request counts its own retries.
  rateLimitRetries?: ITradingViewNativeRateLimitRetries;
  signal?: AbortSignal;
  timeFrom: number;
  timeTo: number;
  waitOutRateLimit?: ITradingViewNativeHistoryRequest['waitOutRateLimit'];
}

function getChannelKey(coin: string, interval: IHyperliquidCandleInterval) {
  return `${coin}:${interval}`;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

// Hyperliquid limits request weight per IP, and a split view loads several
// charts at once. A rate-limited history request waits and tries again, so
// the chart loads late instead of showing no data, unless the limit lasts:
// each chart retries at most this many times in a row.
const RATE_LIMIT_RETRY_DELAY_MS = 5000;
const RATE_LIMIT_MAX_RETRIES = 10;
// Past those retries only a request that waits until it is aborted goes on,
// at a slower pace: rejected requests may count toward the limit, which
// everyone behind the IP shares.
const RATE_LIMIT_SLOW_RETRY_DELAY_MS = 30_000;
type IRateLimitPhase = 'fast' | 'slow';

function isRateLimitError(error: unknown) {
  return error instanceof HttpRequestError && error.response?.status === 429;
}

// The status or the class only: the message can carry the response body.
function getErrorKind(error: unknown) {
  if (error instanceof HttpRequestError && error.response) {
    return `HTTP ${error.response.status}`;
  }
  return error instanceof Error ? error.name : 'an unknown error';
}

// Two local log lines for a visible load that meets the limit, however often it
// retries: when it first waits and when it ends. The id pairs them, as several
// charts can load the same coin and interval at once.
function createRateLimitLog(
  coin: string,
  interval: IHyperliquidCandleInterval,
) {
  const startedAt = Date.now();
  let label: string | undefined;
  let phase: IRateLimitPhase = 'fast';
  return {
    onWait: (nextPhase: IRateLimitPhase) => {
      phase = nextPhase;
      if (!label) {
        const id = generateUUID().slice(0, 8);
        label = `Hyperliquid candles ${coin} ${interval} #${id}`;
        defaultLogger.networkDoctor.log.warn({
          info: `${label}: rate limited, waiting to retry`,
        });
      }
    },
    onEnd: (outcome: string) => {
      if (label) {
        const seconds = Math.round((Date.now() - startedAt) / 1000);
        defaultLogger.networkDoctor.log.info({
          info: `${label}: ${outcome} in the ${phase} phase, ${seconds} s after the first request`,
        });
      }
    },
  };
}

// Resolves early once the request is aborted.
function waitForRateLimitRetry(delay: number, signal?: AbortSignal) {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const timeoutState: { timer?: ReturnType<typeof setTimeout> } = {};
    const finish = () => {
      clearTimeout(timeoutState.timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    timeoutState.timer = setTimeout(finish, delay);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

export class TradingViewNativeHyperliquidGateway {
  private readonly connections = new Map<
    ITradingViewNativeHyperliquidEnvironment,
    IHyperliquidEnvironmentConnection
  >();

  private readonly environmentMutations = new Map<
    ITradingViewNativeHyperliquidEnvironment,
    Promise<void>
  >();

  private readonly infoClients = new Map<
    ITradingViewNativeHyperliquidEnvironment,
    InfoClient
  >();

  private readonly restartPromises = new Map<
    ITradingViewNativeHyperliquidEnvironment,
    Promise<void>
  >();

  private createConnection(
    environment: ITradingViewNativeHyperliquidEnvironment,
  ): IHyperliquidEnvironmentConnection {
    const transport = new WebSocketTransport({
      isTestnet: environment === 'testnet',
      reconnect: {
        connectionTimeout: 5000,
        maxRetries: 999,
        reconnectionDelay: (attempt: number) =>
          Math.min(2 ** attempt * 150, 8000),
      },
      resubscribe: true,
    });
    return {
      channels: new Map(),
      client: new SubscriptionClient({ transport }),
      isActive: true,
      transport,
    };
  }

  private getConnection(environment: ITradingViewNativeHyperliquidEnvironment) {
    const existing = this.connections.get(environment);
    if (existing?.isActive) {
      return existing;
    }

    const connection = this.createConnection(environment);
    this.connections.set(environment, connection);
    return connection;
  }

  private getInfoClient(environment: ITradingViewNativeHyperliquidEnvironment) {
    const existing = this.infoClients.get(environment);
    if (existing) {
      return existing;
    }

    const client = new InfoClient({
      transport: new HttpTransport({ isTestnet: environment === 'testnet' }),
    });
    this.infoClients.set(environment, client);
    return client;
  }

  private enqueueChannelMutation(
    channel: IHyperliquidCandleChannel,
    mutation: () => Promise<void>,
  ) {
    const nextMutation = channel.mutation.catch(() => undefined).then(mutation);
    channel.mutation = nextMutation.catch(() => undefined);
    return nextMutation;
  }

  private enqueueEnvironmentMutation<T>(
    environment: ITradingViewNativeHyperliquidEnvironment,
    mutation: () => Promise<T>,
  ) {
    const previousMutation =
      this.environmentMutations.get(environment) ?? Promise.resolve();
    const nextMutation = previousMutation.catch(() => undefined).then(mutation);
    this.environmentMutations.set(
      environment,
      nextMutation.then(
        () => undefined,
        () => undefined,
      ),
    );
    return nextMutation;
  }

  private async reconcileChannel({
    channel,
    connection,
    environment,
  }: {
    channel: IHyperliquidCandleChannel;
    connection: IHyperliquidEnvironmentConnection;
    environment: ITradingViewNativeHyperliquidEnvironment;
  }) {
    if (
      !connection.isActive ||
      this.connections.get(environment) !== connection
    ) {
      return;
    }

    if (channel.listeners.size === 0) {
      if (channel.subscription) {
        const subscription = channel.subscription;
        channel.subscription = undefined;
        await subscription.unsubscribe();
      }
      return;
    }

    if (channel.subscription) {
      return;
    }

    const subscription = await connection.client.candle(
      { coin: channel.coin, interval: channel.interval },
      (candle: ICandle) => {
        if (
          !connection.isActive ||
          this.connections.get(environment) !== connection ||
          candle.s !== channel.coin ||
          candle.i !== channel.interval
        ) {
          return;
        }

        const point = normalizeHyperliquidCandle(candle);
        if (!point) {
          return;
        }

        channel.listeners.forEach(({ listener }) => {
          try {
            listener(point);
          } catch (error) {
            defaultLogger.networkDoctor.log.error({
              info: `Failed to deliver Hyperliquid candle: ${getErrorMessage(
                error,
              )}`,
            });
          }
        });
      },
    );

    if (
      !connection.isActive ||
      this.connections.get(environment) !== connection ||
      channel.listeners.size === 0
    ) {
      await subscription.unsubscribe();
      return;
    }

    channel.subscription = subscription;
  }

  private async disposeConnectionIfUnused(
    environment: ITradingViewNativeHyperliquidEnvironment,
  ) {
    const connection = this.connections.get(environment);
    if (!connection) {
      return;
    }

    for (const channel of connection.channels.values()) {
      if (channel.listeners.size > 0 || channel.subscription) {
        return;
      }
    }

    connection.isActive = false;
    this.connections.delete(environment);
    try {
      connection.transport.close();
    } catch (error) {
      defaultLogger.networkDoctor.log.error({
        info: `Failed to close shared Hyperliquid candle WebSocket: ${getErrorMessage(
          error,
        )}`,
      });
    }
  }

  private async requestCandleSnapshot({
    coin,
    endTime,
    environment,
    followsLatest = false,
    interval,
    onRateLimitRetry,
    onRateLimitWait,
    rateLimitRetries = { used: 0 },
    signal,
    startTime,
    waitOutRateLimit = true,
  }: {
    coin: string;
    endTime: number;
    environment: ITradingViewNativeHyperliquidEnvironment;
    followsLatest?: boolean;
    interval: IHyperliquidCandleInterval;
    onRateLimitRetry?: () => void;
    onRateLimitWait?: ITradingViewNativeHistoryRequest['onRateLimitWait'];
    rateLimitRetries?: ITradingViewNativeRateLimitRetries;
    signal?: AbortSignal;
    startTime: number;
    waitOutRateLimit?: ITradingViewNativeHistoryRequest['waitOutRateLimit'];
  }) {
    const client = this.getInfoClient(environment);
    // Only an abort ends a wait without a limit, so it needs a signal.
    const waitsUntilAborted =
      waitOutRateLimit === 'untilAborted' && Boolean(signal);
    // Background requests can be many, so they stay out of the log.
    const rateLimitLog = waitsUntilAborted
      ? createRateLimitLog(coin, interval)
      : undefined;
    let requestEndTime = endTime;
    for (;;) {
      try {
        const candles = await client.candleSnapshot(
          { coin, interval, startTime, endTime: requestEndTime },
          signal,
        );
        // The limit has lifted: the chart's next rate limit gets all retries.
        rateLimitRetries.used = 0;
        rateLimitLog?.onEnd('loaded');
        return candles;
      } catch (error) {
        if (!waitOutRateLimit || !isRateLimitError(error)) {
          rateLimitLog?.onEnd(
            signal?.aborted
              ? 'cancelled'
              : `failed with ${getErrorKind(error)}`,
          );
          throw error;
        }
        const hasRetry = rateLimitRetries.used < RATE_LIMIT_MAX_RETRIES;
        if (!hasRetry && !waitsUntilAborted) {
          throw error;
        }
        const retryDelay = hasRetry
          ? RATE_LIMIT_RETRY_DELAY_MS
          : RATE_LIMIT_SLOW_RETRY_DELAY_MS;
        rateLimitLog?.onWait(hasRetry ? 'fast' : 'slow');
        onRateLimitWait?.(retryDelay);
        await waitForRateLimitRetry(retryDelay, signal);
        // Stop once the caller aborts; it ignores the error.
        if (signal?.aborted) {
          rateLimitLog?.onEnd('cancelled');
          throw error;
        }
        // A retry counts when it is sent, so a wait an abort ended costs none.
        if (rateLimitRetries.used < RATE_LIMIT_MAX_RETRIES) {
          rateLimitRetries.used += 1;
        } else if (!waitsUntilAborted) {
          // Another request of the chart sent its last retry during the wait.
          throw error;
        }
        // Other ranges stay fixed: candles past their end could overwrite
        // newer live updates the chart already shows.
        if (followsLatest) {
          requestEndTime = Math.max(endTime, Date.now());
        }
        onRateLimitRetry?.();
      }
    }
  }

  async fetchCandles({
    coin,
    environment,
    followsLatest,
    interval,
    onRateLimitRetry,
    onRateLimitWait,
    rateLimitRetries,
    signal,
    timeFrom,
    timeTo,
    waitOutRateLimit,
  }: IFetchHyperliquidCandlesParams): Promise<IMarketTokenKLineResponse> {
    const boundary = getHyperliquidCandleHistoryBoundary(coin, environment);
    const startTime = boundary
      ? Math.max(timeFrom * 1000, boundary.startTime)
      : timeFrom * 1000;
    if (boundary && startTime >= timeTo * 1000) {
      return { points: [], total: 0 };
    }
    const candles = await this.requestCandleSnapshot({
      coin,
      endTime: timeTo * 1000,
      environment,
      followsLatest,
      interval,
      onRateLimitRetry,
      onRateLimitWait,
      rateLimitRetries,
      signal,
      startTime,
      waitOutRateLimit,
    });
    const points = candles
      .map((candle) => normalizeHyperliquidHistoryCandle(candle, environment))
      .filter((point) => point !== null);

    return { points, total: points.length };
  }

  async subscribeCandle({
    coin,
    environment,
    interval,
    listener,
    subscriberId,
  }: ISubscribeHyperliquidCandleParams) {
    const channelKey = getChannelKey(coin, interval);
    const registration = { listener };

    await this.enqueueEnvironmentMutation(environment, async () => {
      const connection = this.getConnection(environment);
      const channel = connection.channels.get(channelKey) ?? {
        coin,
        interval,
        listeners: new Map<string, IHyperliquidCandleListenerRegistration>(),
        mutation: Promise.resolve(),
      };
      connection.channels.set(channelKey, channel);
      channel.listeners.set(subscriberId, registration);

      try {
        await this.enqueueChannelMutation(channel, () =>
          this.reconcileChannel({ channel, connection, environment }),
        );
      } catch (error) {
        if (channel.listeners.get(subscriberId) === registration) {
          channel.listeners.delete(subscriberId);
        }
        await this.disposeConnectionIfUnused(environment);
        throw error;
      }
    });

    let isClosed = false;
    return {
      ensure: async () => {
        const currentConnection = this.connections.get(environment);
        const currentChannel = currentConnection?.channels.get(channelKey);
        if (
          isClosed ||
          !currentConnection ||
          currentChannel?.listeners.get(subscriberId) !== registration
        ) {
          return;
        }

        try {
          await currentConnection.transport.ready();
        } catch {
          const latestConnection = this.connections.get(environment);
          const latestChannel = latestConnection?.channels.get(channelKey);
          if (
            !isClosed &&
            latestConnection === currentConnection &&
            latestChannel?.listeners.get(subscriberId) === registration
          ) {
            await this.restartConnection(environment);
          }
        }
      },
      unsubscribe: async () => {
        if (isClosed) {
          return;
        }
        isClosed = true;
        await this.enqueueEnvironmentMutation(environment, async () => {
          const currentConnection = this.connections.get(environment);
          const currentChannel = currentConnection?.channels.get(channelKey);
          if (!currentConnection || !currentChannel) {
            return;
          }

          if (currentChannel.listeners.get(subscriberId) !== registration) {
            return;
          }
          currentChannel.listeners.delete(subscriberId);
          try {
            await this.enqueueChannelMutation(currentChannel, async () => {
              try {
                await this.reconcileChannel({
                  channel: currentChannel,
                  connection: currentConnection,
                  environment,
                });
              } finally {
                if (
                  currentChannel.listeners.size === 0 &&
                  !currentChannel.subscription
                ) {
                  currentConnection.channels.delete(channelKey);
                }
              }
            });
          } finally {
            await this.disposeConnectionIfUnused(environment);
          }
        });
      },
    };
  }

  async restartConnection(
    environment: ITradingViewNativeHyperliquidEnvironment,
  ) {
    const pendingRestart = this.restartPromises.get(environment);
    if (pendingRestart) {
      return pendingRestart;
    }

    const restartPromise = this.enqueueEnvironmentMutation(
      environment,
      async () => {
        const previousConnection = this.connections.get(environment);
        if (!previousConnection || previousConnection.channels.size === 0) {
          return;
        }

        previousConnection.isActive = false;
        this.connections.delete(environment);
        try {
          previousConnection.transport.close();
        } catch (error) {
          defaultLogger.networkDoctor.log.error({
            info: `Failed to restart shared Hyperliquid candle WebSocket: ${getErrorMessage(
              error,
            )}`,
          });
        }

        const nextConnection = this.createConnection(environment);
        nextConnection.channels = previousConnection.channels;
        this.connections.set(environment, nextConnection);
        const reconcileTasks: Promise<void>[] = [];
        nextConnection.channels.forEach((channel) => {
          channel.subscription = undefined;
          reconcileTasks.push(
            this.enqueueChannelMutation(channel, () =>
              this.reconcileChannel({
                channel,
                connection: nextConnection,
                environment,
              }),
            ),
          );
        });
        await Promise.all(reconcileTasks);
      },
    ).finally(() => {
      if (this.restartPromises.get(environment) === restartPromise) {
        this.restartPromises.delete(environment);
      }
    });
    this.restartPromises.set(environment, restartPromise);
    return restartPromise;
  }
}

// Split runtimes intentionally get one gateway instance per foreground JS heap.
export const tradingViewNativeHyperliquidGateway =
  new TradingViewNativeHyperliquidGateway();
