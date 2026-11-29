/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { hyperLiquidApiClients } from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients';
import ServiceHyperliquid from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquid';
import ServiceHyperliquidSubscription from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquidSubscription';
import {
  perpsActiveAccountAtom,
  perpsNetworkStatusAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import type { IFill, IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';
import {
  EPerpsSubscriptionCategory,
  ESubscriptionType,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { usePerpsNativeChartMarks } from './usePerpsNativeChartMarks';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/background/backgroundDecorators')
  >('@onekeyhq/shared/src/background/backgroundDecorators'),
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: object, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));
jest.mock('p-timeout', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock(
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients',
  () => ({
    hyperLiquidApiClients: { infoClient: { userFillsByTime: jest.fn() } },
  }),
);

const firstAccount = '0x0000000000000000000000000000000000000001';
const secondAccount = '0x0000000000000000000000000000000000000002';
beforeAll(() => globalJotaiStorageReadyHandler.resolveReady(true));

beforeEach(async () => {
  jest.resetAllMocks();
  await perpsActiveAccountAtom.set({
    accountAddress: firstAccount,
    accountId: null,
    indexedAccountId: null,
    deriveType: 'default',
  });
});

afterEach(() => jest.restoreAllMocks());

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceHyperliquid: { loadTradesHistory: jest.fn() } },
}));

