import { CACHE_TIME_QUANTIZE_MS } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IFill,
  IUserFillsByTimeParameters,
} from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  perpsActiveAccountAtom,
  perpsTradesHistoryDataAtom,
  perpsTradesHistoryRefreshHookAtom,
} from '../../states/jotai/atoms/perps';
import { globalJotaiStorageReadyHandler } from '../../states/jotai/jotaiStorage';

import ServiceHyperliquid from './ServiceHyperliquid';

const mockUserFills = jest.fn<Promise<IFill[]>, [IUserFillsByTimeParameters]>();

jest.mock('p-timeout', () => ({
  __esModule: true,
  default: (promise: Promise<unknown>) => promise,
}));
jest.mock('@nktkas/hyperliquid', () => ({}));
jest.mock('./hyperLiquidApiClients', () => ({
  hyperLiquidApiClients: {
    infoClient: {
      userFillsByTime: (params: IUserFillsByTimeParameters) =>
        mockUserFills(params),
    },
  },
}));

function dust(index: number): IFill {
  return {
    coin: `@${index}`,
    oid: index * 3,
    time: 1_700_000_000_000 + index * 100,
    tid: 0,
    hash: `0x${'0'.repeat(64)}`,
    dir: 'Spot Dust Conversion',
    side: 'A',
    px: '1',
    sz: '0.01',
    startPosition: '0.01',
    closedPnl: '0',
    crossed: false,
    fee: '0',
    feeToken: 'USDC',
    twapId: null,
  };
}

const account = '0xabc';
const previousScope = globalThis.$onekeyIsInBackground;
let service: ServiceHyperliquid;

beforeEach(async () => {
  globalJotaiStorageReadyHandler.resolveReady(true);
  globalThis.$onekeyIsInBackground = true;
  mockUserFills.mockReset().mockResolvedValue([]);
  service = new ServiceHyperliquid({
    backgroundApi: { simpleDb: { perp: { getPerpData: async () => ({}) } } },
  });
  await perpsActiveAccountAtom.set({
    accountAddress: account,
    accountId: null,
    indexedAccountId: null,
    deriveType: 'default',
  });
  await service.resetTradesHistory();
  await perpsTradesHistoryRefreshHookAtom.set({ refreshHook: 0 });
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.$onekeyIsInBackground = previousScope;
});

it('keeps distinct zero-ID conversions across history and live replay', async () => {
  mockUserFills.mockResolvedValueOnce([dust(1), dust(2), dust(3), dust(3)]);
  const initial = await service.loadTradesHistory(account);
  await service.appendTradesHistory([dust(4)], account);
  const appended = await perpsTradesHistoryDataAtom.get();
  await service.appendTradesHistory([dust(4)], account);
  const replayed = await perpsTradesHistoryDataAtom.get();
  const coins = (fills: IFill[]) => fills.map((fill) => fill.coin);
  expect([initial, appended.fills, replayed.fills].map(coins)).toEqual([
    ['@3', '@2', '@1'],
    ['@4', '@3', '@2', '@1'],
    ['@4', '@3', '@2', '@1'],
  ]);
});

it.each(['empty', 'previous account'])(
  'merges live fills into the first history response (cache: %s)',
  async (cache) => {
    const trade = (tid: number): IFill => ({
      ...dust(tid),
      coin: 'BTC',
      dir: 'Open Long',
      side: 'B',
      tid,
    });
    if (cache === 'previous account') {
      await perpsTradesHistoryDataAtom.set({
        accountAddress: '0xdef',
        fills: [trade(5)],
        isLoaded: true,
        latestTime: trade(5).time,
      });
    }
    const started = Promise.withResolvers<void>();
    const response = Promise.withResolvers<IFill[]>();
    mockUserFills.mockImplementationOnce(() => {
      started.resolve();
      return response.promise;
    });
    const first = service.loadTradesHistory(account);
    await started.promise;
    await service.appendTradesHistory(
      [trade(2), { ...trade(6), coin: '#10' }],
      '0xABC',
    );
    await service.appendTradesHistory([trade(1)], account);
    await service.appendTradesHistory([trade(3)], '0x999');
    expect((await perpsTradesHistoryDataAtom.get()).fills).toEqual(
      cache === 'empty' ? [] : [trade(5)],
    );
    response.resolve([trade(1)]);
    const expected = [trade(2), trade(1)];
    expect(await first).toEqual(expected);
    expect(await perpsTradesHistoryDataAtom.get()).toMatchObject({
      accountAddress: account,
      fills: expected,
      latestTime: trade(2).time,
      isLoaded: true,
    });
    expect(await service.loadTradesHistory(account)).toEqual(expected);
    expect(mockUserFills).toHaveBeenCalledTimes(1);
  },
);

