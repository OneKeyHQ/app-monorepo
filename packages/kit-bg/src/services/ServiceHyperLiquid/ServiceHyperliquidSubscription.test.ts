import { SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';

import { PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS } from '@onekeyhq/shared/src/consts/perpCache';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS,
  HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS,
  PERPS_RECENT_TRADES_LIMIT,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IBook,
  IRecentTrade,
  IWsAllDexsAssetCtxs,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import { ESubscriptionType } from '@onekeyhq/shared/types/hyperliquid/types';

import {
  perpsActiveAccountAtom,
  perpsActiveAccountStatusInfoAtom,
  perpsActiveAssetAtom,
  perpsNetworkStatusAtom,
} from '../../states/jotai/atoms/perps';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import ServiceHyperliquidSubscription from './ServiceHyperliquidSubscription';
import { calculateRequiredSubscriptionsMap } from './utils/SubscriptionConfig';

import type { ISubscriptionSpec } from './utils/SubscriptionConfig';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';

jest.mock('@nktkas/hyperliquid', () => ({
  SubscriptionClient: jest.fn(),
  WebSocketTransport: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/background/backgroundDecorators')
  >('@onekeyhq/shared/src/background/backgroundDecorators');
  return {
    ...actual,
    backgroundClass:
      () =>
      <T extends new (...args: never[]) => unknown>(ClassType: T) =>
        ClassType,
    backgroundMethod:
      () =>
      (_target: object, _propertyKey: string, descriptor: PropertyDescriptor) =>
        descriptor,
  };
});

function createService() {
  return new ServiceHyperliquidSubscription({
    backgroundApi: {} as IBackgroundApi,
  });
}

describe('ServiceHyperliquidSubscription public depth books', () => {
  it('shares equal targets, isolates different ticks, and ignores released callbacks', async () => {
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
    const depthSockets = [jest.fn(), jest.fn()];
    const subscribe = jest
      .fn<
        Promise<unknown>,
        [
          string,
          { type: string; c: string; s: number; m?: number },
          (event: { detail: { s: IBook } }) => void,
        ]
      >()
      .mockResolvedValue(undefined);
    const socket = new EventTarget();
    let next = 0;
    jest.mocked(WebSocketTransport).mockImplementation(() => {
      const close = depthSockets[next];
      next += 1;
      return { socket, subscribe, close } as unknown as WebSocketTransport;
    });
    const target = { coin: 'BTC', nSigFigs: 4, mantissa: null } as const;
    const finer = { coin: 'BTC', nSigFigs: 5, mantissa: 5 } as const;
    try {
      await service.subscribePublicDepthBook(target);
      await service.subscribePublicDepthBook(target);
      await service.subscribePublicDepthBook(finer);
      expect(
        subscribe.mock.calls.map(([channel, params]) => [channel, params]),
      ).toEqual([
        ['l2', { type: 'l2', c: 'BTC', s: 4 }],
        ['l2', { type: 'l2', c: 'BTC', s: 5, m: 5 }],
      ]);
      await service.unsubscribePublicDepthBook(target);
      expect(depthSockets[0]).not.toHaveBeenCalled();

      const book: IBook = { coin: 'BTC', levels: [[], []], time: 1000 };
      subscribe.mock.calls[0]?.[2]({ detail: { s: book } });
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.HyperliquidPublicDepthBook,
        expect.objectContaining({
          status: 'ready',
          book: { ...book, ...target },
        }),
      );
      await service.unsubscribePublicDepthBook(target);
      expect(depthSockets[0]).toHaveBeenCalledTimes(1);
      emit.mockClear();
      subscribe.mock.calls[0]?.[2]({ detail: { s: book } });
      expect(emit).not.toHaveBeenCalled();
      expect(depthSockets[1]).not.toHaveBeenCalled();
    } finally {
      await service.unsubscribePublicDepthBook(target);
      await service.unsubscribePublicDepthBook(finer);
      jest.mocked(WebSocketTransport).mockReset();
      emit.mockRestore();
    }
  });
  it('refreshes a silent retained depth feed after its latest frame expires', async () => {
    jest.useFakeTimers();
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
    const close = jest.fn();
    const subscribe = jest
      .fn<
        Promise<unknown>,
        [string, unknown, (event: { detail: { s: IBook } }) => void]
      >()
      .mockResolvedValue(undefined);
    jest.mocked(WebSocketTransport).mockImplementation(
      () =>
        ({
          socket: new EventTarget(),
          subscribe,
          close,
        }) as unknown as WebSocketTransport,
    );
    const target = { coin: 'BTC', nSigFigs: null, mantissa: null } as const;
    const publish = (index: number) => {
      subscribe.mock.calls[index]?.[2]({
        detail: { s: { coin: 'BTC', levels: [[], []], time: Date.now() } },
      });
    };
    const maxAge = PERPS_L2_BOOK_INTERACTIVE_MAX_AGE_MS;
    try {
      await service.subscribePublicDepthBook(target);
      await service.subscribePublicDepthBook(target);
      publish(0);
      await jest.advanceTimersByTimeAsync(maxAge - 1);
      publish(0);
      await service.unsubscribePublicDepthBook(target);
      await jest.advanceTimersByTimeAsync(maxAge);
      expect(close).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(emit).toHaveBeenLastCalledWith(
        EAppEventBusNames.HyperliquidPublicDepthBook,
        {
          coin: 'BTC',
          options: { nSigFigs: null, mantissa: null },
          status: 'error',
        },
      );
      await jest.advanceTimersByTimeAsync(1000);
      expect(subscribe).toHaveBeenCalledTimes(2);
      emit.mockClear();
      publish(0);
      expect(emit).not.toHaveBeenCalled();
      publish(1);
      expect(emit).toHaveBeenLastCalledWith(
        EAppEventBusNames.HyperliquidPublicDepthBook,
        expect.objectContaining({ coin: 'BTC', status: 'ready' }),
      );
      await service.unsubscribePublicDepthBook(target);
      await jest.advanceTimersByTimeAsync(maxAge + 5000);
      expect(close).toHaveBeenCalledTimes(2);
      expect(subscribe).toHaveBeenCalledTimes(2);
    } finally {
      await service.unsubscribePublicDepthBook(target);
      await service.unsubscribePublicDepthBook(target);
      jest.mocked(WebSocketTransport).mockReset();
      emit.mockRestore();
      jest.useRealTimers();
    }
  });

  it('falls back after two Fast snapshots are followed by invalid deltas', async () => {
    jest.useFakeTimers();
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
    const subscribe = jest
      .fn<
        Promise<unknown>,
        [
          string,
          unknown,
          (event: { detail: { s: IBook } | { c: string } }) => void,
        ]
      >()
      .mockResolvedValue(undefined);
    const l2Book = jest.fn().mockResolvedValue(undefined);
    jest.mocked(WebSocketTransport).mockImplementation(
      () =>
        ({
          socket: new EventTarget(),
          subscribe,
          close: jest.fn(),
        }) as unknown as WebSocketTransport,
    );
    jest
      .mocked(SubscriptionClient)
      .mockImplementation(() => ({ l2Book }) as unknown as SubscriptionClient);
    const target = { coin: 'BTC', nSigFigs: 4, mantissa: null } as const;
    try {
      await service.subscribePublicDepthBook(target);
      const snapshot: IBook = { coin: 'BTC', levels: [[], []], time: 1000 };
      const corruptSnapshot = (index: number) => {
        const receive = subscribe.mock.calls[index]?.[2];
        receive?.({ detail: { s: snapshot } });
        receive?.({ detail: { c: '!' } });
      };
      corruptSnapshot(0);
      await jest.advanceTimersByTimeAsync(1000);
      corruptSnapshot(1);
      await jest.advanceTimersByTimeAsync(1000);
      expect(subscribe).toHaveBeenCalledTimes(2);
      expect(l2Book).toHaveBeenCalledTimes(1);
      expect(l2Book).toHaveBeenCalledWith(
        target,
        expect.any(Function),
        expect.any(Object),
      );
      await jest.advanceTimersByTimeAsync(32_000);
      expect(l2Book).toHaveBeenCalledTimes(2);
    } finally {
      await service.unsubscribePublicDepthBook(target);
      jest.mocked(SubscriptionClient).mockReset();
      jest.mocked(WebSocketTransport).mockReset();
      emit.mockRestore();
      jest.useRealTimers();
    }
  });
});

describe('ServiceHyperliquidSubscription shared refresh', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('coalesces concurrent recovery and allows a retry after failure', async () => {
    const updateConfig = jest.fn();
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          updatePerpsConfigByServerSilently: updateConfig,
        },
      } as unknown as IBackgroundApi,
    });
    const client = { transport: { socket: { readyState: WebSocket.OPEN } } };
    const internals = service as unknown as {
      getWebSocketClient: () => Promise<typeof client>;
      _hasHealthyOpenSocketDataFlow: () => boolean;
    };
    const getClient = jest
      .spyOn(internals, 'getWebSocketClient')
      .mockRejectedValueOnce(new Error('connection failed'))
      .mockResolvedValue(client);
    jest
      .spyOn(internals, '_hasHealthyOpenSocketDataFlow')
      .mockReturnValue(true);
    jest
      .spyOn(service, 'buildRequiredSubscriptionsMap')
      .mockResolvedValue(undefined);

    const failed = await Promise.allSettled([
      service.refreshAllPerpsData(),
      service.refreshAllPerpsData(),
    ]);
    expect(failed.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(getClient).toHaveBeenCalledTimes(1);

    const recovery = Promise.all([
      service.refreshAllPerpsData(),
      service.refreshAllPerpsData(),
    ]);
    await jest.advanceTimersByTimeAsync(3000);
    expect(await recovery).toEqual([false, false]);
    expect(getClient).toHaveBeenCalledTimes(2);
    expect(updateConfig).toHaveBeenCalledTimes(1);
  });
});

describe('ServiceHyperliquidSubscription Fast L2 lifecycle', () => {
  beforeAll(() => {
    globalJotaiStorageReadyHandler.resolveReady(true);
  });
  it('drops only the route book on collapse and restores it on reopen', async () => {
    const service = createService();
    const client = { transport: { socket: { readyState: WebSocket.OPEN } } };
    const internals = service as unknown as {
      getWebSocketClient: () => Promise<unknown>;
    };
    jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue(client);
    const asset = jest.spyOn(perpsActiveAssetAtom, 'get').mockResolvedValue({
      coin: 'BTC',
      assetId: 0,
      universe: undefined,
      margin: undefined,
    });
    const subscriptions = async (orderBookEnabled: boolean) => {
      await service.setRouteSubscriptionState({
        enableLedgerUpdates: false,
        spotEnabled: false,
        spotAssetCtxsEnabled: false,
        orderBookEnabled,
      });
      const plan = await service.buildRequiredSubscriptionsMap();
      return Object.values(plan?.requiredSubSpecsMap ?? {}).map(
        (spec) => spec.type,
      );
    };
    const extension = platformEnv.isExtension;
    try {
      const original = await subscriptions(true);
      const book = original.filter(
        (type) =>
          type === ESubscriptionType.L2 || type === ESubscriptionType.L2_BOOK,
      );
      expect(book).toHaveLength(1);
      expect(original).toContain(ESubscriptionType.BBO);
      expect(await subscriptions(false)).toEqual(
        original.filter((type) => type !== book[0]),
      );
      expect(await subscriptions(true)).toEqual(original);

      platformEnv.isExtension = true;
      expect(await subscriptions(false)).toEqual(original);
    } finally {
      platformEnv.isExtension = extension;
      asset.mockRestore();
    }
  });

  it('invalidates delayed recovery when the socket closes', () => {
    const service = createService();
    const internals = service as unknown as {
      _fastL2RecoveryGeneration: number;
    };
    internals._fastL2RecoveryGeneration = 4;

    service.socketCloseHandler({
      target: { readyState: 3 },
    } as unknown as WebSocketEventMap['close']);

    expect(internals._fastL2RecoveryGeneration).toBe(5);
  });

  it('invalidates delayed recovery when the client closes explicitly', async () => {
    const service = createService();
    const internals = service as unknown as {
      _closeClient: () => Promise<void>;
      _fastL2RecoveryGeneration: number;
    };
    internals._fastL2RecoveryGeneration = 4;

    await internals._closeClient();

    expect(internals._fastL2RecoveryGeneration).toBe(5);
  });
});