jest.mock('@onekeyhq/kit/src/hooks/useNetworkRestore', () => ({
  useNetworkRestore: () => ({ restoreNonce: 0 }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp', coin: 'SOL' }],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  usePerpsCustomSettingsAtom: () => [{ showTradeMarks: true }],
  usePerpsTradesHistoryRefreshHookAtom: () => [{ refreshHook: 0 }],
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => {
  const { EventEmitter } =
    jest.requireActual<typeof import('events')>('events');
  return {
    appEventBus: new EventEmitter(),
    EAppEventBusNames: {
      HyperliquidDataUpdate: 'HyperliquidDataUpdate',
      PerpsWebSocketRecovered: 'PerpsWebSocketRecovered',
      MemoryPressureWarning: 'MemoryPressureWarning',
    },
  };
});

function fill(dir: string, side: IFill['side'], tid: number): IFill {
  return {
    coin: 'SOL',
    px: '146.75',
    sz: '1.25',
    side,
    time: 1_800_000_000_000 + tid * 1000,
    startPosition: '0',
    dir,
    closedPnl: '0',
    hash: '0x1234',
    oid: tid,
    tid,
    crossed: false,
    fee: '0.01',
    feeToken: 'USDC',
    twapId: null,
  };
}

it('relocalizes loaded and live fills immediately without reloading history', async () => {
  let locale = 'en-US';
  let messages: Record<string, string> = enMessages;
  const loadHistory = jest.spyOn(
    backgroundApiProxy.serviceHyperliquid,
    'loadTradesHistory',
  );
  const fills = [
    fill('Open Long', 'B', 1),
    fill('Open Short', 'A', 2),
    fill('Close Long', 'A', 3),
    fill('Close Short', 'B', 4),
    fill('Long > Short', 'A', 5),
    fill('Short > Long', 'B', 6),
    fill('Liquidated Cross Long', 'A', 7),
  ];
  loadHistory.mockResolvedValue(fills);
  const { result, rerender } = renderHook(usePerpsNativeChartMarks, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <IntlProvider locale={locale} messages={messages}>
        <>{children}</>
      </IntlProvider>
    ),
  });
  await act(async () => {
    await Promise.resolve();
  });
  const originalMarks = result.current[0].props.marks;
  expect(originalMarks.map((mark) => mark.text)).toEqual([
    'Long\n1.25 @ 146.75',
    'Short\n1.25 @ 146.75',
    'Close Long\n1.25 @ 146.75',
    'Close Short\n1.25 @ 146.75',
    'Long > Short\n1.25 @ 146.75',
    'Short > Long\n1.25 @ 146.75',
    'Liquidated Cross Long\n1.25 @ 146.75',
  ]);

  locale = 'zh-CN';
  messages = zhMessages;
  rerender();
  expect(result.current[0].props.marks.map((mark) => mark.text)).toEqual([
    '做多\n1.25 @ 146.75',
    '做空\n1.25 @ 146.75',
    '平多\n1.25 @ 146.75',
    '平空\n1.25 @ 146.75',
    '多转空\n1.25 @ 146.75',
    '空转多\n1.25 @ 146.75',
    'Liquidated Cross Long\n1.25 @ 146.75',
  ]);
  expect(
    result.current[0].props.marks.map(({ text, ...mark }) => mark),
  ).toEqual(originalMarks.map(({ text, ...mark }) => mark));
  const liveFills = [
    fill('Open Long', 'B', 8),
    fill('Long > Short', 'A', 9),
    fill('Short > Long', 'B', 10),
    fill('Liquidated Cross Long', 'A', 11),
  ];
  act(() => {
    appEventBus.emit(EAppEventBusNames.HyperliquidDataUpdate, {
      type: EPerpsSubscriptionCategory.ACCOUNT,
      subType: ESubscriptionType.USER_FILLS,
      data: { user: firstAccount, fills: [fills[3], ...liveFills] },
    });
  });
  expect(result.current[0].props.marks).toHaveLength(11);
  expect(result.current[0].props.marks.slice(-4)).toEqual([
    expect.objectContaining({ label: 'B', text: '做多\n1.25 @ 146.75' }),
    expect.objectContaining({
      label: 'S',
      text: '多转空\n1.25 @ 146.75',
    }),
    expect.objectContaining({
      label: 'B',
      text: '空转多\n1.25 @ 146.75',
    }),
    expect.objectContaining({
      label: 'S',
      text: 'Liquidated Cross Long\n1.25 @ 146.75',
    }),
  ]);
  expect(loadHistory).toHaveBeenCalledTimes(1);
});

it('pauses a hidden chart and only restores fills from its account and contract', async () => {
  const loadHistory = jest.spyOn(
    backgroundApiProxy.serviceHyperliquid,
    'loadTradesHistory',
  );
  loadHistory.mockClear();
  const buy = fill('Open Long', 'B', 1);
  const sell = fill('Close Long', 'A', 2);
  loadHistory.mockResolvedValue([buy, { ...sell, coin: 'xyz:SOL' }]);
  const messages: Record<string, string> = enMessages;
  const { result, rerender } = renderHook(
    (active: boolean) => usePerpsNativeChartMarks(active),
    {
      initialProps: false,
      wrapper: ({ children }: { children: ReactNode }) => (
        <IntlProvider locale="en-US" messages={messages}>
          <>{children}</>
        </IntlProvider>
      ),
    },
  );
  expect(loadHistory).not.toHaveBeenCalled();
  await act(async () => rerender(true));
  const labels = () => result.current[0].props.marks.map((mark) => mark.label);
  expect(labels()).toEqual(['B']);
  const emitSell = (user: `0x${string}`) =>
    appEventBus.emit(EAppEventBusNames.HyperliquidDataUpdate, {
      type: EPerpsSubscriptionCategory.ACCOUNT,
      subType: ESubscriptionType.USER_FILLS,
      data: { user, fills: [sell] },
    });
  act(() => {
    emitSell('0x0000000000000000000000000000000000000002');
  });
  expect(labels()).toEqual(['B']);
  rerender(false);
  act(() => {
    emitSell(firstAccount);
  });
  expect(labels()).toEqual(['B']);
  loadHistory.mockResolvedValue([buy, sell]);
  await act(async () => rerender(true));
  expect(labels()).toEqual(['B', 'S']);
});

function MarksProvider({ children }: { children: ReactNode }) {
  const messages: Record<string, string> = enMessages;
  return (
    <IntlProvider locale="en-US" messages={messages}>
      <>{children}</>
    </IntlProvider>
  );
}

async function setupAccountHistory() {
  const service = new ServiceHyperliquid({
    backgroundApi: { simpleDb: { perp: { getPerpData: async () => ({}) } } },
  });
  service.backgroundApi.serviceHyperliquid = service;
  const socket = new ServiceHyperliquidSubscription({
    backgroundApi: service.backgroundApi,
  });
  const internals = socket as unknown as {
    _client: { transport: { socket: { readyState: number } } };
    _currentState: { currentUser: IHex | null };
    _lastMessageAt: number | null;
    _armNetworkTimeout: () => void;
    _startPingLoop: () => void;
    _watchSubscriptionAtoms: () => void;
  };
  jest.spyOn(internals, '_armNetworkTimeout').mockImplementation(() => {});
  jest.spyOn(internals, '_startPingLoop').mockImplementation(() => {});
  jest.spyOn(internals, '_watchSubscriptionAtoms').mockImplementation(() => {});
  jest.spyOn(socket, 'updateSubscriptions').mockResolvedValue(undefined);
  jest
    .spyOn(backgroundApiProxy.serviceHyperliquid, 'loadTradesHistory')
    .mockImplementation((address, options) =>
      service.loadTradesHistory(address, options),
    );
  await service.resetTradesHistory();
  const reconnect = async ({
    connected = false,
    muted = false,
    initial = false,
  } = {}) => {
    const previousMessageAt = initial ? null : 1;
    await perpsNetworkStatusAtom.set({
      connected: initial ? undefined : connected,
      lastMessageAt: previousMessageAt,
    });
    socket.subscriptionsHandlerDisabled = muted;
    if (!initial) {
      socket.socketCloseHandler({
        target: { readyState: WebSocket.CLOSED },
      } as unknown as WebSocketEventMap['close']);
    }
    internals._client = {
      transport: { socket: { readyState: WebSocket.OPEN } },
    };
    internals._currentState.currentUser = (
      await perpsActiveAccountAtom.get()
    ).accountAddress;
    internals._lastMessageAt = previousMessageAt;
    await Promise.resolve(
      socket.socketOpenHandler({
        target: internals._client.transport.socket,
      } as unknown as WebSocketEventMap['open']),
    );
  };
  return {
    reconnect,
    service,
    requestHistory: jest.spyOn(
      hyperLiquidApiClients.infoClient,
      'userFillsByTime',
    ),
  };
}

it.each([
  { connected: false, muted: false },
  { connected: true, muted: false },
  { connected: true, muted: true },
])(
  'refreshes once when hidden split panels return (connected=$connected, muted=$muted)',
  async ({ connected, muted }) => {
    const buy = fill('Open Long', 'B', 1);
    const sell = fill('Close Long', 'A', 2);
    const ethBuy = { ...buy, coin: 'ETH', tid: 3 };
    const ethSell = { ...sell, coin: 'ETH', tid: 4 };
    const { reconnect, requestHistory, service } = await setupAccountHistory();
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_010_000);
    requestHistory.mockResolvedValue([buy, ethBuy]);
    const { result, rerender } = renderHook(
      ({ sol, eth }) => ({
        sol: usePerpsNativeChartMarks(sol, { coin: 'SOL', mode: 'perp' }),
        eth: usePerpsNativeChartMarks(eth, { coin: 'ETH', mode: 'perp' }),
      }),
      { initialProps: { sol: true, eth: true }, wrapper: MarksProvider },
    );
    await act(() => Promise.resolve());
    expect(requestHistory).toHaveBeenCalledTimes(1);
    expect(result.current.sol[0]?.props.marks.map(({ id }) => id)).toEqual([
      'SOL:1:1800000001000',
    ]);

    requestHistory.mockClear();
    rerender({ sol: false, eth: false });
    await act(() => reconnect({ initial: true }));
    await act(async () => rerender({ sol: true, eth: true }));
    expect(requestHistory).not.toHaveBeenCalled();
    rerender({ sol: false, eth: false });
    await act(async () => rerender({ sol: true, eth: true }));
    expect(requestHistory).not.toHaveBeenCalled();
    rerender({ sol: false, eth: false });

    const recovered = Promise.withResolvers<IFill[]>();
    requestHistory.mockReturnValueOnce(recovered.promise);
    await act(() => reconnect({ connected, muted }));
    expect((await perpsNetworkStatusAtom.get()).connected).toBe(connected);
    expect(requestHistory).not.toHaveBeenCalled();
    await act(async () => rerender({ sol: true, eth: true }));
    rerender({ sol: false, eth: false });
    await act(async () => rerender({ sol: true, eth: true }));
    await act(async () => recovered.resolve([buy, sell, ethBuy, ethSell]));
    expect(result.current.sol[0]?.props.marks.map(({ id }) => id)).toEqual([
      'SOL:1:1800000001000',
      'SOL:2:1800000002000',
    ]);
    expect(result.current.eth[0]?.props.marks.map(({ id }) => id)).toEqual([
      'ETH:3:1800000001000',
      'ETH:4:1800000002000',
    ]);
    expect(requestHistory).toHaveBeenCalledTimes(1);
    expect(requestHistory).toHaveBeenCalledWith(
      expect.objectContaining({ user: firstAccount }),
    );

    rerender({ sol: true, eth: false });
    const nextSell = fill('Close Long', 'A', 5);
    requestHistory.mockResolvedValue([buy, sell, nextSell, ethBuy, ethSell]);
    await act(reconnect);
    expect(result.current.sol[0]?.props.marks.at(-1)?.id).toBe(
      'SOL:5:1800000005000',
    );
    await act(async () => rerender({ sol: true, eth: true }));
    expect(requestHistory).toHaveBeenCalledTimes(2);

    await service.resetTradesHistory();
    await expect(
      service.loadTradesHistory(firstAccount),
    ).resolves.toContainEqual(nextSell);
    expect(requestHistory).toHaveBeenCalledTimes(3);
  },
);