it('shares only in-flight forced refreshes for the same account and time range', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<IFill[]>();
  mockUserFills.mockImplementation(() => {
    started.resolve();
    return response.promise;
  });
  const refresh = () => service.loadTradesHistory(account, { force: true });
  const panels = Array.from({ length: 4 }, refresh);
  await started.promise;
  now.mockReturnValue(1_800_000_000_000 + CACHE_TIME_QUANTIZE_MS);
  const later = refresh();
  const other = service.loadTradesHistory('0xdef', { force: true });
  response.resolve([dust(1)]);
  await Promise.all([...panels, later, other]);
  const requests = mockUserFills.mock.calls.map(([args]) => args);
  const [first] = requests;
  expect(
    requests.filter((args) => args.startTime === first.startTime),
  ).toHaveLength(1);
  expect(first).toMatchObject({
    user: account,
    aggregateByTime: true,
    reversed: true,
  });
  expect(requests.map(({ user, startTime }) => [user, startTime])).toEqual([
    [account, first.startTime],
    [account, Number(first.startTime) + CACHE_TIME_QUANTIZE_MS],
    ['0xdef', Number(first.startTime) + CACHE_TIME_QUANTIZE_MS],
  ]);
  await refresh();
  expect(mockUserFills).toHaveBeenCalledTimes(4);
});

it.each(['loaded', 'loading'])(
  'keeps %s history available during a failing background refresh',
  async (state) => {
    const cold = Promise.withResolvers<IFill[]>();
    const started = Promise.withResolvers<void>();
    const refreshing = Promise.withResolvers<void>();
    const refresh = Promise.withResolvers<IFill[]>();
    mockUserFills
      .mockImplementationOnce(() => {
        started.resolve();
        return cold.promise;
      })
      .mockImplementationOnce(() => {
        refreshing.resolve();
        return refresh.promise;
      });
    const first = service.loadTradesHistory(account);
    await started.promise;
    if (state === 'loaded') {
      cold.resolve([dust(1)]);
      await first;
    }
    const forced = service.loadTradesHistory(account, { force: true });
    await refreshing.promise;
    if (state === 'loading') {
      cold.resolve([dust(1)]);
      await first;
    }
    const during = service.loadTradesHistory(account);
    const results = Promise.allSettled([forced, during]);
    const visible = await perpsTradesHistoryDataAtom.get();
    refresh.reject(new Error('offline'));
    expect(await results).toMatchObject([
      { status: 'rejected' },
      { status: 'fulfilled', value: [dust(1)] },
    ]);
    expect(visible).toMatchObject({ isLoaded: true, fills: [dust(1)] });
    expect(mockUserFills).toHaveBeenCalledTimes(2);
  },
);

it('attaches a newly opened chart to the active recovery ahead of its older cold load', async () => {
  const cold = Promise.withResolvers<IFill[]>();
  const recovery = Promise.withResolvers<IFill[]>();
  const started = Promise.withResolvers<void>();
  const refreshing = Promise.withResolvers<void>();
  mockUserFills
    .mockImplementationOnce(() => {
      started.resolve();
      return cold.promise;
    })
    .mockImplementationOnce(() => {
      refreshing.resolve();
      return recovery.promise;
    });
  const initial = service.loadTradesHistory(account);
  await started.promise;
  await service.appendTradesHistory([dust(3)], account);
  const renewed = service.loadTradesHistory(account, { force: true });
  await refreshing.promise;
  const pane = service.loadTradesHistory(account);
  recovery.resolve([dust(2)]);
  expect(await renewed).toEqual([dust(3), dust(2)]);
  await service.appendTradesHistory([dust(4)], account);
  cold.resolve([dust(1)]);
  expect(await initial).toEqual([dust(4), dust(3), dust(2)]);
  expect((await perpsTradesHistoryDataAtom.get()).fills).toEqual([
    dust(4),
    dust(3),
    dust(2),
  ]);
  expect(await pane).toEqual([dust(3), dust(2)]);
  expect(mockUserFills).toHaveBeenCalledTimes(2);
});