describe('ServiceHyperliquidSubscription BBO lifecycle', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([1, 0])('dedupes BBO recovery: socket=%s', async (readyState) => {
    const service = createService();
    const client = { transport: { socket: { readyState, retryCount: 0 } } };
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
    const spec: ISubscriptionSpec<ESubscriptionType.BBO> = {
      key: 'bbo:ETH',
      type: ESubscriptionType.BBO,
      params: { coin: 'ETH' },
      priority: 2,
    };
    service.allSubSpecsMap = {
      [spec.key]: spec,
      allMids: {
        key: 'allMids',
        type: ESubscriptionType.ALL_MIDS,
        params: {},
        priority: 2,
      },
    };
    const internals = service as unknown as {
      _client: typeof client;
      getWebSocketClient: () => Promise<typeof client>;
      _updateSubscriptionsCore: () => Promise<void>;
      _markNetworkStatusSocketOpen: () => Promise<void>;
      _startPingLoop: () => void;
      _resumeRecoveryPromise: Promise<void> | null;
      _subscriptionUpdateRecoveryPromise: Promise<void> | null;
      _destroySubscription: (
        s: ISubscriptionSpec<ESubscriptionType>,
      ) => Promise<boolean>;
      _watchSubscriptionAtoms: () => void;
    };
    internals._client = client;
    jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue(client);
    jest
      .spyOn(internals, '_markNetworkStatusSocketOpen')
      .mockResolvedValue(undefined);
    jest.spyOn(internals, '_startPingLoop').mockImplementation(() => {});
    jest
      .spyOn(internals, '_watchSubscriptionAtoms')
      .mockImplementation(() => {});
    const destroy = jest
      .spyOn(internals, '_destroySubscription')
      .mockResolvedValue(true);
    jest
      .spyOn(service, 'buildRequiredSubscriptionsMap')
      .mockResolvedValue(undefined);
    const reconcile = jest
      .spyOn(internals, '_updateSubscriptionsCore')
      .mockImplementation(async () => {
        expect(destroy).toHaveBeenCalledWith(spec);
      });
    await service.disableSubscriptionsHandler();
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.HyperliquidDataUpdate,
      expect.objectContaining({ subType: ESubscriptionType.BBO, data: null }),
    );
    const disabledCount = await service.getSubscriptionsHandlerDisabledCount();
    setTimeout(() => {
      client.transport.socket.readyState = WebSocket.OPEN;
    }, 10);
    let results: boolean[] | undefined;
    const recovery = Promise.all([
      service.recoverSubscriptionsAfterLivenessProof({ disabledCount }),
      service.recoverSubscriptionsAfterLivenessProof({ disabledCount }),
    ]).then((value) => {
      results = value;
    });
    await jest.advanceTimersByTimeAsync(500);
    expect(results).toEqual([true, true]);
    await recovery;
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(internals._resumeRecoveryPromise).toBeNull();
    expect(internals._subscriptionUpdateRecoveryPromise).toBeNull();
  });
});

it('renews foreground position, balance and order snapshots while public quotes stay subscribed', async () => {
  jest.useFakeTimers();
  const native = platformEnv.isNative;
  platformEnv.isNative = true;
  const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
  const service = new ServiceHyperliquidSubscription({
    backgroundApi: {
      serviceHyperliquid: {
        updateActiveAccountSummaryFromClearinghouseState: jest.fn(),
        updateSpotBalances: jest.fn(),
        updatePerpsConfigByServerSilently: jest.fn(),
        extractSpotPricesFromAllMids: jest.fn(),
        recalculateSpotTotalUsd: jest.fn(),
      },
    } as unknown as IBackgroundApi,
  });
  const client = {
    transport: { socket: { readyState: WebSocket.OPEN } },
    subscribe: jest.fn(
      async (_type: ESubscriptionType, _params: unknown) => {},
    ),
    unsubscribe: jest.fn(
      async (_type: ESubscriptionType, _params: unknown) => {},
    ),
  };
  const internals = service as unknown as {
    _client: typeof client;
    _currentState: NonNullable<
      Awaited<ReturnType<typeof service.buildRequiredSubscriptionsMap>>
    >['params'];
    _executeSubscriptionChanges: () => Promise<void>;
    _forceReconnectTransport: () => Promise<void>;
    _handleSubscriptionData: (
      type: ESubscriptionType,
      event: CustomEvent,
    ) => Promise<void>;
    _startPostOpenDataCheck: () => void;
    _startPingLoop: () => void;
    getWebSocketClient: () => Promise<unknown>;
  };
  const user = '0xaaaa';
  const account = ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE;
  const market = ESubscriptionType.ALL_MIDS;
  const orders = ESubscriptionType.OPEN_ORDERS;
  const spot = ESubscriptionType.SPOT_STATE;
  const specs = {
    mainOrders: {
      key: 'mainOrders',
      type: orders,
      params: { user, dex: '' },
      priority: 2,
    },
    dexOrders: {
      key: 'dexOrders',
      type: orders,
      params: { user, dex: 'xyz' },
      priority: 2,
    },
    [spot]: { key: spot, type: spot, params: { user }, priority: 2 },
    [account]: { key: account, type: account, params: { user }, priority: 2 },
    [market]: { key: market, type: market, params: {}, priority: 1 },
  } as const;
  const publish = (type: ESubscriptionType, detail: unknown) =>
    internals._handleSubscriptionData(type, { detail } as CustomEvent);
  const publishAccount = (address = user) =>
    publish(account, {
      user: address,
      clearinghouseStates: [['', { assetPositions: [] }]],
    });
  const publishQuotes = () => publish(market, { mids: { BTC: '100' } });
  const lastFrame = (): unknown =>
    emit.mock.calls
      .filter(([name]) => name === EAppEventBusNames.HyperliquidDataUpdate)
      .at(-1)?.[1];
  internals._client = client;
  jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue(client);
  jest.spyOn(internals, '_startPostOpenDataCheck').mockImplementation(() => {});
  jest.spyOn(internals, '_startPingLoop').mockImplementation(() => {});
  jest.spyOn(perpsNetworkStatusAtom, 'set').mockResolvedValue(undefined);
  const required = jest.spyOn(service, 'buildRequiredSubscriptionsMap');
  required.mockResolvedValue({
    params: { ...internals._currentState, currentUser: user },
    requiredSubSpecsMap: specs,
  });
  try {
    service.pendingSubSpecsMap = specs;
    await internals._executeSubscriptionChanges();
    await publishAccount();
    expect(lastFrame()).not.toHaveProperty('positionSession');
    await publishQuotes();
    let acknowledge = () => {};
    client.unsubscribe.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          acknowledge = resolve;
        }),
    );
    const firstSession = { runtimeId: 'main-1', revision: 42 };
    const first = service.requestPositionSnapshot(firstSession);
    await jest.advanceTimersByTimeAsync(0);
    expect(client.unsubscribe.mock.calls).toEqual([[account, { user }]]);
    await publishAccount();
    expect(lastFrame()).not.toHaveProperty('positionSession');
    acknowledge();
    await first;
    await publishAccount('0xbbbb');
    expect(lastFrame()).not.toHaveProperty('positionSession');
    await publishAccount();
    const dropped = lastFrame() as { positionConfirmation: string };
    expect(dropped.positionConfirmation).toEqual(expect.any(String));
    // The foreground's route listener hasn't mounted yet.
    await publishQuotes();
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS + 1000,
    );
    expect(client.unsubscribe.mock.calls).toEqual([
      [account, { user }],
      [account, { user }],
    ]);
    await publish(account, { user, clearinghouseStates: [] });
    expect(lastFrame()).toMatchObject({
      subType: account,
      positionSession: firstSession,
    });
    const accepted = lastFrame() as { positionConfirmation: string };
    expect(accepted.positionConfirmation).not.toBe(
      dropped.positionConfirmation,
    );
    await service.acknowledgePositionSnapshot(dropped.positionConfirmation);
    await publishAccount();
    expect(lastFrame()).toMatchObject({
      positionConfirmation: accepted.positionConfirmation,
    });
    await service.acknowledgePositionSnapshot(accepted.positionConfirmation);
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS + 1000,
    );
    expect(client.unsubscribe).toHaveBeenCalledTimes(2);
    expect(
      client.subscribe.mock.calls.filter(([type]) => type === market),
    ).toHaveLength(1);
    const restarted = { runtimeId: 'main-2', revision: 1 };
    await service.requestPositionSnapshot(restarted);
    await service.requestPositionSnapshot({ ...firstSession, revision: 43 });
    await publishAccount();
    expect(lastFrame()).toMatchObject({ positionSession: restarted });
    expect(client.unsubscribe).toHaveBeenCalledTimes(3);
    await service.acknowledgePositionSnapshot(
      (lastFrame() as { positionConfirmation: string }).positionConfirmation,
    );

    // A slow spot ACK must not hold up the first new position snapshot.
    await publishQuotes();
    await service.disableSubscriptionsHandler();
    const foreground = { ...restarted, revision: 2 };
    await service.requestPositionSnapshot(foreground);
    client.unsubscribe.mockClear();
    client.subscribe.mockClear();
    let spotAck = Promise.withResolvers<void>();
    client.unsubscribe.mockImplementation(async (type) => {
      if (type === spot) await spotAck.promise;
    });
    const resuming = [
      service.resumeSubscriptions(),
      service.resumeSubscriptions(),
    ];
    await jest.advanceTimersByTimeAsync(0);
    expect(client.unsubscribe).toHaveBeenCalledWith(spot, { user });
    expect(client.unsubscribe).toHaveBeenCalledWith(account, { user });
    expect(client.subscribe).toHaveBeenCalledWith(account, { user });
    expect(client.subscribe).not.toHaveBeenCalledWith(spot, { user });
    await publishAccount();
    expect(lastFrame()).toMatchObject({ positionSession: foreground });
    await service.acknowledgePositionSnapshot(
      (lastFrame() as { positionConfirmation: string }).positionConfirmation,
    );

    // A later foreground session can arrive while that first resume is in flight.
    await service.disableSubscriptionsHandler();
    const latest = { ...foreground, revision: 3 };
    await service.requestPositionSnapshot(latest);
    resuming.push(service.resumeSubscriptions());
    await jest.advanceTimersByTimeAsync(0);
    spotAck.resolve();
    await Promise.all(resuming);
    await publishAccount();
    expect(lastFrame()).toMatchObject({ positionSession: latest });
    expect(
      client.subscribe.mock.calls.filter(([type]) => type === account),
    ).toHaveLength(2);
    await service.acknowledgePositionSnapshot(
      (lastFrame() as { positionConfirmation: string }).positionConfirmation,
    );

    // Focus can start recovery before the native active event, with no second pause.
    spotAck = Promise.withResolvers<void>();
    await service.disableSubscriptionsHandler();
    const focus = service.resumeSubscriptions();
    await jest.advanceTimersByTimeAsync(0);
    await publishAccount();
    expect(lastFrame()).toMatchObject({ positionSession: latest });
    const active = { ...latest, revision: 4 };
    const joined = service.resumeSubscriptions({ positionSession: active });
    await service.requestPositionSnapshot(active);
    await jest.advanceTimersByTimeAsync(0);
    spotAck.resolve();
    await Promise.all([focus, joined]);
    await publishAccount();
    expect(lastFrame()).toMatchObject({ positionSession: active });
    await service.acknowledgePositionSnapshot(
      (lastFrame() as { positionConfirmation: string }).positionConfirmation,
    );

    client.unsubscribe.mockClear();
    client.subscribe.mockClear();
    await publishQuotes();
    await service.disableSubscriptionsHandler();
    emit.mockClear();
    const closedOrders = { user, dex: 'xyz', orders: [] };
    const balance = {
      user,
      spotState: { balances: [{ coin: 'USDC', total: '0' }] },
    };
    await publish(orders, closedOrders);
    await publish(spot, balance);
    expect(emit).not.toHaveBeenCalled();
    let rejectSpot = true;
    let rejectDexOrders = true;
    client.subscribe.mockImplementation(async (type, params) => {
      if (
        (rejectSpot && type === spot) ||
        (rejectDexOrders &&
          type === orders &&
          (params as { dex: string }).dex === 'xyz')
      ) {
        throw new OneKeyLocalError('Subscription rejected');
      }
    });
    await service.resumeSubscriptions();
    const snapshots = [
      [orders, { user, dex: '' }],
      [orders, { user, dex: 'xyz' }],
      [spot, { user }],
    ];
    expect(client.unsubscribe.mock.calls).toEqual(
      expect.arrayContaining(snapshots),
    );
    expect(client.subscribe.mock.calls).toEqual(
      expect.arrayContaining(snapshots),
    );
    expect(client.unsubscribe).not.toHaveBeenCalledWith(market, {});
    const activeKeys = async () =>
      (await service.getSubscriptionStatus()).activeSubscriptions.map(
        (sub) => sub.key,
      );
    expect(new Set(await activeKeys())).toEqual(
      new Set([market, account, 'mainOrders']),
    );

    // Public quotes stay live while the two private subscriptions recover independently.
    setInterval(() => {
      void publishQuotes();
    }, 500);
    client.subscribe.mockClear();
    client.unsubscribe.mockClear();
    rejectSpot = false;
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS + 1000,
    );
    expect(client.subscribe.mock.calls).toHaveLength(2);
    expect(client.subscribe.mock.calls).toEqual(
      expect.arrayContaining([
        [spot, { user }],
        [orders, { user, dex: 'xyz' }],
      ]),
    );
    expect(await activeKeys()).toContain(spot);
    expect(await activeKeys()).not.toContain('dexOrders');

    client.subscribe.mockClear();
    rejectDexOrders = false;
    const refresh = service.refreshAllPerpsData();
    await jest.advanceTimersByTimeAsync(3000);
    await refresh;
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS + 1000,
    );
    expect(client.subscribe.mock.calls).toEqual([
      [orders, { user, dex: 'xyz' }],
    ]);
    expect(client.unsubscribe).not.toHaveBeenCalled();
    expect(await activeKeys()).toContain('dexOrders');
    await publish(orders, closedOrders);
    expect(lastFrame()).toMatchObject({ subType: orders, data: closedOrders });
    await publish(spot, balance);
    expect(lastFrame()).toMatchObject({ subType: spot, data: balance });

    const reconnect = jest
      .spyOn(internals, '_forceReconnectTransport')
      .mockResolvedValue(undefined);
    client.unsubscribe.mockImplementation(async (type) => {
      if (type === orders) throw new OneKeyLocalError('Missing order ACK');
    });
    await service.disableSubscriptionsHandler();
    await service.resumeSubscriptions();
    expect(reconnect).toHaveBeenCalledTimes(1);

    // A switch while paused removes both old order keys instead of renewing them.
    reconnect.mockClear();
    client.unsubscribe.mockClear();
    await service.disableSubscriptionsHandler();
    const nextUser = '0xbbbb';
    required.mockResolvedValue({
      params: { ...internals._currentState, currentUser: nextUser },
      requiredSubSpecsMap: {
        [market]: specs[market],
        nextOrders: {
          ...specs.mainOrders,
          key: 'nextOrders',
          params: { user: nextUser, dex: '' },
        },
      },
    });
    await Promise.all([
      service.resumeSubscriptions(),
      service.resumeSubscriptions(),
    ]);
    expect(client.unsubscribe).toHaveBeenCalledWith(orders, {
      user,
      dex: 'xyz',
    });
    expect(reconnect).toHaveBeenCalledTimes(1);
  } finally {
    platformEnv.isNative = native;
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  }
});