it('keeps recovery scoped to the account that was hidden', async () => {
  const buy = fill('Open Long', 'B', 1);
  const otherBuy = fill('Open Long', 'B', 5);
  const { reconnect, requestHistory } = await setupAccountHistory();
  requestHistory.mockResolvedValueOnce([buy]);
  const { result, rerender } = renderHook(
    (active) => usePerpsNativeChartMarks(active),
    { initialProps: true, wrapper: MarksProvider },
  );
  await act(() => Promise.resolve());
  rerender(false);
  await act(reconnect);

  const oldAccountRecovery = Promise.withResolvers<IFill[]>();
  requestHistory.mockReturnValueOnce(oldAccountRecovery.promise);
  await act(async () => rerender(true));
  requestHistory.mockClear();
  requestHistory.mockResolvedValue([otherBuy]);
  await act(async () =>
    perpsActiveAccountAtom.set({
      accountAddress: secondAccount,
      accountId: null,
      indexedAccountId: null,
      deriveType: 'default',
    }),
  );
  await act(async () => oldAccountRecovery.resolve([buy]));
  expect(result.current[0]?.props.marks.map(({ id }) => id)).toEqual([
    'SOL:5:1800000005000',
  ]);
  rerender(false);
  await act(async () => rerender(true));
  expect(requestHistory).toHaveBeenCalledTimes(1);
  expect(requestHistory).toHaveBeenCalledWith(
    expect.objectContaining({ user: secondAccount }),
  );
});