it('refreshes again when new fills were missed during a pause in the same time bucket', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  const started = Promise.withResolvers<void>();
  const previous = Promise.withResolvers<IFill[]>();
  mockUserFills
    .mockImplementationOnce(() => {
      started.resolve();
      return previous.promise;
    })
    .mockResolvedValueOnce([dust(2)]);
  const refresh = () => service.loadTradesHistory(account, { force: true });
  const old = refresh();
  await started.promise;
  await perpsTradesHistoryRefreshHookAtom.set({ refreshHook: Date.now() });
  const panels = [refresh(), refresh()];
  previous.resolve([dust(1)]);
  await Promise.all([old, ...panels]);
  expect(mockUserFills).toHaveBeenCalledTimes(2);
  expect((await perpsTradesHistoryDataAtom.get()).fills).toEqual([dust(2)]);
});

it.each([false, true])(
  'preserves only real invalidations after overlapping ranges fail (stale=%s)',
  async (stale) => {
    const now = jest
      .spyOn(Date, 'now')
      .mockReturnValue(CACHE_TIME_QUANTIZE_MS - 1);
    mockUserFills.mockResolvedValueOnce([dust(1)]);
    await service.loadTradesHistory(account);
    if (stale) service.markTradesHistoryStale(account);
    const pending = Promise.withResolvers<IFill[]>();
    const started = Promise.withResolvers<void>();
    mockUserFills.mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    });
    const first = service.loadTradesHistory(account, { force: true });
    await started.promise;
    now.mockReturnValue(CACHE_TIME_QUANTIZE_MS);
    mockUserFills.mockRejectedValueOnce(new Error('offline'));
    await expect(
      service.loadTradesHistory(account, { force: true }),
    ).rejects.toThrow('offline');
    pending.resolve([dust(2)]);
    await first;

    mockUserFills.mockResolvedValueOnce([dust(3)]);
    const next = await service.loadTradesHistory(account);
    expect(next).toEqual(
      stale ? [dust(3), dust(2), dust(1)] : [dust(2), dust(1)],
    );
    await service.loadTradesHistory(account);
    expect(mockUserFills).toHaveBeenCalledTimes(stale ? 4 : 3);
  },
);

it.each(['success-first', 'failure-first'])(
  'stores a successful recovery after disconnect even when the next range fails (%s)',
  async (order) => {
    service.markTradesHistoryStale(account);
    const first = Promise.withResolvers<IFill[]>();
    const second = Promise.withResolvers<IFill[]>();
    const started = Promise.withResolvers<void>();
    const overlapped = Promise.withResolvers<void>();
    mockUserFills
      .mockImplementationOnce(() => {
        started.resolve();
        return first.promise;
      })
      .mockImplementationOnce(() => {
        overlapped.resolve();
        return second.promise;
      });
    const recovering = service.loadTradesHistory(account);
    await started.promise;
    await perpsTradesHistoryRefreshHookAtom.set({ refreshHook: 1 });
    const next = service.loadTradesHistory(account, { force: true });
    await overlapped.promise;
    if (order === 'success-first') {
      first.resolve([dust(1)]);
      await recovering;
    }
    second.reject(new Error('offline'));
    await expect(next).rejects.toThrow('offline');
    if (order === 'failure-first') {
      first.resolve([dust(1)]);
      await recovering;
    }
    expect(await perpsTradesHistoryDataAtom.get()).toMatchObject({
      isLoaded: true,
      fills: [dust(1)],
    });
    mockUserFills.mockResolvedValueOnce([dust(2)]);
    expect(await service.loadTradesHistory(account)).toEqual([
      dust(2),
      dust(1),
    ]);
    expect(mockUserFills).toHaveBeenCalledTimes(3);
  },
);

it('discards an in-flight cold load and its memo on same-account reset', async () => {
  const started = Promise.withResolvers<void>();
  const first = Promise.withResolvers<IFill[]>();
  mockUserFills
    .mockImplementationOnce(() => {
      started.resolve();
      return first.promise;
    })
    .mockResolvedValueOnce([dust(2)]);
  const old = service.loadTradesHistory(account);
  await started.promise;
  await service.appendTradesHistory([dust(3)], account);
  await service.resetTradesHistory();
  first.resolve([dust(1)]);
  await old;
  expect(await perpsTradesHistoryDataAtom.get()).toMatchObject({
    isLoaded: false,
    fills: [],
  });
  expect(await service.loadTradesHistory(account)).toEqual([dust(2)]);
});