it.each(['early ACK', 'pending ACK', 'failed ACK', 'paused again'])(
  'retires only the position stream on native background (%s)',
  async (scenario) => {
    jest.useFakeTimers();
    globalJotaiStorageReadyHandler.resolveReady(true);
    const native = platformEnv.isNative;
    platformEnv.isNative = true;
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquidCache: { flushPendingL2BookSnapshotCache: jest.fn() },
      } as unknown as IBackgroundApi,
    });
    const client = {
      transport: { socket: { readyState: WebSocket.OPEN } },
      dispose: jest.fn().mockResolvedValue(undefined),
      subscribe: jest.fn().mockResolvedValue(undefined),
      unsubscribe: jest.fn().mockResolvedValue(undefined),
    };
    const internals = service as unknown as {
      _client: typeof client;
      _lastMessageAt: number;
      _positionStream?: { session: unknown };
      _resumeRecoveryPromise: Promise<void> | null;
      _reconnectTransportPromise: Promise<void> | null;
    };
    internals._client = client;
    internals._lastMessageAt = Date.now();
    const user = '0xaaaa';
    const type = ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE;
    const params = { user } as const;
    const session = { runtimeId: 'main', revision: 1 };
    jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
    jest.spyOn(service, 'buildRequiredSubscriptionsMap').mockResolvedValue({
      params: { currentUser: user, currentSymbol: 'BTC', isConnected: true },
      requiredSubSpecsMap: {
        positions: { key: 'positions', type, params, priority: 2 },
        mids: {
          key: 'mids',
          type: ESubscriptionType.ALL_MIDS,
          params: {},
          priority: 1,
        },
      },
    });
    try {
      await service.requestPositionSnapshot(session);
      await service.updateSubscriptions();
      client.subscribe.mockClear();
      await service.disableSubscriptionsHandler();
      expect(client.unsubscribe).not.toHaveBeenCalled();
      await service.enableSubscriptionsHandler();

      const ack = Promise.withResolvers<void>();
      client.unsubscribe.mockReturnValueOnce(ack.promise);
      // The native call must return while the unsubscribe is still pending.
      await service.disableSubscriptionsHandler({ nativeBackground: true });
      await jest.advanceTimersByTimeAsync(0);
      expect(client.unsubscribe.mock.calls).toEqual([[type, params]]);
      if (scenario === 'early ACK') {
        ack.resolve();
        await jest.advanceTimersByTimeAsync(0);
        expect(internals._positionStream).toBeUndefined();
      }
      const next = { ...session, revision: 2 };
      if (scenario !== 'early ACK') await service.requestPositionSnapshot(next);
      const resume = service.resumeSubscriptions({ positionSession: next });
      await jest.advanceTimersByTimeAsync(0);
      if (scenario !== 'early ACK') {
        expect(client.subscribe).not.toHaveBeenCalled();
        if (scenario === 'paused again') {
          await service.disableSubscriptionsHandler({ nativeBackground: true });
        }
        if (scenario === 'failed ACK') {
          jest.mocked(WebSocketTransport).mockImplementationOnce(
            () =>
              ({
                socket: new EventTarget(),
                _hlEvents: new EventTarget(),
              }) as unknown as WebSocketTransport,
          );
          ack.reject(new OneKeyLocalError('Missing ACK'));
        } else {
          ack.resolve();
        }
      }
      await resume;
      expect(client.unsubscribe).toHaveBeenCalledTimes(1);
      if (scenario === 'failed ACK') {
        expect(client.dispose).toHaveBeenCalledTimes(1);
        expect(client.subscribe).not.toHaveBeenCalled();
        expect(internals._resumeRecoveryPromise).toBeNull();
        expect(internals._reconnectTransportPromise).toBeNull();
        return;
      }
      if (scenario === 'paused again') {
        expect(client.subscribe).not.toHaveBeenCalled();
        await service.resumeSubscriptions();
      }
      expect(client.dispose).not.toHaveBeenCalled();
      expect(client.subscribe.mock.calls).toEqual([[type, params]]);
      expect(internals._positionStream?.session).toEqual(next);
      if (scenario === 'early ACK') {
        await service.requestPositionSnapshot(next);
        expect(client.subscribe).toHaveBeenCalledTimes(1);
      }
    } finally {
      platformEnv.isNative = native;
      jest.clearAllTimers();
      jest.useRealTimers();
      jest.restoreAllMocks();
    }
  },
);

describe('ServiceHyperliquidSubscription ping measurement', () => {
  it('cancels the old measurement and measures immediately on the same reconnected client', async () => {
    const service = createService();
    const internals = service as unknown as {
      _client: { ping: (signal: AbortSignal) => Promise<void> };
      _measurePing: () => Promise<void>;
      _stopPingLoop: () => void;
    };
    const complete: (() => void)[] = [];
    const signals: AbortSignal[] = [];
    const ping = jest.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<void>((resolve) => complete.push(resolve));
    });
    const publish = jest
      .spyOn(perpsNetworkStatusAtom, 'set')
      .mockResolvedValue(undefined);
    try {
      internals._client = { ping };
      const oldMeasurement = internals._measurePing();
      await internals._measurePing();
      expect(ping).toHaveBeenCalledTimes(1);
      internals._stopPingLoop();
      expect(signals[0].aborted).toBe(true);
      const newMeasurement = internals._measurePing();
      expect(ping).toHaveBeenCalledTimes(2);
      complete[0]();
      await oldMeasurement;
      expect(publish).not.toHaveBeenCalled();
      await internals._measurePing();
      expect(ping).toHaveBeenCalledTimes(2);
      complete[1]();
      await newMeasurement;
      expect(publish).toHaveBeenCalledTimes(1);
    } finally {
      publish.mockRestore();
    }
  });
});