it('retries a failed hidden recovery the next time the chart is shown', async () => {
  const buy = fill('Open Long', 'B', 1);
  const sell = fill('Close Long', 'A', 2);
  const { reconnect, requestHistory } = await setupAccountHistory();
  requestHistory.mockResolvedValueOnce([buy]);
  const { result, rerender } = renderHook(
    (active) => usePerpsNativeChartMarks(active),
    { initialProps: true, wrapper: MarksProvider },
  );
  await act(() => Promise.resolve());
  rerender(false);
  await act(reconnect);
  requestHistory
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([buy, sell]);
  await act(async () => rerender(true));
  expect(result.current[0]?.props.marks.map(({ label }) => label)).toEqual([
    'B',
  ]);
  rerender(false);
  await act(async () => rerender(true));
  expect(result.current[0]?.props.marks.map(({ label }) => label)).toEqual([
    'B',
    'S',
  ]);
  expect(requestHistory).toHaveBeenCalledTimes(3);
});

it.each(['initial load', 'first recovery'])(
  'preserves the latest recovery result when the %s settles last',
  async (earlierRequest) => {
    const buy = fill('Open Long', 'B', 1);
    const sell = fill('Close Long', 'A', 2);
    const nextSell = fill('Close Long', 'A', 3);
    const { reconnect, requestHistory, service } = await setupAccountHistory();
    const earlier = Promise.withResolvers<IFill[]>();
    const later = Promise.withResolvers<IFill[]>();
    const hasEarlierRecovery = earlierRequest === 'first recovery';
    if (hasEarlierRecovery) requestHistory.mockResolvedValueOnce([buy]);
    requestHistory
      .mockReturnValueOnce(earlier.promise)
      .mockReturnValueOnce(later.promise);
    const { result } = renderHook(() => usePerpsNativeChartMarks(), {
      wrapper: MarksProvider,
    });
    await act(() => Promise.resolve());
    if (hasEarlierRecovery) await act(reconnect);
    await act(reconnect);
    const expectedCalls = hasEarlierRecovery ? 3 : 2;
    expect(requestHistory).toHaveBeenCalledTimes(expectedCalls);

    await act(async () => {
      later.resolve([buy, sell, nextSell]);
      if (hasEarlierRecovery) earlier.resolve([buy, sell]);
    });
    if (!hasEarlierRecovery) {
      await act(async () => earlier.resolve([buy, sell]));
    }
    expect(result.current[0]?.props.marks.map(({ id }) => id)).toEqual([
      'SOL:1:1800000001000',
      'SOL:2:1800000002000',
      'SOL:3:1800000003000',
    ]);
    await expect(service.loadTradesHistory(firstAccount)).resolves.toEqual([
      nextSell,
      sell,
      buy,
    ]);
    expect(requestHistory).toHaveBeenCalledTimes(expectedCalls);
  },
);