it.each(['success-first', 'failure-first'])(
  'preserves a good response across multiple failed force refreshes (%s)',
  async (order) => {
    const pending = Array.from({ length: 3 }, () =>
      Promise.withResolvers<IFill[]>(),
    );
    const requests: Promise<IFill[]>[] = [];
    for (const [i, response] of pending.entries()) {
      const started = Promise.withResolvers<void>();
      mockUserFills.mockImplementationOnce(() => {
        started.resolve();
        return response.promise;
      });
      await perpsTradesHistoryRefreshHookAtom.set({ refreshHook: i + 1 });
      requests.push(service.loadTradesHistory(account, { force: true }));
      await started.promise;
    }
    if (order === 'success-first') {
      pending[0].resolve([dust(1)]);
      await requests[0];
    }
    for (const index of [1, 2]) {
      pending[index].reject(new Error('offline'));
      await expect(requests[index]).rejects.toThrow('offline');
    }
    if (order === 'failure-first') {
      pending[0].resolve([dust(1)]);
      await requests[0];
    }
    expect(await perpsTradesHistoryDataAtom.get()).toMatchObject({
      isLoaded: true,
      fills: [dust(1)],
    });
    expect(await service.loadTradesHistory(account)).toEqual([dust(1)]);
    expect(mockUserFills).toHaveBeenCalledTimes(3);
  },
);

it('keeps the first successful load when a later forced refresh fails', async () => {
  const started = Promise.withResolvers<void>();
  const first = Promise.withResolvers<IFill[]>();
  mockUserFills
    .mockImplementationOnce(() => {
      started.resolve();
      return first.promise;
    })
    .mockRejectedValueOnce(new Error('offline'));
  const refresh = () => service.loadTradesHistory(account, { force: true });
  const pending = refresh();
  await started.promise;
  await service.appendTradesHistory([dust(3)], account);
  await perpsTradesHistoryRefreshHookAtom.set({ refreshHook: Date.now() });
  await expect(refresh()).rejects.toThrow('offline');
  first.resolve([dust(2)]);
  await pending;
  expect(await perpsTradesHistoryDataAtom.get()).toMatchObject({
    isLoaded: true,
    fills: [dust(3), dust(2)],
  });
  expect(await service.loadTradesHistory(account)).toEqual([dust(3), dust(2)]);
  expect(mockUserFills).toHaveBeenCalledTimes(2);
});

it('retries a failed refresh and releases an obsolete request on reset', async () => {
  const refresh = () => service.loadTradesHistory(account, { force: true });
  mockUserFills.mockRejectedValueOnce(new Error('offline'));
  await expect(Promise.all([refresh(), refresh()])).rejects.toThrow('offline');
  expect(mockUserFills).toHaveBeenCalledTimes(1);

  const pending = Promise.withResolvers<IFill[]>();
  const started = Promise.withResolvers<void>();
  mockUserFills.mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  });
  const previous = refresh();
  await started.promise;
  await service.resetTradesHistory();
  mockUserFills.mockResolvedValueOnce([dust(2)]);
  await refresh();
  pending.resolve([dust(1)]);
  await previous;
  expect(mockUserFills).toHaveBeenCalledTimes(3);
  expect((await perpsTradesHistoryDataAtom.get()).fills).toEqual([dust(2)]);
});

it('starts a fresh recovery after another disconnect and ignores the late response', async () => {
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<IFill[]>();
  mockUserFills
    .mockImplementationOnce(() => {
      started.resolve();
      return response.promise;
    })
    .mockResolvedValueOnce([dust(2)]);
  service.markTradesHistoryStale(account);
  const pending = service.loadTradesHistory(account);
  await started.promise;
  await service.appendTradesHistory([dust(3)], account);
  service.markTradesHistoryStale(account);
  await Promise.all([
    service.loadTradesHistory(account),
    service.loadTradesHistory(account, { force: true }),
  ]);
  response.resolve([dust(1)]);
  expect(await pending).toEqual([dust(1)]);
  expect(mockUserFills).toHaveBeenCalledTimes(2);
  expect((await perpsTradesHistoryDataAtom.get()).fills).toEqual([dust(2)]);
});