describe('ServiceHyperliquidSubscription resume stream liveness', () => {
  type IResumeInternals = {
    _client: unknown;
    _lastMessageAt: number | null;
    _lastFrameAt: number | null;
    _socketOpenedAt: number | null;
    _forceReconnectTransport: () => Promise<void>;
    _reconcileOpenSocketSubscriptionsOnResume: (p?: unknown) => Promise<void>;
    _watchSubscriptionAtoms: () => void;
    getWebSocketClient: () => Promise<unknown>;
  };

  const setupOpenSocketService = () => {
    const service = createService();
    const internals = service as unknown as IResumeInternals;
    jest
      .spyOn(internals, 'getWebSocketClient')
      .mockResolvedValue({ transport: { socket: { readyState: 1 } } });
    const force = jest
      .spyOn(internals, '_forceReconnectTransport')
      .mockResolvedValue(undefined);
    const reconcile = jest
      .spyOn(internals, '_reconcileOpenSocketSubscriptionsOnResume')
      .mockResolvedValue(undefined);
    jest
      .spyOn(internals, '_watchSubscriptionAtoms')
      .mockImplementation(() => {});
    return { service, internals, force, reconcile };
  };

  beforeAll(() => {
    const g = globalThis as { WebSocket?: unknown };
    if (typeof g.WebSocket === 'undefined') {
      g.WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };
    }
  });

  it.each([0, 1, 3])(
    'resumes a CONNECTING socket with retryCount=%s',
    async (retryCount) => {
      const { service, internals, force, reconcile } = setupOpenSocketService();
      jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue({
        transport: { socket: { readyState: WebSocket.CONNECTING, retryCount } },
      });

      await service.resumeSubscriptions();

      expect(force).toHaveBeenCalledTimes(retryCount > 0 ? 1 : 0);
      expect(reconcile).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'recovers only the current retrying socket: replaced=%s',
    async (replaced) => {
      const { service, force, reconcile } = setupOpenSocketService();
      const internals = service as unknown as {
        _client: unknown;
        _recoverNotOpenSocketBeforeSubscriptionUpdate: (params: {
          client: unknown;
          reason: string;
        }) => Promise<void>;
        _waitForOpenSocket: () => Promise<boolean>;
      };
      const client = {
        transport: {
          socket: { readyState: WebSocket.CONNECTING, retryCount: 1 },
        },
      };
      const currentClient = replaced
        ? {
            transport: {
              socket: { readyState: WebSocket.OPEN, retryCount: 0 },
            },
          }
        : client;
      internals._client = currentClient;
      const wait = jest.spyOn(internals, '_waitForOpenSocket');

      await internals._recoverNotOpenSocketBeforeSubscriptionUpdate({
        client,
        reason: 'test',
      });

      expect(force).toHaveBeenCalledTimes(replaced ? 0 : 1);
      expect(wait).not.toHaveBeenCalled();
      expect(reconcile).not.toHaveBeenCalled();
      expect(internals._client).toBe(currentClient);
    },
  );

  it('joins a pending reconnect when connect and update see a closing socket', async () => {
    const { service, internals, force } = setupOpenSocketService();
    const client = { transport: { socket: { readyState: WebSocket.CLOSING } } };
    internals._client = client;
    jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue(client);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    force.mockImplementationOnce(async () => {
      started.resolve();
      await release.promise;
    });

    const resume = service.resumeSubscriptions();
    await started.promise;
    const current = [resume, service.connect(), service.updateSubscriptions()];
    release.resolve();
    await Promise.all(current);
    expect(force).toHaveBeenCalledTimes(1);

    await service.connect();
    expect(force).toHaveBeenCalledTimes(2);
  });

  it('forces a reconnect when the open socket stream went stale', async () => {
    const { service, internals, force, reconcile } = setupOpenSocketService();
    internals._lastMessageAt = Date.now() - 60_000;
    internals._socketOpenedAt = Date.now() - 60_000;

    await service.resumeSubscriptions();

    expect(force).toHaveBeenCalledTimes(1);
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('reuses the open socket while the stream is fresh', async () => {
    const { service, internals, force, reconcile } = setupOpenSocketService();
    internals._lastFrameAt = Date.now() - 1000;

    await service.resumeSubscriptions();

    expect(force).not.toHaveBeenCalled();
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it('keeps the legacy reuse when no liveness evidence exists', async () => {
    const { service, internals, force, reconcile } = setupOpenSocketService();
    internals._lastMessageAt = null;
    internals._socketOpenedAt = null;

    await service.resumeSubscriptions();

    expect(force).not.toHaveBeenCalled();
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it('keeps trusting the socket when frames arrived while the handler was disabled', async () => {
    const { service, internals, force, reconcile } = setupOpenSocketService();
    internals._lastMessageAt = Date.now() - 60_000;
    internals._socketOpenedAt = Date.now() - 60_000;
    await service.disableSubscriptionsHandler();
    await (
      service as unknown as {
        _handleSubscriptionData: (
          t: ESubscriptionType,
          e: CustomEvent,
        ) => Promise<void>;
      }
    )._handleSubscriptionData(ESubscriptionType.ALL_MIDS, {
      detail: {},
    } as unknown as CustomEvent);

    await service.resumeSubscriptions();

    expect(force).not.toHaveBeenCalled();
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it('dedupes concurrent stale-stream reconnects into one transport rebuild', async () => {
    const { service, internals, force } = setupOpenSocketService();
    let release: (() => void) | undefined;
    force.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    internals._lastMessageAt = Date.now() - 60_000;
    internals._socketOpenedAt = Date.now() - 60_000;

    const first = service.resumeSubscriptions();
    const second = service.resumeSubscriptions();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    release?.();
    await Promise.all([first, second]);

    expect(force).toHaveBeenCalledTimes(1);
  });

  it('trusts a freshly opened socket that has not received messages yet', async () => {
    const { service, internals, force, reconcile } = setupOpenSocketService();
    internals._lastMessageAt = Date.now() - 60_000;
    internals._socketOpenedAt = Date.now() - 1000;

    await service.resumeSubscriptions();

    expect(force).not.toHaveBeenCalled();
    expect(reconcile).toHaveBeenCalledTimes(1);
  });
});

describe('ServiceHyperliquidSubscription native coin switches', () => {
  const native = platformEnv.isNative;
  const plan = (coin: string, orderBookTransport: 'l2' | 'l2Book' = 'l2') => {
    const params = {
      currentSymbol: coin,
      currentUser: null,
      isConnected: true,
      orderBookTransport,
      l2BookOptions: { coin, nSigFigs: null, mantissa: null },
    };
    return {
      params,
      requiredSubSpecsMap: calculateRequiredSubscriptionsMap(params),
    };
  };

  beforeEach(() => {
    platformEnv.isNative = true;
    jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
  });

  afterEach(() => {
    platformEnv.isNative = native;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  function setupBook() {
    jest.useFakeTimers();
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquidCache: { cacheAllDexsAssetCtxsSnapshot: jest.fn() },
      } as unknown as IBackgroundApi,
    });
    const client = {
      transport: { socket: { readyState: WebSocket.OPEN } },
      subscribe: jest.fn().mockResolvedValue(undefined),
      unsubscribe: jest.fn().mockResolvedValue(undefined),
    };
    const internals = service as unknown as {
      _client: typeof client;
      _lastMessageAt: number;
      _socketOpenedAt: number;
      _recoverFastL2: (reason: string) => Promise<void>;
      _cleanupAllSubscriptions: () => Promise<void>;
      _emitAllDexsAssetCtxs: (
        data: IWsAllDexsAssetCtxs,
        receivedAt: number,
      ) => void;
      _handleSubscriptionData: (
        type: ESubscriptionType,
        event: CustomEvent,
      ) => Promise<void>;
      _activeSubscriptions: Map<
        string,
        { type: ESubscriptionType; createdAt: number; lastActivity: number }
      >;
    };
    internals._client = client;
    const required = jest
      .spyOn(service, 'buildRequiredSubscriptionsMap')
      .mockResolvedValue(plan('BTC'));
    return { service, client, internals, required };
  }

  function setupLiveMarket() {
    const book = setupBook();
    // Other quotes keep the socket live when one feed goes quiet.
    setInterval(() => {
      book.internals._lastMessageAt = Date.now();
    }, 1000);
    const push = () =>
      book.internals._handleSubscriptionData(
        ESubscriptionType.ALL_DEXS_ASSET_CTXS,
        {
          detail: { ctxs: [] },
        } as CustomEvent,
      );
    return { ...book, push };
  }

  it('still detects a stalled order book while waiting for market updates', async () => {
    const { service, internals, required, push } = setupLiveMarket();
    required.mockResolvedValue(plan('BTC', 'l2Book'));
    const cleanup = jest
      .spyOn(internals, '_cleanupAllSubscriptions')
      .mockResolvedValue(undefined);
    await service.updateSubscriptions();
    await push();
    await jest.advanceTimersByTimeAsync(9000);
    for (const sub of internals._activeSubscriptions.values()) {
      if (sub.type === ESubscriptionType.L2_BOOK) sub.lastActivity = Date.now();
    }
    await jest.advanceTimersByTimeAsync(2000);
    expect(cleanup).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(11_000);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('waits for slow market pushes after a snapshot but retries a missing first frame', async () => {
    const { service, client, required, push } = setupLiveMarket();
    const params = { currentUser: null, currentSymbol: '', isConnected: true };
    required.mockResolvedValue({
      params,
      requiredSubSpecsMap: calculateRequiredSubscriptionsMap(params),
    });
    await service.updateSubscriptions();
    await jest.advanceTimersByTimeAsync(5000);
    await push();
    await jest.advanceTimersByTimeAsync(30_000);
    await push();
    await jest.advanceTimersByTimeAsync(39_999);
    expect(client.unsubscribe).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(client.unsubscribe.mock.calls).toEqual([
      [ESubscriptionType.ALL_DEXS_ASSET_CTXS, {}],
    ]);
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_REFRESH_DATA_FLOW_THRESHOLD_MS + 1000,
    );
    expect(client.unsubscribe).toHaveBeenCalledTimes(2);
  });

  it.each(['coin', 'precision'])(
    'keeps unrelated feeds when changing %s during a quiet global feed',
    async (change) => {
      const { service, client, internals, required } = setupBook();
      await service.updateSubscriptions();
      internals._socketOpenedAt = Date.now();
      internals._emitAllDexsAssetCtxs({ ctxs: [] }, Date.now());
      jest.setSystemTime(Date.now() + 12_000);
      internals._lastMessageAt = Date.now();
      const coin = change === 'coin' ? 'ETH' : 'BTC';
      const params = {
        ...plan(coin).params,
        l2BookOptions: { coin, nSigFigs: 4 as const, mantissa: null },
      };
      required.mockResolvedValue({
        params,
        requiredSubSpecsMap: calculateRequiredSubscriptionsMap(params),
      });
      const cleanup = jest.spyOn(internals, '_cleanupAllSubscriptions');
      const changeBook =
        change === 'coin'
          ? service.recoverSubscriptionsAfterLivenessProof({
              disabledCount: 0,
              switchingToCoin: coin,
            })
          : service.updateSubscriptions();
      await jest.advanceTimersByTimeAsync(0);
      expect(cleanup).not.toHaveBeenCalled();
      await changeBook;
      expect(client.subscribe).toHaveBeenCalledWith(ESubscriptionType.L2, {
        c: coin,
        s: 4,
      });
      expect(client.unsubscribe).not.toHaveBeenCalledWith(
        ESubscriptionType.ALL_MIDS,
        expect.anything(),
      );
    },
  );

  it('renews a skipped Fast L2 stream after a late book ACK', async () => {
    const { service, client, internals, required } = setupBook();
    await service.updateSubscriptions();
    internals._lastMessageAt = Date.now();
    const ack = Promise.withResolvers<void>();
    client.subscribe.mockClear().mockReturnValueOnce(ack.promise);
    const recovering = internals._recoverFastL2('snapshot_timeout');
    await jest.advanceTimersByTimeAsync(0);
    const book = ESubscriptionType.L2;
    expect(client.subscribe).toHaveBeenCalledWith(book, { c: 'BTC' });
    await service.disableSubscriptionsHandler({ nativeBackground: true });
    await internals._handleSubscriptionData(book, {
      detail: { c: 'BTC' },
    } as CustomEvent);
    // The coin and precision are not yet aligned during resume preflight.
    required.mockResolvedValueOnce(undefined);
    const resume = service.resumeSubscriptions();
    await jest.advanceTimersByTimeAsync(0);
    client.subscribe.mockClear();
    ack.resolve();
    await Promise.all([recovering, resume]);
    expect(client.subscribe).toHaveBeenCalledWith(book, { c: 'BTC' });
  });

  it('resumes positions without waiting for quiet market data or a missed book update', async () => {
    const { service, client, internals, required } = setupBook();
    const params = { ...plan('BTC').params, currentUser: '0xaaaa' } as const;
    const market = ESubscriptionType.ALL_DEXS_ASSET_CTXS;
    const book = ESubscriptionType.L2;
    const positions = ESubscriptionType.ALL_DEXS_CLEARINGHOUSE_STATE;
    required.mockResolvedValue({
      params,
      requiredSubSpecsMap: calculateRequiredSubscriptionsMap(params),
    });
    await service.requestPositionSnapshot({ runtimeId: 'main', revision: 1 });
    await service.updateSubscriptions();
    const now = Date.now();
    internals._lastMessageAt = now;
    for (const sub of internals._activeSubscriptions.values()) {
      if (sub.type === market) {
        sub.createdAt = now - 20_000;
        sub.lastActivity = now - 12_000;
      }
    }
    client.subscribe.mockClear();
    await service.disableSubscriptionsHandler({ nativeBackground: true });
    await internals._handleSubscriptionData(book, {
      detail: { c: 'missed' },
    } as CustomEvent);
    await jest.advanceTimersByTimeAsync(0);
    expect(client.unsubscribe.mock.calls).toEqual([
      [positions, { user: params.currentUser }],
    ]);
    const ack = Promise.withResolvers<void>();
    client.unsubscribe.mockImplementation((type: ESubscriptionType) =>
      type === market || type === book ? ack.promise : Promise.resolve(),
    );
    const resume = service.resumeSubscriptions({
      positionSession: { runtimeId: 'main', revision: 2 },
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(client.subscribe).toHaveBeenCalledWith(positions, {
      user: params.currentUser,
    });
    expect(client.unsubscribe).not.toHaveBeenCalledWith(
      ESubscriptionType.ALL_MIDS,
      expect.anything(),
    );
    for (const type of [book, market]) {
      expect(client.unsubscribe).toHaveBeenCalledWith(type, expect.anything());
      expect(client.subscribe).not.toHaveBeenCalledWith(
        type,
        expect.anything(),
      );
    }
    ack.resolve();
    await resume;
    expect(client.subscribe).toHaveBeenCalledWith(market, {});
    expect(client.subscribe).toHaveBeenCalledWith(book, { c: 'BTC' });
  });

  it.each([
    ['different coin', 'ETH', false],
    ['fallback book', 'ETH', false],
    ['pending target', 'ETH', false],
    ['stale market', 'ETH', true],
    ['stale mids', 'ETH', true],
    ['other target', 'SOL', true],
    ['resume', undefined, true],
    ['previous socket', 'ETH', true],
  ] as const)(
    '%s (target %s) requires a full rebuild: %s',
    async (scenario, switchingToCoin, rebuild) => {
      const service = createService();
      const client = { transport: { socket: { readyState: WebSocket.OPEN } } };
      const internals = service as unknown as {
        _client: typeof client;
        _socketOpenedAt: number;
        _lastMessageAt: number;
        _activeSubscriptions: Map<string, unknown>;
        _reconcileInFlight: boolean;
        _watchSubscriptionAtoms: () => void;
        _enqueueSubscriptionReconcile: () => Promise<void>;
        _cleanupAllSubscriptions: () => Promise<void>;
        getWebSocketClient: () => Promise<unknown>;
      };
      const target = plan('ETH');
      const now = Date.now();
      internals._client = client;
      internals._socketOpenedAt = now - 100;
      internals._lastMessageAt =
        scenario === 'previous socket' ? now - 200 : now;
      const previous = plan(
        'BTC',
        scenario === 'fallback book' ? 'l2Book' : 'l2',
      );
      Object.values(previous.requiredSubSpecsMap).forEach((spec) => {
        if (scenario === 'pending target' && spec.type === ESubscriptionType.L2)
          return;
        const stale =
          (scenario === 'stale market' &&
            spec.type === ESubscriptionType.ALL_DEXS_ASSET_CTXS) ||
          (scenario === 'stale mids' &&
            spec.type === ESubscriptionType.ALL_MIDS);
        internals._activeSubscriptions.set(spec.key, {
          ...spec,
          spec,
          createdAt: now - 60_000,
          lastActivity: stale ? now - 45_000 : now,
        });
      });
      if (scenario === 'pending target') {
        internals._reconcileInFlight = true;
        service.pendingSubSpecsMap = target.requiredSubSpecsMap;
      }
      jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue(client);
      jest
        .spyOn(service, 'buildRequiredSubscriptionsMap')
        .mockResolvedValue(target);
      jest
        .spyOn(internals, '_watchSubscriptionAtoms')
        .mockImplementation(() => {});
      const reconcile = jest
        .spyOn(internals, '_enqueueSubscriptionReconcile')
        .mockResolvedValue(undefined);
      const cleanup = jest
        .spyOn(internals, '_cleanupAllSubscriptions')
        .mockResolvedValue(undefined);
      await service.recoverSubscriptionsAfterLivenessProof({
        disabledCount: 0,
        switchingToCoin,
      });
      expect(reconcile).toHaveBeenCalledTimes(1);
      expect(cleanup).toHaveBeenCalledTimes(rebuild ? 1 : 0);
    },
  );

  it.each([
    ESubscriptionType.BBO,
    ESubscriptionType.ACTIVE_ASSET_CTX,
    ESubscriptionType.ACTIVE_ASSET_DATA,
  ])(
    'confirms a timed-out %s unsubscribe before switching back',
    async (type) => {
      const service = createService();
      const client = {
        subscribe: jest.fn().mockResolvedValue(undefined),
        unsubscribe: jest
          .fn()
          .mockRejectedValueOnce(new Error('timeout'))
          .mockRejectedValueOnce(new Error('Already unsubscribed')),
      };
      const internals = service as unknown as {
        _client: typeof client;
        _executeSubscriptionChanges: () => Promise<void>;
        getWebSocketClient: () => Promise<unknown>;
      };
      internals._client = client;
      jest.spyOn(internals, 'getWebSocketClient').mockResolvedValue(client);
      const spec = Object.values(plan('BTC').requiredSubSpecsMap).find(
        (item) => item.type === type,
      )!;
      const btc = { [spec.key]: spec };
      service.pendingSubSpecsMap = btc;
      await internals._executeSubscriptionChanges();
      service.pendingSubSpecsMap = {};
      await internals._executeSubscriptionChanges();
      expect(client.unsubscribe).toHaveBeenCalledTimes(1);
      service.pendingSubSpecsMap = btc;
      await internals._executeSubscriptionChanges();
      expect(client.unsubscribe).toHaveBeenCalledTimes(2);
      expect(client.subscribe).toHaveBeenCalledTimes(2);
      expect(client.subscribe).toHaveBeenLastCalledWith(type, spec.params);
    },
  );
});

describe('ServiceHyperliquidSubscription liveness recovery', () => {
  const livenessInternals =
    ServiceHyperliquidSubscription.prototype as unknown as {
      getWebSocketClient: () => Promise<{
        transport: { socket: { readyState: number } };
      }>;
      _enqueueSubscriptionReconcile: () => Promise<void>;
    };
  beforeEach(() => {
    jest.spyOn(livenessInternals, 'getWebSocketClient').mockResolvedValue({
      transport: { socket: { readyState: WebSocket.OPEN } },
    });
    jest
      .spyOn(
        ServiceHyperliquidSubscription.prototype,
        'buildRequiredSubscriptionsMap',
      )
      .mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(['preflight', 'reconcile'])(
    'only applies the latest account when a pause interrupts resume during %s',
    async (stage) => {
      globalJotaiStorageReadyHandler.resolveReady(true);
      const service = createService();
      const internals = service as unknown as {
        _watchSubscriptionAtoms: () => void;
        _executeSubscriptionChanges: () => Promise<void>;
        _currentState: { currentUser: string | null };
      };
      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const plan = (currentUser: `0x${string}`) => ({
        params: { currentUser, currentSymbol: 'BTC', isConnected: true },
        requiredSubSpecsMap: {},
      });
      const build = jest.spyOn(service, 'buildRequiredSubscriptionsMap');
      if (stage === 'reconcile') build.mockResolvedValueOnce(plan('0xaaaa'));
      build
        .mockImplementationOnce(async () => {
          started.resolve();
          await release.promise;
          return plan('0xaaaa');
        })
        .mockResolvedValue(plan('0xbbbb'));
      jest
        .spyOn(internals, '_watchSubscriptionAtoms')
        .mockImplementation(() => {});
      const applied: (string | null)[] = [];
      jest
        .spyOn(internals, '_executeSubscriptionChanges')
        .mockImplementation(async () => {
          applied.push(internals._currentState.currentUser);
        });

      await service.disableSubscriptionsHandler();
      const first = service.resumeSubscriptions();
      await started.promise;
      await service.pauseSubscriptions();
      const second = service.resumeSubscriptions();
      release.resolve();
      await Promise.all([first, second]);
      expect(applied).toEqual(['0xbbbb']);
    },
  );

  it('rejects a proof older than the latest disable', async () => {
    const service = createService();
    const update = jest
      .spyOn(livenessInternals, '_enqueueSubscriptionReconcile')
      .mockResolvedValue(undefined);
    await service.disableSubscriptionsHandler();
    const proofCount = await service.getSubscriptionsHandlerDisabledCount();
    await service.disableSubscriptionsHandler();

    await expect(
      service.recoverSubscriptionsAfterLivenessProof({
        disabledCount: proofCount,
      }),
    ).resolves.toBe(false);
    expect(service.subscriptionsHandlerDisabled).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it('announces a successful recovery on the event bus', async () => {
    const service = createService();
    const internals = service as unknown as {
      _watchSubscriptionAtoms: () => void;
    };
    jest
      .spyOn(internals, '_watchSubscriptionAtoms')
      .mockImplementation(() => {});
    jest
      .spyOn(livenessInternals, '_enqueueSubscriptionReconcile')
      .mockResolvedValue(undefined);
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    try {
      await service.disableSubscriptionsHandler();
      const proofCount = await service.getSubscriptionsHandlerDisabledCount();

      await expect(
        service.recoverSubscriptionsAfterLivenessProof({
          disabledCount: proofCount,
        }),
      ).resolves.toBe(true);
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.PerpsSubscriptionsRecovered,
        undefined,
      );
    } finally {
      emit.mockRestore();
    }
  });

  it('does not announce a rejected recovery', async () => {
    const service = createService();
    jest
      .spyOn(livenessInternals, '_enqueueSubscriptionReconcile')
      .mockResolvedValue(undefined);
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    try {
      await service.disableSubscriptionsHandler();
      const proofCount = await service.getSubscriptionsHandlerDisabledCount();
      await service.disableSubscriptionsHandler();

      await expect(
        service.recoverSubscriptionsAfterLivenessProof({
          disabledCount: proofCount,
        }),
      ).resolves.toBe(false);
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.PerpsSubscriptionsRecovered,
        undefined,
      );
    } finally {
      emit.mockRestore();
    }
  });

  it('reinstalls the atom watcher before reconciling on a successful recovery', async () => {
    const service = createService();
    const internals = service as unknown as {
      _watchSubscriptionAtoms: () => void;
    };
    const watch = jest
      .spyOn(internals, '_watchSubscriptionAtoms')
      .mockImplementation(() => {});
    const update = jest
      .spyOn(livenessInternals, '_enqueueSubscriptionReconcile')
      .mockResolvedValue(undefined);
    await service.disableSubscriptionsHandler();
    const proofCount = await service.getSubscriptionsHandlerDisabledCount();

    await expect(
      service.recoverSubscriptionsAfterLivenessProof({
        disabledCount: proofCount,
      }),
    ).resolves.toBe(true);
    expect(watch).toHaveBeenCalledTimes(1);
    expect(watch.mock.invocationCallOrder[0]).toBeLessThan(
      update.mock.invocationCallOrder[0],
    );
  });

  it('does not touch the atom watcher when the proof is stale', async () => {
    const service = createService();
    const internals = service as unknown as {
      _watchSubscriptionAtoms: () => void;
    };
    const watch = jest
      .spyOn(internals, '_watchSubscriptionAtoms')
      .mockImplementation(() => {});
    jest
      .spyOn(livenessInternals, '_enqueueSubscriptionReconcile')
      .mockResolvedValue(undefined);
    await service.disableSubscriptionsHandler();
    const proofCount = await service.getSubscriptionsHandlerDisabledCount();
    await service.disableSubscriptionsHandler();

    await expect(
      service.recoverSubscriptionsAfterLivenessProof({
        disabledCount: proofCount,
      }),
    ).resolves.toBe(false);
    expect(watch).not.toHaveBeenCalled();
  });

  it('enables and reconciles when the proof matches the latest generation', async () => {
    const service = createService();
    const update = jest
      .spyOn(livenessInternals, '_enqueueSubscriptionReconcile')
      .mockResolvedValue(undefined);
    await service.disableSubscriptionsHandler();
    const proofCount = await service.getSubscriptionsHandlerDisabledCount();

    await expect(
      service.recoverSubscriptionsAfterLivenessProof({
        disabledCount: proofCount,
      }),
    ).resolves.toBe(true);
    expect(service.subscriptionsHandlerDisabled).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe('ServiceHyperliquidSubscription public trades', () => {
  const unsubscribe = jest.fn<Promise<void>, []>();
  const close = jest.fn<void, []>();
  const trades = jest.fn();
  let socket: EventTarget;
  let hlEvents: EventTarget;

  beforeEach(() => {
    jest.clearAllMocks();
    socket = new EventTarget();
    hlEvents = new EventTarget();
    unsubscribe.mockResolvedValue(undefined);
    trades.mockResolvedValue({ unsubscribe });
    jest.mocked(WebSocketTransport).mockImplementation(
      () =>
        ({
          close,
          socket,
          _hlEvents: hlEvents,
        }) as unknown as WebSocketTransport,
    );
    jest.mocked(SubscriptionClient).mockImplementation(
      () =>
        ({
          trades,
        }) as unknown as SubscriptionClient,
    );
  });

  it('shares one subscription until the last consumer unsubscribes', async () => {
    const service = createService();

    await service.subscribePublicTrades({ coin: 'BTC' });
    await service.subscribePublicTrades({ coin: 'BTC' });

    expect(WebSocketTransport).toHaveBeenCalledTimes(1);
    expect(trades).toHaveBeenCalledTimes(1);

    await service.unsubscribePublicTrades({ coin: 'BTC' });
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();

    await service.unsubscribePublicTrades({ coin: 'BTC' });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('reconnects the shared public transport without dropping ticker consumers', async () => {
    const service = createService();
    const reconnect = jest.fn();
    Object.assign(socket, { readyState: WebSocket.CLOSED, reconnect });
    await service.subscribePublicTrades({ coin: 'BTC' });
    await service.subscribePublicTrades({ coin: 'BTC' });
    await service.subscribePublicTrades({ coin: 'ETH' });
    const internals = service as unknown as {
      getWebSocketClient: () => Promise<SubscriptionClient>;
    };
    const getClient = jest
      .spyOn(internals, 'getWebSocketClient')
      .mockRejectedValue(new Error('primary unavailable'));
    try {
      await expect(service.refreshAllPerpsData()).rejects.toThrow(
        'primary unavailable',
      );
      expect(reconnect).toHaveBeenCalledTimes(1);
      expect(unsubscribe).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(trades).toHaveBeenCalledTimes(2);
    } finally {
      getClient.mockRestore();
      await service.unsubscribePublicTrades({ coin: 'BTC' });
      await service.unsubscribePublicTrades({ coin: 'BTC' });
      await service.unsubscribePublicTrades({ coin: 'ETH' });
    }
  });

  it('subscribes to another market while the previous acknowledgement is pending', async () => {
    const service = createService();
    let acknowledgeBtc!: () => void;
    trades.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        acknowledgeBtc = resolve;
      }).then(() => ({ unsubscribe })),
    );

    const btc = service.subscribePublicTrades({ coin: 'BTC' });
    const releaseBtc = service.unsubscribePublicTrades({ coin: 'BTC' });
    await service.subscribePublicTrades({ coin: 'SOL' });
    expect(unsubscribe).not.toHaveBeenCalled();

    acknowledgeBtc();
    await Promise.all([btc, releaseBtc]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    await service.unsubscribePublicTrades({ coin: 'SOL' });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('clears a failed BTC subscription on the wire before reacquiring it alongside ETH', async () => {
    const service = createService();
    const btc = { coin: 'BTC' };
    const eth = { coin: 'ETH' };
    const send = jest.fn();
    Object.assign(socket, { readyState: WebSocket.OPEN, send });
    await service.subscribePublicTrades(eth);
    await service.subscribePublicTrades(btc);
    await service.subscribePublicTrades(btc);
    const { onError } = trades.mock.calls[1][2] as {
      onError: (error: Error) => void;
    };
    onError(new Error('Subscription acknowledgement timed out'));
    await service.unsubscribePublicTrades(btc);
    expect(send).not.toHaveBeenCalled();
    await Promise.all([
      service.unsubscribePublicTrades(btc),
      service.subscribePublicTrades(btc),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][0] as string)).toEqual({
      method: 'unsubscribe',
      subscription: { type: 'trades', coin: 'BTC' },
    });
    expect(send.mock.invocationCallOrder[0]).toBeLessThan(
      trades.mock.invocationCallOrder[2],
    );
    expect(WebSocketTransport).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();
    await service.unsubscribePublicTrades(btc);
    await service.unsubscribePublicTrades(eth);
  });

  it('ignores a retired reconnect ACK after switching back to the same market', async () => {
    const service = createService();
    const btc = { coin: 'BTC' };
    const eth = { coin: 'ETH' };
    const btcAck = new CustomEvent('subscriptionResponse', {
      detail: {
        method: 'subscribe',
        subscription: { type: 'trades', coin: 'BTC' },
      },
    });
    await service.subscribePublicTrades(eth);
    await service.subscribePublicTrades(btc);
    hlEvents.dispatchEvent(btcAck);
    socket.dispatchEvent(new Event('close'));
    socket.dispatchEvent(new Event('open'));
    await service.unsubscribePublicTrades(btc);

    const retiredEvents = hlEvents;
    hlEvents = new EventTarget();
    socket = new EventTarget();
    await service.subscribePublicTrades(btc);
    expect(WebSocketTransport).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();

    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    try {
      retiredEvents.dispatchEvent(btcAck);
      expect(emit).not.toHaveBeenCalled();
      hlEvents.dispatchEvent(btcAck);
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.HyperliquidPublicTradesStatus,
        { status: 'connected', coin: 'BTC' },
      );
    } finally {
      emit.mockRestore();
      await service.unsubscribePublicTrades(btc);
      await service.unsubscribePublicTrades(eth);
    }
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('waits for the market subscription acknowledgement after the socket reopens', async () => {
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    try {
      await service.subscribePublicTrades({ coin: 'BTC' });
      socket.dispatchEvent(new Event('close'));
      socket.dispatchEvent(new Event('open'));
      expect(emit.mock.calls).toEqual([
        [
          EAppEventBusNames.HyperliquidPublicTradesStatus,
          { status: 'disconnected', coin: 'BTC' },
        ],
      ]);
      hlEvents.dispatchEvent(
        new CustomEvent('subscriptionResponse', {
          detail: {
            method: 'subscribe',
            subscription: { type: 'trades', coin: 'BTC' },
          },
        }),
      );
      expect(emit).toHaveBeenLastCalledWith(
        EAppEventBusNames.HyperliquidPublicTradesStatus,
        {
          status: 'connected',
          coin: 'BTC',
        },
      );
    } finally {
      emit.mockRestore();
      await service.unsubscribePublicTrades({ coin: 'BTC' });
    }
  });

  it('delivers a buffered Swap trade once as display-only across a fast reconnect', async () => {
    jest.useFakeTimers();
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    const market = { coin: 'BTC' };
    try {
      await service.subscribePublicTrades(market);
      const listener = trades.mock.calls[0][1] as (
        batch: IRecentTrade[],
      ) => void;
      const trade = {
        coin: 'BTC',
        px: '101',
        time: Date.now(),
        tid: 1,
      } as IRecentTrade;
      listener([trade]);
      socket.dispatchEvent(new Event('close'));
      socket.dispatchEvent(new Event('close'));
      jest.advanceTimersByTime(200);
      hlEvents.dispatchEvent(
        new CustomEvent('subscriptionResponse', {
          detail: {
            method: 'subscribe',
            subscription: { type: 'trades', coin: 'BTC' },
          },
        }),
      );
      jest.advanceTimersByTime(1000);
      expect(
        emit.mock.calls.filter(
          ([name]) => name === EAppEventBusNames.HyperliquidDataUpdate,
        ),
      ).toMatchObject([
        [
          EAppEventBusNames.HyperliquidDataUpdate,
          { data: [trade], displayOnly: true },
        ],
      ]);
      const fresh = { ...trade, px: '102', tid: 2 };
      listener([fresh]);
      jest.advanceTimersByTime(1000);
      expect(emit).toHaveBeenLastCalledWith(
        EAppEventBusNames.HyperliquidDataUpdate,
        { type: 'market', subType: ESubscriptionType.TRADES, data: [fresh] },
      );
    } finally {
      emit.mockRestore();
      await service.unsubscribePublicTrades(market);
      jest.useRealTimers();
    }
  });

  it('batches Swap-only trades for one second and delivers immediately while Perps also subscribes', async () => {
    jest.useFakeTimers();
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    const olderTrade = {
      coin: 'BTC',
      px: '64000',
      time: 1_700_000_000_123,
    } as IRecentTrade;
    const newerTrade = {
      coin: 'BTC',
      px: '64001',
      time: 1_700_000_000_987,
      tid: 100,
    } as IRecentTrade;
    const sameTimeTrade = { ...newerTrade, px: '64002', tid: 200 };
    const perps = { coin: 'BTC', limit: PERPS_RECENT_TRADES_LIMIT };

    try {
      await service.subscribePublicTrades({ coin: 'BTC' });
      const listener = trades.mock.calls[0][1] as (
        data: IRecentTrade[],
      ) => void;
      listener([olderTrade]);
      jest.advanceTimersByTime(999);
      expect(emit).not.toHaveBeenCalled();
      await service.subscribePublicTrades(perps);
      expect(trades).toHaveBeenCalledTimes(1);
      listener([newerTrade]);
      expect(emit).toHaveBeenLastCalledWith(
        EAppEventBusNames.HyperliquidDataUpdate,
        {
          type: 'market',
          subType: ESubscriptionType.TRADES,
          data: [newerTrade, olderTrade],
        },
      );
      jest.advanceTimersByTime(1);
      expect(emit).toHaveBeenCalledTimes(1);

      await service.unsubscribePublicTrades(perps);
      emit.mockClear();
      listener([olderTrade]);
      listener([newerTrade]);
      listener([sameTimeTrade]);
      jest.advanceTimersByTime(999);
      expect(emit).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.HyperliquidDataUpdate,
        {
          type: 'market',
          subType: ESubscriptionType.TRADES,
          data: [sameTimeTrade, newerTrade, olderTrade],
        },
      );
    } finally {
      emit.mockRestore();
      await service.unsubscribePublicTrades({ coin: 'BTC' });
      jest.useRealTimers();
    }
  });

  it('retains a distinct tape window even when the ticker requests only one row', async () => {
    const service = createService();
    const ticker = { coin: 'BTC', limit: 1 };
    const rows = Array.from(
      { length: PERPS_RECENT_TRADES_LIMIT + 1 },
      (_, tid) =>
        ({
          coin: 'BTC',
          time: 123,
          tid,
        }) as IRecentTrade,
    );
    await service.subscribePublicTrades(ticker);
    try {
      const listener = trades.mock.calls[0][1] as (
        data: IRecentTrade[],
      ) => void;
      listener(rows);
      listener(rows.slice(-2));
      expect(await service.getRetainedPublicTrades(ticker)).toEqual(
        rows.slice(1).toReversed(),
      );
      expect(await service.getRetainedPublicTrades({ coin: 'SOL' })).toEqual(
        [],
      );
    } finally {
      await service.unsubscribePublicTrades(ticker);
    }
    expect(await service.getRetainedPublicTrades(ticker)).toEqual([]);
  });

  it('flushes accepted trades across a socket close but drops them after the final release', async () => {
    jest.useFakeTimers();
    const service = createService();
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
    const market = { coin: 'BTC' };
    const trade = { ...market, px: '64000', time: 123 } as IRecentTrade;
    const nextTrade = { ...trade, px: '64001', time: 456 };
    try {
      await service.subscribePublicTrades(market);
      const firstListener = trades.mock.calls[0][1] as (
        rows: IRecentTrade[],
      ) => void;
      firstListener([trade]);
      socket.dispatchEvent(new Event('close'));
      jest.advanceTimersByTime(1000);
      expect(
        emit.mock.calls.filter(
          ([name]) => name === EAppEventBusNames.HyperliquidDataUpdate,
        ),
      ).toMatchObject([
        [
          EAppEventBusNames.HyperliquidDataUpdate,
          { data: [trade], displayOnly: true },
        ],
      ]);

      socket.dispatchEvent(new Event('open'));
      firstListener([trade]);
      await service.unsubscribePublicTrades(market);
      await service.subscribePublicTrades(market);
      const secondListener = trades.mock.calls[1][1] as (
        rows: IRecentTrade[],
      ) => void;
      emit.mockClear();
      firstListener([trade]);
      secondListener([nextTrade]);
      jest.advanceTimersByTime(1000);
      expect(emit.mock.calls).toMatchObject([
        [EAppEventBusNames.HyperliquidDataUpdate, { data: [nextTrade] }],
      ]);
    } finally {
      emit.mockRestore();
      await service.unsubscribePublicTrades(market);
      jest.useRealTimers();
    }
  });
});

describe('ServiceHyperliquidSubscription funded activation refresh', () => {
  const accountAddress = '0xabc' as const;
  let activatedOk = false;

  beforeEach(() => {
    activatedOk = false;
    jest.spyOn(perpsActiveAccountAtom, 'get').mockResolvedValue({
      accountId: 'account-1',
      indexedAccountId: 'indexed-account-1',
      accountAddress,
      deriveType: 'default',
      walletType: 'hd',
    });
    jest
      .spyOn(perpsActiveAccountStatusInfoAtom, 'get')
      .mockImplementation(async () => ({
        accountAddress,
        details: {
          activatedOk,
          agentOk: false,
          referralCodeOk: false,
          builderFeeOk: false,
          internalRebateBoundOk: false,
          abstractionOk: false,
        },
      }));
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('retries a funded refresh after another status check was busy', async () => {
    const startStatusCheck = jest
      .fn<Promise<void> | undefined, []>()
      .mockReturnValueOnce(undefined)
      .mockImplementationOnce(async () => {
        activatedOk = true;
      });
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          startPerpsAccountStatusCheckIfIdle: startStatusCheck,
          waitForPerpsAccountStatusCheckIdle: jest
            .fn()
            .mockResolvedValue(undefined),
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as {
      _refreshActivationFromFundedState: (params: {
        eventAddress: string;
        hasFundedBalance: boolean;
      }) => Promise<void>;
      _fundedActivationRefreshPendingAddress: string | null;
      _fundedActivationConfirmedAddress: string | null;
    };

    await internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });
    expect(startStatusCheck).toHaveBeenCalledTimes(1);
    expect(startStatusCheck).toHaveBeenCalledWith({
      preserveFundedBalances: true,
    });
    expect(internals._fundedActivationRefreshPendingAddress).toBe(
      accountAddress,
    );

    await jest.advanceTimersByTimeAsync(250);

    expect(startStatusCheck).toHaveBeenCalledTimes(2);
    expect(internals._fundedActivationRefreshPendingAddress).toBeNull();
    expect(internals._fundedActivationConfirmedAddress).toBe(accountAddress);
  });

  it('does not consume activation attempts while another status check is busy', async () => {
    const startStatusCheck = jest
      .fn<Promise<void> | undefined, []>()
      .mockReturnValueOnce(undefined)
      .mockImplementationOnce(async () => {
        activatedOk = true;
      });
    let releaseBusyCheck: (() => void) | undefined;
    const waitForIdle = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseBusyCheck = resolve;
        }),
    );
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          startPerpsAccountStatusCheckIfIdle: startStatusCheck,
          waitForPerpsAccountStatusCheckIdle: waitForIdle,
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as {
      _refreshActivationFromFundedState: (params: {
        eventAddress: string;
        hasFundedBalance: boolean;
      }) => Promise<void>;
      _fundedActivationConfirmedAddress: string | null;
    };

    const refreshPromise = internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });
    await jest.advanceTimersByTimeAsync(1500);

    expect(startStatusCheck).toHaveBeenCalledTimes(1);
    expect(waitForIdle).toHaveBeenCalledTimes(1);

    releaseBusyCheck?.();
    await refreshPromise;
    await jest.advanceTimersByTimeAsync(250);

    expect(startStatusCheck).toHaveBeenCalledTimes(2);
    expect(internals._fundedActivationConfirmedAddress).toBe(accountAddress);
  });

  it('preserves a newer account retry when a busy wait becomes stale', async () => {
    const nextAccountAddress = '0xdef';
    const startStatusCheck = jest
      .fn<Promise<void> | undefined, []>()
      .mockReturnValue(undefined);
    let releaseBusyCheck: (() => void) | undefined;
    const waitForIdle = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseBusyCheck = resolve;
        }),
    );
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          startPerpsAccountStatusCheckIfIdle: startStatusCheck,
          waitForPerpsAccountStatusCheckIdle: waitForIdle,
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as {
      _refreshActivationFromFundedState: (params: {
        eventAddress: string;
        hasFundedBalance: boolean;
      }) => Promise<void>;
      _resetFundedActivationRefreshState: () => void;
      _scheduleFundedActivationRefreshRetry: (params: {
        address: string;
        delayMs: number;
        refreshAttempt: number;
      }) => void;
      _fundedActivationRefreshInFlightAddress: string | null;
      _fundedActivationRefreshPendingAddress: string | null;
      _fundedActivationRefreshRetryTimer: ReturnType<typeof setTimeout> | null;
    };

    const staleRefreshPromise = internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(waitForIdle).toHaveBeenCalledTimes(1);

    internals._resetFundedActivationRefreshState();
    internals._scheduleFundedActivationRefreshRetry({
      address: nextAccountAddress,
      delayMs: 500,
      refreshAttempt: 1,
    });
    const nextAccountRetryTimer = internals._fundedActivationRefreshRetryTimer;

    releaseBusyCheck?.();
    await staleRefreshPromise;

    expect(internals._fundedActivationRefreshInFlightAddress).toBeNull();
    expect(internals._fundedActivationRefreshPendingAddress).toBe(
      nextAccountAddress,
    );
    expect(internals._fundedActivationRefreshRetryTimer).toBe(
      nextAccountRetryTimer,
    );
  });

  it('retries after the cooldown while activation remains unconfirmed', async () => {
    const startStatusCheck = jest
      .fn<Promise<void> | undefined, []>()
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(async () => {
        activatedOk = true;
      });
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          startPerpsAccountStatusCheckIfIdle: startStatusCheck,
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as {
      _refreshActivationFromFundedState: (params: {
        eventAddress: string;
        hasFundedBalance: boolean;
      }) => Promise<void>;
      _fundedActivationRefreshPendingAddress: string | null;
    };

    await internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });
    expect(startStatusCheck).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(9999);
    expect(startStatusCheck).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    expect(startStatusCheck).toHaveBeenCalledTimes(2);
    expect(internals._fundedActivationRefreshPendingAddress).toBeNull();
  });

  it('stops automatic retries after six unconfirmed attempts', async () => {
    const startStatusCheck = jest
      .fn<Promise<void> | undefined, []>()
      .mockResolvedValue(undefined);
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          startPerpsAccountStatusCheckIfIdle: startStatusCheck,
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as {
      _refreshActivationFromFundedState: (params: {
        eventAddress: string;
        hasFundedBalance: boolean;
      }) => Promise<void>;
      _fundedActivationRefreshPendingAddress: string | null;
      _fundedActivationRefreshRetryTimer: ReturnType<typeof setTimeout> | null;
    };

    await internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });
    await jest.advanceTimersByTimeAsync(50_000);

    expect(startStatusCheck).toHaveBeenCalledTimes(6);
    expect(internals._fundedActivationRefreshPendingAddress).toBeNull();
    expect(internals._fundedActivationRefreshRetryTimer).toBeNull();

    await jest.advanceTimersByTimeAsync(60_000);
    expect(startStatusCheck).toHaveBeenCalledTimes(6);
  });

  it('waits for a new funded event after a status check fails', async () => {
    const startStatusCheck = jest
      .fn<Promise<void> | undefined, []>()
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockImplementationOnce(async () => {
        activatedOk = true;
      });
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquid: {
          startPerpsAccountStatusCheckIfIdle: startStatusCheck,
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as {
      _refreshActivationFromFundedState: (params: {
        eventAddress: string;
        hasFundedBalance: boolean;
      }) => Promise<void>;
    };

    await internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });
    await jest.advanceTimersByTimeAsync(60_000);
    expect(startStatusCheck).toHaveBeenCalledTimes(1);

    await internals._refreshActivationFromFundedState({
      eventAddress: accountAddress,
      hasFundedBalance: true,
    });

    expect(startStatusCheck).toHaveBeenCalledTimes(2);
  });
});

describe('ServiceHyperliquidSubscription network status', () => {
  type INetworkInternals = {
    _client: unknown;
    _startPingLoop: () => void;
    _updateNetworkLiveness: () => void;
  };

  const closeEvent = {
    target: { readyState: 3 },
  } as unknown as WebSocketEventMap['close'];
  const openEvent = {
    target: { readyState: 1 },
  } as unknown as WebSocketEventMap['open'];

  const getConnected = async () =>
    (await perpsNetworkStatusAtom.get()).connected;

  const setupOnlineService = async () => {
    const service = createService();
    const internals = service as unknown as INetworkInternals;
    jest.spyOn(internals, '_startPingLoop').mockImplementation(() => {});
    jest.spyOn(service, 'updateSubscriptions').mockResolvedValue(undefined);
    await perpsNetworkStatusAtom.set({
      connected: undefined,
      lastMessageAt: null,
    });
    const published: Array<boolean | undefined> = [];
    const unsubscribe = perpsNetworkStatusAtom.sub(() => {
      void perpsNetworkStatusAtom.get().then(({ connected }) => {
        if (published[published.length - 1] !== connected) {
          published.push(connected);
        }
      });
    });
    const receiveFrame = async () => {
      internals._updateNetworkLiveness();
      await jest.advanceTimersByTimeAsync(0);
    };
    const streamFor = async (ms: number) => {
      for (let elapsed = 0; elapsed < ms; elapsed += 500) {
        await jest.advanceTimersByTimeAsync(500);
        await receiveFrame();
      }
    };
    const dropSocket = async () => {
      service.socketCloseHandler(closeEvent);
      await jest.advanceTimersByTimeAsync(0);
    };
    const reopenSocket = async () => {
      internals._client = { transport: { socket: { readyState: 1 } } };
      service.socketOpenHandler(openEvent);
      await jest.advanceTimersByTimeAsync(0);
    };
    await receiveFrame();
    return {
      service,
      internals,
      published,
      unsubscribe,
      receiveFrame,
      streamFor,
      dropSocket,
      reopenSocket,
    };
  };

  let cleanupStatusRecorder: (() => void) | undefined;

  beforeAll(() => {
    globalJotaiStorageReadyHandler.resolveReady(true);
    const g = globalThis as { WebSocket?: unknown };
    if (typeof g.WebSocket === 'undefined') {
      g.WebSocket = { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 };
    }
  });

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    cleanupStatusRecorder?.();
    cleanupStatusRecorder = undefined;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('never publishes a drop that recovers within the grace window', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;

    await env.dropSocket();
    await jest.advanceTimersByTimeAsync(1000);
    // The transport re-dispatches close for every failed retry.
    await env.dropSocket();
    await jest.advanceTimersByTimeAsync(2000);
    await env.reopenSocket();
    await env.streamFor(HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS * 3);

    expect(env.published).toEqual([true]);
  });

  it('publishes offline once a dropped socket stays down for the grace window', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;

    await env.dropSocket();
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS - 1,
    );
    expect(await getConnected()).toBe(true);
    await jest.advanceTimersByTimeAsync(1);
    expect(await getConnected()).toBe(false);

    // Failed retries and a subscription teardown are not proof of a connection.
    for (let retry = 0; retry < 5; retry += 1) {
      await jest.advanceTimersByTimeAsync(8000);
      await env.dropSocket();
    }
    await env.service.pauseSubscriptions();
    await jest.advanceTimersByTimeAsync(0);
    expect(await getConnected()).toBe(false);

    await env.service.enableSubscriptionsHandler();
    await env.receiveFrame();
    expect(env.published).toEqual([true, false, true]);
  });

  it('publishes offline when an open socket stops delivering frames', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;
    await env.streamFor(10_000);

    // No close event: the socket stays OPEN while nothing gets through.
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS - 1,
    );
    expect(await getConnected()).toBe(true);
    await jest.advanceTimersByTimeAsync(1);

    expect(await getConnected()).toBe(false);
  });

  it('publishes offline when a reopened socket never delivers frames', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;

    await env.dropSocket();
    await jest.advanceTimersByTimeAsync(1000);
    await env.reopenSocket();
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS - 1,
    );
    expect(await getConnected()).toBe(true);
    await jest.advanceTimersByTimeAsync(1);

    expect(await getConnected()).toBe(false);
  });

  it('keeps a published offline until a reopened socket delivers a frame', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;
    await env.dropSocket();
    await jest.advanceTimersByTimeAsync(HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS);

    await env.reopenSocket();
    expect(await getConnected()).toBe(false);

    await env.receiveFrame();
    expect(await getConnected()).toBe(true);
  });

  it('does not read muted frames as silence after leaving Perps', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;

    await env.service.disableSubscriptionsHandler();
    await jest.advanceTimersByTimeAsync(
      HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS * 10,
    );

    expect(env.published).toEqual([true]);
  });

  it('drops a stale offline verdict when the socket reopens while muted', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;
    await env.dropSocket();
    await jest.advanceTimersByTimeAsync(HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS);
    expect(await getConnected()).toBe(false);

    await env.service.disableSubscriptionsHandler();
    await env.reopenSocket();

    expect(await getConnected()).toBeUndefined();
  });

  it('gives a frozen runtime a fresh window instead of publishing offline', async () => {
    const env = await setupOnlineService();
    cleanupStatusRecorder = env.unsubscribe;
    await env.dropSocket();

    // App backgrounded or system asleep: the clock moves, timers do not.
    jest.setSystemTime(Date.now() + 60_000);
    await jest.advanceTimersByTimeAsync(HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS);
    expect(await getConnected()).toBe(true);

    await env.reopenSocket();
    await env.streamFor(HYPERLIQUID_NETWORK_OFFLINE_GRACE_MS * 2);
    expect(env.published).toEqual([true]);
  });
});