it('keeps both a recovered fill and an overlapping live fill in history', async () => {
  const buy = fill('Open Long', 'B', 1);
  const recovered = fill('Close Long', 'A', 2);
  const live = fill('Close Long', 'A', 3);
  const { reconnect, requestHistory, service } = await setupAccountHistory();
  requestHistory.mockResolvedValueOnce([buy]);
  renderHook(() => usePerpsNativeChartMarks(), { wrapper: MarksProvider });
  await act(() => Promise.resolve());

  const history = Promise.withResolvers<IFill[]>();
  requestHistory.mockReturnValueOnce(history.promise);
  await act(reconnect);
  await act(async () => {
    history.resolve([buy, recovered]);
    await service.appendTradesHistory([live], firstAccount);
  });
  await expect(service.loadTradesHistory(firstAccount)).resolves.toEqual([
    live,
    recovered,
    buy,
  ]);
});

it('includes a hidden fill from the current ten-second history window', async () => {
  const bucketStart = 1_800_000_000_000;
  const buy = { ...fill('Open Long', 'B', 1), time: bucketStart - 1000 };
  const sell = { ...fill('Close Long', 'A', 2), time: bucketStart + 4500 };
  const { reconnect, requestHistory } = await setupAccountHistory();
  const now = jest.spyOn(Date, 'now').mockReturnValue(bucketStart + 1000);
  let exchangeFills = [buy];
  requestHistory.mockImplementation(async ({ endTime }) =>
    exchangeFills.filter(
      (trade) => trade.time <= Number(endTime ?? Date.now()),
    ),
  );
  const { result, rerender } = renderHook(
    (active) => usePerpsNativeChartMarks(active),
    { initialProps: true, wrapper: MarksProvider },
  );
  await act(() => Promise.resolve());
  expect(result.current[0]?.props.marks.map(({ label }) => label)).toEqual([
    'B',
  ]);

  rerender(false);
  now.mockReturnValue(bucketStart + 6200);
  exchangeFills = [buy, sell];
  await act(() => reconnect({ connected: true }));
  expect(requestHistory).toHaveBeenCalledTimes(1);
  await act(async () => rerender(true));

  expect(result.current[0]?.props.marks.map(({ label }) => label)).toEqual([
    'B',
    'S',
  ]);
  expect(requestHistory).toHaveBeenCalledTimes(2);
});