describe('ServiceHyperliquidSubscription transport replacement', () => {
  type ITransportInternals = {
    _activeSubscriptions: Map<string, unknown>;
    _closeClient: () => Promise<void>;
    _createSubscription: (
      spec: ISubscriptionSpec<ESubscriptionType>,
    ) => Promise<void>;
    _executeSubscriptionChanges: () => Promise<void>;
    _forceReconnectTransport: () => Promise<void>;
    getWebSocketClient: () => Promise<unknown>;
  };

  const staleOrderBook: ISubscriptionSpec<ESubscriptionType.L2> = {
    type: ESubscriptionType.L2,
    key: 'l2:xyz:NVDA',
    params: { c: 'xyz:NVDA' },
    priority: 3,
  };
  const currentOrderBook: ISubscriptionSpec<ESubscriptionType.L2> = {
    type: ESubscriptionType.L2,
    key: 'l2:BTC',
    params: { c: 'BTC' },
    priority: 3,
  };
  const orders: ISubscriptionSpec<ESubscriptionType.OPEN_ORDERS> = {
    type: ESubscriptionType.OPEN_ORDERS,
    key: 'orders',
    params: { user: '0xaaaa', dex: '' },
    priority: 2,
  };

  beforeAll(() => {
    globalJotaiStorageReadyHandler.resolveReady(true);
  });

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('does not keep rebuilding over an order book the old transport could not unsubscribe', async () => {
    const service = new ServiceHyperliquidSubscription({
      backgroundApi: {
        serviceHyperliquidCache: {
          flushPendingL2BookSnapshotCache: jest.fn(),
        },
      } as unknown as IBackgroundApi,
    });
    const internals = service as unknown as ITransportInternals;
    // Offline switch NVDA -> BTC: the NVDA unsubscribe can never be matched,
    // because the server replies "Already unsubscribed" with normalized params
    // that the SDK compares exactly.
    const unsubscribe = jest
      .fn()
      .mockRejectedValue(new Error('TimeoutError: signal timed out'));
    jest
      .spyOn(internals, 'getWebSocketClient')
      .mockResolvedValue({ unsubscribe });
    jest.spyOn(internals, '_closeClient').mockResolvedValue(undefined);
    jest.spyOn(internals, '_createSubscription').mockResolvedValue(undefined);
    const reconnect = jest.spyOn(internals, '_forceReconnectTransport');
    service.allSubSpecsMap = {
      [staleOrderBook.key]: staleOrderBook,
      [currentOrderBook.key]: currentOrderBook,
    };
    service.pendingSubSpecsMap = { [currentOrderBook.key]: currentOrderBook };

    await internals._executeSubscriptionChanges();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(reconnect).toHaveBeenCalledTimes(1);

    // Every socket opened afterwards reconciles against the same targets.
    for (let socket = 0; socket < 3; socket += 1) {
      await internals._executeSubscriptionChanges();
    }
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(service.allSubSpecsMap[staleOrderBook.key]).toBeUndefined();
  });

  it.each([0, 1500])(
    'replaces the socket once when order renewal and book removal fail %i ms apart',
    async (bookDelay) => {
      const service = new ServiceHyperliquidSubscription({
        backgroundApi: {
          serviceHyperliquidCache: {
            flushPendingL2BookSnapshotCache: jest.fn(),
          },
        } as unknown as IBackgroundApi,
      });
      const internals = service as unknown as ITransportInternals;
      const unsubscribe = jest.fn(async (type: ESubscriptionType) => {
        if (type === staleOrderBook.type && bookDelay) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, bookDelay);
          });
        }
        throw new OneKeyLocalError('Missing unsubscribe ACK');
      });
      jest
        .spyOn(internals, 'getWebSocketClient')
        .mockResolvedValue({ unsubscribe });
      const close = jest
        .spyOn(internals, '_closeClient')
        .mockResolvedValue(undefined);
      service.allSubSpecsMap = { [staleOrderBook.key]: staleOrderBook, orders };
      service.pendingSubSpecsMap = { orders };
      internals._activeSubscriptions.set(orders.key, {
        spec: orders,
        needsRenewal: true,
      });

      const transition = internals._executeSubscriptionChanges();
      await jest.advanceTimersByTimeAsync(bookDelay);
      await transition;
      expect(unsubscribe).toHaveBeenCalledWith(orders.type, orders.params);
      expect(unsubscribe).toHaveBeenCalledWith(
        staleOrderBook.type,
        staleOrderBook.params,
      );
      expect(close).toHaveBeenCalledTimes(1);
    },
  );

  it('leaves a retired account key to pause cleanup after the handler is enabled again', async () => {
    const service = createService();
    const internals = service as unknown as ITransportInternals & {
      _resumeRecoveryPromise: Promise<void>;
    };
    const ack = Promise.withResolvers<void>();
    const unsubscribe = jest
      .fn()
      .mockReturnValueOnce(ack.promise)
      .mockResolvedValue(undefined);
    jest
      .spyOn(internals, 'getWebSocketClient')
      .mockResolvedValue({ unsubscribe });
    const reconnect = jest
      .spyOn(internals, '_forceReconnectTransport')
      .mockResolvedValue(undefined);
    service.allSubSpecsMap = { orders };
    internals._activeSubscriptions.set(orders.key, {
      spec: orders,
      needsRenewal: true,
    });
    internals._resumeRecoveryPromise = Promise.resolve();
    const retirement = internals._executeSubscriptionChanges();
    await jest.advanceTimersByTimeAsync(0);
    const pausing = service.pauseSubscriptions();
    await jest.advanceTimersByTimeAsync(0);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    await service.enableSubscriptionsHandler();
    ack.reject(new OneKeyLocalError('Missing unsubscribe ACK'));
    await Promise.all([retirement, pausing]);
    expect(unsubscribe).toHaveBeenCalledTimes(2);
    expect(reconnect).not.toHaveBeenCalled();
  });

  it('still unsubscribes specs the current transport holds', async () => {
    const service = createService();
    const internals = service as unknown as ITransportInternals & {
      _destroySubscription: (
        spec: ISubscriptionSpec<ESubscriptionType>,
      ) => Promise<boolean>;
    };
    const unsubscribe = jest.fn().mockResolvedValue(undefined);
    jest
      .spyOn(internals, 'getWebSocketClient')
      .mockResolvedValue({ unsubscribe });
    service.allSubSpecsMap = { [currentOrderBook.key]: currentOrderBook };

    await expect(
      internals._destroySubscription(currentOrderBook),
    ).resolves.toBe(true);
    expect(unsubscribe).toHaveBeenCalledWith(
      ESubscriptionType.L2,
      currentOrderBook.params,
    );

    service.socketCloseHandler({
      target: { readyState: 3 },
    } as unknown as WebSocketEventMap['close']);
    await expect(
      internals._destroySubscription(currentOrderBook),
    ).resolves.toBe(true);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('ServiceHyperliquidSubscription allDexsAssetCtxs updates', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const frame = (markPx: string) =>
    ({
      ctxs: [
        [
          '',
          [
            { markPx, midPx: '1' },
            { markPx: '5', midPx: '5' },
          ],
        ],
      ],
    }) as unknown as IWsAllDexsAssetCtxs;

  it('sends one full snapshot, then only changed fields, and skips identical pushes', async () => {
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);
    const service = createService();
    const internals = service as unknown as {
      _emitAllDexsAssetCtxs: (
        data: IWsAllDexsAssetCtxs,
        receivedAt: number | undefined,
      ) => void;
    };
    const updates = () =>
      emit.mock.calls
        .filter(([name]) => name === EAppEventBusNames.HyperliquidDataUpdate)
        .map(([, payload]) => (payload as { data: unknown }).data);

    internals._emitAllDexsAssetCtxs(frame('1'), 10);
    internals._emitAllDexsAssetCtxs(frame('2'), 20);
    internals._emitAllDexsAssetCtxs(frame('2'), 30);

    expect(updates()).toEqual([
      { kind: 'full', seq: 1, snapshot: frame('1') },
      {
        kind: 'patch',
        seq: 2,
        baseSeq: 1,
        patch: [['', [[0, { markPx: '2' }]]]],
      },
    ]);

    await service.requestAllDexsAssetCtxsSnapshot();

    expect(updates().at(-1)).toEqual({
      kind: 'full',
      seq: 2,
      snapshot: frame('2'),
    });
  });

  it('has nothing to send before the first push', async () => {
    const emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(false);

    await createService().requestAllDexsAssetCtxsSnapshot();

    expect(emit).not.toHaveBeenCalled();
  });
});
